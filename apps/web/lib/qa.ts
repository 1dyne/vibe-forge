import type { AgentId, LocalProject } from "./project-types";
import { hasUnits, linksOf, LINK_LABEL, unitsOf, WIRED } from "./units";
import { findCard } from "./parts/catalog";
import { hasBatteryPart } from "./provisional";

// 제작 후 QA: 만든 물건이 "책상에서 한 번 켜졌다"를 넘어 "써도 된다"인지 확인하는 체크리스트와,
// 확인하다 나온 문제의 기록.
//
// 처음 만드는 사람은 무엇을 확인해야 하는지 모른다. 그래서 사람이 QA를 켜면 서버가 프로젝트에
// 있는 것(전지, 센서, 하우징, 앱)을 보고 기본 항목을 만들고, 달그락이 이 물건에만 해당하는 항목을
// 더하고, 사람도 직접 더한다. 통과·실패만으로는 "되긴 하는데 불편하다", "값이 흔들린다"를 적을 곳이
// 없으므로 문제(issue)를 따로 둔다. 문제는 다음 버전(v2)의 할 일이 된다.
//
// 값 없이 통과로 바뀌는 항목은 없다. 범위가 있는 항목은 서버가 판정한다.
// 이 파일은 계산만 한다(Node 모듈 없음). id와 시각은 부르는 쪽이 준다.

export type QaArea = "power" | "function" | "stability" | "calibration" | "fault" | "firmware" | "fit" | "durability" | "usability" | "app" | "safety";
export const QA_AREA_LABEL: Record<QaArea, string> = {
  power: "전원", function: "핵심 동작", stability: "값이 안정적인지", calibration: "보정", fault: "고장 났을 때", firmware: "펌웨어",
  fit: "맞춤과 조립", durability: "튼튼함", usability: "처음 쓰는 사람", app: "앱", safety: "안전"
};
export const QA_AREAS = Object.keys(QA_AREA_LABEL) as QaArea[];

export type QaMeasure = { what: string; unit: string; min?: number | null; max?: number | null; /** 이 시간 동안 범위 안에 머물러야 한다 */ holdSec?: number | null };
export type QaResult = { status: "pass" | "fail" | "skipped"; note: string; value?: number | null; at: string; by: "person" | "agent" };
export type QaItem = {
  id: string;
  area: QaArea;
  title: string;
  /** 사람이 할 동작. 한 문장에 동작 하나 */
  how: string;
  /** 정상이면 무엇이 보이는지 */
  expect: string;
  /** 누가 만든 항목인지. server = 프로젝트 내용에서 서버가 만든 기본 항목 */
  by: "server" | "agent" | "person";
  measure?: QaMeasure;
  /** 잴 것이 없는 항목을 통과로 적을 때 남겨야 하는 것. note = 본 것을 한 줄로(기본), photo = 사진을 찍고 무엇이 찍혔는지·어디에 뒀는지. 예전 항목에는 없다(note로 읽는다) */
  proof?: "note" | "photo";
  result?: QaResult;
};

/** 이 항목을 통과로 적으려면 무엇이 있어야 하는지. 값 없이 통과로 바뀌는 항목은 없다 */
export type QaNeed = { kind: "value" | "photo" | "note"; ask: string };
export function qaNeeds(item: Pick<QaItem, "measure" | "proof">): QaNeed {
  if (item.measure) return { kind: "value", ask: `잰 값이 필요해요 (${item.measure.what}, 단위 ${item.measure.unit})` };
  if (item.proof === "photo") return { kind: "photo", ask: "사진을 찍고, 사진에 무엇이 보이는지와 어디에 뒀는지 적어 주세요" };
  return { kind: "note", ask: "무엇을 보았는지 한 줄로 적어 주세요" };
}

export type QaIssueKind = "design" | "guide" | "part" | "firmware" | "software" | "usability";
export const QA_ISSUE_KIND_LABEL: Record<QaIssueKind, string> = { design: "설계가 틀림", guide: "안내가 틀림", part: "부품 차이", firmware: "펌웨어", software: "앱·소프트웨어", usability: "쓰기 불편함" };
export type QaIssue = {
  id: string;
  /** 어느 항목을 확인하다 나왔는지 (항목과 무관하게 적은 문제는 null) */
  itemId: string | null;
  /** 조립 가이드의 어느 단계에서 나왔는지 (1부터, 없으면 null) */
  step?: number | null;
  kind: QaIssueKind;
  /** must = 고치지 않으면 못 쓴다, should = 고치면 좋다, nice = 다음에 여유 있을 때 */
  severity: "must" | "should" | "nice";
  /** 이 문제를 맡을 달그락 */
  owner: AgentId;
  title: string;
  detail: string;
  foundInVersion: number;
  status: "open" | "fixed" | "wontfix";
  fixedInVersion?: number;
  resolution?: string;
  at: string;
  by: "person" | "agent";
};

export type QaState = { enabled: boolean; items: QaItem[]; issues: QaIssue[]; updatedAt: string | null };
export class QaError extends Error {}

export const emptyQa = (): QaState => ({ enabled: false, items: [], issues: [], updatedAt: null });
export const qaOf = (project: Pick<LocalProject, "qa">): QaState => project.qa ?? emptyQa();

type Facts = { hasBoard: boolean; battery: boolean; sensors: string[]; housing: boolean; app: boolean; firmware: boolean; core: string };
function facts(project: LocalProject): Facts {
  const components = project.build?.blueprint.components ?? [];
  const cards = components.map((c) => ({ c, card: findCard(c.catalogId) }));
  return {
    hasBoard: cards.some((x) => x.card?.type === "board") || !!project.build?.blueprint.board,
    // 전지가 실제로 있을 때만(USB 어댑터나 전원 단자는 전지가 아니다)
    battery: project.power?.source.kind === "battery" || (project.power?.source.kind == null && hasBatteryPart(components)),
    sensors: cards.filter((x) => x.card?.type === "sensor" || /sensor|센서|로드셀|load ?cell|hx711/i.test(`${x.c.type} ${x.c.valueOrModel}`)).map((x) => x.c.ref),
    housing: !!project.housing?.regions.length || !!project.productForm,
    // 앱이나 화면이 실제로 있을 때만(펌웨어만 있는 물건에 '앱을 처음부터 끝까지'를 묻지 않는다)
    app: !!project.swInterface && project.swInterface.transport !== "none",
    firmware: !!project.build?.blueprint.firmware,
    core: project.workflow?.profile?.coreBehavior?.trim() ?? ""
  };
}

/** 프로젝트에 있는 것을 보고 서버가 만드는 기본 항목. 같은 프로젝트에서는 늘 같은 id가 나온다 */
export function baselineItems(project: LocalProject): QaItem[] {
  const f = facts(project);
  const items: QaItem[] = [];
  const add = (key: string, area: QaArea, title: string, how: string, expect: string, measure?: QaMeasure) => items.push({ id: `base:${key}`, area, title, how, expect, by: "server", ...(measure ? { measure } : {}) });
  if (f.hasBoard) add("power-soak", "power", "10분 동안 켜 두기", "전원을 넣고 아무것도 건드리지 않은 채 10분 동안 둬요. 그 사이 부품을 손등으로 살짝 대 봐요.", "꺼지거나 저절로 다시 켜지지 않고, 손을 댈 수 없을 만큼 뜨거운 부품이 없어요.");
  if (f.hasBoard) add("power-cycle", "power", "껐다 켜기 다섯 번", "전원을 뺐다가 다시 넣기를 다섯 번 해요.", "다섯 번 모두 같은 모습으로 켜져요.");
  add("core-3x", "function", "핵심 동작을 처음부터 끝까지 세 번", f.core ? `"${f.core}"을(를) 처음부터 끝까지 세 번 해 봐요.` : "이 물건이 해야 하는 가장 중요한 일을 처음부터 끝까지 세 번 해 봐요.", "세 번 모두 기대한 대로 돼요.");
  if (f.sensors.length) add("stable-30s", "stability", "가만히 둔 값 30초 보기", "아무것도 건드리지 않고 화면에 나오는 값을 30초 동안 봐요.", "값이 좁은 범위 안에 머물러요. 얼마나 좁아야 하는지는 달그락이 이 물건에 맞게 정해 줘요.");
  if (f.sensors.length) add("calibration-keeps", "calibration", "보정이 남아 있는지", "보정(또는 영점)을 한 뒤 전원을 껐다 켜고, 같은 것을 다시 재요.", "껐다 켜기 전과 같은 값이 나와요.");
  if (f.sensors.length) add("fault-unplug", "fault", "센서 선이 빠졌을 때", "전원을 뺀 상태에서 센서 선 하나를 빼고, 다시 전원을 넣어요. 확인한 뒤에는 전원을 빼고 선을 다시 꽂아요.", "엉뚱한 값을 보여 주는 대신, 고장이라는 표시(불빛 색이나 화면 글)가 나와요.");
  if (f.firmware) add("firmware-version", "firmware", "마지막 코드인지", "만들기의 '코드 올리기'에서 마지막으로 올린 때를 봐요.", "코드를 고친 뒤에 다시 올렸어요.");
  // 장치가 여럿이면: 장치마다 혼자 확인 → 올라가 있는 코드 → 서로 이은 뒤 (lib/units.ts)
  const blueprint = project.build?.blueprint;
  const units = hasUnits(blueprint) ? unitsOf(blueprint) : [];
  if (units.length > 1 || units.some((u) => u.count > 1)) {
    for (const u of units) {
      add(`unit-alone:${u.id}`, "function", `${u.name}만 혼자 켜 보기`, `다른 장치와 잇는 선을 뺀 채로 ${u.name}(${u.board})만 전원을 넣고, 이 장치가 맡은 일(${u.role})을 해 봐요.`, "다른 장치 없이도 켜지고, 맡은 일을 해요. 안 되면 잇기 전에 이 장치부터 고쳐요.");
      add(`unit-firmware:${u.id}`, "firmware", `${u.name}에 올라가 있는 코드 확인`, u.count > 1 ? `${u.name} ${u.count}대(${u.instances.map((i) => i.label).join(", ")})에 각각 어떤 버전이 올라가 있는지, 번호가 서로 다른지 확인해요.` : `${u.name}에 지금 올라가 있는 코드가 어떤 것인지 확인해요(업로드 화면의 기록).`, u.count > 1 ? "모두 달그락에 기록된 것과 같은 버전이고, 한 대마다 번호가 달라요." : "달그락에 기록된 것과 같은 버전이에요.");
    }
    for (const l of linksOf(blueprint)) {
      const a = units.find((u) => u.id === l.from), b = units.find((u) => u.id === l.to);
      if (!a || !b) continue;
      add(`unit-link:${l.id}`, "function", `${a.name}와 ${b.name}를 이은 뒤`, WIRED.includes(l.kind) ? `두 장치의 전원을 모두 뺀 상태에서 ${LINK_LABEL[l.kind]} 선과 접지(GND)를 잇고, 전원을 넣어 서로 주고받는지 봐요.` : `두 장치를 모두 켜고 ${LINK_LABEL[l.kind]}로 서로 주고받는지 봐요.`, "한쪽이 보낸 것을 다른 쪽이 받아요. 한쪽을 껐다 켜도 다시 이어져요.");
    }
  }
  if (f.housing) add("fit-shake", "fit", "가볍게 흔들기", "케이스를 닫은 채로 손에 들고 가볍게 흔들어요.", "안에서 부품이 움직이는 소리가 나지 않고, 뚜껑이나 판이 뜨지 않아요.");
  if (f.housing && f.hasBoard) add("fit-usb", "fit", "케이블 꽂고 빼기", "USB 데이터 케이블을 다섯 번 꽂았다 빼요.", "보드가 안쪽으로 밀리지 않고, 케이블이 끝까지 들어가요.");
  add("strain", "durability", "선을 살짝 당기기", "밖으로 나온 선과 케이블을 손가락으로 살짝 당겨요.", "선이 빠지거나 납땜한 곳이 움직이지 않아요.");
  add("first-user", "usability", "처음 보는 사람이 써 보기", "이 물건을 처음 보는 사람에게 설명 없이 써 보게 하고, 막힌 곳을 지켜봐요.", "도움 없이 핵심 동작을 해내요. 막힌 곳이 있으면 문제로 적어요.");
  if (f.app) add("app-flow", "app", "앱을 처음부터 끝까지", "앱을 새로 열어서 기기와 연결하고, 핵심 화면을 끝까지 써 봐요.", "막히는 화면이 없고, 다음에 무엇을 눌러야 하는지 알 수 있어요.");
  if (f.app) add("app-reconnect", "app", "연결이 끊겼다 다시 붙을 때", "쓰는 도중에 기기 전원을 껐다 켜요.", "앱이 끊긴 것을 알려 주고, 다시 연결돼요.");
  if (f.battery) add("battery-charge", "safety", "충전 지켜보기", "불에 타지 않는 바닥에서 충전을 시작하고, 처음 30분은 옆에서 지켜봐요.", "전지와 충전 모듈이 따뜻한 정도를 넘지 않고, 전지가 부풀지 않아요.");
  return items;
}

/** QA를 켜거나 끈다. 켤 때 기본 항목을 채운다(이미 있는 결과는 지킨다) */
export function toggleQa(state: QaState, project: LocalProject, enabled: boolean, now: string): QaState {
  if (!enabled) return { ...state, enabled: false, updatedAt: now };
  return { ...mergeItems(state, baselineItems(project), "server"), enabled: true, updatedAt: now };
}

function mergeItems(state: QaState, incoming: QaItem[], source: QaItem["by"]): QaState {
  const old = new Map(state.items.map((i) => [i.id, i]));
  // 같은 출처의 예전 항목은 새 목록으로 바꾸되, 결과가 있는 항목은 남긴다(확인한 기록을 지우지 않는다)
  const kept = state.items.filter((i) => i.by !== source || (!incoming.some((n) => n.id === i.id) && !!i.result));
  const merged = incoming.map((n) => {
    const prev = old.get(n.id);
    // 방법이나 기준이 바뀌면 예전 결과는 그 기준으로 낸 것이 아니므로 버린다
    const same = prev && prev.how === n.how && prev.expect === n.expect && JSON.stringify(prev.measure ?? null) === JSON.stringify(n.measure ?? null);
    return { ...n, by: source, ...(same && prev.result ? { result: prev.result } : {}) };
  });
  const order = (i: QaItem) => QA_AREAS.indexOf(i.area);
  return { ...state, items: [...kept, ...merged].sort((a, b) => order(a) - order(b)) };
}

export type AgentItemInput = { id: string; area: QaArea; title: string; how: string; expect: string; measure?: QaMeasure; proof?: "note" | "photo" };
/** 달그락이 이 물건에 맞는 항목을 정한다. 기본 항목(base:)의 id를 쓰면 그 항목의 방법·기준을 이 물건에 맞게 고친다 */
export function setAgentItems(state: QaState, items: AgentItemInput[], now: string): QaState {
  if (!state.enabled) throw new QaError("사람이 아직 QA 체크리스트를 켜지 않았어요. 대시보드의 QA에서 켜 달라고 안내해 주세요.");
  const ids = new Set<string>();
  for (const item of items) {
    if (ids.has(item.id)) throw new QaError(`항목 id가 겹쳐요: ${item.id}`);
    ids.add(item.id);
    if (item.id.startsWith("mine:")) throw new QaError("mine: 으로 시작하는 id는 사람이 더한 항목이에요. 다른 id를 써 주세요.");
    if (item.measure && item.measure.min != null && item.measure.max != null && item.measure.min > item.measure.max) throw new QaError(`${item.id}: 최솟값이 최댓값보다 커요.`);
  }
  const overrides = items.filter((i) => i.id.startsWith("base:"));
  for (const o of overrides) if (!state.items.some((i) => i.id === o.id)) throw new QaError(`${o.id}는 이 프로젝트의 기본 항목이 아니에요.`);
  let next = mergeItems(state, items.filter((i) => !i.id.startsWith("base:")).map((i) => ({ ...i, by: "agent" as const })), "agent");
  next = { ...next, items: next.items.map((i) => { const o = overrides.find((x) => x.id === i.id); if (!o) return i; const changed = o.how !== i.how || o.expect !== i.expect || JSON.stringify(o.measure ?? null) !== JSON.stringify(i.measure ?? null); return { ...i, title: o.title, how: o.how, expect: o.expect, ...(o.measure ? { measure: o.measure } : {}), ...(o.proof ? { proof: o.proof } : {}), ...(changed ? { result: undefined } : {}) }; }) };
  return { ...next, updatedAt: now };
}

export function addPersonItem(state: QaState, input: { id: string; area: QaArea; title: string; how: string; expect: string }, now: string): QaState {
  if (!state.enabled) throw new QaError("QA 체크리스트를 먼저 켜 주세요.");
  if (state.items.filter((i) => i.by === "person").length >= 30) throw new QaError("직접 더한 항목은 30개까지 둘 수 있어요.");
  return { ...state, items: [...state.items, { ...input, id: `mine:${input.id}`, by: "person" }], updatedAt: now };
}

export function removePersonItem(state: QaState, itemId: string, now: string): QaState {
  const item = state.items.find((i) => i.id === itemId);
  if (!item || item.by !== "person") throw new QaError("직접 더한 항목만 지울 수 있어요.");
  return { ...state, items: state.items.filter((i) => i.id !== itemId), updatedAt: now };
}

const AREA_OWNER: Record<QaArea, AgentId> = { power: "hw", function: "chief", stability: "hw", calibration: "hw", fault: "hw", firmware: "hw", fit: "me", durability: "me", usability: "id", app: "sw", safety: "hw" };
const AREA_KIND: Record<QaArea, QaIssueKind> = { power: "design", function: "design", stability: "firmware", calibration: "firmware", fault: "firmware", firmware: "firmware", fit: "design", durability: "design", usability: "usability", app: "software", safety: "design" };

export type ResultInput = { status?: "pass" | "fail" | "skipped"; value?: number | null; note?: string | null };
/**
 * 한 항목의 결과를 적는다. 범위가 있는 항목은 값으로 서버가 판정한다(값 없이 통과로 적을 수 없다).
 * 실패로 적히면 그 항목의 문제가 하나 열린다(이미 열린 것이 있으면 그대로 둔다).
 */
export function recordQaResult(state: QaState, itemId: string, input: ResultInput, by: "person" | "agent", version: number, ids: { issue: string }, now: string): { state: QaState; item: QaItem; opened: QaIssue | null } {
  if (!state.enabled) throw new QaError("QA 체크리스트가 꺼져 있어요.");
  const item = state.items.find((i) => i.id === itemId);
  if (!item) throw new QaError(`항목을 찾을 수 없어요: ${itemId}`);
  const note = (input.note ?? "").trim();
  const m = item.measure;
  const bounded = !!m && (m.min != null || m.max != null);
  let status = input.status;
  if (status === "skipped") {
    if (!note) throw new QaError("건너뛰는 이유를 적어 주세요. 건너뛴 항목은 통과로 세지 않아요.");
  } else if (bounded) {
    if (input.value == null || !Number.isFinite(input.value)) throw new QaError(`이 항목은 잰 값이 필요해요 (${m!.what}, 단위 ${m!.unit}). 값 없이 통과나 실패로 적을 수 없어요.`);
    const inside = (m!.min == null || input.value >= m!.min) && (m!.max == null || input.value <= m!.max);
    status = inside ? "pass" : "fail";
  } else if (status !== "pass" && status !== "fail") throw new QaError("통과, 실패, 건너뜀 가운데 하나로 적어 주세요.");
  else if (status === "pass") {
    // 범위가 없는 항목도 그 항목이 요구하는 것(잰 값, 사진, 본 것 한 줄)이 있어야 통과로 적는다
    const need = qaNeeds(item);
    if (need.kind === "value" && (input.value == null || !Number.isFinite(input.value))) throw new QaError(`이 항목은 ${need.ask}. 값 없이 통과로 적을 수 없어요.`);
    if (need.kind !== "value" && !note) throw new QaError(`통과로 적으려면 ${need.ask}. 본 것 없이 통과로 적을 수 없어요.`);
  }
  if (status === "fail" && !bounded && !note) throw new QaError("무엇이 기대와 달랐는지 적어 주세요.");
  const result: QaResult = { status: status!, note, ...(input.value != null ? { value: input.value } : {}), at: now, by };
  const updated: QaItem = { ...item, result };
  let issues = state.issues;
  let opened: QaIssue | null = null;
  if (status === "fail" && !issues.some((x) => x.itemId === itemId && x.status === "open")) {
    opened = { id: ids.issue, itemId, kind: AREA_KIND[item.area], severity: "must", owner: AREA_OWNER[item.area], title: `${item.title}${AUTO_ISSUE}`, detail: bounded ? `${m!.what} ${input.value}${m!.unit} (기준 ${rangeText(m!)})${note ? ` · ${note}` : ""}` : note, foundInVersion: version, status: "open", at: now, by };
    issues = [...issues, opened];
  }
  // 사람이 바꿔요로 적었다가 답을 바꿨으면, 그때 저절로 생긴 고칠 것은 닫는다. 달그락이 따로 적은 문제는 건드리지 않는다
  if (status !== "fail" && by === "person") issues = issues.map((x) => x.itemId === itemId && x.status === "open" && x.by === "person" && x.title.endsWith(AUTO_ISSUE) ? { ...x, status: "wontfix" as const, resolution: "답을 바꿨어요." } : x);
  return { state: { ...state, items: state.items.map((i) => (i.id === itemId ? updated : i)), issues, updatedAt: now }, item: updated, opened };
}

/** 바꿔요로 적으면 저절로 생기는 고칠 것의 제목 꼬리 */
export const AUTO_ISSUE = ": 기대와 달랐어요";
/** 고칠 것 한 줄: 사람이 적은 말이 있으면 그 말, 없으면 항목 이름 */
export const issueLine = (i: Pick<QaIssue, "title" | "detail">) => { const name = i.title.endsWith(AUTO_ISSUE) ? i.title.slice(0, -AUTO_ISSUE.length) : i.title; const said = i.detail.trim(); return said && said !== "바꿔요" ? { main: said, sub: name } : { main: name, sub: "" }; };
export const rangeText = (m: QaMeasure) => `${m.min != null && m.max != null ? `${m.min}~${m.max}` : m.min != null ? `${m.min} 이상` : m.max != null ? `${m.max} 이하` : "기준 없음"}${m.unit}${m.holdSec ? `, ${m.holdSec}초 동안` : ""}`;

export type IssueInput = { itemId?: string | null; step?: number | null; kind: QaIssueKind; severity: QaIssue["severity"]; owner?: AgentId; title: string; detail: string };
/** 통과·실패와 별개로 "되긴 하는데 불편하다" 같은 문제를 적는다. QA가 꺼져 있어도 적을 수 있다 */
export function reportIssue(state: QaState, input: IssueInput, by: "person" | "agent", version: number, id: string, now: string): QaState {
  if (input.itemId && !state.items.some((i) => i.id === input.itemId)) throw new QaError(`항목을 찾을 수 없어요: ${input.itemId}`);
  if (state.issues.length >= 200) throw new QaError("문제 기록이 너무 많아요. 해결된 것을 정리해 주세요.");
  const owner = input.owner ?? ({ design: "hwlead", guide: "chief", part: "hw", firmware: "hw", software: "sw", usability: "id" } as const)[input.kind];
  const issue: QaIssue = { id, itemId: input.itemId ?? null, ...(input.step != null ? { step: input.step } : {}), kind: input.kind, severity: input.severity, owner, title: input.title, detail: input.detail, foundInVersion: version, status: "open", at: now, by };
  return { ...state, issues: [...state.issues, issue], updatedAt: now };
}

export function resolveIssue(state: QaState, issueId: string, input: { status: "fixed" | "wontfix" | "open"; resolution?: string }, version: number, now: string): QaState {
  const issue = state.issues.find((x) => x.id === issueId);
  if (!issue) throw new QaError(`문제를 찾을 수 없어요: ${issueId}`);
  if (input.status !== "open" && !input.resolution?.trim()) throw new QaError("어떻게 고쳤는지(또는 왜 고치지 않는지) 적어 주세요.");
  const next: QaIssue = input.status === "open" ? { ...issue, status: "open", fixedInVersion: undefined, resolution: undefined } : { ...issue, status: input.status, resolution: input.resolution!.trim(), ...(input.status === "fixed" ? { fixedInVersion: version } : {}) };
  return { ...state, issues: state.issues.map((x) => (x.id === issueId ? next : x)), updatedAt: now };
}

export type QaProgress = { enabled: boolean; total: number; pass: number; fail: number; skipped: number; unanswered: number; openIssues: number; openMust: number };
export function qaProgress(state: QaState): QaProgress {
  const count = (s: QaResult["status"]) => state.items.filter((i) => i.result?.status === s).length;
  const open = state.issues.filter((x) => x.status === "open");
  return { enabled: state.enabled, total: state.items.length, pass: count("pass"), fail: count("fail"), skipped: count("skipped"), unanswered: state.items.filter((i) => !i.result).length, openIssues: open.length, openMust: open.filter((x) => x.severity === "must").length };
}

/** 새 버전을 시작할 때: 항목은 두고 결과만 비운다(고친 뒤 다시 확인해야 하므로). 문제는 그대로 이어진다 */
export function resetResults(state: QaState, now: string): QaState {
  return { ...state, items: state.items.map(({ result: _result, ...item }) => item), updatedAt: now };
}

/** 달그락이 읽는 요약 */
export function qaBrief(state: QaState): string {
  if (!state.enabled && !state.issues.length) return "QA 체크리스트가 꺼져 있어요. 사람이 대시보드의 QA에서 켜면 기본 항목이 만들어져요.";
  const p = qaProgress(state);
  const next = state.items.find((i) => !i.result);
  const lines = [state.enabled ? `QA ${p.total}개 중 통과 ${p.pass} · 실패 ${p.fail} · 건너뜀 ${p.skipped} · 아직 ${p.unanswered}` : "QA 체크리스트는 꺼져 있어요."];
  if (next) lines.push(`다음에 확인할 것: [${next.id}] ${next.title} — ${next.how} → ${next.expect}${next.measure ? ` (잴 것: ${next.measure.what}, ${rangeText(next.measure)})` : ""} · 통과로 적으려면: ${qaNeeds(next).ask}`);
  const open = state.issues.filter((x) => x.status === "open");
  if (open.length) lines.push(`열린 문제 ${open.length}개:\n${open.slice(0, 12).map((x) => `- [${x.id}] (${x.severity}, ${QA_ISSUE_KIND_LABEL[x.kind]}, ${x.owner}) ${x.title}`).join("\n")}`);
  return lines.join("\n");
}
