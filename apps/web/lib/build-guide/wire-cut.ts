import { shapeBox, type Box3 } from "../housing-geom";
import { findCard, type PartCard } from "../parts/catalog";
import { backPadOf, resolvePin } from "../parts/rules";
import type { LocalProject } from "../project-types";
import { bodyLayout } from "./body-layout";
import { partKind } from "./wiring-words";
import type { BreadEnd, BreadHole, GuideConnection, GuidePin, GuideStep, WireColor } from "./types";

// 선마다 몇 cm로 자르는지. 계산만 한다(Node 모듈 없음, 화면도 읽는다).
//
// 길이는 지어내지 않는다. 다 만든 몸체 안의 부품 자리(완성품 형태, 직접 만든 몸체)와 카드의 핀 자리에서 잰다.
//   같은 몸체 안        두 납땜 자리의 거리 + 케이스를 열어 둘 여유 2cm + 양 끝 벗기는 3mm씩, 0.5cm 단위로 올림
//   다른 부위로 넘어감   설계에 난 선 구멍을 지나는 길로 잰다
//   몸 위에 떨어져 있음   길이 몸의 굴곡을 따라가 도면의 거리와 다르다: 어림이라고 말하고, 대 보고 자르게 한다
//   자리를 모름         숫자를 적지 않고 재는 방법만 말한다
// 부품이 어느 쪽을 보고 놓이는지 설계에 없으면, 어느 쪽으로 놓아도 닿는 긴 쪽으로 잰다. 긴 선은 접으면 되지만 짧은 선은 다시 잘라야 한다.

type P = Pick<LocalProject, "build"> & Partial<Pick<LocalProject, "productForm" | "housing" | "bodyDesign" | "assembly">>;
type V3 = [number, number, number];

/** cut: 재서 자른다 · short: 같은 기판 위의 짧은 다리 · keep: 부품에 달려 온 선이라 자르지 않는다 · jumper: 파는 점퍼선을 고른다 */
export type WireCut = { color: WireColor; from: string; to: string; how: "cut" | "short" | "keep" | "jumper"; /** 자를 길이. 자리를 몰라 잴 수 없으면 null */ cm: number | null; /** 어림: 자르기 전에 대 본다 */ about?: true; /** 전지에서 나온 선 */ cell?: true };
/** 꺼내 놓기에 보이는 자를 선 목록의 한 줄 */
export type CutRow = { color: WireColor; how: "cut" | "short" | "jumper"; cm: number | null; about?: true; count: number };
export type CutList = { rows: CutRow[]; /** 같은 장치를 만드는 대수 (한 대면 1) */ units: number };

export const STRIP_MM = 3;
const SLACK_MM = 20, SHORT_MM = 5, APART_MM = 15;
export const MEASURE_TIP = "부품을 자리에 놓고, 선이 지날 길을 따라 잰 다음 2cm를 더해 잘라요.";
const toCm = (mm: number) => Math.ceil(Math.round(mm * 10) / 50) / 2;

type Seat = { box: Box3; /** 카드와 같은 방향으로 놓였다고 설계가 적었다 */ turn: number | null };
const mid = (b: Box3): V3 => [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2) as V3;
const gapOf = (a: Box3, b: Box3) => Math.max(...[0, 1, 2].map((k) => Math.max(a.min[k] - b.max[k], b.min[k] - a.max[k])));
const boxAt = (x: number, y: number, z: number, s: readonly number[], turn: number): Box3 => { const [w, d] = turn % 180 === 90 ? [s[1], s[0]] : [s[0], s[1]]; return { min: [x - w / 2, y - d / 2, z], max: [x + w / 2, y + d / 2, z + s[2]] }; };

/** 다 만든 몸체에서 부품이 놓이는 자리 */
function seatsOf(project: P): Map<string, Seat> {
  const out = new Map<string, Seat>();
  // 직접 만든 몸체의 좌표는 앞이 -y라 y의 부호를 바꾼다(lib/body/types.ts)
  for (const p of project.bodyDesign?.parts ?? []) out.set(p.ref, { box: boxAt(p.atMm[0], -p.atMm[1], p.atMm[2], p.sizeMm, 0), turn: null });
  for (const n of project.productForm?.internals ?? []) if (n.position?.every(Number.isFinite) && n.size?.every(Number.isFinite)) out.set(n.ref, { box: boxAt(n.position[0], n.position[1], n.position[2], n.size, n.rotation ?? 0), turn: n.rotation ?? null });
  // 안쪽 자리가 없는 단추·단자는 겉에 보이는 자리로 안다
  for (const f of project.productForm?.features ?? []) if (f.linkedRef && !out.has(f.linkedRef) && f.position?.every(Number.isFinite)) out.set(f.linkedRef, { box: boxAt(f.position[0], f.position[1], f.position[2], [0, 0, 0], 0), turn: null });
  return out;
}

/** 카드의 핀 자리를 기판 가운데에서 잰 것. 자리가 없는 핀이면 null */
function pinLocal(card: PartCard | null, pin: string, size: readonly number[]): { u: number; v: number; w: number; h: number } | null {
  if (!card) return null;
  const pad = backPadOf(card, pin), at = pad ? card.backPads![pad] : (() => { const p = resolvePin(card, pin); return p?.xMm != null && p.yMm != null ? [p.xMm, p.yMm] : null; })();
  if (!at) return null;
  const known = card.pins.filter((p) => p.xMm != null && p.yMm != null), maxX = Math.max(0, ...known.map((p) => p.xMm!)), maxY = Math.max(0, ...known.map((p) => p.yMm!));
  // 카드의 치수는 긴 쪽부터 적혀 핀의 좌표와 가로·세로가 다를 수 있다: 핀이 모두 들어가는 쪽으로 놓는다
  const [a, b] = card.dimensionsMm ? [card.dimensionsMm[0], card.dimensionsMm[1]] : [...size].sort((x, y) => y - x).slice(0, 2);
  const [w, h] = maxX <= a + 0.5 && maxY <= b + 0.5 ? [a, b] : [b, a];
  return { u: at[0] - w / 2, v: at[1] - h / 2, w, h };
}
/** 핀이 있을 수 있는 자리들. 방향을 알면 하나, 모르면 뒤집어 놓은 것까지 */
function pinSpots(seat: Seat, card: PartCard | null, pin: string): V3[] {
  const c = mid(seat.box), size = [0, 1, 2].map((k) => seat.box.max[k] - seat.box.min[k]), local = pinLocal(card, pin, size);
  // 핀 자리를 모르면 기판의 네 귀퉁이 가운데 하나라고 본다(어느 핀이어도 닿게)
  const thin = [0, 1, 2].sort((a, b) => size[a] - size[b])[0], [a, b] = [0, 1, 2].filter((k) => k !== thin);
  const put = (u: number, v: number): V3 => { const p = [...c] as V3; p[a] += u; p[b] += v; return p; };
  if (!local) return [[-1, -1], [-1, 1], [1, -1], [1, 1]].map(([x, y]) => put((x * size[a]) / 2, (y * size[b]) / 2));
  if (seat.turn != null && thin === 2) {
    // 위에서 본 카드는 y가 아래로 자란다. rotation은 시계 반대 방향
    const r = (seat.turn * Math.PI) / 180, u = local.u, v = -local.v;
    return [put(u * Math.cos(r) - v * Math.sin(r), u * Math.sin(r) + v * Math.cos(r))];
  }
  const along = Math.abs(size[a] - size[b]) < 0.5 || local.w >= local.h === size[a] >= size[b], [u, v] = along ? [local.u, local.v] : [local.v, local.u];
  return [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([x, y]) => put(x * u, y * v));
}
const run = (a: V3, b: V3) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
const longest = (as: V3[], bs: V3[], via: V3[]) => Math.max(...as.flatMap((a) => bs.map((b) => { const path = [a, ...via, b]; return path.slice(1).reduce((n, p, i) => n + run(path[i], p), 0); })));

const COL = 2.54;
const holeAt = (h: BreadHole): [number, number] | null => (h.rail ? (h.n == null ? null : [{ "L+": -3, "L-": -2, "R+": 13, "R-": 14 }[h.rail] * COL, h.n * COL]) : h.col == null || h.row == null ? null : [h.col * COL, h.row * COL]);
const sameWire = (w: { from: BreadEnd; to: BreadEnd; color: WireColor }) => { const a = w.from.hole && holeAt(w.from.hole), b = w.to.hole && holeAt(w.to.hole); return a && b ? Math.hypot(a[0] - b[0], a[1] - b[1]) : null; };

const said = (p: GuidePin) => `${p.partName} ${p.label}`;
const isCell = (project: P, ref: string) => { const c = project.build?.blueprint.components.find((x) => x.ref === ref); return !!c && (/^battery$/i.test(c.type) || /전지|배터리|건전지|li-?po|li-?ion|18650/i.test(c.valueOrModel)); };

/** 설계 하나의 선 길이를 재는 자. 여러 단계가 같은 자를 쓴다 */
export function wireRuler(project: P): (c: GuideConnection) => WireCut {
  const seats = seatsOf(project), comps = new Map((project.build?.blueprint.components ?? []).map((c) => [c.ref, c])), cardOf = (ref: string) => findCard(comps.get(ref)?.catalogId);
  const layout = bodyLayout(project as LocalProject), shapes = (project.productForm?.shape ?? []).map(shapeBox);
  const homes = (s: Seat) => shapes.filter((b) => gapOf(b, s.box) <= 1);
  /** 두 부품이 든 몸체가 서로 떨어져 있다: 선이 몸이나 끈을 따라간다 */
  const apart = (a: Seat, b: Seat) => {
    if (!shapes.length) return true;
    const from = homes(a), to = homes(b); if (!from.length || !to.length) return gapOf(a.box, b.box) > APART_MM;
    // 맞닿은 도형을 따라가 닿으면 한 몸이다
    const seen = new Set(from), queue = [...from]; while (queue.length) { const at = queue.shift()!; for (const x of shapes) if (!seen.has(x) && gapOf(at, x) <= 1.5) { seen.add(x); queue.push(x); } }
    if (!to.some((x) => seen.has(x))) return true;
    // 끈이나 밴드 위에 띄엄띄엄 놓인 부품도 몸을 따라간다
    const strap = (project.productForm?.shape ?? []).some((x, i) => /밴드|스트랩|끈|장갑|벨트|소매/.test(x.name ?? "") && (from.includes(shapes[i]) || to.includes(shapes[i])));
    return strap && gapOf(a.box, b.box) > APART_MM;
  };
  /** 다른 부위로 넘어가는 선이 지나는 구멍의 자리. 길을 모르면 null */
  const through = (a: string, b: string): V3[] | null => {
    const x = layout?.parts.get(a), y = layout?.parts.get(b); if (!layout || !x || !y || x.region === y.region) return [];
    const [far, back] = y.region === layout.hub ? [x, false] : x.region === layout.hub ? [y, true] : [null, false]; if (!far) return null;
    const way = layout.way(far.region, far); if (!way.length || way.some((o) => !o.in.length)) return null;
    const list = way.map((o) => o.at as V3); return back ? list.reverse() : list;
  };
  return ({ from, to, color }) => {
    const base = { color, from: said(from), to: said(to) };
    // 전지에 달려 온 선은 자르지 않는다: 두 가닥을 함께 자르면 가위가 +와 −를 이어 그 자리에서 합선된다
    const cell = isCell(project, from.ref) || isCell(project, to.ref);
    if (cell) return { ...base, how: "keep", cm: null, cell: true };
    if (from.lead || to.lead) return { ...base, how: "keep", cm: null };
    if (from.ref === to.ref) {
      const card = cardOf(from.ref), a = pinLocal(card, from.pin, [0, 0, 0]), b = pinLocal(card, to.pin, [0, 0, 0]);
      return a && b ? { ...base, how: "short", cm: toCm(Math.hypot(a.u - b.u, a.v - b.v) + SHORT_MM + 2 * STRIP_MM) } : { ...base, how: "short", cm: null };
    }
    const a = seats.get(from.ref), b = seats.get(to.ref); if (!a || !b) return { ...base, how: "cut", cm: null, about: true };
    const spots = [pinSpots(a, cardOf(from.ref), from.pin), pinSpots(b, cardOf(to.ref), to.pin)] as const, away = apart(a, b), via = away ? [] : through(from.ref, to.ref);
    const mm = longest(spots[0], spots[1], via ?? []) * (away || via === null ? 1.2 : 1) + SLACK_MM + 2 * STRIP_MM;
    return { ...base, how: "cut", cm: toCm(mm), ...(away || via === null ? { about: true as const } : {}) };
  };
}

/** 빵판에 꽂는 선은 자르지 않고, 닿는 길이의 점퍼선을 고른다 */
function jumpers(s: GuideStep): WireCut[] {
  return (s.bread?.wires ?? []).flatMap((w) => { const mm = sameWire(w); if (mm == null) return []; const name = (e: BreadEnd) => (e.hole?.row ? `${e.hole.side === "L" ? "왼쪽" : "오른쪽"} ${e.hole.row}번 줄` : "레일"); return [{ color: w.color, from: name(w.from), to: name(w.to), how: "jumper" as const, cm: toCm(mm + SLACK_MM) }]; });
}
const key = (c: Pick<WireCut, "color" | "how" | "cm" | "about">) => `${c.how}:${c.color}:${c.cm}:${c.about ?? ""}`;
const ORDER: WireColor[] = ["red", "black", "yellow", "green", "blue", "orange", "white", "purple"];
/** 같은 색·같은 길이를 한 줄로 */
export function cutRows(cuts: WireCut[]): CutRow[] {
  const rows = new Map<string, CutRow>();
  for (const c of cuts) if (c.how !== "keep") { const k = key(c), row = rows.get(k); if (row) row.count++; else rows.set(k, { color: c.color, how: c.how, cm: c.cm, ...(c.about ? { about: true as const } : {}), count: 1 }); }
  return [...rows.values()].sort((a, b) => ORDER.indexOf(a.color) - ORDER.indexOf(b.color) || (b.cm ?? 99) - (a.cm ?? 99));
}

/** 선을 잇는 단계마다 자를 길이를, 꺼내 놓기에는 그 장치의 자를 선 목록을 붙인다. 글은 고치지 않는다 */
export function withCuts(project: P, steps: GuideStep[]): GuideStep[] {
  if (!steps.some((s) => s.connections.length)) return steps;
  const measure = wireRuler(project), counts = new Map((project.build?.blueprint.units ?? []).map((u) => [u.id, u.count]));
  const wired = (s: GuideStep) => (s.kind === "solder" || s.kind === "wire") && !s.plug;
  const made = steps.map((s): GuideStep => {
    const { cuts: _a, cutList: _b, ...bare } = s; if (!wired(s)) return bare;
    // 납땜을 몰아서 하면 자르는 일은 전선 준비 한 번이다. 기판 쪽 단계에는 어느 선인지 찾을 길이만 남긴다
    const cuts = s.kind === "solder" ? s.connections.map(measure) : jumpers(s), added = (s.join?.stage === "prep" ? s.join : s.repeat?.prep) ? (s.repeat?.prep ?? s.join!).holes.flatMap((h) => h.wires.filter((w) => w.cm != null).map((w): WireCut => ({ color: w.color, from: h.hole, to: "", how: "short", cm: w.cm! }))) : [];
    return cuts.length ? { ...bare, ...(s.join?.stage === "side" ? {} : { cuts: [...cuts, ...added] }), ...(s.kind === "solder" ? { connections: s.connections.map((c, i) => (cuts[i].cm == null ? c : { ...c, cutLength: cutLength(cuts[i]) })) } : {}) } : bare;
  });
  const unitKey = (s: GuideStep) => `${s.unit?.id ?? ""}#${s.unit?.instance ?? ""}`;
  // 벗기는 길이는 장치마다 처음 자를 때 한 번만 말한다
  const told = new Set<string>();
  return made.map((s) => {
    if (s.kind === "prepare") {
      const rows = cutRows(made.filter((x) => x.cuts && (!s.unit || unitKey(x) === unitKey(s))).flatMap((x) => x.cuts!));
      return rows.length ? { ...s, cutList: { rows, units: s.unit ? s.unit.all ?? counts.get(s.unit.id) ?? 1 : 1 } } : s;
    }
    if (!s.cuts?.some((c) => c.how === "cut" || c.how === "short") || told.has(unitKey(s))) return s;
    told.add(unitKey(s)); return { ...s, strip: true as const };
  });
}

const COLOR: Record<WireColor, string> = { red: "빨간", black: "검은", yellow: "노란", green: "초록", blue: "파란", orange: "주황", white: "흰", purple: "보라" };
export const cutColor = (c: WireColor) => `${COLOR[c]} 선`;
/** 길이만: "4.5cm", "약 32cm", "재서" */
export const cutLength = (c: Pick<WireCut, "cm" | "about" | "how">): string => (c.cm == null ? "대 보고" : `${c.about ? "약 " : ""}${c.cm}cm${c.how === "jumper" ? " 넘는 것" : ""}`);
/** 한 줄 글. AI가 읽는 맥락과 화면 읽어 주기에 쓴다 */
export function cutText(c: WireCut): string {
  if (c.how === "keep") return c.cell ? "전지에 달린 선은 자르지 않아요. 두 가닥을 함께 자르면 합선돼요." : `${cutColor(c.color)}은 부품에 달린 그대로 써요.`;
  if (c.how === "jumper") return `점퍼선은 ${c.cm}cm가 넘는 것을 골라요.`;
  if (c.cm == null) return `${cutColor(c.color)}: ${MEASURE_TIP}`;
  return `${cutColor(c.color)}을 ${cutLength(c)}로 잘라요.${c.about ? " 어림이에요. 먼저 대 봐요." : ""}`;
}
