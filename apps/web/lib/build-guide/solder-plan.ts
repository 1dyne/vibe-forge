import type { PartCard } from "../parts/catalog";
import { resolvePin } from "../parts/rules";
import type { GuideConnection, GuidePin, GuideStep, WireColor } from "./types";

// 납땜을 몰아서 하는 순서. 계산만 한다(Node 모듈 없음).
//
// 선 하나를 한 단계로 하면 인두를 수십 번 들었다 놓고, 이미 납땜한 구멍에 또 선을 넣게 된다. 그래서 갈래(net)가 아니라 인두가 가는 자리로 묶는다:
//   전선 모두 준비 → 한 기판을 구멍 차례대로 한 번에 → 다음 기판 → 안전 테스트 → 전원 → 전지
// 한 구멍에 여러 가닥이 들어가면 납땜하기 전에 말하고, 미리 함께 꼬아 한 번만 납땜한다. 끝낸 구멍으로 돌아오는 일은 없다.
// 회로의 갈래는 바꾸지 않는다. 같은 갈래 안에서 어느 자리끼리 잇는지만 고른다.

/** 납땜할 선 하나. id는 예전의 '선 하나 한 단계' 이름 그대로다: 이미 끝낸 기록이 새 순서에서도 산다 */
export type SolderWire = { id: string; c: GuideConnection };
export type JoinWire = { color: WireColor; /** 이 구멍에서 나간 선이 닿는 곳 */ to: string; /** step.connections의 차례. 덧댄 짧은 선은 없다 */ c?: number; /** 부품에 달려 온 선 */ lead?: true; /** 덧댄 짧은 선의 길이 */ cm?: number; was?: string[] };
export type JoinHole = { key: string; hole: string; /** 구멍이 있는 부품 */ ref?: string; part: string; wires: JoinWire[]; /** twist: 함께 꼬아 한 번에 · splice: 구멍에 다 못 들어가 짧은 선 하나로 모은다 */ tie?: "twist" | "splice" };
export type StepJoin = {
  stage: "prep" | "side";
  /** side: 구멍 차례대로 · prep: 자를 선 하나에 한 줄 */
  holes: JoinHole[];
  /** prep: 미리 함께 꼬아 둘 묶음 */
  ties?: JoinHole[];
};
/** 같은 장치 여러 대를 한꺼번에 하는 단계의 한 대. key로 끝낸 것을 표시한다 */
export type StepBoard = { id: string; label: string; key: string; was: string[] };

const TAIL = "나중에 이을 전지", STUB = "구멍에 넣는 짧은 선";
/** 덧대는 짧은 선의 길이 */
export const TAIL_CM = 3;
// 핀 헤더 구멍은 지름 1mm쯤이다. 굵기를 적지 않은 설계는 흔히 쓰는 26AWG로 본다
const HOLE_MM = 1.02, STRAND: Record<number, number> = { 20: 0.94, 22: 0.76, 24: 0.61, 26: 0.48, 28: 0.38, 30: 0.3, 32: 0.24 };
const BUNDLE = [0, 1, 2, 2.15, 2.41, 2.7];
/** 꼰 가닥이 구멍에 들어가는가 */
export const fitsHole = (strands: number, awg = 26): boolean => (BUNDLE[strands] ?? 3) * (STRAND[awg] ?? STRAND[26]) <= HOLE_MM;
/** 설계에 적힌 전선 굵기 */
export const gaugeIn = (text: string): number | undefined => { const m = /(?:AWG\s*#?\s*(\d{2})|(\d{2})\s*AWG)/i.exec(text), n = Number(m?.[1] ?? m?.[2]); return STRAND[n] ? n : undefined; };

const end = (p: GuidePin) => `${p.ref}.${p.pin}`;
const RAIL = /^(GND|VSS|VCC|VDD|VIN|3V3|3\.3V|5V|VBUS)/i, railName = (n: string) => n.toUpperCase().replace(/^3\.3V/, "3V3").replace(/[._ ]?\d{1,2}$/, (m, i: number) => (i ? "" : m));
type Cards = (ref: string) => PartCard | null;
/** 같은 구멍이면 같은 이름: 핀을 다르게 적었어도(D4 · GPIO6) 카드에서 같은 자리면 한 구멍이다 */
const holeKey = (p: GuidePin, cardOf: Cards) => `${p.ref}.${resolvePin(cardOf(p.ref), p.pin)?.name ?? p.pin}`;

/**
 * 한 부품의 두 자리가 같은 갈래면(센서의 GND와 AD0) 보드에서 두 가닥을 끌어오지 않고 그 부품 위에서 짧게 잇는다.
 * 보드의 구멍에는 한 가닥만 들어가고, 두 가닥이 만나는 자리는 짧은 선이라 꼬기 쉬운 쪽이 된다.
 */
export function shortHops(wires: SolderWire[]): SolderWire[] {
  const groups = new Map<string, SolderWire[]>();
  for (const w of wires) if (!w.c.from.lead && !w.c.to.lead && !w.c.from.pad && !w.c.to.pad) { const k = `${w.c.net}|${end(w.c.from)}|${w.c.to.ref}`; groups.set(k, [...(groups.get(k) ?? []), w]); }
  const moved = new Map<string, SolderWire>();
  for (const list of groups.values()) {
    if (list.length < 2) continue;
    const main = list.find((w) => RAIL.test(w.c.to.label)) ?? list[0]; let last = main.c.to;
    // 셋 이상이면 차례로 건너간다: 한 구멍에 두 가닥을 넘지 않는다
    for (const w of list) if (w !== main) { moved.set(w.id, { ...w, c: { ...w.c, from: last, to: w.c.to } }); last = w.c.to; }
  }
  return wires.map((w) => moved.get(w.id) ?? w);
}

/** 보드에 같은 이름의 빈 구멍이 더 있으면(GND가 여럿인 보드) 한 가닥씩 나눠 넣는다 */
function spread(wires: SolderWire[], cardOf: Cards, pinOf: (end: string) => GuidePin, taken: Set<string>): SolderWire[] {
  const used = new Set([...taken, ...wires.flatMap((w) => [holeKey(w.c.from, cardOf), holeKey(w.c.to, cardOf)])]), seen = new Set<string>();
  return wires.map((w) => {
    const c = { ...w.c };
    for (const side of ["from", "to"] as const) {
      const p = c[side]; if (p.lead || p.pad) continue;
      const k = holeKey(p, cardOf); if (!seen.has(k)) { seen.add(k); continue; }
      const card = cardOf(p.ref), own = resolvePin(card, p.pin); if (!card || !own || own.xMm == null || !RAIL.test(own.name)) continue;
      const spare = card.pins.find((x) => x.xMm != null && x.name !== own.name && railName(x.name) === railName(own.name) && !used.has(`${p.ref}.${x.name}`));
      if (spare) { const at = `${p.ref}.${spare.name}`; used.add(at); seen.add(at); c[side] = pinOf(at); }
    }
    return { ...w, c };
  });
}

type Joint = { p: GuidePin; other: GuidePin; i: number; w: SolderWire };
/** 구멍 차례: 카드의 자리로 한 줄씩 위에서 아래로. 자리를 모르면 회로에 적힌 차례 */
function inOrder(joints: Joint[], cardOf: Cards): Array<Joint & { col: number }> {
  const at = joints.map((j, n) => { const p = resolvePin(cardOf(j.p.ref), j.p.pin); return { ...j, x: p?.xMm ?? null, y: p?.yMm ?? 0, n }; });
  const cols: number[] = []; for (const x of [...new Set(at.flatMap((j) => (j.x == null ? [] : [j.x])))].sort((a, b) => a - b)) if (!cols.length || x - cols[cols.length - 1] > 1.5) cols.push(x);
  const colOf = (x: number | null) => (x == null ? 99 : cols.reduce((best, c, k) => (c <= x + 0.01 ? k : best), 0));
  return at.map((j) => ({ ...j, col: colOf(j.x) })).sort((a, b) => a.col - b.col || a.y - b.y || a.n - b.n);
}

export type SolderSide = { refs: string[]; /** 핀이 많은 보드를 두 줄로 나눴을 때 */ row?: "왼쪽 줄" | "오른쪽 줄"; holes: JoinHole[]; wires: SolderWire[] };
export type SolderPlan = { wires: SolderWire[]; prep: StepJoin; sides: SolderSide[]; /** 전지를 나중에 이을 짧은 선을 달아 둔 구멍 */ tails: Set<string>; spliced: boolean };
/** 한 번에 하는 구멍의 수. 넘으면 보드의 왼쪽 줄과 오른쪽 줄로 나눈다 */
const MANY = 10, SMALL = 2;

/**
 * 납땜할 선들을 '전선 준비 + 기판 한쪽씩'으로 묶는다.
 * later: 나중에 이을 전지의 선이 닿는 자리. 그 구멍을 이미 납땜했으면 되돌아가게 되므로, 짧은 선을 하나 미리 함께 달아 둔다.
 */
export function planSolder(given: SolderWire[], o: { cardOf: Cards; pinOf: (end: string) => GuidePin; isBoard: (ref: string) => boolean; /** 회로가 쓰는 모든 핀 */ taken: string[]; later: GuidePin[]; awg?: number }): SolderPlan {
  const { cardOf } = o, wires = spread(shortHops(given), cardOf, o.pinOf, new Set(o.taken.map((m) => holeKey(o.pinOf(m), cardOf))));
  const joints: Joint[] = wires.flatMap((w, i) => ([["from", "to"], ["to", "from"]] as const).flatMap(([a, b]) => (w.c[a].lead ? [] : [{ p: w.c[a], other: w.c[b], i, w }])));
  const tails = new Set(o.later.map((p) => holeKey(p, cardOf)).filter((k) => joints.some((j) => holeKey(j.p, cardOf) === k)));
  const label = new Map<string, number>(), called = (p: GuidePin) => (p.plain && p.plain !== "보드" ? p.plain : p.partName);
  const holesOf = (list: Joint[]): JoinHole[] => {
    const by = new Map<string, Joint[]>(); for (const j of list) { const k = holeKey(j.p, cardOf); by.set(k, [...(by.get(k) ?? []), j]); }
    return [...by].map(([k, js]) => {
      const p = js[0].p, strands = js.length + (tails.has(k) ? 1 : 0), tie = strands < 2 ? undefined : fitsHole(strands, o.awg) ? "twist" as const : "splice" as const;
      const same = `${p.ref}|${p.label}`, n = (label.get(same) ?? 0) + 1; label.set(same, n);
      const color = js[0].w.c.color;
      return { key: `hole:${k}`, hole: n > 1 ? `${p.label} (${n}번째)` : p.label, ref: p.ref, part: called(p), ...(tie ? { tie } : {}), wires: [
        ...js.map((j): JoinWire => ({ color: j.w.c.color, to: j.other.lead ? called(j.other) : j.other.ref === p.ref ? `바로 옆 ${j.other.label}` : `${called(j.other)} ${j.other.label}`, c: j.i, ...(j.other.lead ? { lead: true as const } : {}), was: [j.w.id] })),
        ...(tails.has(k) ? [{ color, to: TAIL, cm: TAIL_CM }] : []), ...(tie === "splice" ? [{ color, to: STUB, cm: TAIL_CM }] : [])
      ] };
    });
  };
  // 기판마다 한 묶음. 보드가 먼저다: 꼬아 둔 선은 반대쪽이 비어 있을 때 넣기 쉽다
  const refs = [...new Set(joints.map((j) => j.p.ref))].sort((a, b) => Number(o.isBoard(b)) - Number(o.isBoard(a)));
  const sides: SolderSide[] = [];
  for (const ref of refs) {
    const list = inOrder(joints.filter((j) => j.p.ref === ref), cardOf), cols = [...new Set(list.map((j) => j.col))], count = new Set(list.map((j) => holeKey(j.p, cardOf))).size;
    const add = (js: Joint[], row?: SolderSide["row"]) => { if (js.length) sides.push({ refs: [ref], ...(row ? { row } : {}), holes: holesOf(js), wires: [...new Set(js.map((j) => j.w))] }); };
    if (count > MANY && cols.length === 2) { add(list.filter((j) => j.col === cols[0]), "왼쪽 줄"); add(list.filter((j) => j.col === cols[1]), "오른쪽 줄"); continue; }
    // 단추·저항처럼 구멍이 한두 개인 부품은 이어서 한 번에 한다
    const last = sides[sides.length - 1];
    if (count <= SMALL && !o.isBoard(ref) && last && !last.row && last.refs.every((r) => !o.isBoard(r) && joints.filter((j) => j.p.ref === r).length <= SMALL) && last.holes.length + count <= 8) { last.refs.push(ref); last.holes.push(...holesOf(list)); last.wires = [...new Set([...last.wires, ...list.map((j) => j.w)])]; }
    else add(list);
  }
  const ties = sides.flatMap((s) => s.holes.filter((h) => h.tie));
  const name = (p: GuidePin) => (p.lead ? called(p) : `${called(p)} ${p.label}`);
  const rows = wires.map((w, i): JoinHole => ({ key: `cut:${w.id}`, hole: w.c.from.ref === w.c.to.ref ? `${name(w.c.from)} ↔ ${w.c.to.label}` : `${name(w.c.from)} ↔ ${name(w.c.to)}`, part: "", wires: [{ color: w.c.color, to: "", c: i, ...(w.c.from.lead || w.c.to.lead ? { lead: true as const } : {}), was: [w.id] }] }));
  const extra = ties.flatMap((h) => h.wires.filter((w) => w.cm != null).map((w, n): JoinHole => ({ key: `cut:${h.key}:${n}`, hole: `${h.part} ${h.hole} ↔ ${w.to}`, part: "", wires: [{ ...w, was: h.wires.flatMap((x) => x.was ?? []) }] })));
  return { wires, prep: { stage: "prep", holes: [...rows, ...extra], ...(ties.length ? { ties } : {}) }, sides, tails, spliced: ties.some((h) => h.tie === "splice") };
}
/** 전지의 선이 이을 자리에 짧은 선을 미리 달아 두었는가 */
export const hasTail = (plan: SolderPlan, p: GuidePin, cardOf: Cards) => plan.tails.has(holeKey(p, cardOf));

/** 묶음 하나를 어떻게 하는지 한 문장 */
export function tieText(h: JoinHole): string {
  const n = h.wires.filter((w) => w.to !== STUB).length, at = `${h.part} ${h.hole}`;
  return h.tie === "splice" ? `${at}: ${n}가닥은 구멍에 안 들어가요. 짧은 선 하나와 함께 꼬아 납땜하고, 그 짧은 선만 구멍에 넣어요. 이은 자리는 수축 튜브나 테이프로 감싸요.` : `${at}: ${n}가닥을 함께 꼬아 구멍에 한 번에 넣어요.`;
}

/** 묶음 여럿을 짧게: 그냥 꼬는 것은 한 줄로 모으고, 구멍에 안 들어가는 것만 따로 말한다 */
export function tieLines(ties: JoinHole[]): string[] {
  const by = new Map<string, string[]>(); for (const h of ties) if (h.tie === "twist") by.set(h.part, [...(by.get(h.part) ?? []), h.hole]);
  return [...(by.size ? [`${[...by].map(([part, holes]) => `${part} ${holes.join("·")}`).join(", ")}: 한 구멍에 가는 선끼리 먼저 함께 꼬아요.`] : []), ...ties.filter((h) => h.tie === "splice").map(tieText)];
}

/** 이름을 바꾼다(장치 표시·연습 뒤 표시). 끝낸 기록을 찾는 이름도 함께 바뀐다 */
export function renameJoin(s: GuideStep, name: (id: string) => string): Partial<GuideStep> {
  const at = (k: string) => { const [, head, id] = /^(hole:|cut:)?(.*)$/.exec(k)!; return `${head ?? ""}${name(id)}`; };
  const hole = (h: JoinHole): JoinHole => ({ ...h, key: at(h.key), wires: h.wires.map((w) => (w.was ? { ...w, was: w.was.map(name) } : w)) });
  return { ...(s.was ? { was: s.was.map(name) } : {}), ...(s.join ? { join: { ...s.join, holes: s.join.holes.map(hole), ...(s.join.ties ? { ties: s.join.ties.map(hole) } : {}) } } : {}) };
}

type Results = Record<string, { status: string }>;
const did = (results: Results, ids: string[] | undefined) => !!ids?.length && ids.every((id) => results[id]?.status === "done");
/** 이 단계에서 표시한 것. half: 여러 가닥 가운데 일부만 예전에 납땜한 구멍(새 가닥은 구멍이 아니라 그 선에 잇는다) */
export function ticksOf(s: Pick<GuideStep, "join" | "boards">, state: { results: Results; ticks?: Record<string, string> }): { on: string[]; half: string[] } {
  const on: string[] = [], half: string[] = [];
  for (const b of s.boards ?? []) if (state.ticks?.[b.key] || did(state.results, b.was)) on.push(b.key);
  for (const h of s.join?.holes ?? []) {
    const old = h.wires.flatMap((w) => w.was ?? []);
    if (state.ticks?.[h.key] || did(state.results, old)) on.push(h.key);
    else if (s.join!.stage === "side" && old.some((id) => did(state.results, [id]))) half.push(h.key);
  }
  return { on, half };
}
