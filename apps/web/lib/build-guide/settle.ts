import type { BodyShape } from "../housing-body";
import { shapeBox, type Box3 } from "../housing-geom";
import { findCard } from "../parts/catalog";
import type { LocalProject } from "../project-types";
import { wallOf, type Axis, type BodyLayout, type BodyPart } from "./body-layout";

// 설계에 적힌 자리(공중에 떠 있거나 무게추와 겹치는 자리)를 손으로 실제로 붙일 수 있는 자리로 고른다.
// 글(steps.ts)과 그림(body-lines.ts)이 같은 답을 쓴다. 출력 파일(housing-body.ts)은 설계의 자리를 그대로 쓴다. 계산만 한다.
//
//  - 쇠로 된 무게추는 바닥에 먼저 놓는다. 전자 부품은 되도록 그 옆으로 비키고, 못 비키면 덮은 테이프 위에 놓는다.
//  - 핀이 아래로 나온 보드는 선이 꽂힌 채로는 바닥에 눕힐 수 없다: 벽에 세우고, 자리가 없으면 핀이 위로 오게 뒤집는다.

type P = Pick<LocalProject, "build" | "housing" | "productForm">;
/** 핀 아래에 꽂힌 점퍼선 머리의 길이 */
export const PLUG_ROOM = 15;
const WEIGHT = /무게추|와셔|추\s*\(|washer|weight/i;
const over = (a: Box3, b: Box3, pad: number, axes: Axis[] = [0, 1, 2]) => axes.every((k) => a.min[k] < b.max[k] + pad && a.max[k] > b.min[k] - pad);
const shift = (b: Box3, k: Axis, by: number): Box3 => { const o: Box3 = { min: [...b.min], max: [...b.max] }; o.min[k] += by; o.max[k] += by; return o; };

/** 전기가 통하는 무게추: 회로에는 없고 자리에만 적혀 있다 */
export function weightsOf(project: P): Array<{ ref: string; label: string; box: Box3 }> {
  const wired = new Set((project.build?.blueprint.components ?? []).map((c) => c.ref));
  return (project.productForm?.internals ?? []).filter((n) => !wired.has(n.ref) && WEIGHT.test(n.label)).map((n) => ({ ref: n.ref, label: n.label, box: { min: [n.position[0] - n.size[0] / 2, n.position[1] - n.size[1] / 2, n.position[2]], max: [n.position[0] + n.size[0] / 2, n.position[1] + n.size[1] / 2, n.position[2] + n.size[2]] } }));
}
/** 핀 두 줄이 아래로 나온 개발 보드에 점퍼선을 꽂아 쓰는가 (납땜하거나 케이블로 잇는 보드는 아니다) */
export function pinsDown(project: P, ref: string): boolean {
  const c = project.build?.blueprint.components.find((x) => x.ref === ref), card = findCard(c?.catalogId); if (!c || c.connection !== "breadboard") return false;
  const xs = (card?.pins ?? []).filter((p) => p.xMm != null).map((p) => p.xMm!); return card?.type === "board" && xs.length >= 10 && Math.max(...xs) - Math.min(...xs) > 14;
}

export function settle(project: P, layout: BodyLayout, made: BodyShape | null): void {
  const form = project.productForm!, regions = project.housing?.regions ?? [], heavy = weightsOf(project);
  for (const r of regions) {
    const file = made?.regions.get(r.id), parts = [...layout.parts.values()].filter((p) => p.region === r.id), box = layout.box(r.id); if (!box || !parts.length || (file && file.kind !== "tray")) continue;
    const big = r.shapeRefs.filter((i) => form.shape[i]).map((i) => shapeBox(form.shape[i])).sort((a, b) => vol(b) - vol(a))[0], wall = wallOf(r), floor = big.min[2] + wall;
    const mine = heavy.filter((w) => over(w.box, big, 0)); let weight: Box3 | null = null;
    if (mine.length) { const w = mine[0].box; weight = { min: [w.min[0], w.min[1], floor], max: [w.max[0], w.max[1], floor + w.max[2] - w.min[2]] }; layout.weights.set(r.id, weight); }
    const posts: Box3[] = (file?.add ?? []).flatMap((s) => (s.kind === "rod" && s.axis === 2 ? [{ min: [s.at[0] - s.r, s.at[1] - s.r, s.from], max: [s.at[0] + s.r, s.at[1] + s.r, s.to] } as Box3] : []));
    const inside = (b: Box3) => ([0, 1] as Axis[]).every((k) => b.min[k] >= big.min[k] + wall - 0.01 && b.max[k] <= big.max[k] - wall + 0.01);
    const clear = (b: Box3, me: BodyPart, pad = 0.5) => inside(b) && !posts.some((q) => over(b, q, pad)) && !parts.some((q) => q !== me && over(b, q.box, pad, [0, 1]));
    for (const p of parts) {
      if (p.shaft || p.window) continue;
      const h = p.box.max[2] - p.box.min[2];
      if ((p.kind === "board") && pinsDown(project, p.ref)) {
        const wide = p.box.max[0] - p.box.min[0], left = (p.box.min[0] + p.box.max[0]) / 2 < (big.min[0] + big.max[0]) / 2, tries = left ? [-1, 1] as const : [1, -1] as const;
        const at = wide < p.box.max[1] - p.box.min[1] && floor + 1 + wide <= big.max[2] ? tries.flatMap((s) => [0, 3, -3, 6, -6, 9, -9].map((dy) => { const b: Box3 = { min: [...p.box.min], max: [...p.box.max] }; b.min[0] = s < 0 ? big.min[0] + wall : big.max[0] - wall - h; b.max[0] = b.min[0] + h; b.min[1] += dy; b.max[1] += dy; b.min[2] = floor + 1; b.max[2] = floor + 1 + wide; const room: Box3 = { min: [...b.min], max: [...b.max] }; if (s < 0) room.max[0] += PLUG_ROOM - 2; else room.min[0] -= PLUG_ROOM - 2; return { b, room, s }; })).find((x) => clear(x.room, p, 0)) : undefined;
        if (at) { p.box = at.b; p.pose = "wall"; p.pins = { axis: 0, sign: -at.s as 1 | -1 }; continue; }
        p.pose = "up";
      }
      // 자리를 아는 단자(전원 잭)는 겉의 구멍에 맞춰 둔다
      if ((form.features ?? []).some((f) => f.kind === "port" && f.linkedRef === p.ref)) continue;
      if (weight && over(p.box, weight, 0.5, [0, 1])) {
        // 무게추 옆으로 조금 비켜 놓을 수 있으면 비킨다
        const moves = ([1, 0] as Axis[]).flatMap((k) => [weight!.min[k] - 1 - p.box.max[k], weight!.max[k] + 1 - p.box.min[k]].map((by) => ({ k, by }))).filter((m) => Math.abs(m.by) <= 12).sort((a, b) => Math.abs(a.by) - Math.abs(b.by)), to = moves.map((m) => shift(p.box, m.k, m.by)).find((b) => clear(b, p));
        if (to) p.box = to; else p.over = true;
      }
      const z = (p.over ? weight!.max[2] : floor) + 1; p.box = shift(p.box, 2, z - p.box.min[2]);
    }
  }
}
const vol = (b: Box3) => (b.max[0] - b.min[0]) * (b.max[1] - b.min[1]) * (b.max[2] - b.min[2]);
