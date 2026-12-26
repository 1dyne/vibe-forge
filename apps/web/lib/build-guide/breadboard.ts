import { josa } from "../josa";
import { findCard } from "../parts/catalog";
import { resolvePin } from "../parts/rules";
import { boardCatalogId, boardIdByName } from "../firmware-shared";
import type { CircuitComponent, CircuitNet, LocalProject } from "../project-types";
import { jackPlug, partKind, servoPlugs, usbAtBottom, voltsOf } from "./wiring-words";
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
  /** 이 갈래가 모이는 줄: "왼쪽 6·7번 줄". 모이는 줄이 없으면 null */
  rowsText: (net: string) => string | null;
  /** 빵판에 꽂지 않고 옆에 두는 보드(폭이 넓어 남는 구멍이 없다). 꽂는 보드이면 없다 */
  beside?: string;
  /** 이 핀(빵판의 이름표 "BB1.3V3"도)이 속한 갈래 */
  netOf: (anchor: string) => string | null;
  /** 아직 제 줄에 닿지 않은 핀: 다 이은 뒤에도 남아 있으면 가이드가 빠뜨린 선이다 */
  loose: () => Array<{ net: string; pin: string }>;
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
  const crowded = (x: number) => nets.filter((n) => { const own = n.members.find((m) => m.startsWith(`${c.ref}.`)); const p = own && resolvePin(card, own.slice(c.ref.length + 1)); if (!p || p.xMm == null) return false; return n.members.filter((m) => !m.startsWith(`${c.ref}.`)).length > ((Math.abs(p.xMm - lo) <= 1) !== usbAtBottom(card.id) ? x : 11 - x - span); }).length;
  const left = [...spots].sort((a, b) => crowded(a) - crowded(b))[0];
  // 긴 보드는 USB가 아래(큰 y)에 있는 그림이 많다: DevKit의 VIN·3V3이 USB 쪽이다
  const flip = usbAtBottom(card.id);
  const y0 = flip ? Math.max(...pins.map((p) => p.yMm!)) : Math.min(...pins.map((p) => p.yMm!));
  const holes = new Map<string, { side: "L" | "R"; row: number; col: number }>();
  let rows = 0;
  for (const p of pins) { const row = Math.round(Math.abs(p.yMm! - y0) / COL) + 1; rows = Math.max(rows, row); const isLeft = (Math.abs(p.xMm! - lo) <= 1) !== flip; if (!holes.has(p.name)) holes.set(p.name, { side: isLeft ? "L" : "R", row, col: isLeft ? left : left + span }); }
  if (rows + 1 > spec.rows) return null;
  return { holes, rows, cols: [left, left + span], canon: (pin) => { const r = resolvePin(card, pin)?.name ?? pin; return holes.has(r) ? r : null; } };
}

/** 회로 기록 → 빵판의 자리. 빵판이 설계에 없으면 null */
export function breadPlan(project: P, given?: BreadSpec): BreadPlan | null {
  const spec = given ?? breadboardOf(project);
  const blueprint = project.build?.blueprint;
  if (!spec || !blueprint) return null;
  // 플러그째 꽂는 것(드라이버의 서보, 잭의 어댑터)은 빵판의 줄을 쓰지 않는다
  const plugged = new Set([...servoPlugs(project).keys(), ...[jackPlug(project)?.adapter ?? ""]]);
  const comps = blueprint.components.filter((c) => c.ref !== spec.ref && c.connection !== "builtin" && !BREADBOARD.test(c.valueOrModel) && !plugged.has(c.ref));
  // 설계가 빵판 자체를 부품으로 적고 "BB1.3V3"처럼 이름표를 핀으로 쓰는 일이 있다: 구멍이 아니라 '그 갈래가 모이는 줄'을 뜻한다
  const isBread = (m: string) => { const c = blueprint.components.find((x) => x.ref === m.split(".")[0]); return m.split(".")[0] === spec.ref || (!!c && BREADBOARD.test(c.valueOrModel)); };
  const by = new Map(comps.map((c) => [c.ref, c]));
  const nets = blueprint.nets.map((n) => ({ ...n, onBread: n.members.some(isBread), members: n.members.filter((m) => by.has(m.split(".")[0])) })).filter((n) => n.members.length > 1 || (n.onBread && n.members.length));
  const refOf = (m: string) => m.split(".")[0], pinOf = (m: string) => m.slice(refOf(m).length + 1);
  const flat = (t: string) => t.toUpperCase().replace(/[^A-Z0-9]/g, "");
  const netOf = (m: string) => {
    if (!isBread(m)) return nets.find((n) => n.members.includes(m));
    const full = blueprint.nets.find((n) => n.members.includes(m)), k = flat(pinOf(m)); if (full) return nets.find((n) => n.name === full.name);
    return nets.find((n) => flat(n.name) === k) ?? nets.find((n) => n.members.some((x) => flat(pinOf(x)) === k)) ?? (/^(GND|G|-|−|MINUS)/i.test(pinOf(m)) ? nets.find((n) => n.kind === "ground") : undefined) ?? nets.find((n) => n.kind === "power" && voltsOf(n) != null && voltsOf(n) === voltsOf({ name: pinOf(m), members: [] }));
  };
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
  let nextL = seat ? seat.rows + 2 : 2, nextR = nextL, short: string | undefined;
  const buses: Bus[] = [];
  const need = nets.map((n) => {
    const own = n.members.find((m) => pinHole.has(m)), h = own ? pinHole.get(own)! : null;
    const ends = n.members.filter((m) => m !== own && !(refOf(m) === board?.ref && pinHole.has(m))).length;
    const room = h && !h.rail ? freeIn(h.side!, h.row!).length : 0;
    const bus = own ? ends > room : n.members.length > 2 || n.onBread || n.members.every(isLeg);
    return { n, own, ends, bus };
  }).filter((x) => x.bus);
  // 전원 → 접지 → 신호. 콘덴서처럼 접지와 함께 꽂을 다리가 있는 전원은 접지 바로 옆에 둔다
  const kindRank = (n: CircuitNet) => (n.kind === "power" ? 0 : n.kind === "ground" ? 1 : 2), powers = need.filter((x) => x.n.kind === "power").length;
  need.sort((a, b) => kindRank(a.n) - kindRank(b.n) || (powers > 1 && !spec.rails ? Number(a.n.members.some(isLeg)) - Number(b.n.members.some(isLeg)) : 0) || b.ends - a.ends);
  let railPower = 0;
  let plusNamed = false;
  const plans = need.map(({ n, own, ends }) => {
    const total = ends + (own ? 1 : 0), k = Math.max(1, Math.ceil((total - 2) / 3)), many = k > 1 || !!own;
    const label = (powers > 1 && n.kind === "power" ? voltsOf(n) : null) ?? (own ? pinOf(own) : n.name.replace(/^(NET|N)[_-]/i, ""));
    // 전원이 하나면 '+', 둘이 넘으면 전압으로 부른다: 3.3V 줄과 5V 줄을 헷갈리면 부품이 상한다
    const plain = n.kind === "ground" ? "−" : n.kind === "power" && powers === 1 && !plusNamed ? "+" : label;
    if (n.kind === "power") plusNamed = true;
    const rail = spec.rails ? (n.kind === "ground" ? "L-" as const : n.kind === "power" && railPower < 2 ? (railPower++ === 0 ? "L+" as const : "R+" as const) : undefined) : undefined;
    return { n, total, k, rail, name: rail ? holeText({ rail, n: 0 }) : `${plain} ${many ? "모음 줄" : "줄"}` };
  });
  // 갈래 사이에 한 줄을 비운다(한 칸 밀려 꽂아도 다른 전원에 닿지 않게). 모자라면 붙여 놓는다
  const layout = (gap: number) => {
    let l = nextL, r = nextR; const at = new Map<string, { side: "L" | "R"; rows: number[] }>();
    for (const x of plans) {
      if (x.rail) continue;
      const rows = (from: number) => Array.from({ length: x.k }, (_, i) => from + i);
      if (l + x.k - 1 <= spec.rows) { at.set(x.n.name, { side: "L", rows: rows(l) }); l += x.k + gap; }
      else if (r + x.k - 1 <= spec.rows) { at.set(x.n.name, { side: "R", rows: rows(r) }); r += x.k + gap; }
      else return { at, l, r, miss: x };
    }
    return { at, l, r, miss: null };
  };
  const loose1 = layout(1), laid = loose1.miss ? layout(0) : loose1;
  nextL = laid.l; nextR = laid.r;
  if (laid.miss) short = `${laid.miss.name}에 모일 선이 ${laid.miss.total}개라 남은 줄이 모자라요.`;
  for (const x of plans) {
    const at = laid.at.get(x.n.name); if (!x.rail && !at) continue;
    buses.push({ net: x.n.name, kind: x.n.kind, name: x.name, side: at?.side ?? "L", rows: at?.rows ?? [], links: [], ...(x.rail ? { rail: x.rail } : {}) });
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

  // 무엇이 이미 이어졌는지: 핀과 줄을 한 덩어리로 묶어 본다. 같은 연결을 두 번 시키지 않는다
  const group = new Map<string, string>(), find = (x: string): string => { const p = group.get(x) ?? x; return p === x ? x : find(p); }, tie = (a: string, b: string) => { group.set(find(a), find(b)); };
  const home = (net: string) => `=${net}`, tied = (m: string, net: string) => find(m) === find(home(net));
  for (const n of nets) {
    const bus = busOf(n.name), at = (h: BreadHole) => (h.rail ? h.rail === bus?.rail : !!bus && bus.side === h.side && bus.rows.includes(h.row!));
    const base = bus ? null : n.members.find((m) => refOf(m) === board?.ref && pinHole.has(m)) ?? n.members.find((m) => pinHole.has(m)), bh = base ? pinHole.get(base)! : null;
    for (const m of n.members) { const h = pinHole.get(m); if (h && (refOf(m) === board?.ref || at(h) || (bh && bh.side === h.side && bh.row === h.row))) tie(m, home(n.name)); }
  }
  /** 나사 단자끼리(전원 잭 ↔ 서보 드라이버)는 빵판을 거치지 않고 바로 잇는다: 서보 전류가 빵판을 지나지 않는다 */
  const terminal = (m: string) => { const k = partKind(project, refOf(m)); return k === "jack" || (k === "driver" && nets.find((n) => n.members.includes(m))?.kind !== "signal" && /^(v\+|gnd|vservo|servo_v|pwrin)/i.test(pinOf(m))); };

  // 선을 이을 때마다 빈 구멍을 하나씩 쓴다
  const homeHole = (net: string): BreadHole | null => {
    const bus = busOf(net); if (bus) return holeOn(bus);
    const n = nets.find((x) => x.name === net); if (!n) return null;
    const on = n.members.find((m) => refOf(m) === board?.ref && pinHole.has(m)) ?? n.members.find((m) => pinHole.has(m));
    const h = on ? pinHole.get(on)! : null;
    return h && !h.rail ? take(h.side!, h.row!) : null;
  };
  const toHome = (m: string, net: string, color: WireColor): BreadWire[] => {
    if (tied(m, net)) return [];
    const h = pinHole.get(m), x = h ? take(h.side!, h.row!) : null, y = homeHole(net);
    if (!y || (h && !x)) return [];
    tie(m, home(net));
    return [{ from: h ? { hole: x! } : { pin: m }, to: { hole: y }, color }];
  };
  const wire: BreadPlan["wire"] = (from, to, color) => {
    const a = `${from.ref}.${from.pin}`, b = `${to.ref}.${to.pin}`, na = netOf(a)?.name, nb = netOf(b)?.name;
    // 회로에서 서로 다른 갈래의 두 핀은 잇지 않는다(전원 둘이 이어지는 선이 여기서 막힌다)
    if (na && nb && na !== nb) return [];
    const net = na ?? nb;
    if (!net) return isBread(a) || isBread(b) || find(a) === find(b) ? [] : (tie(a, b), [{ from: { pin: a }, to: { pin: b }, color }]);
    const pins = [a, b].filter((m) => !isBread(m));
    if (pins.length === 2) {
      if (find(a) === find(b)) return [];
      const direct = !pinHole.has(a) && !pinHole.has(b) && ((terminal(a) && terminal(b)) || (!busOf(net) && !nets.find((n) => n.name === net)!.members.some((m) => pinHole.has(m))));
      if (direct) { tie(a, b); return [{ from: { pin: a }, to: { pin: b }, color }]; }
    }
    return pins.flatMap((m) => toHome(m, net, color));
  };
  const loose = () => nets.flatMap((n) => { const has = !!busOf(n.name) || n.members.some((m) => pinHole.has(m)); const root = has ? find(home(n.name)) : find(n.members[0]); const seen = new Set([root]); return n.members.filter((m) => { const k = find(m); if (seen.has(k)) return false; seen.add(k); return true; }).map((pin) => ({ net: n.name, pin })); });
  const rowsText = (net: string) => { const bus = busOf(net); if (bus) return bus.rail ? null : `${bus.side === "L" ? "왼쪽" : "오른쪽"} ${bus.rows.join("·")}번 줄`; return null; };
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
  return { spec, seats, buses, ...(short ? { short } : {}), wire, homeName, homeOf, spot, rowsText, loose, netOf: (m) => netOf(m)?.name ?? null, ...(board && !seat ? { beside: board.ref } : {}) };
}

export type BreadFinding = { message: string; evidence: string };
/**
 * 레일이 없는 빵판(170구멍)에 한 곳으로 모일 선이 한 줄의 구멍 수(5)보다 많은가. 설계를 저장할 때 본다.
 * 전원·접지만 본다(신호는 보통 두세 곳이다).
 */
export function breadCapacity(project: P): BreadFinding | null {
  const spec = breadboardOf(project);
  if (!spec || spec.rails) return null;
  const plugged = new Set([...servoPlugs(project).keys(), jackPlug(project)?.adapter]);
  const by = new Set((project.build?.blueprint.components ?? []).filter((c) => c.connection !== "builtin" && c.ref !== spec.ref && !plugged.has(c.ref)).map((c) => c.ref));
  const heavy = (project.build?.blueprint.nets ?? []).filter((n) => n.kind !== "signal").map((n) => ({ name: n.name, kind: n.kind, count: n.members.filter((m) => by.has(m.split(".")[0])).length })).filter((n) => n.count > 5).sort((a, b) => b.count - a.count);
  if (!heavy.length) return null;
  const list = heavy.map((n) => `${n.kind === "ground" ? "− 쪽(GND)" : `+ 쪽(${n.name})`}에 ${n.count}곳`).join(", ");
  const plan = breadPlan(project);
  return {
    message: `${spec.name}에는 전원 레일이 없고 한 줄에 구멍이 다섯 개뿐인데, ${list}이 모여요. 레일이 있는 400구멍 브레드보드나 전원 분배 블록(나사 단자)으로 바꾸는 것을 권해요.${plan?.short ? " 지금 부품으로는 줄이 모자라 다 꽂을 수 없어요." : " 그대로 쓰면 줄 몇 개를 짧은 선으로 이어 모음 줄을 만들어야 해요."}`,
    evidence: `${spec.holes}구멍 = ${spec.rows}줄, 한쪽에 5구멍 · ${heavy.map((n) => `${n.name} ${n.count}`).join(", ")}`
  };
}

/** 기록에 있는 빵판의 수: 회로의 부품과 설계도의 살 것 */
const breadCount = (project: P) => ({ circuit: (project.build?.blueprint.components ?? []).filter((c) => BREADBOARD.test(c.valueOrModel) && !SETS.test(c.valueOrModel)).length, plan: (project.buildPlan?.modules ?? []).filter((m) => BREADBOARD.test(m.part) && !SETS.test(m.part)).reduce((n, m) => n + (m.qty ?? 1), 0) });
/**
 * 고른 보드가 고른 빵판에 실제로 꽂히는가: 핀 두 줄이 홈을 가로질러 들어가고, 줄마다 양쪽에 빈 구멍이 하나 이상 남아야 선을 꽂을 수 있다.
 * 회로에 적은 빵판의 수가 살 것의 수와 다르면 그것도 말한다. 보드의 핀 자리를 모르면 말하지 않는다. 설계를 저장할 때 본다.
 */
export function breadFit(project: P): BreadFinding | null {
  const spec = breadboardOf(project), comps = project.build?.blueprint.components ?? [];
  if (!spec) return null;
  const n = breadCount(project), out: string[] = [], why: string[] = [];
  if (n.circuit > 0 && n.plan > 0 && n.circuit !== n.plan) { out.push(`회로에는 브레드보드가 ${n.circuit}개인데 살 것에는 ${n.plan}개예요. 같은 수로 맞춰 주세요.`); why.push(`회로 ${n.circuit}개 · 살 것 ${n.plan}개`); }
  const boards = comps.filter((c) => c.type === "board" || findCard(c.catalogId)?.type === "board"), c = boards.length === 1 ? boards[0] : undefined;
  const card = c && findCard(c.catalogId ?? boardIdByName(c.valueOrModel) ?? boardCatalogId(project)), pins = (card?.pins ?? []).filter((p) => p.xMm != null && p.yMm != null);
  if (c && card && pins.length >= 8 && !seatBoard(c, card.id, spec, [])) {
    const xs = pins.map((p) => p.xMm!), ys = pins.map((p) => p.yMm!), span = Math.round((Math.max(...xs) - Math.min(...xs)) / COL), rows = Math.round((Math.max(...ys) - Math.min(...ys)) / COL) + 1;
    const wide = !LEFT.some((x) => x >= 1 && RIGHT.includes(x + span) && x + span <= 10);
    const jumpers = (project.buildPlan?.modules ?? []).some((m) => /점퍼/.test(m.part) && /암/.test(m.part));
    out.push(`${josa(card.model.replace(/\s*\(.*$/, ""), "은는")} ${spec.name}에 꽂아 쓸 수 없어요. ${wide ? "꽂으면 한쪽에 선을 꽂을 빈 구멍이 남지 않아요." : `핀이 ${rows}줄이라 ${spec.rows}줄짜리 판에서는 다른 부품을 이을 줄이 남지 않아요.`} 보드는 브레드보드 옆에 두고 핀마다 수-암 점퍼선으로 브레드보드의 줄에 이어요.${jumpers || !project.buildPlan ? "" : " 살 것에 수-암 점퍼선을 넣어 주세요."}`);
    why.push(`${card.model} 핀 두 줄 사이 ${span}칸·${rows}줄, ${spec.holes}구멍 판 ${spec.rows}줄·한쪽 5구멍`);
  }
  return out.length ? { message: out.join(" "), evidence: why.join(" · ") } : null;
}
