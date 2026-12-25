import { gateState } from "./analysis";
import { boardOf } from "./board";
import { partsList, type PartRow } from "./parts-list";
import type { LocalProject, Workflow } from "./project-types";
import { qaOf, qaProgress } from "./qa";
import { isComplete, releaseOf } from "./release";
import { pendingSafety } from "./safety";
import { workflowFor } from "./workflow";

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

export type ShopLine = { key: string; ref?: string; name: string; qty: number; unitKRW: number | null; url: string | null; search: string; ordered: boolean; expectedAt: string | null };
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
    const line: ShopLine = { key: row.key, ...(row.ref ? { ref: row.ref } : {}), name: row.name, qty: row.buy, unitKRW: row.unitKRW, url: row.sources[0]?.url ?? null, search: row.search || row.name, ordered: row.status !== "needed", expectedAt: row.expectedAt ?? null };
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

// ── 3D 출력 ─────────────────────────────────────────────────────────────────
/** 출력 날을 적어 두는 자리. 작업대의 '기다리는 것'과 같은 기록(board의 delivery)을 쓴다 */
export const PRINT_LABEL = "3D 출력";
export type PrintInfo = { needed: boolean; hours: number | null; sizeMm: [number, number, number] | null; date: string | null; done: boolean };

export function printInfo(project: LocalProject): PrintInfo {
  const regions = project.housing?.regions ?? [];
  const needed = regions.some((r) => r.method.startsWith("print_")) || (!regions.length && !!project.buildPlan?.fabrication.needs3DPrint);
  const shape = project.productForm?.partsOnly ? [] : project.productForm?.shape ?? [];
  let sizeMm: PrintInfo["sizeMm"] = null;
  if (shape.length) {
    const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
    for (const s of shape) for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], s.position[i] - s.size[i] / 2); hi[i] = Math.max(hi[i], s.position[i] + s.size[i] / 2); }
    sizeMm = [0, 1, 2].map((i) => Math.round(hi[i] - lo[i])) as [number, number, number];
  } else if (project.build) { const e = project.build.blueprint.enclosure; sizeMm = [e.widthMm, e.depthMm, e.heightMm]; }
  const record = boardOf(project).real.deliveries.find((d) => d.label === PRINT_LABEL);
  return { needed, hours: project.housing?.totals.timeHours ?? null, sizeMm, date: record?.expectedAt ?? null, done: record?.status === "arrived" };
}
export const hoursText = (hours: number | null) => hours == null ? "시간 미정" : hours < 1 ? `약 ${Math.round(hours * 60)}분` : `약 ${Math.round(hours * 10) / 10}시간`;
export const sizeText = (size: [number, number, number] | null) => size ? `${size[0]}×${size[1]}×${size[2]}mm` : "크기 미정";

// ── 조립: 지금 한 단계 ─────────────────────────────────────────────────────
export type StepNow = { index: number; total: number; done: number };
/** 지금 할 조립 단계(0부터). 미리 해 둔 단계와 이미 했다고 적은 단계는 건너뛴다. 다 했으면 index는 total */
export function stepNow(project: LocalProject): StepNow | null {
  const steps = project.assembly?.steps ?? [];
  if (!steps.length) return null;
  const reported = new Set((project.assemblyReports ?? []).filter((r) => !r.cardId).map((r) => r.step));
  const isDone = (i: number) => !!steps[i].prepared || reported.has(i + 1);
  const index = steps.findIndex((_, i) => !isDone(i));
  return { index: index < 0 ? steps.length : index, total: steps.length, done: steps.filter((_, i) => isDone(i)).length };
}

/** 작업 목표: 오늘 끝나면 손에 쥐게 될 것 한 줄 */
export function todayGoal(project: LocalProject): string {
  const now = stepNow(project);
  const release = releaseOf(project);
  if (release.current > 1) { const open = qaOf(project).issues.filter((i) => i.status === "open").length; return open ? `v${release.current} · 고칠 것 ${open}개` : `v${release.current} 다시 확인`; }
  if (!now) return "조립 순서";
  if (now.index >= now.total) return "조립 완료";
  const stage = project.assembly!.stage.trim();
  return stage ? `${stage}` : project.assembly!.steps[now.total - 1].title;
}

// ── 지금 어느 탭인가 ───────────────────────────────────────────────────────
export type ImagineState = "talk" | "confirm" | "designing" | "ready" | "started";
/** 상상하기 안에서의 자리. confirm = 정리된 분석을 보고 설계를 받을 차례, ready = 빌드 시작을 누를 수 있다 */
export function imagineState(project: LocalProject): ImagineState {
  const w = workflowFor(project);
  if (w.phase === "workshop") return "started";
  const gate = gateState(project);
  if (gate === "need_person") return "confirm";
  if (w.phase !== "brainstorm" && project.build) return "ready";
  if (w.phase === "mockup" || w.phase === "handoff") return "ready";
  return gate === "need_analysis" ? "talk" : project.scope || project.buildPlan || project.productForm ? "designing" : "talk";
}

/** 지금 사람이 있어야 할 탭 */
export function currentTab(project: LocalProject): TabId {
  if (workflowFor(project).phase !== "workshop") return "imagine";
  if (isComplete(project)) return "try";
  if (shopsLeft(shopGroups(project)).length) return "prepare";
  const qa = qaOf(project);
  const mustFix = releaseOf(project).current > 1 && qa.issues.some((i) => i.status === "open" && i.severity === "must");
  return qa.enabled && !mustFix ? "try" : "build";
}
/** 그 탭에 아직 볼 것이 없는가 (앞 단계가 끝나야 열린다) */
export const tabLocked = (project: LocalProject, tab: TabId) => TAB_ORDER.indexOf(tab) > TAB_ORDER.indexOf(currentTab(project));

/** 지금 어디까지 왔는지 한 줄. 짧은 명사로 쓴다(풀어 쓴 문장은 화면을 글로 채운다) */
export function whereLine(project: LocalProject, tab: TabId): string {
  const started = workflowFor(project).phase === "workshop";
  if (tab === "imagine") return { talk: "아이디어 정리 중", confirm: "설계 받을 차례", designing: "설계 중", ready: "빌드 준비 끝", started: "설계 완료" }[imagineState(project)];
  if (tab === "prepare") {
    if (!started) return "빌드 시작 뒤 열려요";
    const groups = shopGroups(project);
    const left = shopsLeft(groups);
    if (!groups.length) return "살 것 없음";
    return left.length ? `결제 남은 가게 ${left.length}곳` : "주문 완료";
  }
  if (tab === "build") {
    if (!started) return "준비 뒤 열려요";
    const now = stepNow(project);
    if (!now) return "조립 순서 준비 중";
    return now.index >= now.total ? "조립 완료" : `조립 ${now.index + 1}/${now.total}`;
  }
  const release = releaseOf(project);
  if (release.status === "complete") return `v${release.current} 완성`;
  const qa = qaProgress(qaOf(project));
  if (!started || !qa.enabled) return "제작 뒤 열려요";
  return qa.unanswered ? `확인 남은 것 ${qa.unanswered}개` : "확인 완료";
}

// ── 탭마다 주 버튼 하나 ─────────────────────────────────────────────────────
export type PrimaryAct = "confirm" | "start" | "ordered" | "built";
export type Primary = { label: string; act: PrimaryAct; disabled: boolean };
/** 그 탭의 주 버튼. 써 보기는 나가는 길이 셋이라 여기에 없다 */
export function primaryFor(project: LocalProject, tab: TabId): Primary | null {
  const started = workflowFor(project).phase === "workshop";
  if (tab === "imagine") {
    const state = imagineState(project);
    if (state === "started") return null;
    // 분석 확인은 서버의 문(사람만 여는 빌드 시작 문)이라 건너뛸 수 없다. 설계를 받는 단추로 따로 둔다
    if (state === "confirm") return { label: "설계 받기", act: "confirm", disabled: false };
    // 안전 확인이 남아 있으면 누를 수 없다. 버튼 위의 안전 목록(app/safety-confirm.tsx)에서 사람이 확인한다
    return { label: "빌드 시작", act: "start", disabled: state !== "ready" || pendingSafety(project).length > 0 };
  }
  if (!started) return null;
  if (tab === "prepare") return shopsLeft(shopGroups(project)).length ? { label: "다 주문했어요", act: "ordered", disabled: false } : null;
  if (tab === "build") return qaOf(project).enabled || isComplete(project) ? null : { label: "다 만들었어요", act: "built", disabled: false };
  return null;
}
/** 빌드 시작 한 번이 차례로 부르는 예전 승인 셋. 이미 지난 것은 빼고 남은 것만 돌려준다 */
export function startSequence(project: LocalProject): Array<"approve_circuit" | "approve_mockup" | "enter_workshop"> {
  const phase = workflowFor(project).phase;
  const all = ["approve_circuit", "approve_mockup", "enter_workshop"] as const;
  return phase === "circuit" ? [...all] : phase === "mockup" ? all.slice(1) : phase === "handoff" ? all.slice(2) : [];
}
