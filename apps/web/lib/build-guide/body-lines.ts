import type { Prim, Rope, Stage, StageItem, Vec } from "../bench/computer-models";
import { shapeBox, type Box3 } from "../housing-geom";
import type { HousingRegion, LocalProject } from "../project-types";
import { settle } from "./settle";
import { bodyShape, halvesOf, printPieces, type BodyShape, type ScrewSpot } from "../housing-body";
import { bodyLayout, HALF_WORD, holeName, servoSpots, wallOf, type Axis, type BodyLayout, type BodyPart, type Dir, type HalfId } from "./body-layout";
import { WIRE_HEX } from "./diagram";
import { piecesOf } from "./mounts";
import type { BodyView, BreadWire, GuideStep } from "./types";
import { channelCloseup, pinsCloseup } from "./closeups";
import { innerPrims } from "./wire-stage";
import { servoPlugs } from "./wiring-words";

// 몸체 조립의 줄마다 한 장: 받는 출력물은 꽉 찬 회색, 이번에 다루는 것은 주황, 넣는 방향은 화살표.
//
//  - 두 쪽으로 나뉜 부위는 이번에 쓰는 쪽만 놓고 열린 쪽에서 본다. 나뉘지 않은 부위는 위가 열린 통이다.
//  - 방향을 말하는 낱말(흰 날개, 선, 핀, 창)은 모두 그려진 것에 이름표로 닿는다.
//  - 나사는 자리를 아는 것(서보의 귀, 날개 가운데)만 자리에 박고, 모르는 것(부위끼리)은 수만큼 옆에 놓는다.
// 계산만 한다.

type P = Pick<LocalProject, "build" | "housing" | "productForm"> & Partial<Pick<LocalProject, "bodyDesign">>;
/** 붙인 무게추를 부위마다 기억한다 */
export const weightKey = (regionId?: string) => `@weight:${regionId ?? ""}`;
/** 이 줄까지 하면 고정돼 있는 것 */
export const mountedBy = (v: BodyView, regionId?: string): string[] => (v.do !== "mount" ? [] : v.refs ?? (v.weight ? [weightKey(regionId)] : []));
const HOT = "#ee7f3b", HOT_DARK = "#c9602a", SHELL = "#9fabb8", FLOOR = "#8794a3", DARK = "#24272c", METAL = "#c9ced3", GOLD = "#d9b64a", TAPE = "#f2d265";
const AXES: Axis[] = [0, 1, 2], NAME = ["x", "y", "z"] as const;
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const mid = (b: Box3): Vec => AXES.map((k) => (b.min[k] + b.max[k]) / 2) as Vec;
const dims = (b: Box3): Vec => AXES.map((k) => b.max[k] - b.min[k]) as Vec;
const unit = (d: Dir, n = 1): Vec => AXES.map((k) => (k === d.axis ? d.sign * n : 0)) as Vec;
const boxPrim = (id: string, b: Box3, color: string): Prim => ({ id, at: mid(b), size: dims(b), color });
const tube = (id: string, at: Vec, axis: Axis, len: number, dia: number, color: string): Prim => { const size: Vec = [dia, dia, dia]; size[axis] = len; return { id, at, size, color, shape: "cyl", ...(axis === 2 ? {} : { axis: NAME[axis] as "x" | "y" }) }; };
const move = (prims: Prim[], by: Vec): Prim[] => prims.map((p) => ({ ...p, at: add(p.at, by) }));
/** 세로축으로 반 바퀴 돌린다: 책처럼 펼친 앞쪽 조각은 안쪽이 보는 사람을 향한다 */
const turn = (prims: Prim[], c: Vec): Prim[] => prims.map((p) => ({ ...p, at: [2 * c[0] - p.at[0], 2 * c[1] - p.at[1], p.at[2]] as Vec }));
const spin = (p: Vec, c: Vec): Vec => [2 * c[0] - p[0], 2 * c[1] - p[1], p[2]];

type Draft = { items: StageItem[]; ropes: Rope[]; marks: Stage["marks"]; arrows: Stage["arrows"]; labels: Stage["labels"]; near: Vec[] };
type Ctx = { project: P; layout: BodyLayout; region: HousingRegion; regions: HousingRegion[]; /** 출력물에 실제로 난 것 */ made: BodyShape | null; /** 책상에서 이어 둔 선 */ wires: BreadWire[] };

/** 한쪽이 열린 통. 벽마다 크기를 조금씩 달리해 겹친 면이 떨리지 않게 한다 */
function tray(id: string, b: Box3, wall: number, open: Dir | null, cut?: Dir): Prim[] {
  const out: Prim[] = [];
  AXES.forEach((k) => ([-1, 1] as const).forEach((sign) => {
    if (open && open.axis === k && open.sign === sign) return;
    const p: Box3 = { min: [...b.min], max: [...b.max] };
    if (sign < 0) p.max[k] = b.min[k] + wall; else p.min[k] = b.max[k] - wall;
    for (const j of AXES) if (j !== k) { p.min[j] += k * 0.12; p.max[j] -= k * 0.12; }
    // 깊은 통은 보는 쪽 벽을 낮춰 안이 보이게 한다
    if (cut && cut.axis === k && cut.sign === sign) p.max[2] = b.min[2] + (b.max[2] - b.min[2]) * 0.22;
    out.push(boxPrim(`${id}-${NAME[k]}${sign}`, p, open && open.axis === k ? FLOOR : k === 2 ? FLOOR : SHELL));
  }));
  return out;
}
const halfBox = (b: Box3, half: HalfId, front: 1 | -1, seam: number): { box: Box3; open: Dir } => {
  const k: Axis = half === "front" || half === "back" ? 1 : 2, up = half === "front" ? front : half === "back" ? (-front as 1 | -1) : half === "top" ? 1 : -1, c = seam, box: Box3 = { min: [...b.min], max: [...b.max] };
  if (up > 0) box.min[k] = c; else box.max[k] = c;
  return { box, open: { axis: k, sign: -up as 1 | -1 } };
};
type Look = { half?: HalfId; closed?: boolean; color?: string; shapes?: number[]; /** false: 벽을 낮추지 않는다, deep: 40mm보다 깊으면 낮춘다 */ cut?: false | "deep" };
/** 부위(또는 그 가운데 몇 도형)의 출력물 */
function shell(c: Ctx, r: HousingRegion, o: Look = {}): Prim[] {
  const form = c.project.productForm!, front = c.layout.front, list = (o.shapes ?? r.shapeRefs).filter((i) => form.shape[i]), wall = wallOf(r), volume = (i: number) => dims(shapeBox(form.shape[i])).reduce((a, b) => a * b, 1), big = Math.max(...list.map(volume)), holds = new Set([...c.layout.parts.values()].map((p) => p.shape));
  const out: Prim[] = [];
  for (const i of list) {
    const sh = form.shape[i], full = shapeBox(sh), round = sh.primitive !== "box", s = dims(full), hollow = !round && Math.min(...s) > wall * 3 + 4 && (volume(i) >= big * 0.99 || holds.has(i));
    if (o.half) { if (!hollow && volume(i) < big * 0.99) { if (["back", "bottom"].includes(o.half)) out.push({ ...boxPrim(`s${i}`, full, SHELL), ...(round ? { shape: "cyl" as const } : {}) }); continue; } const h = halfBox(full, o.half, front, c.layout.seam(r)); out.push(...(hollow ? tray(`s${i}`, h.box, wall, h.open) : [{ ...boxPrim(`s${i}`, h.box, SHELL), ...(round ? { shape: "cyl" as const } : {}) }])); continue; }
    if (o.closed || !hollow) { out.push({ ...boxPrim(`s${i}`, full, SHELL), ...(round ? { shape: "cyl" as const } : {}) }); continue; }
    // 속이 찬 조각에 판 서보 자리는 날개 쪽으로 열려 있다
    const pocket = c.made?.regions.get(r.id)?.kind === "blocks" ? [...c.layout.parts.values()].find((p) => p.shape === i && p.shaft) : undefined;
    if (pocket) { out.push(...tray(`s${i}`, full, wall, pocket.shaft!, pocket.shaft!.axis === 1 ? undefined : { axis: 1, sign: front })); continue; }
    out.push(...tray(`s${i}`, full, wall, { axis: 2, sign: 1 }, (o.cut === "deep" ? s[2] > 40 : o.cut !== false && s[2] > Math.min(s[0], s[1]) * 0.9) ? { axis: 1, sign: front } : undefined));
  }
  // 겉의 창과 단자 구멍: 앞뒤와 방향을 알아보는 표시
  for (const f of form.features ?? []) {
    const flatY = f.facing === "front" || f.facing === "back", flatZ = f.facing === "top" || f.facing === "bottom", i = list.find((x) => { const b = shapeBox(form.shape[x]); return AXES.every((k) => f.position[k] >= b.min[k] - 4 && f.position[k] <= b.max[k] + 4); }); if (i == null) continue;
    const side: HalfId | null = f.facing === "front" ? "front" : f.facing === "back" ? "back" : f.facing === "top" ? "top" : f.facing === "bottom" ? "bottom" : null; if (o.half && side !== o.half) continue;
    const k: Axis = flatY ? 1 : flatZ ? 2 : 0, b = shapeBox(form.shape[i]), hi = f.position[k] > (b.min[k] + b.max[k]) / 2, at = [...f.position] as Vec; at[k] = hi ? b.max[k] - wall / 2 : b.min[k] + wall / 2;
    const size: Vec = flatY ? [f.size[0], wall + 0.8, f.size[1]] : flatZ ? [f.size[0], f.size[1], wall + 0.8] : [wall + 0.8, f.size[0], f.size[1]];
    out.push({ id: `f-${f.name}`, at, size, color: DARK });
  }
  // 서보 자리: 몸통이 지나는 네모 구멍과, 양쪽 귀가 닿는 기둥 두 개 (housing-body가 파일에 내는 것과 같은 자리)
  for (const x of seatsOf(c, r, o.half)) out.push(...x.prims);
  // 파일에 난 선 구멍과, 아래 부위를 덮는 판
  const made = c.made?.regions.get(r.id), sideOf = (at: number, k: Axis): boolean => { if (!o.half || !made?.seam || made.seam.axis !== k) return true; const up = made.seam.halves[1] === "front" ? front : 1, face = (at - made.seam.at) * up > 0; return face === (o.half === made.seam.halves[1]); };
  if (made && made.kind !== "blocks") {
    if (made.plate) { const b: Box3 = { min: [...made.plate.min], max: [...made.plate.max] }; if (o.half && made.seam?.axis === 1) { const up = made.seam.halves[1] === "front" ? front : 1, keep = (o.half === made.seam.halves[1]) === up > 0; if (keep) b.min[1] = made.seam.at; else b.max[1] = made.seam.at; } out.push({ ...boxPrim("plate", { min: [b.min[0], b.min[1], b.min[2] + 0.05], max: [b.max[0], b.max[1], b.max[2]] }, SHELL) }); }
    // 날개를 받는 기둥 (부위의 면이 날개보다 떨어져 있을 때)
    for (const p of c.layout.parts.values()) if (made.horns.has(p.ref) && p.shaft && p.lead) { const h = servoSpots(p, shapeBox(form.shape[p.shape])), b = c.layout.box(r.id)!, near = h.up > 0 ? b.min[h.k] : b.max[h.k], len = (near - h.horn[h.k]) * h.up; if (len < 1 || !sideOf(h.horn[1], 1)) continue; const at = [...h.horn] as Vec; at[h.k] += (h.up * len) / 2; out.push(tube(`crown-${p.ref}`, at, h.k, len, 19, SHELL)); }
    const seen = new Set<string>();
    for (const p of c.layout.parts.values()) for (const w of c.layout.way(p.region, p)) { const key = w.at.join(); if (!w.in.includes(r.id) || seen.has(key) || !sideOf(w.at[1], 1)) continue; seen.add(key); const b = c.layout.box(r.id)!, at = [...w.at] as Vec, k = w.axis, low = Math.abs(at[k] - b.min[k]) < Math.abs(at[k] - b.max[k]); if (!low && made.kind === "tray" && k === 2) continue; at[k] = low ? b.min[k] + wall / 2 : b.max[k] - wall / 2; const size = [...w.size] as Vec; size[k] = wall + 1.4; out.push({ id: `way-${key}`, at, size, color: DARK }); }
  }
  return o.color ? out.map((p) => (p.color === SHELL ? { ...p, color: o.color! } : p.color === FLOOR ? { ...p, color: HOT_DARK } : p)) : out;
}

/** 이 조각에 난 서보 자리 */
function seatsOf(c: Ctx, r: HousingRegion, half?: HalfId): Array<{ ref: string; prims: Prim[]; hole: Vec; size: Vec }> {
  const made = c.made?.regions.get(r.id), wall = wallOf(r); if (!made || made.kind === "blocks") return [];
  return [...c.layout.parts.values()].filter((p) => c.project.productForm!.shape[p.shape] && p.region === r.id && p.shaft && p.lead && made.ears.has(p.ref) && (!half || p.half === half)).map((p) => {
    const room = shapeBox(c.project.productForm!.shape[p.shape]), s = servoSpots(p, room), face = s.up > 0 ? room.max[s.k] : room.min[s.k], hole = mid(p.box), size = dims(p.box).map((v) => v + 0.8) as Vec, from = s.at(s.h - 7.5)[s.k], len = Math.abs(face - from);
    hole[s.k] = face - (s.up * wall) / 2; size[s.k] = wall + 0.9;
    const post = (e: Vec, i: number): Prim => { const at = [...e] as Vec; at[s.k] = (face + from) / 2; return tube(`post-${p.ref}-${i}`, at, s.k, Math.max(1, len), 5, "#c3ccd5"); };
    return { ref: p.ref, hole, size, prims: [{ id: `seat-${p.ref}`, at: hole, size, color: DARK }, ...s.ears.map((e, i) => post([...e] as Vec, i))] };
  });
}

type Servo = { prims: Prim[]; ears: Vec[]; horn: Vec; lead: Vec };
/** 서보: 몸통 · 양쪽 귀 · 금색 축 · 흰 날개 · 세 가닥 선. 축은 벽 밖으로 5mm 나온다 */
function servo(p: BodyPart, color: string, room: Box3): Servo {
  const k = p.shaft!.axis, up = p.shaft!.sign, l = p.lead!.axis, w = AXES.find((x) => x !== k && x !== l)!, h = p.box.max[k] - p.box.min[k], base = up > 0 ? p.box.min[k] : p.box.max[k], c = mid(p.box), L = p.box.max[l] - p.box.min[l], W = p.box.max[w] - p.box.min[w];
  const at = (t: number, dl = 0, dw = 0): Vec => { const v = [...c] as Vec; v[k] = base + up * t; v[l] += dl; v[w] += dw; return v; };
  const slab = (id: string, t0: number, t1: number, ll: number, ww: number, col: string, dl = 0): Prim => { const size: Vec = [0, 0, 0]; size[k] = t1 - t0; size[l] = ll; size[w] = ww; return { id, at: at((t0 + t1) / 2, dl), size, color: col }; };
  const ear = servoSpots(p, room).ear, s = p.lead!.sign;
  const dark = color === HOT ? HOT_DARK : "#2c5f9e";
  return {
    prims: [slab("body", 0, h - 7.2, L, W, color), slab("ears", h - 10, h - 7.6, Math.max(ear, L), W, dark), tube("shaft", at(h - 4), k, 7, 5, GOLD), slab("horn", h - 1.6, h, Math.min(16, L + 4), 4.2, "#fdfdfa"), ...["#6b4128", "#d64545", "#f0a02b"].map((col, i): Prim => { const size: Vec = [1.5, 1.5, 1.5]; size[p.drop ? k : l] = 9; return { id: `lead-${i}`, at: p.drop ? at(-4.5, s * (L / 2 - 2), (i - 1) * 1.8) : at(4, s * (L / 2 + 4.5), (i - 1) * 1.8), size, color: col }; })],
    ears: servoSpots(p, room).ears, horn: at(h), lead: p.drop ? at(-9, s * (L / 2 - 2)) : at(4, s * (L / 2 + 9))
  };
}
const flipY = (prims: Prim[], c: Vec, front: 1 | -1) => (front === 1 ? prims : turn(prims, c));
/** 서보가 아닌 부품. 이번에 다루는 것이면 바탕을 주황으로 */
function thing(c: Ctx, p: BodyPart, hot: boolean): Prim[] {
  const at = mid(p.box), s = dims(p.box);
  if (p.window) {
    const { axis, sign } = p.window.dir, face = [...s] as Vec, pos = [...at] as Vec, w: Axis = axis === 0 ? 1 : 0;
    face[axis] = 0.9; face[w] *= 0.78; face[2] *= 0.6; pos[axis] += sign * (s[axis] / 2 + 0.2);
    const pins: Prim[] = p.pins ? Array.from({ length: 4 }, (_, i) => { const q = [...at] as Vec; q[w] += (i - 1.5) * 2.54; q[2] += p.pins!.sign * (s[2] / 2 - 1.4); q[axis] -= sign * (s[axis] / 2 + 2.6); const z: Vec = [0.9, 0.9, 0.9]; z[axis] = 5.6; return { id: `pin-${i}`, at: q, size: z, color: GOLD }; }) : [];
    return [{ id: "pcb", at, size: s, color: hot ? HOT : p.kind === "display" ? "#23407a" : "#5b3f8f" }, { id: "face", at: pos, size: face, color: "#0f1216" }, ...pins];
  }
  if (p.pose) return boardPose(c, p, hot);
  const prims = flipY(innerPrims(p.kind, s, at), at, c.layout.front);
  if (p.kind === "jack") { const f = (c.project.productForm?.features ?? []).find((x) => x.linkedRef === p.ref && x.kind === "port"), k: Axis = f && ["front", "back"].includes(f.facing) ? 1 : 0, sign = f ? (Math.sign(f.position[k] - at[k]) || 1) : 1, m = [...at] as Vec; m[k] += sign * (s[k] / 2 + 0.2); prims.push(tube("mouth", m, k, 1, 8, "#e8e4da"), tube("mouth-in", add(m, unit({ axis: k, sign: sign as 1 | -1 }, 0.3)), k, 1, 5, DARK)); }
  return prims.map((x) => (hot && x.id === "body" ? { ...x, color: HOT } : x));
}
const partPrims = (c: Ctx, p: BodyPart, hot: boolean): Prim[] => (p.kind === "servo" && p.shaft ? servo(p, hot ? HOT : "#3d78c2", shapeBox(c.project.productForm!.shape[p.shape])).prims : thing(c, p, hot));
const screwItem = (id: string, at: Vec, d: Dir, from = 22): StageItem => ({ id, at, from: add(at, unit(d, from)), prims: [tube("head", unit(d, 1), d.axis, 2, 4.4, "#3d434b"), tube("rod", unit(d, -3.5), d.axis, 7, 2, METAL)] });
const corners = (b: Box3, pad = 0): Vec[] => Array.from({ length: 8 }, (_, k) => AXES.map((j) => ((k >> j) & 1 ? b.max[j] + pad : b.min[j] - pad)) as Vec);
/** 무게추: 설계에 적힌 자리에 와셔를 한 겹 편다 */
const washers = (c: Ctx, regionId: string, b: Box3, wall: number): Prim[] => { const w = c.layout.weights.get(regionId) ?? (() => { const m = mid(b), s = dims(b), r = Math.min(26, s[0] * 0.3); return { min: [m[0] - r, m[1] - r * 0.4, b.min[2] + wall], max: [m[0] + r, m[1] + r * 0.4, b.min[2] + wall + 5] } as Box3; })(), s = dims(w), nx = Math.max(1, Math.round(s[0] / 17)), ny = Math.max(1, Math.round(s[1] / 17)), dia = Math.min(s[0] / nx, s[1] / ny) - 0.6, m = mid(w); return Array.from({ length: nx * ny }, (_, i) => { const x = w.min[0] + ((i % nx) + 0.5) * (s[0] / nx), y = w.min[1] + (Math.floor(i / nx) + 0.5) * (s[1] / ny); return [tube(`w${i}`, [x, y, m[2]], 2, s[2], dia, "#b9bfc6"), tube(`wh${i}`, [x, y, w.max[2] + 0.1], 2, 0.4, dia * 0.45, "#3a3d44")]; }).flat(); };
const coverOf = (c: Ctx, regionId: string): Prim[] => { const w = c.layout.weights.get(regionId); return w ? [{ ...boxPrim("cover", { min: [w.min[0] - 1, w.min[1] - 1, w.max[2] + 0.1], max: [w.max[0] + 1, w.max[1] + 1, w.max[2] + 0.9] }, TAPE) }] : []; };
/** 책상에서 이어 둔 선: 이 부위에 이미 놓인 부품과 브레드보드 사이의 가닥을 부품마다 한 묶음으로 그린다 */
function harness(c: Ctx, has: (ref: string) => boolean): Rope[] {
  const all = [...c.layout.parts.values()], bread = all.find((p) => p.kind === "breadboard"); if (!bread) return [];
  const by = new Map<string, BreadWire[]>(); for (const w of c.wires) { const refs = [w.from, w.to].flatMap((e) => (e.pin ? [e.pin.split(".")[0]] : [])), far = refs.length === 2 ? refs.sort().join(">") : refs[0]; if (far) by.set(far, [...(by.get(far) ?? []), w]); }
  const bm = mid(bread.box), out: Rope[] = [];
  for (const [key, list] of by) {
    const [a, b] = key.split(">"), pa = c.layout.parts.get(a), pb = b ? c.layout.parts.get(b) : bread; if (!pa || !pb || !has(pa.ref) || !has(pb.ref)) continue;
    const from = (p: BodyPart, to: Vec, i: number): Vec => { const m = mid(p.box), s = dims(p.box), off = (i - (list.length - 1) / 2) * 2.2; if (p.pose === "wall") return [p.pins!.sign > 0 ? p.box.max[0] : p.box.min[0], m[1] + off * 1.6, m[2]]; const k: Axis = Math.abs(to[0] - m[0]) / s[0] >= Math.abs(to[1] - m[1]) / s[1] ? 0 : 1, q: Vec = [m[0], m[1], p.box.max[2]]; q[k] += Math.sign(to[k] - m[k] || 1) * s[k] * (p.kind === "breadboard" ? 0.3 : 0.4); q[k === 0 ? 1 : 0] += off; return q; };
    list.forEach((w, i) => { const p = from(pa, mid(pb.box), i), q = from(pb, mid(pa.box), i), top = Math.max(p[2], q[2]) + 7 + i * 0.8; out.push({ id: `har-${key}-${i}`, color: WIRE_HEX[w.color] ?? "#e0b024", r: 0.75, pts: [p, add(p, [0, 0, pa.pose === "wall" ? 1 : 5]), [(p[0] + q[0]) / 2, (p[1] + q[1]) / 2, top], add(q, [0, 0, 5]), q] }); });
  }
  void bm; return out;
}
/** 벽에 세운 보드: 쇠 뚜껑이 벽 쪽, 핀 두 줄이 안쪽, USB 단자는 앞. 뒤집은 보드는 핀이 위 */
function boardPose(c: Ctx, p: BodyPart, hot: boolean): Prim[] {
  const wall = p.pose === "wall", k: Axis = wall ? 0 : 2, up = wall ? p.pins!.sign : 1, b = p.box, base = up > 0 ? b.min[k] : b.max[k], s = dims(b), m = mid(b), u: Axis = wall ? 2 : s[0] < s[1] ? 0 : 1, l: Axis = u === 1 ? 0 : 1, front = c.layout.front;
  const port = (c.project.productForm?.features ?? []).find((f) => f.kind === "port" && f.linkedRef === p.ref), dir = port ? Math.sign(port.position[l] - m[l]) || front : front;
  const slab = (id: string, t0: number, t1: number, du: number, lu: number, dl: number, ll: number, color: string): Prim => { const at = [...m] as Vec, size: Vec = [0, 0, 0]; at[k] = base + up * (t0 + t1) / 2; size[k] = t1 - t0; at[u] += du; size[u] = lu; at[l] += dl; size[l] = ll; return { id, at, size, color }; };
  const wide = s[u], long = s[l], pins = Array.from({ length: 10 }, (_, i) => [-1, 1].map((e) => slab(`pin-${e}-${i}`, 5.6, 13, e * (wide / 2 - 1.6), 0.8, (i - 4.5) * 2.54 * 1.6, 0.8, GOLD))).flat();
  return [slab("can", 0.6, 3.6, 0, wide * 0.6, -dir * long * 0.2, long * 0.34, METAL), slab("usb", 0.6, 3.8, 0, 8.5, dir * (long / 2 - 2), 7, "#e8ecef"), slab("body", 3.8, 5.4, 0, wide, 0, long, hot ? HOT : "#1f7a4d"), ...[-1, 1].map((e) => slab(`strip-${e}`, 5.4, 7.6, e * (wide / 2 - 1.6), 2.4, 0, long * 0.86, DARK)), ...pins];
}

/** 두 조각이 맞닿는 줄: 둘레를 도는 노란 띠 */
const ring = (b: Box3, k: Axis, t: number): Prim[] => AXES.filter((x) => x !== k).flatMap((w, i, rest) => [-1, 1].map((e): Prim => { const o = rest[1 - i], at = mid(b), size: Vec = [1.6, 1.6, 1.6]; at[k] = t; at[w] += e * ((b.max[w] - b.min[w]) / 2 + 0.5); size[w] = 1; size[o] = b.max[o] - b.min[o] + 2; return { id: `ring-${w}-${e}`, at, size, color: "#ffcf33" }; }));
const clip = (b: Box3, at: Vec, r: number): Box3 => ({ min: AXES.map((k) => Math.max(b.min[k], at[k] - r)) as Vec, max: AXES.map((k) => Math.min(b.max[k], at[k] + r)) as Vec });

function finish(d: Draft, view: Vec, side?: "L" | "R"): Stage {
  const lo = AXES.map((k) => Math.min(...d.near.map((p) => p[k]))) as Vec, hi = AXES.map((k) => Math.max(...d.near.map((p) => p[k]))) as Vec, c = mid({ min: lo, max: hi });
  // 나와 있는 것 가운데 가장 낮은 자리가 책상에 닿게: 그림자 대신 바닥에 놓인 느낌만 준다
  return { view: "body", fit: true, form: true, sideLabels: side ?? true, ...d, look: { center: c, radius: Math.max(20, Math.hypot(...dims({ min: lo, max: hi })) / 2), dir: view } };
}

function one(c: Ctx, step: GuideStep, v: BodyView, placed: Set<string>): Stage | null {
  const { layout, region, project } = c, form = project.productForm!, front = layout.front, wall = wallOf(region), parts = (v.refs ?? []).map((r) => layout.parts.get(r)).filter((p): p is BodyPart => !!p);
  const d: Draft = { items: [], ropes: [], marks: [], arrows: [], labels: [], near: [] };
  const put = (id: string, prims: Prim[], from?: Vec) => { d.items.push({ id, prims, at: [0, 0, 0], ...(from ? { from } : {}) }); };
  const view = (x: number, y: number, z: number): Vec => [x * front, y * front, z];
  const nameOf = (ref: string) => step.parts.find((p) => p.ref === ref)?.name ?? layout.parts.get(ref)?.name ?? "부품";
  const inRegion = (id: string, half?: HalfId) => [...layout.parts.values()].filter((p) => p.region === id && placed.has(p.ref) && (!half || !p.half || p.half === half));
  const label = (at: Vec, text: string, tone: "do" | "part" = "part") => d.labels.push({ at, text, tone });
  const frontAt = (b: Box3): Vec => { const m = mid(b); return [m[0], front > 0 ? b.max[1] : b.min[1], b.min[2] + 2]; };
  /** 쪽의 이름을 물건 옆에 적는다: 글의 '왼팔 쪽'과 '앞'이 그림에서 어디인지 */
  const sides = (b: Box3, p?: BodyPart, open?: true) => {
    const c0 = mid(b), pin = (at: Vec, text: string) => d.labels.push({ at, text, tone: "pin", loose: true });
    for (const s of [1, -1] as const) { const at: Vec = [s > 0 ? b.max[0] + 9 : b.min[0] - 9, c0[1], b.min[2] + 2]; pin(at, layout.sideWord({ axis: 0, sign: s }, p).replace(/^앞에서 볼 때 /, "")); d.near.push(at); }
    if (open) { const at: Vec = [c0[0], front > 0 ? b.max[1] + 9 : b.min[1] - 9, b.min[2]]; pin(at, "앞"); d.near.push(at); }
  };
  const box = layout.box(region.id); if (!box) return null;
  const halves = halvesOf(project as LocalProject, layout, region);

  // 서보 자리만 짚는 그림
  if (v.do === "seats") {
    const half = parts[0]?.half; put("shell", shell(c, region, { half })); d.near.push(...corners(half ? halfBox(box, half, front, layout.seam(region)).box : box, 2));
    for (const x of seatsOf(c, region, half).filter((x) => v.refs?.includes(x.ref))) { d.marks.push({ at: x.hole, size: add(x.size, [2, 2, 2]) }); label(x.hole, `${nameOf(x.ref)} 자리`, "do"); }
    const b = half ? halfBox(box, half, front, layout.seam(region)).box : box; label(add(mid(b), [0, -front * dims(b)[1] * 0.4, dims(b)[2] / 2]), half ? `${region.name} ${HALF_WORD[half]}` : region.name); sides(b, undefined, true);
    return finish(d, half === "front" ? view(0.8, -1, 0.6) : view(-0.5, 1, 0.6));
  }

  if (v.do === "fit" || v.do === "mount" || v.do === "screw" || v.do === "tape" || v.do === "loose") {
    const p0 = parts[0]; if (!p0 && !v.weight && v.do !== "loose") return null;
    const half = v.do === "fit" ? undefined : p0?.half, shape = p0 && region.shapeRefs.length > 1 && !half ? shapeBox(form.shape[p0.shape]) : box;
    // 떨어진 조각이 여럿이면(왼팔·오른팔) 부품이 드는 조각만
    const only = p0 && piecesOf(project, region).length > 1 ? [p0.shape] : undefined;
    put("shell", shell(c, region, { half, shapes: only }));
    const room = half ? halfBox(shape, half, front, layout.seam(region)).box : shape;
    const solid = p0?.shaft && c.made?.regions.get(region.id)?.kind === "blocks" ? p0.shaft : null, hot = new Set(parts.map((p) => p.ref)), into: Vec = solid ? unit(solid, 34) : half === "front" ? [0, -front * 30, 0] : half === "back" ? [0, front * 34, 0] : half === "top" ? [0, 0, -30] : [0, 0, Math.max(30, dims(room)[2] * 0.9)];
    for (const p of inRegion(region.id, half)) if (!hot.has(p.ref) && (!only || only.includes(p.shape))) put(`part:${p.ref}`, partPrims(c, p, false));
    const set = placed.has(weightKey(region.id)), only1 = v.weight && !parts.length;
    for (const r of v.seen ?? []) { const p = layout.parts.get(r); if (p) put(`part:${r}`, partPrims(c, p, false)); }
    if (set || (v.weight && !only1)) put("weights", washers(c, region.id, box, wall));
    if (set && !v.weight) put("cover", coverOf(c, region.id));
    if (v.do === "tape" && only1) { const cv = coverOf(c, region.id), at = cv[0]?.at ?? add(mid(box), [0, 0, -dims(box)[2] / 2 + wall + 6]); if (cv.length) d.items.push({ id: "cover", prims: cv, at: [0, 0, 0], from: [0, 0, 26] }); if (cv.length) d.marks.push({ at, size: add(cv[0].size, [1, 1, 1]) }); label(at, "폼 양면테이프로 덮기", "do"); d.arrows.push({ from: [at[0], at[1], box.max[2] + 24], to: add(at, [0, 0, 4]) }); }
    if (region.id === layout.hub) { const now = new Set([...hot, ...(v.seen ?? [])]); d.ropes.push(...harness(c, (r) => placed.has(r) || now.has(r)).map((r) => ({ ...r, ...(v.do === "loose" ? { dim: true } : {}) }))); }
    if (v.do === "loose") { const b = [...layout.parts.values()].find((p) => p.kind === "breadboard" && p.region === region.id), list = v.leads ?? []; if (!b) return null; const m = mid(b.box); list.forEach((w, i) => { const x = m[0] + (i - (list.length - 1) / 2) * 3.4, y = m[1] - front * 4, edge = box.max[0] * (front > 0 ? 1 : 0) + box.min[0] * (front > 0 ? 0 : 1); d.ropes.push({ id: `loose-${i}`, color: WIRE_HEX[w.color] ?? "#e0b024", r: 0.9, fresh: true, pts: [[x, y, b.box.max[2]], [x, y, b.box.max[2] + 10], [(x + edge) / 2, y - front * i * 1.6, box.max[2] + 10], [edge + front * 5, y - front * (6 + i * 3), box.max[2] + 3], [edge + front * 18, y - front * (8 + i * 4), box.min[2] + 6]] }); }); label([box.max[0] * (front > 0 ? 1 : 0) + box.min[0] * (front > 0 ? 0 : 1) + front * 10, m[1] - front * 14, box.max[2]], `남은 선 ${list.length}가닥: 통 밖으로`, "do"); d.near.push([(front > 0 ? box.max[0] : box.min[0]) + front * 22, m[1], box.min[2]]); }
    if (only1 && v.do !== "tape") { const w = washers(c, region.id, box, wall), top = w[0].at; put("weights", w.map((x) => (x.id.startsWith("wh") ? x : { ...x, color: HOT })), into); label([mid(box)[0], top[1], top[2] + 4], "무게추(와셔)", "do"); d.arrows.push({ from: [mid(box)[0], top[1], box.max[2] + 26], to: [mid(box)[0], top[1], top[2] + 8] }); } else if (only1) put("weights", washers(c, region.id, box, wall));
    d.near.push(...corners(room, 2));
    sides(only ? shapeBox(form.shape[only[0]]) : room, only ? p0 : undefined, half ? true : undefined);
    /** 이 단계에서 양면테이프로 붙이는 부품: 붙는 면의 테이프까지 그린다. 대 보기와 붙이기가 다르게 보인다 */
    const sticks = (p: BodyPart) => v.do === "mount" && !p.shaft && !p.window && step.tools.includes("양면테이프") && !step.views?.some((x) => x.do === "tape" && x.refs?.includes(p.ref));
    const under = (p: BodyPart): Prim[] => { const k: Axis = p.pose === "wall" ? 0 : 2, sg = p.pose === "wall" ? -p.pins!.sign : -1, at = mid(p.box), z = dims(p.box).map((v) => v * 0.7) as Vec; at[k] = (sg > 0 ? p.box.max[k] : p.box.min[k]) + sg * 0.3; z[k] = 1.6; return [{ id: "tape-under", at, size: z, color: TAPE }]; };
    const spotOf = (p: BodyPart) => { const k: Axis = p.pose === "wall" ? 0 : 2, sg = p.pose === "wall" ? -p.pins!.sign : -1, at = mid(p.box), z = dims(p.box); at[k] = sg > 0 ? p.box.max[k] : p.box.min[k]; z[k] = 1.2; return { at, size: z }; };
    for (const p of parts) {
      const m = mid(p.box), s = dims(p.box), sv = p.kind === "servo" && p.shaft ? servo(p, HOT, shapeBox(form.shape[p.shape])) : null;
      if (!p.shaft && !p.window && (v.do === "fit" || v.do === "mount")) d.marks.push(spotOf(p));
      if (sticks(p)) { const u = under(p); label(u[0].at, "양면테이프", "do"); put(`part:${p.ref}`, [...partPrims(c, p, true), ...u], into); } else put(`part:${p.ref}`, partPrims(c, p, true), v.do === "mount" || v.do === "fit" ? into : undefined);
      if (v.do === "mount" || (v.do === "fit" && v.seen)) {
        const k = AXES.find((x) => into[x])!, tip = [...m] as Vec, tail = [...m] as Vec; tip[k] += Math.sign(into[k]) * (s[k] / 2 + 2); tail[k] = tip[k] + Math.sign(into[k]) * 24; d.arrows.push({ from: tail, to: tip }); d.near.push(tail);
        label(k === 2 ? [m[0], m[1], p.box.max[2]] : [m[0], tip[1], m[2]], v.do === "fit" ? `${nameOf(p.ref)}: 대 보기` : sticks(p) ? `${nameOf(p.ref)}: 붙이기` : nameOf(p.ref), "do");
        const seat = sv ? seatsOf(c, region, half).find((x) => x.ref === p.ref) : undefined; if (seat) d.marks.push({ at: seat.hole, size: add(seat.size, [2, 2, 2]) });
        if (sv) { label(sv.horn, seat ? `흰 날개: ${layout.sideWord(p.shaft!, p)} 구멍으로` : `흰 날개: ${layout.sideWord(p.shaft!, p)}`, "do"); label(sv.lead, `선: ${layout.sideWord(p.drop ? { axis: p.shaft!.axis, sign: -p.shaft!.sign as 1 | -1 } : p.lead!, p)}`, "do"); d.near.push(sv.horn, sv.lead); }
        if (p.window) { const f = [...p.window.at] as Vec; label(add(f, [0, 0, -4]), holeName(p.window.name)); if (p.pins) label([m[0], m[1], p.pins.sign > 0 ? p.box.max[2] : p.box.min[2]], `핀: ${layout.sideWord(p.pins)}`, "do"); }
        const port = p.kind === "jack" ? form.features?.find((f) => f.linkedRef === p.ref && f.kind === "port") : null; if (port) { const at = [...port.position] as Vec, side = /left|right/.test(port.facing) ? 0 : /top|bottom/.test(port.facing) ? 2 : 1, size: Vec = [12, 12, 12]; size[side] = wall * 2 + 2; d.marks.push({ at, size }); d.near.push(at); label(at, `${holeName(port.name)}: 여기로`, "do"); }
        if (p.kind === "board" || p.kind === "stick") { const at = form.features?.find((f) => f.linkedRef === p.ref && f.kind === "port"); label(at ? [...at.position] as Vec : [m[0], m[1] + front * (s[1] / 2 - 2), p.pose ? m[2] : p.box.max[2] + 2], at ? `USB: ${holeName(at.name)}` : "USB 단자: 앞", "do"); if (p.pose) label(p.pose === "wall" ? [p.pins!.sign > 0 ? p.box.max[0] : p.box.min[0], m[1] - front * s[1] * 0.2, m[2]] : [m[0], m[1] - front * s[1] * 0.3, p.box.max[2]], p.pose === "wall" ? "핀: 안쪽" : "핀: 위", "do"); }
        if (p.kind === "driver") label([m[0], m[1] + front * s[1] * 0.3, p.box.max[2] + 5], "나사 단자: 앞", "do");
      } else if (v.do === "fit") label([m[0], m[1], p.box.max[2]], nameOf(p.ref), "do");
      else if (v.do === "screw" && sv) { sv.ears.forEach((e0, i) => { const inward: Dir = { axis: p.shaft!.axis, sign: (solid ? p.shaft!.sign : -p.shaft!.sign) as 1 | -1 }, e = solid ? add(e0, unit(p.shaft!, 2.4)) : e0; d.items.push(screwItem(`screw-${p.ref}-${i}`, e, inward, 14)); d.marks.push({ at: e, size: [6, 6, 6] }); d.near.push(add(e, unit(inward, 12))); }); label(sv.ears[0], `나사 ${sv.ears.length}개`, "do"); label(m, nameOf(p.ref)); }
      else if (v.do === "tape") {
        const k = p.window?.dir ?? { axis: 2 as Axis, sign: -1 as const }, w: Axis = k.axis === 0 ? 1 : 0;
        for (const e of [-1, 1]) { const q = [...m] as Vec; const z = [...s] as Vec; if (sv) { const t = AXES.find((x) => x !== p.shaft!.axis && x !== p.lead!.axis)!; q[t] += e * (s[t] / 2 + 0.5); z[t] = 1; z[p.shaft!.axis] = Math.max(1, s[p.shaft!.axis] - 14); q[p.shaft!.axis] -= p.shaft!.sign * 6; z[p.lead!.axis] -= 4; } else { q[w] += e * (s[w] / 2 - 1.2); q[k.axis] -= k.sign * (s[k.axis] / 2 + 0.6); z[w] = 3; z[k.axis] = 1; z[2] = Math.max(1, s[2] - 6); } put(`tape:${p.ref}:${e}`, [{ id: "t", at: q, size: z, color: TAPE }]); d.marks.push({ at: q, size: add(z, [1, 1, 1]) }); if (e > 0) label(q, "양면테이프", "do"); }
        label(add(m, [0, 0, -s[2] / 2]), nameOf(p.ref));
      }
    }
    if (parts.length <= 1 || v.do === "screw") label(half || only ? add(mid(room), [0, 0, dims(room)[2] / 2]) : frontAt(box), half ? `${region.name} ${HALF_WORD[half]}` : only ? form.shape[only[0]].name?.replace(/ (위|아래)$/, " $1쪽") ?? region.name : `${region.name} (앞)`);
    else label(frontAt(box), "앞");
    if (v.do === "fit" && !v.seen && !only1) { const m = mid(box); d.arrows.push({ from: [m[0], m[1], box.max[2] + 34], to: [m[0], m[1], box.max[2] + 6] }); d.near.push([m[0], m[1], box.max[2] + 34]); }
    // 이름표는 다루는 부품의 반대쪽에 세운다: 화살표와 부품을 덮지 않는다
    const off = p0 && parts.length === 1 && !only ? (mid(p0.box)[0] - mid(room)[0]) * front / dims(room)[0] : 0, side = Math.abs(off) < 0.12 ? undefined : (off > 0) !== (half === "front") ? "R" as const : "L" as const;
    return finish(d, half === "front" ? view(0.8, -1, 0.6) : half ? view(off < -0.12 ? 0.75 : -0.75, 1, 0.6) : only ? view(-0.5, 1, v.do === "screw" || solid?.sign === -1 ? 0.05 : 0.4) : view(-0.2, 1, 1.15), side);
  }

  // 아직 닫지 않은 부위: 뒤쪽 조각은 제자리에, 앞쪽 조각은 옆에
  const setAside = (r: HousingRegion, h: [HalfId, HalfId]) => { const b = layout.box(r.id)!, by: Vec = [-front * (dims(b)[0] + 16), 0, 0], cc = mid(b); put("lid", move(turn([...shell(c, r, { half: h[1] }), ...inRegion(r.id, h[1]).filter((p) => p.half === h[1]).flatMap((p) => partPrims(c, p, false).map((x) => ({ ...x, id: `${p.ref}-${x.id}` })))], cc), by)); d.near.push(...corners({ min: add(b.min, by), max: add(b.max, by) })); label(add([cc[0], cc[1], b.max[2]], by), `${r.name} ${HALF_WORD[h[1]]}`); };
  // 다 만든 몸체: 전원 꽂기, 날개 자리 짚기, 늦은 코드 올리기의 USB 자리
  if (v.do === "whole" || v.do === "usb") {
    const order = project.housing!.assemblyOrder ?? c.regions.map((r) => r.id), at0 = v.lift ? order.indexOf(v.lift) : -1, high = v.lift ? layout.box(v.lift)! : null, up: Vec = [0, 0, 46], hornAt = [...layout.parts.values()].filter((p) => p.shaft && layout.carries.has(p.ref));
    const rises = (r: HousingRegion) => { const b = layout.box(r.id); return !!v.lift && !!high && !!b && (r.id === v.lift || (r.id !== layout.hub && at0 >= 0 && b.max[2] > high.min[2] + 2)); };
    // 꽂는 구멍을 짚는 그림은 그 구멍이 난 부위에 다가간다(몸 전체에 맞추면 구멍이 점만 해진다)
    const socket = v.lift || v.horns || v.spots?.length || step.horn === "align" ? undefined : v.do === "usb" ? parts[0]?.region : v.plug ? [...layout.parts.values()].find((p) => p.kind === "jack")?.region : undefined;
    for (const r of c.regions) { const b = layout.box(r.id); if (!b) continue; const by: Vec = rises(r) ? up : [0, 0, 0], open = !!v.lift && r.id === layout.hub, h = v.open?.includes(r.id) && !by[2] ? halvesOf(project as LocalProject, layout, r) : null; if (h) setAside(r, h); put(`shell:${r.id}`, move(shell(c, r, h ? { half: h[0] } : open ? { cut: false } : { closed: true }), by)); if (h) for (const p of inRegion(r.id, h[0])) put(`part:${p.ref}`, partPrims(c, p, false)); if (open) for (const p of layout.parts.values()) if (p.region === r.id) put(`part:${p.ref}`, partPrims(c, p, false)); if (!socket || socket === r.id) d.near.push(...corners({ min: add(b.min, by), max: add(b.max, by) }, 2)); }
    if (v.lift && layout.hub) { d.ropes.push(...harness(c, () => true)); if (layout.weights.size) put("weights", [...washers(c, layout.hub, layout.box(layout.hub)!, wall), ...coverOf(c, layout.hub)]); }
    // 다 만든 몸의 왼쪽과 오른쪽
    if (!v.lift) sides(layout.box(layout.hub ?? c.regions[0].id)!);
    if (v.do === "usb") {
      const p = parts[0]; if (!p) return null; const f = form.features?.find((x) => x.linkedRef === p.ref && x.kind === "port"), m = mid(p.box), s = dims(p.box), k: Axis = f ? (["front", "back"].includes(f.facing) ? 1 : 0) : 1, sign = (f ? (Math.sign(f.position[k] - m[k]) || 1) : front) as 1 | -1, at: Vec = f ? [...f.position] as Vec : p.pose === "wall" ? [m[0], m[1] + sign * (s[1] / 2), m[2]] : [m[0], m[1] + sign * (s[1] / 2), m[2]], out: Dir = f || !v.lift ? { axis: k, sign } : { axis: 2, sign: 1 }, tip = v.lift ? add(at, [0, sign * 3, 0]) : at;
      d.items.push({ id: "usb-plug", at: tip, from: add(tip, unit(out, 20)), prims: [boxPrim("tip", { min: [-4.4, -4.4, -4.4], max: [4.4, 4.4, 4.4] }, METAL), { id: "grip", at: unit(out, 10), size: AXES.map((x) => (x === out.axis ? 14 : 11)) as Vec, color: DARK }] });
      d.ropes.push({ id: "usb-cable", color: DARK, r: 1.6, pts: [add(tip, unit(out, 17)), add(tip, unit(out, 26)), add(add(tip, unit(out, 34)), [sign * front * 26, front * 10, 0]), add(add(tip, unit(out, 24)), [sign * front * 60, front * 26, -6])] });
      d.marks.push({ at: tip, size: [13, 13, 10] }); label(tip, f ? `${holeName(f.name)}에 USB` : "여기에 USB", "do"); d.near.push(add(tip, unit(out, 34)));
      if (v.lift && high) { const top = c.regions.find((r) => r.id === v.lift)!; label(add([mid(high)[0], mid(high)[1], high.min[2] + 14], up), `${top.name}: 들어 올리기`, "do"); d.arrows.push({ from: [high.max[0] + 10, mid(high)[1], high.min[2] + 4], to: [high.max[0] + 10, mid(high)[1], high.min[2] + 40] }); }
      // 구멍이 보이는 쪽에서 본다. 뒤에 난 구멍을 앞에서 가리키면 표시가 허공에 뜬 것처럼 보인다
      const seenFrom: Vec = v.lift || !f ? view(0.35, 1, v.lift ? 0.75 : 0.35) : out.axis === 1 ? [0.4 * front, out.sign, 0.35] : [out.sign, 0.55 * front, 0.35], hub0 = layout.box(p.region)!;
      if (!v.lift && f) { const back = out.axis === 1 && out.sign !== front; label(add(mid(hub0), [0, (back ? -front : front) * dims(hub0)[1] / 2, -dims(hub0)[2] / 4]), back ? "뒤에서 본 모습" : `${c.regions.find((r) => r.id === p.region)?.name ?? "몸체"} (앞)`); }
      return finish(d, seenFrom);
    }
    // 볼 창: 그 부위가 열려 있으면 앞쪽 조각을 따라 옆으로 간다(펼친 조각의 안쪽 부품을 짚는다)
    for (const f of (form.features ?? []).filter((x) => v.spots?.includes(x.name))) { const r = c.regions.find((q) => { const b = layout.box(q.id); return !!b && AXES.every((k) => f.position[k] >= b.min[k] - 3 && f.position[k] <= b.max[k] + 3); }), b = r && layout.box(r.id), off = r && b && v.open?.includes(r.id); const at: Vec = off ? [2 * mid(b!)[0] - f.position[0] - front * (dims(b!)[0] + 16), 2 * mid(b!)[1] - f.position[1], f.position[2]] : [...f.position] as Vec; d.marks.push({ at, size: [Math.max(8, f.size[0]), 5, Math.max(8, f.size[1])] }); label(at, holeName(f.name).replace(/'/g, "").replace(/ 구멍$/, ""), "do"); }
    if (v.horns) for (const p of hornAt) { const h = servo(p, "#3d78c2", shapeBox(form.shape[p.shape])).horn, on = layout.carries.get(p.ref)!, e = [...h] as Vec; e[p.shaft!.axis] = p.shaft!.sign > 0 ? on.box.max[p.shaft!.axis] : on.box.min[p.shaft!.axis]; const q = p.shaft!.axis === 2 ? h : e; d.marks.push({ at: q, size: [9, 9, 9] }); if (v.screws) d.items.push(screwItem(`tight-${p.ref}`, q, p.shaft!, 16)); label(q, p.name.replace(/ ?서보$/, ""), "do"); }
    if (v.plug) {
      const j = [...layout.parts.values()].find((p) => p.kind === "jack"), f = j && form.features?.find((x) => x.linkedRef === j.ref && x.kind === "port");
      if (j) { const jb = layout.box(j.region)!, k: Axis = f && ["front", "back"].includes(f.facing) ? 1 : 0, m = mid(j.box), sign = (Math.sign((f ? f.position[k] : m[k] + 1) - m[k]) || 1) as 1 | -1, at = [...m] as Vec; at[k] = sign > 0 ? jb.max[k] + 1 : jb.min[k] - 1; const o: Dir = { axis: k, sign }; d.items.push({ id: "dc-plug", at: v.off ? add(at, unit(o, 18)) : at, from: v.off ? at : add(at, unit(o, 18)), prims: [tube("tip", unit(o, 3), k, 8, 5.4, METAL), tube("grip", unit(o, 14), k, 15, 10, DARK)] }); d.ropes.push({ id: "cable", color: DARK, r: 1.5, pts: [21, 30, 40].map((n, i) => add(add(at, unit(o, n + (v.off ? 18 : 0))), i === 2 ? [0, front * 20, -m[2] + jb.min[2] + 3] : [0, 0, 0])) }); d.near.push(add(at, unit(o, v.off ? 52 : 34))); d.marks.push({ at, size: [12, 12, 12] }); label(at, v.off ? "어댑터 빼기" : "어댑터 꽂기", "do"); }
    }
    for (const x of c.regions.filter((r) => layout.carries.size && [...layout.carries.values()].some((q) => q.region === r.id)).slice(0, 2)) if (!v.horns && step.horn === "align") { const b = layout.box(x.id)!; label([mid(b)[0], b.max[1], b.max[2] - 6], `${x.name}: 곧은가요?`); }
    return finish(d, view(v.horns ? -0.45 : 0.25, 1, 0.3));
  }

  if (v.do === "attach" || v.do === "fix") {
    const p = parts[0]; if (!p?.shaft) return null;
    const home = c.regions.find((r) => r.id === p.region); if (!home) return null;
    const out = p.shaft, sv = servo(p, "#3d78c2", shapeBox(form.shape[p.shape])), joint = step.shapes ?? region.shapeRefs, mine = joint.map((i) => shapeBox(form.shape[i])), low = AXES.map((k) => Math.min(...mine.map((b) => b.min[k]))) as Vec, high = AXES.map((k) => Math.max(...mine.map((b) => b.max[k]))) as Vec, my: Box3 = { min: low, max: high };
    const stays = piecesOf(project, home).length > 1 ? [p.shape] : undefined;
    put("shell", shell(c, home, stays ? { shapes: stays } : { closed: true })); put(`part:${p.ref}`, sv.prims);
    if (stays) { /* 위팔은 앞이 낮아 안의 서보가 보인다 */ } else for (const q of [...layout.parts.values()]) if (q.region === home.id && q.kind === "servo" && q.shaft && q.ref !== p.ref) put(`part:${q.ref}`, servo(q, "#3d78c2", shapeBox(form.shape[q.shape])).prims.filter((x) => x.id === "horn" || x.id === "shaft"));
    const gap = v.do === "attach" ? 13 : 0, rest = unit(out, gap), prims = halves && !step.shapes ? shell(c, region, { half: halves[0], color: HOT }) : out.axis === 2 && mine.length === 1 && c.made?.regions.get(region.id)?.kind !== "blocks" ? tray("piece", mine[0], wall, { axis: 1, sign: front }).map((x) => ({ ...x, color: x.color === FLOOR ? HOT_DARK : HOT })) : shell(c, region, { closed: true, shapes: joint, color: HOT });
    // 옆에서 끼우는 팔은 바깥 면이 가리지 않게 살짝 벌려 놓는다
    d.items.push({ id: "piece", prims, at: rest, ...(v.do === "attach" ? { from: unit(out, 30) } : {}) }); if (v.do === "attach") d.near.push(add(low, unit(out, 30)), add(high, unit(out, 30)));
    const moved: Box3 = { min: add(my.min, rest), max: add(my.max, rest) }, title = halves && !step.shapes ? `${region.name} ${HALF_WORD[halves[0]]}` : /^(.*?)(을|를) /.exec(step.action)?.[1] ?? region.name;
    d.marks.push({ at: sv.horn, size: AXES.map((k) => (k === out.axis ? 3 : 18)) as Vec });
    const homeBox = stays ? shapeBox(form.shape[p.shape]) : layout.box(home.id)!;
    d.near.push(...corners(clip(homeBox, sv.horn, 46)), ...corners(clip(moved, add(sv.horn, rest), 110)));
    label(sv.horn, `${nameOf(p.ref)}의 흰 날개`, "do");
    if (!stays) sides(homeBox);
    const far = mid(moved); label(out.axis === 2 ? [far[0], far[1], out.sign > 0 ? moved.max[2] : moved.min[2]] : [far[0], far[1], moved.min[2] + 6], title, "do");
    label(stays ? add(mid(homeBox), [0, 0, dims(homeBox)[2] / 2]) : frontAt(homeBox), stays ? form.shape[p.shape].name?.replace(/ (위|아래)$/, " $1쪽") ?? home.name : `${home.name} (앞)`);
    if (v.do === "attach") { const a = add(sv.horn, unit(out, 2)), b = [...a] as Vec; b[out.axis] += out.sign * 12; const side: Vec = out.axis === 2 ? [10 * front, 0, 0] : [0, front * 12, 0]; d.arrows.push({ from: add(add(b, side), unit(out, 14)), to: add(a, side) }); }
    else { const blocks = c.made?.regions.get(region.id)?.kind === "blocks", thick = mine.length && !(halves && !step.shapes) && (out.axis !== 2 || blocks) ? moved.max[out.axis] - moved.min[out.axis] : wall, head = add(sv.horn, unit(out, thick)); if (v.tape) { put("tape:horn", [{ id: "t", at: add(sv.horn, unit(out, 0.6)), size: AXES.map((k) => (k === out.axis ? 1 : k === p.lead!.axis ? 16 : 4.4)) as Vec, color: TAPE }]); label(sv.horn, "양면테이프", "do"); } else { d.items.push(screwItem("screw-horn", head, out, 26)); d.marks.push({ at: head, size: [6, 6, 6] }); d.near.push(add(head, unit(out, 26))); label(head, v.screws ? `작은 나사 ${v.screws}개` : "나사", "do"); } }
    return finish(d, out.axis === 0 ? view(out.sign * front * 0.9, 1, 0.45) : out.sign > 0 ? view(-0.4, 1, 0.7) : view(-0.5, 1, 0.12), out.axis === 0 ? (out.sign * front > 0 ? "R" : "L") : undefined);
  }

  const loose = (n: number | undefined, at: Vec) => { const k = Math.min(8, n ?? 4); for (let i = 0; i < k; i++) d.items.push({ id: `loose-${i}`, at: add(at, [front * (i - (k - 1) / 2) * 8, 0, 0]), prims: [tube("rod", [0, 0, 3.6], 2, 7, 2.2, METAL), tube("head", [0, 0, 8], 2, 2.2, 5, "#3d434b")] }); d.marks.push({ at: add(at, [0, 0, 4.5]), size: [k * 8 + 2, 8, 11] }); d.near.push(add(at, [k * 4, 0, 0]), add(at, [-k * 4, 0, 0])); label(add(at, [0, 0, 9]), n ? `나사 ${n}개` : "나사", "do"); };
  /** 자리를 아는 나사는 구멍마다 하나씩, 모르는 나사는 옆에 수만큼 */
  const bolts = (spots: ScrewSpot[] | undefined, n: number | undefined, beside: Vec, face?: Box3) => {
    if (!spots?.length) { loose(n, beside); return; }
    spots.forEach((s, i) => { const at = [...s.at] as Vec, dir: Dir = { axis: s.axis, sign: s.sign }; if (face) at[s.axis] = s.sign > 0 ? face.max[s.axis] : face.min[s.axis]; d.items.push(screwItem(`bolt-${i}`, at, dir)); d.marks.push({ at, size: [7, 7, 7] }); d.near.push(add(at, unit(dir, 22))); });
    const top = [...spots].sort((a, b) => b.at[2] - a.at[2] || (a.at[0] - b.at[0]) * front)[0], at = [...top.at] as Vec; if (face) at[top.axis] = top.sign > 0 ? face.max[top.axis] : face.min[top.axis]; label(at, `나사 ${spots.length}개`, "do");
  };
  if (v.do === "close" || (v.do === "bolt" && region.join.some((j) => j.to === region.id) && step.views!.some((x) => x.do === "close"))) {
    if (!halves) return null;
    const [back, face] = halves, seam = layout.seam(region), hb = halfBox(box, face, front, seam), dir = unit({ axis: hb.open.axis, sign: -hb.open.sign as 1 | -1 }), closing = v.do === "close", away = (n: number): Vec => [dir[0] * n, dir[1] * n, dir[2] * n];
    put("back", shell(c, region, { half: back })); for (const p of inRegion(region.id, back)) put(`part:${p.ref}`, partPrims(c, p, false));
    const lid = [...shell(c, region, { half: face, color: HOT }), ...inRegion(region.id, face).flatMap((p) => (p.half === face ? partPrims(c, p, false).map((x) => ({ ...x, id: `${p.ref}-${x.id}` })) : []))];
    d.items.push({ id: "lid", prims: lid, at: closing ? away(24) : [0, 0, 0], ...(closing ? { from: away(46) } : {}) });
    const m = mid(box); d.near.push(...corners(box, 2)); if (closing) d.near.push(...corners({ min: add(box.min, away(46)), max: add(box.max, away(46)) }));
    sides(box, undefined, true);
    const topOf = (y: number): Vec => [m[0], y, box.max[2]];
    if (hb.open.axis === 1) { label(topOf(m[1] - front * dims(box)[1] * 0.3), `${region.name} ${HALF_WORD[back]}`); label(topOf(m[1] + front * (dims(box)[1] * 0.3 + (closing ? 24 : 0))), `${region.name} ${HALF_WORD[face]}`, "do"); } else { label(add(m, [0, 0, -10]), `${region.name} ${HALF_WORD[back]}`); label(add(m, [0, 0, closing ? 36 : 12]), `${region.name} ${HALF_WORD[face]}`, "do"); }
    if (closing) { const a = hb.open.axis === 1 ? [m[0] - front * (dims(box)[0] / 2 + 8), m[1] + front * 34, box.min[2] + 14] as Vec : add(m, [dims(box)[0] / 2 + 8, 0, 40]); d.arrows.push({ from: a, to: add(a, away(-28)) }); }
    else { const at = [m[0] - front * dims(box)[0] / 2, m[1], m[2]] as Vec; at[hb.open.axis] = seam; put("seam", ring(box, hb.open.axis, seam)); label(at, v.tape ? "양면테이프" : "두 조각이 맞닿는 줄", v.tape ? "do" : "part"); if (!v.tape) bolts(c.made?.regions.get(region.id)?.seamScrews, v.screws, [m[0], m[1] + front * (dims(box)[1] / 2 + 22), box.min[2]], hb.box); }
    return finish(d, hb.open.axis === 1 ? view(closing ? -1.25 : -0.9, closing ? 0.45 : 1, 0.5) : view(-0.5, 1, 0.4));
  }

  // 꽂는 자리를 크게: 드라이버의 번호, 모듈의 핀 글자
  if (v.do === "plug" || v.do === "recheck") {
    const plugs = servoPlugs(project), ref = v.refs?.[0] ?? "", known = (r: string) => ({ channel: plugs.get(r)?.channel ?? 0, name: nameOf(r) });
    if (v.do === "recheck") return v.refs?.length ? { ...channelCloseup(null, v.refs.map(known), ""), view: "body" } : one(c, step, { do: "power", off: true }, placed);
    if (v.channel != null) return { ...channelCloseup(v.channel, (v.seen ?? []).map(known), nameOf(ref)), view: "body" };
    const kind = layout.parts.get(ref)?.kind; if (!kind || !v.leads?.length) return null;
    const usual = ["GND", "VCC", "VIN", "3V3", "5V", "SCL", "SDA"], letters = v.leads.map((x) => x.pin).sort((a, b) => (usual.indexOf(a) + 99) % 99 - (usual.indexOf(b) + 99) % 99);
    return { ...pinsCloseup(kind, nameOf(ref), letters, letters, { wires: v.leads.map((x) => ({ pin: x.pin, color: WIRE_HEX[x.color] ?? "#e0b024" })) }), view: "body" };
  }

  if (v.do === "join" || v.do === "bolt") {
    const j = region.join.find((x, i) => step.id.includes(`:join:${i + 1}`) && x.to !== "internal" && x.to !== region.id), other = c.regions.find((r) => r.id === j?.to), ob = other && layout.box(other.id); if (!other || !ob) return null;
    const joining = v.do === "join", above = mid(box)[2] >= mid(ob)[2], up: Vec = [0, 0, above ? 1 : -1], lift = (n: number): Vec => [0, 0, up[2] * n];
    put("other", shell(c, other, { cut: false })); for (const p of inRegion(other.id)) put(`part:${p.ref}`, partPrims(c, p, false));
    const mine = [...shell(c, region, { closed: true, color: HOT }), ...inRegion(region.id).filter((p) => p.kind === "servo" && p.shaft).flatMap((p) => servo(p, "#3d78c2", shapeBox(form.shape[p.shape])).prims.filter((x) => x.id === "horn" || x.id === "shaft").map((x) => ({ ...x, id: `${p.ref}-${x.id}` })))];
    d.items.push({ id: "piece", prims: mine, at: joining ? lift(26) : [0, 0, 0], ...(joining ? { from: lift(64) } : {}) });
    d.near.push(...corners(ob, 2), ...corners({ min: add(box.min, joining ? lift(26) : [0, 0, 0]), max: add(box.max, joining ? lift(26) : [0, 0, 0]) }));
    const m = mid(box); label([m[0], m[1], (above ? box.max[2] : box.min[2]) + (joining ? up[2] * 26 : 0)], region.name, "do"); label(frontAt(ob), `${other.name} (앞)`);
    const f = (form.features ?? []).find((x) => x.facing === "front" && AXES.every((k) => x.position[k] >= box.min[k] - 3 && x.position[k] <= box.max[k] + 3)); if (f && joining) label(add([...f.position] as Vec, lift(26)), `'${f.name}'이 앞`.replace(/'([^']*)'이 앞/, "'$1': 앞"), "do");
    const seat: Box3 = { min: AXES.map((k) => Math.max(box.min[k], ob.min[k])) as Vec, max: AXES.map((k) => Math.min(box.max[k], ob.max[k])) as Vec }, at = mid(seat), sz = AXES.map((k) => Math.max(1.5, seat.max[k] - seat.min[k])) as Vec;
    if (joining) d.marks.push({ at, size: sz }); else put("seam", ring({ min: add(at, sz.map((x) => -x / 2) as Vec), max: add(at, sz.map((x) => x / 2) as Vec) }, 2, at[2]));
    if (joining) { const a: Vec = [m[0] - front * (dims(box)[0] / 2 + 8), m[1] + front * dims(box)[1] / 2, at[2] + up[2] * 34]; d.arrows.push({ from: a, to: add(a, lift(-28)) }); }
    else if (v.tape) label([box.min[0], m[1] + front * dims(box)[1] / 2, at[2]], "양면테이프", "do");
    else if (j!.method === "screw") { label([box.min[0], m[1] + front * dims(box)[1] / 2, at[2]], "두 부위가 맞닿는 줄"); bolts(c.made?.regions.get(region.id)?.joins.get(other.id), v.screws, [m[0], ob.min[1] * (front < 0 ? 1 : 0) + ob.max[1] * (front > 0 ? 1 : 0) + front * 18, ob.min[2]]); }
    sides(ob);
    return finish(d, view(-0.55, 1, joining ? 0.5 : 0.6));
  }

  // 선 다시 꽂기 · 켜 보기: 회로가 모인 부위를 가운데 두고, 부품이 든 조각은 옆에 띄운다
  const hub = c.regions.find((r) => r.id === layout.hub), hb = hub && layout.box(hub.id); if (!hub || !hb) return null;
  const jack = [...layout.parts.values()].find((p) => p.kind === "jack"), port = jack && form.features?.find((f) => f.linkedRef === jack.ref && f.kind === "port");
  if (v.do === "power") {
    const open = step.regionId ? region : null, desk = !open && jack ? c.regions.find((r) => r.id === jack.region)! : hub, db = layout.box(desk.id)!, order = project.housing!.assemblyOrder ?? [], later = (r: HousingRegion) => !!open && order.indexOf(r.id) > order.indexOf(open.id);
    for (const r of c.regions) { if ((!open && r.id !== desk.id) || later(r)) continue; const h = halvesOf(project as LocalProject, layout, r); put(`shell:${r.id}`, shell(c, r, r.id === open?.id && h ? { half: h[0] } : open ? { closed: true } : { cut: "deep" })); if (r.id === open?.id || !open) for (const p of inRegion(r.id, r.id === open?.id ? h?.[0] : undefined)) put(`part:${p.ref}`, partPrims(c, p, false)); }
    if (open) { const h = halvesOf(project as LocalProject, layout, open), b = layout.box(open.id)!; if (h && b) setAside(open, h); for (const r of c.regions) if (!later(r)) d.near.push(...corners(layout.box(r.id)!)); }
    d.near.push(...corners(db, 2));
    if (jack) {
      const jb = layout.box(jack.region)!, k: Axis = port && ["front", "back"].includes(port.facing) ? 1 : 0, m = mid(jack.box), sign = (Math.sign((port ? port.position[k] : m[k] + 1) - m[k]) || 1) as 1 | -1, at = [...m] as Vec; at[k] = sign > 0 ? jb.max[k] + 1 : jb.min[k] - 1; const o: Dir = { axis: k, sign };
      d.items.push({ id: "dc-plug", at: v.off ? add(at, unit(o, 18)) : at, from: v.off ? at : add(at, unit(o, 20)), prims: [tube("tip", unit(o, 3), k, 8, 5.4, METAL), tube("grip", unit(o, 14), k, 15, 10, DARK)] });
      d.ropes.push({ id: "cable", color: DARK, r: 1.5, pts: [add(at, unit(o, v.off ? 39 : 21)), add(at, unit(o, v.off ? 42 : 30)), add(add(at, unit(o, 40)), [0, front * 14, -m[2] + jb.min[2] + 3]), add(add(at, unit(o, 44)), [0, front * 40, -m[2] + jb.min[2] + 2])] });
      d.marks.push({ at, size: [12, 12, 12] }); d.near.push(add(at, unit(o, 40))); if (v.off) d.arrows.push({ from: add(at, [0, front * 11, 6]), to: add(add(at, unit(o, 20)), [0, front * 11, 6]) }); label(at, v.off ? "어댑터 빼기" : port ? `'${port.name}'에 어댑터` : "어댑터 꽂기", "do");
    } else label(mid(hb), "전원 넣기", "do");
    // 단자가 뒤에 있으면 뒤에서 본다
    const rear = port?.facing === "back"; if (!open) sides(db); if (!open) label(rear ? add(mid(db), [0, 0, dims(db)[2] / 2]) : frontAt(db), rear ? `${desk.name} (뒤에서 본 모습)` : `${desk.name} (앞)`);
    return finish(d, view(open ? 0.15 : 0.35, rear ? -1 : 1, open ? 0.3 : 0.9), jack ? (((jack.box.min[0] + jack.box.max[0]) / 2 - mid(db)[0]) * front * (rear ? -1 : 1) >= 0 ? "R" : "L") : undefined);
  }
  const p = parts[0]; if (!p) return null;
  const home = c.regions.find((r) => r.id === p.region)!, away = home.id !== hub.id, way = layout.way(home.id, p), only = piecesOf(project, home).length > 1 ? [p.shape] : undefined;
  put("hub", shell(c, hub, { cut: "deep" })); for (const q of inRegion(hub.id)) if (q.ref !== p.ref) put(`part:${q.ref}`, partPrims(c, q, false)); if (placed.has(weightKey(hub.id))) put("weights", [...washers(c, hub.id, hb, wallOf(hub)), ...coverOf(c, hub.id)]); d.ropes.push(...harness(c, (r) => placed.has(r)).map((r) => ({ ...r, r: 0.55 })));
  const src = only ? shapeBox(form.shape[p.shape]) : layout.box(home.id)!, sc = mid(src), book = p.half === "front";
  // 선이 거쳐 가는 부위(팔 → 몸통 → 받침)도 제 위치에 함께 그린다
  const between = way.slice(0, -1).map((o) => c.regions.find((r) => r.id === o.to)!), all = [src, ...between.map((r) => layout.box(r.id)!)], whole: Box3 = { min: AXES.map((k) => Math.min(...all.map((b) => b.min[k]))) as Vec, max: AXES.map((k) => Math.max(...all.map((b) => b.max[k]))) as Vec };
  // 회로가 든 부위의 뒤에 띄운다(앞에서 보면 위에 보인다). 앞쪽 조각은 책처럼 펼쳐 안쪽의 핀이 보이게 한다
  const by: Vec = away ? [mid(hb)[0] - mid(whole)[0] + front * 14, (front > 0 ? hb.min[1] - 6 - whole.max[1] : hb.max[1] + 6 - whole.min[1]), hb.max[2] + 14 - whole.min[2]] : [0, 0, 0];
  // 위에 얹을 부위(머리)는 아직 달지 않았다: 아래 부위의 옆에 내려놓고, 두 구멍을 따로 그린다
  const roof = away ? way[0]?.roof : undefined, aside: Vec = roof ? [-front * (Math.abs(sc[0] - mid(layout.box(way[0].to)!)[0]) + dims(src)[0] / 2 + dims(layout.box(way[0].to)!)[0] / 2 + 14), 0, layout.box(way[0].to)!.min[2] - src.min[2] + 8] : [0, 0, 0], by2 = add(by, aside);
  const place = (v3: Vec): Vec => add(book ? spin(v3, sc) : v3, by2), lay = (prims: Prim[]) => move(book ? turn(prims, sc) : prims, by2);
  for (const r of between) { const h = halvesOf(project as LocalProject, layout, r)?.[0]; put(`via:${r.id}`, move(shell(c, r, { half: h }), by)); for (const q of inRegion(r.id, h)) if (!h || q.half === h) put(`part:${q.ref}`, move(partPrims(c, q, false), by)); }
  if (away) { put("home", lay(shell(c, home, { half: p.half, shapes: only }))); for (const q of inRegion(home.id, p.half)) if (q.ref !== p.ref && (!p.half || q.half === p.half) && (!only || only.includes(q.shape))) put(`part:${q.ref}`, lay(partPrims(c, q, false))); }
  put(`part:${p.ref}`, lay(partPrims(c, p, true)));
  const outs = way.map((o): Vec => { const b = layout.box(o.from)!, q = o.at; return Math.abs(q[2] - b.min[2]) < 6 && roof && o === way[0] ? place([q[0], q[1], b.min[2]]) : add(Math.abs(q[2] - b.min[2]) < 6 ? [q[0], q[1], b.min[2]] : [...q] as Vec, by); });
  const roofAt: Vec | null = roof ? add([way[0].at[0], way[0].at[1], layout.box(way[0].to)!.max[2]], by) : null;
  const exit: Vec | null = away ? (() => { const o = way[0]; if (!o) return [sc[0] + by[0], sc[1] + by[1], src.min[2] + by[2]]; const q = [...o.at] as Vec; if (Math.abs(o.at[2] - src.min[2]) < 8) return place([o.at[0], o.at[1], src.min[2]]); return place(AXES.map((k) => Math.min(Math.max(q[k], src.min[k]), src.max[k])) as Vec); })() : null;
  const driver = [...layout.parts.values()].find((q) => q.kind === "driver"), bread = [...layout.parts.values()].find((q) => q.kind === "breadboard") ?? [...layout.parts.values()].find((q) => q.kind === "board");
  const via = (a: Vec, b: Vec, i: number, n: number): Vec[] => { const off = (i - (n - 1) / 2) * 2.2, top = hb.max[2] + 6; return [a, ...(outs.length ? outs.flatMap((q, j): Vec[] => (Math.abs(way[j].at[2] - layout.box(way[j].from)!.min[2]) < 6 ? [add(q, [off, 0, 5]), add(q, [off, 0, -7]), ...(j === 0 && roofAt ? [[(q[0] + roofAt[0]) / 2, (q[1] + roofAt[1]) / 2 + off, roofAt[2] + 12] as Vec, add(roofAt, [off, 0, 6]), add(roofAt, [off, 0, -8])] : [])] : [add(q, [0, off, 0])])) : exit ? [add(exit, [off, 0, 5]), add(exit, [off, 0, -7])] : []), [(a[0] + b[0]) / 2 + off, ((outs[outs.length - 1] ?? exit ?? a)[1] + b[1]) / 2, top + 6] as Vec, [b[0], b[1], b[2] + 12] as Vec, b]; };
  if (p.kind === "servo" && driver && v.channel != null) {
    const s = dims(driver.box), m = mid(driver.box), n = v.channel, x = ((7 + n * 2.54 + Math.floor(n / 4) * 3 - 31.25) / 62.5) * s[0], sock: Vec = [m[0] + front * x, m[1] - front * s[1] * 0.3, driver.box.max[2] + 4];
    const lead = place(servo(p, HOT, shapeBox(form.shape[p.shape])).lead);
    ["#6b4128", "#d64545", "#f0a02b"].forEach((color, i) => d.ropes.push({ id: `lead-${i}`, color, r: 0.8, fresh: true, pts: via(lead, add(sock, [0, front * (i - 1) * 2.2, 9]), i, 3) }));
    d.items.push({ id: "plug", at: add(sock, [0, 0, 5]), from: add(sock, [0, 0, 26]), prims: [{ id: "plug", at: [0, 0, 0], size: [2.6, 8, 10], color: DARK }] });
    d.marks.push({ at: sock, size: [4, 9, 8] }); label(add(sock, [0, 0, 10]), `${n}번 자리`, "do"); label(add(place(mid(p.box)), [0, 0, dims(p.box)[2] / 2]), nameOf(p.ref), "do");
  } else if (bread) {
    const list = v.leads?.length ? v.leads : [{ pin: "", color: "yellow" as const }], bm = mid(bread.box), axis = p.window?.dir.axis ?? 1, w: Axis = axis === 0 ? 1 : 0, s = dims(p.box);
    list.forEach((x, i) => { const pin = mid(p.box); if (p.pins) { pin[w] += (i - (list.length - 1) / 2) * 2.54; pin[2] += p.pins.sign * (s[2] / 2 - 1.4); pin[axis] -= (p.window?.dir.sign ?? 1) * (s[axis] / 2 + 5); } else pin[2] = p.box.max[2]; const a = place(pin), b: Vec = [bm[0] + front * (i - 1.5) * 4, bm[1], bread.box.max[2]]; d.ropes.push({ id: `wire-${i}`, color: WIRE_HEX[x.color] ?? "#e0b024", r: 0.8, fresh: true, pts: via(a, b, i, list.length) }); d.marks.push({ at: a, size: [2.6, 4, 2.6] }); });
    label(add(place(mid(p.box)), [0, 0, (p.pins?.sign ?? 1) * s[2] / 2]), `${nameOf(p.ref)}의 핀`, "do"); label([bm[0], bm[1], bread.box.max[2]], "브레드보드");
  }
  if (away) d.near.push(...corners({ min: add(whole.min, by), max: add(whole.max, by) }, 2));
  if (roof && roofAt) { d.near.push(...corners({ min: add(src.min, by2), max: add(src.max, by2) }, 2)); d.marks.push({ at: roofAt, size: [14, 10, 3] }); label(roofAt, roof, "do"); label(add([sc[0], sc[1], src.max[2]], by2), `${home.name}: 아직 옆에`); }
  d.near.push(...corners(hb, 1));
  way.forEach((o, i) => { d.marks.push({ at: outs[i], size: Math.abs(o.at[2] - layout.box(o.from)!.min[2]) < 6 ? [14, 10, 3] : [3, 10, 10] }); label(outs[i], o.name, "do"); });
  label(frontAt(hb), `${hub.name} (앞)`); sides(hb);
  return finish(d, view(-0.25, 1, 0.8), only ? (sc[0] * front > 0 ? "R" : "L") : undefined);
}

/** 줄마다의 장면. 한 줄이라도 그릴 수 없으면 null: 부르는 쪽이 예전 그림을 쓴다 */
/** 뽑아 받은 조각을 하나씩 늘어놓는다: 이름과 수는 printPieces와 같다.
 *  직접 만든 몸체의 조각은 부위와 이어지지 않아도 된다(BodyPiece.regionId는 선택). 부위의 도형으로 그릴 수 없으면 잰 크기의 상자로 놓고 그 크기를 적는다 */
export function piecesStage(project: P): Stage | null {
  const layout = bodyLayout(project), regions = project.housing?.regions ?? [], list = printPieces(project as LocalProject); if (!list.length) return null;
  const c: Ctx | null = layout && project.productForm ? { project, layout, region: regions[0], regions, made: bodyShape(project as LocalProject), wires: [] } : null, d: Draft = { items: [], ropes: [], marks: [], arrows: [], labels: [], near: [] };
  const own = project.bodyDesign?.pieces ?? [], sizeOf = (id: string) => project.bodyDesign?.result?.pieces?.find((q) => q.id === id)?.printMm;
  const cols = list.length <= 2 ? list.length : 3; let x = 0, y = 0, deep = 0, n = 0;
  list.forEach((p, i) => {
    // printPieces는 직접 만든 조각을 먼저 준다. 그 조각의 모양은 여기서 모른다: 크기만 아는 것을 크기로 보인다
    const mine = own[i], size = mine && sizeOf(mine.id), r = mine ? undefined : regions.find((q) => q.id === p.regionId);
    const prims: Prim[] = size ? [{ id: "size", at: [0, 0, size[2] / 2], size: [...size] as Vec, color: SHELL }] : c && r ? shell(c, r, { ...(p.half ? { half: p.half } : {}), shapes: p.shapes, cut: false }) : [];
    if (!prims.length) return;
    const lo = AXES.map((k) => Math.min(...prims.map((q) => q.at[k] - q.size[k] / 2))) as Vec, hi = AXES.map((k) => Math.max(...prims.map((q) => q.at[k] + q.size[k] / 2))) as Vec, w = hi[0] - lo[0], h = hi[1] - lo[1], tall = hi[2] - lo[2];
    if (n && n % cols === 0) { x = 0; y -= deep + 46; deep = 0; }
    const at: Vec = [x + 8 - lo[0], y - hi[1], -lo[2]]; d.items.push({ id: `piece-${i}`, prims, at }); d.near.push([x, y + 4, tall], [x + w + 16, y - h - 14, 0]);
    d.labels.push({ at: [x + 8 + w / 2, y - h - 10, 0], text: size ? `${p.name} ${size.map(Math.round).join("×")}mm` : p.name, tone: "part" }); x += Math.max(w + 26, 104); deep = Math.max(deep, h + tall * 0.35); n++;
  });
  return d.items.length ? { ...finish(d, [0, -0.75, 1]), view: "layout", sideLabels: undefined } : null;
}

export function bodyLines(project: P, step: GuideStep, mounted: ReadonlySet<string>, wires: BreadWire[] = []): Stage | null {
  const layout = bodyLayout(project), regions = project.housing?.regions ?? []; if (!layout || !step.views?.length) return null;
  const region = regions.find((r) => r.id === step.regionId) ?? regions.find((r) => r.id === layout.hub) ?? regions[0]; if (!region) return null;
  const c: Ctx = { project, layout, region, regions, made: bodyShape(project as LocalProject), wires }, placed = new Set(mounted), stages: Stage[] = [];
  for (const p of layout.parts.values()) if (!halvesOf(project as LocalProject, layout, regions.find((r) => r.id === p.region)!)) delete p.half;
  settle(project, layout, c.made);
  // 다 만든 몸에는 부품이 모두 들어 있다(책상 단계를 나중에 몸에서 하는 때에도)
  if (step.views.every((v) => v.do === "whole" || v.do === "usb" || (step.atBody && v.do === "power"))) for (const r of layout.parts.keys()) placed.add(r);
  for (const v of step.views) {
    const s = one(c, step, v, placed); if (!s) return null;
    stages.push(s); for (const r of mountedBy(v, region.id)) placed.add(r);
  }
  return { ...stages[0], ...(stages.length > 1 ? { lines: stages } : {}) };
}
