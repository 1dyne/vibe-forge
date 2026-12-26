import { builtInDuplicates } from "./parts/rules";
import type { BuildPlan, CircuitComponent, LocalProject, PartSource } from "./project-types";

// 부품 기록 맞추기. 설계 도구(set_build_plan, submit_circuit, record_part_source)가 저장할 때 서버가 돌리고,
// 부품 목록(lib/parts-list.ts)과 살 때 판단(lib/sourcing.ts)이 같은 계산을 읽는다. 화면에서 고치지 않는다.
//
// 바깥 테스터 세 사람의 기록에서 나온 것:
// 1. 보드나 케이스에 들어 있는 기능(보드 내장 움직임 센서, 케이스에 달린 팬)이 따로 살 부품 한 줄로 잡혔다 → 그 물건의 기능이지 부품이 아니다.
// 2. 같은 물건이 회로의 부품과 설계도의 줄로 두 번 적혔다(이름이 조금 달라서: "Raspberry Pi 5 Model B 4GB" / "Raspberry Pi 5 4GB",
//    "Raspberry Pi 27W …" / "라즈베리파이 27W …", "DC 잭 + 어댑터" 한 줄 / 어댑터 줄 + DC 잭 줄).
// 3. 찾아 둔 상품 링크가 임시 이름(CASE1, RDR1)으로 저장돼 어느 줄에도 붙지 못했다.
// 4. "상자에 함께 온다고 가정"한 것(전용 선)이 살 것에도, 확인할 것에도 없었다.
// 5. 설계도가 값을 매긴 것(USB-C 케이블, 가위, 멀티미터)이 살 것 목록에 없었다.

type Module = BuildPlan["modules"][number];

// ── 같은 물건인가 ────────────────────────────────────────────────────────────
const ALIASES: Array<[RegExp, string]> = [
  [/라즈베리\s*파이/g, " raspberry pi "], [/raspberrypi/gi, " raspberry pi "], [/아두이노/g, " arduino "], [/(어댑터|아답터|어답터|adapter|adaptor)/gi, " adapter "],
  [/케이블|cable/gi, " cable "], [/케이스|case/gi, " case "], [/리더기|리더|reader/gi, " reader "], [/단자|terminal/gi, " terminal "], [/모터|motor/gi, " motor "],
  [/센서|sensor/gi, " sensor "], [/티피링크|tp-?link/gi, " tplink "], [/마이크로\s*sd|micro\s*sd/gi, " microsd "], [/(\d)\s*[x×*]\s*(\d)/g, "$1 $2"], [/usb[- ]?c\b/gi, " usb c "], [/데이터\s*전송/g, " 데이터 "]
];
/** 물건을 가르지 못하는 낱말(있어도 없어도 같은 물건이다) */
const FILLER = new Set(["model", "b", "공식", "정품", "official", "모듈", "module", "버전", "version", "the", "용", "세트", "set", "보드", "board", "유닛", "unit", "black", "white", "검은색", "흰색", "플러그", "타입", "type"]);
/** 이름을 견줄 낱말들로. 괄호 안의 말도 낱말로 센다 */
export function itemTokens(text: string): string[] {
  let t = ` ${text.toLowerCase()} `;
  for (const [re, to] of ALIASES) t = t.replace(re, to);
  // "pi5" → "pi 5", "5.5x2.1mm" → "5.5 2.1mm"
  t = t.replace(/\bpi(\d)/g, "pi $1");
  return [...new Set((t.match(/[0-9]+(?:\.[0-9]+)?[a-zµ가-힣]*|[a-z][a-z0-9-]*|[가-힣]+/g) ?? []).map((w) => w.replace(/-/g, "")).filter((w) => w && !FILLER.has(w)))];
}
/** 물건을 특정하는 낱말인가(숫자가 들었거나 세 글자 이상의 영문) */
const specific = (w: string) => /\d/.test(w) || /^[a-z]{3,}$/.test(w);
/** 0~1: 두 이름이 같은 물건을 가리키는 정도. 0.6부터 같은 물건으로 본다 */
export function itemScore(a: string, b: string): number {
  const x = itemTokens(a), y = itemTokens(b);
  if (!x.length || !y.length) return 0;
  const [small, large] = x.length <= y.length ? [x, new Set(y)] : [y, new Set(x)];
  const common = small.filter((w) => large.has(w));
  if (!common.some(specific)) return 0;
  // 한쪽 이름의 낱말이 모두 다른 쪽에 들어 있다(두 낱말 이상): "5V 3A 어댑터" ⊂ "5V 3A DC 어댑터 (5.5×2.1mm 플러그)"
  if (common.length === small.length && small.length >= 2) return 0.9;
  return common.length / (x.length + y.length - common.length);
}
export const sameItem = (a: string, b: string): boolean => itemScore(a, b) >= 0.6;

// ── 1. 들어 있는 기능 ───────────────────────────────────────────────────────
const BUILT_IN_WORD = /내장|빌트인|built[- ]?in|온보드|on[- ]?board|에 달린|에 들어 있는/i;
const KEEPS_OWN = /두 번째|둘째|추가로|하나 더|보드 것 말고|외장|별도/;
/** 회로의 부품 가운데 다른 물건에 들어 있는 기능(ref → 어느 물건에 들어 있는지와 사람에게 할 말). 살 것이 아니다 */
export function builtInParts(project: Pick<LocalProject, "build" | "buildPlan">): Map<string, { host: string; hostRef?: string; message: string }> {
  const components = project.build?.blueprint.components ?? [];
  const out = new Map<string, { host: string; hostRef?: string; message: string }>();
  // 부품 카드로 아는 것(카메라가 달린 보드에 카메라 모듈)
  for (const [ref, hit] of builtInDuplicates(components)) out.set(ref, { host: hit.evidence.match(/board=(\S+)/)?.[1] ?? "보드", message: hit.message });
  const boards = components.filter((c) => c.type === "board" || c.type === "controller");
  const hosts: Array<{ name: string; ref?: string }> = [...components.map((c) => ({ name: c.valueOrModel, ref: c.ref })), ...(project.buildPlan?.modules ?? []).map((m) => ({ name: m.part }))];
  for (const c of components) {
    if (out.has(c.ref) || boards.includes(c) || !BUILT_IN_WORD.test(c.valueOrModel) || KEEPS_OWN.test(c.reason)) continue;
    // "X 내장 Y": X가 이 설계의 다른 물건이면 거기에 들어 있다. "보드 내장 Y"는 보드에 들어 있다.
    const before = c.valueOrModel.split(BUILT_IN_WORD)[0].trim();
    const named = before.length >= 3 ? hosts.filter((h) => h.ref !== c.ref && !BUILT_IN_WORD.test(h.name)).map((h) => ({ h, score: itemScore(before, h.name) })).sort((a, b) => b.score - a.score)[0] : undefined;
    const host = named && named.score >= 0.6 ? named.h : /^(보드|본체|기판)?\s*$/.test(before) || /보드|board/i.test(before) ? (boards[0] ? { name: boards[0].valueOrModel, ref: boards[0].ref } : null) : null;
    if (!host) continue;
    out.set(c.ref, { host: host.name, ...(host.ref ? { hostRef: host.ref } : {}), message: `${host.name}에 들어 있는 기능이에요. 따로 사지 않아요.` });
  }
  return out;
}

// ── 2. 회로의 부품 ↔ 설계도의 줄 ─────────────────────────────────────────────
const norm = (text: string) => text.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
/** 한 줄에 두 물건을 적은 이름을 나눈다: "DC 잭 … + 5V 3A 어댑터" */
const pieces = (name: string) => name.split(/\s+\+\s+|\s+및\s+/).map((x) => x.trim()).filter((x) => x.length >= 2);
/**
 * 회로의 부품마다 같은 물건인 설계도의 줄(번호). 한 부품이 두 줄을 덮을 수도 있다(한 줄에 두 물건을 적은 부품).
 * 들어 있는 기능(builtInParts)은 설계도의 줄과 잇지 않는다: 그 줄은 그것이 들어 있는 물건의 줄이다.
 * 이름이 꼭 같은 줄은 여러 부품이 함께 쓴다(MG90S 네 개 ↔ "MG90S" 한 줄, 수량 4).
 */
export function planLinks(project: Pick<LocalProject, "build" | "buildPlan">): { byRef: Map<string, number[]>; linked: Set<number> } {
  const components = project.build?.blueprint.components ?? [];
  const modules = project.buildPlan?.modules ?? [];
  const builtIn = builtInParts(project);
  const byRef = new Map<string, number[]>();
  const linked = new Set<number>();
  const free = (i: number) => !linked.has(i);
  const own = components.filter((c) => !builtIn.has(c.ref));
  // 이름이 꼭 같은 줄부터
  for (const c of own) { const i = modules.findIndex((m) => norm(m.part) === norm(c.valueOrModel)); if (i >= 0) byRef.set(c.ref, [i]); }
  for (const list of byRef.values()) list.forEach((i) => linked.add(i));
  // 남은 부품과 남은 줄: 가장 닮은 짝부터 잇는다
  const pairs: Array<{ ref: string; i: number; score: number }> = [];
  for (const c of own) {
    if (byRef.has(c.ref)) continue;
    for (const part of pieces(c.valueOrModel).length > 1 ? pieces(c.valueOrModel) : [c.valueOrModel]) {
      modules.forEach((m, i) => { if (!free(i)) return; const score = Math.max(itemScore(part, m.part), norm(part).length >= 4 && norm(m.part).length >= 4 && (norm(part).includes(norm(m.part)) || norm(m.part).includes(norm(part))) ? 0.8 : 0); if (score >= 0.6) pairs.push({ ref: c.ref, i, score }); });
    }
  }
  for (const pair of pairs.sort((a, b) => b.score - a.score)) {
    if (!free(pair.i)) continue;
    const mine = byRef.get(pair.ref) ?? [];
    // 한 부품이 두 줄을 가지는 것은 이름을 '+'로 이어 적었을 때만
    if (mine.length && pieces(components.find((c) => c.ref === pair.ref)!.valueOrModel).length <= mine.length) continue;
    byRef.set(pair.ref, [...mine, pair.i]);
    linked.add(pair.i);
  }
  return { byRef, linked };
}

// ── 3. 찾아 둔 상품을 제 줄에 ───────────────────────────────────────────────
/** 회로에 없는 설계도 줄의 구매처를 적어 두는 이름 */
export const planSourceKey = (part: string) => `plan:${norm(part).slice(0, 60)}`;
/**
 * 임시 이름(CASE1, RDR1)으로 적힌 구매처를 같은 물건의 줄로 옮긴다: 회로의 부품이면 그 ref로, 회로에 없는 설계도의 줄이면 planSourceKey로.
 * 어느 줄인지 알 수 없는 것은 그대로 둔다(화면이 '그 밖에 찾아 둔 구매처'로 보인다). 옮긴 수를 돌려준다.
 */
export function rekeySources(project: Pick<LocalProject, "build" | "buildPlan">, sources: Record<string, PartSource[]>): number {
  const components = project.build?.blueprint.components ?? [];
  const modules = project.buildPlan?.modules ?? [];
  const refs = new Set(components.map((c) => c.ref));
  const links = planLinks(project);
  const builtIn = builtInParts(project);
  let moved = 0;
  const put = (key: string, list: PartSource[]) => { sources[key] = [...list, ...(sources[key] ?? []).filter((s) => !list.some((x) => x.url === s.url))].slice(0, 5); };
  for (const key of Object.keys(sources)) {
    if (key.startsWith("plan:")) {
      // 회로가 나중에 와서 그 줄이 회로의 부품과 이어졌으면 부품 쪽으로 옮긴다
      const i = modules.findIndex((m) => planSourceKey(m.part) === key);
      const ref = i >= 0 ? [...links.byRef].find(([, list]) => list.includes(i))?.[0] : undefined;
      if (ref) { put(ref, sources[key]); delete sources[key]; moved += 1; }
      continue;
    }
    if (refs.has(key) && !builtIn.has(key)) continue;
    const list = sources[key];
    const title = (s: PartSource) => s.title;
    const score = (name: string, search = "") => Math.max(...list.map((s) => Math.max(itemScore(title(s), name), search && norm(search).length >= 4 && norm(title(s)).includes(norm(search)) ? 0.7 : 0)));
    // 들어 있는 기능의 이름으로 적힌 구매처는 그것이 들어 있는 물건의 것이다
    const hostName = builtIn.get(key)?.host;
    const best = [
      ...components.filter((c) => !builtIn.has(c.ref)).map((c) => ({ to: c.ref, score: Math.max(score(c.valueOrModel), hostName && sameItem(hostName, c.valueOrModel) ? 1 : 0) })),
      ...modules.map((m, i) => ({ to: [...links.byRef].find(([, at]) => at.includes(i))?.[0] ?? planSourceKey(m.part), score: Math.max(score(m.part, m.searchKeyword), hostName && sameItem(hostName, m.part) ? 1 : 0) }))
    ].sort((a, b) => b.score - a.score)[0];
    if (!best || best.score < 0.6 || best.to === key) continue;
    put(best.to, list);
    delete sources[key];
    moved += 1;
  }
  return moved;
}

// ── 4. 함께 온다고 가정한 것 ────────────────────────────────────────────────
const INCLUDED = /(동봉|함께\s*(오|들어|포함)|같이\s*(오|들어)|상자에\s*(들어|포함)|포함(돼|되어|된)|딸려\s*오|들어\s*있(다고|는\s*것으로|을\s*것))/;
const GUESS = /가정|추정|으로\s*봤|일\s*거|일\s*것|예상|아마/;
export type IncludedClaim = { /** 따로 사야 할 수 있는 것 */ item: string; /** 가정한 문장 그대로 */ claim: string };
/**
 * "상자에 함께 온다"고 근거 없이 가정한 것. 근거(확인한 판매 페이지의 구성품)가 없으면 따로 사야 할 수 있는 것으로 알린다.
 * 회로의 가정(assumptions)·직접 확인할 것(humanChecks), 설계도의 부품 줄 설명과 처음 드는 것에서 찾는다.
 */
export function includedClaims(project: Pick<LocalProject, "build" | "buildPlan" | "workflow">): IncludedClaim[] {
  // 근거: 확인한 판매 페이지의 메모에 구성품으로 적혀 있으면 가정이 아니다
  const proofs = Object.values(project.workflow?.partSources ?? {}).flat().map((s) => `${s.title} ${s.note}`).filter((t) => /구성품|포함|동봉|함께/.test(t));
  const proven = (item: string) => proofs.some((t) => itemTokens(item).filter((w) => w.length >= 2).some((w) => t.toLowerCase().includes(w)));
  const texts = [
    ...(project.build?.blueprint.assumptions ?? []), ...(project.build?.blueprint.humanChecks ?? []),
    ...(project.buildPlan?.modules ?? []).flatMap((m) => [m.why, m.connection]), ...(project.buildPlan?.setupItems ?? []).map((s) => `${s.item}: ${s.why}`),
    ...(project.buildPlan?.preBuyChecks ?? []).filter((c) => c.status === "unknown").map((c) => c.item)
  ];
  const out: IncludedClaim[] = [];
  for (const text of texts) {
    if (typeof text !== "string") continue; // 예전 기록에는 빈 칸이 있다
    for (const sentence of text.split(/(?<=[.。!?])\s+|\n/)) {
      if (!INCLUDED.test(sentence) || !(GUESS.test(sentence) || /확인|들어 있는지/.test(sentence))) continue;
      // 무엇이 함께 온다는 것인가: "…의/에 X이/가 들어 있는지", "X은/는 함께 오는 것으로"
      const item = (/(?:상자|박스|유닛|키트|보드)에\s*(.{2,24}?)(?:이|가)\s*(?:들어|함께|같이|동봉)/.exec(sentence)?.[1] ?? /^(.{2,30}?)(?:은|는|이|가)\s/.exec(sentence.trim())?.[1] ?? sentence.trim().slice(0, 30)).replace(/^[-·\s]+/, "").trim();
      if (item && !proven(item) && !out.some((x) => x.item === item)) out.push({ item, claim: sentence.trim().slice(0, 160) });
    }
  }
  return out.slice(0, 6);
}

// ── 5. 처음 한 번 드는 것(도구) ─────────────────────────────────────────────
export type SetupTool = { name: string; why: string; unitKRW: number | null };
/** 설계도가 값을 매긴 도구·처음 한 번 드는 것 가운데 부품 줄과 겹치지 않는 것. 살 것 목록의 '도구'에 들어간다 */
export function setupTools(project: Pick<LocalProject, "buildPlan">): SetupTool[] {
  const modules = project.buildPlan?.modules ?? [];
  const out: SetupTool[] = [];
  for (const s of project.buildPlan?.setupItems ?? []) {
    const name = s.item.replace(/\([^)]*\)/g, " ").replace(/\s+/g, " ").trim();
    if (!name || modules.some((m) => sameItem(m.part, name) || norm(m.part) === norm(name)) || out.some((x) => sameItem(x.name, name))) continue;
    out.push({ name, why: s.why, unitKRW: s.estPriceKRW });
  }
  return out;
}

// ── 저장할 때 모델에게 돌려주는 말 ───────────────────────────────────────────
/** 설계 도구가 저장한 뒤 덧붙이는 줄: 서버가 무엇을 한 줄로 합쳤고 무엇을 부품에서 뺐는지, 무엇을 고쳐 적어야 하는지 */
export function reconcileNotes(project: Pick<LocalProject, "build" | "buildPlan" | "workflow">): string[] {
  const notes: string[] = [];
  const components = project.build?.blueprint.components ?? [];
  const modules = project.buildPlan?.modules ?? [];
  const builtIn = builtInParts(project);
  if (builtIn.size) notes.push(`들어 있는 기능이라 살 것에서 뺐어요: ${[...builtIn].map(([ref, hit]) => `${ref}(${hit.host}에 들어 있음)`).join(", ")}. 다음부터는 회로의 부품으로 따로 넣지 말고 그 물건의 설명에 적어요.`);
  const links = planLinks(project);
  const merged = [...links.byRef].filter(([ref, list]) => list.some((i) => norm(modules[i].part) !== norm(components.find((c) => c.ref === ref)!.valueOrModel)));
  if (merged.length) notes.push(`이름이 달라도 같은 물건이라 살 것 목록에서 한 줄로 합쳤어요: ${merged.map(([ref, list]) => `${ref} = ${list.map((i) => modules[i].part).join(" + ")}`).join(" / ")}. 같은 물건은 설계도와 회로에 같은 이름으로 적어요.`);
  if (components.length) {
    const unpriced = components.filter((c) => !builtIn.has(c.ref) && !(links.byRef.get(c.ref) ?? []).length);
    if (unpriced.length) notes.push(`회로에는 있는데 설계도(set_build_plan)의 부품 줄에 없는 것: ${unpriced.map((c) => `${c.ref} ${c.valueOrModel}`).join(", ")}. 값과 살 곳을 모르는 줄로 보여요. 설계도에 같은 이름으로 한 줄씩 넣어 주세요.`);
  }
  const claims = includedClaims(project);
  if (claims.length) notes.push(`함께 온다고 가정한 것: ${claims.map((c) => c.item).join(", ")}. 판매 페이지의 구성품에서 확인했으면 record_part_source의 note에 그 근거를 적고, 확인하지 못했으면 사람에게 "따로 사야 할 수 있어요"라고 말해요. 화면에는 '따로 사야 할 수 있음'으로 보여요.`);
  return notes;
}
