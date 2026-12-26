import type { Prim, Rope, Stage, StageItem, Vec } from "../bench/computer-models";
import { breadGeom, breadboardModel, driverAt, partModel, SIDE_VPLUS, type ModelKind } from "../bench/part-models";

// 작은 자리를 크게 보는 그림: 모듈의 핀 글자, 서보 드라이버의 번호 자리, 콘덴서의 두 줄. 책상 단계와 몸체 단계가 함께 쓴다. 계산만 한다.
//
// 모듈의 핀 차례는 제품마다 다르다(VCC가 먼저인 것도, GND가 먼저인 것도 있다). 카드에 차례(pinOrder)가 없으면
// 핀마다 글자를 붙이고 "순서는 제품마다 달라요"라고 적는다: 자리가 아니라 글자로 찾게 한다.

const add = (a: Vec, b: Vec): Vec => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const DARK = "#24262a", METAL = "#c9ced3";
export const ORDER_VARIES = "핀 순서는 제품마다 달라요";
const make = (s: Partial<Stage> & Pick<Stage, "items" | "look">): Stage => ({ view: "plug", fit: true, marks: [], arrows: [], labels: [], ...s });

/** 모듈의 핀 줄: 글자를 크게. hot은 이번에 찾을 글자, wires는 핀마다 꽂힐 선 */
export function pinsCloseup(kind: ModelKind, name: string, letters: string[], hot: string[], o: { fixed?: boolean; wires?: Array<{ pin: string; color: string }> } = {}): Stage {
  const driver = kind === "driver", m = partModel(kind, driver ? { flip: false } : { pins: letters, strip: true }), at = (p: string): Vec | undefined => m.pins[driver && p === "V+" && !hot.includes(p) ? SIDE_VPLUS : p];
  const list = letters.filter((p) => at(p)), ys = list.map((p) => at(p)![1]), x = Math.max(...list.map((p) => at(p)![0])), lo = Math.min(...ys), hi = Math.max(...ys), pitch = driver ? 2.54 : 6;
  const items: StageItem[] = [{ id: "part:module", prims: m.prims, at: [0, 0, 0] }], ropes: Rope[] = [...m.ropes];
  for (const w of o.wires ?? []) { const p = at(w.pin); if (p) { items.push({ id: `end-${w.pin}`, at: add(p, [2.5, 0, 0]), from: add(p, [11, 0, 0]), prims: [{ id: "shell", at: [0, 0, 0], size: [9, 2.3, 2.3], color: DARK }] }); ropes.push({ id: `lead-${w.pin}`, color: w.color, r: 0.75, fresh: true, pts: [add(p, [7, 0, 0]), add(p, [13, 0, 1]), add(p, [21, (p[1] - (lo + hi) / 2) * 0.3, 2])] }); } }
  const cut = driver ? 16 : 24;
  return make({
    items, ropes, marks: hot.flatMap((p) => (at(p) ? [{ at: add(at(p)!, [-2, 0, 0]) as Vec, size: [8, pitch * 0.8, 3] as Vec }] : [])),
    labels: [...list.map((p) => ({ at: [at(p)![0] - (driver ? 9 : 12.5), at(p)![1], 3] as Vec, text: p, tone: "pin" as const, ...(hot.includes(p) ? { hot: true as const } : {}) })),
      ...(hot.length === 1 && !o.wires ? [{ at: [x + 3, at(hot[0])?.[1] ?? hi, 5] as Vec, text: `'${hot[0]}' 글자`, tone: "do" as const }] : []),
      { at: [x - cut * 0.7, lo - pitch * 1.2, 0], text: name, tone: "part" }, ...(o.fixed ? [] : [{ at: [x - cut * 0.3, hi + pitch * 1.5, 0] as Vec, text: ORDER_VARIES, tone: "part" as const }])],
    near: [[x - cut, lo - pitch * 1.1, 0], [x + (o.wires ? 20 : 12), lo - pitch * 1.1, 0], [x - cut, hi + pitch, 0], [x + (o.wires ? 20 : 12), hi + pitch, 0]],
    look: { center: [x - 4, (lo + hi) / 2, 2], radius: 20, dir: [0, -0.42, 1] }
  });
}

/** 서보 드라이버의 번호 자리: 이번 자리 둘레만 크게. 번호는 자리마다 보인다. plugs는 이미 꽂힌 자리 */
export function channelCloseup(channel: number | null, plugs: Array<{ channel: number; name?: string }>, name: string): Stage {
  const m = partModel("driver"), focus = channel ?? Math.min(...plugs.map((p) => p.channel)), from = Math.max(0, Math.min(focus - 1, 11)), to = Math.max(from + 4, channel == null ? Math.max(...plugs.map((p) => p.channel)) : 0);
  const items: StageItem[] = [{ id: "part:driver", prims: m.prims, at: [0, 0, 0] }], ropes: Rope[] = [];
  const plug = (n: number, fresh: boolean) => {
    const at: Vec = [driverAt(n), 5.2, 10]; items.push({ id: `plug-${n}`, at, ...(fresh ? { from: add(at, [0, 0, 14]) } : {}), prims: [{ id: "body", at: [0, 0, 0], size: [2.2, 8, 9], color: DARK }] });
    ["#6b4128", "#d64545", "#f0932b"].forEach((color, k) => ropes.push({ id: `lead-${n}-${k}`, color, r: 0.65, pts: [[at[0], 2.6 + k * 2.54, 14.5], [at[0], 2.4 + k * 2.2, 19], [at[0], -6 + k * 1.6, 17], [at[0], -16 + k * 1.2, 6]], ...(fresh ? { fresh: true } : {}) }));
  };
  for (const p of plugs) if (p.channel !== channel) plug(p.channel, false);
  if (channel != null) plug(channel, true);
  const x = driverAt(channel ?? focus), x0 = driverAt(from), x1 = driverAt(Math.min(15, to)), labels: Stage["labels"] = [];
  for (let n = from; n <= Math.min(15, to); n++) labels.push({ at: [driverAt(n), 14.5, 2], text: String(n), tone: "pin", ...(n === channel ? { hot: true } : {}) });
  if (from === 0) labels.push({ at: [x0 - 8, 16, 2], text: "0번이 있는 끝", tone: "part" });
  if (channel != null) labels.push({ at: [x, 6, 27], text: `${name}: ${channel}번 자리`, tone: "do" }, { at: [x + 6, -3, 8], text: "갈색 선: 가장자리 쪽", tone: "do" }, { at: [x + 8, 9.5, 12], text: "주황 선: PWM 쪽", tone: "do" });
  else labels.push({ at: [(x0 + x1) / 2, 6, 27], text: "번호 다시 보기", tone: "do" }, { at: [x1 - 2, -6, 8], text: "갈색 선이 모두 가장자리 쪽", tone: "do" });
  return make({ items, ropes, marks: (channel != null ? [channel] : plugs.map((p) => p.channel)).map((n) => ({ at: [driverAt(n), 5.2, 5.5] as Vec, size: [2.5, 8.6, 4] as Vec })), labels,
    near: [[x0 - 9, -9, 0], [x1 + 5, -9, 0], [x0 - 9, 17, 0], [x1 + 5, 17, 0], [x, 5, channel != null ? 26 : 20]], look: { center: [(x0 + x1) / 2, 4, 6], radius: 22, dir: [0.06, -0.62, 1] } });
}

/** 콘덴서: 흰 띠를 크게 / 두 다리를 꽂을 두 줄을 크게 */
export function stripeCloseup(): Stage {
  const can: Prim[] = [{ id: "can", at: [0, 0, 22], size: [20, 20, 30], color: "#23345e", shape: "cyl" }, { id: "top", at: [0, 0, 37.1], size: [18.4, 18.4, 0.3], color: "#c4c9cd", shape: "cyl" }, { id: "stripe", at: [6.6, -5.4, 22], size: [7.4, 8.4, 29], color: "#eef2f7" }, ...[13, 19, 25, 31].map((z, i): Prim => ({ id: `minus-${i}`, at: [6.6, -9.75, z], size: [4, 0.4, 1.2], color: "#1c1e22" })), { id: "leg-m", at: [5, 0, 3.5], size: [1.2, 1.2, 9], color: METAL }, { id: "leg-p", at: [-5, 0, 0], size: [1.2, 1.2, 16], color: METAL }];
  return make({ view: "place", items: [{ id: "cap", at: [0, 0, 8], prims: can }], marks: [{ at: [6.6, -5.6, 30], size: [8.6, 9.4, 30.5] }], labels: [{ at: [11, -10, 32], text: "흰 띠: − 쪽", tone: "do" }, { at: [6, 0, 8], text: "− 다리 (짧은 쪽)", tone: "do" }, { at: [-6, 0, 3], text: "+ 다리 (긴 쪽)", tone: "part" }], sideLabels: true, near: [[-16, 0, 0], [20, 0, 0], [0, 0, 46]], look: { center: [0, 0, 22], radius: 30, dir: [0.12, -1, 0.25] } });
}
export function capCloseup(rows: number, rails: boolean, minus: { row: number; side: "L" | "R"; name: string }, plus: { row: number; side: "L" | "R"; name: string }): Stage {
  const g = breadGeom(rows, rails), bb = breadboardModel(rows, rails), left = minus.side === "L", c0 = left ? 0 : 7, out = left ? -1 : 1, hx = g.x(left ? 0 : 11), my = g.y(minus.row), py = g.y(plus.row), cy = (my + py) / 2, cx = hx + out * 14, up = Math.sign(my - py) || 1, z = g.h + 9;
  const leg = (id: string, y: number, color: string): Rope => ({ id, color, r: 0.6, pts: [[cx - out * 3, cy + (y - cy) * 0.7, z], [hx + out * 5, y, z - 1], [hx + out * 0.6, y, g.h + 4], [hx, y, g.h - 1]] });
  const lo = Math.min(minus.row, plus.row), hi = Math.max(minus.row, plus.row), labels: Stage["labels"] = [];
  for (let r = Math.max(1, lo - 2); r <= Math.min(rows, hi + 2); r++) labels.push({ at: [left ? g.x(5.5) : g.x(5.5), g.y(r), g.h + 1], text: String(r), tone: "pin", ...(r === minus.row || r === plus.row ? { hot: true } : {}) });
  const band = (r: number) => ({ at: [g.x(c0 + 2), g.y(r), g.h + 0.3] as Vec, size: [4 * 2.54 + 2.4, 2, 0.8] as Vec }), y0 = g.y(Math.max(1, lo - 2)) + 2, y1 = g.y(Math.min(rows, hi + 2)) - 2, far = left ? g.x(6.5) : g.x(4.5);
  // 통은 눕혀 두 줄을 가리지 않게 한다. 흰 띠가 − 다리 쪽에 있다
  return make({ view: "place", items: [{ id: "bread", prims: bb.prims, dots: bb.dots, at: [0, 0, 0] }, { id: "cap", at: [cx + out * 6, cy, z], prims: [{ id: "can", at: [0, 0, 0], size: [15, 10, 10], color: "#23345e", shape: "cyl", axis: "x" }, { id: "stripe", at: [0, up * 3.3, 1.8], size: [14.6, 3.2, 6.8], color: "#eef2f7" }, { id: "end", at: [out * 7.6, 0, 0], size: [0.3, 9.2, 9.2], color: "#c4c9cd", shape: "cyl", axis: "x" }] }],
    ropes: [leg("leg-m", my, "#8e949b"), leg("leg-p", py, "#8e949b")], marks: [band(minus.row), band(plus.row)],
    labels: [...labels, { at: [cx + out * 2, my + up * 6, z], text: `띠 쪽 다리 → ${minus.name} (${minus.row}번)`, tone: "do" }, { at: [cx + out * 2, py - up * 6, z], text: `긴 다리 → ${plus.name} (${plus.row}번)`, tone: "do" }],
    near: [[cx + out * 14, y0, 0], [far, y0, 0], [cx + out * 14, y1, 0], [far, y1, 0]], look: { center: [(cx + far) / 2, cy, g.h], radius: 26, dir: [0, -0.35, 1] } });
}
