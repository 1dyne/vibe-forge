import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { budgetDenied, chargeTurn } from "../../../../../lib/usage";
import { ProfileSchema } from "../../../../../lib/profile-schema";
import { getMakerProfile, getProject, mutateProject, saveMakerProfile } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, canUseWebAi, getViewer, notFound, ownerIdOf, unauthorized, webAiDenied, withViewerVault } from "../../../../../lib/viewer";
import { withHardwareLead, AGENTS, emptyProfile, transition, workflowFor } from "../../../../../lib/workflow";
import { approvedCad, blockingChecks, runBuildPipeline } from "../../../../../lib/build-pipeline";
import { pushActivity, recordAssembly, resetStage } from "../../../../../lib/mcp-tools";
import type { DevProfile, MakerProfile } from "../../../../../lib/project-types";
import { unackedRisks } from "../../../../../lib/safety";
import { validateLog } from "../../../../../lib/contract";
import { snapshot, RESTORABLE, FIELD_LABEL } from "../../../../../lib/history";
import { addReferenceByPerson, chooseBlock } from "../../../../../lib/tools/scope-tools";
import { BLOCK_KEYS } from "../../../../../lib/scope";
import { recostPlan } from "../../../../../lib/plan-cost";

// 스키마는 lib/profile-schema.ts 하나로 둔다. 계정 경로와 프로젝트 경로가 서로 다른
// 모양을 받으면 사람 쪽 값이 한쪽에서만 저장되는 일이 생긴다.
const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("profile"), profile: ProfileSchema }),
  z.object({ action: z.literal("agents"), agents: z.array(z.enum(["hw", "sw", "me", "id"])).min(1).max(4) }),
  z.object({ action: z.literal("plan") }), z.object({ action: z.literal("approve_circuit") }),
  z.object({ action: z.literal("approve_mockup") }), z.object({ action: z.literal("enter_workshop") }),
  z.object({ action: z.literal("reopen") }),
  // 첫 대화: 사람이 기능 블록의 기술을 고르고, 따라 할 참고 링크와 방향(그대로/바꿔서)을 넣는다
  z.object({ action: z.literal("scope_choose"), blockKey: z.string().max(20), option: z.number().int().min(0).max(3).nullable() }),
  z.object({ action: z.literal("reference_add"), url: z.string().trim().url().max(500), mode: z.enum(["as_is", "modify", "undecided"]), changes: z.string().trim().max(600).default(""), title: z.string().trim().max(120).optional() }),
  z.object({ action: z.literal("reference_mode"), referenceId: z.string().max(40), mode: z.enum(["as_is", "modify", "undecided"]), changes: z.string().trim().max(600).default("") }),
  z.object({ action: z.literal("reference_remove"), referenceId: z.string().max(40) }),
  z.object({ action: z.literal("start_mode"), mode: z.enum(["instruction", "step"]) }),
  z.object({ action: z.literal("evidence"), taskId: z.string(), text: z.string().trim().min(1).max(3000) }),
  z.object({ action: z.literal("task_mark"), taskId: z.string(), mark: z.enum(["checked", "skipped", "ready"]), note: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal("dev_profile"), devProfile: z.object({ codingExperience: z.enum(["unanswered", "none", "guided", "independent"]), tool: z.enum(["undecided", "claude_code", "codex"]), os: z.enum(["unanswered", "mac", "windows", "linux"]), installed: z.array(z.string().max(40)).max(12), confirmed: z.boolean() }).strict() }),
  z.object({ action: z.literal("assembly_report"), step: z.number().int().min(1).max(20), cardId: z.string().regex(/^(s\d+-c\d+|lib:[a-z0-9-]+)$/).optional(), text: z.string().trim().min(1).max(1000), value: z.number().finite().nullable().optional(), yes: z.boolean().nullable().optional() }),
  z.object({ action: z.literal("detail_request"), step: z.number().int().min(1).max(20), level: z.enum(["beginner", "micro"]) }),
  z.object({ action: z.literal("choose_finish"), route: z.enum(["own_tool", "easy_tool", "learn", "outsource", "hand_finish", "makerspace", "simplify"]) }),
  z.object({ action: z.literal("reset_stage"), stage: z.enum(["product_form", "plan"]) }),
  z.object({ action: z.literal("safety_ack"), itemId: z.string().max(32) }),
  z.object({ action: z.literal("test_result"), caseId: z.string().max(32), status: z.enum(["pass", "fail", "unknown"]), evidence: z.string().trim().min(1).max(2000) }),
  z.object({ action: z.literal("restore_version"), snapshotId: z.string().uuid() }),
  z.object({ action: z.literal("contract_check"), source: z.enum(["device_log", "app_sample"]), lines: z.string().trim().min(1).max(20000) }),
  z.object({ action: z.literal("purchase"), ref: z.string().max(80), status: z.enum(["needed", "ordered", "received", "problem"]), note: z.string().max(1000).default("") })
]);
async function handlePOST(request: NextRequest, context: { params: Promise<{ id: string }> }) {
  if (!hasValidOrigin(request)) return NextResponse.json({ error: "invalid origin" }, { status: 403 });
  try {
    const input = Input.parse(await request.json());
    const viewer = await getViewer(request);
    if (!viewer) return unauthorized();
    const { id } = await context.params;
    const project = await getProject(id);
    if (!project || !canAccess(viewer, project)) return notFound();
    // Approvals and records stay open to everyone; only "plan" calls the in-app AI.
    if (input.action === "plan" && !canUseWebAi(viewer)) return webAiDenied();
    // 무료 분량이 남았는지 보고, 모자라면 여기서 멈춘다. 실패한 호출도 토큰은 나가므로
    // 보수적으로 먼저 적는다(운영자 계정은 자기 키를 쓰므로 세지 않는다).
    // 앱 안의 AI를 부르는 것은 plan뿐이다. 승인·기록·체크는 AI를 쓰지 않으므로 세지 않는다.
    // 전에는 모든 동작에서 세는 바람에, 승인 한 번에 하루치가 거의 다 깎여 다음 승인이 막혔다.
    if (input.action === "plan") {
      const denied = await budgetDenied(viewer, "build"); if (denied) return denied;
      if (process.env.APP_MODE === "live") await chargeTurn(viewer, "build");
    }
    const current = workflowFor(project);
    // Electrical rules marked blocked hold back approvals and assembly progress.
    const blocked = blockingChecks(project.build);
    if (blocked.length && ["approve_circuit", "approve_mockup", "enter_workshop", "assembly_report"].includes(input.action)) {
      return NextResponse.json({ error: `회로에 꼭 고쳐야 할 문제가 ${blocked.length}건 있어 진행할 수 없어요: ${blocked.map((check) => check.message).join(" / ")} Claude에게 회로를 고쳐 다시 제출해 달라고 해주세요.` }, { status: 409 });
    }
    if (input.action === "enter_workshop" && unackedRisks(project).length) {
      return NextResponse.json({ error: `안전 검토에서 확인할 위험이 ${unackedRisks(project).length}개 있어요. 작업대의 '안전'에서 하나씩 '확인했어요'를 눌러 주세요.` }, { status: 409 });
    }
    let newBuild = null;
    if (input.action === "plan") {
      transition(current, "plan", !!project.build);
      newBuild = await runBuildPipeline(project, true);
    }
    const updated = await mutateProject(id, (p) => {
      const w = workflowFor(p);
      const now = new Date().toISOString();
      const announce = (text: string) => {
        p.messages.push({ id: randomUUID(), role: "assistant", agent: "chief", channel: "main", text, createdAt: now, shared: true });
        w.sharedUpdates.push({ id: randomUUID(), agent: "chief", text, createdAt: now });
      };
      if (input.action === "profile") {
        w.profile = input.profile as MakerProfile;
        // 화면에서 가진 부품·예산을 바꿔도 설계도의 "살 것" 합계와 판정을 다시 나눈다
        if (p.buildPlan) p.buildPlan = { ...p.buildPlan, cost: recostPlan(p.buildPlan, w.profile) };
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: `제작 프로필을 알려드릴게요.\n핵심 동작: ${w.profile.coreBehavior || "아직 논의 중"}\n보유 도구: ${w.profile.tools.join(", ") || "없음"}\n펌웨어 경험: ${{ unanswered: "아직 답변 안 함", none: "처음이에요", guided: "안내를 보며 해봤어요", independent: "직접 할 수 있어요" }[w.profile.firmwareExperience]}`, createdAt: now });
        announce("제작 프로필을 저장했어요.\n\n목표는 유지하면서 경험에 맞춰 설명할게요.\n\n아이디어를 더 논의하거나, 준비되었다면 계획 시작을 눌러주세요.");
      } else if (input.action === "assembly_report") {
        recordAssembly(p, input.step, input.cardId ?? null, input.text, { value: input.value ?? null, yes: input.yes ?? null });
      } else if (input.action === "detail_request") {
        if (!p.assembly?.steps[input.step - 1]) throw new Error("조립 가이드의 단계를 찾을 수 없어요.");
        p.assemblyRequests = [...(p.assemblyRequests ?? []).filter((r) => r.step !== input.step || r.doneAt), { step: input.step, level: input.level, requestedAt: now, doneAt: null }];
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: `${input.step}단계를 ${input.level === "micro" ? "한 동작 단위로" : "초보자용으로"} 더 잘게 나눠주세요.`, createdAt: now, shared: true });
        pushActivity(p, { source: "person", title: `${input.step}단계 더 잘게 보기 요청` });
      } else if (input.action === "choose_finish") {
        if (!p.designFinish?.routes.some((r) => r.route === input.route)) throw new Error("고를 수 있는 길이 아니에요.");
        p.designFinish.chosen = input.route;
        pushActivity(p, { source: "person", title: "디자인 마무리할 길을 골랐어요" });
      } else if (input.action === "scope_choose") {
        chooseBlock(p, input.blockKey, input.option);
        const block = p.scope!.blocks.find((x) => x.key === input.blockKey)!;
        const label = BLOCK_KEYS[block.key];
        const chosen = input.option == null ? "달그락의 권고대로" : block.options[input.option].name;
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: now, text: input.option == null ? `기능 블록 '${label}'은 달그락의 권고대로 갈게요.` : `기능 블록 '${label}'에서 고른 것: ${chosen}` });
        pushActivity(p, { source: "person", title: `기능 블록 고름: ${label}` });
      } else if (input.action === "reference_add") {
        const ref = addReferenceByPerson(p, { url: input.url, mode: input.mode, changes: input.changes ?? "", title: input.title });
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: now, text: `이 링크를 참고하고 싶어요: ${ref.url}\n${{ as_is: "그대로 따라 할게요.", modify: `이 부분을 바꿔서 할게요: ${ref.changes || "(아직 안 적음)"}`, undecided: "그대로 할지 바꿀지는 아직 몰라요." }[ref.mode]}` });
        pushActivity(p, { source: "person", title: "참고 링크를 넣었어요" });
      } else if (input.action === "reference_mode") {
        const ref = (p.references ?? []).find((r) => r.id === input.referenceId);
        if (!ref) throw new Error("참고 링크를 찾을 수 없어요.");
        Object.assign(ref, { mode: input.mode, changes: input.changes ?? "", updatedAt: now });
        pushActivity(p, { source: "person", title: `참고 링크: ${{ as_is: "그대로", modify: "바꿔서", undecided: "아직 모름" }[input.mode]}` });
      } else if (input.action === "start_mode") {
        // 시작 방법을 바꾼다. step이면 조립 설명서 카드 대신 대화형 체크리스트로 하나씩 정한다
        p.startMode = input.mode;
        if (input.mode === "step") announce("좋아요, 하나씩 정하며 만들어요.\n\n먼저 무엇을 만들고 싶은지, 가진 장비와 보드에 코드를 올려 본 경험을 알려 주세요. 아래 '체크리스트 작성하기'로 골라도 돼요.");
        pushActivity(p, { source: "person", title: input.mode === "step" ? "하나씩 정하며 만들기를 골랐어요" : "조립 설명서로 시작하기를 골랐어요" });
      } else if (input.action === "reference_remove") {
        p.references = (p.references ?? []).filter((r) => r.id !== input.referenceId);
      } else if (input.action === "reset_stage") {
        resetStage(p, input.stage);
      } else if (input.action === "safety_ack") {
        const item = p.safety?.items.find((i) => i.id === input.itemId);
        if (!item) throw new Error("안전 항목을 찾을 수 없어요.");
        item.ackAt = now;
        pushActivity(p, { source: "person", title: `안전 확인: ${item.text.slice(0, 40)}` });
      } else if (input.action === "test_result") {
        const c = p.testPlan?.cases.find((x) => x.id === input.caseId);
        if (!c) throw new Error("테스트를 찾을 수 없어요.");
        c.result = { status: input.status, evidence: input.evidence, at: now, by: "person" };
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: `테스트 '${c.title}' 결과: ${{ pass: "기대대로 돼요", fail: "기대와 달라요", unknown: "잘 모르겠어요" }[input.status]}\n${input.evidence}`, createdAt: now, shared: true });
      } else if (input.action === "contract_check") {
        if (!p.dataContract) throw new Error("데이터 약속이 아직 없어요.");
        const r = validateLog(p.dataContract, input.lines, { dir: input.source === "device_log" ? "device_to_app" : "app_to_device", ignoreNoise: true });
        const problems = [...r.results.filter((x) => !x.ok).map((x) => `"${x.line}": ${x.errors.join(", ")}`), ...r.missing.map((m) => `${m} 메시지가 한 번도 안 나왔어요`)];
        p.dataContract.runs = [...p.dataContract.runs, { id: randomUUID(), at: now, source: input.source, total: r.total, ok: r.ok, problems: problems.slice(0, 10), by: "person" as const }].slice(-20);
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: `데이터 약속 검사(${input.source === "device_log" ? "보드 시리얼 로그" : "앱 출력"}): ${r.total}줄 중 ${r.ok}줄 일치.${problems.length ? `\n안 맞는 곳: ${problems.slice(0, 5).join(" / ")}` : ""}`, createdAt: now, shared: true });
      } else if (input.action === "restore_version") {
        const snap = p.history?.find((h) => h.id === input.snapshotId);
        if (!snap || !RESTORABLE.includes(snap.field)) throw new Error("이 기록은 되돌릴 수 없어요. 완성품 형태·회로는 '단계 다시'로 바꿔 주세요.");
        if ((JSON.parse(snap.snapshot) as { omitted?: boolean }).omitted) throw new Error("너무 커서 내용을 보관하지 않은 기록이라 되돌릴 수 없어요.");
        snapshot(p, snap.field, "restore_version", `${FIELD_LABEL[snap.field]} 되돌리기 전`);
        (p as unknown as Record<string, unknown>)[snap.field] = JSON.parse(snap.snapshot);
        announce(`${FIELD_LABEL[snap.field]}를 ${new Date(snap.at).toLocaleString("ko-KR")} 버전으로 되돌렸어요. 되돌리기 전 버전도 기록에 남아 있어요.`);
      } else if (input.action === "dev_profile") {
        w.devProfile = input.devProfile as DevProfile;
      } else if (input.action === "agents") {
        w.activeAgents = withHardwareLead([...new Set(input.agents)]);
        announce(`함께할 팀을 ${w.activeAgents.map((a) => AGENTS[a].name).join(" · ")}으로 변경했어요. 공통 프로젝트 기록을 함께 참고합니다.`);
      } else if (input.action === "evidence") {
        const task = p.tasks.find((t) => t.id === input.taskId);
        if (!task) throw new Error("작업을 찾을 수 없습니다.");
        task.status = "completed";
        w.evidence.push({ taskId: task.id, text: input.text, createdAt: now });
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: `[${task.title}] 결과: ${input.text}`, shared: true, createdAt: now });
        announce(`실행 결과를 팀 전체에 공유했어요: ${input.text}\n\n결과 제출은 검증 합격을 뜻하지 않아요. 해당 에이전트의 평가 모드에서 검토할 수 있습니다.`);
      } else if (input.action === "task_mark") {
        const task = p.tasks.find((t) => t.id === input.taskId);
        if (!task) throw new Error("작업을 찾을 수 없습니다.");
        task.status = input.mark;
        if (input.mark === "ready") { delete task.closedAt; delete task.skipNote; }
        else { task.closedAt = now; if (input.mark === "skipped") task.skipNote = input.note || ""; else delete task.skipNote; }
        const said = { checked: "확인했어요", skipped: "이번에는 건너뛸게요", ready: "다시 할 일로 되돌릴게요" }[input.mark];
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: `[${task.title}] ${said}${input.note ? ` · ${input.note}` : ""}`, shared: true, createdAt: now });
        announce(input.mark === "skipped"
          // 건너뛴 일은 지우지 않고 '확인하지 않은 부분'으로 남는다. 문제가 생기면 여기부터 본다.
          ? `'${task.title}'을(를) 건너뛴 것으로 남겼어요.\n\n확인하지 않은 부분으로 설계에 표시해두고, 나중에 문제가 생기면 여기부터 되짚을게요.`
          : input.mark === "checked" ? `'${task.title}'을(를) 확인한 것으로 기록했어요. 측정값이 필요해지면 다시 열 수 있어요.`
          : `'${task.title}'을(를) 다시 할 일로 되돌렸어요.`);
      } else if (input.action === "purchase") {
        if (!p.build?.blueprint.components.some((c) => c.ref === input.ref)) throw new Error("부품을 찾을 수 없습니다.");
        w.purchases[input.ref] = input.status;
        const text = `${input.ref} 구매 상태: ${{needed:"구매 예정",ordered:"주문 완료",received:"수령 완료",problem:"문제 발생"}[input.status]}${input.note ? ` · ${input.note}` : ""}`;
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text, shared: true, createdAt: now });
        announce(`${text}. 모든 에이전트에게 공유했어요. 변경된 모델·수량이 있다면 채팅으로 알려주세요.`);
      } else if (input.action === "reopen") {
        w.phase = "brainstorm"; w.circuitApprovedAt = null; w.mockupApprovedAt = null;
        p.stage = "idea";
        announce("설계 논의를 다시 열었어요. 기존 산출물은 참고용으로 남고, 새 회로와 3D는 다시 승인받습니다.");
      } else {
        Object.assign(w, transition(w, input.action, !!p.build));
        pushActivity(p, { source: "person", title: { plan: "계획 시작", approve_circuit: "회로 승인", approve_mockup: "3D 승인", enter_workshop: "대장간 입장" }[input.action] });
        const decisions = { plan: "브레인스토밍을 마치고 회로 계획을 시작할게요.", approve_circuit: "회로 방향을 승인합니다. 3D 목업을 만들어주세요.", approve_mockup: "3D 목업 방향을 승인합니다. 다음 작업을 나눠주세요.", enter_workshop: "선택한 달그락 팀과 대장간에서 작업을 시작할게요." };
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: decisions[input.action], createdAt: now, shared: true });
        if (input.action === "plan") {
          p.stage = "spec"; p.build = newBuild; p.lastAgentMode = "live";
          p.tasks = p.tasks.map((task) => task.kind === "confirm_spec" ? { ...task, status: "completed" } : task);
          announce("브레인스토밍을 마치고 회로 초안을 준비했어요.\n\n오른쪽 회로 탭에서 연결과 미확정 사항을 확인해주세요.\n\n회로 방향을 승인하면 3D 목업을 만듭니다.");
        } else if (input.action === "approve_circuit") {
          p.build = approvedCad(p.build!, p.productForm);
          announce("회로 방향을 승인했어요. 승인된 부품과 치수로 3D 목업을 만들었어요.\n\n드래그해서 돌려보고 형태를 검토해주세요.\n\n이 승인은 실물 전기 검증의 합격과는 별개예요.");
        } else if (input.action === "approve_mockup") {
          announce("3D 목업 방향을 승인했어요.\n\n작업대의 '작업목록'에서 내가 할 일을, '부품목록'에서 무엇을 언제 살지 확인해 주세요. 다음은 함께할 달그락을 고르고 대장간에 들어가는 거예요.");
          p.tasks = p.tasks.filter((t) => !["measure", "run_firmware"].includes(t.kind));
          const build = p.build!;
          for (const [kind, texts] of [["measure", build.evaluator.hw.requiredMeasurements], ["run_firmware", build.evaluator.sw.requiredRuns]] as const) {
            texts.forEach((plain, index) => p.tasks.push({ id: randomUUID(), kind, title: `${kind === "measure" ? "멀티미터로 재기" : "펌웨어 확인"} ${index + 1}`, plain, status: "ready" }));
          }
        } else { p.stage = "workshop"; announce(`대장간에 오신 것을 환영해요.\n\n${p.assembly ? "먼저 작업대의 '조립 가이드'를 열어 1단계부터 따라 해 보세요. 막히면 여기에 그대로 적어 주세요." : "조립 가이드를 만들고 있어요. 준비되면 작업대에 '조립 가이드'가 생겨요."}\n\n팀 전체 또는 개별 대장간에서 대화할 수 있어요. 모든 방의 변경·관측·제안은 공통 기록에 공유돼요.`); }
      }
      p.workflow = w;
    }, project.designRevision);
    if (input.action === "profile") await saveMakerProfile(input.profile as MakerProfile, ownerIdOf(viewer));
    // 코딩 경험과 즐겨 쓰는 도구도 계정에 올린다. 프로젝트마다 같은 걸 다시 묻지 않도록.
    // 이미 저장된 사람 쪽 값 위에 얹어야 장비·지역이 지워지지 않는다.
    if (input.action === "dev_profile") {
      const owner = ownerIdOf(viewer);
      const account = (await getMakerProfile(owner)) ?? emptyProfile();
      await saveMakerProfile({ ...account, devProfile: input.devProfile as DevProfile }, owner);
    }
    return NextResponse.json({ project: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "요청에 실패했습니다.";
    if (message.includes("max_tokens") || message.startsWith("MODEL_OUTPUT_INVALID")) {
      console.error("model response incomplete", message);
      return NextResponse.json({ error: "AI 설계 응답이 길어서 중간에 끊겼어요. 저장된 것은 없어요. 한 번 더 눌러보고, 같은 문제가 반복되면 Claude 커넥터 대화에서 “회로 제출해줘”로 진행해주세요." }, { status: 502 });
    }
    return NextResponse.json({ error: message.includes("BUDGET") ? "설정된 API 비용 한도에 도달했습니다. 한도를 확인해주세요." : error instanceof z.ZodError ? "입력값을 확인해주세요." : message }, { status: 409 });
  }
}

export const POST = withViewerVault(handlePOST);
