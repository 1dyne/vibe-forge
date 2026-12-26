import type { Prim, Rope, Stage, Vec } from "../bench/computer-models";
import { partModel } from "../bench/part-models";
import type { GuideStep } from "./types";

// 서보의 흰 날개: 고르기 · 자르기 · 끼우기 · 가운데 맞추기. 서보와 날개는 실제 크기, 날개의 모양은 흔한 9g 서보 봉지의 세 가지다. 계산만 한다.

const WHITE = "#f7f7f3", HOT = "#ee7f3b";
const TOP = 30.3, AXLE: Vec = [6.2, 6.1, TOP];
const box = (id: string, at: Vec, size: Vec, color: string): Prim => ({ id, at, size, color });
const disc = (id: string, at: Vec, dia: number, h: number, color: string): Prim => ({ id, at, size: [dia, dia, h], color, shape: "cyl" });
/** 양쪽으로 뻗은 날개. turn이면 짧은 변 쪽으로 누운 모습 */
const straight = (len: number, turn = false, color = WHITE): Prim[] => [box("arm", [0, 0, 0], turn ? [5, len, 1.8] : [len, 5, 1.8], color), disc("hub", [0, 0, -0.6], 7, 3.2, color), disc("hole", [0, 0, 1.1], 2.6, 0.2, "#3a3d44"), ...[-1, 1].flatMap((e) => [0.55, 0.8].map((k) => disc(`h${e}-${k}`, turn ? [0, (e * len * k) / 2, 1] : [(e * len * k) / 2, 0, 1], 1.1, 0.2, "#6b727a")))];
const single: Prim[] = [disc("hub", [0, 0, 0], 7, 3, WHITE), box("arm", [8, 0, 0], [16, 5, 1.8], WHITE), disc("hole", [0, 0, 1.6], 2.6, 0.2, "#3a3d44")];
const cross: Prim[] = [disc("hub", [0, 0, 0], 7, 3, WHITE), box("a", [0, 0, 0], [30, 5, 1.8], WHITE), box("b", [0, 0, 0.1], [5, 22, 1.8], WHITE), disc("hole", [0, 0, 1.6], 2.6, 0.2, "#3a3d44")];
const stage = (s: Partial<Stage> & Pick<Stage, "items" | "look">): Stage => ({ view: "place", fit: true, marks: [], arrows: [], labels: [], ...s });

function pick(): Stage {
  return stage({
    items: [{ id: "two", prims: straight(34, false, HOT), at: [0, 24, 2] }, { id: "one", prims: single, at: [-30, -4, 2] }, { id: "cross", prims: cross, at: [22, -4, 2] }],
    marks: [{ at: [0, 24, 2], size: [38, 9, 5] }],
    labels: [{ at: [0, 33, 3], text: "이것: 양쪽으로 곧게", tone: "do" }, { at: [-24, -15, 2], text: "한쪽 날개", tone: "part" }, { at: [22, -22, 2], text: "십자 날개", tone: "part" }],
    look: { center: [0, 6, 2], radius: 36, dir: [0, -0.45, 1] }
  });
}
function cut(long: number): Stage {
  const e = long / 2, half = 17;
  return stage({
    items: [{ id: "horn", prims: straight(long, false, WHITE), at: [0, 0, 2] }, ...[-1, 1].map((s) => ({ id: `off${s}`, prims: [box("bit", [0, 0, 0], [half - e - 1, 5, 1.8], "#e9b48f")], at: [s * (e + (half - e) / 2 + 0.8), 0, 2] as Vec }))],
    marks: [-1, 1].map((s) => ({ at: [s * (e + 0.4), 0, 2] as Vec, size: [1.2, 9, 5] as Vec })),
    arrows: [-1, 1].map((s) => ({ from: [s * (e + 0.4), 0, 16] as Vec, to: [s * (e + 0.4), 0, 6] as Vec })),
    labels: [{ at: [0, -8, 2], text: `남길 길이 ${long}mm`, tone: "do" }, { at: [e + 3, 9, 4], text: "여기서 자르기", tone: "do" }, { at: [-e - 3, 9, 4], text: "여기서 자르기", tone: "do" }],
    look: { center: [0, 0, 3], radius: 22, dir: [0, -0.6, 1] }
  });
}
const servo = (): { prims: Prim[]; ropes: Rope[] } => { const m = partModel("servo"); return { prims: m.prims.filter((p) => p.id !== "horn" && p.id !== "plug"), ropes: m.ropes.map((r) => ({ ...r, id: `servo:${r.id}` })) }; };
function on(long: number): Stage {
  const s = servo(), low: Vec = [AXLE[0], AXLE[1], AXLE[2]];
  return stage({
    ropes: s.ropes, items: [{ id: "servo", prims: s.prims, at: [0, 0, 0] }, { id: "horn", prims: straight(long, false, HOT), at: low, from: [low[0], low[1], low[2] + 20] }],
    marks: [{ at: [AXLE[0], AXLE[1], 28.4], size: [7, 7, 4] }], arrows: [{ from: [AXLE[0], AXLE[1], TOP + 30], to: [AXLE[0], AXLE[1], TOP + 10] }],
    labels: [{ at: [AXLE[0], AXLE[1], 27], text: "금색 축", tone: "do" }, { at: [AXLE[0], AXLE[1], TOP + 8], text: "흰 날개", tone: "do" }, { at: [12, 0, 6], text: "서보", tone: "part" }],
    look: { center: [12, 6, 24], radius: 34, dir: [-0.35, -1, 0.75] }
  });
}
/** 손으로 가운데를 찾는다: 양 끝까지 살살 돌려 본 뒤 그 가운데 */
function sweep(long: number): Stage {
  const s = servo(), R = long / 2 + 5, z = TOP + 1.5, arc = (a: number, b: number): Vec[] => Array.from({ length: 12 }, (_, i) => { const t = ((a + ((b - a) * i) / 11) * Math.PI) / 180; return [AXLE[0] + R * Math.cos(t), AXLE[1] + R * Math.sin(t), z]; }), tip = (deg: number, k = 1): Vec => [AXLE[0] + (R + 4) * k * Math.cos((deg * Math.PI) / 180), AXLE[1] + (R + 4) * k * Math.sin((deg * Math.PI) / 180), z];
  return stage({
    ropes: [...s.ropes, { id: "arc", color: "#e2562d", r: 0.5, pts: arc(0, 180), fresh: true }], items: [{ id: "servo", prims: s.prims, at: [0, 0, 0] }, { id: "horn", prims: straight(long, true, HOT), at: AXLE }],
    marks: [{ at: [AXLE[0], AXLE[1], TOP], size: [7, long + 3, 4] }],
    labels: [{ at: tip(0), text: "한쪽 끝", tone: "part" }, { at: tip(180), text: "다른 쪽 끝", tone: "part" }, { at: tip(90), text: "가운데에서 멈추기", tone: "do" }],
    look: { center: [AXLE[0] + 2, AXLE[1], 28], radius: 28, dir: [-0.1, -0.8, 1] }
  });
}
function parallel(long: number): Stage {
  const s = servo();
  return stage({
    ropes: s.ropes, items: [{ id: "servo", prims: s.prims, at: [0, 0, 0] }, { id: "horn", prims: straight(long, false, HOT), at: AXLE, from: [AXLE[0], AXLE[1], TOP + 16] }],
    marks: [{ at: [AXLE[0], AXLE[1], TOP], size: [long + 3, 7, 4] }],
    labels: [{ at: [AXLE[0], AXLE[1] + 6, TOP + 3], text: "날개: 긴 변과 나란히", tone: "do" }, { at: [14, 0, 14], text: "서보의 긴 변", tone: "part" }],
    look: { center: [12, 6, 24], radius: 30, dir: [-0.15, -0.8, 1] }
  });
}
/** 줄마다 한 장. power: 전원을 꽂은 책상 그림(글이 전원을 꽂으라고 할 때) */
export function hornStage(step: GuideStep, power: () => Stage | null): Stage | null {
  if (step.horn !== "fit" && step.horn !== "center") return null;
  const lines = step.lines ?? [step.action], said = /(\d+)mm보다 길면/.exec(lines.join(" "))?.[1], long = said ? Number(said) : step.horn === "fit" ? 34 : 18;
  const list = lines.map((l) => (step.horn === "fit" ? (/니퍼/.test(l) ? cut(long) : /축에/.test(l) ? on(long) : pick()) : /전원을 꽂고/.test(l) ? power() ?? sweep(long) : /양쪽 끝/.test(l) ? sweep(long) : parallel(long)));
  return { ...list[0], lines: list };
}
