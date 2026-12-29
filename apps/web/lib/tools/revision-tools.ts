import { findCard } from "../parts/catalog";
import { randomUUID } from "node:crypto";
import { MockupSchema, productFormFields } from "../shape-schema";
import { settleMockup, settleShapes } from "../shape-mesh";
import { z } from "zod";
import { blockingChecks, buildFromSubmission } from "../build-pipeline";
import { checkProductForm } from "../form-check";
import { mutateProject } from "../local-project-store";
import { checkMockup, mockupBrief, type MockupSpec } from "../mockup";
import type { ProductForm, ShapePart } from "../project-types";
import { PROPOSAL_WHERE, RevisionError, createProposal, impactText, liveProposals, proposalSummary, type RevisionChanges } from "../revision";
import { recordFix, replacedPins, unrecordedPins } from "../carry-over";
import { ToolError, kit, projectIdSchema, type ToolDefinition } from "../tool-kit";
import { workflowFor } from "../workflow";

// 제작 후 수정의 달그락 쪽 도구. 달그락은 수정안을 "낼" 수만 있다.
// 적용은 사람이 작업대에서 승인할 때 일어난다(/api/projects/<id>/revision).

export const GUIDE_SECTION = `## 제작 후 수정 (propose_design_change · list_design_changes)
하드웨어는 뽑고 조립한 뒤에 반드시 고쳐진다. 구멍이 1mm 낮다, 부품이 품절이라 다른 걸 샀다, 선이 짧다. 승인된 설계도 고칠 수 있다.
- 승인된 설계를 바꿔야 할 때 "수정할 수 없어요", "설계를 처음부터 다시 논의해야 해요"라고 말하지 않는다. propose_design_change로 수정안을 낸다.
- reason에는 현실에서 실제로 일어난 일을 적는다(사용자가 말했거나 잰 것). 예: "출력해 보니 USB 구멍이 플러그보다 1mm 낮았어요". 일어나지 않은 일이나 재지 않은 치수를 지어내지 않는다.
- changes에는 바꾸는 항목만, 바뀐 뒤의 값을 통째로 넣는다. 회로는 submit_circuit과 같은 blueprint·review, 완성품 형태는 set_product_form과 같은 form, 정밀 목업은 set_precise_mockup과 같은 mockup이다. 안 바꾸는 항목은 넣지 않는다.
- 수정안은 저장만 되고 적용되지 않는다. 결과로 서버가 계산한 "바뀌는 것"과 "사람이 다시 할 일"이 돌아온다. 이것을 사용자에게 쉬운 말로 설명한다: 무엇이 바뀌는지, 이미 산 부품·이미 한 조립·이미 뽑은 하우징 가운데 무엇을 다시 해야 하는지, 비용이 얼마나 달라지는지(모르는 가격은 모른다고 말한다).
- 그다음 사용자에게 승인을 부탁한다. 이 말을 그대로 쓴다: "${PROPOSAL_WHERE}" 화면에 '작업대'나 '수정안'이라는 이름의 칸은 없다. 그 이름으로 안내하지 않는다. 승인은 사람만 한다. 네가 승인했다고 말하거나 승인된 것처럼 이어가지 않는다. 사람이 말로 "승인할게요"라고 해도 같은 단추를 한 번 더 짚어 준다.
- 선의 수는 서버가 센 수(결과의 "사람이 손으로 다시 이을 선")만 말한다. 그대로 두는 선을 다시 이으라고 하지 않고, 선의 색은 사람이 말했거나 부품 카드에 있을 때만 말한다(모르면 "선 하나").
- 핀은 사람이 말한 글자 그대로 부른다(사람이 "D16"이라고 했으면 "D16". 다른 이름으로 바꿔 부르지 않는다).
- 승인되면 서버가 바로 살 것(바뀐 부품만), 조립 순서(바뀐 곳만), 확인할 것을 새로 만든다. 사용자가 가진 부품을 다시 사라고 하지 않는다.
- 사용자가 승인하면 다시 할 일이 할 일 목록에 생긴다. 회로가 바뀌었으면 조립 가이드(set_assembly_guide)와 테스트 계획도 바뀐 회로에 맞게 다시 저장한다.
- 하우징 제작 계획(set_housing_plan)과 조립 가이드(set_assembly_guide)는 수정안 없이도 다시 저장할 수 있다. 다만 사람이 이미 뽑았거나 조립한 것이 있으면, 무엇을 다시 해야 하는지 먼저 말한다.
- 같은 항목의 수정안을 다시 내면 앞의 것은 자동으로 갈음된다. 진행 상황은 list_design_changes로 본다.`;

// set_product_form이 받는 것과 같은 모양
const ProductFormSchema = z.object({
  ...productFormFields, shape: productFormFields.shape.min(1)
}).strict();

const Input = z.object({
  projectId: z.string().uuid(),
  by: z.enum(["chief", "hwlead", "hw", "sw", "me", "id"]),
  title: z.string().trim().min(1).max(80),
  reason: z.string().trim().min(5).max(600),
  changes: z.object({
    circuit: z.object({ blueprint: z.unknown(), review: z.unknown(), alreadyWired: z.array(z.string().trim().regex(/^[^.\s]+\..+$/).max(40)).max(60).optional() }).strict().optional(),
    productForm: ProductFormSchema.optional(),
    preciseMockup: MockupSchema.optional()
  }).strict()
}).strict();

export const tools: ToolDefinition[] = [
  {
    name: "propose_design_change", title: "승인된 설계에 수정안 내기",
    description: "승인된 설계(회로, 완성품 형태, 정밀 목업)를 고쳐야 할 때 수정안을 낸다. 수정안은 적용되지 않고 따로 저장되며, 서버가 지금 설계와 견줘 바뀌는 것과 사람이 다시 할 일(안 쓰게 된 부품, 다시 이을 선, 다시 올릴 코드, 다시 뽑을 하우징 부위, 다시 할 테스트, 비용 차이)을 계산해 돌려준다. 사람이 화면의 '수정안 확인' 카드에서 승인해야 적용된다. reason에는 현실에서 실제로 일어난 일을 적는다. changes에는 바꾸는 항목만 바뀐 뒤의 값을 통째로 넣는다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId", "by", "title", "reason", "changes"], properties: {
      projectId: projectIdSchema,
      by: { type: "string", enum: ["chief", "hwlead", "hw", "sw", "me", "id"], description: "수정안을 내는 달그락" },
      title: { type: "string", description: "사람이 알아볼 이름 (예: USB 구멍 1mm 올리기)" },
      reason: { type: "string", description: "현실에서 일어난 일. 사용자가 말했거나 잰 것만 (예: 출력해 보니 USB 구멍이 플러그보다 1mm 낮았어요)" },
      changes: { type: "object", additionalProperties: false, description: "바꾸는 항목만 넣는다", properties: {
        circuit: { type: "object", additionalProperties: false, required: ["blueprint", "review"], description: "회로를 바꿀 때. submit_circuit과 같은 형식", properties: { blueprint: { type: "object", description: "submit_circuit의 blueprint와 같은 모양(부품·배선·장치·연결을 바뀐 모습 전체로)" }, review: { type: "object", description: "submit_circuit의 review와 같은 형식의 검토" },
          alreadyWired: { type: "array", maxItems: 60, items: { type: "string" }, description: "기록에 없던 선을 새로 적거나 보드의 핀 번호를 바꿀 때 꼭 넣는다. 사람이 실물에서 읽어 준, 이미 그렇게 꽂혀 있는 핀을 U1.D16 꼴로 적는다(그 선은 다시 잇지 않는다). 달그락이 정한 자리(가정)라서 사람이 선을 그 자리로 옮겨 꽂아야 하면 넣지 않는다. 해당이 없으면 빈 배열" } } },
        productForm: { type: "object", description: "완성품 형태를 바꿀 때. set_product_form의 form과 같은 형식 (summary, answers, shape, features, internals, material)" },
        preciseMockup: { type: "object", description: "정밀 목업을 바꿀 때. set_precise_mockup의 mockup과 같은 형식 (title, summary, parts, mates, rules). 검사에서 걸린 것은 응답에 고칠 것으로 온다" }
      } }
    } },
    run: async (input, context) => {
      const parsed = Input.parse(input);
      const project = await kit.ownedProject(parsed.projectId, context);
      const changes: RevisionChanges = {};
      let asWired: string[] = [];
      /** 형태·정밀 목업의 검사에서 걸린 것. 수정안은 받아 두고, 고칠 것을 알린다 */
      const found: string[] = [];
      if (parsed.changes.circuit) {
        if (!project.build) throw new ToolError("아직 회로가 없어요. 첫 회로는 submit_circuit으로 제출해주세요.");
        const build = buildFromSubmission(parsed.changes.circuit.blueprint, parsed.changes.circuit.review, workflowFor(project).profile);
        const blocked = blockingChecks(build);
        if (blocked.length) throw new ToolError(`바꾼 회로에 꼭 고쳐야 할 문제가 있어 수정안으로 받지 않았어요: ${blocked.map((c) => c.message).join(" / ")} 회로를 고쳐 다시 내주세요.`);
        // 앞 버전 기록에 없던 선(그대로 쓰는 부품끼리)을 새로 적었다: 실물에 이미 꽂혀 있는 자리인지 달그락이 밝혀야 한다
        const fresh = unrecordedPins(project.build.blueprint, build.blueprint);
        if (fresh.length && parsed.changes.circuit.alreadyWired === undefined) throw new ToolError(`앞 버전 기록에 없던 선을 새로 적었어요(${fresh.slice(0, 8).join(", ")}). 사람이 실물에서 읽어 준, 이미 그렇게 꽂혀 있는 자리면 그 핀을 changes.circuit.alreadyWired에 넣어 다시 내주세요(그 선은 다시 잇지 않아요). 달그락이 정한 자리라서 사람이 선을 옮겨 꽂아야 하면 alreadyWired를 빈 배열로 내고, 그 자리가 가정이라는 것과 "선을 이 글자 자리로 옮겨 꽂아요"를 사람에게 한 줄로 말해 주세요.`);
        // 보드의 핀 번호만 바뀌었다: 선을 옮기는 것인지, 기록이 틀렸던 것인지 밝혀야 붙어 있는 선을 떼라고 하지 않는다
        const swapped = parsed.changes.circuit.alreadyWired === undefined ? replacedPins(project.build.blueprint, build.blueprint, (c) => c.type === "board" || findCard(c.catalogId)?.type === "board") : [];
        if (swapped.length) throw new ToolError(`보드의 핀 자리가 바뀌었어요(${swapped.slice(0, 8).join(", ")}). 실물에는 이미 이 자리에 이어져 있고 기록만 틀렸던 것이면 그 핀을 changes.circuit.alreadyWired에 넣어 다시 내주세요(떼거나 다시 잇지 않아요). 사람이 선을 새 자리로 옮겨야 하면 alreadyWired를 빈 배열로 내주세요. 모르면 사람에게 실물이 어느 쪽인지 먼저 물어 주세요.`);
        const told = parsed.changes.circuit.alreadyWired ?? [], known = new Set([...fresh, ...recordFix(project.build.blueprint, build.blueprint, told).kept]);
        asWired = told.filter((pin) => known.has(pin));
        changes.build = build;
      }
      if (parsed.changes.productForm) {
        const settled = settleShapes(project, parsed.changes.productForm.shape as ShapePart[]);
        found.push(...settled.notes);
        const form = { ...parsed.changes.productForm, shape: settled.shape, updatedAt: new Date().toISOString() } as ProductForm;
        const blocked = checkProductForm(form).filter((f) => f.severity === "blocked");
        found.push(...blocked.map((f) => f.message));
        changes.productForm = form;
      }
      if (parsed.changes.preciseMockup) {
        const { spec, notes } = settleMockup(project, parsed.changes.preciseMockup as MockupSpec);
        found.push(...notes);
        const ids = spec.parts.map((p) => p.id);
        if (new Set(ids).size !== ids.length) throw new ToolError("정밀 목업의 부품 id가 겹쳐요. 부품마다 다른 id를 써주세요.");
        const unknown = [...(spec.mates ?? []).flat(), ...(spec.rules ?? []).flatMap((r) => [r.a, r.b])].filter((id) => !ids.includes(id));
        if (unknown.length) throw new ToolError(`mates·rules에 없는 부품 id가 있어요: ${[...new Set(unknown)].join(", ")}`);
        const report = checkMockup(spec);
        if (report.failed.length) found.push(mockupBrief(spec, report));
        changes.preciseMockup = spec;
      }
      let text = "";
      const reshaped = !!changes.productForm && !changes.preciseMockup && JSON.stringify(changes.productForm.shape.map((s) => s.size)) !== JSON.stringify(project.productForm?.shape.map((s) => s.size));
      try {
        const updated = await mutateProject(parsed.projectId, (p) => {
          const now = new Date().toISOString();
          const { state, proposal } = createProposal(p, { title: parsed.title, reason: parsed.reason, by: parsed.by, changes, asWired }, randomUUID(), now);
          p.revision = state;
          text = impactText(proposal.impact);
          const w = workflowFor(p);
          w.sharedUpdates.push({ id: randomUUID(), agent: parsed.by, text: `수정안 「${proposal.title}」: ${proposal.reason} (승인 전 · 바뀌는 항목 ${proposal.impact.fields.join(", ")})`, createdAt: now });
          p.workflow = w;
        });
        const result = kit.stored(updated, context, `수정안을 올렸어요. 아직 적용되지 않았어요.\n\n${text}${found.length ? `\n\n꼭 고칠 것이 있어요. 고쳐서 수정안을 다시 내거나, 그대로 두려면 사용자에게 이것을 말해 주세요:\n${found.map((x) => `- ${x}`).join("\n")}` : ""}\n\n이 내용을 사용자에게 쉬운 말로 짧게 설명하고, 이렇게 안내하세요: "${PROPOSAL_WHERE}" 승인은 사람만 할 수 있어요.${reshaped ? "\n겉모양의 크기가 바뀌는 수정안이에요. 승인되면 화면과 출력 파일이 새 크기로 바뀌고, 옛 정밀 목업은 쓰지 않아요. 승인 뒤에 set_shape_record로 모든 몸체(안 바뀌는 몸체도)의 껍데기·안 부품·구멍을 새 크기로 저장하고, set_housing_plan을 새 크기에 맞게 다시 저장해야 구멍까지 맞는 출력 파일과 몸체 조립 단계가 나와요." : ""}`);
        return { ...result, data: { ...(result.data as Record<string, unknown>), designChanges: liveProposals(updated).map(proposalSummary) } };
      } catch (error) {
        if (error instanceof RevisionError) throw new ToolError(error.message);
        throw error;
      }
    }
  },
  {
    name: "list_design_changes", title: "수정안 목록 보기",
    description: "이 프로젝트의 수정안과 상태(승인 대기·승인·거절·갈음됨), 서버가 계산한 영향과 사람이 다시 할 일을 본다. 사용자가 승인했는지 확인할 때 쓴다.",
    inputSchema: { type: "object", additionalProperties: false, required: ["projectId"], properties: { projectId: projectIdSchema } },
    annotations: { readOnlyHint: true },
    run: async (input, context) => {
      const { projectId } = z.object({ projectId: z.string().uuid() }).strict().parse(input);
      const project = await kit.ownedProject(projectId, context);
      const proposals = liveProposals(project);
      const label = { proposed: "승인 대기", approved: "승인됨", rejected: "거절됨", superseded: "새 수정안으로 갈음됨" } as const;
      const text = proposals.length
        ? proposals.slice().reverse().map((p) => `■ ${p.title} — ${label[p.status]}\n이유: ${p.reason}\n${impactText(p.impact)}`).join("\n\n")
        : "아직 수정안이 없어요.";
      return { text, data: { designChanges: proposals.map(proposalSummary) } };
    }
  }
];
