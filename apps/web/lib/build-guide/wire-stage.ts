import type { Prim, Rope, Stage, StageItem, Vec } from "../bench/computer-models";
import { breadboardModel, breadGeom, groveRopes, KIND_NAME, kindOfPart, mirror, partModel, type Model, type ModelKind } from "../bench/part-models";
import { boardIdByName } from "../firmware-shared";
import { shapeBox } from "../housing-geom";
import { findCard } from "../parts/catalog";
import type { LocalProject } from "../project-types";
import { WIRE_HEX } from "./diagram";
import { breadboardOf, breadPlan, holeText, type BreadPlan, type BreadSpec } from "./breadboard";
import type { BreadEnd, BreadHole, BreadSeat, BreadWire, GuidePin, GuideStep } from "./types";

// 책상 위 단계의 도형 장면: 꺼내 놓기, 빵판에 꽂기·잇기, 케이블 잇기, 전원, 코드 올리기, 확인, 써 보기, 몸에 차기.
//
// 단계 하나 = 장면 하나. 앞 단계까지 한 일(꽂은 부품, 꽂은 선)을 쌓아 두고, 이번에 할 것만 움직이고 빛난다.
// 납땜으로 만드는 설계의 선 단계는 여기서 그리지 않는다(조립 책상 3D가 인두·납까지 보여 준다).

type P = Pick<LocalProject, "build" | "assembly" | "buildPlan" | "productForm" | "housing"> & Partial<Pick<LocalProject, "name" | "concepts">>;
const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const hex = (c: BreadWire["color"]) => WIRE_HEX[c] ?? "#e0b024";
const DARK = "#2a2c30", METAL = "#c9ced3";
type Draft = { items: StageItem[]; ropes: Rope[]; marks: Stage["marks"]; arrows: Stage["arrows"]; labels: Stage["labels"] };
const draft = (): Draft => ({ items: [], ropes: [], marks: [], arrows: [], labels: [] });
const done = (d: Draft, view: Stage["view"], dir: Vec, center: Vec, radius: number): Stage => ({ view, ...d, fit: true, look: { center, radius, dir } });
/** 부품을 자리에 놓는다. 핀·선의 자리를 세계 좌표로 돌려준다 */
function put(d: Draft, id: string, m: Model, at: Vec, o: { from?: Vec; dim?: boolean } = {}) {
  d.items.push({ id, prims: m.prims, at, ...(o.from ? { from: add(at, o.from) } : {}), ...(o.dim ? { dim: true } : {}) });
  d.ropes.push(...m.ropes.map((r) => ({ ...r, id: `${id}:${r.id}`, pts: r.pts.map((p) => add(p, at)), ...(o.dim ? { dim: true } : {}) })));
  return { pin: (n: string): Vec | undefined => (m.pins[n] ? add(m.pins[n], at) : undefined), port: (n: string) => (m.ports[n] ? { at: add(m.ports[n].at, at), size: m.ports[n].size } : undefined), top: (): Vec => add(at, [m.size[0] / 2, m.size[1] / 2, m.size[2] + 4]), front: (): Vec => add(at, [m.size[0] / 2, -7, 0]) };
}
const grow = (s: Vec, n: number): Vec => [s[0] + n, s[1] + n, s[2] + n];

type Ctx = {
  project: P; plan: BreadPlan | null; spec: BreadSpec | null; plug: boolean;
  pinsOf: (ref: string) => string[]; kindOf: (ref: string) => ModelKind; nameOf: (ref: string) => string; boardRef?: string;
  jack?: string;
  /** 부품을 세울 쪽. 그 부품의 선을 잇는 동안 자리가 바뀌지 않는다 */
  sideOf: (ref: string) => "L" | "R";
};

const SOLDERLESS = new Set(["grove", "qwiic", "builtin"]);
function context(project: P, steps: GuideStep[]): Ctx {
  const comps = project.build?.blueprint.components ?? [], nets = project.build?.blueprint.nets ?? [];
  const by = new Map(comps.map((c) => [c.ref, c]));
  const names = new Map<string, string>();
  // 글에 나온 이름 그대로 부른다. 부품 칸의 이름이 선 끝의 이름보다 먼저다
  for (const s of steps) for (const c of s.connections ?? []) { names.set(c.from.ref, c.from.partName); names.set(c.to.ref, c.to.partName); }
  for (const s of steps) if (s.phase !== "body") for (const p of s.parts ?? []) names.set(p.ref, p.name);
  const kindOf = (ref: string) => { const c = by.get(ref); const card = findCard(c?.catalogId); return kindOfPart(`${c?.valueOrModel ?? ""} ${card?.model ?? ""}`, card?.type === "board" ? "board" : c?.type ?? ""); };
  const boardRef = comps.find((c) => ["board", "stick"].includes(kindOf(c.ref)))?.ref;
  const bread = steps.some((s) => s.bread);
  return {
    project, plan: bread ? breadPlan(project) : null, spec: bread ? breadboardOf(project) : null,
    plug: !bread && comps.length > 1 && comps.every((c) => c.ref === boardRef || SOLDERLESS.has(c.connection ?? "")) && comps.some((c) => c.ref !== boardRef && c.connection !== "builtin"),
    pinsOf: (ref) => [...new Set(nets.flatMap((n) => n.members).filter((m) => m.split(".")[0] === ref).map((m) => m.slice(ref.length + 1)))],
    kindOf, nameOf: (ref) => names.get(ref) ?? KIND_NAME[kindOf(ref)] ?? "부품", boardRef,
    jack: comps.find((c) => kindOf(c.ref) === "jack")?.ref, sideOf: (ref) => mainSide(steps.flatMap((s) => s.bread?.wires ?? []), ref)
  };
}

// ── 빵판 ────────────────────────────────────────────────────────────────

/** 보드 모형과, 첫 줄 핀이 구멍에 맞는 자리 */
function boardModel(ctx: Ctx, seat?: BreadSeat): { model: Model; at?: Vec } {
  const c = ctx.project.build?.blueprint.components.find((x) => x.ref === ctx.boardRef);
  if (ctx.boardRef && ctx.kindOf(ctx.boardRef) === "stick") return { model: partModel("stick") };
  const card = findCard(c?.catalogId ?? boardIdByName(c?.valueOrModel));
  const pins = (card?.pins ?? []).filter((p) => p.xMm != null && p.yMm != null);
  if (!pins.length) return { model: partModel("board", { size: [25, 50, 5] }) };
  const maxY = Math.max(...pins.map((p) => p.yMm!)), d = maxY + 2.6, w = Math.max(...pins.map((p) => p.xMm!)) + 1.3, down = /devkit/i.test(card!.id);
  const mcu = pins.map((p) => ({ name: p.name, x: p.xMm!, y: down ? p.yMm! : d - p.yMm! }));
  const model = partModel("board", { size: [w, d, 5], mcu });
  if (!seat || !ctx.spec) return { model };
  const g = breadGeom(ctx.spec.rows, ctx.spec.rails), leg = seat.legs.find((l) => l.hole.side === "L" && l.hole.row === 1) ?? seat.legs[0], pin = mcu.find((m) => m.name === leg.pin)!, h = g.hole(leg.hole);
  const strips: Prim[] = [...new Set(seat.legs.map((l) => l.hole.col))].map((col, i) => ({ id: `strip-${i}`, at: [g.x(col!) - h[0] + pin.x, d / 2, -1.2], size: [2.4, (seat.rows ?? 7) * 2.54, 2.4], color: DARK }));
  return { model: { ...model, prims: [...model.prims, ...strips] }, at: [h[0] - pin.x, h[1] - pin.y, g.h + 2.4] };
}

/** 다리 둘인 부품을 두 구멍에 꽂은 모습(세계 좌표) */
function leggedPrims(kind: ModelKind, seat: BreadSeat, spec: BreadSpec): { prims: Prim[]; minus: Vec; plus: Vec; body: Vec } {
  const g = breadGeom(spec.rows, spec.rails), [a, b] = seat.legs;
  const isMinus = (l: BreadSeat["legs"][number]) => /^(-|−|K|C|CATH|NEG|GND)/i.test(l.pin);
  const m = isMinus(a) ? a : b, p = m === a ? b : a;
  const hm = g.hole(m.hole), hp = g.hole(p.hole);
  const mid: Vec = [(hm[0] + hp[0]) / 2, (hm[1] + hp[1]) / 2, g.h];
  const legs = (z: number): Prim[] => [hm, hp].map((h, i) => ({ id: `leg-${i}`, at: [h[0], h[1], g.h + z / 2 - 1], size: [0.8, 0.8, z + 2], color: METAL }));
  if (kind === "cap") {
    const out = hm[0] < g.w / 2 ? -4 : 4, c: Vec = [mid[0] + out, mid[1], 0], toward = Math.sign(hm[1] - hp[1]) || 1;
    return { minus: hm, plus: hp, body: [c[0], c[1], g.h + 24], prims: [...legs(5), ...[hm, hp].map((h, i): Prim => ({ id: `bend-${i}`, at: [h[0] + out / 2, h[1], g.h + 4], size: [Math.abs(out), 0.8, 0.8], color: METAL })), { id: "can", at: [c[0], c[1], g.h + 13], size: [10, 10, 17], color: "#23345e", shape: "cyl" }, { id: "stripe", at: [c[0], c[1] + toward * 3.6, g.h + 13], size: [4.6, 3.2, 15.5], color: "#dfe5ee" }, { id: "top", at: [c[0], c[1], g.h + 21.6], size: [9.2, 9.2, 0.2], color: "#c4c9cd", shape: "cyl" }] };
  }
  const len = Math.hypot(hp[0] - hm[0], hp[1] - hm[1]), alongX = Math.abs(hp[0] - hm[0]) >= Math.abs(hp[1] - hm[1]), dir = alongX ? Math.sign(hm[0] - hp[0]) || 1 : Math.sign(hm[1] - hp[1]) || 1;
  const z = g.h + 3.4, tube = (id: string, off: number, l: number, dia: number, color: string): Prim => ({ id, at: alongX ? [mid[0] + off, mid[1], z] : [mid[0], mid[1] + off, z], size: alongX ? [l, dia, dia] : [dia, l, dia], color, shape: "cyl", axis: alongX ? "x" : "y" });
  if (kind === "led") return { minus: hm, plus: hp, body: [mid[0], mid[1], g.h + 14], prims: [...legs(4), tube("bar", 0, len, 0.8, METAL), { id: "lens", at: [mid[0], mid[1], g.h + 8], size: [5, 5, 8], color: "#e2463b", shape: "cyl" }] };
  const bands = kind === "resistor" ? [["#8b4a2b", -1.4], ["#1c1e22", 0], ["#d64545", 1.4]] as const : [["#eef1f4", dir * 1.7]] as const;
  return { minus: hm, plus: hp, body: [mid[0], mid[1], g.h + 9], prims: [...legs(3.4), tube("lead", 0, len, 0.8, METAL), tube("body", 0, Math.min(6, len * 0.75), 3.4, kind === "resistor" ? "#d9c08e" : "#1c1e22"), ...bands.map(([c, o], i) => tube(`band-${i}`, o, 1.1, 3.6, c))] };
}

type State = { seats: BreadSeat[]; wires: Array<BreadWire & { step: string }> };
const holeRope = (id: string, a: Vec, b: Vec, color: string, o: { fresh?: boolean; dim?: boolean; lift?: number } = {}): Rope => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), z = Math.max(a[2], b[2]) + (o.lift ?? Math.min(16, 6 + len * 0.3));
  return { id, color, r: 0.85, pts: [a, [a[0], a[1], a[2] + 4], [(a[0] * 2 + b[0]) / 3, (a[1] * 2 + b[1]) / 3, z], [(a[0] + b[0] * 2) / 3, (a[1] + b[1] * 2) / 3, z], [b[0], b[1], b[2] + 4], b], ...(o.fresh ? { fresh: true } : {}), ...(o.dim ? { dim: true } : {}) };
};
const outRope = (id: string, pin: Vec, hole: Vec, color: string, o: { fresh?: boolean } = {}): Rope => {
  const s = Math.sign(hole[0] - pin[0]) || 1;
  return { id, color, r: 0.85, pts: [[pin[0] - s * 3, pin[1], pin[2]], [pin[0] + s * 5, pin[1], pin[2] + 0.6], [pin[0] + (hole[0] - pin[0]) * 0.55, (pin[1] + hole[1]) / 2, hole[2] + 12], [hole[0] - s * 2, hole[1], hole[2] + 9], [hole[0], hole[1], hole[2] + 4], hole], ...(o.fresh ? { fresh: true } : {}) };
};

/** 빵판과, 지금까지 꽂은 것 */
function drawBread(d: Draft, ctx: Ctx, st: State, o: { fresh?: BreadSeat[]; dimWires?: boolean } = {}) {
  const spec = ctx.spec!, g = breadGeom(spec.rows, spec.rails), bb = breadboardModel(spec.rows, spec.rails);
  const isFresh = (r: string) => !!o.fresh?.some((s) => s.ref === r);
  d.items.push({ id: "bread", prims: bb.prims, dots: bb.dots, at: [0, 0, 0] });
  for (const s of st.seats) {
    if (s.board) { const b = boardModel(ctx, s); d.items.push({ id: `part:${s.ref}`, prims: b.model.prims, at: b.at!, ...(isFresh(s.ref) ? { from: add(b.at!, [0, 0, 26]) } : {}) }); }
    else d.items.push({ id: `part:${s.ref}`, prims: leggedPrims(ctx.kindOf(s.ref), s, spec).prims, at: [0, 0, 0], ...(isFresh(s.ref) ? { from: [0, 0, 24] as Vec } : {}) });
  }
  for (const r of [1, 5, 10, 15, 20, 25, 30].filter((r) => r <= spec.rows)) d.labels.push({ at: [-2.6, g.y(r), g.h], text: String(r), tone: "tick" });
  return g;
}
/** 빵판 안의 선, 그리고 밖으로 나간 선은 구멍에 꽂힌 끝만 남긴다 */
function drawWires(d: Draft, g: ReturnType<typeof breadGeom>, wires: State["wires"], skip: Set<BreadWire>) {
  wires.forEach((w, i) => {
    if (skip.has(w)) return;
    if (w.from.hole && w.to.hole) d.ropes.push(holeRope(`w${i}`, g.hole(w.from.hole), g.hole(w.to.hole), hex(w.color)));
    else for (const e of [w.from, w.to]) if (e.hole) { const h = g.hole(e.hole); d.items.push({ id: `stub${i}`, at: [0, 0, 0], prims: [{ id: "stub", at: [h[0], h[1], h[2] + 2.5], size: [1.9, 1.9, 5], color: hex(w.color) }] }); }
  });
}
const loosePins = (w: BreadWire) => [w.from, w.to].flatMap((e) => (e.pin ? [e.pin] : []));
const refOf = (a: string) => a.split(".")[0], pinName = (a: string) => a.slice(refOf(a).length + 1);
const SERVO_LEAD = (pin: string) => (/gnd|^-$|−/i.test(pin) ? "갈색 선 (GND)" : /v\+|vcc|5v|\+/i.test(pin) ? "빨간 선 (V+)" : "주황 선 (신호)");
const endLabel = (ctx: Ctx, anchor: string) => { const ref = refOf(anchor), pin = pinName(anchor), k = ctx.kindOf(ref); return k === "servo" ? SERVO_LEAD(pin) : k === "jack" ? `전원 잭 ${/\+|vcc|5v/i.test(pin) ? "+" : "−"} 나사 단자` : `${ctx.nameOf(ref)} ${pin}`; };

/** 빵판 옆에 부품을 세운다. 한쪽에 여럿이면 위에서 아래로 */
function looseModel(ctx: Ctx, ref: string, side: "L" | "R"): Model {
  const inner = ctx.project.productForm?.internals?.find((i) => i.ref === ref)?.size;
  const m = ref === ctx.boardRef ? boardModel(ctx).model : partModel(ctx.kindOf(ref), { pins: ctx.pinsOf(ref), ...(inner ? { size: [...inner] as Vec } : {}) });
  return side === "L" ? m : mirror(m);
}
const mainSide = (wires: BreadWire[], ref: string): "L" | "R" => { let n = 0; for (const w of wires) if (loosePins(w).some((p) => refOf(p) === ref)) for (const e of [w.from, w.to]) if (e.hole) n += (e.hole.rail ? e.hole.rail[0] === "L" : e.hole.side === "L") ? -1 : 1; return n <= 0 ? "L" : "R"; };

function wireStep(ctx: Ctx, st: State, step: GuideStep): Stage {
  const d = draft(), mine = step.bread!.wires ?? [], g = drawBread(d, ctx, st);
  const refs = [...new Set(mine.flatMap(loosePins).map(refOf))];
  const placed = new Map<string, ReturnType<typeof put>>();
  const all = [...st.wires, ...mine.map((w) => ({ ...w, step: step.id }))];
  refs.forEach((ref, i) => {
    const target = mine.find((w) => loosePins(w).some((p) => refOf(p) === ref) && (w.from.hole || w.to.hole));
    const side = refs.length > 1 && i > 0 ? (mainSide(all, refs[0]) === "L" ? "R" : "L") : target ? ctx.sideOf(ref) : i ? "R" : "L";
    const m = looseModel(ctx, ref, side), hole = target ? g.hole((target.from.hole ?? target.to.hole)!) : ([0, g.d / 2, 0] as Vec);
    const y = Math.min(Math.max(hole[1] - m.size[1] / 2, -6), Math.max(-6, g.d - m.size[1] + 6));
    placed.set(ref, put(d, `part:${ref}`, m, [side === "L" ? -m.size[0] - 16 : g.w + 16, y, 0]));
  });
  // 키 큰 부품(콘덴서)이 이을 구멍을 가리지 않게 비쳐 보이게 한다
  for (const it of d.items) if (/^part:/.test(it.id) && ctx.kindOf(it.id.slice(5)) === "cap") it.prims = it.prims.map((p) => ({ ...p, opacity: 0.3 }));
  for (const [ref, p] of placed) if (ctx.kindOf(ref) === "servo") d.labels.push({ at: p.front(), text: ctx.nameOf(ref), tone: "part" });
  // 이 부품에 앞서 이은 선은 그대로 보인다
  const shown = new Set<BreadWire>(); const taken = new Map<string, number>();
  for (const w of st.wires) { const p = loosePins(w)[0], h = w.from.hole ?? w.to.hole; const at = p && placed.get(refOf(p))?.pin(pinName(p)); if (at && h && loosePins(w).length === 1) { shown.add(w); d.ropes.push(outRope(`old:${p}`, at, g.hole(h), hex(w.color))); taken.set(p, 1); } }
  drawWires(d, g, st.wires, shown);
  mine.forEach((w, i) => {
    const at = (e: BreadEnd): Vec => (e.hole ? g.hole(e.hole) : placed.get(refOf(e.pin!))?.pin(pinName(e.pin!)) ?? [0, 0, 0]);
    const a = at(w.from), b = at(w.to);
    d.ropes.push(w.from.hole && w.to.hole ? holeRope(`new${i}`, a, b, hex(w.color), { fresh: true }) : w.from.hole ? outRope(`new${i}`, b, a, hex(w.color), { fresh: true }) : w.to.hole ? outRope(`new${i}`, a, b, hex(w.color), { fresh: true }) : holeRope(`new${i}`, a, b, hex(w.color), { fresh: true, lift: 16 }));
    for (const [e, p] of [[w.from, a], [w.to, b]] as Array<[BreadEnd, Vec]>) {
      d.marks.push({ at: p, size: e.hole ? [2.6, 2.6, 3] : [6, 3, 4] });
      d.labels.push({ at: add(p, [e.hole ? 0 : 0, e.hole ? -9 : 9, 6]), text: e.hole ? holeText(e.hole) : endLabel(ctx, e.pin!), tone: "do" });
    }
  });
  const loose = refs.length > 0;
  return done(d, "wire", loose ? [0, -0.62, 1] : [-0.25, -0.6, 1], [g.w / 2, g.d / 2, 6], loose ? 62 : 38);
}

function seatStep(ctx: Ctx, st: State, step: GuideStep): Stage {
  const fresh = step.bread!.seats!, d = draft();
  const g = drawBread(d, ctx, { ...st, seats: [...st.seats, ...fresh] }, { fresh });
  drawWires(d, g, st.wires, new Set());
  for (const s of fresh) {
    if (s.board) {
      const rows = s.rows ?? 7, cols = [...new Set(s.legs.map((l) => l.hole.col!))];
      for (const c of cols) d.marks.push({ at: [g.x(c), (g.y(1) + g.y(rows)) / 2, g.h + 0.5], size: [2.6, (rows - 1) * 2.54 + 2.6, 1.4] });
      d.labels.push({ at: [g.w / 2, g.d + 8, g.h + 8], text: "USB-C가 바깥쪽", tone: "do" }, { at: [g.w + 6, g.y(Math.ceil(rows / 2)), g.h + 4], text: `1~${rows}번 줄`, tone: "do" }, { at: [g.w / 2, g.y(Math.min(ctx.spec!.rows, rows + 5)), g.h], text: "가운데 홈", tone: "part" }, { at: [g.w / 2, 2, g.h + 2], text: "브레드보드", tone: "part" });
      d.arrows.push({ from: [g.w / 2, g.y(Math.ceil(rows / 2)), g.h + 40], to: [g.w / 2, g.y(Math.ceil(rows / 2)), g.h + 30] });
    } else {
      const kind = ctx.kindOf(s.ref), l = leggedPrims(kind, s, ctx.spec!);
      const minus = s.legs.find((x) => { const h = g.hole(x.hole); return h[0] === l.minus[0] && h[1] === l.minus[1]; })!, plus = s.legs.find((x) => x !== minus)!;
      const words = kind === "cap" ? ["− 다리 (띠 쪽)", "+ 다리 (긴 쪽)"] : kind === "diode" ? ["띠 있는 쪽", "띠 없는 쪽"] : kind === "led" ? ["짧은 다리", "긴 다리"] : ["다리", "다리"];
      for (const [h, w, leg, sgn] of [[l.minus, words[0], minus, -1], [l.plus, words[1], plus, 1]] as Array<[Vec, string, typeof minus, number]>) { d.marks.push({ at: h, size: [3, 3, 3] }); d.labels.push({ at: add(h, [0, 0, 3]), text: `${w} → ${holeText(leg.hole)}`, tone: "do" }); }
      d.labels.push({ at: add(l.body, [0, 0, 6]), text: ctx.nameOf(s.ref), tone: "part" });
    }
  }
  // 콘덴서는 키가 커서 다리를 가린다: 통이 없는 쪽에서 보고, 이름표도 그쪽으로 뺀다
  const legged = fresh.some((s) => !s.board), cap = fresh.find((s) => ctx.kindOf(s.ref) === "cap"), capAt = cap ? leggedPrims("cap", cap, ctx.spec!).body[0] : null;
  return { ...done(d, "place", capAt == null ? [-0.2, -0.75, 1] : [capAt < g.w / 2 ? 0.75 : -0.75, -0.7, 0.75], [g.w / 2, g.d / 2, 10], legged ? 34 : 42), ...(legged ? { sideLabels: capAt == null ? true as const : capAt < g.w / 2 ? "R" as const : "L" as const } : {}) };
}

function busStep(ctx: Ctx, st: State, step: GuideStep): Stage {
  const d = draft(), bus = step.bread!.bus!, g = drawBread(d, ctx, st);
  drawWires(d, g, st.wires, new Set());
  (step.bread!.wires ?? []).forEach((w, i) => { const a = g.hole(w.from.hole!), b = g.hole(w.to.hole!); d.ropes.push(holeRope(`new${i}`, a, b, hex(w.color), { fresh: true })); for (const p of [a, b]) d.marks.push({ at: p, size: [2.6, 2.6, 2.4] }); const from = w.from.hole!; if (from.row && !bus.rows.includes(from.row)) d.labels.push({ at: add(a, [6, 6, 5]), text: holeText(from), tone: "do" }); });
  const c0 = bus.side === "L" ? 0 : 7;
  if (bus.rail) d.labels.push({ at: add(g.hole({ rail: bus.rail as never, n: 4 }), [0, 0, 6]), text: bus.name, tone: "do" });
  else { for (const r of bus.rows) d.marks.push({ at: [g.x(c0 + 2), g.y(r), g.h + 0.3], size: [4 * 2.54 + 2.6, 2, 0.8] }); const y = (g.y(bus.rows[0]) + g.y(bus.rows[bus.rows.length - 1])) / 2; d.labels.push({ at: [bus.side === "L" ? -14 : g.w + 14, y, g.h + 2], text: bus.name, tone: "do" }, { at: [bus.side === "L" ? -14 : g.w + 14, y - 8, g.h], text: `${bus.rows[0]}~${bus.rows[bus.rows.length - 1]}번 줄`, tone: "part" }); }
  return done(d, "wire", [-0.15, -0.6, 1], [g.w / 2, g.d / 2, 8], 36);
}

/** 다 이은 빵판 회로: 빵판을 가운데, 부품을 양옆에 */
function overview(ctx: Ctx, st: State): { d: Draft; at: Map<string, ReturnType<typeof put>>; g: ReturnType<typeof breadGeom>; h: number } {
  const d = draft(), g = drawBread(d, ctx, st); d.labels = [];
  const refs = [...new Set(st.wires.flatMap(loosePins).map(refOf))];
  const side = new Map(refs.map((r) => [r, mainSide(st.wires, r)]));
  const sizeOf = (r: string) => looseModel(ctx, r, "L").size[1];
  // 양쪽 높이를 고르게
  const sum = (x: "L" | "R") => refs.filter((r) => side.get(r) === x).reduce((n, r) => n + sizeOf(r) + 16, 0);
  for (const r of refs) { const s = side.get(r)!, o = s === "L" ? "R" as const : "L" as const; if (sum(s) - sizeOf(r) - 16 >= sum(o) + sizeOf(r) - 6) side.set(r, o); }
  const at = new Map<string, ReturnType<typeof put>>(); let tall = g.d;
  for (const s of ["L", "R"] as const) {
    const list = refs.filter((r) => side.get(r) === s), total = sum(s); tall = Math.max(tall, total);
    let y = g.d / 2 + total / 2;
    for (const r of list) { const m = looseModel(ctx, r, s); y -= m.size[1]; at.set(r, put(d, `part:${r}`, m, [s === "L" ? -m.size[0] - 34 : g.w + 34, y, 0])); y -= 16; }
  }
  st.wires.forEach((w, i) => { if (w.from.hole && w.to.hole) { d.ropes.push(holeRope(`w${i}`, g.hole(w.from.hole), g.hole(w.to.hole), hex(w.color))); return; } const p = loosePins(w), h = w.from.hole ?? w.to.hole, a = at.get(refOf(p[0]))?.pin(pinName(p[0])); const b = h ? g.hole(h) : p[1] ? at.get(refOf(p[1]))?.pin(pinName(p[1])) : undefined; if (a && b) d.ropes.push(outRope(`w${i}`, a, b, hex(w.color))); });
  return { d, at, g, h: tall };
}

// ── 케이블·전원·코드 ──────────────────────────────────────────────────────

const usbPlug = (axis: "x" | "y"): Prim[] => (axis === "x" ? [{ id: "tip", at: [3, 0, 0], size: [6, 8.2, 2.6], color: METAL }, { id: "grip", at: [13, 0, 0], size: [14, 11, 6], color: "#3a3d44" }] : [{ id: "tip", at: [0, 3, 0], size: [8.2, 6, 2.6], color: METAL }, { id: "grip", at: [0, 13, 0], size: [11, 14, 6], color: "#3a3d44" }]);
/** 보드 하나(빵판에 꽂혔으면 빵판째)와 그 USB 단자 */
function boardOnDesk(d: Draft, ctx: Ctx, st: State): { usb: Vec; axis: "x" | "y"; w: number; d: number; port: (n: string) => { at: Vec; size: Vec } | undefined } {
  const seat = st.seats.find((s) => s.board);
  if (seat && ctx.spec) {
    const g = drawBread(d, ctx, st); d.labels = []; drawWires(d, g, st.wires, new Set());
    const b = boardModel(ctx, seat), usb = add(b.model.ports.usb.at, b.at!);
    return { usb, axis: "y", w: g.w, d: g.d, port: (n) => (b.model.ports[n] ? { at: add(b.model.ports[n].at, b.at!), size: b.model.ports[n].size } : undefined) };
  }
  const { model } = boardModel(ctx), p = put(d, "part:board", model, [0, 0, 0]);
  return { usb: model.ports.usb.at, axis: model.kind === "stick" ? "x" : "y", w: model.size[0], d: model.size[1], port: p.port };
}

function usbStage(ctx: Ctx, st: State, view: "flash" | "power"): Stage {
  const d = draft(), b = boardOnDesk(d, ctx, st), name = ctx.boardRef ? ctx.nameOf(ctx.boardRef) : "보드";
  const back: Vec = b.axis === "x" ? [14, 0, 0] : [0, 14, 0], tail = add(b.usb, b.axis === "x" ? [20, 0, 0] : [0, 20, 0]);
  const plugAt = add(b.usb, b.axis === "x" ? [0.5, 0, 0] : [0, 1.5, 0]);
  d.items.push({ id: "usb-plug", prims: usbPlug(b.axis), at: plugAt, from: add(plugAt, back) });
  const src = view === "flash" ? partModel("laptop") : partModel("adapter");
  const at: Vec = b.axis === "x" ? [b.w + 62, view === "flash" ? -22 : -8, 0] : [b.w + 46, view === "flash" ? -4 : b.d - 34, 0];
  const s = put(d, "source", src, at);
  const end: Vec = view === "flash" ? s.port("usb")!.at : add(at, [8, 20, 8]);
  d.ropes.push({ id: "cable", color: "#3a3d44", r: 1.6, pts: b.axis === "x" ? [tail, add(tail, [12, 6, -2]), add(end, [-14, 6, 0]), end] : [tail, add(tail, [4, 14, -4]), add(tail, [28, 18, -8]), add(end, [-18, 10, 0]), end] });
  d.marks.push({ at: b.usb, size: [b.axis === "x" ? 5 : 11, b.axis === "x" ? 11 : 5, 6] });
  d.labels.push({ at: add(b.usb, [b.axis === "x" ? 0 : -16, b.axis === "x" ? 14 : 10, 12]), text: `${name}의 USB-C 단자`, tone: "do" }, { at: view === "flash" ? add(at, [50, 40, 34]) : s.top(), text: view === "flash" ? "노트북" : "USB 충전기", tone: "part" }, { at: add(tail, [14, 4, 6]), text: view === "flash" ? "USB 데이터 케이블" : "USB 케이블", tone: "part" });
  if (view === "power") { const p = b.port("power"); if (p) { d.marks.push({ at: p.at, size: p.size }); d.labels.push({ at: add(p.at, [-6, -16, 2]), text: "안 켜지면 이 단추 2초", tone: "do" }); } }
  return done(d, view, b.axis === "x" ? [0.05, -0.9, 1] : [0.1, -0.8, 1], [b.w / 2 + 40, b.d / 2, 10], 90);
}

function jackPower(ctx: Ctx, st: State): Stage {
  const { d, at, g, h } = overview(ctx, st), jack = at.get(ctx.jack!), dc = jack?.port("dc");
  if (!jack || !dc) return usbStage(ctx, st, "power");
  const s = dc.at[0] < g.w / 2 ? -1 : 1, plug = add(dc.at, [s * 1, 0, 0]);
  d.items.push({ id: "dc-plug", at: plug, from: add(plug, [s * 16, 0, 0]), prims: [{ id: "tip", at: [s * 3, 0, 0], size: [8, 5.4, 5.4], color: METAL, shape: "cyl", axis: "x" }, { id: "grip", at: [s * 13, 0, 0], size: [14, 10, 10], color: DARK, shape: "cyl", axis: "x" }] });
  const psu = partModel("adapter"), psuAt: Vec = [dc.at[0] + (s < 0 ? -84 : 24), dc.at[1] - 66, 0]; put(d, "adapter", psu, psuAt);
  d.ropes.push({ id: "dc-cable", color: DARK, r: 1.5, pts: [add(plug, [s * 20, 0, 0]), add(plug, [s * 30, -6, -2]), add(psuAt, [30, 48, 6]), add(psuAt, [30, 39, 8])] });
  d.marks.push({ at: dc.at, size: grow(dc.size, 2) });
  d.labels.push({ at: add(dc.at, [0, 12, 12]), text: "DC 전원 잭", tone: "do" }, { at: add(psuAt, [30, 20, 34]), text: "전원 어댑터", tone: "part" }, { at: [g.w / 2, g.d + 4, 18], text: `${ctx.boardRef ? ctx.nameOf(ctx.boardRef) : "보드"} 불이 켜져요`, tone: "part" });
  return done(d, "power", [0, -0.6, 1], [g.w / 2, g.d / 2, 6], h);
}

const PORT = (c: string | undefined) => (c === "qwiic" ? "Qwiic 단자" : "Grove 단자");
function plugScene(ctx: Ctx, refs: string[]): { d: Draft; parts: Map<string, ReturnType<typeof put>> } {
  const d = draft(), parts = new Map<string, ReturnType<typeof put>>();
  const hub = boardModel(ctx).model, h = put(d, "part:hub", hub, [0, 0, 0]); if (ctx.boardRef) parts.set(ctx.boardRef, h);
  const hubPort = h.port("plug") ?? { at: [hub.size[0], hub.size[1] / 2, 3] as Vec, size: [4, 10, 6] as Vec };
  refs.forEach((ref, i) => {
    const raw = partModel(ctx.kindOf(ref)), m = mirror(raw), at: Vec = [hub.size[0] + 58, hubPort.at[1] - m.size[1] / 2 + i * (m.size[1] + 14), 0], p = put(d, `part:${ref}`, m, at); parts.set(ref, p);
    const port = p.port("plug") ?? { at: add(at, [0, m.size[1] / 2, 3]), size: [4, 10, 6] as Vec };
    const a = add(hubPort.at, [6.5, 0, 0]), b = add(port.at, [-6.5, 0, 0]);
    d.items.push({ id: `plug-a${i}`, at: a, from: add(a, [9, 0, 0]), prims: [{ id: "plug", at: [0, 0, 0], size: [9, 9, 4.6], color: "#fbfbf8" }, { id: "rib", at: [0, 0, 2.4], size: [5, 2, 0.4], color: "#aeb4ba" }] }, { id: `plug-b${i}`, at: b, from: add(b, [-9, 0, 0]), prims: [{ id: "plug", at: [0, 0, 0], size: [9, 9, 4.6], color: "#fbfbf8" }, { id: "rib", at: [0, 0, 2.4], size: [5, 2, 0.4], color: "#aeb4ba" }] });
    d.ropes.push(...groveRopes(add(a, [4, 0, 0]), add(b, [-4, 0, 0]), -10).map((r) => ({ ...r, id: `${ref}:${r.id}` })));
  });
  return { d, parts };
}
function plugStep(ctx: Ctx, step: GuideStep): Stage | null {
  const refs = [...new Set((step.connections ?? []).flatMap((c) => [c.from.ref, c.to.ref]))].filter((r) => r !== ctx.boardRef);
  if (!refs.length || !ctx.boardRef) return null;
  const { d, parts } = plugScene(ctx, refs.slice(0, 1)), conn = ctx.project.build?.blueprint.components.find((c) => c.ref === refs[0])?.connection;
  const hub = parts.get(ctx.boardRef)!, unit = parts.get(refs[0])!, hp = hub.port("plug"), up = unit.port("plug");
  if (hp) { d.marks.push({ at: hp.at, size: grow(hp.size, 1) }); d.labels.push({ at: add(hp.at, [-14, -17, 0]), text: `${ctx.nameOf(ctx.boardRef)}의 ${PORT(conn)}`, tone: "do" }); }
  if (up) { d.marks.push({ at: up.at, size: grow(up.size, 1) }); d.labels.push({ at: add(up.at, [12, 20, 8]), text: `${ctx.nameOf(refs[0])}의 ${PORT(conn)}`, tone: "do" }); }
  d.labels.push({ at: [77, -10, 3], text: "케이블 하나", tone: "part" });
  return done(d, "plug", [0.1, -0.9, 1], [65, 10, 6], 66);
}

// ── 꺼내 놓기 ─────────────────────────────────────────────────────────────

const tidy = (name: string) => name.replace(/\s*[([].*$/, "").trim();
const layoutName = (kind: ModelKind, name: string) => KIND_NAME[kind] ?? (tidy(name).length > 14 ? tidy(name).split(/\s+/).slice(-2).join(" ") : tidy(name));
/** 프로젝트가 쓰는 것 전부: 회로의 부품(보드에 이미 든 것은 뺀다) + 설계도의 살 것 가운데 회로에 없는 종류 */
export function layoutItems(project: P, steps: GuideStep[]): Array<{ key: string; kind: ModelKind; label: string; count: number; ref?: string }> {
  const ctx = context(project, steps), out: Array<{ key: string; kind: ModelKind; label: string; count: number; ref?: string }> = [];
  for (const c of project.build?.blueprint.components ?? []) {
    if (c.connection === "builtin") continue;
    const kind = ctx.kindOf(c.ref), same = out.find((x) => x.kind === kind && ["servo", "resistor", "led", "button", "motor", "cap", "diode"].includes(kind));
    if (same) { same.count++; same.label = `${KIND_NAME[kind]} ${same.count}개`; continue; }
    out.push({ key: c.ref, ref: c.ref, kind, count: 1, label: kind === "board" || kind === "stick" ? ctx.nameOf(c.ref) : layoutName(kind, c.valueOrModel) });
    if (kind === "jack" && /어댑터.*어댑터|\+.*어댑터/.test(c.valueOrModel)) out.push({ key: `${c.ref}:psu`, kind: "adapter", count: 1, label: KIND_NAME.adapter! });
  }
  const has = (k: ModelKind) => out.some((x) => x.kind === k);
  const extra = [...(project.buildPlan?.modules ?? []).map((m) => m.part), ...(project.buildPlan?.setupItems ?? []).map((m) => m.item)];
  for (const name of extra) {
    const kind = kindOfPart(name);
    if (kind === "service") { if (/출력|프린트/.test(name) && !has("print")) out.push({ key: name, kind: "print", count: 1, label: "출력물 (오면)" }); continue; }
    if (has(kind) || kind === "module" || kind === "board" || kind === "sensor" || (kind === "stick" && ctx.boardRef)) continue;
    out.push({ key: name, kind, count: 1, label: KIND_NAME[kind] ?? layoutName(kind, name) });
  }
  if (steps.some((s) => s.kind === "flash") && !has("usb")) out.push({ key: "usb", kind: "usb", count: 1, label: KIND_NAME.usb! });
  if (ctx.plug && !has("grove")) out.push({ key: "grove", kind: "grove", count: 1, label: KIND_NAME.grove! });
  return out.slice(0, 20);
}
function layoutStage(project: P, steps: GuideStep[]): Stage | null {
  const items = layoutItems(project, steps), ctx = context(project, steps);
  if (!items.length) return null;
  const d = draft(), cols = items.length <= 4 ? 2 : items.length <= 9 ? 3 : 4, cw = 70, ch = 56;
  items.forEach((it, i) => {
    let m = it.ref && it.ref === ctx.boardRef ? boardModel(ctx).model : it.kind === "breadboard" && ctx.spec ? { ...partModel("breadboard"), ...breadboardModel(ctx.spec.rows > 30 ? 30 : ctx.spec.rows, ctx.spec.rails) } : partModel(it.kind, { ...(it.ref ? { pins: ctx.pinsOf(it.ref) } : {}) });
    // 아주 작은 것은 알아볼 수 있게, 큰 것은 칸에 들어가게 맞춘다
    const big = Math.max(m.size[0], m.size[1]), k = big > 58 ? 58 / big : Math.max(...m.size) < 23 ? 24 / Math.max(...m.size) : 1;
    if (k !== 1) m = { ...m, prims: m.prims.map((p) => ({ ...p, at: p.at.map((v) => v * k) as Vec, size: p.size.map((v) => v * k) as Vec })), ropes: m.ropes.map((r) => ({ ...r, r: r.r * k, pts: r.pts.map((p) => p.map((v) => v * k) as Vec) })), size: m.size.map((v) => v * k) as Vec };
    const cx = (i % cols) * cw, cy = -Math.floor(i / cols) * ch;
    put(d, `item:${it.key}`, m, [cx - m.size[0] / 2, cy - m.size[1] / 2, 0]);
    d.labels.push({ at: [cx, cy - Math.min(27, m.size[1] / 2 + 8), 0], text: it.label, tone: "part" });
  });
  const rows = Math.ceil(items.length / cols), w = (cols - 1) * cw, h = (rows - 1) * ch;
  return done(d, "layout", [0, -0.45, 1], [w / 2, -h / 2, 0], Math.hypot(w, h) / 2 + 30);
}

// ── 확인·써 보기 ──────────────────────────────────────────────────────────

const WORDS: Array<[RegExp, ModelKind[], string]> = [[/쓰다듬|터치|만지/, ["touch"], "쓰다듬기"], [/다가|거리|손을 .*(안으로|가까)/, ["distance"], "손 가까이"], [/화면|표정|눈|숫자|웃/, ["display"], "화면 보기"], [/고개|팔|서보|둘러/, ["servo"], "움직임"], [/떨|진동/, ["vibration"], "떨림"], [/단추|버튼/, ["button"], "누르기"], [/불|LED/, ["led"], "불빛"], [/소리/, ["speaker"], "소리"]];
function checkStage(ctx: Ctx, st: State, step: GuideStep): Stage | null {
  const text = [step.title, step.action, ...(step.lines ?? []), step.doneLook, step.check?.expect ?? ""].join(" ");
  const comps = (ctx.project.build?.blueprint.components ?? []).filter((c) => c.connection !== "builtin");
  // '동작 확인'은 물건이 하는 일 전부를 본다. 다른 확인은 글에 나온 것만 짚는다
  const hits = WORDS.filter(([re, kinds]) => step.id === "check:together" ? comps.some((c) => kinds.includes(ctx.kindOf(c.ref))) : re.test(text));
  // 차례로 해 보는 단계는 글에 나온 차례대로 번호를 붙인다
  const order = step.id !== "check:together" && /차례|순서/.test(text) && hits.length > 1;
  if (order) hits.sort((a, b) => text.search(a[0]) - text.search(b[0]));
  const hot = hits.map((h, i): typeof h => (order ? [h[0], h[1], `${"①②③④⑤⑥⑦⑧"[i]} ${h[2]}`] : h)).flatMap(([, kinds, word]) => comps.filter((c) => kinds.includes(ctx.kindOf(c.ref))).slice(0, kinds[0] === "servo" ? 1 : 2).map((c) => ({ ref: c.ref, word })));
  const say = (name: string, word: string) => (/^[①-⑧]/.test(word) ? `${word[0]} ${name}: ${word.slice(2)}` : `${name}: ${word}`);
  if (ctx.plan && st.seats.length) {
    const { d, at, g, h } = overview(ctx, st);
    for (const x of hot) { const p = at.get(x.ref); if (!p) continue; const it = d.items.find((i) => i.id === `part:${x.ref}`)!, b = boxOf([it]); d.marks.push({ at: b.c, size: grow(b.s, 2) }); d.labels.push({ at: [b.c[0], b.c[1] + b.s[1] / 2 + 8, 0], text: say(KIND_NAME[ctx.kindOf(x.ref)] ?? ctx.nameOf(x.ref), x.word), tone: "do" }); }
    for (const r of d.ropes) if (/^w\d/.test(r.id)) r.r = 0.55;
    d.labels.push({ at: [g.w / 2, g.d + 4, 16], text: ctx.boardRef ? ctx.nameOf(ctx.boardRef) : "보드", tone: "part" });
    return done(d, "check", [0, -0.6, 1], [g.w / 2, g.d / 2, 6], h);
  }
  if (!ctx.boardRef) return null;
  const others = comps.filter((c) => c.ref !== ctx.boardRef).map((c) => c.ref);
  if (ctx.plug) {
    const { d, parts } = plugScene(ctx, others); for (const it of d.items) delete it.from;
    for (const x of hot) { const p = parts.get(x.ref); if (!p) continue; const b = boxOf(d.items.filter((i) => i.id === `part:${x.ref}`)); d.marks.push({ at: b.c, size: grow(b.s, 2) }); d.labels.push({ at: [b.c[0], b.c[1] + 14, b.s[2] + 8], text: say(ctx.nameOf(x.ref), x.word), tone: "do" }); }
    const hub = parts.get(ctx.boardRef)!, a = hub.port("a"), sc = hub.port("screen");
    if (sc) { d.marks.push({ at: sc.at, size: sc.size }); d.labels.push({ at: add(sc.at, [-4, 18, 4]), text: "화면 보기", tone: "do" }); }
    if (a && /단추|버튼/.test(text)) { d.marks.push({ at: a.at, size: grow(a.size, 1) }); d.labels.push({ at: add(a.at, [0, -18, 2]), text: "단추 A", tone: "do" }); }
    return done(d, "check", [0, -0.9, 1], [65, 10, 6], 66);
  }
  // 그 밖(납땜한 회로): 보드와 부품을 나란히
  const d = draft(), b = boardModel(ctx).model; put(d, "part:board", b, [0, 0, 0]); d.labels.push({ at: [b.size[0] / 2, -8, 2], text: ctx.nameOf(ctx.boardRef), tone: "part" });
  others.slice(0, 6).forEach((ref, i) => { const m = partModel(ctx.kindOf(ref), { pins: ctx.pinsOf(ref) }), at: Vec = [b.size[0] + 28 + (i % 2) * 62, Math.floor(i / 2) * 46, 0], p = put(d, `part:${ref}`, m, at); const h = hot.find((x) => x.ref === ref); if (h) d.marks.push({ at: add(at, [m.size[0] / 2, m.size[1] / 2, m.size[2] / 2]), size: grow(m.size, 3) }); d.labels.push({ at: p.front(), text: h ? say(ctx.nameOf(ref), h.word) : ctx.nameOf(ref), tone: h ? "do" : "part" }); });
  return done(d, "check", [0, -0.7, 1], [50, 30, 5], 80);
}
function boxOf(items: StageItem[]): { c: Vec; s: Vec } {
  const lo: Vec = [1e9, 1e9, 1e9], hi: Vec = [-1e9, -1e9, -1e9];
  for (const it of items) for (const p of it.prims) for (const k of [0, 1, 2]) { lo[k] = Math.min(lo[k], it.at[k] + p.at[k] - p.size[k] / 2); hi[k] = Math.max(hi[k], it.at[k] + p.at[k] + p.size[k] / 2); }
  return { c: [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2) as Vec, s: [0, 1, 2].map((k) => hi[k] - lo[k]) as Vec };
}

/** 두 리드를 대는 두 자리 */
function probeStage(ctx: Ctx, st: State, step: GuideStep): Stage | null {
  const probes = step.check?.probes ?? []; if (!ctx.plan || !probes.length) return null;
  const d = draft(), g = drawBread(d, ctx, st); drawWires(d, g, st.wires, new Set());
  const spot = (p: GuidePin): BreadHole | null => ctx.plan!.spot(`${p.ref}.${p.pin}`), seen = new Set<string>();
  const meter = step.check!.how === "continuity" || step.check!.how === "voltage";
  probes.slice(0, 3).forEach((x, i) => [x.a, x.b].forEach((p, j) => {
    const h = spot(p); if (!h) return; const at = g.hole(h), key = holeText(h);
    if (i === 0 && meter) d.items.push({ id: `probe-${j}`, at, from: add(at, [0, 0, 20]), prims: [{ id: "tip", at: [0, 0, 5], size: [1.2, 1.2, 10], color: METAL, shape: "cyl" }, { id: "grip", at: [0, 0, 25], size: [5, 5, 30], color: j ? "#1c1e22" : "#d64545", shape: "cyl" }] });
    if (seen.has(key)) return; seen.add(key);
    d.marks.push({ at, size: [3, 3, 3] }); d.labels.push({ at: add(at, [h.side === "R" ? 16 : -16, 0, 3]), text: `${ctx.plan!.homeOf(`${p.ref}.${p.pin}`) ?? p.label} · ${key}`, tone: "do" });
  }));
  if (!d.marks.length) return null;
  return done(d, "probe", [-0.2, -0.7, 1], [g.w / 2, g.d / 2, 10], 44);
}

/** 완성품 형태 그대로의 모습: 써 보기, 덮기 전 확인 */
function productStage(ctx: Ctx, mode: "tryout" | "inside"): Stage | null {
  const form = ctx.project.productForm; if (!form?.shape.length) return null;
  const d = draft();
  d.items.push({ id: "product", at: [0, 0, 0], prims: form.shape.map((sh, i): Prim => { const b = shapeBox(sh); return { id: `s${i}`, at: [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2) as Vec, size: [0, 1, 2].map((k) => b.max[k] - b.min[k]) as Vec, color: sh.color ?? "#e8e4da", ...(sh.primitive === "box" ? {} : { shape: "cyl" as const }), ...(mode === "inside" ? { opacity: 0.25 } : {}) }; }) });
  const b = boxOf(d.items);
  if (mode === "inside") for (const n of form.internals ?? []) d.items.push({ id: `in:${n.ref}`, at: [0, 0, 0], prims: innerPrims(ctx.kindOf(n.ref), [...n.size] as Vec, [n.position[0], n.position[1], n.position[2] + n.size[2] / 2]) });
  for (const f of form.features ?? []) {
    const flatY = f.facing === "front" || f.facing === "back", flatZ = f.facing === "top" || f.facing === "bottom";
    const s: Vec = flatY ? [f.size[0], 1.6, f.size[1]] : flatZ ? [f.size[0], f.size[1], 1.6] : [1.6, f.size[0], f.size[1]];
    d.items.push({ id: `f:${f.name}`, at: [0, 0, 0], prims: [{ id: "f", at: [...f.position] as Vec, size: s, color: f.kind === "screen" ? "#101418" : DARK }, ...(f.kind === "screen" && flatY ? [-1, 1].map((x): Prim => ({ id: `eye${x}`, at: [f.position[0] + x * f.size[0] * 0.22, f.position[1] - 1, f.position[2]], size: [f.size[0] * 0.14, 0.6, f.size[1] * 0.4], color: "#7fe3ff" })) : [])] });
    const plug = f.kind === "port" && /전원|충전|USB-?C|DC/i.test(f.name) && !/랜|카드/.test(f.name);
    if (mode === "tryout" ? f.kind !== "port" || plug : plug) { d.marks.push({ at: [...f.position] as Vec, size: grow(s, 2) }); d.labels.push({ at: add([...f.position] as Vec, flatY && f.facing === "back" ? [b.s[0] / 2 + 8, 0, 0] : [0, -8, 0]), text: plug ? `${f.name}: 전원 꽂기` : f.name, tone: "do" }); }
  }
  d.labels.push({ at: [b.c[0], b.c[1], b.c[2] + b.s[2] / 2 + 10], text: mode === "tryout" ? "쓸 자리에 두고 써 봐요" : "아직 덮지 않은 모습", tone: "part" });
  return done(d, mode === "tryout" ? "tryout" : "check", mode === "tryout" ? [-0.45, -1, 0.35] : [0.7, 0.9, 0.7], b.c, Math.hypot(...b.s) / 2 + 12);
}

/** 완성품 안에 든 부품: 상자 크기 안에 알아볼 표시를 넣는다 */
export function innerPrims(kind: ModelKind, s: Vec, at: Vec, opacity?: number): Prim[] {
  const o = opacity != null ? { opacity } : {};
  const body = (color: string, size: Vec = s): Prim => ({ id: "body", at, size, color, ...o });
  const top = (color: string, w: number, d: number, dz = 0.3): Prim => ({ id: `top-${color}`, at: [at[0], at[1], at[2] + s[2] / 2 + dz], size: [w, d, 0.5], color, ...o });
  if (kind === "servo") { const long = s[0] >= s[1] ? 0 : 1, core = [...s] as Vec, ear = [...s] as Vec; core[long] = s[long] * 0.72; const tall = s[2] >= Math.min(s[0], s[1]) * 1.4; ear[2] = 2.4; if (!tall) { ear[2] = s[2]; ear[1 - long] = 2.4; } return [body("#3d78c2", core), { id: "ears", at: tall ? [at[0], at[1], at[2] + s[2] * 0.2] : at, size: ear, color: "#2c5f9e", ...o }, { id: "horn", at: [at[0], at[1], at[2] + s[2] / 2 + 1.5], size: [16, 4, 1.6], color: "#f4f4f1", ...o }]; }
  if (kind === "breadboard") return [body("#f4f4f1"), top("#c9c3b6", 2.6, s[1])];
  if (kind === "board" || kind === "stick") return [body("#1f7a4d"), { id: "usb", at: [at[0], at[1] + s[1] / 2 - 3, at[2] + s[2] / 2 + 1], size: [8, 7, 2.6], color: METAL, ...o }, top("#aeb4ba", s[0] * 0.55, s[1] * 0.35, 0.8)];
  if (kind === "display") { const thin = s.indexOf(Math.min(...s)); const g = s.map((v, k) => (k === thin ? v + 0.6 : v * 0.8)) as Vec; return [body("#23407a"), { id: "glass", at, size: g, color: "#101418", ...o }]; }
  if (kind === "cap") return [{ id: "can", at, size: s, color: "#23345e", shape: "cyl", ...o }];
  if (kind === "jack") return [body("#1f2125"), top("#2f9e5b", s[0] * 0.8, s[1] * 0.45)];
  if (kind === "touch") return [body("#b8322d"), top("#e9e2d2", s[0] * 0.6, s[0] * 0.6)];
  return [body(kind === "distance" ? "#5b3f8f" : "#f08a3c")];
}

// ── 팔뚝에 차는 물건 ──────────────────────────────────────────────────────

const FOREARM = /팔뚝|손목|전완|forearm|wrist/i;
/** 팔뚝: 왼쪽이 팔꿈치, 오른쪽이 손. 위가 팔등 */
function arm(d: Draft) {
  const skin = "#e3b698";
  d.items.push({ id: "arm", at: [0, 0, 0], prims: [{ id: "forearm", at: [0, 0, 36], size: [210, 72, 72], color: skin, shape: "cyl", axis: "x", taper: 0.72 }, { id: "hand", at: [140, 0, 35], size: [72, 66, 24], color: skin }, { id: "wrist", at: [106, 0, 35], size: [16, 54, 40], color: skin }, ...[-24, -8, 8, 24].map((y, i): Prim => ({ id: `finger-${i}`, at: [198 - Math.abs(y) * 0.5, y, 35], size: [52, 13, 15], color: skin })), { id: "thumb", at: [150, 41, 32], size: [44, 15, 16], color: skin }] });
}
const BAND_X = 46, TOP = 66;
function wornStage(ctx: Ctx, step: GuideStep, use: boolean): Stage {
  const d = draft(); arm(d);
  const text = [step.title, step.action, ...(step.lines ?? [])].join(" "), text2 = `${text} ${step.doneLook}`;
  d.items.push({ id: "band", at: [0, 0, 0], prims: [{ id: "band", at: [BAND_X, 0, 36], size: [54, 68, 68], color: "#26282c", shape: "cyl", axis: "x" }, { id: "edge", at: [BAND_X, 0, 36], size: [50, 69, 69], color: "#3a3d44", shape: "cyl", axis: "x" }] });
  // 화면이 위, 충전 단자가 팔꿈치 쪽(왼쪽)
  const stick = mirror(boardModel(ctx).model), at: Vec = [BAND_X - stick.size[0] / 2, -stick.size[1] / 2, TOP + 3];
  const b = put(d, "device", stick, at, use ? {} : { from: [0, 0, 38] });
  const unitRef = (ctx.project.build?.blueprint.components ?? []).find((c) => c.connection !== "builtin" && c.ref !== ctx.boardRef)?.ref;
  if (unitRef) { const m = partModel(ctx.kindOf(unitRef)), p = put(d, "unit", m, [BAND_X - m.size[0] / 2, -stick.size[1] / 2 - m.size[1] - 5, TOP - 9], use ? {} : { from: [0, 0, 38] }); d.labels.push({ at: add(p.top(), [6, -24, -14]), text: use && /떨/.test(text2) ? `${ctx.nameOf(unitRef)}: 떨림` : ctx.nameOf(unitRef), tone: "part" }); }
  const usb = b.port("usb")!, screen = b.port("screen"), a = b.port("a");
  d.labels.push({ at: [-86, 0, 88], text: "팔꿈치 쪽", tone: "part" }, { at: [168, 0, 66], text: "손 쪽", tone: "part" });
  if (use) {
    if (a && /단추|버튼/.test(text)) { d.marks.push({ at: a.at, size: grow(a.size, 1) }); d.labels.push({ at: add(a.at, [-10, 0, 30]), text: "단추 A 길게", tone: "do" }); }
    if (screen) { d.marks.push({ at: screen.at, size: screen.size }); d.labels.push({ at: add(screen.at, [26, 0, 26]), text: "화면 보기", tone: "do" }); }
    if (/굽|펴/.test(text)) { d.ropes.push({ id: "bend", color: "#e2562d", r: 1.8, pts: [[190, 60, 60], [170, 62, 110], [120, 62, 146], [60, 62, 160]] }); d.arrows.push({ from: [84, 62, 156], to: [52, 62, 161] }); d.labels.push({ at: [140, 62, 150], text: "굽혔다 펴기", tone: "do" }); }
  } else {
    d.marks.push({ at: usb.at, size: grow(usb.size, 2) }); d.labels.push({ at: add(usb.at, [-26, 0, 24]), text: "충전 단자는 팔꿈치 쪽", tone: "do" }, { at: [BAND_X + 34, 30, TOP + 36], text: "화면이 위로", tone: "do" }, { at: [BAND_X, -40, 4], text: "벨크로 밴드", tone: "part" });
    d.arrows.push({ from: [BAND_X, 0, TOP + 62], to: [BAND_X, 0, TOP + 24] });
  }
  return done(d, "worn", use ? [0.35, -1, 0.8] : [-0.3, -1, 0.9], [30, 0, 50], 120);
}
/** 뒷면에 벨크로 패드: 대 보기와 붙이기는 다른 그림이다 */
function padStage(ctx: Ctx, step: GuideStep, fit: boolean): Stage {
  const d = draft(), refs = [ctx.boardRef!, ...(ctx.project.build?.blueprint.components ?? []).filter((c) => c.connection !== "builtin" && c.ref !== ctx.boardRef).map((c) => c.ref)].slice(0, 2);
  let x = 0;
  refs.forEach((ref, i) => {
    const m = ref === ctx.boardRef ? boardModel(ctx).model : partModel(ctx.kindOf(ref)), [w, dd, h] = m.size;
    // 뒷면이 위로 오게 뒤집어 놓는다
    const flipped: Model = { ...m, ropes: [], prims: [...m.prims.map((p) => ({ ...p, at: [p.at[0], dd - p.at[1], h - p.at[2]] as Vec })), { id: "back", at: [w / 2, dd / 2, h + 0.1], size: [w - 3, dd - 3, 0.2], color: "#c9793a" }] };
    put(d, `part:${ref}`, flipped, [x, 0, 2]);
    const pw = w - 2, pd = dd - 2, at: Vec = [x + 1, 1, h + 2.4], pad: Prim[] = [{ id: "hook", at: [pw / 2, pd / 2, 0.8], size: [pw, pd, 1.6], color: DARK }, ...(fit ? [{ id: "liner", at: [pw / 2, pd / 2, -0.3], size: [pw, pd, 0.6], color: "#f0ead8" } as Prim] : Array.from({ length: 5 }, (_, k): Prim => ({ id: `rib-${k}`, at: [pw / 2, ((k + 0.5) * pd) / 5, 1.8], size: [pw - 2, 1.2, 0.5], color: "#55585e" })))];
    if (fit) { d.items.push({ id: `pad:${i}`, at: add(at, [0, 0, 11]), from: add(at, [0, 0, 24]), prims: pad }); d.marks.push({ at: [x + w / 2, dd / 2, h + 2.3], size: [w, dd, 0.8] }); }
    else { d.items.push({ id: `pad:${i}`, at, from: add(at, [0, 0, 26]), prims: pad }); d.arrows.push({ from: [x + w / 2, dd / 2, h + 34], to: [x + w / 2, dd / 2, h + 8] }); }
    d.labels.push({ at: [x + w / 2, -9, 2], text: `${ctx.nameOf(ref)} 뒷면`, tone: "part" });
    x += w + 26;
  });
  if (fit) {
    // 벌어진 가위: 두 날이 엇갈리고 끝에 고리가 달린다
    const at = (a: number, b: number): Vec => [x + 6 + a, b, 3], ring = (cx: number, cy: number): Vec[] => Array.from({ length: 13 }, (_, k): Vec => at(cx + 7 * Math.cos((k * Math.PI) / 6), cy + 7 * Math.sin((k * Math.PI) / 6)));
    d.ropes.push({ id: "blade-a", color: METAL, r: 1.5, pts: [at(0, 4), at(18, 11), at(28, 16)] }, { id: "blade-b", color: METAL, r: 1.5, pts: [at(0, 20), at(18, 13), at(28, 8)] }, { id: "ring-a", color: "#2f6fb5", r: 1.9, pts: ring(35, 20) }, { id: "ring-b", color: "#2f6fb5", r: 1.9, pts: ring(35, 4) });
    d.labels.push({ at: [22, 30, 40], text: "종이를 떼지 않고 대 봐요", tone: "do" }, { at: [x + 14, 36, 6], text: "가위로 사방 1mm 작게", tone: "do" }); }
  else d.labels.push({ at: [22, 30, 42], text: "종이를 떼고 30초 눌러요", tone: "do" }, { at: [x + 2, 30, 20], text: "까슬한 면이 바깥", tone: "part" });
  return done(d, "body", fit ? [0.35, -0.9, 0.9] : [-0.45, -1, 0.75], [x / 2, 12, 12], 60);
}

// ── 단계마다 ──────────────────────────────────────────────────────────────

/** 만들기 단계 전부의 도형 장면. 그릴 것이 없는 단계는 빠진다(부르는 쪽이 예전 그림을 쓴다) */
export function wireStages(project: P, steps: GuideStep[], o: { wearable: boolean }): Record<string, Stage> {
  const out: Record<string, Stage> = {};
  if (!project.build?.blueprint.components.length) return out;
  const ctx = context(project, steps), st: State = { seats: [], wires: [] };
  const forearm = o.wearable && FOREARM.test(JSON.stringify([project.productForm?.shape.map((s) => s.name), project.productForm?.summary, project.housing?.regions.map((r) => [r.name, r.role]), project.concepts?.map((c) => c.title), steps.map((s) => [s.action, s.lines])]));
  const solderless = !!ctx.plan || ctx.plug;
  for (const step of steps) {
    if (step.role) continue;
    const text = [step.title, step.action, ...(step.lines ?? [])].join(" ");
    let stage: Stage | null = null;
    const b = step.bread;
    if (b?.bus) stage = busStep(ctx, st, step);
    else if (b?.seats?.length) stage = seatStep(ctx, st, step);
    else if (b?.wires?.length) stage = wireStep(ctx, st, step);
    else if (step.kind === "prepare") stage = solderless ? layoutStage(project, steps) : null;
    else if (step.kind === "flash") stage = ctx.boardRef ? usbStage(ctx, st, "flash") : null;
    else if (o.wearable && /패드/.test(text) && /뒷면/.test(text) && ctx.boardRef) stage = padStage(ctx, step, /대 보|대 봐|떼지 않/.test(text) && !/눌러/.test(text));
    else if (forearm && step.kind === "tryout") stage = wornStage(ctx, step, true);
    else if (forearm && step.phase === "body" && /밴드|스트랩|차고|감고/.test(text)) stage = wornStage(ctx, step, false);
    else if (forearm && step.kind === "place" && !step.connections.length && !step.parts.length) stage = wornStage(ctx, step, true);
    else if (step.id === "check:before-close") stage = productStage(ctx, "inside");
    else if (step.kind === "tryout") stage = o.wearable ? null : productStage(ctx, "tryout") ?? checkStage(ctx, st, step);
    else if (step.check?.how === "power_on") stage = solderless ? (ctx.jack && ctx.plan ? jackPower(ctx, st) : usbStage(ctx, st, "power")) : null;
    else if (step.kind === "check" && step.check?.probes.length) stage = probeStage(ctx, st, step);
    else if (step.kind === "check" && step.phase !== "body") stage = checkStage(ctx, st, step);
    else if (step.kind === "place" && step.connections.length && ctx.plug) stage = plugStep(ctx, step);
    else if (step.kind === "place" && !step.connections.length && !step.parts.length && step.phase !== "body") stage = checkStage(ctx, st, step);
    if (b?.seats) st.seats.push(...b.seats);
    if (b?.wires) st.wires.push(...b.wires.map((w) => ({ ...w, step: step.id })));
    if (stage) out[step.id] = stage;
  }
  return out;
}
