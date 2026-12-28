import { bodyLayout, servoSpots, wallOf, type Axis, type BodyLayout, type HalfId } from "./build-guide/body-layout";
import { piecesOf } from "./build-guide/mounts";
import { pinsDown, PLUG_ROOM, weightsOf } from "./build-guide/settle";
import { freeShape, shapeBox, type Box3 } from "./housing-geom";
import { isPrint, printToleranceOf, shellSpec, type SolidFile } from "./housing-make";
import { josa } from "./josa";
import { madeByShape } from "./body/plan";
import type { HousingRegion, LocalProject } from "./project-types";

// 조립하는 몸체(로봇처럼 부위가 여럿이고 서보가 드는 것)의 출력물에 실제로 무엇을 내는지 정하는 한 곳.
//
//  - 두 쪽으로 가르는 자리, 두 쪽을 잇는 나사 구멍, 위아래 부위를 잇는 판과 나사 기둥, 서보가 지나는 구멍과 귀의 나사 구멍,
//    날개를 끼우는 홈과 나사 구멍, 선이 지나는 구멍을 하우징 계획과 부품 자리에서 계산한다.
//  - STL(housing-solid), 만들기 단계의 글(steps)과 그림(body-lines), 설계 검사(checkers/body)가 모두 이 답을 쓴다.
//    그래서 단계가 말하는 구멍은 파일에 있고, 파일에 없는 구멍은 단계가 말하지 않는다.
//  - 가장 큰 도형이 상자인 3D 프린트 부위만 다룬다. 계산만 한다(node 모듈 없음). 단위 mm.

type P = LocalProject;
type V = [number, number, number];
/** shapes: 떨어진 조각이 여럿인 부위(팔)에서 이 도형들의 조각에만 */
export type Solid = ({ kind: "box"; box: Box3 } | { kind: "rod"; axis: Axis; at: V; from: number; to: number; r: number }) & { shapes?: number[] };
export type BodyPiece = SolidFile & { shapes: number[]; half?: HalfId };
/** 나사로 잇는 자리: 구멍의 가운데와 나사가 들어가는 방향 */
export type ScrewSpot = { at: V; axis: Axis; /** 나사 머리가 있는 쪽 */ sign: 1 | -1 };
export type BodyRegion = {
  regionId: string; kind: "halves" | "tray" | "blocks"; wall: number; clearanceMm: number;
  pieces: BodyPiece[]; hollow: number[]; front: 1 | -1;
  seam?: { axis: Axis; at: number; halves: [HalfId, HalfId] };
  add: Solid[]; cut: Solid[];
  /** 두 쪽을 잇는 나사: 뒤(아래)쪽에 남는 기둥, 앞(위)쪽에 남는 기둥, 뚫는 것 */
  joint: { back: Solid[]; face: Solid[]; cut: Solid[] } | null;
  /** 맞춤 턱이 비켜야 하는 자리 */ keep: Box3[];
  seamScrews: ScrewSpot[];
  /** 이 부위와 다른 부위를 잇는 나사 자리: 상대 부위 id → 자리 */ joins: Map<string, ScrewSpot[]>;
  /** 귀의 나사 구멍이 있는 서보 */ ears: Set<string>;
  /** 날개를 끼우는 홈과 나사 구멍이 있는 서보 */ horns: Set<string>;
  /** 이 부위 위를 덮는 판 (아래 부위의 윗면보다 좁은 부위가 위에 앉을 때) */ plate?: Box3;
  /** 계획에는 있지만 이 모양에 낼 수 없는 것 */ missing: string[];
};
export type BodyShape = { layout: BodyLayout; regions: Map<string, BodyRegion> };

const AXES: Axis[] = [0, 1, 2];
/** M2 태핑 나사: 물리는 구멍, 지나가는 구멍, 머리 자리, 기둥 */
const SCREW = { pilot: 1.7, pass: 2.4, head: 4.6, post: 7, web: 3, bite: 7 };
const CROWN = 9.5, HORN = 1.6;
const grow = (b: Box3, n: number): Box3 => ({ min: b.min.map((x) => x - n) as V, max: b.max.map((x) => x + n) as V });
const hits = (a: Box3, b: Box3) => AXES.every((k) => a.min[k] < b.max[k] - 0.01 && a.max[k] > b.min[k] + 0.01);
const span = (b: Box3, k: Axis) => b.max[k] - b.min[k];
const center = (b: Box3): V => AXES.map((k) => (b.min[k] + b.max[k]) / 2) as V;
const rodBox = (s: Extract<Solid, { kind: "rod" }>): Box3 => { const b: Box3 = { min: s.at.map((x) => x - s.r) as V, max: s.at.map((x) => x + s.r) as V }; b.min[s.axis] = Math.min(s.from, s.to); b.max[s.axis] = Math.max(s.from, s.to); return b; };
const rod = (axis: Axis, at: V, from: number, to: number, r: number): Extract<Solid, { kind: "rod" }> => ({ kind: "rod", axis, at, from: Math.min(from, to), to: Math.max(from, to), r });

/** 고른 수만큼 되도록 멀리, 좌우가 고르게 흩어진 자리 */
function spread(all: V[], n: number, [u, v]: [Axis, Axis], box: Box3): V[] {
  if (all.length < n) return [];
  const c = center(box), want: Array<[number, number]> = n === 2 ? [[box.min[u], c[v]], [box.max[u], c[v]]] : n === 4 ? [[box.min[u], box.min[v]], [box.max[u], box.min[v]], [box.min[u], box.max[v]], [box.max[u], box.max[v]]] : [];
  const out: V[] = [], far = (p: V) => Math.min(...out.map((q) => Math.hypot(p[u] - q[u], p[v] - q[v])));
  for (const w of want) { const p = [...all].sort((a, b) => Math.hypot(a[u] - w[0], a[v] - w[1]) - Math.hypot(b[u] - w[0], b[v] - w[1]))[0]; if (p && (!out.length || far(p) >= 12)) out.push(p); }
  if (!out.length) out.push([...all].sort((a, b) => Math.hypot(b[u] - c[u], b[v] - c[v]) - Math.hypot(a[u] - c[u], a[v] - c[v]))[0]);
  while (out.length < n) { const p = [...all].sort((a, b) => far(b) - far(a))[0]; if (far(p) < 12) return []; out.push(p); }
  return out;
}
const countOf = (detail?: string) => Number(/나사\s*(\d+)\s*개/.exec(detail ?? "")?.[1] ?? 4);
const cache = new WeakMap<object, WeakMap<object, { build: unknown; uploads: unknown; workflow: unknown; design?: unknown; shape: BodyShape | null }>>();

/** 하우징 계획과 형태가 같으면 같은 답이라 한 번만 계산한다 */
export function bodyShape(project: P): BodyShape | null {
  const { housing, productForm: form } = project; if (!housing || !form) return null;
  const had = cache.get(housing)?.get(form);
  if (had && had.build === project.build && had.uploads === project.uploads && had.workflow === project.workflow && had.design === project.bodyDesign) return had.shape;
  const shape = compute(project);
  if (!cache.has(housing)) cache.set(housing, new WeakMap());
  cache.get(housing)!.set(form, { build: project.build, uploads: project.uploads, workflow: project.workflow, design: project.bodyDesign, shape });
  return shape;
}

function compute(project: P): BodyShape | null {
  const layout = bodyLayout(project), form = project.productForm!, regions = project.housing!.regions; if (!layout) return null;
  const uploaded = new Set((project.uploads ?? []).map((u) => u.regionId)), volume = (i: number) => AXES.reduce<number>((n, k) => n * form.shape[i].size[k], 1);
  const able = (r: HousingRegion) => { const list = r.shapeRefs.filter((i) => form.shape[i]); if (!isPrint(r.method) || r.prepared || uploaded.has(r.id) || !list.length || list.some((i) => freeShape(form.shape[i]))) return false; const big = [...list].sort((a, b) => volume(b) - volume(a))[0]; return form.shape[big].primitive === "box" && list.every((i) => form.shape[i].primitive !== "cone"); };
  const carried = new Set([...layout.carries.values()].map((c) => c.region)), assembled = regions.some((r) => layout.split(r)) || carried.size > 0; if (!assembled) return null;
  const out = new Map<string, BodyRegion>(), holds = new Set([...layout.parts.values()].map((p) => p.shape)), partsIn = (id: string) => [...layout.parts.values()].filter((p) => p.region === id);
  const tol = printToleranceOf(project);

  for (const r of regions) {
    if (!able(r)) continue;
    const wall = wallOf(r), list = r.shapeRefs.filter((i) => form.shape[i]), pieces = piecesOf(project, r), blocks = pieces.length > 1 && pieces.every((p) => p.horn), halves = blocks ? null : layout.split(r), big = Math.max(...list.map(volume));
    const base = { regionId: r.id, front: layout.front, wall, clearanceMm: r.toleranceMm ?? tol ?? 0.3, add: [], cut: [], joint: null, keep: [], seamScrews: [], joins: new Map(), ears: new Set<string>(), horns: new Set<string>(), missing: [] };
    const hollow = blocks ? [] : list.filter((i) => form.shape[i].primitive === "box" && Math.min(...form.shape[i].size) > wall * 3 + 4 && (volume(i) >= big * 0.99 || holds.has(i)));
    if (blocks) {
      const files = pieces.flatMap((p) => (p.joint ? [{ name: p.joint.stay, shapes: p.shapes.filter((i) => i !== p.joint!.shape) }, { name: p.joint.name, shapes: [p.joint.shape] }] : [{ name: p.name, shapes: p.shapes }]));
      out.set(r.id, { ...base, kind: "blocks", hollow, pieces: files.map((f, i) => ({ piece: `body-${i + 1}` as const, label: f.name, suffix: f.name.replace(/\s+/g, "-"), shapes: f.shapes })) });
    } else if (hollow.length && halves) {
      const axis: Axis = halves[0] === "back" ? 1 : 2, names = halves.map((h) => ({ front: "앞쪽 조각", back: "뒤쪽 조각", top: "위쪽 조각", bottom: "아래쪽 조각" })[h]);
      out.set(r.id, { ...base, kind: "halves", hollow, seam: { axis, at: layout.seam(r), halves }, pieces: halves.map((h, i) => ({ piece: (i ? "body-b" : "body-a") as "body-a" | "body-b", label: names[i], suffix: names[i].replace(" ", "-"), shapes: list, half: h })) });
    } else if (hollow.length) out.set(r.id, { ...base, kind: "tray", hollow, pieces: [{ piece: "body-1", label: "위가 열린 통", suffix: "통", shapes: list }] });
  }

  // 서보: 몸통이 벽을 지나는 구멍과 귀의 나사 구멍(벽에 붙인 기둥), 날개를 끼우는 홈과 나사 구멍
  for (const p of layout.parts.values()) {
    if (!p.shaft || !p.lead) continue;
    const own = out.get(p.region), room = shapeBox(form.shape[p.shape]), s = servoSpots(p, room), { k, up } = s, face = up > 0 ? room.max[k] : room.min[k], tight = grow(p.box, 0.4), name = p.name;
    if (own) {
      own.keep.push(grow(p.box, 1));
      const slot: Box3 = { min: [...tight.min], max: [...tight.max] }; if (up > 0) slot.max[k] = face + 1; else slot.min[k] = face - 1;
      if (own.kind === "blocks") {
        // 속이 찬 조각: 서보가 드는 홈과, 선이 나가는 틈
        const shapes = [p.shape]; own.cut.push({ kind: "box", box: slot, shapes });
        const lead: Box3 = { min: [...tight.min], max: [...tight.max] }, l = s.l; if (p.lead.sign > 0) lead.max[l] = room.max[l] + 1; else lead.min[l] = room.min[l] - 1;
        const c = center(p.box); lead.min[s.w] = c[s.w] - 3; lead.max[s.w] = c[s.w] + 3; if (up > 0) lead.max[k] = p.box.min[k] + 8; else lead.min[k] = p.box.max[k] - 8; own.cut.push({ kind: "box", box: lead, shapes });
        if (s.roomy) {
          // 귀가 드는 턱과, 바깥(축 쪽)에서 넣는 나사 구멍
          const at = s.at(s.h - 10)[k], step: Box3 = { min: [...tight.min], max: [...tight.max] }; step.min[l] = c[l] - s.span / 2 - 0.4; step.max[l] = c[l] + s.span / 2 + 0.4; if (up > 0) { step.min[k] = at; step.max[k] = face + 1; } else { step.max[k] = at; step.min[k] = face - 1; }
          own.cut.push({ kind: "box", box: step, shapes }, ...s.ears.map((e) => ({ ...rod(k, [...e] as V, at, at - up * 7, 0.8), shapes }))); own.ears.add(p.ref);
        } else own.missing.push(`${name}: ${josa(form.shape[p.shape].name ?? "조각", "이가")} 좁아서 귀의 나사 구멍을 낼 수 없어요`);
      } else if (own.kind === "tray" && k === 2 && up > 0) own.missing.push(`${name}: 위가 열린 통이라 서보의 귀를 나사로 고정할 벽이 없어요`);
      else {
        own.cut.push({ kind: "box", box: slot });
        if (!s.roomy) own.missing.push(`${name}: 양쪽 귀를 나사로 고정할 자리가 없어요`);
        else {
          // 귀가 닿는 면(귀의 바깥쪽)에서 벽 밖 2.5mm까지 나사가 물리는 기둥
          for (const e of s.ears) { const seat = s.at(s.h - 7.5)[k], tip = face + up * 2.5, q = [...e] as V; own.add.push(rod(k, q, seat, tip, 2.5)); own.cut.push(rod(k, q, seat - up * 0.1, tip - up * 0.6, 0.8)); own.keep.push(rodBox(rod(k, q, s.at(s.h - 10)[k] - up * 8, face, 3.5))); }
          own.ears.add(p.ref);
        }
      }
    }
    const to = layout.carries.get(p.ref), mate = to && out.get(to.region);
    if (!to || !mate || !to.shapes.length) continue;
    const bs = to.shapes.map((i) => shapeBox(form.shape[i])), c = s.horn, near = up > 0 ? Math.min(...bs.map((b) => b.min[k])) : Math.max(...bs.map((b) => b.max[k])), end = up > 0 ? Math.max(...bs.map((b) => b.max[k])) : Math.min(...bs.map((b) => b.min[k])), seat = c[k] - up * HORN, gap = (near - c[k]) * up;
    const inside = AXES.every((x) => x === k || (c[x] >= Math.min(...bs.map((b) => b.min[x])) + 4 && c[x] <= Math.max(...bs.map((b) => b.max[x])) - 4));
    if (!inside || gap > 12) { mate.missing.push(`${name}: 날개가 ${regionName(regions, to.region)}에 닿지 않아 끼울 자리를 낼 수 없어요`); continue; }
    const web = seat + up * (HORN + 0.4 + 2.4), only = mate.kind === "blocks";
    // 조각이 서보 쪽으로 더 나와 있으면 날개 자리까지 깎는다
    if (gap < 0) mate.cut.push({ kind: "box", box: ((): Box3 => { const b: Box3 = { min: AXES.map((x) => Math.min(...bs.map((q) => q.min[x])) - 1) as V, max: AXES.map((x) => Math.max(...bs.map((q) => q.max[x])) + 1) as V }; if (up > 0) b.max[k] = seat; else b.min[k] = seat; return b; })(), shapes: to.shapes });
    mate.add.push({ ...rod(k, [...c] as V, seat, only ? web : up > 0 ? Math.max(web, near + 0.5) : Math.min(web, near - 0.5), CROWN), shapes: to.shapes });
    // 날개가 드는 홈: 날개는 선이 나오는 축을 따라 길다
    const slot: Box3 = { min: [...c] as V, max: [...c] as V }, half = Math.min(16, s.L + 4) / 2 + 0.3; slot.min[s.l] -= half; slot.max[s.l] += half; slot.min[s.w] -= 2.4; slot.max[s.w] += 2.4; if (up > 0) { slot.min[k] = seat - 0.1; slot.max[k] = seat + HORN + 0.4; } else { slot.max[k] = seat + 0.1; slot.min[k] = seat - HORN - 0.4; }
    mate.cut.push({ kind: "box", box: slot, shapes: to.shapes }, { ...rod(k, [...c] as V, seat, web + up, 1.2), shapes: to.shapes }, { ...rod(k, [...c] as V, web, only ? end + up : web + up * 30, 2.8), shapes: to.shapes });
    if (!only) { const b = grow({ min: [...c] as V, max: [...c] as V }, 11); mate.keep.push(b); }
    mate.horns.add(p.ref);
  }

  // 이어진 데가 없어 회로가 모인 부위까지 선이 갈 길을 모르는 부위
  if (layout.hub) for (const [id, r] of out) if (id !== layout.hub) { const q = [...layout.parts.values()].find((p) => p.region === id); if (q && !layout.way(id, q).length) r.missing.push(`선 구멍: ${regionName(regions, id)}에서 ${regionName(regions, layout.hub)}까지 선이 지날 자리를 정하지 못했어요. 두 부위가 이어진 데가 없어요`); }
  // 선이 지나는 구멍
  for (const p of layout.parts.values()) for (const o of layout.way(p.region, p)) {
    if (!o.in.length) { const m = `${o.name}: 서보와 날개를 비켜 선이 지날 자리가 없어요`; const r = out.get(o.to) ?? out.get(o.from); if (r && !r.missing.includes(m)) r.missing.push(m); continue; }
    for (const id of o.in) { const r = out.get(id); if (!r) continue; const b: Box3 = { min: o.at.map((x, k) => x - o.size[k] / 2) as V, max: o.at.map((x, k) => x + o.size[k] / 2) as V }, bb = layout.box(id)!, low = Math.abs(o.at[o.axis] - bb.min[o.axis]) < Math.abs(o.at[o.axis] - bb.max[o.axis]); if (low) { b.min[o.axis] = bb.min[o.axis] - 1; b.max[o.axis] = bb.min[o.axis] + r.wall + 0.6; } else { b.max[o.axis] = bb.max[o.axis] + 1; b.min[o.axis] = bb.max[o.axis] - r.wall - 0.6; } if (!r.cut.some((c) => c.kind === "box" && JSON.stringify(c.box) === JSON.stringify(b))) { r.cut.push({ kind: "box", box: b }); r.keep.push(grow(b, 1)); } }
  }
  /** 이 부위 안에서 나사 기둥이 비켜야 하는 것: 부품(서보는 귀까지), 구멍, 창 */
  const busy = (r: BodyRegion): Box3[] => {
    const box = layout.box(r.regionId)!, near = grow(box, 6);
    return [...partsIn(r.regionId).flatMap((p) => { const g = grow(p.box, 0.8); if (p.shaft && p.lead) { const s = servoSpots(p, shapeBox(form.shape[p.shape])); g.min[s.l] = Math.min(g.min[s.l], s.ears[0][s.l] - 3); g.max[s.l] = Math.max(g.max[s.l], s.ears[1][s.l] + 3); } return [g]; }), ...r.keep, ...form.features.filter((f) => AXES.every((k) => f.position[k] >= near.min[k] && f.position[k] <= near.max[k])).map((f): Box3 => { const k: Axis = ["front", "back"].includes(f.facing) ? 1 : ["left", "right"].includes(f.facing) ? 0 : 2, [u, v] = AXES.filter((x) => x !== k), b: Box3 = { min: [...f.position], max: [...f.position] }; b.min[k] -= 6; b.max[k] += 6; b.min[u] -= f.size[0] / 2 + 1; b.max[u] += f.size[0] / 2 + 1; b.min[v] -= f.size[1] / 2 + 1; b.max[v] += f.size[1] / 2 + 1; return b; })];
  };

  for (const r of regions) {
    const me = out.get(r.id); if (!me) continue;
    // 두 쪽을 잇는 나사: 앞(위)쪽 면에서 넣어 뒤(아래)쪽 기둥에 문다
    const self = r.join.find((j) => j.to === r.id);
    if (self?.method === "screw" && me.seam) {
      const { axis: k, at, halves } = me.seam, up = halves[1] === "front" ? layout.front : 1, main = shapeBox(form.shape[[...me.hollow].sort((a, b) => volume(b) - volume(a))[0]]), [u, v] = AXES.filter((x) => x !== k) as [Axis, Axis], face = up > 0 ? main.max[k] : main.min[k], inset = me.wall + 2.8, no = busy(me), n = countOf(self.detail), all: V[] = [];
      const fits = (a: number, b: number) => { const q: V = [0, 0, 0]; q[u] = a; q[v] = b; q[k] = at; const env = rodBox(rod(k, q, at - up * (SCREW.bite + 2), face, SCREW.post / 2 + 0.3)); if (!no.some((x) => hits(env, x))) all.push(q); };
      for (let a = main.min[u] + inset; a <= main.max[u] - inset + 0.01; a += 1) for (const b of [main.min[v] + inset, main.max[v] - inset]) fits(a, b);
      for (let b = main.min[v] + inset; b <= main.max[v] - inset + 0.01; b += 1) for (const a of [main.min[u] + inset, main.max[u] - inset]) fits(a, b);
      const spots = spread(all, n, [u, v], main);
      if (spots.length) {
        const joint = { back: [] as Solid[], face: [] as Solid[], cut: [] as Solid[] };
        for (const q of spots) { joint.back.push(rod(k, q, at, at - up * (SCREW.bite + 1.5), SCREW.post / 2)); joint.face.push(rod(k, q, at, face, SCREW.post / 2)); joint.cut.push(rod(k, q, at + up * 0.1, at - up * SCREW.bite, SCREW.pilot / 2), rod(k, q, at, at + up * (SCREW.web + 0.1), SCREW.pass / 2), rod(k, q, at + up * SCREW.web, face + up, SCREW.head / 2)); }
        me.joint = joint; me.seamScrews = spots.map((q) => { const p = [...q] as V; p[k] = at + up * SCREW.web; return { at: p, axis: k, sign: up as 1 | -1 }; });
      } else me.missing.push(`두 조각을 잇는 나사 구멍 ${n}개를 낼 자리가 없어요`);
    }
  }
  // 위아래로 놓인 두 부위를 잇는 나사: 위 부위의 바닥 판을 아래 부위의 윗면까지 넓히고, 아래 부위에는 나사 기둥을 세운다
  for (const r of regions) for (const j of r.join) {
    const mate = regions.find((x) => x.id === j.to); if (!mate || mate === r || j.method !== "screw") continue;
    const a0 = out.get(r.id), b0 = out.get(mate.id); if (!a0 || !b0 || a0.joins.has(mate.id)) continue;
    const [up, low] = center(layout.box(r.id)!)[2] >= center(layout.box(mate.id)!)[2] ? [a0, b0] : [b0, a0], mainOf = (x: BodyRegion) => (x.hollow.length ? shapeBox(form.shape[[...x.hollow].sort((p, q) => volume(q) - volume(p))[0]]) : null), top = mainOf(up), under = mainOf(low), n = countOf(j.detail);
    const say = (m: BodyRegion) => m.missing.push(`${regionName(regions, up.regionId)}과 ${regionName(regions, low.regionId)}을 잇는 나사 구멍 ${n}개를 낼 자리가 없어요`.replace(/([가-힣])과 /, (_m, c: string) => josa(c, "과와") + " ").replace(/([가-힣])을 잇는/, (_m, c: string) => josa(c, "을를") + " 잇는"));
    if (!top || !under || Math.abs(top.min[2] - under.max[2]) > 2) { say(a0); continue; }
    const thick = Math.max(2.4, up.wall), z = under.max[2], plate: Box3 = { min: [Math.min(under.min[0], top.min[0]), Math.min(under.min[1], top.min[1]), top.min[2]], max: [Math.max(under.max[0], top.max[0]), Math.max(under.max[1], top.max[1]), top.min[2] + thick] };
    const inset = low.wall + 2.8, no = busy(low), over: Box3[] = [grow(top, 0.4), ...regions.filter((x) => x.id !== up.regionId && x.id !== low.regionId).flatMap((x) => x.shapeRefs.filter((i) => form.shape[i]).map((i) => grow(shapeBox(form.shape[i]), 2.5))).filter((b) => b.min[2] < z + 12)], floor = low.kind === "tray" ? under.min[2] + low.wall - 0.1 : z - low.wall - 10, all: V[] = [];
    for (let x = under.min[0] + inset; x <= under.max[0] - inset + 0.01; x += 1) for (let y = under.min[1] + inset; y <= under.max[1] - inset + 0.01; y += 1) {
      const edge = Math.min(x - under.min[0], under.max[0] - x, y - under.min[1], under.max[1] - y) <= inset + 0.6; if (!edge) continue;
      const q: V = [x, y, z], env = rodBox(rod(2, q, floor, z, SCREW.post / 2 + 0.3));
      if (no.some((b) => hits(env, b)) || over.some((b) => x + 2.6 > b.min[0] && x - 2.6 < b.max[0] && y + 2.6 > b.min[1] && y - 2.6 < b.max[1])) continue;
      all.push(q);
    }
    const spots = spread(all, n, [0, 1], under);
    if (!spots.length) { say(a0); continue; }
    const wide = plate.max[0] - plate.min[0] > span(top, 0) + 1 || plate.max[1] - plate.min[1] > span(top, 1) + 1;
    if (wide) { up.plate = plate; up.add.unshift({ kind: "box", box: plate }); }
    for (const q of spots) { low.add.push(rod(2, q, floor, z, SCREW.post / 2)); low.cut.push(rod(2, q, z - 9, z + 0.5, SCREW.pilot / 2)); up.cut.push(rod(2, q, top.min[2] - 1, top.min[2] + thick + 1, SCREW.pass / 2)); }
    const at = spots.map((q): ScrewSpot => ({ at: [q[0], q[1], top.min[2] + thick], axis: 2, sign: 1 }));
    up.joins.set(low.regionId, at); low.joins.set(up.regionId, at);
  }
  return { layout, regions: out };
}
const regionName = (regions: HousingRegion[], id: string) => regions.find((r) => r.id === id)?.name ?? "부위";

/** 이 부위에서 뽑을 파일. 조립하는 몸체가 아니면 null(다른 규칙이 정한다) */
export const bodyFiles = (project: P, regionId: string): BodyPiece[] | null => bodyShape(project)?.regions.get(regionId)?.pieces ?? null;

/** 서보마다 하나: 뚫린 자리 밖에서 다른 부품에 막히는가. 설계 검사가 쓴다 */
export function bodyProblems(project: P): Array<{ code: string; refs: string[]; text: string; fix: string }> {
  const shape = bodyShape(project), form = project.productForm, regions = project.housing?.regions ?? []; if (!shape || !form) return [];
  const { layout } = shape, out: ReturnType<typeof bodyProblems> = [], r1 = (n: number) => Math.round(n * 10) / 10, add = (code: string, refs: string[], text: string, fix: string) => out.push({ code, refs, text, fix });
  const nameOf = (id: string) => regionName(regions, id), AXIS_KO = ["좌우", "앞뒤", "높이"];
  const raw = new Map(form.internals.map((n) => { const turn = n.rotation === 90 || n.rotation === 270, s = turn ? [n.size[1], n.size[0], n.size[2]] : n.size; return [n.ref, { min: [n.position[0] - s[0] / 2, n.position[1] - s[1] / 2, n.position[2]], max: [n.position[0] + s[0] / 2, n.position[1] + s[1] / 2, n.position[2] + s[2]] } as Box3] as const; }));
  const servos = [...layout.parts.values()].filter((p) => p.shaft), sorted = (b: Box3) => AXES.map((k) => span(b, k)).sort((a, b2) => a - b2);
  for (const p of layout.parts.values()) {
    const region = shape.regions.get(p.region), b = raw.get(p.ref); if (!region || !b) continue;
    const room = shapeBox(form.shape[p.shape]), over = AXES.map((k) => { const lo = room.min[k] + region.wall + region.clearanceMm, hi = room.max[k] - region.wall - region.clearanceMm, open = region.kind === "tray" && k === 2; const free = (sign: 1 | -1) => (p.shaft?.axis === k && p.shaft.sign === sign ? 8 : p.window?.dir.axis === k && p.window.dir.sign === sign ? region.clearanceMm : 0); return Math.max(lo - free(-1) - b.min[k], b.max[k] - (open ? room.max[k] : hi) - free(1)); }), worst = Math.max(...over), k = over.indexOf(worst), big = span(b, k as Axis) > span(room, k as Axis) - 2 * region.wall - 2 * region.clearanceMm && p.shaft?.axis !== k;
    if (worst > 0.2) add("body-part-fit", [p.ref], `${josa(p.name, "이가")} ${region.kind === "blocks" ? form.shape[p.shape].name ?? nameOf(p.region) : nameOf(p.region)} 안에 들어가지 않아요. ${AXIS_KO[k]}로 ${r1(worst)}mm 넘쳐요.`, big ? `${josa(form.shape[p.shape].name ?? nameOf(p.region), "을를")} ${AXIS_KO[k]}로 키워요.` : `${josa(p.name, "을를")} 안쪽으로 ${r1(worst)}mm 넘게 옮기거나 ${josa(region.kind === "blocks" ? form.shape[p.shape].name ?? nameOf(p.region) : nameOf(p.region), "을를")} 키워요.`);
  }
  for (const c of form.internals) { if (layout.parts.has(c.ref)) continue; const b = raw.get(c.ref)!, m = center(b), home = regions.filter((r) => shape.regions.has(r.id)).find((r) => { const q = layout.box(r.id)!; return AXES.every((k) => m[k] >= q.min[k] && m[k] <= q.max[k]); }), reg = home && shape.regions.get(home.id), q = home && layout.box(home.id)!; if (!home || !reg || !q) continue; const top = b.max[2] - (reg.kind === "tray" ? q.max[2] : q.max[2] - reg.wall); if (top > 0.2) add("body-part-fit", [c.ref], `${josa(c.label, "이가")} ${nameOf(home.id)} 위로 ${r1(top)}mm 나와요.`, `더 낮게 놓거나 ${josa(nameOf(home.id), "을를")} ${Math.ceil(top)}mm 높여요.`); }
  // 쇠 무게추와 전자 부품 사이: 3mm는 떨어져야 뒷면의 납땜이 닿지 않는다
  for (const w of weightsOf(project)) { const near = form.internals.filter((n) => n.ref !== w.ref && layout.parts.has(n.ref) && ["board", "driver", "breadboard", "display", "distance", "sensor", "module", "battery"].includes(layout.parts.get(n.ref)!.kind)).filter((n) => hits({ min: [w.box.min[0], w.box.min[1], w.box.min[2] - 3], max: [w.box.max[0], w.box.max[1], w.box.max[2] + 3] }, raw.get(n.ref)!)).map((n) => layout.parts.get(n.ref)!); if (!near.length) continue; const space = Math.min(...near.map((p) => { const b = raw.get(p.ref)!; return Math.max(0, b.min[2] - w.box.max[2], w.box.min[2] - b.max[2]); })); add("body-weight-touch", [w.ref, ...near.map((p) => p.ref)], `쇠로 된 무게추와 ${near.map((p) => p.name).join("·")} 사이가 ${r1(space)}mm뿐이에요. 닿으면 합선이 나요.`, "무게추를 전자 부품이 없는 자리로 옮기거나 3mm 넘게 떼요."); }
  for (const p of layout.parts.values()) {
    const region = shape.regions.get(p.region), b = raw.get(p.ref); if (p.kind !== "board" || !region || !b) continue;
    // 핀이 아래로 나온 보드: 선이 꽂힌 채로는 바닥에 눕힐 수 없고, 떠 있게 받칠 기둥은 파일에 없다
    const s = AXES.map((k) => span(b, k)), flat = s[2] < Math.min(s[0], s[1]);
    if (pinsDown(project, p.ref) && flat) add("body-board-flat", [p.ref], `${josa(p.name, "은는")} 핀이 아래로 나와 있고 거기에 선이 꽂혀요. 띄워 받칠 기둥이 없어 바닥에 눕혀 붙일 수 없어요.`, `보드를 벽에 세워 놓을 자리(높이 ${Math.ceil(Math.min(s[0], s[1]))}mm, 깊이 ${Math.ceil(s[2] + PLUG_ROOM - 2)}mm)를 잡거나, 높이 ${PLUG_ROOM}mm 받침 기둥을 세워요.`);
    // 코드를 다시 올릴 USB 구멍
    const covered = regions.some((r) => r.id === p.region ? r.join.some((j) => j.to === r.id) : r.join.some((j) => j.to === p.region) || (regions.find((x) => x.id === p.region)?.join.some((j) => j.to === r.id) ?? false));
    if (covered && !usbOpening(project, p.ref)) add("body-usb-closed", [p.ref], `${p.name}의 USB 단자가 닿는 구멍이 없어요. 코드를 다시 올릴 때마다 몸체를 열어야 해요.`, `USB 단자 앞의 벽에 14×10mm 구멍을 내고, 그 구멍을 ${p.name}에 연결해 적어요.`);
  }
  // 서보와 옆 부품: 귀까지 재서 1mm는 떨어져야 넣을 수 있다
  const reach = (p: (typeof servos)[number]): Box3[] => { const s = servoSpots(p, shapeBox(form.shape[p.shape])), ear: Box3 = { min: [...s.at(0)], max: [...s.at(0)] }; for (const k of AXES) { const n = k === s.l ? s.span / 2 : s.W / 2, c = center(p.box)[k]; if (k !== s.k) { ear.min[k] = c - n; ear.max[k] = c + n; } } const a = s.at(s.h - 10)[s.k], b = s.at(s.h - 7.6)[s.k]; ear.min[s.k] = Math.min(a, b); ear.max[s.k] = Math.max(a, b); return [p.box, ear]; };
  servos.forEach((p, i) => { for (const q of [...servos.slice(i + 1), ...[...layout.parts.values()].filter((x) => !x.shaft)]) { if (q.region !== p.region) continue; const A = reach(p), B = q.shaft ? reach(q) : [q.box]; if (A.some((a) => B.some((b) => hits(grow(a, 1), b)))) add("body-parts-touch", [p.ref, q.ref], `${josa(p.name, "과와")} ${josa(q.name, "이가")} 맞닿아요. 서보의 양쪽 귀까지 넣으면 자리가 모자라요.`, `둘 사이를 귀까지 재서 1mm 넘게 떼요. ${josa(nameOf(p.region), "을를")} 키우면 쉬워요.`); } });
  for (const p of servos) { const model = (ref: string) => project.build?.blueprint.components.find((c) => c.ref === ref)?.valueOrModel, bulk = (v: number[]) => v[0] * v[1] * v[2], full = servos.filter((q) => q !== p && model(q.ref) && model(q.ref) === model(p.ref)).map((q) => sorted(raw.get(q.ref)!)).sort((a, b) => bulk(b) - bulk(a))[0], mine = sorted(raw.get(p.ref)!); if (full && bulk(mine) < bulk(full) * 0.6) add("body-servo-size", [p.ref], `${p.name}의 크기가 작게 적혀 있어요. 같은 서보가 다른 곳에는 ${full.map(r1).join("×")}mm예요.`, "실제 크기로 고치고, 그 부품이 드는 조각도 함께 키워요."); }
  // 날개 나사를 넣을 길이 부품에 막히는가
  for (const p of servos) { const to = layout.carries.get(p.ref), mate = to && shape.regions.get(to.region); if (!mate || mate.kind !== "blocks" || !mate.horns.has(p.ref)) continue; const s = servoSpots(p, shapeBox(form.shape[p.shape])), path = rodBox(rod(s.k, s.horn, s.horn[s.k], s.horn[s.k] + s.up * 60, 2.8)); for (const q of layout.parts.values()) if (q.region === mate.regionId && q !== p && hits(path, q.box)) add("body-screw-blocked", [p.ref, q.ref], `${josa(q.name, "이가")} ${p.name}의 날개 나사를 넣을 길을 막아요.`, `${josa(q.name, "을를")} 어깨에서 더 멀리 옮겨요.`); }
  for (const r of shape.regions.values()) for (const m of r.missing) if (!out.some((x) => x.text.endsWith(`: ${m}.`))) add("body-feature-missing", [r.regionId], `${nameOf(r.regionId)}: ${m}.`, /구멍: |선 구멍/.test(m) && /선이 지/.test(m) ? "두 부위의 이음을 하우징 계획에 적거나, 부품을 옮겨 선이 지날 자리를 만들어요." : "부위를 키우거나 부품을 옮겨요. 그대로 두면 만들기 단계는 나사 대신 양면테이프로 고정하라고 해요.");
  // 도형에서 만들 수 없는 부위에 적힌 두 쪽·나사
  for (const r of regions) if (!shape.regions.has(r.id) && isPrint(r.method) && !r.prepared && !madeByShape(project, r) && !(project.uploads ?? []).some((u) => u.regionId === r.id) && r.join.some((j) => j.method === "screw")) add("body-feature-missing", [r.id], `${r.name}: 상자 모양이 아니라 나사 구멍을 파일에 낼 수 없어요.`, "겉모양을 상자로 바꾸거나, 구멍이 있는 외형 파일을 올려요.");
  return out;
}

/** 이 부위의 출력물에 난 것을 달그락이 아는가. 올린 파일·기성품·손으로 자르는 재료는 모른다(그래서 구멍이 있다고도 없다고도 하지 않는다) */
export const madeHere = (project: P, r: HousingRegion): boolean => isPrint(r.method) && !r.prepared && !madeByShape(project, r) && !(project.uploads ?? []).some((u) => u.regionId === r.id);
/** 두 쪽으로 나뉘어 나오는 부위인가: 계획에 두 쪽이라고 적혀 있어도 파일이 한 덩어리면 아니다 */
export function halvesOf(project: P, layout: BodyLayout | null, r: HousingRegion): [HalfId, HalfId] | null {
  const halves = layout?.split(r) ?? null; if (!halves || !madeHere(project, r)) return halves;
  return bodyShape(project)?.regions.get(r.id)?.seam || (project.productForm && shellSpec(r, project.productForm, null).applies) ? halves : null;
}

/** 보드의 USB 단자로 난 겉의 구멍. 없으면 null */
export const usbOpening = (project: Pick<P, "productForm">, ref: string) => project.productForm?.features?.find((f) => f.kind === "port" && f.linkedRef === ref && !/랜|카드|SD/i.test(f.name)) ?? project.productForm?.features?.find((f) => f.kind === "port" && !f.linkedRef && /USB/i.test(f.name)) ?? null;

export type PrintPiece = { name: string; regionId: string; shapes: number[]; half?: HalfId };
/** 뽑아 받을 조각의 이름과 수. 상상하기·준비하기·만들기가 모두 이 이름으로 부른다. 조립하는 몸체가 아니면 부위마다 하나 */
export function printPieces(project: P): PrintPiece[] {
  const shape = bodyShape(project), own = (project.bodyDesign?.pieces ?? []).map((p): PrintPiece => ({ name: p.name, regionId: p.regionId ?? "", shapes: [] }));
  return [...own, ...(project.housing?.regions ?? []).filter((r) => isPrint(r.method) && !r.prepared && !madeByShape(project, r)).flatMap((r): PrintPiece[] => {
    const made = shape?.regions.get(r.id); if (!made) return [{ name: r.name, regionId: r.id, shapes: r.shapeRefs }];
    return made.pieces.map((p) => ({ name: made.kind === "halves" ? `${r.name} ${p.label}` : made.kind === "blocks" ? p.label : r.name, regionId: r.id, shapes: p.shapes, ...(p.half ? { half: p.half } : {}) }));
  })];
}
/** 앞뒤 두 쪽을 한 덩어리로 묶은 조각(치수 그림용). 조립하는 몸체가 아니면 빈 목록 */
export function wholePieces(project: P): Array<{ name: string; shapes: number[] }> {
  if (!bodyShape(project)) return [];
  const regions = project.housing?.regions ?? [], seen = new Set<string>();
  return printPieces(project).filter((p) => p.shapes.length).filter((p) => !p.half || (!seen.has(p.regionId) && !!seen.add(p.regionId))).map((p) => ({ name: p.half ? regionName(regions, p.regionId) : p.name, shapes: p.shapes }));
}
