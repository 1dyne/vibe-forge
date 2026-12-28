import type { LocalProject } from "./project-types";
import { ver } from "./josa";
import { qaOf, qaProgress, resetResults, type QaIssue, type QaProgress } from "./qa";
import { myWork } from "./jo-chat";

// 완성과 버전.
//
// 지금까지 프로젝트는 "대장간" 단계에서 끝이 없었다. 다 만들었는지 달그락은 몰랐고, 만든 뒤에
// 고칠 것이 나오면 승인본을 그대로 고쳐서 "처음 만든 것"이 남지 않았다.
//
// 여기서는 사람이 "완성"을 누르면 그때의 설계를 통째로 얼려 v1로 남긴다. 완성된 동안에는 설계를
// 바꾸는 도구가 거절된다(책상 위 실물과 기록이 달라지지 않게). 고칠 것이 생기면 사람이 v2를
// 시작하고, 달그락은 v1의 설계·조립 결과·QA 문제를 읽으면서 고친다.
//
// 완성과 다음 버전 시작은 사람만 한다(회로 승인과 같다).
// 이 파일은 계산만 한다(Node 모듈 없음). 시각은 부르는 쪽이 준다.

export type ReleaseRecord = {
  version: number;
  completedAt: string;
  /** 사람이 완성하며 남긴 말 */
  note: string;
  qa: QaProgress;
  /** 완성 시점에 열려 있던 문제의 id (다음 버전의 할 일) */
  openIssues: string[];
  firmwareVersion: string | null;
  /** 완성 시점의 설계(JSON). 화면과 달그락이 그 버전을 다시 볼 때 푼다 */
  design: string;
  /** 조가 정리한 '내가 한 일': 이 버전에서 사람이 정하고 만들고 확인하고 배운 것. lib/jo-chat.ts */
  myWork?: string;
  /** 만들지 않고 닫은 버전(써 보기를 해 보지 못했다). 완성으로 세지 않고 '만들지 않음'으로 보인다 */
  unbuilt?: boolean;
  /** 사람이 "이미 만든 기기"라고 알려 준 버전. 달그락이 단계마다 확인한 것이 아니다 */
  declared?: { by: "person"; at: string };
};
/** 이미 만든 기기를 들여올 때 달그락이 적어 둔 것. 사람이 화면에서 "이미 만든 기기"를 누르기 전까지는 설계 초안일 뿐이다 */
export type ExistingDevice = { registeredAt: string; working: string; firmware: string; unknowns: string[]; declaredAt?: string;
  /** 겉 크기를 어떻게 알았나. told = 사람이 말했다 / assumed = 달그락이 어림했다 / unknown = 모른다(서버가 자리만 채웠다). 없으면(예전 기록) 어림으로 본다 */
  size?: "told" | "assumed" | "unknown";
  /** 어디에 꽂혀 있는지 적히지 않은 부품(보드와 신호선이 하나도 없다). 고칠 때 코드를 새로 올리려면 이 자리를 알아야 한다 */
  unknownWiring?: string[];
  /** 뒤에 사람이 "실물에 이미 이렇게 꽂혀 있다"고 알려 준 핀(U1.D16 꼴). 다시 이으라고 하지 않는다 */
  asWired?: string[] };
/** 크기를 모르는 기기의 회로 기록에 넣는 자리 채움. 화면에는 보이지 않는다 */
export const UNKNOWN_SIZE = { widthMm: 100, depthMm: 100, heightMm: 40, wallMm: 2 } as const;
export type ReleaseState = { current: number; status: "building" | "complete"; history: ReleaseRecord[] };
export class ReleaseError extends Error {}

export const emptyRelease = (): ReleaseState => ({ current: 1, status: "building", history: [] });
export const releaseOf = (project: Pick<LocalProject, "release">): ReleaseState => project.release ?? emptyRelease();
export const isComplete = (project: Pick<LocalProject, "release">) => releaseOf(project).status === "complete";

const MAX_DESIGN_CHARS = 1_500_000;
const MAX_VERSIONS = 12;

/** 그 버전을 이루는 것. 대화와 파일 본문은 넣지 않는다(크고, 설계가 아니다) */
function designOf(project: LocalProject) {
  return {
    name: project.name, idea: project.idea, oneLiner: project.oneLiner,
    blueprint: project.build?.blueprint ?? null,
    checks: project.build?.checks ?? [],
    files: (project.build?.artifacts ?? []).map((a) => ({ filename: a.filename, kind: a.kind })),
    buildPlan: project.buildPlan ?? null,
    productForm: project.productForm ?? null,
    preciseMockup: project.preciseMockup ?? null,
    housing: project.housing ?? null,
    power: project.power ?? null,
    assembly: project.assembly ?? null,
    assemblyReports: project.assemblyReports ?? [],
    testPlan: project.testPlan ?? null,
    safety: project.safety ?? null,
    dataContract: project.dataContract ? { ...project.dataContract, runs: [] } : null,
    firmware: project.firmware ?? null,
    qa: qaOf(project),
    sharedUpdates: (project.workflow?.sharedUpdates ?? []).slice(-40)
  };
}
export type ReleaseDesign = ReturnType<typeof designOf>;

/** 완성할 수 있는지와, 안 된다면 무엇이 남았는지 */
export function completionGate(project: LocalProject, options: { /** 만들지 않고 닫기: 해 본 확인이 없어도 닫는다(완성으로 세지 않는다) */ unbuilt?: boolean } = {}): { ok: boolean; reasons: string[]; qa: QaProgress } {
  const state = releaseOf(project);
  const qa = qaProgress(qaOf(project));
  const reasons: string[] = [];
  if (state.status === "complete") reasons.push(`${ver(state.current, "은는")} 이미 완성으로 적혀 있어요.`);
  if ((project.workflow?.phase ?? "brainstorm") !== "workshop") reasons.push("아직 만드는 단계가 아니에요. 빌드 시작을 누르고 만든 뒤에 완성할 수 있어요.");
  if (qa.enabled && qa.unanswered > 0) reasons.push(`QA 항목 ${qa.unanswered}개가 아직 비어 있어요. 통과·실패·건너뜀 가운데 하나로 적어 주세요.`);
  // 해 보지 않은 것을 완성으로 적지 않는다: 확인의 절반 이상을 실제로 해 봤고, 좋았던 것이 하나는 있어야 한다.
  if (!options.unbuilt && qa.enabled && qa.unanswered === 0 && !triedEnough(qa)) reasons.push(UNTRIED_LINE);
  return { ok: reasons.length === 0, reasons, qa };
}
export const UNTRIED_LINE = "해 본 확인이 적어서 완성으로 적지 않았어요. 만든 뒤에 다시 확인하거나, '만들지 않고 닫기'로 닫을 수 있어요.";
/** 써 보기를 실제로 했는가: '지금은 못 봐요'가 아닌 답이 절반 이상이고 좋았던 것이 하나는 있다. 확인 항목이 없으면 묻지 않는다 */
export const triedEnough = (qa: QaProgress) => qa.total === 0 || (qa.pass >= 1 && qa.pass + qa.fail >= Math.ceil(qa.total / 2));
/** 지금 버전이 만들지 않고 닫은 것인가 */
export const closedUnbuilt = (project: LocalProject) => { const state = releaseOf(project); return state.status === "complete" && !!state.history.find((r) => r.version === state.current)?.unbuilt; };
/** "v1 완성" 또는 "v1 닫음" */
export const completeLabel = (project: LocalProject) => `v${releaseOf(project).current} ${closedUnbuilt(project) ? "닫음" : "완성"}`;

/** 사람이 "완성"을 눌렀다. 지금의 설계를 얼려 기록에 남긴다 */
export function completeVersion(project: LocalProject, note: string, now: string, options: { unbuilt?: boolean } = {}): ReleaseState {
  const gate = completionGate(project, options);
  if (!gate.ok) throw new ReleaseError(gate.reasons.join(" "));
  const state = releaseOf(project);
  let design = JSON.stringify(designOf(project));
  // 너무 크면 정밀 목업(가장 큰 덩어리)을 빼고 남긴다. 무엇을 뺐는지는 기록에 적는다
  let trimmed = "";
  if (design.length > MAX_DESIGN_CHARS) { design = JSON.stringify({ ...designOf(project), preciseMockup: null }); trimmed = " (기록이 커서 정밀 목업은 빼고 남겼어요)"; }
  if (design.length > MAX_DESIGN_CHARS) throw new ReleaseError("설계 기록이 너무 커서 얼려 둘 수 없어요. 운영자에게 알려 주세요.");
  // 실제로 올라간 것(성공한 마지막 업로드)을 먼저, 없으면 달그락이 적은 버전
  const firmware = project.firmware?.flashes.filter((f) => f.ok).at(-1)?.version ?? project.firmware?.notes?.version ?? null;
  const record: ReleaseRecord = { version: state.current, completedAt: now, note: `${note.trim()}${trimmed}`.trim(), qa: gate.qa, openIssues: qaOf(project).issues.filter((x) => x.status === "open").map((x) => x.id), firmwareVersion: firmware, design, myWork: myWork(project).text, ...(options.unbuilt ? { unbuilt: true } : {}) };
  return { current: state.current, status: "complete", history: [...state.history.filter((r) => r.version !== state.current), record].slice(-MAX_VERSIONS) };
}

/** "이미 만든 기기"로 v1을 남길 수 있는지. 단계와 QA는 보지 않는다(사람이 실물을 가지고 있다) */
export function declareGate(project: LocalProject): { ok: boolean; reasons: string[] } {
  const state = releaseOf(project);
  const reasons: string[] = [];
  if (state.status === "complete" || state.history.length > 0 || state.current > 1) reasons.push("이미 완성한 버전이 있어요. 고칠 것은 다음 버전으로 이어 가요.");
  if (!project.build?.blueprint.components.length) reasons.push("기기의 부품과 배선이 아직 적혀 있지 않아요. 달그락에게 지금 기기의 부품, 배선, 올라가 있는 코드를 알려 주세요.");
  return { ok: reasons.length === 0, reasons };
}

/**
 * 사람이 "이미 만든 기기"라고 알려 줬다. 지금 적힌 설계를 v1로 얼린다.
 * 대장간 단계나 QA를 거치지 않으므로 기록에 declared를 남긴다. 화면과 달그락은 이 버전을 "사람이 알려 준 것"으로 읽는다.
 */
export function declareBuilt(project: LocalProject, note: string, now: string): ReleaseState {
  const gate = declareGate(project);
  if (!gate.ok) throw new ReleaseError(gate.reasons.join(" "));
  const state = releaseOf(project);
  let design = JSON.stringify(designOf(project));
  if (design.length > MAX_DESIGN_CHARS) design = JSON.stringify({ ...designOf(project), preciseMockup: null });
  if (design.length > MAX_DESIGN_CHARS) throw new ReleaseError("설계 기록이 너무 커서 얼려 둘 수 없어요. 운영자에게 알려 주세요.");
  const firmware = project.firmware?.flashes.filter((f) => f.ok).at(-1)?.version ?? project.firmware?.notes?.version ?? (project.existingDevice?.firmware.trim() || null);
  const record: ReleaseRecord = { version: state.current, completedAt: now, note: note.trim(), qa: qaProgress(qaOf(project)), openIssues: qaOf(project).issues.filter((x) => x.status === "open").map((x) => x.id), firmwareVersion: firmware ? firmware.slice(0, 80) : null, design, declared: { by: "person", at: now } };
  return { current: state.current, status: "complete", history: [record] };
}
/** '다음 버전' 단추가 있는 곳. 화면이 적는 말과 달그락에게 주는 지시문이 같은 문장을 쓴다 */
export const NEXT_VERSION_WHERE = "고칠 것이 있으면 써 보기 탭 맨 아래의 '다음 버전'을 눌러 주세요.";
export const DECLARED_LINE = "사람이 이미 만든 기기라고 알려 준 버전이에요. 달그락이 단계마다 확인한 것은 아니에요.";

/** 사람이 다음 버전을 시작했다. 설계 잠금이 풀리고, QA 결과는 비워진다(고친 뒤 다시 확인) */
export function startNextVersion(project: LocalProject, now: string): { release: ReleaseState; qa: ReturnType<typeof qaOf> } {
  const state = releaseOf(project);
  if (state.status !== "complete") throw new ReleaseError(`${ver(state.current, "이가")} 아직 완성되지 않았어요. 완성한 뒤에 다음 버전을 시작할 수 있어요.`);
  return { release: { ...state, current: state.current + 1, status: "building" }, qa: resetResults(qaOf(project), now) };
}

/** 완성을 되돌린다(잘못 눌렀을 때). 그 버전의 기록을 지우고 다시 만드는 중으로 돌아간다 */
export function reopenVersion(project: LocalProject): ReleaseState {
  const state = releaseOf(project);
  if (state.status !== "complete") throw new ReleaseError("완성으로 적힌 버전이 없어요.");
  return { ...state, status: "building", history: state.history.filter((r) => r.version !== state.current) };
}

export function designAt(project: LocalProject, version: number): ReleaseDesign | null {
  const record = releaseOf(project).history.find((r) => r.version === version);
  if (!record) return null;
  try { return JSON.parse(record.design) as ReleaseDesign; } catch { return null; }
}

/** 지금 버전을 고칠 때 달그락이 읽는 앞 버전의 맥락: 무엇을 만들었고, 만들면서 무엇이 나왔는지 */
export function versionContext(project: LocalProject, version: number): { record: Omit<ReleaseRecord, "design">; design: ReleaseDesign; issues: QaIssue[]; text: string } | null {
  const full = releaseOf(project).history.find((r) => r.version === version);
  const design = designAt(project, version);
  if (!full || !design) return null;
  const { design: _design, ...record } = full;
  // 문제의 지금 상태를 보여 준다(그 뒤에 고쳐졌는지까지)
  const issues = qaOf(project).issues.filter((x) => x.foundInVersion === version);
  const reports = design.assemblyReports.slice(-20).map((r) => `- ${r.step}단계${r.cardId ? ` 카드 ${r.cardId}` : ""}: ${r.text}`);
  const failed = design.qa.items.filter((i) => i.result?.status === "fail").map((i) => `- ${i.title}: ${i.result!.note || "기대와 달랐어요"}`);
  const text = [
    `v${version} — ${record.completedAt.slice(0, 10)} ${record.declared ? "이미 만든 기기로 등록" : "완성"}${record.note ? ` · "${record.note}"` : ""}`,
    record.declared ? `${DECLARED_LINE} 적힌 부품·배선이 실물과 다를 수 있으니, 고치기 전에 바꿀 곳만 실물과 맞춰 봐요. 조립 기록과 QA 결과는 없어요.` : "",
    record.qa.enabled ? `QA: ${record.qa.total}개 중 통과 ${record.qa.pass} · 실패 ${record.qa.fail} · 건너뜀 ${record.qa.skipped}` : "QA 체크리스트 없이 완성했어요.",
    record.firmwareVersion ? `펌웨어: ${record.firmwareVersion}` : "",
    design.blueprint ? `회로: ${design.blueprint.board} · ${design.blueprint.components.map((c) => `${c.ref} ${c.valueOrModel}`).join(", ")}` : "",
    design.housing ? `하우징: ${design.housing.regions.map((r) => `${r.name}(${r.method}${r.join.length ? `, ${r.join.map((j) => `${j.to}에 ${j.method}`).join("·")}` : ""})`).join(" / ")}` : "",
    design.assembly ? `조립: ${design.assembly.steps.map((s, i) => `${i + 1}. ${s.title}`).join(" → ")}` : "",
    failed.length ? `QA에서 실패한 것:\n${failed.join("\n")}` : "",
    issues.length ? `이 버전에서 나온 문제:\n${issues.map((x) => `- [${x.id}] (${x.severity}, ${x.owner}, ${x.status === "open" ? "열림" : x.status === "fixed" ? `v${x.fixedInVersion}에서 고침` : "고치지 않기로 함"}) ${x.title}: ${x.detail}`).join("\n")}` : "이 버전에서 적힌 문제는 없어요.",
    reports.length ? `조립하며 사람이 보낸 것:\n${reports.join("\n")}` : ""
  ].filter(Boolean).join("\n");
  return { record, design, issues, text };
}

/** 달그락과 화면이 읽는 요약(얼린 설계 본문은 뺀다) */
export function releaseSummary(project: LocalProject) {
  const state = releaseOf(project);
  const gate = completionGate(project);
  return {
    version: state.current, status: state.status,
    canComplete: gate.ok, completeBlockedBy: state.status === "complete" ? [] : gate.reasons,
    // 이미 만든 기기로 들여온 설계가 있을 때만 "이미 만든 기기" 문이 열린다
    canDeclareBuilt: !!project.existingDevice && declareGate(project).ok,
    history: state.history.map(({ design: _design, ...r }) => r)
  };
}

/** 완성된 동안 거절되는 도구: 설계를 바꾸는 것. 기록·조회·QA·문제 적기는 그대로 된다 */
export const RELEASE_LOCKED_TOOLS = new Set([
  "record_brainstorm", "set_build_plan", "submit_circuit", "set_precise_mockup", "set_body_shapes", "set_product_form", "set_housing_plan", "set_housing_options", "record_ready_made", "set_power_budget",
  "set_test_plan", "set_safety_review", "set_data_contract", "set_assembly_guide", "expand_assembly_step", "reset_project_stage",
  "write_dev_spec", "set_design_finish", "propose_design_change", "set_qa_checklist", "set_firmware_notes", "set_unit_setup", "register_existing_device", "put_project_file"
]);
export const releaseLockMessage = (version: number) => `이 프로젝트는 ${ver(version, "으로")} 완성돼 있어서 설계를 바꿀 수 없어요. 고칠 것이 있으면 report_qa_issue로 문제를 적어 두고, 사람에게 이렇게 안내해 주세요: "${NEXT_VERSION_WHERE}" 그러면 v${version}의 기록을 보면서(get_version_context) 고칠 수 있어요.`;
