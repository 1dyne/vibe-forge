import { boardOf, type Delivery } from "./board";
import { unusedWhenDirect } from "./build-guide/connect-way";
import { ownedCounts } from "./owned-parts";
import type { LocalProject, PartSource } from "./project-types";
import { SOURCING_LABEL, sourcingLines, type SourcingVerdict } from "./sourcing";
import { isOverseasUrl } from "./cart-shops";
import { byPrintWay } from "./print-way";
import { workflowFor } from "./workflow";
import { builtInParts, includedClaims, planLinks, planSourceKey, setupTools, type IncludedClaim, type SetupTool } from "./parts-reconcile";

// 부품 한눈에 보기: 무엇을, 몇 개, 어디서.
//
// 만드는 사람이 가장 자주 여는 것이 이 세 가지인데, 예전 부품목록은 회로가 제출된 뒤에야 생겼고
// 수량 칸이 없었다. 설계도(set_build_plan)의 부품 줄에는 이미 수량·살 곳·한 개 값이 있고,
// 달그락이 찾아 둔 구매처(record_part_source)도 회로 전부터 쌓인다. 그것을 한 표로 모은다.
//
// 회로가 있으면 회로의 부품이 기준이고(ref로 구매처·구매 상태가 정확히 이어진다),
// 회로가 아직 없으면 설계도의 부품 줄이 기준이다. 새 값을 만들지 않는다: 저장된 것만 옮겨 적는다.

export type PartStatus = "owned" | "needed" | "ordered" | "received" | "problem";
export const PART_STATUS_LABEL: Record<PartStatus, string> = { owned: "가지고 있어요", needed: "살 것", ordered: "주문함", received: "받았어요", problem: "문제 있음" };

export type PartRow = {
  key: string;
  /** 회로 부품 번호(U1 등). 회로가 없으면 없다 */
  ref?: string;
  name: string;
  /** 이 부품이 하는 일 */
  use: string;
  need: number; have: number; buy: number;
  /** 한 개 값(설계도의 어림값). 모르면 null */
  unitKRW: number | null;
  /** 달그락이 적어 둔 살 곳(가게 이름이나 "국내 전자부품 쇼핑몰" 같은 말). 링크가 아니다 */
  where: string;
  /** 쇼핑몰에서 찾을 때 넣을 말 */
  search: string;
  /** 실제로 확인한 구매처 링크 (record_part_source) */
  sources: PartSource[];
  status: PartStatus;
  /** 가진 부품과 이름만 겹쳐서, 같은 것인지 사람이 봐야 하는 경우 그 가진 부품의 이름 */
  ownedMaybe?: string;
  /** 회로 단계에서: 지금 사도 되는지 (lib/sourcing.ts) */
  when?: { verdict: SourcingVerdict; label: string; reason: string };
  expectedAt?: string | null;
  /** 다른 물건에 들어 있는 기능(보드 내장 센서, 케이스에 달린 팬): 그 물건의 이름. 살 것이 아니다 */
  builtInto?: string;
  /** 물건이 아니라 출력을 맡기는 값 (lib/print-way.ts) */
  service?: true;
};

export type PartsList = {
  /** circuit = 회로의 부품 기준, plan = 설계도의 부품 줄 기준(회로 전) */
  stage: "circuit" | "plan" | "none";
  rows: PartRow[];
  /** 어느 줄에도 잇지 못한 구매처(후보로 찾아 둔 다른 부품 등) */
  otherSources: Array<{ ref: string; sources: PartSource[] }>;
  /** 설계도가 값을 매긴 도구·처음 한 번 드는 것(USB 케이블, 가위, 멀티미터). 부품 줄과 겹치는 것은 빠져 있다 */
  tools: SetupTool[];
  /** 상자에 함께 온다고 근거 없이 가정한 것: 따로 사야 할 수 있다 */
  maybe: IncludedClaim[];
  summary: { kinds: number; toBuy: number; ordered: number; received: number; owned: number; /** 살 것 가운데 값을 아는 줄의 합 */ buyKRW: number; unpriced: number };
};

const norm = (text: string) => text.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");

/** 모델 이름처럼 보이는 낱말(영문과 숫자가 섞인 4자 이상: WS2812B, 74AHCT125, ESP32S3) */
const modelWords = (text: string) => (text.toUpperCase().match(/[A-Z0-9][A-Z0-9-]{3,}/g) ?? []).map((w) => w.replace(/-/g, "")).filter((w) => /[A-Z]/.test(w) && /[0-9]/.test(w));
/**
 * 회로의 부품과 설계도의 줄이 같은 물건인가. 이름이 꼭 같지 않아도 된다:
 * 한쪽 이름이 다른 쪽에 들어 있거나(4자 이상), 모델 낱말이 하나라도 같으면 같은 줄로 본다.
 * 회로는 "WS2812B 60구/m, 24알", 설계도는 "WS2812B LED 스트립 1m"처럼 적기 때문이다.
 */
export function samePart(a: string, b: string): boolean {
  const x = norm(a), y = norm(b);
  if (!x || !y) return false;
  if (x === y) return true;
  if (Math.min(x.length, y.length) >= 4 && (x.includes(y) || y.includes(x))) return true;
  const words = new Set(modelWords(a));
  return modelWords(b).some((w) => words.has(w));
}

/** 같은 물건을 다르게 적는 말을 하나로 맞춘다 (라즈베리파이 ↔ Raspberry Pi, 아답터 ↔ 어댑터) */
const SAME_WORD: Array<[RegExp, string]> = [[/라즈베리\s*파이/g, " raspberry pi "], [/아두이노/g, " arduino "], [/아답터|아댑터|어답터/g, "어댑터"], [/리더기|리더/g, " 리더 "], [/마이크로\s*sd|micro\s*sd/gi, " microsd "], [/usb[- ]?c|c\s?타입|type[- ]?c/gi, " usbc "]];
const FILLER = new Set(["공식", "정품", "model", "b", "용", "the", "for", "검은색", "black", "white", "흰색", "가이드북", "국내", "kc"]);
/** 이름을 낱말로 쪼갠다. 숫자와 한글·영문이 붙은 곳(라즈베리파이5)도 뗀다 */
export function partWords(text: string): string[] {
  let t = text.toLowerCase();
  for (const [re, to] of SAME_WORD) t = t.replace(re, to);
  t = t.replace(/([가-힣])([0-9a-z])/g, "$1 $2").replace(/([0-9a-z])([가-힣])/g, "$1 $2");
  return [...new Set(t.split(/[^0-9a-z가-힣]+/).filter((w) => w && !FILLER.has(w)))];
}
/**
 * 두 이름이 얼마나 같은 물건인가 (0~1). 모델 낱말(SC1160, UA440C)이 같으면 1,
 * 아니면 겹치는 낱말 수 ÷ 두 이름의 낱말 전체. "Raspberry Pi 5 Model B 4GB"와 "Raspberry Pi 5 4GB"는 1이고,
 * 보드와 그 보드의 케이스처럼 앞머리만 같은 이름은 낮다.
 */
export function partLikeness(a: string, b: string): number {
  if (samePart(a, b)) return 1;
  const x = partWords(a), y = new Set(partWords(b));
  if (!x.length || !y.size) return 0;
  const shared = x.filter((w) => y.has(w)).length;
  return shared < 2 ? 0 : shared / (x.length + y.size - shared);
}
const LIKE_ENOUGH = 0.5;

const KIND_WORD: Array<[RegExp, string]> = [[/^C\d/i, "세라믹 콘덴서"], [/^R\d/i, "저항"], [/^D\d/i, "다이오드"], [/^L\d/i, "인덕터"], [/^LED\d/i, "LED"]];
/**
 * 가게 검색창에 넣을 깨끗한 낱말. 화면의 이름을 그대로 넣으면 수량·설명이 섞여 찾아지지 않는다
 * ("WS2812B 60구/m, 24알" → "WS2812B 60구/m", "USB-C 전원 브레이크아웃 (CC 5.1kΩ 포함)" → "USB-C 전원 브레이크아웃").
 * 괄호 안, 쉼표 뒤, 수량(24알·2개·x2)을 빼고, 값만 적힌 부품(100nF, 330Ω)에는 부품 종류를 붙인다.
 */
export function searchWord(name: string, ref?: string): string {
  let text = name.replace(/\([^)]*\)|\[[^\]]*\]/g, " ").split(/[,;·]/)[0];
  text = text.replace(/(^|\s)(x|×)?\d+\s?(알|개|장|세트|줄|쌍|ea|pcs)(?=\s|$)/gi, " ").replace(/\s+/g, " ").trim();
  if (!text) text = name.trim();
  const kind = ref ? KIND_WORD.find(([re]) => re.test(ref))?.[1] : undefined;
  if (kind && /^[\d.]+\s?(p|n|u|µ|m)?(F|H|Ω|ohm|R|k|K|M)(?![A-Za-z])/.test(text) && !text.includes(kind)) text = `${kind} ${text}`;
  return text.slice(0, 60);
}
/** 괄호 속 설명(왼쪽·오른쪽, 규격)을 뺀 이름 */
const bare = (name: string) => name.replace(/\([^)]*\)/g, " ").trim();
const deliveryStatus = (d: Delivery | undefined): PartStatus | null => !d ? null : d.status === "arrived" ? "received" : d.status === "problem" ? "problem" : "ordered";
/** 사람이 화면에서 '주문했어요'를 누를 때 배송 기록에 쓰는 이름 (board의 delivery.label은 80자까지) */
export const deliveryLabel = (name: string) => name.trim().slice(0, 80);

/** 가장 닮은 것 하나. 충분히 닮지 않았으면 없다 */
function likest<T>(name: string, pool: T[], nameOf: (item: T) => string | string[]): T | undefined {
  let best: T | undefined, top = 0;
  for (const item of pool) { const score = Math.max(...[nameOf(item)].flat().map((n) => partLikeness(name, n))); if (score > top) { top = score; best = item; } }
  return top >= LIKE_ENOUGH ? best : undefined;
}

/** 이름에 적어 둔 "(보유)": 이미 가진 것이다 */
const HAVE_IT = /\(\s*보유[^)]*\)/;
export function partsList(project: LocalProject): PartsList {
  const workflow = workflowFor(project);
  // 사람이 "국내에서만 살게요"를 골랐으면 해외 주소는 살 곳이 아니라 자료로만 보인다
  const domesticOnly = workflow.profile.extras?.overseasOrder === "domestic_only";
  const sources = !domesticOnly ? workflow.partSources ?? {} : Object.fromEntries(Object.entries(workflow.partSources ?? {}).map(([ref, list]) => [ref, list.map((s) => (isOverseasUrl(s.url) ? { ...s, doc: true } : s))]));
  const deliveries = boardOf(project).real.deliveries;
  const byLabel = (name: string, ref?: string) => deliveries.find((d) => (ref && d.ref === ref) || d.label.trim().toLowerCase() === deliveryLabel(name).toLowerCase());
  // 바로 납땜하기로 했으면 브레드보드는 살 것이 아니다
  const modules = (project.buildPlan?.modules ?? []).filter((m) => !unusedWhenDirect(project, m.part));
  const components = project.build?.blueprint.components ?? [];
  const used = new Set<string>();
  let rows: PartRow[] = [];
  let stage: PartsList["stage"] = "none";
  /** 회로의 부품과 이어진 설계도의 줄 */
  const matched = new Set<(typeof modules)[number]>();

  if (components.length) {
    stage = "circuit";
    const lines = sourcingLines(project);
    // 이름이 꼭 같은 줄은 그 부품의 것이다. 비슷한 이름으로 잇는 것은 남은 줄에서만 한다
    const exact = new Set(modules.filter((m) => components.some((c) => norm(m.part) === norm(c.valueOrModel))));
    // 같은 물건인 줄은 서버가 한 번 맞춰 둔 것을 먼저 쓴다(이름이 조금 달라도 한 줄이 된다). lib/parts-reconcile.ts
    const links = planLinks(project);
    const builtIn = builtInParts(project);
    const planOf = new Map<string, number>();
    rows = components.map((c, i) => {
      const line = lines[i];
      // 설계도에 같은 물건의 줄이 있으면 살 곳·검색어·한 개 값을 가져온다. 들어 있는 기능은 줄을 가져가지 않는다(그 줄은 그것이 들어 있는 물건의 것이다)
      const mine = (links.byRef.get(c.ref) ?? []).map((at) => modules[at]);
      const plan = builtIn.has(c.ref) ? undefined : mine[0] ?? modules.find((m) => !exact.has(m) && !links.linked.has(modules.indexOf(m)) && samePart(m.part, c.valueOrModel))
        // 설계도는 "작은 기어 모터" 2개 한 줄, 회로는 "(왼쪽)"·"(오른쪽)" 두 부품인 때: 뒤의 것도 같은 줄의 것이다
        ?? modules.find((m) => (m.qty ?? 1) > 1 && samePart(bare(m.part), bare(c.valueOrModel)))
        // 낱말로 견줘 충분히 닮은 남은 줄
        ?? likest(c.valueOrModel, modules.filter((m, at) => !exact.has(m) && !matched.has(m) && !links.linked.has(at)), (m) => m.part);
      if (plan) matched.add(plan);
      if (plan && mine.length < 2) planOf.set(c.ref, modules.indexOf(plan));
      mine.forEach((m) => matched.add(m));
      const d = byLabel(c.valueOrModel, c.ref);
      const bought = workflow.purchases[c.ref];
      const mineToo = HAVE_IT.test(c.valueOrModel) || !!plan && HAVE_IT.test(plan.part);
      const status: PartStatus = line.verdict === "owned" || mineToo ? "owned" : bought && bought !== "needed" ? bought : deliveryStatus(d) ?? "needed";
      if (sources[c.ref]?.length) used.add(c.ref);
      return { key: c.ref, ref: c.ref, name: c.valueOrModel, use: c.reason, need: line.need, have: line.have, buy: line.verdict === "owned" || mineToo ? 0 : line.buy, unitKRW: mine.length > 1 ? (mine.some((m) => m.estPriceKRW == null) ? null : mine.reduce((sum, m) => sum + (m.estPriceKRW ?? 0) * (m.qty ?? 1), 0)) : plan?.estPriceKRW ?? null, where: plan?.whereToBuy ?? "", search: plan?.searchKeyword ?? "", sources: sources[c.ref] ?? [], status,
        ...(builtIn.has(c.ref) ? { builtInto: builtIn.get(c.ref)!.host } : {}),
        ...(line.owned?.certainty === "name" ? { ownedMaybe: line.owned.part.name } : {}),
        when: { verdict: line.verdict, label: SOURCING_LABEL[line.verdict], reason: line.reason }, ...(d?.expectedAt ? { expectedAt: d.expectedAt } : {}) };
    });
    // 같은 장치를 여러 대 만들면 회로는 한 대만 그리고 설계도의 줄에 전체 개수가 있다(센서 노드 6개). 모자란 만큼을 첫 줄에 더한다: 하나만 사라고 하지 않는다
    for (const [i, m] of modules.entries()) {
      const at = rows.filter((r) => r.ref && !builtIn.has(r.ref) && planOf.get(r.ref) === i);
      const short = (m.qty ?? 1) - at.reduce((sum, r) => sum + r.need, 0);
      if (!at.length || short <= 0 || at.some((r) => r.status === "owned")) continue;
      at[0].need += short; at[0].buy += short;
    }
  } else if (modules.length) {
    stage = "plan";
    const counts = ownedCounts(workflow.profile, modules.map((m) => ({ catalogId: project.buildPlan!.board.catalogId && m.part === project.buildPlan!.board.model ? project.buildPlan!.board.catalogId : null, model: m.part, qty: m.qty ?? 1 })));
    // 구매처는 ref(임시 이름)로 저장돼 있어 설계도의 줄과 바로 이어지지 않는다. 상품 제목에 그 줄의 검색어나 부품 이름이 그대로 들어 있을 때만 잇는다.
    const all = Object.entries(sources).flatMap(([ref, list]) => list.map((source) => ({ ref, source })));
    const taken = new Set<string>();
    rows = modules.map((m, i) => {
      const c = counts[i];
      const keys = [m.searchKeyword, m.part].map(norm).filter((k) => k.length >= 4);
      const mine = all.filter(({ source }) => !taken.has(source.url) && keys.some((k) => norm(source.title).includes(k)));
      mine.forEach(({ source }) => taken.add(source.url));
      const sure = c.hit?.certainty === "card";
      const d = byLabel(m.part);
      const status: PartStatus = sure && c.buy === 0 ? "owned" : deliveryStatus(d) ?? "needed";
      return { key: `plan-${i}`, name: m.part, use: m.function, need: c.need, have: sure ? c.have : 0, buy: sure ? c.buy : c.need, unitKRW: m.estPriceKRW, where: m.whereToBuy, search: m.searchKeyword, sources: mine.map((x) => x.source), status,
        ...(c.hit && !sure ? { ownedMaybe: c.hit.part.name } : {}), ...(d?.expectedAt ? { expectedAt: d.expectedAt } : {}) };
    });
    // 이어지지 않은 구매처만 '그 밖에'로 보낸다
    rows = byPrintWay(project, rows);
    const otherSources = Object.entries(sources).map(([ref, list]) => ({ ref, sources: list.filter((s) => !taken.has(s.url)) })).filter((x) => x.sources.length);
    return { stage, rows, otherSources, tools: setupTools(project).filter((t) => !unusedWhenDirect(project, t.name)), maybe: includedClaims(project), summary: summarize(rows) };
  }
  // 회로에는 없지만 설계도가 사라고 한 것(전원 어댑터, 케이블, 전선, 기판, 몸체 재료)도 살 것이다. 빠뜨리지 않는다.
  if (stage === "circuit") {
    // 승인한 수정안으로 회로에서 뺀 부품은 설계도의 옛 줄에 남아 있어도 살 것이 아니다
    const now = new Set((project.build?.blueprint.components ?? []).map((c) => c.ref)), planned = project.buildPlan?.updatedAt ?? "";
    const gone = (project.revision?.proposals ?? []).filter((p) => p.status === "approved" && (p.decidedAt ?? "") > planned).flatMap((p) => p.previous?.build?.blueprint.components ?? []).filter((c) => !now.has(c.ref));
    // 이름의 맨 앞 모델 이름("FSR 402 호환품"과 "FSR 402 호환 압력 센서")
    const head = (name: string) => (/^[A-Za-z][A-Za-z0-9-]*(?:\s+\d[A-Za-z0-9-]*)?/.exec(name)?.[0] ?? "").toLowerCase().replace(/^[a-z]{1,2}$/, "");
    modules.forEach((m, i) => {
      if (matched.has(m)) return;
      if (gone.some((c) => samePart(c.valueOrModel, m.part) || likest(c.valueOrModel, [m], (x) => x.part) || (head(c.valueOrModel) !== "" && head(c.valueOrModel) === head(m.part)))) return;
      // 이름에 '(보유)'라고 적어 둔 것은 이미 가진 것이다
      if (HAVE_IT.test(m.part)) { rows.push({ key: `plan-${i}`, name: m.part.replace(/\s*\(\s*보유[^)]*\)/, "").trim(), use: m.function, need: m.qty ?? 1, have: m.qty ?? 1, buy: 0, unitKRW: null, where: "", search: "", sources: [], status: "owned" }); return; }
      const d = byLabel(m.part);
      rows.push({ key: `plan-${i}`, name: m.part, use: m.function, need: m.qty ?? 1, have: 0, buy: m.qty ?? 1, unitKRW: m.estPriceKRW, where: m.whereToBuy, search: m.searchKeyword, sources: sources[planSourceKey(m.part)] ?? [], status: deliveryStatus(d) ?? "needed", ...(d?.expectedAt ? { expectedAt: d.expectedAt } : {}) });
      if (sources[planSourceKey(m.part)]?.length) used.add(planSourceKey(m.part));
    });
  }
  rows = byPrintWay(project, rows);
  // 회로의 번호와 다른 이름(CASE1, RDR1)으로 적힌 구매처: 상품 제목이 어느 줄과 같은 물건인지 보고 그 줄에 붙인다.
  // 이미 구매처가 있는 줄에는 붙이지 않는다(견줘 본 다른 후보는 '그 밖에'에 남는다)
  const otherSources: PartsList["otherSources"] = [];
  for (const [ref, list] of Object.entries(sources)) {
    if (used.has(ref) || !list.length) continue;
    const left: PartSource[] = [];
    for (const source of list) {
      const row = likest(source.title, rows.filter((r) => !r.builtInto && (!r.sources.length || r.sources.some((x) => x.url === source.url))), (r) => [r.name, r.search].filter(Boolean));
      if (row) { if (!row.sources.some((x) => x.url === source.url)) row.sources = [...row.sources, source]; }
      else left.push(source);
    }
    if (left.length) otherSources.push({ ref, sources: left });
  }
  return { stage, rows, otherSources, tools: setupTools(project).filter((t) => !unusedWhenDirect(project, t.name)), maybe: includedClaims(project), summary: summarize(rows) };
}

/** 같은 부품이 회로에 여러 번 나오면(SG90 4개) 살 때는 한 줄이다: 이름과 상태가 같은 줄을 하나로 묶고 수를 더한다. 설계의 목록·장바구니·기다리는 중이 같은 줄 수가 된다 */
export type SamePartRow = PartRow & { refs: string[] };
export function sameParts(rows: PartRow[]): SamePartRow[] {
  const out = new Map<string, SamePartRow>();
  for (const r of rows) {
    const key = `${norm(r.name) || r.name}|${r.status}|${r.builtInto ?? ""}|${r.buy > 0}`, same = out.get(key);
    if (!same) { out.set(key, { ...r, refs: r.ref ? [r.ref] : [] }); continue; }
    if (r.ref) same.refs.push(r.ref);
    const uses = [...new Set([...same.use.split(", "), r.use])].filter(Boolean);
    Object.assign(same, { need: same.need + r.need, have: same.have + r.have, buy: same.buy + r.buy, unitKRW: same.unitKRW ?? r.unitKRW, use: uses.join(", "), sources: [...same.sources, ...r.sources.filter((s) => !same.sources.some((x) => x.url === s.url))] });
  }
  return [...out.values()];
}

function summarize(all: PartRow[]): PartsList["summary"] {
  // 다른 물건에 들어 있는 기능은 부품 수에도, 가진 것에도 세지 않는다
  const rows = sameParts(all.filter((r) => !r.builtInto));
  const buying = rows.filter((r) => r.status === "needed" && r.buy > 0);
  return { kinds: rows.length, toBuy: buying.length, ordered: rows.filter((r) => r.status === "ordered").length, received: rows.filter((r) => r.status === "received").length, owned: rows.filter((r) => r.status === "owned").length,
    buyKRW: buying.reduce((sum, r) => sum + (r.unitKRW ?? 0) * r.buy, 0), unpriced: buying.filter((r) => r.unitKRW == null).length };
}

export const hasParts = (project: LocalProject) => { const list = partsList(project); return list.rows.length > 0 || list.otherSources.length > 0; };

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
export function partsSummaryText(s: PartsList["summary"]): string {
  return [`부품 ${s.kinds}종`, s.toBuy ? `살 것 ${s.toBuy}종` : "", s.ordered ? `주문함 ${s.ordered}종` : "", s.received ? `받음 ${s.received}종` : "", s.owned ? `가진 것 ${s.owned}종` : ""].filter(Boolean).join(" · ");
}

const esc = (v: string) => v.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;").replace(/"/g, "&quot;");
/** 내려받는 부품목록(HTML 표). 화면은 app/parts-view.tsx */
export function partsHtml(project: LocalProject): string {
  const list = partsList(project);
  const src = (sources: PartSource[]) => sources.map((s) => `<a href="${esc(s.url)}" rel="noreferrer noopener">${esc(s.title)}</a>${s.price ? ` · ${esc(s.price)}` : ""} <small>(${esc(s.checkedAt.slice(0, 10))} 확인)</small>`).join("<br>");
  const rows = list.rows.map((r) => `<tr><td>${r.ref ? `<small>${esc(r.ref)}</small> ` : ""}${esc(r.name)}<br><small>${esc(r.use)}</small></td><td>${r.need}</td><td>${r.buy}</td><td>${r.unitKRW == null ? "-" : won(r.unitKRW)}</td><td>${[esc(r.where), src(r.sources)].filter(Boolean).join("<br>") || "-"}</td><td>${PART_STATUS_LABEL[r.status]}</td></tr>`).join("");
  const others = list.otherSources.length ? `<h2>그 밖에 찾아 둔 구매처</h2><ul>${list.otherSources.map((o) => `<li>${esc(o.ref)}: ${src(o.sources)}</li>`).join("")}</ul>` : "";
  return `<!doctype html><html lang="ko"><meta charset="utf-8"><title>${esc(project.name)} · 부품목록</title><style>body{font:14px/1.8 system-ui;padding:24px;color:#1f1f1f}table{border-collapse:collapse;width:100%}td,th{border:1px solid #d8dcdb;padding:12px;text-align:left;vertical-align:top}th{background:#edf2f1}small{color:#667}</style><h1>${esc(project.name)} · 부품목록</h1><p>${esc(partsSummaryText(list.summary))}${list.stage === "plan" ? " · 회로를 그리기 전의 목록이라 바뀔 수 있어요." : ""} 가격과 재고는 사기 전에 다시 확인해 주세요.</p><table><thead><tr><th>부품 / 하는 일</th><th>필요</th><th>살 것</th><th>한 개 값(어림)</th><th>살 곳 · 확인한 구매처</th><th>상태</th></tr></thead><tbody>${rows}</tbody></table>${others}</html>`;
}
