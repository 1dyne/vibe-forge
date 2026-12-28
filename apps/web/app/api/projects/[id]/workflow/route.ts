import { randomUUID } from "node:crypto";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";
import { MAX_ASSEMBLY_STEPS } from "../../../../../lib/limits";
import { ensureBuildGuide } from "../../../../../lib/build-guide";
import { ProfileSchema } from "../../../../../lib/profile-schema";
import { annotateProject, getMakerProfile, getProject, mutateProject, saveMakerProfile } from "../../../../../lib/local-project-store";
import { hasValidOrigin } from "../../../../../lib/request-security";
import { canAccess, getViewer, notFound, ownerIdOf, unauthorized, withViewerVault } from "../../../../../lib/viewer";
import { withHardwareLead, AGENTS, emptyProfile, transition, workflowFor } from "../../../../../lib/workflow";
import { approvedCad, blockingChecks } from "../../../../../lib/build-pipeline";
import { pushActivity, recordAssembly, resetStage } from "../../../../../lib/mcp-tools";
import type { DevProfile, MakerProfile } from "../../../../../lib/project-types";
import { normalizeDevProfile } from "../../../../../lib/dev-handoff";
import { POWER_CARD, ensurePowerCard, powerUndecided } from "../../../../../lib/power-switch";
import { confirmSafety, pendingSafety } from "../../../../../lib/safety";
import { validateLog } from "../../../../../lib/contract";
import { snapshot, RESTORABLE, FIELD_LABEL } from "../../../../../lib/history";
import { addReferenceByPerson, chooseBlock } from "../../../../../lib/tools/scope-tools";
import { BLOCK_KEYS } from "../../../../../lib/scope";
import { AREAS, analysisLine, startBuild } from "../../../../../lib/analysis";
import { shopGroups, shopsLeft } from "../../../../../lib/forge-tabs";
import { recostPlan } from "../../../../../lib/plan-cost";
import { fabricationBlockers, fabricationNext } from "../../../../../lib/housing-fit";

// 스키마는 lib/profile-schema.ts 하나로 둔다. 계정 경로와 프로젝트 경로가 서로 다른
// 모양을 받으면 사람 쪽 값이 한쪽에서만 저장되는 일이 생긴다.
const Input = z.discriminatedUnion("action", [
  z.object({ action: z.literal("profile"), profile: ProfileSchema }),
  // 준비하기의 도구 줄: 도구 하나를 가졌는지, 납땜을 해 봤는지, 3D 출력을 어디서 할지. 대화에 말을 남기지 않고 조용히 적는다
  z.object({ action: z.literal("kit"), tool: z.string().trim().min(1).max(80).optional(), have: z.boolean().optional(), solderingSkill: z.enum(["none", "tried", "comfortable"]).optional(), printerAccess: z.enum(["own", "makerspace", "service"]).optional() }),
  z.object({ action: z.literal("agents"), agents: z.array(z.enum(["hw", "sw", "me", "id"])).min(1).max(4) }),
  z.object({ action: z.literal("approve_circuit") }),
  z.object({ action: z.literal("approve_mockup") }), z.object({ action: z.literal("enter_workshop") }),
  z.object({ action: z.literal("reopen") }),
  // 첫 대화: 사람이 기능 블록의 기술을 고르고, 따라 할 참고 링크와 방향(그대로/바꿔서)을 넣는다
  z.object({ action: z.literal("scope_choose"), blockKey: z.string().max(20), option: z.number().int().min(0).max(3).nullable() }),
  z.object({ action: z.literal("reference_add"), url: z.string().trim().url().max(500), mode: z.enum(["as_is", "modify", "undecided"]), changes: z.string().trim().max(600).default(""), title: z.string().trim().max(120).optional() }),
  z.object({ action: z.literal("reference_mode"), referenceId: z.string().max(40), mode: z.enum(["as_is", "modify", "undecided"]), changes: z.string().trim().max(600).default("") }),
  z.object({ action: z.literal("reference_remove"), referenceId: z.string().max(40) }),
  // 설계 받기: 사람이 아이디어 정리를 보고 누른다. AI가 부르는 도구에는 이 동작이 없다
  z.object({ action: z.literal("build_start") }),
  z.object({ action: z.literal("start_mode"), mode: z.enum(["instruction", "step"]) }),
  z.object({ action: z.literal("evidence"), taskId: z.string(), text: z.string().trim().min(1).max(3000) }),
  z.object({ action: z.literal("task_mark"), taskId: z.string(), mark: z.enum(["checked", "skipped", "ready"]), note: z.string().trim().max(500).optional() }),
  z.object({ action: z.literal("dev_profile"), devProfile: z.object({ codingExperience: z.enum(["unanswered", "none", "guided", "independent"]), tool: z.enum(["undecided", "claude_code", "codex"]), tools: z.array(z.string().trim().min(1).max(40)).max(20).optional(), os: z.enum(["unanswered", "mac", "windows", "linux"]), installed: z.array(z.string().max(40)).max(12), confirmed: z.boolean() }).strict() }),
  z.object({ action: z.literal("assembly_report"), step: z.number().int().min(1).max(MAX_ASSEMBLY_STEPS), cardId: z.string().regex(/^(s\d+-c\d+|lib:[a-z0-9-]+)$/).optional(), text: z.string().trim().min(1).max(1000), value: z.number().finite().nullable().optional(), yes: z.boolean().nullable().optional() }),
  z.object({ action: z.literal("detail_request"), step: z.number().int().min(1).max(MAX_ASSEMBLY_STEPS), level: z.enum(["beginner", "micro"]) }),
  z.object({ action: z.literal("choose_finish"), route: z.enum(["own_tool", "easy_tool", "learn", "outsource", "hand_finish", "makerspace", "simplify"]) }),
  z.object({ action: z.literal("reset_stage"), stage: z.enum(["product_form", "plan"]) }),
  // 대장이 보내려던 사전 조사를 사람이 건너뛴다(조사하기는 대화로 간다: /api/helper/chat의 research)
  z.object({ action: z.literal("research_skip") }),
  z.object({ action: z.literal("safety_ack"), itemId: z.string().max(32) }),
  // 빌드 시작 앞에서 보여 준 안전 목록을 사람이 한 번에 확인한다. 화면에 보인 항목만 보낸다
  z.object({ action: z.literal("safety_confirm"), itemIds: z.array(z.string().max(32)).min(1).max(60) }),
  // 하우징 흐름: 서버가 붙인 '다시 확인 필요'를 사람이 확인하고 푼다
  z.object({ action: z.literal("recheck_confirm"), target: z.enum(["form", "housing"]) }),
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
    // 여기의 동작은 모두 사람이 누르는 승인·기록이다. AI를 부르지 않으므로 잔액을 쓰지 않는다.
    // 회로 초안은 대화에서 submit_circuit 도구로 들어온다.
    // Electrical rules marked blocked hold back approvals and assembly progress.
    const blocked = blockingChecks(project.build);
    if (blocked.length && ["approve_circuit", "approve_mockup", "enter_workshop", "assembly_report"].includes(input.action)) {
      return NextResponse.json({ error: `회로에 꼭 고쳐야 할 문제가 ${blocked.length}건 있어 진행할 수 없어요: ${blocked.map((check) => check.message).join(" / ")} Claude에게 회로를 고쳐 다시 제출해 달라고 해주세요.` }, { status: 409 });
    }
    // 출력·제작으로 넘어가는 문: 형태가 임시(부품만)이거나 '다시 확인 필요'가 남아 있으면 3D 승인을 받지 않는다
    if (input.action === "approve_mockup" && fabricationBlockers(project).length) {
      return NextResponse.json({ error: `아직 빌드를 시작할 수 없어요. ${fabricationBlockers(project).join(" ")} ${fabricationNext(project)}` }, { status: 409 });
    }
    // 전지를 쓰는데 어떻게 끌지 정하지 않았으면 회로를 확정하지 않는다: 스위치는 회로·하우징·조립 순서를 함께 바꾼다 (lib/power-switch.ts)
    if ((input.action === "approve_circuit" || input.action === "enter_workshop") && powerUndecided(project)) {
      if (!project.board?.cards.some((c) => c.id === POWER_CARD)) await annotateProject(id, (p) => { ensurePowerCard(p); });
      return NextResponse.json({ error: "전지를 어떻게 끌지 먼저 골라 주세요. '전원 끄는 법' 카드에 있어요.", code: "power_undecided" }, { status: 409 });
    }
    // 대장간 문: 필수 안전 항목(리튬·220V·드론·몸에 차는 것 등)과 위험 항목을 사람이 확인해야 열린다.
    // 안전 검토 기록이 없어도, AI가 '괜찮음'으로 적었어도 필수 항목은 사람의 확인이 있어야 한다.
    if (input.action === "enter_workshop" && pendingSafety(project).length) {
      return NextResponse.json({ error: `안전 확인이 ${pendingSafety(project).length}개 남았어요. 빌드 시작 위의 안전 목록을 읽고 '확인했어요'를 눌러 주세요.`, code: "safety_pending" }, { status: 409 });
    }
    let kit: MakerProfile | null = null;
    const updated = await mutateProject(id, (p) => {
      const w = workflowFor(p);
      const now = new Date().toISOString();
      const announce = (text: string) => {
        p.messages.push({ id: randomUUID(), role: "assistant", agent: "chief", channel: "main", text, createdAt: now, shared: true });
        w.sharedUpdates.push({ id: randomUUID(), agent: "chief", text, createdAt: now });
      };
      if (input.action === "kit") {
        const tools = new Set(w.profile.tools);
        if (input.tool) { if (input.have) tools.add(input.tool); else tools.delete(input.tool); }
        w.profile = { ...w.profile, tools: [...tools], ...(input.tool ? { toolsConfirmed: true } : {}), ...(input.solderingSkill ? { solderingSkill: input.solderingSkill } : {}), ...(input.printerAccess ? { printerAccess: input.printerAccess } : input.tool === "3D 프린터" && input.have === false && w.profile.printerAccess === "own" ? { printerAccess: "unanswered" as const } : {}) };
        kit = w.profile;
      } else if (input.action === "profile") {
        w.profile = input.profile as MakerProfile;
        // 화면에서 가진 부품·예산을 바꿔도 설계도의 "살 것" 합계와 판정을 다시 나눈다
        if (p.buildPlan) p.buildPlan = { ...p.buildPlan, cost: recostPlan(p.buildPlan, w.profile) };
        p.messages.push({ id: randomUUID(), role: "user", by: "jo", shared: true, channel: "main", text: `제작 프로필을 알려드릴게요.\n핵심 동작: ${w.profile.coreBehavior || "아직 논의 중"}\n보유 도구: ${w.profile.tools.join(", ") || "없음"}\n펌웨어 경험: ${{ unanswered: "아직 답변 안 함", none: "처음이에요", guided: "안내를 보며 해봤어요", independent: "직접 할 수 있어요" }[w.profile.firmwareExperience]}`, createdAt: now });
        announce("제작 프로필을 저장했어요.\n\n목표는 유지하면서 경험에 맞춰 설명할게요.\n\n아이디어를 더 논의하거나, 준비되었다면 대화창에서 회로 초안을 만들어 달라고 말해주세요.");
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
      } else if (input.action === "build_start") {
        const started = startBuild(p, "person", now);
        if (!started.already) {
          const analysis = p.scope!.analysis!;
          p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: now, text: "아이디어 정리를 확인했어요. 설계를 시작할게요." });
          announce(`설계를 시작해요.\n\n${analysis.areas.filter((a) => a.items.length).map((a) => `- ${AREAS[a.area].label} ${a.percent}%: ${a.items.map((i) => i.name).join(", ")}`).join("\n")}\n\n형태부터 차례로 잡아 드려요. 다 되면 상상하기에 3D가 떠요.`);
          pushActivity(p, { source: "person", title: "설계 받기", detail: analysisLine(analysis) });
        }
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
      } else if (input.action === "recheck_confirm") {
        const holder = input.target === "form" ? p.productForm : p.housing;
        if (!holder?.recheck) throw new Error("다시 확인할 것이 없어요.");
        const reasons = holder.recheck.reasons.map((r) => r.message);
        delete holder.recheck;
        const what = input.target === "form" ? "완성품 형태" : "하우징 계획";
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", shared: true, createdAt: now, text: `${what}의 '다시 확인 필요'를 확인했어요.\n${reasons.map((r) => `- ${r}`).join("\n")}` });
        pushActivity(p, { source: "person", title: `${what} 다시 확인함` });
      } else if (input.action === "research_skip") {
        delete p.researchAsk;
        pushActivity(p, { source: "person", title: "사전 조사 건너뜀" });
      } else if (input.action === "safety_ack") {
        const [item] = confirmSafety(p, [input.itemId], now);
        if (!item) throw new Error("안전 항목을 찾을 수 없어요.");
        pushActivity(p, { source: "person", title: `안전 확인: ${item.text.slice(0, 40)}` });
      } else if (input.action === "safety_confirm") {
        const done = confirmSafety(p, input.itemIds, now);
        if (!done.length) throw new Error("확인할 안전 항목을 찾을 수 없어요.");
        pushActivity(p, { source: "person", title: `안전 확인 ${done.length}개` });
      } else if (input.action === "test_result") {
        const c = p.testPlan?.cases.find((x) => x.id === input.caseId);
        if (!c) throw new Error("테스트를 찾을 수 없어요.");
        c.result = { status: input.status, evidence: input.evidence, at: now, by: "person" };
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: `테스트 '${c.title}' 결과: ${{ pass: "기대대로 돼요", fail: "기대와 달라요", unknown: "잘 모르겠어요" }[input.status]}\n${input.evidence}`, createdAt: now, shared: true });
      } else if (input.action === "contract_check") {
        if (!p.dataContract) throw new Error("데이터 약속이 아직 없어요.");
        const r = validateLog(p.dataContract, input.lines, { dir: input.source === "device_log" ? "device_to_app" : "app_to_device", ignoreNoise: true });
        if (r.unchecked) throw new Error("이 형식은 달그락이 읽지 못해서 검사하지 않았어요.");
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
        // tools 없이 tool 하나만 보내는 예전 화면도 받는다. 그때는 저장된 도구 목록을 지우지 않는다.
        w.devProfile = normalizeDevProfile(input.devProfile as DevProfile, w.devProfile);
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
        announce("설계 논의를 다시 열었어요. 기존 산출물은 참고용으로 남고, 새 회로와 3D가 나오면 빌드 시작을 다시 눌러 주세요.");
      } else {
        Object.assign(w, transition(w, input.action, !!p.build));
        pushActivity(p, { source: "person", title: { approve_circuit: "회로 확정", approve_mockup: "3D 확정", enter_workshop: "빌드 시작" }[input.action] });
        // 사람이 누른 것은 '빌드 시작' 하나다. 본 적 없는 승인 문장을 사람의 말로 적지 않는다
        if (input.action === "enter_workshop") p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: "빌드를 시작할게요.", createdAt: now, shared: true });
        if (input.action === "approve_circuit") {
          p.build = approvedCad(p.build!, p.productForm);
        } else if (input.action === "approve_mockup") {
          p.tasks = p.tasks.filter((t) => !["measure", "run_firmware"].includes(t.kind));
          const build = p.build!;
          for (const [kind, texts] of [["measure", build.evaluator.hw.requiredMeasurements], ["run_firmware", build.evaluator.sw.requiredRuns]] as const) {
            texts.forEach((plain, index) => p.tasks.push({ id: randomUUID(), kind, title: `${kind === "measure" ? "멀티미터로 재기" : "펌웨어 확인"} ${index + 1}`, plain, status: "ready" }));
          }
        } else { p.stage = "workshop"; ensureBuildGuide(p, now); announce(shopsLeft(shopGroups(p)).length ? "빌드를 시작해요.\n\n준비하기에서 살 것을 주문해요. 주문한 뒤에는 만들기에서 한 단계씩 따라 해요." : "빌드를 시작해요.\n\n만들기에서 한 단계씩 따라 해 주세요. 막히면 그 단계의 '막혔어요'를 눌러 주세요."); }
      }
      p.workflow = w;
    }, project.designRevision);
    if (input.action === "profile") await saveMakerProfile(input.profile as MakerProfile, ownerIdOf(viewer));
    if (kit) await saveMakerProfile(kit, ownerIdOf(viewer));
    // 코딩 경험과 즐겨 쓰는 도구도 계정에 올린다. 프로젝트마다 같은 걸 다시 묻지 않도록.
    // 이미 저장된 사람 쪽 값 위에 얹어야 장비·지역이 지워지지 않는다.
    if (input.action === "dev_profile") {
      const owner = ownerIdOf(viewer);
      const account = (await getMakerProfile(owner)) ?? emptyProfile();
      await saveMakerProfile({ ...account, devProfile: workflowFor(updated).devProfile ?? (input.devProfile as DevProfile) }, owner);
    }
    return NextResponse.json({ project: updated });
  } catch (error) {
    const message = error instanceof Error ? error.message : "요청에 실패했습니다.";
    return NextResponse.json({ error: error instanceof z.ZodError ? "입력값을 확인해주세요." : message }, { status: 409 });
  }
}

export const POST = withViewerVault(handlePOST);
