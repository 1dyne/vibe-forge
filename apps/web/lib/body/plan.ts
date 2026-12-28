import { frontOf } from "../housing-geom";
import type { HousingRegion, LocalProject } from "../project-types";
import type { BodyDesign, BodyPart } from "./types";

// 직접 만든 몸체 모양이 프로젝트에서 무엇을 대신하는가. 화면도 읽으므로 node 모듈을 쓰지 않는다.
// 직접 만든 조각이 있으면 도형에서 저절로 만들던 조각은 그 자리를 내준다: 3D 보기·파일·만들기가 모두 이것을 따른다.

type P = Partial<Pick<LocalProject, "bodyDesign" | "productForm" | "housing">>;
const PRINT = new Set(["print_fdm", "print_resin", "print_flex"]);

/** 이 부위(또는 부위의 도형)가 이름으로 가리키는 직접 만든 조각 */
export function ownPiece(project: P, region: Partial<Pick<HousingRegion, "mesh" | "shapeRefs">>) {
  const refs = [region.mesh, ...(region.shapeRefs ?? []).map((i) => project.productForm?.shape[i]?.mesh)];
  return project.bodyDesign?.pieces.find((p) => refs.some((m) => m?.from === "piece" && m.id === p.id));
}
/** 이 부위를 직접 만든 조각이 대신하는가. 조각에 부위가 적혀 있지 않으면 뽑는 부위 모두를 대신한다 */
export function madeByShape(project: P, region: Pick<HousingRegion, "id" | "method"> & Partial<Pick<HousingRegion, "mesh" | "shapeRefs">>): boolean {
  const pieces = project.bodyDesign?.pieces ?? []; if (!pieces.length) return false;
  if (ownPiece(project, region)) return true;
  return pieces.some((p) => p.regionId) ? pieces.some((p) => p.regionId === region.id) : PRINT.has(region.method);
}

const r2 = (n: number) => Math.round(n * 100) / 100;
/** 완성품 형태의 안 부품을 CAD 좌표로. 형태는 거울 좌표라 한 번 뒤집는다: 앞이 +y면 y의 부호를, 앞이 −y로 놓인 설계는 뒤집고 반 바퀴 돌린 셈이라 x의 부호를 바꾼다 */
export function formParts(form: LocalProject["productForm"]): BodyPart[] {
  if (!form) return []; const front = frontOf(form);
  return form.internals.map((n) => { const turn = n.rotation === 90 || n.rotation === 270, [x, y, z] = n.size; return { ref: n.ref, name: n.label, sizeMm: turn ? [y, x, z] : [x, y, z], atMm: [r2(front * n.position[0]), r2(-front * n.position[1]), n.position[2]] }; });
}
/** 검사에 쓴 부품 자리의 표시. 형태의 부품이 바뀌면 달라진다 */
export const partsStamp = (form: LocalProject["productForm"]): string => JSON.stringify((form?.internals ?? []).map((n) => [n.ref, n.size, n.position, n.rotation ?? 0])) + (form?.internals.length && frontOf(form) < 0 ? "|앞 −y" : "");
export const bodyStale = (project: P): boolean => !!project.bodyDesign && project.bodyDesign.stamp !== partsStamp(project.productForm);

export const pieceFileId = (id: string) => `body:${id}`;
/** 내려받는 파일: 조각마다 STL, 그리고 고쳐 쓸 수 있는 원본 글. STL은 서버가 내려받을 때 글에서 다시 만든다 */
export function bodyItems(project: LocalProject): Array<{ id: string; filename: string; mimeType: string; content: string; generate?: { kind: "body-piece"; pieceId: string } }> {
  const d = project.bodyDesign; if (!d) return []; const stem = project.name.replace(/[\\/:*?"<>|\r\n]/g, "-").slice(0, 60) || "dalgeurak", safe = (s: string) => s.replace(/[\\/:*?"<>|\r\n]/g, "-");
  return [...d.pieces.map((p) => ({ id: pieceFileId(p.id), filename: `${stem}-${safe(p.name)}.stl`, mimeType: "model/stl", content: JSON.stringify({ piece: p.id, at: d.updatedAt, print: p.print }), generate: { kind: "body-piece" as const, pieceId: p.id } })), { id: "body:source", filename: `${stem}-몸체 모양.scad`, mimeType: "text/plain; charset=utf-8", content: scadText(d) }];
}
/** OpenSCAD에서 그대로 열리는 글: 끝에 조립한 자리의 조각을 모두 그린다 */
export const scadText = (d: BodyDesign): string => `$fa = 4; $fs = 0.4;\n${d.source.trimEnd()}\n\n// 조립한 모습. 하나만 뽑으려면 나머지 줄을 지워요\n${d.pieces.map((p) => `${p.id}(); // ${p.name}`).join("\n")}\n`;
/** 직접 만든 조각이 모든 부위를 대신하는가 */
export const wholeByShape = (project: P): boolean => !!project.bodyDesign && !project.bodyDesign.pieces.some((p) => p.regionId);

/** 뽑을 조각과 하우징 계획이 다 있고 서로 다른 몸체일 때, 어느 쪽이 지금 것인지 한 줄. 같은 몸체를 가리키거나 하나뿐이면 null */
export function twoBodies(project: P): string | null {
  const regions = project.housing?.regions ?? []; if (!wholeByShape(project) || !regions.some((r) => PRINT.has(r.method))) return null;
  const names = new Set(regions.map((r) => r.name.replace(/\s+/g, ""))), pieces = project.bodyDesign!.pieces;
  return regions.some((r) => ownPiece(project, r)) || pieces.every((p) => names.has(p.name.replace(/\s+/g, ""))) ? null : `지금 뽑을 것은 조각 ${pieces.length}개(${pieces.slice(0, 3).map((p) => p.name).join(", ")}${pieces.length > 3 ? " …" : ""})예요. 하우징 계획은 예전 모양이에요.`;
}

/** 대장이 읽는 요약. 글은 길어서 뺀다(get_body_shapes로 읽는다) */
export function bodyBrief(d: BodyDesign | undefined, stale = false) {
  if (!d) return null;
  return { pieces: d.pieces.map((p) => { const r = d.result.pieces.find((x) => x.id === p.id); return { id: p.id, name: p.name, sizeMm: r?.sizeMm, minWallMm: r?.minWallMm, ...(p.regionId ? { regionId: p.regionId } : {}) }; }), moves: d.moves.map((m) => ({ name: m.name, pieces: m.pieces, to: m.to, kind: m.kind })), parts: d.parts.map((p) => p.ref), findings: d.result.findings, facts: d.result.facts, unchecked: d.result.unchecked, sourceLines: d.source.split("\n").length, stale, updatedAt: d.updatedAt };
}
