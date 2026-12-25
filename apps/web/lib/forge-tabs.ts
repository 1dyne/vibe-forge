import { gateState } from "./analysis";
import { boardOf } from "./board";
import { partsList, type PartRow, type PartStatus } from "./parts-list";
import type { LocalProject, Workflow } from "./project-types";
import { qaOf, qaProgress } from "./qa";
import { isComplete, releaseOf } from "./release";
import { pendingSafety } from "./safety";
import { workflowFor } from "./workflow";
import { effectiveSteps } from "./build-guide/stuck";

// 프로젝트 화면의 뼈대: 사람이 하는 일로 나눈 네 탭.
//   상상하기(Imagine) → 준비하기(Prepare) → 만들기(Build) → 써 보기(Try)
// 예전에는 달그락들이 만드는 문서의 순서(단계 5개, 진행 10칸)가 화면의 순서였다.
// 이 파일은 계산만 한다: 지금 어느 탭인지, 예전 단계가 어느 탭에 드는지, 한 줄로 어디까지 왔는지.
// 새 사실을 만들지 않는다. 저장된 상태를 읽어 옮겨 적을 뿐이다.

export type TabId = "imagine" | "prepare" | "build" | "try";
export const TAB_ORDER: TabId[] = ["imagine", "prepare", "build", "try"];
export const TAB_NAME: Record<TabId, string> = { imagine: "상상하기", prepare: "준비하기", build: "만들기", try: "써 보기" };

/** 예전 단계 다섯(workflow.phase)이 드는 탭. 대장간(workshop)은 그 안에서 준비·만들기·써 보기로 갈린다 */
export const PHASE_TAB: Record<Workflow["phase"], TabId> = { brainstorm: "imagine", circuit: "imagine", mockup: "imagine", handoff: "imagine", workshop: "build" };
/** 예전 진행 열 칸(lib/progress.ts의 key)이 드는 탭 */
export const STAGE_TAB: Record<string, TabId> = {
  first_talk: "imagine", build_start: "imagine", checklist: "imagine", form: "imagine", plan: "imagine",
  circuit: "imagine", circuit_ok: "imagine", mockup_ok: "imagine", assembly: "build", workshop: "build", version: "try"
};
/** 작업대 문서(자세히 보기)의 종류가 드는 탭. 예전 주소(?open=…)와 대화의 파일 링크를 이 탭으로 보낸다 */
export const ITEM_TAB: Record<string, TabId> = {
  design: "imagine", concept: "imagine", scope: "imagine", reference: "imagine", uploads: "imagine", mockup: "imagine", finish: "imagine",
  product: "imagine", plan: "imagine", circuit: "imagine", cad: "imagine", power: "imagine", safety: "imagine", contract: "imagine",
  bom: "prepare", housing: "prepare",
  assembly: "build", firmware: "build", code: "build", file: "build", tasks: "build", device: "build", record: "build",
  tests: "try", qa: "try"
};
/** 예전 주소의 ?open= 값 → 탭 (없으면 지금 탭 그대로) */
export const OPEN_TAB: Record<string, TabId> = { profile: "imagine", product: "imagine", code: "build", parts: "prepare", bom: "prepare", qa: "try" };
export const isTab = (value: string | null | undefined): value is TabId => !!value && (TAB_ORDER as string[]).includes(value);

// ── 살 것: 가게별 ───────────────────────────────────────────────────────────
// 사람은 부품 하나마다 링크를 누르지 않는다. 가게 하나에서 여러 부품을 한 번에 결제한다.

export type ShopLine = { key: string; ref?: string; name: string; /** 이 부품이 하는 일 (몇 낱말) */ use: string; qty: number; unitKRW: number | null; url: string | null; search: string; status: PartStatus; /** 주문했다(문제가 있다고 적은 것은 다시 살 것이라 주문 전이다) */ ordered: boolean; expectedAt: string | null };
export type ShopGroup = {
  id: string; name: string;
  /** 직접 가서 사는 곳이면 날짜를 받는다 */
  onsite: boolean;
  /** 결제하러 가는 주소. 달그락이 확인해 둔 상품 주소가 먼저, 없으면 그 가게의 첫 화면 */
  url: string | null;
  lines: ShopLine[];
  subtotalKRW: number; unpriced: number;
  /** 이 가게의 것을 모두 주문했다 */
  ordered: boolean;
  expectedAt: string | null;
};

const SHOPS: Array<{ id: string; name: string; host: RegExp; text: RegExp; home: string | null }> = [
  { id: "naver", name: "네이버 스토어", host: /(^|\.)naver\.(com|me)$/, text: /네이버|스마트스토어/, home: "https://shopping.naver.com" },
  { id: "devicemart", name: "디바이스마트", host: /devicemart\.co\.kr$/, text: /디바이스마트/, home: "https://www.devicemart.co.kr" },
  { id: "eleparts", name: "엘레파츠", host: /eleparts\.co\.kr$/, text: /엘레파츠/, home: "https://www.eleparts.co.kr" },
  { id: "dongshin", name: "동신전자", host: /dongshin/, text: /동신전자/, home: null },
  { id: "mechasolution", name: "메카솔루션", host: /mechasolution\.com$/, text: /메카솔루션/, home: null },
  { id: "coupang", name: "쿠팡", host: /coupang\.com$/, text: /쿠팡/, home: null }
];
const ONSITE = /현장|오프라인|매장|상가|직접 (가|방문)|다이소|철물점|문구점|편의점/;
const hostOf = (url: string) => { try { return new URL(url).hostname.toLowerCase(); } catch { return ""; } };
const searchUrl = (keyword: string) => `https://search.shopping.naver.com/search/all?query=${encodeURIComponent(keyword)}`;

function shopOf(row: PartRow): { id: string; name: string; onsite: boolean; home: string | null } {
  const host = row.sources[0] ? hostOf(row.sources[0].url) : "";
  const known = SHOPS.find((s) => (host && s.host.test(host)) || (!host && s.text.test(row.where)));
  if (known) return { id: known.id, name: known.name, onsite: false, home: known.home };
  if (host) return { id: `h:${host}`, name: host.replace(/^www\./, ""), onsite: false, home: null };
  if (ONSITE.test(row.where)) return { id: "onsite", name: "현장 구매", onsite: true, home: null };
  return { id: "etc", name: "온라인 쇼핑몰", onsite: false, home: null };
}

/** 살 부품을 가게별로 묶는다. 가진 것(살 수량 0)은 빠진다 */
export function shopGroups(project: LocalProject): ShopGroup[] {
  const groups = new Map<string, ShopGroup>();
  for (const row of partsList(project).rows) {
    if (row.buy <= 0 || row.status === "owned") continue;
    const shop = shopOf(row);
    const group = groups.get(shop.id) ?? { id: shop.id, name: shop.name, onsite: shop.onsite, url: shop.home, lines: [], subtotalKRW: 0, unpriced: 0, ordered: true, expectedAt: null };
    const line: ShopLine = { key: row.key, ...(row.ref ? { ref: row.ref } : {}), name: row.name, use: row.use, qty: row.buy, unitKRW: row.unitKRW, url: row.sources[0]?.url ?? null, search: row.search || row.name, status: row.status, ordered: row.status !== "needed" && row.status !== "problem", expectedAt: row.expectedAt ?? null };
    group.lines.push(line);
    if (line.unitKRW == null) group.unpriced += 1; else group.subtotalKRW += line.unitKRW * line.qty;
    if (!line.ordered) group.ordered = false;
    if (line.expectedAt && (!group.expectedAt || line.expectedAt > group.expectedAt)) group.expectedAt = line.expectedAt;
    groups.set(shop.id, group);
  }
  return [...groups.values()].map((g) => ({ ...g, url: g.onsite ? null : g.lines.find((l) => l.url)?.url ?? g.url ?? searchUrl(g.lines[0].search) }))
    .sort((a, b) => Number(a.onsite) - Number(b.onsite) || b.lines.length - a.lines.length);
}
export const shopsLeft = (groups: ShopGroup[]) => groups.filter((g) => !g.ordered);

/** 준비하기 안에서의 자리. order = 주문할 것이 남았다, waiting = 다 주문하고 오기를 기다린다, ready = 다 받았다 */
export type PrepareState = "empty" | "order" | "waiting" | "ready";
export function prepareState(project: LocalProject): PrepareState {
  const groups = shopGroups(project);
  if (!groups.length) return "empty";
  if (shopsLeft(groups).length) return "order";
  return groups.some((g) => g.lines.some((l) => l.status === "ordered")) ? "waiting" : "ready";
}
/** 주문해 두고 아직 받지 않은 줄 (가게별) */
export const waitingGroups = (groups: ShopGroup[]) => groups.map((g) => ({ ...g, lines: g.lines.filter((l) => l.status === "ordered") })).filter((g) => g.lines.length);

// ── 크기 ───────────────────────────────────────────────────────────────────
/** 완성품의 겉 크기(가로×깊이×높이 mm). 문서(설계도·회로)가 적는 것과 같은 값(회로 기록의 enclosure)을 읽는다. 출력 조각 하나의 크기와 다르다 */
export function productSize(project: LocalProject): [number, number, number] | null {
  const e = project.build?.blueprint?.enclosure;
  return e && e.widthMm > 0 && e.depthMm > 0 && e.heightMm > 0 ? [e.widthMm, e.depthMm, e.heightMm] : null;
}
/** 크기를 익숙한 물건에 견준 한마디. 바닥 넓이의 긴 변으로 고른다. 견줄 것이 없으면 빈 글 */
export function sizeLike(size: [number, number, number]): string {
  const long = Math.max(size[0], size[1]);
  return long <= 95 ? "카드 크기" : long <= 170 ? "휴대폰 크기" : long <= 300 ? "공책 크기" : "";
}

// ── 3D 출력 ─────────────────────────────────────────────────────────────────
/** 출력 날을 적어 두는 자리. 작업대의 '기다리는 것'과 같은 기록(board의 delivery)을 쓴다 */
export const PRINT_LABEL = "3D 출력";
/** 출력이 필요한지와 출력일. 크기·시간은 여기서 어림하지 않는다: 서버가 제작 파일에서 잰 값(/api/projects/[id]/shape)을 화면이 읽는다 */
export type PrintInfo = { needed: boolean; date: string | null; done: boolean };

export function printInfo(project: LocalProject): PrintInfo {
  const regions = project.housing?.regions ?? [];
  const needed = regions.some((r) => r.method.startsWith("print_")) || (!regions.length && !!project.buildPlan?.fabrication.needs3DPrint);
  const record = boardOf(project).real.deliveries.find((d) => d.label === PRINT_LABEL);
  return { needed, date: record?.expectedAt ?? null, done: record?.status === "arrived" };
}

// ── 만들기: 어디까지 했나 ───────────────────────────────────────────────────
export type BuildProgress = { done: number; total: number; finished: boolean };
/** 만들기 가이드(lib/build-guide)의 단계 가운데 끝낸 수. 가이드가 아직 없으면 null */
export function buildProgress(project: LocalProject): BuildProgress | null {
  const record = project.buildGuide;
  if (!record?.guide.steps.length) return null;
  const steps = effectiveSteps(record.guide, record.state);
  const done = steps.filter((s) => { const status = record.state.results[s.id]?.status; return status === "done" || status === "skipped"; }).length;
  return { done, total: steps.length, finished: done >= steps.length };
}

/** 조립을 한 단계라도 했는가 */
export const buildBegun = (project: LocalProject) => Object.keys(project.buildGuide?.state.results ?? {}).length > 0;

// ── 지금 어느 탭인가 ───────────────────────────────────────────────────────
export type ImagineState = "talk" | "confirm" | "declare" | "designing" | "ready" | "started";
/** 상상하기 안에서의 자리. confirm = 정리된 분석을 보고 설계를 받을 차례, ready = 빌드 시작을 누를 수 있다 */
export function imagineState(project: LocalProject): ImagineState {
  const w = workflowFor(project);
  if (w.phase === "workshop") return "started";
  const gate = gateState(project);
  if (gate === "need_person") return "confirm";
  // 이미 만든 기기를 적어 둔 상태: 사람이 "이미 만든 기기예요"를 누를 차례
  if (gate === "need_declare") return "declare";
  if (w.phase !== "brainstorm" && project.build) return "ready";
  if (w.phase === "mockup" || w.phase === "handoff") return "ready";
  return gate === "need_analysis" ? "talk" : project.scope || project.buildPlan || project.productForm ? "designing" : "talk";
}

/** 지금 사람이 있어야 할 탭 */
export function currentTab(project: LocalProject): TabId {
  if (workflowFor(project).phase !== "workshop") return "imagine";
  if (isComplete(project)) return "try";
  const qa = qaOf(project);
  const prepare = prepareState(project);
  // 주문할 것이 남았으면 준비하기. 다 주문했어도 부품이 올 때까지는 준비하기에서 기다린다(이미 조립을 시작한 프로젝트는 그대로 만들기)
  if (prepare === "order" || (prepare === "waiting" && !qa.enabled && !buildBegun(project))) return "prepare";
  const mustFix = releaseOf(project).current > 1 && qa.issues.some((i) => i.status === "open" && i.severity === "must");
  return qa.enabled && !mustFix ? "try" : "build";
}
/** 그 탭에 아직 볼 것이 없는가 (앞 단계가 끝나야 열린다) */
export const tabLocked = (project: LocalProject, tab: TabId) => TAB_ORDER.indexOf(tab) > TAB_ORDER.indexOf(currentTab(project));

/** 지금 어디까지 왔는지 한 줄. 짧은 명사로 쓴다(풀어 쓴 문장은 화면을 글로 채운다) */
export function whereLine(project: LocalProject, tab: TabId): string {
  const started = workflowFor(project).phase === "workshop";
  if (tab === "imagine") return { talk: "아이디어 정리", confirm: "아이디어 확인", declare: "기기 확인", designing: "설계 중", ready: "설계 확인", started: "설계 완료" }[imagineState(project)];
  if (tab === "prepare") {
    if (!started) return "빌드 시작 뒤";
    const groups = shopGroups(project);
    const left = shopsLeft(groups);
    if (!groups.length) return "살 것 없음";
    return left.length ? `주문 전 ${left.length}곳` : prepareState(project) === "waiting" ? "배송 대기" : "준비 완료";
  }
  if (tab === "build") {
    if (!started) return "빌드 시작 뒤";
    const now = buildProgress(project);
    if (!now) return "순서 준비 중";
    return now.finished ? "조립 완료" : `${Math.min(now.done + 1, now.total)}/${now.total} 단계`;
  }
  const release = releaseOf(project);
  if (release.status === "complete") return `v${release.current} 완성`;
  const qa = qaProgress(qaOf(project));
  if (!started || !qa.enabled) return "만든 뒤";
  return qa.unanswered ? `확인 ${qa.unanswered}개 남음` : "확인 완료";
}

// ── 탭마다 주 버튼 하나 ─────────────────────────────────────────────────────
export type PrimaryAct = "confirm" | "start" | "ordered" | "received" | "built";
export type Primary = { label: string; act: PrimaryAct; disabled: boolean; /** 아직 앞의 일이 남았을 때: 누를 수는 있지만 눈에 띄지 않게 둔다 */ quiet?: boolean };
/** 그 탭의 주 버튼. 써 보기는 나가는 길이 셋이라 여기에 없다 */
export function primaryFor(project: LocalProject, tab: TabId): Primary | null {
  const started = workflowFor(project).phase === "workshop";
  if (tab === "imagine") {
    const state = imagineState(project);
    // 이미 만든 기기 확인은 그 카드 안의 단추로 한다(ImagineSurface). 빌드 시작 단추는 두지 않는다
    if (state === "started" || state === "declare") return null;
    // 분석 확인은 서버의 문(사람만 여는 빌드 시작 문)이라 건너뛸 수 없다. 설계를 받는 단추로 따로 둔다
    if (state === "confirm") return { label: "설계 받기", act: "confirm", disabled: false };
    // 안전 확인이 남아 있으면 누를 수 없다. 버튼 위의 안전 목록(app/safety-confirm.tsx)에서 사람이 확인한다
    return { label: "빌드 시작", act: "start", disabled: state !== "ready" || pendingSafety(project).length > 0 };
  }
  if (!started) return null;
  if (tab === "prepare") { const state = prepareState(project); return state === "order" ? { label: "다 주문했어요", act: "ordered", disabled: false } : state === "waiting" ? { label: "다 받았어요", act: "received", disabled: false } : null; }
  // 다 만들었어요는 마지막 단계까지 끝낸 뒤에만 나온다. 중간에 건너뛰는 길은 만들기 화면 맨 아래에 확인을 거쳐 따로 있다
  if (tab === "build") { if (qaOf(project).enabled || isComplete(project)) return null; const now = buildProgress(project); return now && !now.finished ? null : { label: "다 만들었어요", act: "built", disabled: false, ...(now ? {} : { quiet: true }) }; }
  return null;
}
/** 빌드 시작 한 번이 차례로 부르는 예전 승인 셋. 이미 지난 것은 빼고 남은 것만 돌려준다 */
export function startSequence(project: LocalProject): Array<"approve_circuit" | "approve_mockup" | "enter_workshop"> {
  const phase = workflowFor(project).phase;
  const all = ["approve_circuit", "approve_mockup", "enter_workshop"] as const;
  return phase === "circuit" ? [...all] : phase === "mockup" ? all.slice(1) : phase === "handoff" ? all.slice(2) : [];
}
