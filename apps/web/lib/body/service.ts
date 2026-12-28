import { printerFacts } from "../checkers/print";
import { findCard } from "../parts/catalog";
import type { LocalProject } from "../project-types";
import { analyzeUpload } from "../uploads/analyze";
import { readUpload } from "../uploads/service";
import { makeBody, pieceFiles, type MadePiece, type MeshFiles } from "./make";
import { formParts, partsStamp } from "./plan";
import { ShapeError } from "./scad-parse";
import type { BodyDesign, BodyFinding } from "./types";

// 프로젝트에 직접 만든 몸체 모양을 만들고 읽는 곳(서버 전용).

/** 글의 import("upload/id")가 부르는 올린 파일을 미리 읽는다 */
async function meshesOf(project: LocalProject, source: string): Promise<MeshFiles> {
  const out: MeshFiles = new Map();
  for (const [, id] of source.matchAll(/import\s*\(\s*(?:file\s*=\s*)?"upload\/([^"]{1,80})"/g)) {
    if (out.has(`upload/${id}`)) continue; if (out.size >= 6) throw new ShapeError("올린 파일은 6개까지 부를 수 있어요.");
    const got = await readUpload(project, id).catch(() => { throw new ShapeError(`올린 파일 '${id}'를 열지 못했어요. list_shape_uploads로 id를 확인해요.`); }), mesh = analyzeUpload(got.upload.name, new Uint8Array(got.bytes)).mesh;
    if (!mesh) throw new ShapeError(`${got.upload.name}은 삼각형으로 읽지 못해요. STL로 바꿔 올려요.`); out.set(`upload/${id}`, mesh);
  }
  return out;
}

export type BodyDraft = Pick<BodyDesign, "source" | "pieces" | "parts" | "moves" | "touches" | "steps" | "note">;
export async function buildDesign(project: LocalProject, draft: BodyDraft): Promise<{ design: BodyDesign; said: string[] }> {
  const facts = printerFacts(project), tol = facts.printToleranceMm ?? 0.2, form = formParts(project.productForm), known = new Set(draft.parts.map((p) => p.ref));
  // 적지 않은 부품은 완성품 형태의 자리를 쓴다
  const parts = [...draft.parts, ...form.filter((p) => !known.has(p.ref))], { result, said } = await makeBody({ ...draft, parts, printToleranceMm: tol, bedMm: facts.bed ?? null, meshes: await meshesOf(project, draft.source) });
  const cards = new Map((project.build?.blueprint.components ?? []).map((c) => [c.ref, findCard(c.catalogId)?.dimensionsMm] as const)), sort = (v: number[]) => [...v].sort((a, b) => b - a), notes: BodyFinding[] = [];
  for (const p of draft.parts) { const card = cards.get(p.ref), want = form.find((f) => f.ref === p.ref)?.sizeMm ?? (card && card[2] != null ? (card as number[]) : null); if (want && sort(want).some((v, i) => Math.abs(v - sort(p.sizeMm)[i]) > 1)) notes.push({ code: "part-size", severity: "warning", refs: [p.ref], text: `${p.name}의 크기를 ${p.sizeMm.join("×")}mm로 봤는데, 부품 기록에는 ${want.join("×")}mm예요.`, fix: "실물을 재서 맞는 쪽으로 고쳐요." }); }
  if (facts.printToleranceMm == null) result.unchecked.unshift("프린터 오차 (0.2mm로 가정했어요)");
  return { design: { ...draft, parts, printToleranceMm: tol, result: { ...result, findings: [...result.findings, ...notes] }, updatedAt: new Date().toISOString(), stamp: partsStamp(project.productForm) }, said };
}
export async function designFiles(project: LocalProject): Promise<MadePiece[]> { const d = project.bodyDesign; return d ? pieceFiles(d, await meshesOf(project, d.source)) : []; }
