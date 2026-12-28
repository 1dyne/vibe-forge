import { COMPUTER, DATA_CABLE, LINK_CABLE, waitOf } from "./finish";
import type { Prim, Rope, Stage, StageItem, Vec } from "../bench/computer-models";
import { capCloseup, channelCloseup, ORDER_VARIES, pinsCloseup, stripeCloseup } from "./closeups";
import { breadboardModel, breadGeom, DRIVER_SIDE, groveRopes, KIND_NAME, kindOfPart, mirror, partModel, SIDE_VPLUS, type Model, type ModelKind } from "../bench/part-models";
import { boardIdByName } from "../firmware-shared";
import { backPadOf, resolvePin } from "../parts/rules";
import { jackPlug, printedPin, servoPlugs, usbAtBottom, usbName } from "./wiring-words";
import { frontOf, shapeBox } from "../housing-geom";
import { findCard } from "../parts/catalog";
import type { LocalProject } from "../project-types";
import { WIRE_HEX } from "./diagram";
import { fastenersOf, jumperKinds } from "./fasteners";
import { hornStage } from "./horn-stage";
import { piecesStage } from "./body-lines";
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
type Draft = { items: StageItem[]; ropes: Rope[]; marks: Stage["marks"]; arrows: Stage["arrows"]; labels: Stage["labels"]; near?: Vec[]; sideLabels?: Stage["sideLabels"] };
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
  /** 보드의 USB 단자 이름(보드 카드에서) */ usb: string;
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
  const bread = steps.some((s) => s.bread), wired = steps.flatMap((s) => (s.bread?.wires ?? []).flatMap((w) => [w.from.pin, w.to.pin])).filter((p): p is string => !!p);
  const bc = by.get(boardRef ?? "");
  return {
    usb: usbName(bc?.catalogId ?? boardIdByName(bc?.valueOrModel), bc?.valueOrModel), project, plan: bread ? breadPlan(project) : null, spec: bread ? breadboardOf(project) : null,
    plug: !bread && comps.length > 1 && comps.every((c) => c.ref === boardRef || SOLDERLESS.has(c.connection ?? "")) && comps.some((c) => c.ref !== boardRef && c.connection !== "builtin"),
    pinsOf: (ref) => [...new Set([...nets.flatMap((n) => n.members), ...wired].filter((m) => m.split(".")[0] === ref).map((m) => m.slice(ref.length + 1)))],
    kindOf, nameOf: (ref) => names.get(ref) ?? KIND_NAME[kindOf(ref)] ?? "부품", boardRef,
    jack: comps.find((c) => kindOf(c.ref) === "jack")?.ref, sideOf: (ref) => ref === boardRef ? "L" : mainSide(steps.flatMap((s) => s.bread?.wires ?? []), ref)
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
  const maxY = Math.max(...pins.map((p) => p.yMm!)), d = maxY + 2.6, w = Math.max(...pins.map((p) => p.xMm!)) + 1.3, down = usbAtBottom(card!.id);
  // USB 단자가 위(+y)로 오게 놓는다. 카드의 그림에서 단자가 아래면 반 바퀴 돌린다(좌우도 바뀐다)
  const mcu = pins.map((p) => ({ name: p.name, x: down ? w - p.xMm! : p.xMm!, y: down ? p.yMm! : d - p.yMm! }));
  const model = partModel("board", { size: [w, d, 5], mcu });
  // 회로가 부르는 이름(GPIO21)도 카드의 핀(D21) 자리에 닿는다
  if (ctx.boardRef) for (const n of ctx.pinsOf(ctx.boardRef)) { const p = resolvePin(card, n), at = p && model.pins[p.name]; if (at && !model.pins[n]) model.pins[n] = at; }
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

type State = { /** 만든 모음 줄 */ bus?: Array<{ name: string; rows: number[]; side: "L" | "R" }>; seats: BreadSeat[]; wires: Array<BreadWire & { step: string }>; plugs: Array<{ servo: string; driver: string; channel: number }> };
const holeRope = (id: string, a: Vec, b: Vec, color: string, o: { fresh?: boolean; dim?: boolean; lift?: number } = {}): Rope => {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]), z = Math.max(a[2], b[2]) + (o.lift ?? Math.min(16, 6 + len * 0.3));
  return { id, color, r: 0.85, pts: [a, [a[0], a[1], a[2] + 4], [(a[0] * 2 + b[0]) / 3, (a[1] * 2 + b[1]) / 3, z], [(a[0] + b[0] * 2) / 3, (a[1] + b[1] * 2) / 3, z], [b[0], b[1], b[2] + 4], b], ...(o.fresh ? { fresh: true } : {}), ...(o.dim ? { dim: true } : {}) };
};
const outRope = (id: string, pin: Vec, hole: Vec, color: string, o: { fresh?: boolean } = {}): Rope => {
  const s = Math.sign(hole[0] - pin[0]) || 1;
  return { id, color, r: 0.85, pts: [[pin[0] - s * 3, pin[1], pin[2]], [pin[0] + s * 5, pin[1], pin[2] + 0.6], [pin[0] + (hole[0] - pin[0]) * 0.55, (pin[1] + hole[1]) / 2, hole[2] + 12], [hole[0] - s * 2, hole[1], hole[2] + 9], [hole[0], hole[1], hole[2] + 4], hole], ...(o.fresh ? { fresh: true } : {}) };
};

/** 이 단계의 선과 모음 줄이 쓰는 줄 번호 */
const rowsOf = (step: GuideStep): number[] => [...(step.bread?.bus && !step.bread.bus.rail ? step.bread.bus.rows : []), ...(step.bread?.wires ?? []).flatMap((w) => [w.from.hole?.row, w.to.hole?.row])].filter((n): n is number => !!n);
/** 빵판과, 지금까지 꽂은 것 */
function drawBread(d: Draft, ctx: Ctx, st: State, o: { fresh?: BreadSeat[]; dimWires?: boolean; /** 이번 단계가 쓰는 줄 */ rows?: number[] } = {}) {
  const spec = ctx.spec!, g = breadGeom(spec.rows, spec.rails), bb = breadboardModel(spec.rows, spec.rails);
  const isFresh = (r: string) => !!o.fresh?.some((s) => s.ref === r);
  d.items.push({ id: "bread", prims: bb.prims, dots: bb.dots, at: [0, 0, 0] });
  for (const s of st.seats) {
    if (s.board) { const b = boardModel(ctx, s); d.items.push({ id: `part:${s.ref}`, prims: b.model.prims, at: b.at!, ...(isFresh(s.ref) ? { from: add(b.at!, [0, 0, 26]) } : {}) }); }
    else d.items.push({ id: `part:${s.ref}`, prims: leggedPrims(ctx.kindOf(s.ref), s, spec).prims, at: [0, 0, 0], ...(isFresh(s.ref) ? { from: [0, 0, 24] as Vec } : {}) });
  }
  // 눈금은 5줄마다, 그리고 이번에 쓰는 줄(옆 눈금이 비켜 준다): 글에 적은 번호를 그림에서도 셀 수 있다
  const used = [...new Set(o.rows ?? [])].sort((a, b) => a - b);
  for (const r of [...new Set([...[1, 5, 10, 15, 20, 25, 30].filter((r) => r <= spec.rows && !used.some((u) => Math.abs(u - r) === 1)), ...used])]) d.labels.push({ at: [-2.6, g.y(r), g.h], text: String(r), tone: "tick" });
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
const endLabel = (ctx: Ctx, anchor: string) => { const ref = refOf(anchor), pin = pinName(anchor), k = ctx.kindOf(ref); return k === "servo" ? SERVO_LEAD(pin) : k === "jack" ? `전원 잭 ${/\+|vcc|5v/i.test(pin) ? "+" : "−"} 나사 단자` : `${ctx.nameOf(ref)} '${printedPin(ctx.project, ref, pin)}'`; };

/** 핀 머리로 잇는 모듈: 핀마다 인쇄된 글자로 찾는다 */
const HEADER = new Set<ModelKind>(["display", "distance", "touch", "sensor", "module", "driver"]);
const cardOf = (ctx: Ctx, ref: string) => findCard(ctx.project.build?.blueprint.components.find((c) => c.ref === ref)?.catalogId);
/** 카드가 핀의 차례를 정해 두지 않은 모듈 */
const varies = (ctx: Ctx, ref: string) => ref !== ctx.boardRef && HEADER.has(ctx.kindOf(ref)) && ctx.kindOf(ref) !== "driver" && !cardOf(ctx, ref)?.pinOrder;
const USUAL = ["GND", "VCC", "VIN", "3V3", "5V", "SCL", "SDA"];
/** 그림에 놓는 차례. 카드에 있으면 카드대로, 없으면 흔한 차례(접지가 맨 위)로 두고 글자를 붙인다. 회로 기록의 차례를 실물의 차례처럼 그리지 않는다 */
function pinRow(ctx: Ctx, ref: string): string[] {
  const order = cardOf(ctx, ref)?.pinOrder ?? USUAL, at = (p: string) => { const i = order.indexOf(printedPin(ctx.project, ref, p).toUpperCase()); return i < 0 ? 99 : i; };
  return ctx.pinsOf(ref).map((p, i) => ({ p, i })).sort((a, b) => at(a.p) - at(b.p) || a.i - b.i).map((x) => x.p);
}
/** 글자를 찾는 줄의 그림 */
function letterStage(ctx: Ctx, ref: string, pin: string): Stage {
  const kind = ctx.kindOf(ref), fixed = cardOf(ctx, ref)?.pinOrder, word = printedPin(ctx.project, ref, pin), letters = kind === "driver" ? [...DRIVER_SIDE] : [...new Set(pinRow(ctx, ref).map((p) => printedPin(ctx.project, ref, p)))];
  return pinsCloseup(kind, ctx.nameOf(ref), letters, [word], { fixed: !!fixed });
}
/** 빵판 옆에 부품을 세운다. 한쪽에 여럿이면 위에서 아래로 */
function looseModel(ctx: Ctx, ref: string, side: "L" | "R"): Model {
  const inner = ctx.project.productForm?.internals?.find((i) => i.ref === ref)?.size;
  const kind = ctx.kindOf(ref);
  let m = ref === ctx.boardRef ? boardModel(ctx).model : partModel(kind, { pins: pinRow(ctx, ref), ...(varies(ctx, ref) ? { strip: true } : {}), ...(inner ? { size: [...inner] as Vec } : {}), ...(kind === "driver" && side === "R" ? { flip: true } : {}) });
  // 이을 핀이 그림에 없으면(카드에 자리가 없는 보드·모듈) 핀 머리를 더 그린다: 선의 끝은 언제나 그려진 핀이다
  const lost = ctx.pinsOf(ref).filter((n) => !m.pins[n]);
  if (lost.length) { const extra = partModel("module", { pins: lost, size: [14, Math.max(12, lost.length * 3 + 6), 5] }), at: Vec = [m.size[0], 0, 0]; m = { ...m, size: [m.size[0] + extra.size[0], Math.max(m.size[1], extra.size[1]), m.size[2]], prims: [...m.prims, ...extra.prims.map((p) => ({ ...p, id: `x-${p.id}`, at: add(p.at, at) }))], pins: { ...m.pins, ...Object.fromEntries(Object.entries(extra.pins).map(([k, v]) => [k, add(v, at)])) } }; }
  return side === "L" || kind === "driver" || kind === "board" ? m : mirror(m);
}
const mainSide = (wires: BreadWire[], ref: string): "L" | "R" => { let n = 0; for (const w of wires) if (loosePins(w).some((p) => refOf(p) === ref)) for (const e of [w.from, w.to]) if (e.hole) n += (e.hole.rail ? e.hole.rail[0] === "L" : e.hole.side === "L") ? -1 : 1; return n <= 0 ? "L" : "R"; };

/** 나사 단자로 가는 접지선은 옆 핀이 아니라 나사 단자에 꽂는다(드라이버) */
const screwPin = (ctx: Ctx, w: BreadWire, anchor: string) => { const other = loosePins(w).find((p) => p !== anchor); return ctx.kindOf(refOf(anchor)) === "driver" && !!other && ctx.kindOf(refOf(other)) === "jack" && /^GND/i.test(pinName(anchor)) ? "GND@나사" : pinName(anchor); };
/** 이을 핀 둘레의 핀 이름: 보드·드라이버에서 옆 핀과 견주어 찾게 한다 */
function pinTicks(d: Draft, ctx: Ctx, ref: string, p: ReturnType<typeof put>, pin: string) {
  const at = p.pin(pin); if (!at) return;
  if (varies(ctx, ref)) {
    // 차례가 제품마다 다른 모듈: 모든 핀에 글자를 붙이고 이번 글자를 짚는다
    const mid = p.top()[0]; for (const x of ctx.pinsOf(ref)) { const q = p.pin(x); if (q) d.labels.push({ at: [q[0] + (q[0] < mid ? 13 : -13), q[1], 3], text: printedPin(ctx.project, ref, x), tone: "pin", ...(x === pin ? { hot: true as const } : {}) }); }
    d.labels.push({ at: add(p.front(), [0, 0, 0]), text: ORDER_VARIES, tone: "part" });
  } else if (ref === ctx.boardRef) {
    const card = findCard(ctx.project.build?.blueprint.components.find((c) => c.ref === ref)?.catalogId), col = (card?.pins ?? []).map((x) => ({ n: x.name, at: p.pin(x.name) })).filter((x): x is { n: string; at: Vec } => !!x.at && Math.abs(x.at[0] - at[0]) < 1 && Math.abs(x.at[1] - at[1]) > 1 && Math.abs(x.at[1] - at[1]) < 3), mid = p.top()[0];
    for (const x of col) d.labels.push({ at: [x.at[0] + (at[0] < mid ? 8 : -8), x.at[1], 2.4], text: x.n.replace(/\.\d+$/, ""), tone: "tick" });
  } else if (ctx.kindOf(ref) === "driver" && pin !== "V+" && !pin.includes("@")) for (const n of DRIVER_SIDE) { const q = p.pin(n === "V+" ? SIDE_VPLUS : n); if (q && Math.abs(q[1] - at[1]) > 1 && Math.abs(q[1] - at[1]) < 3) d.labels.push({ at: [q[0] + (q[0] < p.top()[0] ? 10 : -10), q[1], 4], text: n, tone: "tick" }); }
}

function wireStep(ctx: Ctx, st: State, step: GuideStep): Stage {
  const mine = step.bread!.wires ?? [];
  if (!mine.some((w) => w.from.hole || w.to.hole)) return directStep(ctx, step, mine);
  const d = draft(), g = drawBread(d, ctx, st, { rows: rowsOf(step) });
  const refs = [...new Set(mine.flatMap(loosePins).map(refOf))];
  const placed = new Map<string, ReturnType<typeof put>>();
  const all = [...st.wires, ...mine.map((w) => ({ ...w, step: step.id }))];
  refs.forEach((ref, i) => {
    const target = mine.find((w) => loosePins(w).some((p) => refOf(p) === ref) && (w.from.hole || w.to.hole));
    const side = refs.length > 1 && i > 0 ? (mainSide(all, refs[0]) === "L" ? "R" : "L") : target ? ctx.sideOf(ref) : i ? "R" : "L";
    const m = looseModel(ctx, ref, side), hole = target ? g.hole((target.from.hole ?? target.to.hole)!) : ([0, g.d / 2, 0] as Vec);
    const y = ref === ctx.boardRef ? g.d - m.size[1] : Math.min(Math.max(hole[1] - m.size[1] / 2, -6), Math.max(-6, g.d - m.size[1] + 6));
    placed.set(ref, put(d, `part:${ref}`, m, [side === "L" ? -m.size[0] - 16 : g.w + 16, y, 0]));
  });
  // 키 큰 부품(콘덴서)이 이을 구멍을 가리지 않게 비쳐 보이게 한다
  for (const it of d.items) if (/^part:/.test(it.id) && ctx.kindOf(it.id.slice(5)) === "cap") it.prims = it.prims.map((p) => ({ ...p, opacity: 0.3 }));
  for (const [ref, p] of placed) if (ctx.kindOf(ref) === "servo") d.labels.push({ at: p.front(), text: ctx.nameOf(ref), tone: "part" });
  // 이 부품에 앞서 이은 선은 그대로 보인다
  const shown = new Set<BreadWire>();
  for (const w of st.wires) { const p = loosePins(w)[0], h = w.from.hole ?? w.to.hole; const at = p && placed.get(refOf(p))?.pin(pinName(p)); if (at && h && loosePins(w).length === 1) { shown.add(w); d.ropes.push(outRope(`old:${p}`, at, g.hole(h), hex(w.color))); } }
  // 같은 나사에 먼저 넣은 선: 곁에 끝만 보인다
  const taken = new Set(mine.flatMap(loosePins).filter((p) => ctx.kindOf(refOf(p)) === "jack")), pair = st.wires.filter((w) => !shown.has(w) && loosePins(w).length === 2 && loosePins(w).some((p) => taken.has(p)));
  for (const w of pair) { const p = loosePins(w).find((x) => taken.has(x))!, a = placed.get(refOf(p))?.pin(pinName(p)); if (a) { const far = refOf(loosePins(w).find((x) => x !== p)!), other = looseModel(ctx, far, "R"), spot: Vec = [a[0] - other.size[0] + 14, a[1] - other.size[1] - 16, 0], q = put(d, `part:${far}`, other, spot, { dim: true }).pin(screwPin(ctx, w, loosePins(w).find((x) => x !== p)!)) ?? add(spot, [other.size[0] / 2, other.size[1], 4]); d.ropes.push({ id: `old:${p}:pair`, color: hex(w.color), r: 0.85, pts: [add(a, [-3, -1.6, 0]), add(a, [4, -2.4, 1]), add(a, [8, -8, 5]), add(q, [0, 7, 3]), q] }); d.labels.push({ at: add(a, [8, -9, 6]), text: "먼저 넣은 선", tone: "part" }); } }
  drawWires(d, g, st.wires, shown);
  mine.forEach((w, i) => {
    const at = (e: BreadEnd): Vec | undefined => (e.hole ? g.hole(e.hole) : placed.get(refOf(e.pin!))?.pin(screwPin(ctx, w, e.pin!)));
    const a = at(w.from), b = at(w.to);
    if (!a || !b) return;
    d.ropes.push(w.from.hole && w.to.hole ? holeRope(`new${i}`, a, b, hex(w.color), { fresh: true }) : w.from.hole ? outRope(`new${i}`, b, a, hex(w.color), { fresh: true }) : outRope(`new${i}`, a, b, hex(w.color), { fresh: true }));
    for (const [e, p] of [[w.from, a], [w.to, b]] as Array<[BreadEnd, Vec]>) {
      if (e.hole?.row) rowMark(d, g, e.hole);
      d.marks.push({ at: p, size: e.hole ? [2.6, 2.6, 3] : [6, 3, 4] });
      // 줄 이름표는 그 줄의 반대쪽 칸 위에 둔다: 꽂을 구멍과 줄 번호를 가리지 않는다
      d.labels.push({ at: e.hole ? [g.x(e.hole.side === "R" ? 2 : 10), p[1], g.h + 3] : add(p, [0, 11, 8]), text: e.hole ? holeText(e.hole) : endLabel(ctx, e.pin!), tone: "do" });
      if (e.pin) pinTicks(d, ctx, refOf(e.pin), placed.get(refOf(e.pin))!, pinName(e.pin));
    }
  });
  const loose = refs.length > 0;
  // 가까이: 1번 줄부터 꽂을 줄 아래 몇 줄까지, 그리고 이을 핀 둘레만 화면에 담는다
  const rows = mine.flatMap((w) => [w.from.hole?.row, w.to.hole?.row]).filter((n): n is number => !!n), low = g.y(Math.min(ctx.spec!.rows, Math.max(9, ...rows) + 3));
  const near: Vec[] = [[-7, g.d + 1, g.h], [g.w, g.d + 1, g.h], [-7, low, g.h], [g.w, low, g.h]];
  for (const [ref, p] of placed) { const b = boxOf(d.items.filter((it) => it.id === `part:${ref}`)), trim = ctx.kindOf(ref) === "driver" ? 30 : 0, left = b.c[0] < g.w / 2; const x0 = b.c[0] - b.s[0] / 2 + (left ? trim : 0), x1 = b.c[0] + b.s[0] / 2 - (left ? 0 : trim); for (const x of [x0, x1]) for (const y of [-1, 1]) near.push([x, b.c[1] + (y * b.s[1]) / 2, 3]); near.push(add(p.top(), [0, 0, 6])); }
  if (loose) d.near = near;
  return done(d, "wire", loose ? [0, -0.62, 1] : [-0.25, -0.6, 1], [g.w / 2, g.d / 2, 6], loose ? 62 : 38);
}
/** 보드를 드는 법: USB가 위, 글자가 보이는 면이 나, 핀은 뒤로 나와 있다. 선의 구멍 난 끝을 뒤에서 핀에 끼운다 */
function holdStage(ctx: Ctx, pin: string | undefined, act?: "out" | "in"): Stage {
  const d = draft(), { model } = boardModel(ctx), [w, h] = model.size, z = 30, p = put(d, "part:hold", model, [0, 0, z]), at = (pin && p.pin(pin)) || ([1, h - 4, z] as Vec), usb = p.port("usb"), side = act && at[0] > w / 2 ? 1 : -1, names = Object.values(model.pins);
  const down = (x: number, y: number, id: string, color: string): Prim => ({ id, at: [x, y, z - 5], size: [0.7, 0.7, 9], color }), xs = [Math.min(...names.map((q) => q[0])), Math.max(...names.map((q) => q[0]))];
  d.items.push({ id: "pins", at: [0, 0, 0], prims: xs.flatMap((x, i) => [{ id: `strip-${i}`, at: [x, h / 2, z - 0.8] as Vec, size: [2.4, h * 0.82, 1.8] as Vec, color: DARK }, ...Array.from({ length: 15 }, (_, k) => down(x, h / 2 + (7 - k) * 2.54, `p${i}-${k}`, "#d9b24a"))]) });
  // 구멍 난 끝(암 단자)이 아래에서 올라와 끼워진다
  const plug: Vec = [at[0], at[1], z - 9]; d.items.push({ id: "plug", at: act === "out" ? add(plug, [0, 0, -13]) : plug, from: act === "out" ? plug : add(plug, [0, 0, -13]), prims: [{ id: "shell", at: [0, 0, 0], size: [2.6, 2.6, 12], color: DARK }] });
  d.ropes.push({ id: "lead", color: "#d64545", r: 0.8, fresh: true, pts: [add(plug, [0, 0, -6]), add(plug, [side * 4, -2, -12]), add(plug, [side * 22, -6, -14])] });
  const low = add(plug, [side * 7, -3, -14]), high = add(plug, [side * 7, -3, 0]); d.arrows.push(act === "out" ? { from: high, to: low } : { from: low, to: high });
  // 이미 꽂은 선을 뺐다 꽂는 그림은 그 핀이 있는 쪽에서 보고, 그 핀 하나만 짚는다
  if (act && pin) {
    d.marks.push({ at: add(plug, [0, 0, 1]), size: [5, 5, 14] });
    d.labels.push({ at: add(plug, [side * 8, -6, -8]), text: `'${printedPin(ctx.project, ctx.boardRef!, pin)}' 빨간 선 ${act === "out" ? "빼기" : "다시 끼우기"}`, tone: "do", loose: true }, { at: [w / 2, h * 0.45, z + 6], text: ctx.nameOf(ctx.boardRef!), tone: "part" }, ...(usb ? [{ at: add(usb.at, [0, 6, 5]), text: "USB 단자", tone: "part" as const }] : []));
    d.near = [[side < 0 ? -26 : 0, 0, z - 26], [side < 0 ? w : w + 26, 0, z - 26], [0, h + 6, z + 6], [w, h + 6, z + 6]];
    return done(d, "wire", [side * 0.9, -0.7, 0.35], [w / 2, h / 2, z], 36);
  }
  if (usb) { d.marks.push({ at: usb.at, size: grow(usb.size, 1) }); d.labels.push({ at: add(usb.at, [0, 6, 5]), text: "USB 단자가 위", tone: "do" }); }
  d.labels.push({ at: [w / 2, h * 0.45, z + 6], text: "글자가 보이는 면", tone: "do" }, { at: add(plug, [-8, -6, -4]), text: "아래쪽 핀에 끼우기", tone: "do" }, { at: [w, h * 0.3, z - 6], text: "핀은 아래", tone: "part" });
  d.near = [[-24, 0, z - 22], [w + 10, 0, z - 22], [-24, h + 6, z + 6], [w + 10, h + 6, z + 6]];
  return done(d, "wire", [-0.75, -0.9, 0.42], [w / 2, h / 2, z], 36);
}
/** 꽂을 줄(다섯 구멍)을 띠로 짚는다: 같은 줄이면 어느 구멍이어도 된다 */
const rowMark = (d: Draft, g: ReturnType<typeof breadGeom>, h: BreadHole) => { d.marks.push({ at: [g.x((h.side === "L" ? 0 : 7) + 2), g.y(h.row!), g.h + 0.3], size: [4 * 2.54 + 2.4, 2, 0.6] }); };

/** 부품의 핀에서 부품의 핀으로 바로 가는 선: 빵판은 그리지 않는다 */
function directStep(ctx: Ctx, step: GuideStep, mine: BreadWire[]): Stage {
  const d = draft(), refs = [...new Set(mine.flatMap(loosePins).map(refOf))], placed = new Map<string, ReturnType<typeof put>>();
  const left = looseModel(ctx, refs[0], "L"), right = refs[1] ? looseModel(ctx, refs[1], "R") : null, gap = 46;
  placed.set(refs[0], put(d, `part:${refs[0]}`, left, [0, 0, 0]));
  // 드라이버의 나사 단자는 위쪽 변에 있다: 잭을 그 위 왼쪽에 둔다
  const term = refs[1] && ctx.kindOf(refs[1]) === "driver" && ctx.kindOf(refs[0]) === "jack";
  if (right) placed.set(refs[1], put(d, `part:${refs[1]}`, right, term ? [left.size[0] + 14, -right.size[1] - 6, 0] : [left.size[0] + gap, left.size[1] / 2 - right.size[1] / 2, 0]));
  for (const [ref, p] of placed) d.labels.push({ at: p.front(), text: ctx.nameOf(ref), tone: "part" });
  mine.forEach((w, i) => {
    const [pa, pb] = loosePins(w), a = placed.get(refOf(pa))?.pin(screwPin(ctx, w, pa)), b = placed.get(refOf(pb))?.pin(screwPin(ctx, w, pb)); if (!a || !b) return;
    d.ropes.push(term ? { id: `new${i}`, color: hex(w.color), r: 0.85, fresh: true, pts: [a, add(a, [8, 0, 2]), [b[0], a[1], a[2] + 5], add(b, [0, 8, 2]), b] } : holeRope(`new${i}`, a, b, hex(w.color), { fresh: true, lift: 12 }));
    for (const [pin, at] of [[pa, a], [pb, b]] as Array<[string, Vec]>) { d.marks.push({ at, size: [6, 5, 5] }); const screwed = ctx.kindOf(refOf(pin)) === "driver"; d.labels.push({ at: add(at, screwed ? [14, 26, 0] : [0, 12, 6]), text: `${endLabel(ctx, pin)}${screwed ? " 나사 단자" : ""}`, tone: "do" }); if (screwed && term) d.labels.push({ at: add(at, [/V\+/.test(pin) ? -9 : 9, -4, 0]), text: /V\+/.test(pin) ? "V+" : "GND", tone: "tick" }); if (ctx.kindOf(refOf(pin)) !== "driver") pinTicks(d, ctx, refOf(pin), placed.get(refOf(pin))!, pinName(pin)); }
  });
  const b = boxOf(d.items);
  return done(d, "wire", [0, -0.62, 1], b.c, Math.hypot(...b.s) / 2 + 8);
}

/** 빵판과 보드를 놓고 1번 줄을 정한다 */
function besideStage(ctx: Ctx, st: State, step: GuideStep, what: "all" | "one" | "usb" | "row" = "all"): Stage {
  const d = draft(), g = drawBread(d, ctx, st), ref = step.bread!.beside!, m = looseModel(ctx, ref, "L"), p = put(d, `part:${ref}`, m, [-m.size[0] - 16, g.d - m.size[1], 0]), on = (k: typeof what) => what === "all" ? k !== "row" : what === k;
  d.items.push({ id: "one", at: [g.w / 2, g.d - 1.4, g.h], prims: [{ id: "one", at: [0, 0, 0.1], size: [0.9, 2.4, 0.3], color: "#1c1e22" }] });
  const usb = p.port("usb");
  if (on("one")) { d.marks.push({ at: [g.x(2), g.y(1), g.h + 0.3], size: [4 * 2.54 + 2.6, 2, 0.8] }); d.labels.push({ at: [g.w / 2, g.d + 8, g.h + 4], text: "'1' 적기 · 1번 줄", tone: "do" }); }
  if (on("usb")) { if (usb) d.marks.push({ at: usb.at, size: usb.size }); d.labels.push({ at: usb ? add(usb.at, [0, 9, 4]) : p.top(), text: "USB 단자가 위", tone: "do" }); }
  if (on("row")) { rowMark(d, g, { side: "L", row: 5 } as BreadHole); rowMark(d, g, { side: "R", row: 5 } as BreadHole); d.labels.push({ at: [g.x(2) - 6, g.y(5) + 9, g.h + 3], text: "다섯 구멍이 한 줄", tone: "do" }, { at: [g.x(9) + 4, g.y(5) - 9, g.h + 3], text: "오른쪽은 다른 줄", tone: "do" }); }
  d.labels.push({ at: p.front(), text: ctx.nameOf(ref), tone: "part" }, { at: [g.w / 2, -7, 0], text: "브레드보드", tone: "part" });
  const lines = what === "all" && step.lines && step.lines.length > 1 ? step.lines.map((t) => (/펜/.test(t) ? "one" as const : /USB/.test(t) ? "usb" as const : /다섯/.test(t) ? "row" as const : null)).map((k) => k && besideStage(ctx, st, step, k)) : null;
  return { ...done(d, "place", [0, -0.5, 1], [0, g.d / 2, 4], 60), ...(lines ? { lines } : {}) };
}

/** 서보 플러그를 드라이버의 번호 자리에 꽂는다: 번호가 읽히게 그 자리 둘레만 크게 본다 */
function servoPlugStage(ctx: Ctx, st: State, step: GuideStep): Stage {
  const plug = step.plug as Extract<NonNullable<GuideStep["plug"]>, { kind: "servo" }>;
  return channelCloseup(plug.channel, st.plugs.filter((x) => x.driver === plug.driver), ctx.nameOf(plug.servo));
}
/** 멀티미터: 다이얼의 흰 금이 맞출 그림을 가리키고, 그 옆에 이름표를 붙인다 */
function meterAt(d: Draft, at: Vec, mode: string, k = 1): ReturnType<typeof put> {
  const m = put(d, "meter", partModel("meter"), at), sound = /삐/.test(mode), spot = add(at, [sound ? 29 : 9, 33, 11.6]);
  // 다이얼의 금을 그 그림 쪽으로 돌린다
  const it = d.items.find((x) => x.id === "meter")!; it.prims = it.prims.filter((p) => p.id !== "dial-mark").concat([0, 1, 2, 3].map((i): Prim => ({ id: `dial-${i}`, at: [19 + (sound ? 1 : -1) * (1.5 + i * 1.9), 26 + i * 1.5, 13.7], size: [2.2, 2.2, 0.5], color: "#ffffff" })));
  // 삐 소리는 물결 세 줄, 직류는 줄과 점선
  it.prims.push(...(sound ? [0, 1, 2].map((k): Prim => ({ id: `wave-${k}`, at: [28 + k * 1.8, 33.5, 11.7], size: [0.7, 2 + k * 1.6, 0.4], color: "#ffd24a" })) : [{ id: "dc-a", at: [9, 34.4, 11.7], size: [5, 0.7, 0.4], color: "#ffd24a" } as Prim, ...[-1.8, 0, 1.8].map((x, k): Prim => ({ id: `dc-${k}`, at: [9 + x, 32.8, 11.7], size: [1.1, 0.7, 0.4], color: "#ffd24a" }))]));
  // 옆에 곁들일 때는 작게
  if (k !== 1) { it.prims = it.prims.map((p) => ({ ...p, at: p.at.map((v) => v * k) as Vec, size: p.size.map((v) => v * k) as Vec })); for (const r of [0, 1, 2]) spot[r] = at[r] + (spot[r] - at[r]) * k; }
  d.marks.push({ at: spot, size: [8 * k, 7 * k, 1.5] }); d.labels.push({ at: add(spot, [sound ? 6 : -4, 3, 4]), text: mode, tone: "do" });
  return m;
}
/** 리드 하나: 쇠 끝 · 손잡이 · 멀티미터까지의 선 */
function lead(d: Draft, id: string, tip: Vec, lean: Vec, color: string, to: Vec, via?: Vec) {
  const neck = add(tip, [lean[0] * 0.25, lean[1] * 0.25, lean[2] * 0.25]), hand = add(tip, lean);
  d.ropes.push({ id: `probe-${id}`, color: METAL, r: 0.7, pts: [tip, neck] }, { id: `grip-${id}`, color, r: 2.2, pts: [neck, hand] }, { id: `lead-${id}`, color, r: 0.8, pts: [hand, add(hand, [lean[0] * 0.4, lean[1] * 0.4, 3]), ...(via ? [via] : []), add(to, [0, -8, 0]), to] });
}
const RED = "#d64545", BLACK = "#1c1e22";
/** 어댑터의 둥근 플러그를 전원 잭에 꽂는다. 재는 단계면 줄마다: 꽂기 · 멀티미터로 재기 · 글자로 보기 · 뽑기 */
function dcPlugStage(ctx: Ctx, step: GuideStep): Stage {
  const plug = step.plug as Extract<NonNullable<GuideStep["plug"]>, { kind: "dc" }>;
  const draw = (mode: "plug" | "meter" | "read" | "off"): Stage => {
    const d = draft(), jack = put(d, `part:${plug.jack}`, looseModel(ctx, plug.jack, "L"), [0, 0, 0]), dc = jack.port("dc")!;
    const at = add(dc.at, [-1, 0, 0]), rest = mode === "off" ? add(at, [-18, 0, 0]) : at, psu: Vec = [-92, 26, 0];
    d.items.push({ id: "dc-plug", at: rest, ...(mode === "plug" ? { from: add(at, [-16, 0, 0]) } : mode === "off" ? { from: at } : {}), prims: [{ id: "tip", at: [-3, 0, 0], size: [8, 5.4, 5.4], color: METAL, shape: "cyl", axis: "x" }, { id: "grip", at: [-13, 0, 0], size: [14, 10, 10], color: DARK, shape: "cyl", axis: "x" }] });
    put(d, "adapter", partModel("adapter"), psu);
    d.ropes.push({ id: "dc-cable", color: DARK, r: 1.5, pts: [add(rest, [-20, 0, 0]), add(rest, [-30, 0, -1]), add(psu, [34, -14, 4]), add(psu, [34, 1, 8])] });
    if (mode === "plug") {
      d.marks.push({ at: dc.at, size: grow(dc.size, 2) }); d.labels.push({ at: add(dc.at, [0, -14, 6]), text: "여기에 꽂기", tone: "do" }, { at: add(psu, [30, 20, 34]), text: "전원 어댑터", tone: "part" }, { at: [22, 24, 6], text: "전원 잭", tone: "part" });
    } else if (mode === "off") {
      d.arrows.push({ from: add(at, [-2, -10, 4]), to: add(at, [-20, -10, 4]) }); d.marks.push({ at: add(psu, [30, 20, 14]), size: [48, 44, 32] });
      d.labels.push({ at: add(psu, [30, 20, 34]), text: "콘센트에서 뽑기", tone: "do" }, { at: add(at, [-14, -12, 4]), text: "플러그도 빼기", tone: "do" }, { at: [22, 24, 6], text: "전원 잭", tone: "part" });
    } else if (mode === "read") {
      // 어댑터의 글자: 출력 전압과 가운데가 +인 동그라미 그림
      d.marks.push({ at: add(psu, [30, 20, 28.4]), size: [24, 24, 1] });
      const c = add(psu, [30, 13, 28.5]), ringPts: Vec[] = Array.from({ length: 11 }, (_, k): Vec => [c[0] + 3 * Math.cos((k / 12) * Math.PI * 2 + 0.3), c[1] + 3 * Math.sin((k / 12) * Math.PI * 2 + 0.3), c[2]]);
      d.ropes.push({ id: "sym", color: BLACK, r: 0.35, pts: ringPts }); d.items.push({ id: "sym-dot", at: [0, 0, 0], prims: [{ id: "dot", at: c, size: [2, 2, 0.4], color: BLACK, shape: "cyl" }, { id: "l1", at: add(c, [-6, 0, 0]), size: [5, 0.5, 0.3], color: BLACK }, { id: "l2", at: add(c, [5.4, 0, 0]), size: [5, 0.5, 0.3], color: BLACK }, ...[0, 1, 2].map((k): Prim => ({ id: `txt-${k}`, at: add(psu, [30, 27 - k * 2.6, 28.5]), size: [14 - k * 3, 1, 0.3], color: "#6b727a" }))] });
      d.labels.push({ at: add(psu, [30, 27, 30]), text: `출력(OUTPUT) ${/출력이 ([\d.]+V)/.exec((step.lines ?? []).join(" "))?.[1] ?? "전압"}`, tone: "do" }, { at: c, text: "가운데가 +", tone: "do" });
      d.near = [add(psu, [0, -6, 0]), add(psu, [60, 46, 0]), add(psu, [0, 46, 30]), add(psu, [60, -6, 30])]; d.sideLabels = "R";
      const s = done(d, "power", [0.05, -0.5, 1], add(psu, [30, 20, 20]), 40); return s;
    } else {
      const m = meterAt(d, [62, -30, 0], "직류(V⎓) 20"), pins: Array<[string, number, string, string]> = [["+", 10.5, RED, "빨간 리드 → + 나사"], ["-", 3.5, BLACK, "검은 리드 → − 나사"]];
      pins.forEach(([k, y, color, text], j) => { const tip: Vec = [25, y, 11.6]; lead(d, k, tip, [j ? 6 : 4, j ? -9 : 11, 24], color, [62 + (j ? 27 : 11), -22, 13], [56, -42, 6]); d.marks.push({ at: tip, size: [5, 5, 2] }); d.labels.push({ at: add(tip, [j ? 2 : -6, j ? -22 : 24, j ? 2 : 24]), text, tone: "do" }); });
      d.labels.push({ at: add(m.top(), [0, 18, 0]), text: "멀티미터", tone: "part" }); d.near = [[-24, 40, 0], [104, 40, 0], [-24, -44, 0], [104, -44, 0], [20, 14, 44]];
    }
    const b = boxOf(d.items); return done(d, "power", [0, -0.75, 1], b.c, Math.hypot(...b.s) / 2);
  };
  if (!plug.measure) return draw("plug");
  const lines = [draw("plug"), draw("meter"), draw("read"), draw("off")]; return { ...lines[1], lines };
}

/** 콘덴서: 띠를 찾는 줄은 띠를, 꽂는 줄은 번호를 붙인 두 줄을 크게 보인다 */
function capStage(ctx: Ctx, step: GuideStep): Stage | null {
  const seat = step.bread!.seats!.find((s) => ctx.kindOf(s.ref) === "cap"), minus = seat?.legs.find((l) => /^(-|−|K|NEG|GND)/i.test(l.pin)), plus = seat?.legs.find((l) => l !== minus);
  if (!seat || !step.lines || minus?.hole.row == null || plus?.hole.row == null || minus.hole.side !== plus.hole.side) return null;
  const where = (l: typeof minus) => ({ row: l.hole.row!, side: l.hole.side!, name: (ctx.plan?.homeOf(`${seat.ref}.${l.pin}`) ?? (l === minus ? "− 줄" : "+ 줄")).replace("− 모음 줄", "− 줄") });
  const close = capCloseup(ctx.spec!.rows, ctx.spec!.rails, where(minus), where(plus)); return { ...close, lines: step.lines.map((l) => (/흰 띠를 찾아요/.test(l) ? stripeCloseup() : close)) };
}

function seatStep(ctx: Ctx, st: State, step: GuideStep): Stage {
  const fresh = step.bread!.seats!, d = draft();
  const g = drawBread(d, ctx, { ...st, seats: [...st.seats, ...fresh] }, { fresh });
  drawWires(d, g, st.wires, new Set());
  // 다리를 꽂을 자리가 먼저 보이게, 앞서 꽂은 선은 가늘고 흐리게 물러난다
  if (fresh.some((s) => !s.board)) { d.ropes = d.ropes.map((r) => ({ ...r, r: 0.4, dim: true })); for (const it of d.items) if (/^stub/.test(it.id) || (/^part:/.test(it.id) && !fresh.some((s) => `part:${s.ref}` === it.id))) it.dim = true; }
  for (const s of fresh) {
    if (s.board) {
      const rows = s.rows ?? 7, cols = [...new Set(s.legs.map((l) => l.hole.col!))];
      for (const c of cols) d.marks.push({ at: [g.x(c), (g.y(1) + g.y(rows)) / 2, g.h + 0.5], size: [2.6, (rows - 1) * 2.54 + 2.6, 1.4] });
      d.labels.push({ at: [g.w / 2, g.d + 8, g.h + 8], text: `${ctx.usb} 단자가 바깥쪽`, tone: "do" }, { at: [g.w + 6, g.y(Math.ceil(rows / 2)), g.h + 4], text: `1~${rows}번 줄`, tone: "do" }, { at: [g.w / 2, g.y(Math.min(ctx.spec!.rows, rows + 5)), g.h], text: "가운데 홈", tone: "part" }, { at: [g.w / 2, 2, g.h + 2], text: "브레드보드", tone: "part" });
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
  const d = draft(), bus = step.bread!.bus!, g = drawBread(d, ctx, st, { rows: rowsOf(step) });
  drawWires(d, g, st.wires, new Set());
  (step.bread!.wires ?? []).forEach((w, i) => { const a = g.hole(w.from.hole!), b = g.hole(w.to.hole!); d.ropes.push(holeRope(`new${i}`, a, b, hex(w.color), { fresh: true })); for (const p of [a, b]) d.marks.push({ at: p, size: [2.6, 2.6, 2.4] }); const from = w.from.hole!; if (from.row && !bus.rows.includes(from.row)) d.labels.push({ at: add(a, [6, 6, 5]), text: holeText(from), tone: "do" }); });
  const c0 = bus.side === "L" ? 0 : 7;
  if (bus.rail) d.labels.push({ at: add(g.hole({ rail: bus.rail as never, n: 4 }), [0, 0, 6]), text: bus.name, tone: "do" });
  else { for (const r of bus.rows) d.marks.push({ at: [g.x(c0 + 2), g.y(r), g.h + 0.3], size: [4 * 2.54 + 2.6, 2, 0.8] }); const y = (g.y(bus.rows[0]) + g.y(bus.rows[bus.rows.length - 1])) / 2; d.labels.push({ at: [bus.side === "L" ? -14 : g.w + 14, y, g.h + 2], text: bus.name, tone: "do" }, { at: [bus.side === "L" ? -14 : g.w + 14, y - 8, g.h], text: `${bus.rows.join("·")}번 줄`, tone: "part" }); }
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

/** 보드의 작은 전원 단추 하나만 짚는다. 단추가 없는 보드는 null */
function buttonStage(ctx: Ctx): Stage | null {
  const d = draft(), b = boardOnDesk(d, ctx, { seats: [], wires: [], plugs: [] }), p = b.port("power"); if (!p) return null;
  d.marks.push({ at: p.at, size: p.size }); d.labels.push({ at: add(p.at, [-6, -16, 2]), text: "전원 단추 2초", tone: "do" });
  return done(d, "check", [0.05, -0.9, 1], [b.w / 2, b.d / 2, 6], 45);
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
  d.labels.push({ at: add(b.usb, [b.axis === "x" ? 0 : -16, b.axis === "x" ? 14 : 10, 12]), text: `${name}의 ${ctx.usb} 단자`, tone: "do" }, { at: view === "flash" ? add(at, [50, 40, 34]) : s.top(), text: view === "flash" ? COMPUTER : "USB 충전기", tone: "part" }, { at: add(tail, [14, 4, 6]), text: DATA_CABLE, tone: "part" });
  if (view === "power") { const p = b.port("power"); if (p) { d.marks.push({ at: p.at, size: p.size }); d.labels.push({ at: add(p.at, [-6, -16, 2]), text: "안 켜지면 이 단추 2초", tone: "do" }); } }
  return done(d, view, b.axis === "x" ? [0.05, -0.9, 1] : [0.1, -0.8, 1], [b.w / 2 + 40, b.d / 2, 10], 90);
}

function jackPower(ctx: Ctx, st: State, off = false): Stage {
  const { d, at, g, h } = overview(ctx, st), jack = at.get(ctx.jack!), dc = jack?.port("dc");
  if (!jack || !dc) return usbStage(ctx, st, "power");
  const s = dc.at[0] < g.w / 2 ? -1 : 1, plug = add(dc.at, [s * 1, 0, 0]);
  d.items.push({ id: "dc-plug", at: plug, ...(off ? {} : { from: add(plug, [s * 16, 0, 0]) }), prims: [{ id: "tip", at: [s * 3, 0, 0], size: [8, 5.4, 5.4], color: METAL, shape: "cyl", axis: "x" }, { id: "grip", at: [s * 13, 0, 0], size: [14, 10, 10], color: DARK, shape: "cyl", axis: "x" }] });
  const psu = partModel("adapter"), psuAt: Vec = [dc.at[0] + (s < 0 ? -84 : 24), dc.at[1] - 66, 0]; put(d, "adapter", psu, psuAt);
  d.ropes.push({ id: "dc-cable", color: DARK, r: 1.5, pts: [add(plug, [s * 20, 0, 0]), add(plug, [s * 30, -6, -2]), add(psuAt, [30, 48, 6]), add(psuAt, [30, 39, 8])] });
  if (off) {
    // 콘센트에서 뽑는다: 어댑터의 두 다리 쪽으로 화살표
    d.marks.push({ at: add(psuAt, [30, 20, 14]), size: [48, 44, 32] }); d.arrows.push({ from: add(psuAt, [30, 20, 32]), to: add(psuAt, [30, 20, 62]) });
    d.labels.push({ at: add(psuAt, [30, 20, 34]), text: "어댑터: 콘센트에서 뽑기", tone: "do" }, { at: add(dc.at, [0, 12, 12]), text: "DC 전원 잭", tone: "part" });
    return done(d, "power", [0, -0.6, 1], [g.w / 2, g.d / 2, 6], h);
  }
  d.marks.push({ at: dc.at, size: grow(dc.size, 2) });
  d.labels.push({ at: add(dc.at, [0, 12, 12]), text: "DC 전원 잭", tone: "do" }, { at: add(psuAt, [30, 20, 34]), text: "전원 어댑터", tone: "part" }, { at: [g.w / 2, g.d + 4, 18], text: `${ctx.boardRef ? ctx.nameOf(ctx.boardRef) : "보드"} 불이 켜져요`, tone: "part" });
  return done(d, "power", [0, -0.6, 1], [g.w / 2, g.d / 2, 6], h);
}

const PORT = (c: string | undefined) => (c === "qwiic" ? "연결 케이블 단자(Qwiic)" : "연결 케이블 단자(Grove)");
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
  d.labels.push({ at: [77, -10, 3], text: LINK_CABLE, tone: "part" });
  return done(d, "plug", [0.1, -0.9, 1], [65, 10, 6], 66);
}

// ── 꺼내 놓기 ─────────────────────────────────────────────────────────────

const tidy = (name: string) => name.replace(/\s*[([].*$/, "").trim();
type LayoutGroup = NonNullable<GuideStep["groups"]>[number];
const GROUP_OF: Partial<Record<ModelKind, LayoutGroup>> = { jack: "power", adapter: "power", battery: "power", jumpers: "power", grove: "power", print: "body", screws: "small", washers: "small", tape: "small", band: "body", pad: "body", case: "body", usb: "tools", meter: "tools", screwdriver: "tools", laptop: "tools" };
export const groupOf = (kind: ModelKind): LayoutGroup => GROUP_OF[kind] ?? "parts";
/** 부품 모형이 없는 손 도구: 알아볼 만큼만 */
const HAND_TOOLS: Array<[RegExp, Prim[]]> = (() => { const b = (id: string, at: Vec, size: Vec, color: string): Prim => ({ id, at, size, color }), c = (id: string, at: Vec, size: Vec, color: string, axis?: "x" | "y"): Prim => ({ id, at, size, color, shape: "cyl", ...(axis ? { axis } : {}) }); return [
  [/펜/, [c("pen", [24, 4, 4], [44, 7, 7], "#2f6fb5", "x"), c("tip", [49, 4, 4], [7, 3, 3], DARK, "x")]],
  [/휴대전화|휴대폰/, [b("phone", [15, 28, 2.5], [30, 56, 5], DARK), b("glass", [15, 28, 5.1], [27, 50, 0.3], "#12324a"), c("lens", [7, 52, 5.3], [4, 4, 0.4], METAL)]],
  [/^자$/, [b("ruler", [27, 7, 1], [54, 14, 2], "#f2d265"), ...Array.from({ length: 10 }, (_, i) => b(`mark-${i}`, [4 + i * 5, i % 5 ? 11.4 : 10, 2.1], [0.8, i % 5 ? 4 : 7, 0.3], DARK))]],
  [/종이테이프|이름표/, [c("roll", [17, 17, 7], [34, 34, 14], "#efe3b8"), c("core", [17, 17, 14.2], [20, 20, 0.3], "#8b6d45")]],
  [/니퍼/, [b("grip-a", [14, 5, 3], [28, 6, 6], "#d64545"), b("grip-b", [14, 17, 3], [28, 6, 6], "#d64545"), b("joint", [33, 11, 3], [12, 13, 6], METAL), b("jaw-a", [44, 7.6, 3], [12, 5, 5], METAL), b("jaw-b", [44, 14.4, 3], [12, 5, 5], METAL)]],
  [/가위/, [c("ring-a", [8, 6, 2], [14, 14, 3], "#d64545"), c("in-a", [8, 6, 3.6], [8, 8, 0.4], "#e9e5dd"), c("ring-b", [8, 24, 2], [14, 14, 3], "#d64545"), c("in-b", [8, 24, 3.6], [8, 8, 0.4], "#e9e5dd"), b("blade-a", [34, 13, 2], [40, 4, 2], METAL), b("blade-b", [34, 17.6, 2], [40, 4, 2], METAL)]],
  [/천|수건/, [b("cloth", [20, 16, 2], [40, 32, 4], "#cfe0ea"), b("fold", [20, 21, 5], [38, 20, 2.4], "#dcebf3")]],
  [/^컴퓨터|노트북/, partModel("laptop").prims], [/USB.*케이블/, partModel("usb").prims], [/양면테이프/, partModel("tape").prims], [/충전기/, partModel("adapter").prims]
]; })();
const layoutName = (kind: ModelKind, name: string) => KIND_NAME[kind] ?? (tidy(name).length > 14 ? tidy(name).split(/\s+/).slice(-2).join(" ") : tidy(name));
/** 프로젝트가 쓰는 것 전부: 회로의 부품(보드에 이미 든 것은 뺀다) + 설계도의 살 것 가운데 회로에 없는 종류 */
export function layoutItems(project: P, steps: GuideStep[]): Array<{ key: string; kind: ModelKind; label: string; count: number; /** 나사·와셔의 수(적혀 있을 때) */ pieces?: number; ref?: string }> {
  const ctx = context(project, steps), out: Array<{ key: string; kind: ModelKind; label: string; count: number; /** 나사·와셔의 수(적혀 있을 때) */ pieces?: number; ref?: string }> = [];
  for (const c of project.build?.blueprint.components ?? []) {
    if (c.connection === "builtin") continue;
    const kind = ctx.kindOf(c.ref), same = out.find((x) => x.kind === kind && ["servo", "driver", "breadboard", "resistor", "led", "button", "motor", "cap", "diode"].includes(kind));
    if (same) { same.count++; same.label = `${KIND_NAME[kind] ?? same.label} ${same.count}개`; continue; }
    out.push({ key: c.ref, ref: c.ref, kind, count: 1, label: kind === "board" || kind === "stick" ? ctx.nameOf(c.ref) : layoutName(kind, c.valueOrModel) });
    if (kind === "jack" && /어댑터.*어댑터|\+.*어댑터/.test(c.valueOrModel)) out.push({ key: `${c.ref}:psu`, kind: "adapter", count: 1, label: KIND_NAME.adapter! });
  }
  const has = (k: ModelKind) => out.some((x) => x.kind === k);
  // 산 것과 도구: 설계도의 줄, 처음 한 번 드는 것, 단계가 쓰는 도구
  const extra = [...(project.buildPlan?.modules ?? []).map((m) => m.part), ...(project.buildPlan?.setupItems ?? []).map((m) => m.item), ...steps.flatMap((s) => s.tools).filter((t) => ["meter", "screwdriver"].includes(kindOfPart(t)))];
  const small = fastenersOf(project), piecesOfKind = (k: ModelKind) => { const n = small.filter((x) => x.kind === k).reduce((a, x) => a + (x.count ?? 0), 0); return n ? { pieces: n } : {}; }, jumpers = (project.buildPlan?.modules ?? []).filter((m) => kindOfPart(m.part) === "jumpers").length;
  for (const name of extra) {
    const kind = kindOfPart(name);
    if (kind === "service") { if (/출력|프린트/.test(name) && !has("print")) out.push({ key: name, kind: "print", count: 1, label: "출력물 (오면)" }); continue; }
    if (has(kind) || kind === "module" || kind === "board" || kind === "sensor" || (kind === "stick" && ctx.boardRef)) continue;
    out.push({ key: name, kind, count: 1, label: kind === "jumpers" && jumpers > 1 ? (jumperKinds(project).length > 1 ? `점퍼선 ${jumperKinds(project).join("·")}` : `점퍼선 ${jumpers}종`) : (kind === "screws" || kind === "washers") && small.some((x) => x.kind === kind) ? small.filter((x) => x.kind === kind).map((x) => x.label).join(", ") : KIND_NAME[kind] ?? layoutName(kind, name), ...piecesOfKind(kind) });
  }
  if (steps.some((s) => s.kind === "flash") && !has("usb")) out.push({ key: "usb", kind: "usb", count: 1, label: KIND_NAME.usb! });
  if (ctx.plug && !has("grove")) out.push({ key: "grove", kind: "grove", count: 1, label: KIND_NAME.grove! });
  for (const kind of ["screws", "washers"] as const) if (!has(kind) && small.some((x) => x.kind === kind)) out.push({ key: kind, kind, count: 1, label: small.filter((x) => x.kind === kind).map((x) => x.label).join(", "), ...piecesOfKind(kind) });
  return out.slice(0, 24);
}
type LayoutItem = ReturnType<typeof layoutItems>[number] & { prims?: Prim[] };
function groupItems(project: P, steps: GuideStep[], group?: LayoutGroup): LayoutItem[] {
  const all: LayoutItem[] = layoutItems(project, steps); if (!group) return all;
  const mine = all.filter((x) => groupOf(x.kind) === group); if (group !== "tools") return mine;
  // 단계가 쓰는 도구를 빠짐없이 놓는다
  const tools = steps.find((s) => s.kind === "prepare")?.tools ?? [];
  const kept = mine.filter((x) => x.kind !== "usb" || !tools.some((t) => /USB.*케이블/.test(t)));
  return [...kept, ...tools.filter((t) => !kept.some((x) => x.label === t || (x.kind === "screwdriver" && /드라이버/.test(t)) || (x.kind === "meter" && /멀티미터/.test(t)))).flatMap((t): LayoutItem[] => { const hit = HAND_TOOLS.find(([re]) => re.test(t)); return hit ? [{ key: `tool:${t}`, kind: "module", label: t, count: 1, prims: hit[1] }] : []; })];
}
/** 이 무리에 놓을 것이 있는가 */
export const hasGroup = (project: P, steps: GuideStep[], group: LayoutGroup): boolean => groupItems(project, steps, group).length > 0;
function layoutStage(project: P, steps: GuideStep[], group?: LayoutGroup): Stage | null {
  const items = groupItems(project, steps, group), ctx = context(project, steps);
  if (!items.length) return null;
  const d = draft(), cols = items.length <= 1 ? 1 : items.length <= 4 ? 2 : items.length <= 9 ? 3 : 4, cw = 70, ch = group === "tools" ? 68 : 56;
  items.forEach((it, i) => {
    let m = it.ref && it.ref === ctx.boardRef ? boardModel(ctx).model : it.kind === "breadboard" && ctx.spec ? { ...partModel("breadboard"), ...breadboardModel(ctx.spec.rows > 30 ? 30 : ctx.spec.rows, ctx.spec.rails) } : partModel(it.kind, { ...(it.ref ? { pins: ctx.pinsOf(it.ref) } : {}), ...(it.pieces ? { count: it.pieces } : {}) });
    if (it.prims) { const b = boxOf([{ id: "t", prims: it.prims, at: [0, 0, 0] }]); m = { ...m, ropes: [], prims: it.prims.map((p) => ({ ...p, at: add(p.at, [b.s[0] / 2 - b.c[0], b.s[1] / 2 - b.c[1], 0]) })), size: b.s }; if (/USB.*케이블/.test(it.label)) m = partModel("usb"); }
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

const WORDS: Array<[RegExp, ModelKind[], string]> = [[/쓰다듬|터치|만지/, ["touch"], "쓰다듬기"], [/다가|거리|손을 .*(안으로|가까)/, ["distance"], "손 가까이"], [/화면|표정|눈|숫자|웃/, ["display"], "화면 보기"], [/고개|팔|서보|둘러|손을 흔/, ["servo"], "움직임"], [/떨|진동/, ["vibration"], "떨림"], [/단추|버튼/, ["button"], "누르기"], [/불|LED/, ["led"], "불빛"], [/소리/, ["speaker"], "소리"]];
function checkStage(ctx: Ctx, st: State, step: GuideStep): Stage | null {
  const text = [step.title, step.action, ...(step.lines ?? []), step.doneLook, step.check?.expect ?? ""].join(" ");
  const comps = (ctx.project.build?.blueprint.components ?? []).filter((c) => c.connection !== "builtin");
  // '동작 확인'은 물건이 하는 일 전부를 본다. 다른 확인은 글에 나온 것만 짚는다
  const side = step.id === "check:together" ? undefined : /(왼|오른)(?:손|팔| 팔)/.exec(text)?.[1];
  const hits = WORDS.filter(([re, kinds]) => step.id === "check:together" ? comps.some((c) => kinds.includes(ctx.kindOf(c.ref))) : re.test(text));
  // 차례로 해 보는 단계는 글에 나온 차례대로 번호를 붙인다
  const order = step.id !== "check:together" && /차례|순서/.test(text) && hits.length > 1;
  if (order) hits.sort((a, b) => text.search(a[0]) - text.search(b[0]));
  const hot = hits.map((h, i): typeof h => (order ? [h[0], h[1], `${"①②③④⑤⑥⑦⑧"[i]} ${h[2]}`] : h)).flatMap(([, kinds, word]) => comps.filter((c) => kinds.includes(ctx.kindOf(c.ref)) && (kinds[0] !== "servo" || !side || !comps.some((x) => ctx.kindOf(x.ref) === "servo" && ctx.nameOf(x.ref).includes(side)) || ctx.nameOf(c.ref).includes(side))).slice(0, kinds[0] === "servo" && !side ? 1 : 2).map((c) => ({ ref: c.ref, word })));
  const say = (name: string, word: string) => (/^[①-⑧]/.test(word) ? `${word[0]} ${name}: ${word.slice(2)}` : `${name}: ${word}`);
  if (ctx.plan && (st.seats.length || st.wires.length)) {
    const { d, at, g, h } = overview(ctx, st);
    for (const x of hot) { const p = at.get(x.ref); if (!p) continue; const it = d.items.find((i) => i.id === `part:${x.ref}`)!, b = boxOf([it]); d.marks.push({ at: b.c, size: grow(b.s, 2) }); d.labels.push({ at: [b.c[0], b.c[1] + b.s[1] / 2 + 8, 0], text: say(side && ctx.kindOf(x.ref) === "servo" ? ctx.nameOf(x.ref) : KIND_NAME[ctx.kindOf(x.ref)] ?? ctx.nameOf(x.ref), x.word), tone: "do" }); }
    for (const r of d.ropes) if (/^w\d/.test(r.id)) r.r = 0.55;
    const brd = ctx.boardRef ? at.get(ctx.boardRef) : undefined;
    if (brd) d.labels.push({ at: brd.front(), text: ctx.nameOf(ctx.boardRef!), tone: "part" });
    else d.labels.push({ at: [g.w / 2, g.d + 4, 16], text: ctx.boardRef ? ctx.nameOf(ctx.boardRef) : "보드", tone: "part" });
    return done(d, "check", [0, -0.6, 1], [g.w / 2, g.d / 2, 6], h);
  }
  if (!ctx.boardRef) return null;
  const others = comps.filter((c) => c.ref !== ctx.boardRef).map((c) => c.ref);
  if (ctx.plug) {
    const { d, parts } = plugScene(ctx, others); for (const it of d.items) delete it.from;
    for (const x of hot) { const p = parts.get(x.ref); if (!p) continue; const b = boxOf(d.items.filter((i) => i.id === `part:${x.ref}`)); d.marks.push({ at: b.c, size: grow(b.s, 2) }); d.labels.push({ at: [b.c[0], b.c[1] + 14, b.s[2] + 8], text: say(ctx.nameOf(x.ref), x.word), tone: "do" }); }
    const hub = parts.get(ctx.boardRef)!, a = hub.port("a"), sc = hub.port("screen");
    if (sc) { d.marks.push({ at: sc.at, size: sc.size }); d.labels.push({ at: add(sc.at, [-4, 18, 4]), text: "화면 보기", tone: "do" }); }
    if (a && /(?<!전원 )단추|버튼/.test(text)) { d.marks.push({ at: a.at, size: grow(a.size, 1) }); d.labels.push({ at: add(a.at, [0, -18, 2]), text: "단추 A", tone: "do" }); }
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

/** 두 리드를 대는 두 자리. 줄이 여럿이면 줄마다: 맞대어 소리 듣기 · 한 쌍씩 짚기 · 눈으로 보기 */
function probeStage(ctx: Ctx, st: State, step: GuideStep): Stage | null {
  const probes = step.check?.probes ?? []; if (!ctx.plan || !probes.length) return null;
  const meter = step.check!.how === "continuity" || step.check!.how === "voltage", mode = step.check!.how === "voltage" ? "직류(V⎓) 20" : "삐 소리 모드";
  const spot = (p: GuidePin): BreadHole | null => ctx.plan!.spot(`${p.ref}.${p.pin}`), rows = ctx.spec!.rows;
  const pair = (x: (typeof probes)[number]): Stage | null => {
    const d = draft(), g = drawBread(d, ctx, st); drawWires(d, g, st.wires, new Set());
    for (const it of d.items) if (/^part:/.test(it.id)) it.prims = it.prims.map((p) => ({ ...p, opacity: 0.3 }));
    const ends = [x.a, x.b].map((p) => ({ p, h: spot(p) })); if (ends.some((e) => !e.h)) return null;
    const m = meter ? meterAt(d, [g.w + 8, g.d - 40, 0], mode, 0.6) : null;
    ends.forEach(({ p, h }, j) => {
      const at = g.hole(h!); if (h!.row) rowMark(d, g, h!); d.marks.push({ at, size: [3, 3, 3] });
      if (m) lead(d, String(j), at, [j ? 3 : 9, j ? -13 : 9, 24], j ? BLACK : RED, [g.w + 8 + (j ? 27 : 11) * 0.6, g.d - 35, 7], [g.w + 4, g.d - 48, 5]);
      d.labels.push({ at: meter ? [-20, at[1] + (j ? -4 : 4), 3] : add(at, [h!.side === "R" ? 18 : -18, 0, 3]), text: meter ? `${j ? "검정" : "빨강"}: ${holeText(h!)}` : `${ctx.plan!.homeOf(`${p.ref}.${p.pin}`) ?? p.label}: ${holeText(h!)}`, tone: "do" });
    });
    const low = g.y(Math.min(rows, 11)); d.near = [[-34, low, 0], [g.w, low, 0], [-34, g.d + 2, 0], ...(m ? [[g.w + 33, g.d, 0], [g.w + 33, g.d - 50, 0]] as Vec[] : [])];
    return done(d, "probe", [0, -0.6, 1], [g.w / 2, g.d / 2, 10], 44);
  };
  const pairs = probes.map(pair); if (!pairs[0]) return null;
  if (step.lines?.length !== probes.length + 2) return pairs[0];
  const touch = draft(), m0 = meterAt(touch, [0, 0, 0], mode), tip: Vec = [-26, 34, 4];
  lead(touch, "0", tip, [-10, 14, 18], RED, [11, 8, 13], [-30, 0, 4]); lead(touch, "1", add(tip, [0.8, -0.6, 0]), [-8, -16, 18], BLACK, [27, 8, 13], [-18, -14, 4]);
  touch.marks.push({ at: tip, size: [5, 5, 5] }); touch.labels.push({ at: add(tip, [0, 4, 6]), text: "맞대면 '삐'", tone: "do" }, { at: m0.front(), text: "멀티미터", tone: "part" });
  touch.near = [[-46, -12, 0], [44, -12, 0], [-46, 66, 0], [44, 66, 0], [-40, 50, 26]];
  const look = draft(), g = drawBread(look, ctx, st); drawWires(look, g, st.wires, new Set());
  const seen = new Set<string>(), named: Array<{ side: "L" | "R"; row: number; text: string }> = [];
  for (const p of probes.flatMap((x) => [x.a, x.b])) {
    const h = spot(p), home = ctx.plan.homeOf(`${p.ref}.${p.pin}`) ?? p.label; if (!h?.row || seen.has(home)) continue; seen.add(home);
    const bus = st.bus?.find((x) => x.name === home && x.rows.includes(h.row!)), list = bus?.rows ?? [h.row]; for (const row of list) rowMark(look, g, { ...h, row });
    const mid = list.reduce((a, b) => a + b, 0) / list.length; named.push({ side: h.side ?? "L", row: mid, text: `${home}: ${list.join("·")}번 줄` });
  }
  // 이름표는 줄 번호 차례대로 위에서 아래로, 서로 겹치지 않을 만큼 띄운다
  let lowest = 1e9; for (const x of named.sort((a, b) => a.row - b.row)) { const y = Math.min(g.y(x.row) + 4, lowest - 10); lowest = y; look.labels.push({ at: [x.side === "R" ? g.w + 18 : -20, y, g.h], text: x.text, tone: "do" }); }
  look.near = [[-36, g.y(Math.min(rows, 12)), 0], [g.w, g.y(Math.min(rows, 12)), 0], [-36, g.d + 2, 0], [g.w, g.d + 2, 0]];
  return { ...pairs[0], lines: [done(touch, "probe", [0, -0.55, 1], [0, 28, 6], 50), ...pairs, done(look, "probe", [-0.15, -0.5, 1], [g.w / 2, g.d / 2, 6], 40)] };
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
    d.items.push({ id: `f:${f.name}`, at: [0, 0, 0], prims: [{ id: "f", at: [...f.position] as Vec, size: s, color: f.kind === "screen" ? "#101418" : DARK }, ...(f.kind === "screen" && flatY ? [-1, 1].map((x): Prim => ({ id: `eye${x}`, at: [f.position[0] + x * f.size[0] * 0.22, f.position[1] + frontOf(form), f.position[2]], size: [f.size[0] * 0.14, 0.6, f.size[1] * 0.4], color: "#7fe3ff" })) : [])] });
    const plug = f.kind === "port" && /전원|충전|USB-?C|DC/i.test(f.name) && !/랜|카드/.test(f.name);
    if (mode === "tryout" ? f.kind !== "port" || plug : plug) { d.marks.push({ at: [...f.position] as Vec, size: grow(s, 2) }); d.labels.push({ at: add([...f.position] as Vec, flatY && f.facing === "back" ? [b.s[0] / 2 + 8, 0, 0] : [0, -8, 0]), text: plug ? `${f.name}: 전원 꽂기${mode === "tryout" && (f.facing === "back" || f.facing === "bottom") ? " (뒤쪽)" : ""}` : f.name, tone: "do" }); }
  }
  d.labels.push({ at: [b.c[0], b.c[1], b.c[2] + b.s[2] / 2 + 10], text: mode === "tryout" ? "쓸 자리에 두고 써 봐요" : "아직 덮지 않은 모습", tone: "part" });
  d.sideLabels = true;
  return { ...done(d, mode === "tryout" ? "tryout" : "check", mode === "tryout" ? [-0.45, frontOf(form), 0.35] : [0.7, 0.9, 0.7], b.c, Math.hypot(...b.s) / 2 + 12), form: true };
}

/** 책상 회로를 몸 안으로: 무엇을 빼고(out) 무엇을 다시 꽂는지(in)를 다 이은 회로 위에 짚는다 */
function moveStage(ctx: Ctx, st: State, step: GuideStep, only?: string[], tag = false): Stage | null {
  if (!ctx.spec || !st.wires.length) return null;
  if (step.move === "out" && step.lines && !only) { const all = step.parts.map((p) => p.ref), servos = all.filter((r) => ctx.kindOf(r) === "servo"), rest = all.filter((r) => !servos.includes(r)), whole = moveStage(ctx, st, step, all); return whole && { ...whole, lines: step.lines.map((t) => (/테이프/.test(t) ? moveStage(ctx, st, step, servos, true) : /서보 플러그/.test(t) ? moveStage(ctx, st, step, servos) : /선만 빼요/.test(t) ? moveStage(ctx, st, step, rest) : /사진/.test(t) ? moveStage(ctx, st, step, []) : null)) }; }
  const { d, g, h } = overview(ctx, st), refs = new Set(only ?? step.parts.map((p) => p.ref));
  const chan = (ref: string) => { const x = st.plugs.find((p) => p.servo === ref); return x ? `: ${x.channel}번` : ""; };
  for (const it of d.items) { const ref = /^part:(.*)$/.exec(it.id)?.[1]; if (!ref || !refs.has(ref)) continue; const b = boxOf([it]); d.marks.push({ at: b.c, size: grow(b.s, 2) }); d.labels.push({ at: [b.c[0], b.c[1] + b.s[1] / 2 + 6, 0], text: step.move === "out" && !tag ? `${ctx.nameOf(ref)} 빼기` : `${ctx.nameOf(ref)}${chan(ref)}`, tone: "do" }); }
  return done(d, step.move === "out" ? "place" : "check", step.move === "out" ? [0.25, -0.7, 1] : [-0.2, -0.6, 1], [g.w / 2, g.d / 2, 6], h);
}

/** 완성품 안에 든 부품: 상자 크기 안에 알아볼 표시를 넣는다 */
export function innerPrims(kind: ModelKind, s: Vec, at: Vec, opacity?: number): Prim[] {
  const o = opacity != null ? { opacity } : {};
  const body = (color: string, size: Vec = s): Prim => ({ id: "body", at, size, color, ...o });
  const top = (color: string, w: number, d: number, dz = 0.3): Prim => ({ id: `top-${color}`, at: [at[0], at[1], at[2] + s[2] / 2 + dz], size: [w, d, 0.5], color, ...o });
  if (kind === "servo") { const long = s[0] >= s[1] ? 0 : 1, core = [...s] as Vec, ear = [...s] as Vec; core[long] = s[long] * 0.72; const tall = s[2] >= Math.min(s[0], s[1]) * 1.4; ear[2] = 2.4; if (!tall) { ear[2] = s[2]; ear[1 - long] = 2.4; } return [body("#3d78c2", core), { id: "ears", at: tall ? [at[0], at[1], at[2] + s[2] * 0.2] : at, size: ear, color: "#2c5f9e", ...o }, { id: "horn", at: [at[0], at[1], at[2] + s[2] / 2 + 1.5], size: [16, 4, 1.6], color: "#f4f4f1", ...o }]; }
  if (kind === "breadboard") return [body("#f4f4f1"), top("#c9c3b6", 2.6, s[1])];
  if (kind === "driver") { const long = s[0] >= s[1]; return [body("#1f4f8f"), { id: "pins", at: [at[0] - (long ? 0 : s[0] * 0.3), at[1] - (long ? s[1] * 0.3 : 0), at[2] + s[2] / 2 + 2], size: long ? [s[0] * 0.8, s[1] * 0.25, 4] : [s[0] * 0.25, s[1] * 0.8, 4], color: "#e0b024", ...o }, { id: "term", at: [at[0] + (long ? 0 : s[0] * 0.3), at[1] + (long ? s[1] * 0.3 : 0), at[2] + s[2] / 2 + 3], size: long ? [11, 7, 6] : [7, 11, 6], color: "#2f9e5b", ...o }]; }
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
/** 차는 그림은 모두 한쪽에서 본다: 보는 쪽이 바뀌면 진동 모터가 자리를 옮긴 것처럼 보인다 */
const BAND_X = 46, TOP = 66, WORN_DIR: Vec = [-0.3, -1, 0.9];
/** unit: 진동 모터 같은 딸린 부품을 언제 붙이는지. none = 아직 없다, now = 이번 줄에서 붙인다, on = 이미 붙어 있다. close: 단추·화면을 가까이 */
function wornStage(ctx: Ctx, step: GuideStep, use: boolean, o: { unit?: "none" | "now" | "on"; close?: boolean } = {}): Stage {
  const d = draft(); arm(d);
  const text = [step.title, step.action, ...(step.lines ?? [])].join(" "), text2 = `${text} ${step.doneLook}`;
  d.items.push({ id: "band", at: [0, 0, 0], prims: [{ id: "band", at: [BAND_X, 0, 36], size: [54, 68, 68], color: "#26282c", shape: "cyl", axis: "x" }, { id: "edge", at: [BAND_X, 0, 36], size: [50, 69, 69], color: "#3a3d44", shape: "cyl", axis: "x" }] });
  // 화면이 위, 충전 단자가 팔꿈치 쪽(왼쪽)
  const stick = mirror(boardModel(ctx).model), at: Vec = [BAND_X - stick.size[0] / 2, -stick.size[1] / 2, TOP + 3];
  const b = put(d, "device", stick, at, use || o.unit === "now" ? {} : { from: [0, 0, 38] });
  const unitRef = (ctx.project.build?.blueprint.components ?? []).find((c) => c.connection !== "builtin" && c.ref !== ctx.boardRef)?.ref;
  if (unitRef) { const loose = o.unit === "none", m = mirror(partModel(ctx.kindOf(unitRef))), p = put(d, "unit", m, loose ? [BAND_X - m.size[0] / 2 - 6, -stick.size[1] / 2 - m.size[1] - 34, 4] : [BAND_X - m.size[0] / 2, -stick.size[1] / 2 - m.size[1] - 5, TOP - 9], use || loose || o.unit === "on" ? {} : { from: [0, 0, 38] });
    // 보드와 이은 연결 케이블: 두 단자가 같은 쪽(팔꿈치 쪽)을 보므로 옆으로 한 번 돌아 들어간다
    const pa = b.port("plug"), pb = p.port("plug");
    if (pa && pb) { ["#e0b024", "#f4f4f1", "#d64545", "#2a2c30"].forEach((color, i) => { const y = (i - 1.5) * 1.7, out2 = 16 + i * 1.6; d.ropes.push({ id: `worn-cable-${i}`, color, r: 0.8, pts: [[pa.at[0], pa.at[1] + y, pa.at[2]], [pa.at[0] - out2 * 0.8, pa.at[1] + y * 0.6, pa.at[2] - 1], [Math.min(pa.at[0], pb.at[0]) - out2, (pa.at[1] + pb.at[1]) / 2, (pa.at[2] + pb.at[2]) / 2 + 1], [pb.at[0] - out2 * 0.6, pb.at[1] - y * 0.6, pb.at[2]], [pb.at[0], pb.at[1] - y, pb.at[2]]] }); }); d.labels.push({ at: [Math.min(pa.at[0], pb.at[0]) - 22, (pa.at[1] + pb.at[1]) / 2 - 6, pb.at[2] - 6], text: LINK_CABLE, tone: "part" }); } d.labels.push({ at: add(p.top(), [6, -24, -14]), text: loose ? `${ctx.nameOf(unitRef)}: 아직 안 붙여요` : use && /떨/.test(text2) ? `${ctx.nameOf(unitRef)}: 떨림` : ctx.nameOf(unitRef), tone: step.kind === "tryout" && /떨리는지/.test(text) ? "do" : "part" }); if (step.kind === "tryout" && /떨리는지/.test(text)) d.marks.push({ at: add(p.top(), [0, 0, -m.size[2] / 2]), size: grow(m.size, 2) }); }
  const usb = b.port("usb")!, screen = b.port("screen"), a = b.port("a");
  d.labels.push({ at: [-70, 0, 74], text: "팔꿈치 쪽", tone: "part" }, { at: [168, 0, 66], text: "손 쪽", tone: "part" });
  if (use) {
    if (a && /(?<!전원 )단추|버튼/.test(text)) { d.marks.push({ at: a.at, size: grow(a.size, 1) }); d.labels.push({ at: add(a.at, [-2, 0, 9]), text: /길게/.test(text) ? "단추 A를 길게" : "단추 A", tone: "do" }); }
    if (screen) { d.marks.push({ at: screen.at, size: screen.size }); d.labels.push({ at: add(screen.at, [6, 0, 9]), text: "화면 보기", tone: "do" }); }
    if (/굽|펴/.test(text)) { d.ropes.push({ id: "bend", color: "#e2562d", r: 1.8, pts: [[190, 60, 60], [170, 62, 110], [120, 62, 146], [60, 62, 160]] }); d.arrows.push({ from: [84, 62, 156], to: [52, 62, 161] }); d.labels.push({ at: [140, 62, 150], text: "굽혔다 펴기", tone: "do" }); }
  } else if (o.unit === "now") {
    d.arrows.push({ from: [BAND_X, -34, TOP + 50], to: [BAND_X, -30, TOP + 20] });
  } else {
    d.marks.push({ at: usb.at, size: grow(usb.size, 2) }); d.labels.push({ at: add(usb.at, [-40, 0, 4]), text: "USB-C 단자는 팔꿈치 쪽", tone: "do" }, { at: [BAND_X + 14, 6, TOP + 22], text: "화면이 위로", tone: "do" }, { at: [BAND_X + 18, -33, 34], text: "벨크로 밴드", tone: "part", loose: true });
    d.arrows.push({ from: [BAND_X, 0, TOP + 62], to: [BAND_X, 0, TOP + 24] });
  }
  if (o.close) { d.labels = d.labels.filter((l) => !/쪽$/.test(l.text)); return { ...done(d, "worn", WORN_DIR, [BAND_X, -6, TOP + 6], 48), near: [[BAND_X - 40, -46, TOP - 10], [BAND_X + 36, 16, TOP + 34]] }; }
  // 붙이는 자리를 크게: 팔 전체가 아니라 밴드 둘레만 화면에 담는다
  if (!use) return { ...done(d, "worn", WORN_DIR, [BAND_X, 0, 60], 90), near: [[BAND_X - 74, o.unit === "none" ? -76 : -44, o.unit === "none" ? 4 : 14], [BAND_X + 66, 40, TOP + (o.unit === "now" || o.unit === "on" ? 34 : 66)]] };
  // 차고 쓰는 그림: 이미 이은 케이블의 이름은 빼고, 굽히는 화살표가 없으면 장치 둘레를 크게 담는다
  d.labels = d.labels.filter((l) => l.text !== LINK_CABLE);
  if (!/굽|펴/.test(text)) { d.labels = d.labels.filter((l) => !/쪽$/.test(l.text)); return { ...done(d, "worn", WORN_DIR, [BAND_X, 0, 60], 90), near: [[BAND_X - 74, -44, 14], [BAND_X + 66, 40, TOP + 34]] }; }
  return done(d, "worn", WORN_DIR, [30, 0, 50], 120);
}
/** 뒷면에 벨크로 패드: 대 보기와 붙이기는 다른 그림이다 */
function padStage(ctx: Ctx, step: GuideStep, fit: boolean, wait?: string): Stage {
  const d = draft(), refs = [ctx.boardRef!, ...(ctx.project.build?.blueprint.components ?? []).filter((c) => c.connection !== "builtin" && c.ref !== ctx.boardRef).map((c) => c.ref)].slice(0, 2);
  let x = 0; const plugs: Vec[] = [];
  refs.forEach((ref, i) => {
    const m = ref === ctx.boardRef ? boardModel(ctx).model : partModel(ctx.kindOf(ref)), [w, dd, h] = m.size;
    // 뒷면이 위로 오게 뒤집어 놓는다
    const flipped: Model = { ...m, ropes: [], prims: [...m.prims.map((p) => ({ ...p, at: [p.at[0], dd - p.at[1], h - p.at[2]] as Vec })), { id: "back", at: [w / 2, dd / 2, h + 0.1], size: [w - 3, dd - 3, 0.2], color: "#c9793a" }] };
    put(d, `part:${ref}`, flipped, [x, 0, 2]); const plug = m.ports.plug?.at; if (plug) plugs.push([x + plug[0], dd - plug[1], 2 + h - plug[2]]);
    const pw = w - 2, pd = dd - 2, at: Vec = [x + 1, 1, h + 2.4], pad: Prim[] = [{ id: "hook", at: [pw / 2, pd / 2, 0.8], size: [pw, pd, 1.6], color: DARK }, ...(fit ? [{ id: "liner", at: [pw / 2, pd / 2, -0.3], size: [pw, pd, 0.6], color: "#f0ead8" } as Prim] : Array.from({ length: 5 }, (_, k): Prim => ({ id: `rib-${k}`, at: [pw / 2, ((k + 0.5) * pd) / 5, 1.8], size: [pw - 2, 1.2, 0.5], color: "#55585e" })))];
    if (fit) { d.items.push({ id: `pad:${i}`, at: add(at, [0, 0, 11]), from: add(at, [0, 0, 24]), prims: pad }); d.marks.push({ at: [x + w / 2, dd / 2, h + 2.3], size: [w, dd, 0.8] }); }
    else if (wait) d.items.push({ id: `pad:${i}`, at, prims: pad });
    else { d.items.push({ id: `pad:${i}`, at, from: add(at, [0, 0, 26]), prims: pad }); d.arrows.push({ from: [x + w / 2, dd / 2, h + 34], to: [x + w / 2, dd / 2, h + 8] }); }
    d.labels.push({ at: [x + w / 2, -9, 2], text: `${ctx.nameOf(ref)} 뒷면`, tone: "part" });
    x += w + 26;
  });
  // 연결 케이블은 이미 꽂혀 있다: 그리지 않으면 뽑아야 하는 줄 안다
  if (ctx.plug && plugs.length === 2) { const [a, b] = plugs; ["#e0b024", "#f4f4f1", "#d64545", "#2a2c30"].forEach((color, i) => { const o = (i - 1.5) * 1.7, mid = (a[0] + b[0]) / 2; d.ropes.push({ id: `pad-cable-${i}`, color, r: 0.8, pts: [[a[0], a[1] + o, a[2]], [a[0] + 7, a[1] + o, a[2]], [mid, 44 + o, 3], [b[0] + 13 + o, 44, 3], [b[0] + 9, b[1] - o, b[2]], [b[0], b[1] - o, b[2]]] }); }); d.labels.push({ at: [(a[0] + b[0]) / 2, 46, 3], text: `${LINK_CABLE}: 꽂은 채로`, tone: "part" }); }
  if (fit) {
    // 벌어진 가위: 두 날이 엇갈리고 끝에 고리가 달린다
    const at = (a: number, b: number): Vec => [x + 6 + a, b, 3], ring = (cx: number, cy: number): Vec[] => Array.from({ length: 13 }, (_, k): Vec => at(cx + 7 * Math.cos((k * Math.PI) / 6), cy + 7 * Math.sin((k * Math.PI) / 6)));
    d.ropes.push({ id: "blade-a", color: METAL, r: 1.5, pts: [at(0, 4), at(18, 11), at(28, 16)] }, { id: "blade-b", color: METAL, r: 1.5, pts: [at(0, 20), at(18, 13), at(28, 8)] }, { id: "ring-a", color: "#2f6fb5", r: 1.9, pts: ring(35, 20) }, { id: "ring-b", color: "#2f6fb5", r: 1.9, pts: ring(35, 4) });
    d.labels.push({ at: [22, 30, 40], text: "종이를 떼지 않고 대 봐요", tone: "do" }, { at: [x + 14, 36, 6], text: "가위로 사방 1mm 작게", tone: "do" }); }
  else if (wait) d.labels.push({ at: [22, 30, 42], text: `${wait} 그대로 두기`, tone: "do" });
  else d.labels.push({ at: [22, 30, 42], text: "종이를 떼고 30초 눌러요", tone: "do" }, { at: [x + 2, 30, 20], text: "까슬한 면이 바깥", tone: "part" });
  return done(d, "body", fit ? [0.35, -0.9, 0.9] : [-0.45, -1, 0.75], [x / 2, 12, 12], 60);
}

// ── 보드 뒷면의 전지 자리 ─────────────────────────────────────────────────

type Pole = "plus" | "minus";
const POLE: Record<Pole, { text: string; color: string; wire: string }> = { plus: { text: "BAT+", color: RED, wire: "빨간 선" }, minus: { text: "BAT−", color: BLACK, wire: "검은 선" } };
/** 보드를 옆으로 넘겨 뒷면이 위로 온 모습(USB 단자는 그대로 위). 앞면 그림과 좌우가 바뀐다 */
function flippedBoard(d: Draft, ctx: Ctx) {
  const { model: m } = boardModel(ctx), [w, dd, h] = m.size, pads = cardOf(ctx, ctx.boardRef!)!.backPads!;
  const at = ([x, y]: [number, number], z = h): Vec => [w - x, dd - y, z], [pw, ph] = pads.sizeMm, minus = at(pads.minus), plus = at(pads.plus), GOLD = "#d9b24a", INK = "#f4f4f1";
  const prims: Prim[] = [...m.prims.map((p) => ({ ...p, at: [w - p.at[0], p.at[1], h - p.at[2]] as Vec })),
    ...(pads.near ?? []).map((p, i): Prim => ({ id: `near-${i}`, at: at(p, h + 0.05), size: [1.6, 1.6, 0.1], color: GOLD, shape: "cyl" })),
    ...[minus, plus].map((p, i): Prim => ({ id: `bat-${i ? "plus" : "minus"}`, at: add(p, [0, 0, 0.1]), size: [pw, ph, 0.2], color: GOLD })),
    // 기판에 적힌 − 와 +
    { id: "silk-minus", at: add(minus, [0, 1.3, 0.05]), size: [1.1, 0.3, 0.1], color: INK }, { id: "silk-plus-a", at: add(plus, [0, -1.4, 0.05]), size: [1.1, 0.3, 0.1], color: INK }, { id: "silk-plus-b", at: add(plus, [0, -1.4, 0.05]), size: [0.3, 1.1, 0.1], color: INK }];
  d.items.push({ id: "part:board-back", at: [0, 0, 0], prims });
  d.labels.push({ at: [w * 0.3, 1, h], text: `${ctx.nameOf(ctx.boardRef!)} 뒷면`, tone: "part" }, { at: [w / 2, dd + 1, h], text: "USB 단자", tone: "part" });
  return { w, dd, h, pole: { minus, plus } as Record<Pole, Vec>, pinAt: (n: string): Vec | undefined => { const p = m.pins[n]; return p && [w - p[0], p[1], h]; } };
}
/** 전지의 선을 뒷면의 BAT+ · BAT−에 잇는다. now: 이번에 잇는 선, before: 앞 단계에서 이은 선 */
function backPadStage(ctx: Ctx, now: Pole[], before: Set<Pole>): Stage {
  const d = draft(), b = flippedBoard(d, ctx), x = b.w + 13, y = b.pole.plus[1] - 17.6, cell = put(d, "part:cell", mirror(partModel("battery")), [x, y, 0]);
  for (const k of ["minus", "plus"] as const) {
    const pad = b.pole[k], p = POLE[k], up = k === "minus" ? 1 : -1, fresh = now.includes(k), out: Vec = [x, y + 17 + up * 4, 4];
    if (fresh || before.has(k)) d.ropes.push({ id: `cell-${k}`, color: p.color, r: 0.5, pts: [out, [x - 5, out[1] + up * 0.6, 6.5], [b.w + 1.5, pad[1] + up * 1.4, b.h + 3], [pad[0] + 1.6, pad[1], b.h + 0.9], [pad[0] - 0.5, pad[1], b.h + 0.5]], ...(fresh ? { fresh: true } : {}) });
    if (fresh) d.marks.push({ at: add(pad, [0, 0, 0.3]), size: [3.1, 1.6, 0.8] });
    // 이름표는 점 위에 뜬다: −는 위, +는 아래에 두어 이름표의 순서가 자리의 순서와 같게 한다
    d.labels.push({ at: add(pad, [-1.3, k === "minus" ? 1.8 : -6.4, 0.6]), text: fresh ? `${p.text} ← ${p.wire}` : p.text, tone: fresh ? "do" : "part" });
  }
  d.labels.push({ at: [x + 6, cell.top()[1], 7], text: "전지", tone: "part" });
  d.near = [[-9, -2, 0], [x + 9, -2, 0], [-9, b.dd + 5, b.h], [x + 9, b.dd + 5, b.h]];
  return done(d, "wire", [0, -0.3, 1], [b.w / 2, b.dd / 2, b.h], 16);
}
/** 뒷면의 전지 자리와 다른 핀에 멀티미터 리드를 댄다 */
function backProbeStage(ctx: Ctx, probe: { a: GuidePin; b: GuidePin }, mode: string): Stage | null {
  const d = draft(), b = flippedBoard(d, ctx), card = cardOf(ctx, ctx.boardRef!);
  const ends = [probe.a, probe.b].map((p) => { const pole = p.ref === ctx.boardRef ? backPadOf(card, p.pin) : null; return { at: pole ? b.pole[pole] : p.ref === ctx.boardRef ? b.pinAt(p.pin) : undefined, text: pole ? POLE[pole].text : p.label }; });
  if (ends.some((e) => !e.at)) return null;
  const m = meterAt(d, [b.w + 14, -12, 0], mode, 0.6);
  ends.forEach((e, j) => { lead(d, String(j), add(e.at!, [0, 0, 0.6]), j ? [-9, 1, 14] : [4, -8, 16], j ? BLACK : RED, [b.w + 14 + (j ? 27 : 11) * 0.6, -7, 7], j ? [-4, -15, 5] : [b.w + 8, -16, 5]); d.marks.push({ at: add(e.at!, [0, 0, 0.3]), size: [2.8, 1.8, 0.8] }); d.labels.push({ at: add(e.at!, [-2, 0, 1]), text: `${j ? "검정" : "빨강"}: ${e.text}`, tone: "do" }); });
  d.labels.push({ at: m.front(), text: "멀티미터", tone: "part" }); d.near = [[-14, -16, 0], [b.w + 40, -16, 0], [-14, b.dd + 6, 0], [b.w + 40, b.dd + 6, 0], [b.w / 2, b.dd, 20]];
  return done(d, "probe", [0, -0.5, 1], [b.w / 2, b.dd / 2, b.h], 40);
}
/** 전지를 만지기 전에 USB 선을 뽑는다 */
function unplugStage(ctx: Ctx): Stage {
  const d = draft(), b = boardOnDesk(d, ctx, { seats: [], wires: [], plugs: [] }), away: Vec = b.axis === "x" ? [16, 0, 0] : [0, 16, 0], home = add(b.usb, b.axis === "x" ? [0.5, 0, 0] : [0, 1.5, 0]);
  d.items.push({ id: "usb-plug", prims: usbPlug(b.axis), at: add(home, away), from: home }); d.arrows.push({ from: add(home, [-7, 0, 4]), to: add(add(home, away), [-7, 0, 4]) });
  d.labels.push({ at: add(add(home, away), [6, 4, 3]), text: "USB 뽑기", tone: "do" }, { at: [b.w / 2, -5, 2], text: ctx.nameOf(ctx.boardRef!), tone: "part" });
  return done(d, "power", [0.1, -0.8, 1], [b.w / 2, b.d / 2, 4], 34);
}
/** 전지의 두 선을 멀티미터로 잰다 */
function cellMeterStage(): Stage {
  const d = draft(), cell = put(d, "part:cell", partModel("battery"), [0, 0, 0]), m = meterAt(d, [84, -24, 0], "직류(V⎓) 20");
  (["plus", "minus"] as const).forEach((k, j) => { const tip: Vec = [66, j ? 6 : 28, 3]; d.ropes.push({ id: `cell-${k}`, color: POLE[k].color, r: 0.8, pts: [[50, j ? 13 : 21, 3], [58, j ? 9 : 25, 4], tip] }); lead(d, k, tip, [6, j ? -10 : 12, 22], POLE[k].color, [84 + (j ? 27 : 11), -16, 13], [78, -34, 6]); d.marks.push({ at: tip, size: [4, 4, 4] }); d.labels.push({ at: add(tip, [-4, j ? -16 : 18, 4]), text: j ? "검은 리드 → 검은 선" : "빨간 리드 → 빨간 선", tone: "do" }); });
  d.labels.push({ at: [22, 17, 7], text: "전지", tone: "part" }, { at: add(m.top(), [0, 18, 0]), text: "멀티미터", tone: "part" });
  const b = boxOf(d.items); return done(d, "probe", [0, -0.75, 1], b.c, Math.hypot(...b.s) / 2);
}
/** 전지 자리가 뒷면인 보드: 그 자리를 만지는 단계(또는 줄)는 보드를 뒤집어 보인다. 줄에 그림이 없으면 null(예전 그림 그대로) */
function batteryStages(ctx: Ctx, step: GuideStep, joined: Set<Pole>): { all?: Stage; lines?: Array<Stage | null> } | null {
  const card = ctx.boardRef ? cardOf(ctx, ctx.boardRef) : null; if (!card?.backPads) return null;
  const pole = (p: GuidePin) => (p.ref === ctx.boardRef ? backPadOf(card, p.pin) : null);
  const now = [...new Set(step.connections.map((c) => pole(c.from) ?? pole(c.to)).filter((x): x is Pole => !!x))];
  if (now.length) {
    const stage = backPadStage(ctx, now, new Set(joined)); now.forEach((k) => joined.add(k));
    const lines = step.lines?.map((l) => (/BAT[+−]/.test(l) ? stage : /USB를 뽑/.test(l) ? unplugStage(ctx) : /리드는 전지 빨간 선/.test(l) ? cellMeterStage() : null));
    // 다른 선도 함께 잇는 단계는 전지 줄에서만 뒤집는다
    return { ...(step.connections.every((c) => pole(c.from) || pole(c.to)) ? { all: stage } : {}), ...(lines ? { lines } : {}) };
  }
  const probes = step.check?.probes ?? [], hit = probes.find((x) => pole(x.a) || pole(x.b)); if (!hit) return null;
  const stage = backProbeStage(ctx, hit, step.check!.how === "voltage" ? "직류(V⎓) 20" : "삐 소리 모드"); if (!stage) return null;
  return probes.length === 1 ? { all: stage } : step.lines ? { lines: step.lines.map((l) => (/BAT[+−]/.test(l) ? stage : null)) } : null;
}

/** 줄마다 하는 일이 다른 단계의 그림: 첫 줄에서 아직 붙이지 않은 것을 붙어 있는 모습으로 보이지 않는다. 한 장이면 되는 단계는 null */
const nearest = (marks: Stage["marks"], at: Vec) => [...marks].sort((a, b) => Math.hypot(a.at[0] - at[0], a.at[1] - at[1]) - Math.hypot(b.at[0] - at[0], b.at[1] - at[1]))[0];
function lineStages(ctx: Ctx, step: GuideStep, stage: Stage, use: boolean): Stage[] | null {
  const lines = step.lines; if (!lines || lines.length < 2) return null;
  if (stage.view === "worn" && !use) {
    const names = (ctx.project.build?.blueprint.components ?? []).filter((c) => c.connection !== "builtin" && c.ref !== ctx.boardRef).map((c) => ctx.nameOf(c.ref)), at = lines.findIndex((l) => names.some((n) => l.includes(n)));
    return at <= 0 ? null : lines.map((_, i) => wornStage(ctx, step, false, { unit: i < at ? "none" : i === at ? "now" : "on" }));
  }
  if (stage.view === "worn" && lines.some((l) => /단추|버튼/.test(l))) return lines.map((l) => (/전원 단추/.test(l) ? buttonStage(ctx) : null) ?? wornStage(ctx, { ...step, title: "", action: l, lines: [l] }, true, /(?<!전원 )단추|버튼/.test(l) ? { close: true } : {}));
  // 끼우는 보드의 동작 확인: 줄마다 그 줄에서 볼 것 하나만 짚는다. 볼 것이 없는 줄은 이름만 적는다
  if (stage.view === "check" && ctx.plug) {
    const words = [{ hit: /화면|숫자/, label: /^화면 보기$/ }, { hit: /떨|진동/, label: /: 떨림$/ }], known = stage.labels.filter((l) => l.tone === "do" && words.some((w) => w.label.test(l.text)));
    if (known.length < 2 || known.length !== stage.labels.filter((l) => l.tone === "do").length || known.length !== stage.marks.length) return null;
    return lines.map((line) => {
      if (/전원 단추/.test(line)) return buttonStage(ctx) ?? stage;
      const on = (text: string) => words.some((w) => w.label.test(text) && w.hit.test(line)), lit = known.filter((l) => on(l.text));
      const marks = stage.marks.filter((m) => lit.some((l) => nearest(stage.marks, l.at) === m));
      return { ...stage, marks, labels: stage.labels.map((l) => (l.tone !== "do" || lit.includes(l) ? l : { ...l, tone: "part" as const, text: l.text.replace(/ 보기$|: 떨림$/, "") })) };
    });
  }
  if (lines.some((l) => waitOf(l)) && /패드/.test(`${step.title} ${lines.join(" ")}`)) return lines.map((l) => { const w = waitOf(l); return w ? padStage(ctx, step, false, w.label) : stage; });
  return null;
}

const UNPLUG_LINE = /^먼저 어댑터를 콘센트에서 뽑아요/;
// ── 단계마다 ──────────────────────────────────────────────────────────────

/** 만들기 단계 전부의 도형 장면. 그릴 것이 없는 단계는 빠진다(부르는 쪽이 예전 그림을 쓴다) */
export function wireStages(project: P, steps: GuideStep[], o: { wearable: boolean }, lined: Record<string, Array<Stage | null>> = {}): Record<string, Stage> {
  const out: Record<string, Stage> = {};
  if (!project.build?.blueprint.components.length) return out;
  const ctx = context(project, steps), st: State = { seats: [], wires: [], plugs: [] }, joined = new Set<Pole>();
  const forearm = o.wearable && FOREARM.test(JSON.stringify([project.productForm?.shape.map((s) => s.name), project.productForm?.summary, project.housing?.regions.map((r) => [r.name, r.role]), project.concepts?.map((c) => c.title), steps.map((s) => [s.action, s.lines])]));
  const solderless = !!ctx.plan || ctx.plug;
  const feedPin = steps.find((s) => s.usbFeed?.way === "apart")?.usbFeed?.pin.split(".").slice(1).join(".");
  for (const step of steps) {
    // 따라 하기 카드가 있는 단계는 카드가 그림 자리다
    if (step.role || step.howto || step.views?.length) continue;
    const text = [step.title, step.action, ...(step.lines ?? [])].join(" ");
    let stage: Stage | null = null; const b = step.bread;
    // 한 단계를 못 그려도 다른 단계의 그림은 그대로 둔다. 꽂은 것(st)은 못 그린 단계의 것도 이어서 센다
    try {
    // 전지 극성 확인: 전지에서 나온 두 선에 멀티미터 리드를 대는 모습. USB를 뽑는 줄은 뽑는 그림이다
    if (!b && step.id.startsWith("check:polarity") && step.check?.how === "voltage") { out[step.id] = cellMeterStage(); if (step.lines && ctx.boardRef) lined[step.id] = step.lines.map((l) => (/USB를 뽑/.test(l) ? unplugStage(ctx) : out[step.id])); continue; }
    const cell = b ? null : batteryStages(ctx, step, joined);
    if (cell) { if (cell.all) out[step.id] = cell.all; if (cell.lines) lined[step.id] = cell.lines; if (cell.all || !ctx.plan) continue; }
    if (step.plug?.kind === "servo") { stage = servoPlugStage(ctx, st, step); }
    else if (step.plug?.kind === "dc") stage = dcPlugStage(ctx, step);
    else if (step.horn) stage = hornStage(step, () => (ctx.jack && ctx.plan ? jackPower(ctx, st) : null));
    else if (step.move) stage = moveStage(ctx, st, step);
    else if (b?.beside) stage = besideStage(ctx, st, step);
    else if (b?.bus) stage = busStep(ctx, st, step);
    else if (b?.seats?.length) stage = capStage(ctx, step) ?? seatStep(ctx, st, step);
    else if (b?.wires?.length) { stage = wireStep(ctx, st, step); 
      // 보드를 드는 법, 모듈의 글자를 찾는 줄은 제 그림이 있다
      const pins = b.wires.flatMap(loosePins), own = pins.find((x) => refOf(x) === ctx.boardRef), chip = pins.find((x) => HEADER.has(ctx.kindOf(refOf(x)))), base = stage;
      const each = (step.lines ?? []).map((l) => (/글자가 보이게 들어요/.test(l) && ctx.boardRef ? holdStage(ctx, own && pinName(own)) : /^[^.]*적힌 글자 '/.test(l) && chip ? letterStage(ctx, refOf(chip), pinName(chip)) : null));
      if (each.some(Boolean)) stage = { ...base, lines: each.map((x) => x ?? base) }; }
    // 줄 없이 핀에서 핀으로 잇는 단계: 두 부품을 나란히 그리고 양쪽 핀을 짚는다
    else if (step.kind === "wire" && !ctx.plug && breadboardOf(project) && step.connections.length) stage = directStep(ctx, step, step.connections.map((c) => ({ from: { pin: `${c.from.ref}.${c.from.pin}` }, to: { pin: `${c.to.ref}.${c.to.pin}` }, color: c.color })));
    else if (step.kind === "prepare") { const each = solderless && step.groups ? step.groups.map((g) => (g === "body" ? piecesStage(project) : null) ?? layoutStage(project, steps, g) ?? layoutStage(project, steps)) : null; stage = solderless ? (each ? each[0] && { ...each[0], lines: each } : layoutStage(project, steps)) : null; }
    else if (step.kind === "flash") stage = ctx.boardRef ? usbStage(ctx, st, "flash") : null;
    else if (o.wearable && /패드/.test(text) && /뒷면/.test(text) && ctx.boardRef) stage = padStage(ctx, step, /대 보|대 봐|떼지 않/.test(text) && !/눌러/.test(text));
    else if (forearm && (step.kind === "tryout" || (step.atBody && step.kind === "check"))) stage = wornStage(ctx, step, true);
    else if (forearm && step.phase === "body" && /밴드|스트랩|차고|감고/.test(text)) stage = wornStage(ctx, step, false);
    else if (forearm && step.kind === "place" && !step.connections.length && !step.parts.length) stage = wornStage(ctx, step, true);
    else if (step.id === "check:before-close") stage = productStage(ctx, "inside");
    else if (step.kind === "tryout") stage = o.wearable ? null : productStage(ctx, "tryout") ?? checkStage(ctx, st, step);
    else if (step.check?.how === "power_on") stage = solderless ? (ctx.jack && ctx.plan ? jackPower(ctx, st) : usbStage(ctx, st, "power")) : null;
    else if (step.kind === "check" && step.check?.probes.length) stage = probeStage(ctx, st, step);
    else if (step.kind === "check" && step.phase !== "body") stage = checkStage(ctx, st, step);
    else if (step.kind === "place" && step.connections.length && ctx.plug) stage = plugStep(ctx, step);
    else if (step.kind === "place" && !step.connections.length && !step.parts.length && step.phase !== "body") stage = checkStage(ctx, st, step);
    // 손대기 전에 어댑터를 뽑는 줄: 뽑는 그림
    if (stage && step.lines && ctx.jack && ctx.plan && UNPLUG_LINE.test(step.lines[0])) { const at = stage; stage = { ...at, lines: [jackPower(ctx, st, true), ...step.lines.slice(1).map((_, i) => at.lines?.[i + 1] ?? at)] }; }
    // 줄마다 하는 일이 다른 단계는 줄마다 그린다
    if (stage && !stage.lines && step.lines?.length && ctx.jack && ctx.plan) {
      if (step.kind === "flash" && /어댑터/.test(step.lines[0])) stage = { ...stage, lines: step.lines.map((l, i) => (feedPin && /빨간 선을 빼 둬요/.test(l) ? holdStage(ctx, feedPin, "out") : i ? stage : jackPower(ctx, st, !/꽂은 채/.test(step.lines![0])))) };
      else if (step.id === "check:together") stage = { ...stage, lines: step.lines.map((line) => (feedPin && /빼 둔 빨간 선/.test(line) ? holdStage(ctx, feedPin, "in") : /꽂아요\.$/.test(line) ? jackPower(ctx, st) : checkStage(ctx, st, { ...step, id: "check:line", title: "", action: line, lines: undefined, doneLook: "", check: undefined }))) };
    }
    } catch (e) { stage = null; console.error(`단계 그림: ${step.id}`, e); }
    if (b?.bus) st.bus = [...(st.bus ?? []), b.bus];
    if (b?.seats) st.seats.push(...b.seats);
    if (b?.wires) st.wires.push(...b.wires.map((w) => ({ ...w, step: step.id })));
    // 꽂은 서보도 다 이은 모습(확인·전원)에 드라이버와 함께 보인다
    if (step.plug?.kind === "servo") { st.plugs.push(step.plug); const p = servoPlugs(project).get(step.plug.servo); if (p) for (const [k, color] of [["sig", "orange"], ["plus", "red"], ["gnd", "black"]] as const) if (p.pins[k]) st.wires.push({ from: { pin: p.pins[k]! }, to: { pin: p.to.sig }, color, step: step.id }); }
    if (stage) { out[step.id] = stage; try { const each = stage.lines ? null : lineStages(ctx, step, stage, step.phase !== "body"); if (each) lined[step.id] = each; } catch (e) { console.error(`줄 그림: ${step.id}`, e); } }
  }
  return out;
}
