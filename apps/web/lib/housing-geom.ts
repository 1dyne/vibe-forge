import type { HousingRegion, ProductForm, ShapePart } from "./project-types";

// 하우징 부위의 도형에서 바로 나오는 치수(감싸는 상자, 부피). 화면도 읽으므로 node 모듈을 쓰지 않는다. 단위 mm.

export type Box3 = { min: [number, number, number]; max: [number, number, number] };
export function shapeBox(s: ShapePart): Box3 {
  const [sx, sy, sz] = s.size, [px, py, pz] = s.position;
  return { min: [px - sx / 2, py - sy / 2, pz], max: [px + sx / 2, py + sy / 2, pz + sz] };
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
