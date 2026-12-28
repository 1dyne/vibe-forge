import { boardOf, upsertCards } from "./board";
import type { AgentId, LocalProject } from "./project-types";
import { withHardwareLead, workflowFor } from "./workflow";

// 아이디어 분석: 아이디어를 받으면 "어떤 개발이 얼마나 들어가는 프로젝트인지"를 먼저 보여 준다.
//   - 전체를 100으로 놓고 영역(전자 회로·기구·소프트웨어·디자인)마다 비율
//   - 영역마다 들어가는 항목과 항목의 난이도(불꽃 1~5)
//   - 대장 달그락의 총평: 전체 난이도와 "무엇이 채워지면 더 쉬워지는지"
// 사람이 이 정리를 보고 '설계 받기'를 눌러야 영역별 작업(형태·설계도·회로…)이 시작된다.
// 이 파일은 계산과 검사만 한다. 저장은 set_project_scope(lib/tools/scope-tools.ts), 화면은 app/analysis-view.tsx.

/** 영역. room은 그 영역의 일을 맡는 달그락(방) */
export const AREAS = {
  ee: { label: "전자 회로", short: "HW-EE", group: "하드웨어", room: "hw", covers: "보드, 센서, 전원, 배선" },
  me: { label: "기구·하우징", short: "HW-ME", group: "하드웨어", room: "me", covers: "몸체, 고정, 움직이는 구조" },
  sw: { label: "소프트웨어", short: "SW", group: "소프트웨어", room: "sw", covers: "펌웨어, 앱·웹, 서버, 알고리즘" },
  id: { label: "디자인", short: "ID", group: "제품 디자인", room: "id", covers: "모양, 사용 경험" }
} as const satisfies Record<string, { label: string; short: string; group: string; room: AgentId; covers: string }>;
export type AreaKey = keyof typeof AREAS;
export const AREA_ORDER: AreaKey[] = ["ee", "me", "sw", "id"];

/** 항목의 하위 구분. 주로 소프트웨어 안에서 쓴다 */
export const ITEM_KINDS = { firmware: "펌웨어", app: "앱·웹", server: "서버", algorithm: "알고리즘", circuit: "회로", power: "전원", structure: "구조", form: "모양", experience: "사용 경험", other: "기타" } as const;
export type ItemKind = keyof typeof ITEM_KINDS;

export type Flames = 1 | 2 | 3 | 4 | 5;
export type AnalysisItem = {
  name: string;
  /** 한 줄 설명 */
  desc: string;
  flames: Flames;
  kind?: ItemKind;
  /** 왜 어려운지 (있으면) */
  whyHard?: string;
  /** 이게 채워지면 쉬워져요 (예: 공개된 코드를 가져오면, 이 센서를 쓰면) */
  easierIf?: string;
};
export type AnalysisArea = { area: AreaKey; percent: number; items: AnalysisItem[] };
export type IdeaAnalysis = {
  /** 네 영역이 항상 순서대로 들어 있다(해당 없는 영역은 0%, 항목 없음). 비율의 합은 100 */
  areas: AnalysisArea[];
  /** 대장 달그락의 총평 */
  chief: { flames: Flames; comment: string; easierIf: string[] };
  updatedAt: string;
};
export type AnalysisInput = { areas: AnalysisArea[]; chief: IdeaAnalysis["chief"] };

/** "할 수 없다"로 닫는 말투. 거절하지는 않고 고쳐 쓰라고 돌려준다(오탐이 있을 수 있어 막지는 않는다) */
const CLOSED = /할 수 없(어요|습니다|다)|불가능(해요|합니다|하다)|못 만들(어요|습니다)|만들 수 없(어요|습니다|다)|포기하/;

/** 저장 전 검사. errors가 있으면 저장하지 않는다 */
export function checkAnalysis(input: AnalysisInput): { errors: string[]; notes: string[] } {
  const errors: string[] = [];
  const notes: string[] = [];
  const seen = new Set<string>();
  for (const a of input.areas) {
    if (seen.has(a.area)) errors.push(`영역 '${AREAS[a.area].short}'가 두 번 있어요. 한 영역에 항목을 모아 주세요.`);
    seen.add(a.area);
    if (!Number.isInteger(a.percent) || a.percent < 0 || a.percent > 100) errors.push(`'${AREAS[a.area].short}'의 비율(${a.percent})은 0~100 사이의 정수여야 해요.`);
    if (a.percent > 0 && !a.items.length) errors.push(`'${AREAS[a.area].short}'는 ${a.percent}%인데 들어가는 항목이 없어요. 항목을 하나 이상 적어 주세요.`);
    if (a.percent === 0 && a.items.length) errors.push(`'${AREAS[a.area].short}'는 0%인데 항목이 ${a.items.length}개 있어요. 비율을 주거나 항목을 빼 주세요.`);
    const names = new Set<string>();
    for (const item of a.items) {
      if (names.has(item.name)) errors.push(`'${AREAS[a.area].short}'에 같은 이름의 항목 '${item.name}'이 두 번 있어요.`);
      names.add(item.name);
      if (item.flames >= 4 && !item.easierIf?.trim()) notes.push(`'${item.name}'은 불꽃 ${item.flames}개인데 "이게 채워지면 쉬워져요"(easierIf)가 비어 있어요. 공개된 코드, 완성된 모듈, 다른 센서처럼 쉬워지는 길을 적어 주세요.`);
    }
  }
  const sum = input.areas.reduce((s, a) => s + a.percent, 0);
  if (sum !== 100) errors.push(`영역 비율의 합이 ${sum}이에요. 전체를 100으로 놓고 다시 나눠 주세요 (${input.areas.map((a) => `${AREAS[a.area].short} ${a.percent}`).join(" + ")} = ${sum}).`);
  if (!input.chief.easierIf.length) errors.push("대장 총평에 '무엇이 채워지면 더 쉬워지는지'(chief.easierIf)가 하나 이상 있어야 해요.");
  if (CLOSED.test(input.chief.comment)) notes.push("대장 총평이 '할 수 없다'는 말로 읽혀요. 막는 말 대신 어떤 부분이 채워지면 더 쉽게 할 수 있는지로 고쳐 주세요.");
  return { errors, notes };
}

/** 네 영역을 순서대로 채운 모양으로 맞춘다(빠진 영역은 0%) */
export function normalizeAnalysis(input: AnalysisInput, now = new Date().toISOString()): IdeaAnalysis {
  const by = new Map(input.areas.map((a) => [a.area, a]));
  return { areas: AREA_ORDER.map((area) => by.get(area) ?? { area, percent: 0, items: [] }), chief: input.chief, updatedAt: now };
}

export const analysisOf = (project: Pick<LocalProject, "scope">): IdeaAnalysis | null => project.scope?.analysis ?? null;

/** 달그락에게 돌려주는 한 줄 요약 */
export const analysisLine = (a: IdeaAnalysis) => a.areas.filter((x) => x.percent > 0).map((x) => `${AREAS[x.area].short} ${x.percent}%`).join(" · ");

// ── 설계 받기 문 ─────────────────────────────────────────────────────────
// 새 프로젝트는 buildStart 표시를 달고 태어난다(startedAt: null). 사람이 '설계 받기'를 누르면 startedAt이 찬다.
// 이 표시가 없는 프로젝트는 문이 생기기 전에 만든 것이라 "이미 시작한 것"으로 본다(막지 않는다).
// 표시가 있어도 형태·설계도·회로 같은 설계가 이미 있으면 이미 시작한 것이다.
export type BuildStart = { startedAt: string | null; by?: "person" | "instruction" };
export type GateState = "started" | "legacy" | "need_analysis" | "need_person" | "need_declare";

const hasDesign = (p: LocalProject) => !!(p.productForm || p.buildPlan || p.build || p.assembly || p.housing);

export function gateState(p: LocalProject): GateState {
  if (p.buildStart?.startedAt) return "started";
  // 이미 만든 기기를 달그락이 적어 두기만 한 상태. 사람이 "이미 만든 기기예요"를 누르기 전에는 아무것도 열지 않는다
  if (p.existingDevice && !p.existingDevice.declaredAt) return "need_declare";
  if (!p.buildStart || hasDesign(p)) return "legacy";
  return analysisOf(p) ? "need_person" : "need_analysis";
}
/**
 * 다음에 보내는 말이 분석을 만드는 무거운 턴인가: 분석이 아직 없고, 대장이 마지막 말에서 먼저 물을 것을 물었다.
 * 화면은 보내기 전에 값과 시간의 어림을 보이고(app/helper-composer.tsx), 서버는 걸음 표시와 표본을 이 종류로 남긴다.
 */
export function awaitingFirstAnswers(p: Pick<LocalProject, "messages" | "buildStart" | "scope" | "existingDevice"> & Partial<LocalProject>): boolean {
  if (gateState(p as LocalProject) !== "need_analysis") return false;
  // 방금 보낸 내 말이 이미 기록에 있어도 같다: 대장의 마지막 말을 본다
  const last = [...p.messages].reverse().find((m) => (m.channel ?? "main") === "main" && m.role === "assistant");
  return !!last && /[?？]/.test(last.text);
}
export const gateOpen = (p: LocalProject) => { const s = gateState(p); return s === "started" || s === "legacy"; };

/**
 * 아이디어 정리가 끝났나: 분석이 저장돼 있고, 사람이 '설계 받기'를 눌렀다(buildStart.startedAt).
 * '조립 설명서 받기'는 이때부터 권한다. 그 전에는 화면에 카드도, 입력칸의 권하는 말도 내지 않는다.
 * 설계 받기 문이 생기기 전에 만든 프로젝트(buildStart 표시가 없다)는 누를 단추가 없으므로, 분석이 저장돼 있으면 끝난 것으로 본다.
 */
export const ideaBuildingDone = (p: LocalProject) => !!analysisOf(p) && gateOpen(p);

/** 설계 받기 전에는 거절되는 도구: 영역별 설계를 만드는 것. 분석·참고 링크·체크리스트·기록·조회는 그대로 된다 */
export const BUILD_GATED_TOOLS = new Set([
  "set_product_form", "set_build_plan", "submit_circuit", "set_precise_mockup", "set_body_shapes", "set_housing_plan", "set_power_budget",
  "set_test_plan", "set_safety_review", "set_data_contract", "set_assembly_guide", "set_work_board",
  "write_dev_spec", "set_design_finish", "set_firmware_notes", "set_housing_options", "record_ready_made", "set_unit_setup"
]);

export function gateMessage(state: GateState): string {
  if (state === "need_declare") return "이미 만든 기기를 적어 두기만 했어요. 사용자에게 이렇게 안내해 주세요: \"상상하기 탭에서 '이미 만든 기기예요'를 눌러 주세요.\" 사람만 누를 수 있고, 누르기 전에는 영역별 작업을 저장하지 않아요.";
  return state === "need_analysis"
    ? "아직 아이디어 분석이 없어요. 먼저 set_project_scope로 영역별 비율과 항목, 대장 총평(analysis)을 저장해 주세요. 그다음 사용자가 아이디어 정리를 보고 '설계 받기'를 눌러야 영역별 작업을 할 수 있어요."
    : "아직 설계를 시작하지 않았어요. 사용자에게 이렇게 안내해 주세요: \"아이디어 정리를 보고 설계 받기를 눌러 주세요.\" 설계 받기는 사람만 누를 수 있어요. 누르기 전에는 영역별 작업(형태·설계도·회로 등)을 저장하지 않아요. 그동안 분석을 고치거나(set_project_scope), 참고 링크와 체크리스트를 받을 수는 있어요.";
}

/** get_project의 "다음에 할 일"에 쓰는 글. 문이 열려 있으면 null */
export function gateNext(p: LocalProject): string | null {
  const state = gateState(p);
  if (state === "need_declare") return "이미 만든 기기를 적어 뒀어요. 사용자가 상상하기 탭의 '이미 만든 기기예요'를 누르면 v1로 남고 고칠 수 있어요(사람만 누를 수 있어요). 한 줄로 안내하세요.";
  if (state === "need_analysis") return "① 설계 자체를 바꾸는데 아직 모르는 것이 있으면 한 번만(질문 3개까지, 선택지와 '알아서 정해 주세요' 포함) 묻고, 전문 분야면 사전 조사를 한 뒤 아이디어 분석을 보여 주세요. 아이디어가 구체적이거나 사용자가 그냥 진행하라고 했으면 바로 분석해요: set_project_scope에 급·기능 블록과 함께 analysis(영역별 비율 합 100, 영역마다 항목과 불꽃 1~5, 대장 총평과 '무엇이 채워지면 더 쉬워지는지')를 넣어요. 나머지 모르는 것은 가정으로 두고, 무엇을 가정했는지 말해요. ② 사용자가 화면의 '설계 받기'를 누르면 영역별 작업(체크리스트 → 형태 → 설계도 → 회로)을 시작해요. 그 전에는 설계 도구가 거절돼요.";
  if (state === "need_person") return "아이디어 분석을 저장했어요. 사용자가 '설계 정리'를 보고 '설계 받기'를 누르면 영역별 작업이 열려요(사람만 누를 수 있어요). 이 안내는 분석을 처음 저장한 턴에 한 번만 하고, 이미 했으면 사용자가 다음 순서를 묻기 전에는 되풀이하지 않아요. 사용자가 아이디어를 더 이야기하면 대화로 답하고, 방향이 정해졌을 때 set_project_scope로 분석을 한 번 고쳐요. 모양이나 위치를 보여 주려면 show_concept를 써요(설계 받기 전에도 돼요). 기다리는 동안 참고 링크(record_reference)와 체크리스트(get_checklist)는 받아도 돼요.";
  return null;
}

// 화면(브라우저)도 이 파일을 읽으므로 node 모듈을 쓰지 않는다. 같은 영역·같은 이름이면 같은 id가 나오면 된다
function nameKey(name: string): string {
  let h = 2166136261;
  for (let i = 0; i < name.length; i++) { h ^= name.charCodeAt(i); h = Math.imul(h, 16777619); }
  return (h >>> 0).toString(16).padStart(8, "0");
}
const cardId = (area: AreaKey, name: string) => `an-${area}-${nameKey(name)}`;

/**
 * 분석의 항목을 영역별 방의 작업 카드로 나눠 넣는다. 이미 있는 카드(같은 영역·같은 이름)는 건드리지 않는다.
 * 그 영역의 달그락이 팀에 없으면 팀에 넣는다. 넣은 카드 수를 돌려준다.
 */
export function seedAnalysisCards(p: LocalProject, now = new Date().toISOString()): number {
  const analysis = analysisOf(p);
  if (!analysis) return 0;
  const board = boardOf(p);
  const have = new Set(board.cards.map((c) => c.id));
  const fresh = analysis.areas.flatMap((a) => a.items.map((item) => ({ a, item, id: cardId(a.area, item.name) }))).filter((x) => !have.has(x.id));
  if (!fresh.length) return 0;
  const w = workflowFor(p);
  w.activeAgents = withHardwareLead([...new Set<AgentId>([...w.activeAgents, ...fresh.map((x) => AREAS[x.a.area].room)])]);
  p.workflow = w;
  // upsertCards는 넘긴 순서로 order를 다시 매긴다. 있던 카드 뒤에 붙도록 번호를 민다
  const base = board.cards.reduce((m, c) => Math.max(m, c.order + 1), 0);
  const next = upsertCards(board, fresh.map(({ a, item, id }) => ({
    id, owner: AREAS[a.area].room, title: item.name.slice(0, 80),
    detail: [`[${AREAS[a.area].short}${item.kind ? ` · ${ITEM_KINDS[item.kind]}` : ""}] ${item.desc}`, `난이도 5 중 ${item.flames}`, item.whyHard ? `어려운 점: ${item.whyHard}` : "", item.easierIf ? `이게 채워지면 쉬워져요: ${item.easierIf}` : ""].filter(Boolean).join("\n")
  })), w.activeAgents, "chief", now);
  const ids = new Set(fresh.map((x) => x.id));
  let i = 0;
  p.board = { ...next, cards: next.cards.map((c) => ids.has(c.id) ? { ...c, order: base + i++ } : c) };
  return fresh.length;
}

/**
 * 사람이 설계를 시작한다. 화면의 '설계 받기' 단추(by person)나 '조립 설명서 받기' 단추(by instruction)에서만 부른다.
 * AI가 부르는 도구에는 이 함수로 가는 길이 없다.
 */
export function startBuild(p: LocalProject, by: "person" | "instruction", now = new Date().toISOString()): { already: boolean; cards: number } {
  if (gateOpen(p)) return { already: true, cards: 0 };
  // by "instruction"은 예전 기록을 읽기 위해 남긴 값이다. 지금은 조립 설명서 단추가 설계 받기를 대신하지 않는다(분석을 먼저 보여 준다).
  // 그 턴이 분석을 먼저 저장하고, 저장할 때 항목이 방으로 나뉜다(scope-tools).
  if (by === "person" && !analysisOf(p)) throw new Error("아이디어 정리가 아직 없어요. 달그락에게 만들고 싶은 것을 말해 분석을 먼저 받아 주세요.");
  p.buildStart = { startedAt: now, by };
  return { already: false, cards: seedAnalysisCards(p, now) };
}

/** 사람이 '설계 받기'를 누르면 화면이 대신 보내는 말. 따로 입력하지 않아도 달그락이 바로 이어서 진행한다 */
export const BUILD_CONTINUE_TEXT = "설계를 만들어 주세요.\n\n— 달그락이 붙인 맥락 —\n모르는 건 묻지 말고 처음 만드는 사람 기준으로 정하고, 가정한 건 표시해 주세요.";
/** 대장간에 들어왔는데 조립 가이드가 아직 없을 때 화면이 대신 보내는 말. 안내만 하고 아무 일도 안 일어나는 일이 없게 한다 */
export const ASSEMBLY_START_TEXT = "조립 가이드를 만들어 주세요";
