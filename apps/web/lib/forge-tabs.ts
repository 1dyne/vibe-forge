import { DATA_CABLE, usbPort } from "./build-guide/finish";
import { flashedAt } from "./build-guide/devices";
import { viewBuildGuide } from "./build-guide/guide";
import { codePostponed, stepFinished } from "./build-guide/postpone";
import { isShopSource, isOverseasUrl, pickShopSource, priceKRW, shopOf as shopAt } from "./cart-shops";
import { SERVICE_SHOP, printWay } from "./print-way";
import { sameItem } from "./parts-reconcile";
import { gateState } from "./analysis";
import { nothingChangedYet } from "./carry-over";
import { boardOf } from "./board";
import { partsList, sameParts, searchWord, type PartRow, type PartStatus } from "./parts-list";
import type { LocalProject, Workflow } from "./project-types";
import { qaOf, qaProgress } from "./qa";
import { UNKNOWN_SIZE, completeLabel, isComplete, releaseOf, triedEnough } from "./release";
import { powerUndecided } from "./power-switch";
import { pendingSafety } from "./safety";
import { workflowFor } from "./workflow";
import { effectiveSteps } from "./build-guide/stuck";
import { firmwareOf } from "./firmware-notes";
import { hasSketch } from "./firmware-shared";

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
  design: "imagine", concept: "imagine", scope: "imagine", reference: "imagine", uploads: "imagine", files: "imagine", mockup: "imagine", finish: "imagine",
  product: "imagine", plan: "imagine", circuit: "imagine", cad: "imagine", power: "imagine", safety: "imagine", contract: "imagine",
  bom: "prepare", housing: "prepare",
  assembly: "build", firmware: "build", code: "build", file: "build", tasks: "build", device: "build", record: "build",
  tests: "try", qa: "try"
};
/** 예전 주소의 ?open= 값 → 탭 (없으면 지금 탭 그대로) */
export const OPEN_TAB: Record<string, TabId> = { profile: "imagine", product: "imagine", code: "build", parts: "prepare", bom: "prepare", qa: "try", firmware: "build", print: "prepare" };
export const isTab = (value: string | null | undefined): value is TabId => !!value && (TAB_ORDER as string[]).includes(value);

// ── 살 것: 가게별 ───────────────────────────────────────────────────────────
// 사람은 부품 하나마다 링크를 누르지 않는다. 가게 하나에서 여러 부품을 한 번에 결제한다.

export type ShopLine = { key: string; ref?: string; /** 같은 부품이 회로에 여러 번 나올 때의 번호들 */ refs?: string[]; name: string; /** 이 부품이 하는 일 (몇 낱말) */ use: string; qty: number; unitKRW: number | null; /** 해외 가게에 적힌 값 그대로(그 나라 돈). 원화 합계에 넣지 않는다 */ priceText?: string; url: string | null; search: string; /** 확인한 상품 페이지가 있다. 없으면 화면이 '상품 못 찾음 — 검색 열기'를 보인다 */ found: boolean; status: PartStatus; /** 주문했다(문제가 있다고 적은 것은 다시 살 것이라 주문 전이다) */ ordered: boolean; expectedAt: string | null };
export type ShopGroup = {
  id: string; name: string;
  /** 직접 가서 사는 곳이면 날짜를 받는다 */
  onsite: boolean;
  /** 해외 가게. 화면이 이름 옆에 '해외'라고 적는다 */
  overseas?: true;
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

/** 이 부품을 살 곳으로 보일 자료: 국내 가게가 먼저, 없으면 해외 가게(화면에 '해외'라고 적는다). 데이터시트 같은 자료는 뺀다 */
export const shopSource = (row: Pick<PartRow, "sources">) => pickShopSource(row.sources);
function shopOf(row: PartRow): { id: string; name: string; onsite: boolean; home: string | null; overseas?: true } {
  const source = shopSource(row);
  const host = source ? hostOf(source.url) : "";
  // 출력 대행은 전자부품 가게에서 사는 물건이 아니다
  if (row.service && !host) return { id: "print", name: SERVICE_SHOP, onsite: false, home: null };
  const known = SHOPS.find((s) => (host && s.host.test(host)) || (!host && s.text.test(row.where)));
  if (known) return { id: known.id, name: known.name, onsite: false, home: known.home };
  if (host) return { id: `h:${host}`, name: shopAt(source!.url)?.name ?? host.replace(/^www\./, ""), onsite: false, home: null, ...(isOverseasUrl(source!.url) ? { overseas: true as const } : {}) };
  if (ONSITE.test(row.where)) return { id: "onsite", name: "현장 구매", onsite: true, home: null };
  return { id: "etc", name: "온라인 쇼핑몰", onsite: false, home: null };
}

/** 살 부품을 가게별로 묶는다. 가진 것(살 수량 0)은 빠진다 */
export function shopGroups(project: LocalProject): ShopGroup[] {
  const groups = new Map<string, ShopGroup>();
  for (const row of sameParts(partsList(project).rows)) {
    if (row.buy <= 0 || row.status === "owned") continue;
    const shop = shopOf(row);
    const group = groups.get(shop.id) ?? { id: shop.id, name: shop.name, onsite: shop.onsite, ...(shop.overseas ? { overseas: true as const } : {}), url: shop.home, lines: [], subtotalKRW: 0, unpriced: 0, ordered: true, expectedAt: null };
    const line: ShopLine = { key: row.key, ...(row.ref ? { ref: row.ref, refs: row.refs } : {}), name: row.name, use: row.use, qty: row.buy, unitKRW: unitPrice(row), ...(foreignPrice(row) ? { priceText: foreignPrice(row)! } : {}), url: shopSource(row)?.url ?? null, search: searchWord(row.search || row.name, row.ref), found: !!shopSource(row), status: row.status, ordered: row.status !== "needed" && row.status !== "problem", expectedAt: row.expectedAt ?? null };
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
/** 아직 주문하지 않았고 확인한 상품도 없는 줄의 이름. '다 주문했어요'를 누르기 전에 이 이름들을 보여 주고 한 번 더 묻는다 */
export const unfoundNames = (groups: ShopGroup[]) => groups.flatMap((g) => g.onsite || g.id === "print" ? [] : g.lines.filter((l) => !l.ordered && !l.found).map((l) => l.name));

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
  // 이미 만든 기기인데 크기를 듣지 못했으면 보여 줄 크기가 없다(자리만 채운 값은 보이지 않는다)
  if (project.build?.blueprint?.sizeUnknown) return null;
  const e = project.build?.blueprint?.enclosure;
  if (project.existingDevice?.size === "unknown" && e && e.widthMm === UNKNOWN_SIZE.widthMm && e.depthMm === UNKNOWN_SIZE.depthMm && e.heightMm === UNKNOWN_SIZE.heightMm) return null;
  return e && e.widthMm > 0 && e.depthMm > 0 && e.heightMm > 0 ? [e.widthMm, e.depthMm, e.heightMm] : null;
}
/** 다음 버전을 시작했는데 아직 바꿀 것을 말하지 않았다(수정안도 없다). 만들기 탭은 '바꿀 것 말하기' 한 장만 보인다 */
export const waitingForChange = (project: LocalProject): boolean => releaseOf(project).status !== "complete" && nothingChangedYet(project) && !(project.revision?.proposals ?? []).some((x) => x.status === "proposed");
/** 다음 버전에서 수정안이 승인을 기다린다(아직 바뀐 것이 없다). 만들기 탭에는 위의 '수정안 확인' 카드만 있다 */
export const waitingForApproval = (project: LocalProject): boolean => releaseOf(project).status !== "complete" && nothingChangedYet(project) && (project.revision?.proposals ?? []).some((x) => x.status === "proposed");
/** 사람이 말한 크기가 아니라 달그락이 어림한 크기인가. 화면은 '추정'을 붙인다 */
export const sizeAssumed = (project: LocalProject): boolean => !!project.existingDevice && project.existingDevice.size !== "told";
/** 크기를 익숙한 물건에 견준 한마디. 바닥 넓이의 긴 변으로 고른다. 견줄 것이 없으면 빈 글 */
export function sizeLike(size: [number, number, number]): string {
  const long = Math.max(size[0], size[1]), short = Math.min(size[0], size[1]);
  // 길고 납작한 것(밴드·막대)은 카드·휴대폰·공책에 견주지 않는다: 길이만 같을 뿐 전혀 다른 물건이다
  if (short > 0 && long / short > 3) return "";
  return long <= 95 ? "카드 크기" : long <= 170 ? "휴대폰 크기" : long <= 300 ? "공책 크기" : "";
}

// ── 3D 출력 ─────────────────────────────────────────────────────────────────
/** 출력 날을 적어 두는 자리. 작업대의 '기다리는 것'과 같은 기록(board의 delivery)을 쓴다 */
export const PRINT_LABEL = "3D 출력";
/** 출력이 필요한지와 출력일. 크기·시간은 여기서 어림하지 않는다: 서버가 제작 파일에서 잰 값(/api/projects/[id]/shape)을 화면이 읽는다 */
export type PrintInfo = { needed: boolean; date: string | null; done: boolean };

export function printInfo(project: LocalProject): PrintInfo {
  const regions = project.housing?.regions ?? [];
  const needed = !!project.bodyDesign?.pieces.length || regions.some((r) => r.method.startsWith("print_")) || (!regions.length && !!project.buildPlan?.fabrication.needs3DPrint);
  const record = boardOf(project).real.deliveries.find((d) => d.label === PRINT_LABEL);
  return { needed, date: record?.expectedAt ?? null, done: record?.status === "arrived" };
}

// ── 만들기: 어디까지 했나 ───────────────────────────────────────────────────
export type BuildProgress = { done: number; total: number; finished: boolean; /** 코드를 미뤘을 때 지금 단계의 번호 */ at?: number };
/** 만들기 가이드(lib/build-guide)의 단계 가운데 끝낸 수. 가이드가 아직 없으면 null */
export function buildProgress(project: LocalProject): BuildProgress | null {
  const record = project.buildGuide;
  if (!record?.guide.steps.length) return null;
  const steps = effectiveSteps(record.guide, record.state);
  const postponed = codePostponed(project), done = steps.filter((s) => stepFinished(s, record.state.results[s.id]?.status, postponed, project)).length;
  // 미룬 단계를 건너뛰고 뒤의 것을 했으면 '한 수 + 1'은 지금 단계의 번호가 아니다. 카드와 같은 번호를 쓴다
  const view = postponed ? viewBuildGuide(project) : null, at = view?.state === "ready" ? view.current?.step.number : undefined;
  return { done, total: steps.length, finished: done >= steps.length, ...(at ? { at } : {}) };
}

/** 올릴 코드가 있는데 한 번도 올린 적이 없는가. 조립을 다 했어도 이것이 남아 있으면 다 만든 것으로 세지 않는다 */
export function uploadPending(project: LocalProject): boolean {
  const record = project.buildGuide;
  if (!record?.guide.steps.some((s) => s.kind === "flash") || !hasSketch(project)) return false;
  // 장치가 여럿이면 한 대라도 안 올렸으면 남은 것이다
  return record.guide.steps.some((s) => s.kind === "flash" && !flashedAt(project, s.id));
}

// ── 도구: 사기 전에 무엇이 필요한지 ─────────────────────────────────────────
export type KitTool = { /** 제작 프로필에 적는 이름 */ name: string; have: boolean; /** 없을 때 어디서 구하는지 몇 낱말 */ where: string; /** 고를 때 볼 것 (단자 모양 등) */ note?: string; /** 설계도가 매긴 값(없으면 살 것인지 빌릴 것인지 모른다) */ unitKRW?: number | null };
const KIT_NAME: Array<[RegExp, string]> = [[/인두|실납|납땜/, "납땜 도구"], [/멀티미터|테스터/, "멀티미터"], [/3D ?프린터|필라멘트/, "3D 프린터"]];
const KIT_WHERE = (name: string, way: ReturnType<typeof printWay> = null) => name === "3D 프린터" ? (way === "makerspace" ? "메이커스페이스" : way === "service" ? "출력 대행" : "메이커스페이스 · 출력 대행") : /천$|수건|충전기|컴퓨터|노트북|휴대전화|^펜$|종이테이프/.test(name) ? "집에 있는 것" : /케이블|테이프|본드|접착|가위|칼|리더|어댑터|자\b/.test(name) ? "문구점 · 온라인" : "메이커스페이스에서 빌려요";
const kitNorm = (text: string) => text.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
/**
 * 만들기에 드는 도구: 조립 단계가 쓰는 도구와, 설계도가 값을 매긴 '처음 한 번 드는 것'(USB 케이블, 가위, 멀티미터)을 한 목록으로.
 * 살 것 목록에 이미 있는 것(브레드보드, 점퍼선, 양면테이프)은 넣지 않는다: 같은 물건이 두 곳에 보이면 두 번 사게 된다.
 */
export function kitTools(project: LocalProject): KitTool[] {
  const steps = project.buildGuide?.guide.steps ?? [];
  const list = partsList(project);
  const bought = list.rows.filter((r) => r.buy > 0).map((r) => kitNorm(r.name));
  const inParts = (name: string) => kitNorm(name).length >= 3 && bought.some((b) => b.includes(kitNorm(name)));
  const names = [...new Set(steps.flatMap((s) => s.tools).map((t) => KIT_NAME.find(([re]) => re.test(t))?.[1] ?? t))].filter((name) => !inParts(name));
  const way = printWay(project), own = way === "own" ? [...workflowFor(project).profile.tools, "3D 프린터"] : workflowFor(project).profile.tools; // 집에서 뽑기로 했으면 프린터는 있는 것이다
  const out: KitTool[] = names.map((name) => ({ name, have: own.includes(name), where: KIT_WHERE(name, way), ...(name === DATA_CABLE && usbPort(project) ? { note: `보드 쪽 끝이 ${usbPort(project)}` } : {}) }));
  for (const tool of list.tools) {
    const name = KIT_NAME.find(([re]) => re.test(tool.name))?.[1] ?? tool.name;
    if (inParts(name)) continue;
    const same = out.find((t) => t.name === name || sameItem(t.name, name) || kitNorm(name).includes(kitNorm(t.name)) || kitNorm(t.name).includes(kitNorm(name)));
    if (same) { if (same.unitKRW == null) same.unitKRW = tool.unitKRW; continue; }
    out.push({ name, have: own.includes(name), where: KIT_WHERE(name, way), unitKRW: tool.unitKRW });
  }
  return out;
}
/** 납땜하는 단계가 있는가 */
export const needsSolder = (project: LocalProject) => (project.buildGuide?.guide.steps ?? []).some((s) => s.tools.some((t) => /인두|납땜/.test(t)));

// ── 값: 상상하기·준비하기·문서가 같은 곳(부품목록)에서 읽는다 ────────────────
export type CostLine = { /** 값을 아는 살 것의 합(부품 + 없는 도구) */ knownKRW: number; /** 그 가운데 부품 */ partsKRW: number; /** 그 가운데 도구(가지고 있지 않은 것 가운데 값을 아는 것) */ toolsKRW: number; /** 값을 모르는 살 것의 수 */ unpriced: number; /** 살 것의 수 */ buying: number; /** 값을 모르는 것이 있을 때 견줄 어림 범위(아이디어 정리의 어림) */ range: [number, number] | null };
/** 한 개 값: 설계도의 어림값이 없으면 찾아 둔 상품의 값(장바구니에 보이는 그 값)을 쓴다 */
export function unitPrice(row: Pick<PartRow, "unitKRW" | "sources">): number | null {
  if (row.unitKRW != null) return row.unitKRW;
  // 가게에서 확인한 원화 값만 쓴다. 숫자만 읽고(날짜·다른 나라 돈은 값이 아니다), 읽지 못하면 '값 모름'
  for (const s of row.sources) { if (!isShopSource(s)) continue; const n = priceKRW(s.price); if (n != null) return n; }
  return null;
}
/** 고른 가게가 해외이고 값이 원화가 아니면 그 값 글 그대로("US$12.50"). 환율을 지어내 원화로 바꾸지 않는다 */
export function foreignPrice(row: Pick<PartRow, "sources">): string | null {
  const s = shopSource(row);
  return s && isOverseasUrl(s.url) && s.price && priceKRW(s.price) == null ? s.price.replace(/\s*\(?\d{4}[-.]?\d{2}[-.]?\d{2}[^)]*\)?\s*$/, "") : null;
}
/**
 * 이 프로젝트에 드는 돈. 화면마다 따로 셈하지 않는다: 상상하기·준비하기·문서·설계 정리가 모두 이 값을 읽는다(lib/project-numbers.ts).
 * 살 부품(가진 것과 다른 물건에 들어 있는 기능은 빼고)에, 설계도가 값을 매긴 도구 가운데 '있어요'라고 하지 않은 것을 더한다.
 */
export function costLine(project: LocalProject): CostLine | null {
  const list = partsList(project);
  const buying = sameParts(list.rows).filter((r) => r.buy > 0);
  if (!buying.length) return null;
  const e = project.scope?.estimate;
  const partsKRW = buying.reduce((sum, r) => sum + (unitPrice(r) ?? 0) * r.buy, 0);
  const toolsKRW = kitTools(project).filter((t) => !t.have).reduce((sum, t) => sum + (t.unitKRW ?? 0), 0);
  return { knownKRW: partsKRW + toolsKRW, partsKRW, toolsKRW, unpriced: buying.filter((r) => unitPrice(r) == null).length, buying: buying.length, range: e?.minKRW != null && e?.maxKRW != null ? [e.minKRW, e.maxKRW] : null };
}
const man = (krw: number) => krw >= 10000 ? `${Math.round(krw / 1000) / 10}만` : krw.toLocaleString("ko-KR");
/** 값 한 줄: 다 알면 합계, 모르는 것이 있으면 어림 범위와 몇 종을 모르는지 */
export function costText(c: CostLine): { main: string; sub: string } {
  const tools = c.toolsKRW > 0 ? `도구 ${c.toolsKRW.toLocaleString("ko-KR")}원 포함` : "";
  if (!c.unpriced) return { main: `${c.knownKRW.toLocaleString("ko-KR")}원`, sub: tools };
  // 값을 아는 것이 있으면 그 합을 보인다(장바구니의 합계와 같은 숫자). 아이디어 때의 어림 범위는 아무 값도 모를 때만 쓴다.
  if (c.knownKRW > 0) return { main: `${c.knownKRW.toLocaleString("ko-KR")}원+`, sub: [`값 모름 ${c.unpriced}종`, tools].filter(Boolean).join(" · ") };
  if (c.range) return { main: `약 ${man(c.range[0])}~${man(c.range[1])}원`, sub: `어림 · 값 모름 ${c.unpriced}종` };
  return { main: "값 모름", sub: `${c.unpriced}종` };
}

/** 조립을 한 단계라도 했는가 */
export const buildBegun = (project: LocalProject) => Object.keys(project.buildGuide?.state.results ?? {}).length > 0;

// ── 지금 어느 탭인가 ───────────────────────────────────────────────────────
/** 설계 받기 턴이 도는 것으로 보는 가장 긴 시간. 이보다 오래 '만드는 중'이면 끊긴 것으로 본다(턴의 시간 상한 16분 + 여유) */
export const DESIGN_RUN_STALE_MS = 20 * 60_000;
/** 설계 받기를 눌렀는데(문이 열렸는데) 설계가 돌고 있지 않다: 시작 기록이 없거나, 시작한 지 너무 오래됐다 */
export function designStalled(project: LocalProject, now = Date.now()): boolean {
  const run = project.designRun;
  if (project.assembly?.steps?.length && project.housing && project.build) return false;
  if (!run) return gateState(project) === "started" && !project.productForm && !project.buildPlan;
  return run.state === "running" && now - Date.parse(run.at) > DESIGN_RUN_STALE_MS;
}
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
  // 코드를 한 번도 올리지 않고 넘어온 기기는 아직 만들기에 할 일(코드 올리기)이 남아 있다: 다시 들어오면 그 자리로 온다
  return qa.enabled && !mustFix && !uploadPending(project) ? "try" : "build";
}
/**
 * 만들기가 아직 닫혀 있는 까닭 한 줄(열려 있으면 빈 글). 부품을 주문하기 전에는 조립 단계를 펼치지 않는다:
 * 살 것이 남아 있고 조립을 시작한 적이 없으면 닫아 둔다. 다 주문했거나(기다리는 중) 받았으면 연다.
 */
export function buildClosedWhy(project: LocalProject): string {
  if (workflowFor(project).phase !== "workshop") return "빌드 시작 뒤 열려요";
  if (isComplete(project) || qaOf(project).enabled || buildBegun(project)) return "";
  return prepareState(project) === "order" ? "부품 주문 뒤 열려요" : "";
}

/** 비어 있는 탭에 보일 한 줄과 지금 갈 탭 */
export function emptyNext(project: LocalProject, tab: Exclude<TabId, "imagine">): { text: string; to: TabId } {
  const to = currentTab(project);
  if (workflowFor(project).phase !== "workshop") return { text: `${tab === "prepare" ? "살 것은" : tab === "build" ? "조립 순서는" : "써 보기는"} ${tab === "try" ? "만든" : "빌드 시작"} 뒤 열려요`, to: "imagine" };
  return { text: tab === "build" ? buildClosedWhy(project) || "순서 준비 중" : "다 만든 뒤 열려요", to };
}

/** 그 탭에 아직 볼 것이 없는가 (앞 단계가 끝나야 열린다) */
// 사람이 '다 만들었어요/나중에 올릴게요'로 써 보기를 연 뒤에는, 살 것이 남아 있어도 써 보기가 잠기지 않는다
export const tabLocked = (project: LocalProject, tab: TabId) => TAB_ORDER.indexOf(tab) > TAB_ORDER.indexOf(currentTab(project)) && !(tab === "try" && qaOf(project).enabled) && !(tab === "build" && qaOf(project).enabled);

/** 지금 어디까지 왔는지 한 줄. 짧은 명사로 쓴다(풀어 쓴 문장은 화면을 글로 채운다) */
export function whereLine(project: LocalProject, tab: TabId): string {
  const started = workflowFor(project).phase === "workshop";
  if (tab === "imagine") return { talk: "아이디어 정리", confirm: "아이디어 확인", declare: "기기 확인", designing: project.designRun?.state === "queued" ? "설계 대기" : designStalled(project) || (project.designRun?.unstarted && !project.designRun.presses) ? "설계 시작 전" : project.designRun?.state === "cut" || project.designRun?.state === "blocked" ? "설계 멈춤" : "설계 중", ready: "설계 확인", started: "설계 완료" }[imagineState(project)];
  if (tab === "prepare") {
    if (!started) return "빌드 시작 뒤";
    const groups = shopGroups(project);
    const left = shopsLeft(groups);
    if (!groups.length) return "살 것 없음";
    return left.length ? `주문 전 ${left.length}곳` : prepareState(project) === "waiting" ? "배송 대기" : "준비 완료";
  }
  if (tab === "build") {
    if (!started) return "빌드 시작 뒤";
    if (waitingForChange(project)) return "바꿀 것 말하기";
    if (waitingForApproval(project)) return "수정안 확인";
    if (buildClosedWhy(project)) return "주문 뒤";
    const now = buildProgress(project);
    if (!now) return "순서 준비 중";
    /* 숫자는 작업 목표의 '끝낸 단계' 하나다: 여기서 또 세면 하나 어긋난 수가 둘이 된다 */ return now.finished ? "조립 완료" : "만드는 중";
  }
  const release = releaseOf(project);
  if (release.status === "complete") return completeLabel(project);
  const qa = qaProgress(qaOf(project));
  if (!started || !qa.enabled) return "만든 뒤";
  // 다 답했어도 해 본 것이 적으면(대부분 '지금은 못 봐요') 완료가 아니다: 아래의 안내와 같은 말을 쓴다
  return qa.unanswered ? `확인 ${qa.unanswered}개 남음` : triedEnough(qa) ? "확인 완료" : "해 본 확인 적음";
}

// ── 탭마다 주 버튼 하나 ─────────────────────────────────────────────────────
/** 줄 선 설계의 한 줄: "앞에 2건 · 약 3분". 앞에 아무도 없으면 "곧 시작" */
export function queueLine(run: { ahead?: number; waitSec?: number }): string {
  const minutes = Math.max(1, Math.ceil((run.waitSec ?? 60) / 60));
  return (run.ahead ?? 0) > 0 ? `앞에 ${run.ahead}건 · 약 ${minutes}분` : "곧 시작";
}
export type PrimaryAct = "confirm" | "resume" | "start" | "ordered" | "received" | "built";
export type Primary = { label: string; act: PrimaryAct; disabled: boolean; /** 아직 앞의 일이 남았을 때: 누를 수는 있지만 눈에 띄지 않게 둔다 */ quiet?: boolean; /** 누를 수 없을 때: 왜인지, 무엇을 하면 열리는지 몇 낱말 */ why?: string };
/** 그 탭의 주 버튼. 써 보기는 나가는 길이 셋이라 여기에 없다 */
export function primaryFor(project: LocalProject, tab: TabId): Primary | null {
  const started = workflowFor(project).phase === "workshop";
  if (tab === "imagine") {
    const state = imagineState(project);
    // 이미 만든 기기 확인은 그 카드 안의 단추로 한다(ImagineSurface). 빌드 시작 단추는 두지 않는다
    if (state === "started" || state === "declare") return null;
    // 분석 확인은 서버의 문(사람만 여는 빌드 시작 문)이라 건너뛸 수 없다. 설계를 받는 단추로 따로 둔다
    if (state === "confirm") return { label: "설계 받기", act: "confirm", disabled: false };
    // 설계 받기를 눌렀는데 자리가 없어 줄을 섰다: 서버가 자리가 나면 스스로 시작한다. 사람이 다시 누를 것이 없다.
    if (state !== "ready" && project.designRun?.state === "queued") return { label: "설계 대기 중", act: "resume", disabled: true, why: queueLine(project.designRun) };
    // 설계 받기가 중간에 멈췄다(비용·시간이 다했거나 고쳐도 저장되지 않았다): 남은 것부터 이어서 만드는 단추 하나
    if (state !== "ready" && (project.designRun?.state === "cut" || project.designRun?.state === "blocked") && project.designRun.left.length) return project.designRun.unstarted && !project.designRun.presses ? { label: "설계 받기", act: "resume", disabled: false, why: "아직 시작 전" } : { label: "이어서 설계", act: "resume", disabled: false, why: `남은 것: ${project.designRun.left.join(", ")}` };
    // 설계 받기를 눌렀는데 설계가 돌지 않고 있다(시작하지 못했거나, 돌던 턴이 끊겼다): '설계 중'으로 잠가 두지 않고 다시 누를 단추를 준다.
    if (state === "designing" && designStalled(project)) return { label: project.productForm || project.buildPlan ? "이어서 설계" : "설계 받기", act: "resume", disabled: false, why: "아직 시작 전" };
    // 안전 확인이 남아 있으면 누를 수 없다. 버튼 위의 안전 목록(app/safety-confirm.tsx)에서 사람이 확인한다
    const why = state === "talk" ? (project.messages.some((m) => m.role === "user") ? "아이디어 정리 뒤 열려요" : "아이디어를 말하면 열려요") : state === "designing" ? "설계가 끝나면 열려요" : pendingSafety(project).length > 0 ? "안전 확인 먼저" : powerUndecided(project) ? "전원 끄는 법 먼저" : "";
    return { label: "빌드 시작", act: "start", disabled: state !== "ready" || pendingSafety(project).length > 0 || powerUndecided(project), ...(why ? { why } : {}) };
  }
  if (!started) return null;
  if (tab === "prepare") { const state = prepareState(project); return state === "order" ? { label: "다 주문했어요", act: "ordered", disabled: false } : state === "waiting" ? { label: "다 받았어요", act: "received", disabled: false } : null; }
  // 다 만들었어요는 마지막 단계까지 끝낸 뒤에만 나온다. 중간에 건너뛰는 길은 만들기 화면 맨 아래에 확인을 거쳐 따로 있다
  if (tab === "build") { if (qaOf(project).enabled || isComplete(project) || waitingForChange(project) || waitingForApproval(project)) return null; const now = buildProgress(project); if (now && !now.finished) return null; return uploadPending(project) ? { label: "다 만들었어요", act: "built", disabled: true, why: "코드 올리기 남음" } : { label: "다 만들었어요", act: "built", disabled: false, ...(now ? {} : { quiet: true }) }; }
  return null;
}
/** 빌드 시작 한 번이 차례로 부르는 예전 승인 셋. 이미 지난 것은 빼고 남은 것만 돌려준다 */
export function startSequence(project: LocalProject): Array<"approve_circuit" | "approve_mockup" | "enter_workshop"> {
  const phase = workflowFor(project).phase;
  const all = ["approve_circuit", "approve_mockup", "enter_workshop"] as const;
  return phase === "circuit" ? [...all] : phase === "mockup" ? all.slice(1) : phase === "handoff" ? all.slice(2) : [];
}
