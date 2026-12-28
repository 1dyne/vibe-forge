import type { HousingRegion, ProductForm, ShapePart } from "./project-types";

// 하우징 부위의 도형에서 바로 나오는 치수(감싸는 상자, 부피). 화면도 읽으므로 node 모듈을 쓰지 않는다. 단위 mm.

export type Box3 = { min: [number, number, number]; max: [number, number, number] };
/** 가운데를 축으로 x·y·z 차례로 돌린 자리 (manifold의 rotate, 3D 화면의 돌림과 같은 약속) */
export function turnPoint([x, y, z]: readonly number[], turn: readonly number[], [cx, cy, cz]: readonly number[] = [0, 0, 0]): [number, number, number] {
  const [a, b, c] = turn.map((d) => (d * Math.PI) / 180); let p = [x - cx, y - cy, z - cz];
  p = [p[0], p[1] * Math.cos(a) - p[2] * Math.sin(a), p[1] * Math.sin(a) + p[2] * Math.cos(a)];
  p = [p[0] * Math.cos(b) + p[2] * Math.sin(b), p[1], -p[0] * Math.sin(b) + p[2] * Math.cos(b)];
  return [p[0] * Math.cos(c) - p[1] * Math.sin(c) + cx, p[0] * Math.sin(c) + p[1] * Math.cos(c) + cy, p[2] + cz];
}
export const turned = (turn: readonly number[] | undefined): turn is readonly number[] => !!turn && turn.some((d) => Math.abs(d % 360) > 1e-6);
/** 돌린 상자를 다시 감싸는 상자 */
export function turnBox(b: Box3, turn: readonly number[] | undefined): Box3 {
  if (!turned(turn)) return b;
  const mid = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2), pts = [0, 1, 2, 3, 4, 5, 6, 7].map((n) => turnPoint([0, 1, 2].map((k) => ((n >> k) & 1 ? b.max : b.min)[k]), turn, mid));
  return { min: [0, 1, 2].map((k) => Math.min(...pts.map((p) => p[k]))) as Box3["min"], max: [0, 1, 2].map((k) => Math.max(...pts.map((p) => p[k]))) as Box3["max"] };
}
/** 돌렸거나 파일로 된 도형: 상자·원기둥으로 셈하는 틀·전개도·두 쪽 몸체가 다루지 못한다 */
export const freeShape = (s: Pick<ShapePart, "rotation" | "mesh">): boolean => !!s.mesh || turned(s.rotation);
export function shapeBox(s: ShapePart): Box3 {
  const [sx, sy, sz] = s.size, [px, py, pz] = s.position;
  return turnBox({ min: [px - sx / 2, py - sy / 2, pz], max: [px + sx / 2, py + sy / 2, pz + sz] }, s.rotation);
}
export function regionBox(region: HousingRegion, form: ProductForm | undefined): Box3 | null {
  const shapes = region.shapeRefs.map((i) => form?.shape[i]).filter((s): s is ShapePart => !!s);
  if (!shapes.length) return null;
  const bs = shapes.map(shapeBox);
  return { min: [0, 1, 2].map((k) => Math.min(...bs.map((b) => b.min[k]))) as Box3["min"], max: [0, 1, 2].map((k) => Math.max(...bs.map((b) => b.max[k]))) as Box3["max"] };
}
export function shapeVolumeMm3(s: ShapePart) {
  const [a, b, c] = s.size;
  if (s.primitive === "box") return a * b * c;
  const r = Math.min(a, b) / 2;
  if (s.primitive === "cylinder") return Math.PI * r * r * c;
  if (s.primitive === "cone") return (Math.PI * r * r * c) / 3;
  return (4 / 3) * Math.PI * (a / 2) * (b / 2) * (c / 2);
}


/** 완성품의 앞이 +y인가 −y인가. 설계의 약속은 앞이 +y지만, 앞을 본다고 적은 화면·센서 창이 −y에 놓인 설계도 있다: 실제로 놓인 쪽을 따른다 */
export function frontOf(form: Pick<ProductForm, "shape" | "features"> | undefined): 1 | -1 {
  if (!form?.shape.length) return 1;
  const ys = form.shape.map(shapeBox).flatMap((b) => [b.min[1], b.max[1]]), mid = (Math.min(...ys) + Math.max(...ys)) / 2;
  const side = (facing: "front" | "back") => (form.features ?? []).filter((f) => f.facing === facing).reduce((n, f) => n + Math.sign(f.position[1] - mid) * (f.kind === "screen" ? 3 : 1), 0);
  return (side("front") || -side("back")) < 0 ? -1 : 1;
}

/**
 * 면을 밖에서 마주 볼 때 그 면의 왼쪽 아래 끝에서 점까지의 거리 [가로, 세로].
 * 윗면은 앞쪽 끝이 아래, 바닥은 아래에서 올려다보아 앞쪽 끝이 위다. front는 frontOf의 값이다.
 */
export function outsideUV(box: Box3, front: 1 | -1, face: "front" | "back" | "left" | "right" | "top" | "bottom", p: readonly number[]): [number, number] {
  const fromLeft = front > 0 ? p[0] - box.min[0] : box.max[0] - p[0], fromBack = front > 0 ? p[1] - box.min[1] : box.max[1] - p[1];
  const W = box.max[0] - box.min[0], D = box.max[1] - box.min[1], z = p[2] - box.min[2];
  switch (face) {
    case "front": return [fromLeft, z];
    case "back": return [W - fromLeft, z];
    case "left": return [p[1] - box.min[1], z];
    case "right": return [box.max[1] - p[1], z];
    case "top": return [fromLeft, D - fromBack];
    case "bottom": return [fromLeft, fromBack];
  }
}
