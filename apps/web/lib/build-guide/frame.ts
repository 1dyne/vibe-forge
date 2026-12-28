import type { Stage, Vec } from "../bench/computer-models";

// 단계 그림의 카메라와 이름표 자리. 그리는 곳(app/build-guide/computer-scene.tsx)과 시험이 같은 셈을 쓴다.
//  - 카메라는 물건의 끝만이 아니라 이름표의 글자 칸까지 들어오게 물러선다(핀 글자가 가장자리에서 잘리지 않게).
//  - 크게 보기는 짚는 곳에 다가가되, 짚는 곳이 달린 물건은 통째로 남긴다(무엇의 핀인지 알 수 있게).
//  - 옮길 수 있는 이름표는 짚는 곳과 다른 이름표를 덮지 않는 가까운 자리로 간다.

export type Size = [number, number];
export type View = { target: Vec; dist: number; /** 카메라가 놓이는 쪽(길이 1) */ dir: Vec; w: number; h: number };
export type Box = { x: number; y: number; w: number; h: number };
export type Room = { w: number; h: number; /** 아래에서 비울 높이(크게 볼 때의 할 일 글) */ floor: number; big: boolean };

export const FOV = 32;
const TAN = Math.tan((FOV * Math.PI) / 360);
/** 위쪽 단추 자리 */
export const TOP = 50;
const EDGE = 6;
const dot = (a: Vec, b: Vec) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const plus = (a: Vec, b: Vec, k = 1): Vec => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const unit = (a: Vec): Vec => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const axes = (dir: Vec): { right: Vec; up: Vec } => { const right: Vec = Math.hypot(dir[0], dir[1]) < 1e-6 ? [1, 0, 0] : unit([-dir[1], dir[0], 0]); return { right, up: [dir[1] * right[2] - dir[2] * right[1], dir[2] * right[0] - dir[0] * right[2], dir[0] * right[1] - dir[1] * right[0]] }; };

/** 세계의 점이 화면의 어디에 오는가 (px) */
export function onScreen(p: Vec, v: View): { x: number; y: number; ahead: boolean } {
  const { right, up } = axes(v.dir), d = plus(p, v.target, -1), depth = v.dist - dot(d, v.dir), k = v.h / 2 / TAN / Math.max(1e-3, depth);
  return { x: v.w / 2 + dot(d, right) * k, y: v.h / 2 - dot(d, up) * k, ahead: depth > 0 };
}
export const boxCorners = (at: Vec, size: Vec, pad = 0): Vec[] => Array.from({ length: 8 }, (_, k) => [0, 1, 2].map((j) => at[j] + ((k >> j) & 1 ? 1 : -1) * (size[j] / 2 + pad)) as Vec);

/** 이름표 글자 칸의 크기 어림(화면에서는 잰 값을 쓴다). 모양은 build-guide.module.css의 .pcLabel */
export function labelSize(l: Stage["labels"][number]): Size {
  const px = l.tone === "tick" ? 10.5 : l.tone === "pin" ? (l.hot ? 13 : 11.5) : 12.5, em = [...l.text].reduce((n, ch) => n + (/[가-힣]/.test(ch) ? 0.92 : ch === " " ? 0.3 : 0.62), 0);
  return [Math.ceil(em * px + (l.tone === "tick" ? 0 : l.tone === "pin" ? (l.text.length <= 2 ? 4 : 10) : 16)), Math.ceil(px * 1.4 + (l.tone === "tick" || l.tone === "pin" ? 0 : 6))];
}
/** 자리를 옮기지 않는 이름표 */
const fixed = (l: Stage["labels"][number]) => (l.tone === "pin" && !l.loose) || l.tone === "tick";

/** 이 그림이 담기로 한 자리의 글자인가. 가까이 보는 그림에서 둘레의 다른 핀은 잘리는 대신 숨는다 */
export function framedLabels(stage: Stage): boolean[] {
  const near = stage.near?.length ? stage.near : null, lo = near && [0, 1, 2].map((j) => Math.min(...near.map((p) => p[j])) - 1), hi = near && [0, 1, 2].map((j) => Math.max(...near.map((p) => p[j])) + 1);
  const inside = (p: Vec) => !lo || !hi || p.every((v, j) => v >= lo[j] && v <= hi[j]);
  return stage.labels.map((l) => l.tone !== "tick" && (!!l.hot || l.tone === "do" || inside(l.at)));
}
/** 짚는 자리와 이름표가 달린 물건: 자리마다 가장 작은 것 하나. 이름만 보이고 물건이 잘리면 무엇인지 알 수 없다. 화면보다 큰 것(팔 전체)은 뺀다 */
export function carriers(stage: Stage): Stage["items"] {
  const span = (i: Stage["items"][number]) => { const c = i.prims.flatMap((p) => boxCorners([i.at[0] + p.at[0], i.at[1] + p.at[1], i.at[2] + p.at[2]], p.size)); return [0, 1, 2].map((j) => [Math.min(...c.map((q) => q[j])), Math.max(...c.map((q) => q[j]))]); };
  const all = stage.items.filter((i) => !i.dim && i.prims.length).map((i) => ({ i, s: span(i) })), hit = new Set<Stage["items"][number]>();
  for (const { at, pad } of [...stage.marks.map((m) => ({ at: m.at, pad: 3 })), ...stage.labels.filter((l) => l.tone === "do" || l.tone === "part").map((l) => ({ at: l.at, pad: 9 }))]) { const on = all.filter((x) => (pad === 3 || x.s.every(([a, b]) => b - a <= stage.look.radius * 1.5)) && x.s.every(([a, b], j) => at[j] >= a - pad && at[j] <= b + pad)).sort((a, b) => a.s.reduce((n, [x, y]) => n * (y - x + 1), 1) - b.s.reduce((n, [x, y]) => n * (y - x + 1), 1))[0]; if (on) hit.add(on.i); }
  return [...hit];
}
const itemPoints = (i: Stage["items"][number]): Vec[] => (i.from ? [i.at, i.from] : [i.at]).flatMap((o) => i.prims.flatMap((p) => boxCorners(plus(o, p.at), p.size)));

type Must = { p: Vec; /** 글자 칸의 반(px) */ half?: Size };
const span2 = (must: Must[], v: View) => { let x0 = 1e9, x1 = -1e9, y0 = 1e9, y1 = -1e9; for (const { p, half } of must) { const q = onScreen(p, v), a = half?.[0] ?? 0, b = half?.[1] ?? 0; x0 = Math.min(x0, q.x - a); x1 = Math.max(x1, q.x + a); y0 = Math.min(y0, q.y - b); y1 = Math.max(y1, q.y + b); } return { x0, x1, y0, y1 }; };

/** 다 들어오는 가장 가까운 카메라. 글자 칸은 멀어져도 작아지지 않아 거리를 반씩 좁혀 찾는다 */
function closest(stage: Stage, must: Must[], room: Room): View {
  const dir = unit(stage.look.dir), { right, up } = axes(dir), { w, h } = room, side = (w * (stage.sideLabels ? 0.28 : 0.05)) / 2, top = Math.min(TOP, h * 0.3), low = Math.max(h * 0.025, room.floor);
  const at = (dist: number): { v: View; ok: boolean } => {
    let target = [...stage.look.center] as Vec, v: View = { target, dist, dir, w, h }, ok = false;
    for (let n = 0; n < 9; n++) {
      const b = span2(must, v), k = (2 * TAN * dist) / h;
      target = plus(plus(target, right, ((b.x0 + b.x1) / 2 - w / 2) * k), up, -((b.y0 + b.y1) / 2 - (top + h - low) / 2) * k); v = { ...v, target };
    }
    const b = span2(must, v); ok = b.x0 >= side - 1 && b.x1 <= w - side + 1 && b.y0 >= top - 1 && b.y1 <= h - low + 1;
    return { v, ok };
  };
  const deep = Math.max(1, ...must.map(({ p }) => dot(plus(p, stage.look.center, -1), dir)));
  let lo = deep + 1, hi = Math.max(stage.look.radius * 3, lo * 2); for (let n = 0; n < 8 && !at(hi).ok; n++) hi *= 1.6;
  for (let n = 0; n < 20; n++) { const mid = (lo + hi) / 2; if (at(mid).ok) hi = mid; else lo = mid; }
  return at(hi).v;
}
export function frameStage(stage: Stage, room: Room, sizes: Size[] = stage.labels.map(labelSize)): View {
  const framed = framedLabels(stage), half = (i: number): Size => [sizes[i][0] / 2, sizes[i][1] / 2];
  const words: Must[] = stage.labels.flatMap((l, i) => (!framed[i] ? [] : fixed(l) ? [{ p: l.at, half: half(i) }] : stage.near?.length && l.tone !== "do" ? [] : [{ p: l.at }]));
  const marks: Must[] = stage.marks.flatMap((m) => boxCorners(m.at, m.size).map((p) => ({ p })));
  const all = closest(stage, [...(stage.near?.length ? stage.near : [...stage.items.flatMap(itemPoints), ...(stage.ropes ?? []).flatMap((r) => r.pts)]).map((p) => ({ p })), ...words, ...marks], room);
  // 크게 보기인데 칸이 세로로 길면 가로에 맞춰서는 커지지 않는다: 짚는 곳과 그것이 달린 물건에 다가간다
  if (!room.big || room.w / room.h >= 0.8 || !(stage.marks.length || stage.arrows.length)) return all;
  const pad = Math.max(5, stage.look.radius * 0.1), hot: Must[] = [...stage.marks.flatMap((m) => boxCorners(m.at, m.size, pad)), ...carriers(stage).flatMap(itemPoints), ...(stage.ropes ?? []).filter((r) => r.fresh).flatMap((r) => r.pts), ...stage.items.filter((i) => i.from).flatMap(itemPoints), ...stage.arrows.flatMap((a) => [a.from, a.to])].map((p) => ({ p }));
  const near = closest(stage, [...hot, ...words], room), least = all.dist * (stage.near?.length ? 0.75 : 0.5);
  if (near.dist >= all.dist * 0.92) return all;
  return near.dist >= least ? near : { ...near, dist: least };
}

const AROUND: Array<[number, number]> = [[0, 0], [0, -1], [0, 1], [1, 0], [-1, 0], [1, -1], [-1, -1], [1, 1], [-1, 1], [0, -2], [0, 2], [2, 0], [-2, 0], [1, -2], [-1, -2], [1, 2], [-1, 2], [0, -3], [0, 3], [2, -1], [-2, -1], [2, 1], [-2, 1], [2, -2], [-2, -2], [2, 2], [-2, 2], [0, 4], [0, -4], [1, 3], [-1, 3], [1, -3], [-1, -3], [0, -5], [0, 5], [0, -7], [0, 7], [2, 4], [-2, 4], [2, -4], [-2, -4]];
const RANK = { pin: 0, do: 1, part: 2, tick: 3 };
const cover = (a: Box, b: Box, gap = 0) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x) + gap) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y) + gap);
/** 짚는 자리가 화면에서 덮는 칸 */
export const markBoxes = (stage: Stage, v: View): Box[] => stage.marks.map((m) => { const b = span2(boxCorners(m.at, m.size).map((p) => ({ p })), v); return { x: b.x0, y: b.y0, w: b.x1 - b.x0, h: b.y1 - b.y0 }; });
export type Placed = Box & { /** 가리키는 점 */ px: number; py: number; hide: boolean };

/** 이름표의 자리. last는 지난번에 고른 쪽(돌릴 때 튀지 않게) */
export function placeLabels(stage: Stage, v: View, room: Room, sizes: Size[] = stage.labels.map(labelSize), last: number[] = []): Placed[] {
  const { w, h, floor } = room, out: Placed[] = [], done: Box[] = [], marks = markBoxes(stage, v), tips = stage.arrows.map((a) => onScreen(a.to, v)).map((q): Box => ({ x: q.x - 9, y: q.y - 9, w: 18, h: 18 }));
  const order = stage.labels.map((_, i) => i).sort((a, b) => (fixed(stage.labels[a]) ? 0 : 1) - (fixed(stage.labels[b]) ? 0 : 1) || RANK[stage.labels[a].tone] - RANK[stage.labels[b].tone] || Number(!!stage.labels[b].hot) - Number(!!stage.labels[a].hot));
  const ticks = order.filter((i) => stage.labels[i].tone === "tick");
  for (const i of [...order.filter((i) => stage.labels[i].tone !== "tick"), ...ticks]) {
    const l = stage.labels[i], [lw, lh] = sizes[i], p = onScreen(l.at, v), box = { x: p.x - lw / 2, y: p.y - lh / 2, w: lw, h: lh };
    if (fixed(l)) {
      const cut = box.x < 2 || box.x + lw > w - 2 || box.y < 2 || box.y + lh > h - floor, hide = !p.ahead || cut || (l.tone === "tick" && done.some((r) => cover(box, r) > 0));
      if (!hide) done.push(box); out[i] = { ...box, px: p.x, py: p.y, hide }; continue;
    }
    const side = stage.sideLabels && !l.loose, left = stage.sideLabels === "L" || (stage.sideLabels !== "R" && p.x < w / 2), ax = left ? lw / 2 + EDGE : w - lw / 2 - EDGE;
    const fix = (x: number, y: number): Box => ({ x: Math.min(Math.max(x - lw / 2, EDGE), Math.max(EDGE, w - lw - EDGE)), y: Math.min(Math.max(y - lh / 2, Math.min(48, h * 0.3)), h - lh - floor - 2), w: lw, h: lh });
    const spots = side ? [ax, w - ax].flatMap((x, far) => AROUND.map(([dx, dy]) => ({ b: fix(x, p.y + dy * (lh + 4) + dx * (lh / 2)), add: far * 400 }))) : AROUND.map(([dx, dy]) => ({ b: fix(p.x + dx * (lw * 0.55 + 6), p.y + dy * (lh + 4)), add: 0 }));
    let best = 0, least = Infinity;
    spots.forEach(({ b, add }, k) => {
      const hit = (list: Box[], gap: number) => list.reduce((n, r) => n + Math.min(1, cover(b, r, gap) / Math.min(lw * lh, Math.max(60, r.w * r.h))), 0);
      const cost = Math.hypot(b.x + lw / 2 - (side ? ax : p.x), b.y + lh / 2 - p.y) + add + hit(done, 3) * 6000 + (hit(done, 3) > 0 ? 1500 : 0) + hit(marks, 0) * 1200 + hit(tips, 0) * 250 - (last[i] === k ? 24 : 0);
      if (cost < least) { least = cost; best = k; }
    });
    last[i] = best; const b = spots[best].b; done.push(b); out[i] = { ...b, px: p.x, py: p.y, hide: !p.ahead };
  }
  return out;
}

/** 완성품 형태의 좌표(form)로 지은 장면을 그릴 좌표로 한 번 뒤집는다. 다른 장면은 그대로 둔다 */
export function drawnStage(s: Stage): Stage {
  if (!s.form) return s;
  const y = (p: Vec): Vec => [p[0], -p[1], p[2]], many = (l: Vec[] | undefined) => l?.map(y);
  return {
    ...s, near: many(s.near), sideLabels: s.sideLabels === "L" ? "R" : s.sideLabels === "R" ? "L" : s.sideLabels,
    ropes: s.ropes?.map((r) => ({ ...r, pts: r.pts.map(y) })),
    items: s.items.map((i) => ({ ...i, at: y(i.at), ...(i.from ? { from: y(i.from) } : {}), ...(i.dots ? { dots: many(i.dots) } : {}), prims: i.prims.map((p) => ({ ...p, at: y(p.at) })) })),
    marks: s.marks.map((m) => ({ ...m, at: y(m.at) })), arrows: s.arrows.map((a) => ({ from: y(a.from), to: y(a.to) })), labels: s.labels.map((l) => ({ ...l, at: y(l.at) })),
    look: { ...s.look, center: y(s.look.center), dir: y(s.look.dir) }
  };
}
