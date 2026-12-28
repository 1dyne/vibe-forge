import { createHash } from "node:crypto";
import { checkBody, meshOf, onBed, type CheckInput } from "./check";
import { runShapes, ShapeError } from "./scad-run";
import type { BodyDesign, BodyPiece, BodyResult } from "./types";

// 모양을 적은 글 → 조각 → 검사 결과·STL (서버 전용). 파일은 저장하지 않고 글에서 다시 만든다: 같은 글이면 같은 파일이다.

export type MeshFiles = Map<string, { positions: ArrayLike<number>; indices: ArrayLike<number> }>;
const LIMIT = { pieces: 16 };

/** 이진 STL. 바깥에서 볼 때 시계 반대 방향 */
export function binaryStl(mesh: { positions: number[]; indices: number[] }): Uint8Array {
  // 소수 넷째 자리까지만 적는다. 그러면 한 점이 되는 삼각형은 뺀다: 남겨 두면 슬라이서가 "세 면이 만나는 모서리"로 읽는다
  const at = mesh.positions.map((x) => Math.round(x * 1e4) / 1e4 || 0), keyOfPoint = (v: number) => `${at[v * 3]},${at[v * 3 + 1]},${at[v * 3 + 2]}`, keep: number[][] = [];
  for (let i = 0; i < mesh.indices.length; i += 3) { const t = [mesh.indices[i], mesh.indices[i + 1], mesh.indices[i + 2]]; if (new Set(t.map(keyOfPoint)).size === 3) keep.push(t); }
  const out = new Uint8Array(84 + keep.length * 50), view = new DataView(out.buffer); new TextEncoder().encodeInto("dalgrak forge body", out); view.setUint32(80, keep.length, true);
  keep.forEach((t, i) => { const p = t.map((v) => at.slice(v * 3, v * 3 + 3)), u = p[1].map((x, k) => x - p[0][k]), w = p[2].map((x, k) => x - p[0][k]), c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], len = Math.hypot(...c) || 1; [...c.map((x) => x / len), ...p.flat()].forEach((x, k) => view.setFloat32(84 + i * 50 + k * 4, x, true)); });
  return out;
}

export type MadePiece = { id: string; model: Uint8Array; bed: Uint8Array };
const cache = new Map<string, MadePiece[]>();
const keyOf = (source: string, pieces: BodyPiece[]) => createHash("sha256").update(JSON.stringify([source, pieces.map((p) => [p.id, p.print.turn])])).digest("hex");

/** 조각을 만들고 검사까지 한다. 글이 틀리면 ShapeError(몇 번째 줄인지)를 던진다 */
export async function makeBody(input: Omit<CheckInput, "solids" | "shapes"> & { source: string; meshes?: MeshFiles }): Promise<{ result: BodyResult; made: MadePiece[]; said: string[] }> {
  const from = Date.now(); if (!input.pieces.length) throw new ShapeError("뽑을 조각(pieces)이 하나도 없어요."); if (input.pieces.length > LIMIT.pieces) throw new ShapeError(`조각은 ${LIMIT.pieces}개까지예요.`);
  const run = await runShapes(input.source, { meshes: input.meshes });
  try {
    const solids = new Map(input.pieces.map((p) => [p.id, run.solid(p.id)])), made = input.pieces.map((p) => ({ id: p.id, model: binaryStl(meshOf(solids.get(p.id))), bed: binaryStl(meshOf(onBed(solids.get(p.id), p))) }));
    const result = await checkBody({ ...input, solids, shapes: new Map(input.parts.flatMap((p) => (p.module ? [[p.ref, run.solid(p.module)] as const] : []))) }); remember(keyOf(input.source, input.pieces), made);
    return { result: { ...result, seconds: Math.round((Date.now() - from) / 100) / 10 }, made, said: run.said };
  } finally { run.dispose(); }
}
const remember = (key: string, made: MadePiece[]) => { cache.delete(key); cache.set(key, made); while (cache.size > 6) cache.delete(cache.keys().next().value!); };

/** 저장된 모양의 조각 파일들. 검사는 다시 하지 않는다 */
export async function pieceFiles(design: Pick<BodyDesign, "source" | "pieces">, meshes?: MeshFiles): Promise<MadePiece[]> {
  const key = keyOf(design.source, design.pieces), old = cache.get(key); if (old) { remember(key, old); return old; }
  const run = await runShapes(design.source, { meshes });
  try { const made = design.pieces.map((p) => { const s = run.solid(p.id); return { id: p.id, model: binaryStl(meshOf(s)), bed: binaryStl(meshOf(onBed(s, p))) }; }); remember(key, made); return made; } finally { run.dispose(); }
}

