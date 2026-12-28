import type { HousingRegion, LocalProject, MeshRef, ProductForm, ShapePart } from "./project-types";
import type { MockupPart, MockupSolid, MockupSpec } from "./mockup";
import { UNCHECKED } from "./housing-words";
import { pieceFileId } from "./body/plan";

// 파일로 된 모양(대장이 만든 조각, 사람이 올린 외형 파일)을 형태·정밀 목업·외형 기록·하우징이 가리킨다.
// 이름을 찾지 못해도 거절하지 않는다: 적힌 크기로 자리를 잡고 무엇을 확인하지 못했는지 알린다. 화면도 읽으므로 node 모듈을 쓰지 않는다.

type P = Partial<Pick<LocalProject, "bodyDesign" | "uploads">>;
type V = [number, number, number];

/** 가리키는 파일의 실제 크기 mm. 찾지 못했거나 재지 못했으면 null */
export function meshSize(project: P, ref: MeshRef): V | null {
  if (ref.from === "piece") return project.bodyDesign?.result.pieces.find((p) => p.id === ref.id)?.sizeMm ?? null;
  return project.uploads?.find((u) => u.id === ref.id)?.measure?.sizeMm ?? null;
}
/** 3D 화면이 읽을 STL 주소 (놓인 그대로의 파일 좌표) */
export const meshUrl = (projectId: string, ref: MeshRef): string => ref.from === "piece"
  ? `/api/projects/${encodeURIComponent(projectId)}/workbench/${encodeURIComponent(pieceFileId(ref.id))}?place=model`
  : `/api/projects/${encodeURIComponent(projectId)}/uploads/${encodeURIComponent(ref.id)}?preview=1`;

/** 뽑아 쓰려고 받는 주소. 만든 조각은 뽑는 방향으로 누인 파일이고, 올린 것은 올린 그대로다 */
export const printUrl = (projectId: string, ref: MeshRef): string => meshUrl(projectId, ref).split("?")[0];

/** 크기를 실제 파일에서 채운다. 달라진 것과 찾지 못한 것은 알린다 */
function settle(project: P, name: string, ref: MeshRef, given: V | undefined, notes: string[]): V {
  const real = meshSize(project, ref), what = ref.from === "piece" ? "만든 조각" : "올린 파일";
  if (real) {
    const size = real.map((v) => Math.round(v * 100) / 100) as V;
    if (given && given.some((v, k) => Math.abs(v - size[k]) > 0.5)) notes.push(`${name}: 적힌 크기 ${given.join("×")}mm 대신 ${what}의 실제 크기 ${size.join("×")}mm로 놓았어요.`);
    return size;
  }
  notes.push(`${name}: ${what} '${ref.id}'의 크기를 찾지 못했어요. ${given ? "적힌 크기로 자리만 잡았어요" : "크기를 몰라 10mm 상자로 자리만 잡았어요"}. 모양은 ${UNCHECKED}.`);
  return given ?? [10, 10, 10];
}

type LooseShape = Omit<ShapePart, "size" | "primitive"> & { size?: V; primitive?: ShapePart["primitive"] };
export function settleShapes(project: P, shape: LooseShape[]): { shape: ShapePart[]; notes: string[] } {
  const notes: string[] = [];
  return { shape: shape.map((s) => ({ ...s, primitive: s.primitive ?? "box", size: s.mesh ? settle(project, s.name, s.mesh, s.size, notes) : s.size! })), notes };
}
export function settleMockup(project: P, spec: MockupSpec): { spec: MockupSpec; notes: string[] } {
  const notes: string[] = [];
  const solid = (part: MockupPart) => (s: MockupSolid): MockupSolid => (s.shape === "mesh" ? { ...s, size: settle(project, part.name, { from: s.from, id: s.id }, s.size, notes) } : s);
  return { spec: { ...spec, parts: spec.parts.map((p) => ({ ...p, solids: p.solids.map(solid(p)) })) }, notes };
}

/** 이 부위가 가리키는 파일: 부위에 적힌 것이 먼저, 없으면 부위의 도형에서 */
export const regionMesh = (region: Pick<HousingRegion, "mesh"> & { shapeRefs?: number[] }, form: Pick<ProductForm, "shape"> | undefined): MeshRef | null =>
  region.mesh ?? (region.shapeRefs ?? []).map((i) => form?.shape[i]?.mesh).find((m) => !!m) ?? null;

/** 하우징을 저장할 때: 부위가 가리키는 올린 파일을 그 부위의 제작 파일로 잇는다. 사람이 이미 다른 부위에 이어 둔 파일은 옮기지 않는다 */
export function linkRegionMeshes(p: Pick<LocalProject, "housing" | "productForm" | "uploads">): void {
  for (const r of p.housing?.regions ?? []) {
    const ref = regionMesh(r, p.productForm); if (ref?.from !== "upload") continue;
    const upload = p.uploads?.find((u) => u.id === ref.id);
    if (upload && !upload.regionId) upload.regionId = r.id;
  }
}
export function regionMeshNotes(project: P & Partial<Pick<LocalProject, "productForm">>, regions: Array<Pick<HousingRegion, "name" | "mesh" | "shapeRefs">>): string[] {
  return regions.flatMap((r) => { const ref = regionMesh(r, project.productForm); return ref && !meshSize(project, ref) ? [`${r.name}: ${ref.from === "piece" ? "만든 조각" : "올린 파일"} '${ref.id}'을 찾지 못해서 이 부위의 모양은 ${UNCHECKED}.`] : []; });
}
