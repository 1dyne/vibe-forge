import { findCard } from "../parts/catalog";
import { resolvePin } from "../parts/rules";
import { boardCatalogId, boardIdByName } from "../firmware-shared";
import type { CircuitComponent, CircuitNet, LocalProject } from "../project-types";
import type { BreadEnd, BreadHole, BreadSeat, BreadWire, GuidePin, WireColor } from "./types";

// 브레드보드(빵판)에 무엇을 어느 줄에 꽂는지.
//
// 빵판의 한 줄(가운데 홈의 한쪽)은 구멍 다섯 개가 안에서 이어져 있다. 그래서
//  - 핀이 양쪽으로 나온 보드는 가운데 홈을 가로질러 꽂고,
//  - 보드가 덮지 않은 구멍만 선을 꽂는 데 쓸 수 있으며(XIAO 옆에는 2~3개),
//  - 한 곳에 모일 선이 그보다 많으면 줄 여러 개를 짧은 선으로 이어 '모음 줄'을 만들거나 전원 레일을 쓴다.
// 이 파일은 회로 기록에서 그 자리를 정한다. 계산만 한다. 줄 번호는 보드의 USB 단자 쪽 끝이 1번이다.
//
// 근거: 구멍 간격 2.54mm, 가운데 홈을 사이에 둔 두 구멍의 거리 7.62mm(세 칸). 170구멍 = 17줄, 레일 없음.
// 400구멍 = 30줄 + 양쪽 레일, 830구멍 = 63줄 + 양쪽 레일(흔한 규격).

export type BreadSpec = { name: string; ref?: string; holes: number; rows: number; rails: boolean };
type P = Pick<LocalProject, "build"> & Partial<Pick<LocalProject, "buildPlan" | "assembly">>;

export const BREADBOARD = /브레드\s?보드|빵판|bread\s?board/i;
const SETS = /점퍼|세트.*선|선.*세트|전원 모듈|용 전선/;
/** 이름에서 구멍 수를 읽는다. 적히지 않은 '미니'는 170, 나머지는 400으로 본다 */
export function breadSpecOf(name: string, ref?: string): BreadSpec {
  const n = Number(/(\d{3,4})\s*(?:홀|구멍|핀|포인트|hole|point|tie)/i.exec(name)?.[1] ?? 0) || (/미니|mini/i.test(name) ? 170 : /풀|full/i.test(name) ? 830 : 400);
  const holes = n <= 200 ? 170 : n <= 500 ? 400 : 830;
  return { name, ...(ref ? { ref } : {}), holes, rows: holes === 170 ? 17 : holes === 400 ? 30 : 63, rails: holes !== 170 };
}
/** 설계에 이름으로 적힌 빵판. 회로의 부품 → 설계도의 살 것 순서로 찾는다. 이름이 없으면 null */
export function breadboardOf(project: P): BreadSpec | null {
  const c = project.build?.blueprint.components.find((x) => BREADBOARD.test(x.valueOrModel) && !SETS.test(x.valueOrModel));
  if (c) return breadSpecOf(c.valueOrModel, c.ref);
  const m = project.buildPlan?.connection?.method === "breadboard" ? project.buildPlan?.modules?.find((x) => BREADBOARD.test(x.part) && !SETS.test(x.part)) : undefined;
  return m ? breadSpecOf(m.part) : null;
}

/** 다리 둘을 빵판에 바로 꽂는 부품 */
const LEGGED = /콘덴서|커패시터|capacitor|\d\s?[uµnp]F\b|다이오드|diode|\b1N\d{4}|쇼트키|schottky|저항|resistor|\d\s?[kKM]?Ω|\bled\b(?!.*(스트립|strip|줄|모듈))|엘이디/i;
const isLegged = (c: CircuitComponent, pins: number) => pins === 2 && LEGGED.test(`${c.valueOrModel} ${c.type}`) && !/모듈|module|드라이버/i.test(c.valueOrModel);

const COL = 2.54;
/** 칸 번호: 왼쪽 0~4, 홈, 오른쪽 7~11 */
const LEFT = [0, 1, 2, 3, 4], RIGHT = [7, 8, 9, 10, 11];

export type Bus = { net: string; kind: CircuitNet["kind"]; name: string; side: "L" | "R"; rows: number[]; rail?: "L+" | "L-" | "R+" | "R-"; links: BreadWire[] };
export type BreadPlan = {
  spec: BreadSpec;
  /** 빵판에 꽂는 부품과 다리가 들어갈 구멍 */
  seats: BreadSeat[];
  buses: Bus[];
  /** 자리가 모자라 계획을 세우지 못한 까닭. 없으면 다 들어간다 */
  short?: string;
  wire: (from: GuidePin, to: GuidePin, color: WireColor) => BreadWire[];
  /** 이 갈래가 모이는 줄의 이름 */
  homeName: (net: string) => string | null;
  /** 이 핀이 닿는 줄의 이름과 구멍(멀티미터를 댈 자리) */
  homeOf: (anchor: string) => string | null;
  spot: (anchor: string) => BreadHole | null;
};

export const holeText = (h: BreadHole): string => (h.rail ? `${h.rail[0] === "L" ? "왼쪽" : "오른쪽"} ${h.rail[1] === "+" ? "+ 레일" : "− 레일"}` : `${h.side === "L" ? "왼쪽" : "오른쪽"} ${h.row}번 줄`);

/** 보드의 핀이 놓이는 줄. 핀 자리를 모르거나 옆에 남는 구멍이 없으면 null (빵판 옆에 둔다) */
function seatBoard(c: CircuitComponent, catalogId: string | undefined, spec: BreadSpec, nets: CircuitNet[]): { holes: Map<string, { side: "L" | "R"; row: number; col: number }>; rows: number; cols: [number, number]; canon: (pin: string) => string | null } | null {
  const card = findCard(c.catalogId ?? catalogId);
  if (!card || card.type !== "board") return null;
  const pins = card.pins.filter((p) => p.xMm != null && p.yMm != null);
  if (pins.length < 8) return null;
  const xs = [...new Set(pins.map((p) => Math.round(p.xMm! * 2) / 2))].sort((a, b) => a - b);
  const lo = xs[0], hi = xs[xs.length - 1];
  if (pins.some((p) => Math.min(Math.abs(p.xMm! - lo), Math.abs(p.xMm! - hi)) > 1)) return null;
  const span = Math.round((hi - lo) / COL);
  // 양쪽에 빈 구멍이 하나 이상 남는 자리를 고른다
  const spots = LEFT.filter((x) => x >= 1 && RIGHT.includes(x + span) && x + span <= 10);
  if (!spots.length) return null;
  // 어느 쪽에 구멍을 더 남길지: 모음 줄을 덜 만들어도 되는 자리를 고른다
  const crowded = (x: number) => nets.filter((n) => { const own = n.members.find((m) => m.startsWith(`${c.ref}.`)); const p = own && resolvePin(card, own.slice(c.ref.length + 1)); if (!p || p.xMm == null) return false; return n.members.filter((m) => !m.startsWith(`${c.ref}.`)).length > (Math.abs(p.xMm - lo) <= 1 ? x : 11 - x - span); }).length;
  const left = [...spots].sort((a, b) => crowded(a) - crowded(b))[0];
  // 긴 보드는 USB가 아래(큰 y)에 있는 그림이 많다: DevKit의 VIN·3V3이 USB 쪽이다
  const flip = /devkit/i.test(card.id);
  const y0 = flip ? Math.max(...pins.map((p) => p.yMm!)) : Math.min(...pins.map((p) => p.yMm!));
  const holes = new Map<string, { side: "L" | "R"; row: number; col: number }>();
  let rows = 0;
  for (const p of pins) { const row = Math.round(Math.abs(p.yMm! - y0) / COL) + 1; rows = Math.max(rows, row); const isLeft = Math.abs(p.xMm! - lo) <= 1; if (!holes.has(p.name)) holes.set(p.name, { side: isLeft ? "L" : "R", row, col: isLeft ? left : left + span }); }
  if (rows + 1 > spec.rows) return null;
  return { holes, rows, cols: [left, left + span], canon: (pin) => { const r = resolvePin(card, pin)?.name ?? pin; return holes.has(r) ? r : null; } };
}

/** 회로 기록 → 빵판의 자리. 빵판이 설계에 없으면 null */
export function breadPlan(project: P, given?: BreadSpec): BreadPlan | null {
  const spec = given ?? breadboardOf(project);
  const blueprint = project.build?.blueprint;
  if (!spec || !blueprint) return null;
  const comps = blueprint.components.filter((c) => c.ref !== spec.ref && c.connection !== "builtin" && !BREADBOARD.test(c.valueOrModel));
  const by = new Map(comps.map((c) => [c.ref, c]));
  const nets = blueprint.nets.map((n) => ({ ...n, members: n.members.filter((m) => by.has(m.split(".")[0])) })).filter((n) => n.members.length > 1);
  const refOf = (m: string) => m.split(".")[0], pinOf = (m: string) => m.slice(refOf(m).length + 1);
  const netOf = (m: string) => nets.find((n) => n.members.includes(m));
  const boards = comps.filter((c) => c.type === "board" || findCard(c.catalogId)?.type === "board");
  const board = boards.length === 1 ? boards[0] : undefined;
  const seat = board ? seatBoard(board, board.catalogId ?? boardIdByName(board.valueOrModel) ?? boardCatalogId(project), spec, nets) : null;
  const pinHole = new Map<string, BreadHole>();
  const used = new Set<string>();
  const key = (side: string, row: number, col: number) => `${side}${row}:${col}`;
  const seats: BreadSeat[] = [];
  if (board && seat) {
    // 보드가 덮은 구멍은 쓸 수 없다
    for (let row = 1; row <= seat.rows; row++) for (const col of [...LEFT, ...RIGHT]) if (col >= seat.cols[0] && col <= seat.cols[1]) used.add(key(col < 6 ? "L" : "R", row, col));
    const legs = [...seat.holes].map(([pin, h]) => ({ pin, label: pin, hole: { side: h.side, row: h.row, col: h.col } as BreadHole }));
    seats.push({ ref: board.ref, legs, rows: seat.rows, board: true });
    for (const n of nets) for (const m of n.members) if (refOf(m) === board.ref) { const c = seat.canon(pinOf(m)); if (c) { const h = seat.holes.get(c)!; pinHole.set(m, { side: h.side, row: h.row, col: h.col }); } }
  }
  const freeIn = (side: "L" | "R", row: number) => (side === "L" ? LEFT : [...RIGHT].reverse()).filter((c) => !used.has(key(side, row, c)));
  const legged = comps.filter((c) => isLegged(c, new Set(nets.flatMap((n) => n.members.filter((m) => refOf(m) === c.ref))).size));
  const isLeg = (m: string) => legged.some((c) => c.ref === refOf(m));

  // 모음 줄이 필요한 갈래
  let nextL = (seat?.rows ?? 0) + 2, nextR = nextL, short: string | undefined;
  const buses: Bus[] = [];
  const need = nets.map((n) => {
    const own = n.members.find((m) => pinHole.has(m)), h = own ? pinHole.get(own)! : null;
    const ends = n.members.filter((m) => m !== own && !(refOf(m) === board?.ref && pinHole.has(m))).length;
    const room = h && !h.rail ? freeIn(h.side!, h.row!).length : 0;
    const bus = own ? ends > room : n.members.length > 2 || n.members.every(isLeg);
    return { n, own, ends, bus };
  }).filter((x) => x.bus).sort((a, b) => (a.n.kind === "power" ? 0 : a.n.kind === "ground" ? 1 : 2) - (b.n.kind === "power" ? 0 : b.n.kind === "ground" ? 1 : 2) || b.ends - a.ends);
  let railPower = 0;
  let plusNamed = false;
  for (const { n, own, ends } of need) {
    const total = ends + (own ? 1 : 0);
    const label = own ? pinOf(own) : n.name;
    const name = n.kind === "ground" ? "− 모음 줄" : n.kind === "power" && !plusNamed ? "+ 모음 줄" : `${label} 모음 줄`;
    if (n.kind === "power") plusNamed = true;
    const rail = spec.rails ? (n.kind === "ground" ? "L-" as const : n.kind === "power" && railPower < 2 ? (railPower++ === 0 ? "L+" as const : "R+" as const) : undefined) : undefined;
    const bus: Bus = { net: n.name, kind: n.kind, name: rail ? holeText({ rail, n: 0 }) : name, side: "L", rows: [], links: [], ...(rail ? { rail } : {}) };
    if (!rail) {
      const k = Math.max(1, Math.ceil((total - 2) / 3));
      if (nextL + k - 1 <= spec.rows) { bus.rows = Array.from({ length: k }, (_, i) => nextL + i); nextL += k; }
      else if (nextR + k - 1 <= spec.rows) { bus.side = "R"; bus.rows = Array.from({ length: k }, (_, i) => nextR + i); nextR += k; }
      else { short = `${name}에 모일 선이 ${total}개라 남은 줄이 모자라요.`; continue; }
    }
    buses.push(bus);
  }
  const busOf = (net: string) => buses.find((b) => b.net === net);

  // 다리 둘인 부품: 모음 줄에 닿는 다리는 그 줄에, 아니면 홈 건너편의 빈 줄에
  const takenRows = (side: "L" | "R", row: number) => buses.some((b) => !b.rail && b.side === side && b.rows.includes(row)) || (seat ? row <= seat.rows : false) || [...pinHole.values()].some((h) => !h.rail && h.side === side && h.row === row);
  const take = (side: "L" | "R", row: number, inner = false): BreadHole | null => { const f = freeIn(side, row); const col = inner ? f[f.length - 1] : f[0]; if (col == null) return null; used.add(key(side, row, col)); return { side, row, col }; };
  for (const c of legged) {
    const members = nets.flatMap((n) => n.members.filter((m) => refOf(m) === c.ref));
    const [a, b] = members, ba = busOf(netOf(a)!.name), bb = busOf(netOf(b)!.name);
    const put = (m: string, h: BreadHole | null) => { if (h) pinHole.set(m, h); else short = `${c.valueOrModel}을(를) 꽂을 줄이 모자라요.`; };
    const rowBus = (x: Bus | undefined) => (x && !x.rail ? x : undefined);
    if (rowBus(ba) && rowBus(bb) && ba!.side === bb!.side) {
      // 두 모음 줄의 가까운 끝끼리
      let best: [number, number] = [ba!.rows[0], bb!.rows[0]];
      for (const x of ba!.rows) for (const y of bb!.rows) if (Math.abs(Math.abs(x - y) - 2) < Math.abs(Math.abs(best[0] - best[1]) - 2)) best = [x, y];
      put(a, take(ba!.side, best[0])); put(b, take(bb!.side, best[1]));
    } else if (rowBus(ba) || rowBus(bb)) {
      const on = rowBus(ba) ? a : b, off = on === a ? b : a, bus = (rowBus(ba) ?? rowBus(bb))!, other = bus.side === "L" ? "R" as const : "L" as const;
      const row = bus.rows.find((r) => !takenRows(other, r)) ?? bus.rows[0];
      put(on, take(bus.side, row, true)); put(off, takenRows(other, row) ? null : take(other, row, true));
    } else {
      let row = Math.max(nextL, nextR);
      while (row <= spec.rows && (takenRows("L", row) || takenRows("R", row))) row++;
      if (row > spec.rows) { short = `${c.valueOrModel}을(를) 꽂을 줄이 모자라요.`; continue; }
      put(a, take("L", row, true)); put(b, take("R", row, true)); nextL = nextR = row + 1;
    }
    seats.push({ ref: c.ref, legs: members.filter((m) => pinHole.has(m)).map((m) => ({ pin: pinOf(m), label: pinOf(m), hole: pinHole.get(m)! })) });
  }

  // 줄끼리 잇는 짧은 선과, 보드의 핀 줄에서 모음 줄로 가는 선
  let railN = 0;
  const holeOn = (bus: Bus): BreadHole | null => { if (bus.rail) return { rail: bus.rail, n: railN++ % 20 }; for (const r of bus.rows) { const h = take(bus.side, r); if (h) return h; } return null; };
  for (const bus of buses) {
    const color: WireColor = bus.kind === "power" ? "red" : bus.kind === "ground" ? "black" : "yellow";
    for (let i = 1; i < bus.rows.length; i++) { const x = take(bus.side, bus.rows[i - 1]), y = take(bus.side, bus.rows[i]); if (x && y) bus.links.push({ from: { hole: x }, to: { hole: y }, color }); }
    const own = nets.find((n) => n.name === bus.net)!.members.find((m) => refOf(m) === board?.ref && pinHole.has(m));
    if (own) { const h = pinHole.get(own)!; const x = take(h.side!, h.row!), y = holeOn(bus); if (x && y) bus.links.push({ from: { hole: x }, to: { hole: y }, color }); else short = short ?? `${bus.name}을 보드와 이을 구멍이 모자라요.`; }
  }

  // 선을 이을 때마다 빈 구멍을 하나씩 쓴다
  const wired = new Set<string>();
  const homeHole = (net: string): BreadHole | null => {
    const bus = busOf(net); if (bus) return holeOn(bus);
    const n = nets.find((x) => x.name === net); if (!n) return null;
    const on = n.members.find((m) => refOf(m) === board?.ref && pinHole.has(m)) ?? n.members.find((m) => pinHole.has(m));
    const h = on ? pinHole.get(on)! : null;
    return h && !h.rail ? take(h.side!, h.row!) : null;
  };
  const wire: BreadPlan["wire"] = (from, to, color) => {
    const a = `${from.ref}.${from.pin}`, b = `${to.ref}.${to.pin}`;
    const net = nets.find((n) => n.members.includes(a) && n.members.includes(b))?.name;
    if (!net) return [{ from: endOf(a), to: endOf(b), color }];
    const ha = pinHole.get(a), hb = pinHole.get(b), bus = busOf(net);
    const inBus = (m: string, h: BreadHole | undefined) => !!h && !!bus && ((bus.rows.includes(h.row ?? -1) && h.side === bus.side) || refOf(m) === board?.ref);
    if (ha && hb) {
      if (ha.side === hb.side && ha.row === hb.row) return [];
      const loose = [[a, ha], [b, hb]].filter(([m, h]) => !inBus(m as string, h as BreadHole) && refOf(m as string) !== board?.ref) as Array<[string, BreadHole]>;
      return loose.filter(([m]) => !wired.has(m)).flatMap(([m, h]) => { wired.add(m); const x = take(h.side!, h.row!), y = homeHole(net); return x && y ? [{ from: { hole: x }, to: { hole: y }, color }] : []; });
    }
    const ends = [a, b].filter((m) => !pinHole.has(m) && !wired.has(m));
    // 빵판의 줄이 필요 없는 두 끝: 부품에서 부품으로 바로
    if (!ha && !hb && !bus && !nets.find((n) => n.name === net)!.members.some((m) => pinHole.has(m))) { wired.add(a); wired.add(b); return [{ from: { pin: a }, to: { pin: b }, color }]; }
    return ends.flatMap((m) => { wired.add(m); const h = homeHole(net); return h ? [{ from: { pin: m }, to: { hole: h }, color }] : []; });
  };
  const endOf = (m: string): BreadEnd => (pinHole.has(m) ? { hole: pinHole.get(m)! } : { pin: m });
  const homeName = (net: string) => {
    const bus = busOf(net); if (bus) return bus.name;
    const own = nets.find((x) => x.name === net)?.members.find((m) => refOf(m) === board?.ref && pinHole.has(m));
    return own ? `보드 '${pinOf(own)}' 줄` : null;
  };
  const homeOf = (anchor: string) => { const n = netOf(anchor); return n ? homeName(n.name) : null; };
  const spot = (anchor: string): BreadHole | null => {
    const n = netOf(anchor), bus = n && busOf(n.name);
    if (bus) return bus.rail ? { rail: bus.rail, n: 10 } : { side: bus.side, row: bus.rows[bus.rows.length - 1], col: bus.side === "L" ? 4 : 7 };
    const m = pinHole.has(anchor) ? anchor : n?.members.find((x) => pinHole.has(x)), h = m ? pinHole.get(m)! : null;
    return h ? { side: h.side, row: h.row, col: h.side === "L" ? 0 : 11 } : null;
  };
  return { spec, seats, buses, ...(short ? { short } : {}), wire, homeName, homeOf, spot };
}

export type BreadFinding = { message: string; evidence: string };
/**
 * 레일이 없는 빵판(170구멍)에 한 곳으로 모일 선이 한 줄의 구멍 수(5)보다 많은가. 설계를 저장할 때 본다.
 * 전원·접지만 본다(신호는 보통 두세 곳이다).
 */
export function breadCapacity(project: P): BreadFinding | null {
  const spec = breadboardOf(project);
  if (!spec || spec.rails) return null;
  const by = new Set((project.build?.blueprint.components ?? []).filter((c) => c.connection !== "builtin" && c.ref !== spec.ref).map((c) => c.ref));
  const heavy = (project.build?.blueprint.nets ?? []).filter((n) => n.kind !== "signal").map((n) => ({ name: n.name, kind: n.kind, count: n.members.filter((m) => by.has(m.split(".")[0])).length })).filter((n) => n.count > 5).sort((a, b) => b.count - a.count);
  if (!heavy.length) return null;
  const list = heavy.map((n) => `${n.kind === "ground" ? "− 쪽(GND)" : `+ 쪽(${n.name})`}에 ${n.count}곳`).join(", ");
  const plan = breadPlan(project);
  return {
    message: `${spec.name}에는 전원 레일이 없고 한 줄에 구멍이 다섯 개뿐인데, ${list}이 모여요. 레일이 있는 400구멍 브레드보드나 전원 분배 블록(나사 단자)으로 바꾸는 것을 권해요.${plan?.short ? " 지금 부품으로는 줄이 모자라 다 꽂을 수 없어요." : " 그대로 쓰면 줄 몇 개를 짧은 선으로 이어 모음 줄을 만들어야 해요."}`,
    evidence: `${spec.holes}구멍 = ${spec.rows}줄, 한쪽에 5구멍 · ${heavy.map((n) => `${n.name} ${n.count}`).join(", ")}`
  };
}
