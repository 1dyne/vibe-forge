import type { BaseCtx } from "../engine.js";
import { MESH_WELD_MM } from "../thresholds.js";
import type { IndexedMesh, MeshInput } from "../types.js";
import { analyzeMesh, type MeshStats } from "./analyze.js";
import { decodeBase64, parseStl } from "./stl.js";

export type PreparedMesh = { id: string; name?: string; material?: string; mesh?: IndexedMesh; stats?: MeshStats; error?: string };
export type MeshCtx = BaseCtx & { meshes: PreparedMesh[] };

function validIndexed(m: IndexedMesh): string | null {
  if (!Array.isArray(m.positions) || !Array.isArray(m.indices)) return "mesh.positions and mesh.indices must be arrays";
  if (m.positions.length % 3 !== 0) return `positions length ${m.positions.length} is not a multiple of 3`;
  if (m.indices.length % 3 !== 0) return `indices length ${m.indices.length} is not a multiple of 3`;
  if (m.indices.length === 0) return "mesh has no triangles";
  const nV = m.positions.length / 3;
  if (m.indices.some((i) => !Number.isInteger(i) || i < 0 || i >= nV)) return "an index points outside positions";
  if (m.positions.some((x) => !Number.isFinite(x))) return "a position is not a finite number";
  return null;
}

export function prepareMeshes(input: MeshInput): PreparedMesh[] {
  return input.parts.map((p) => {
    const base: PreparedMesh = { id: p.id };
    if (p.material) base.material = p.material;
    if (p.name) base.name = p.name;
    let mesh: IndexedMesh | undefined;
    if ("mesh" in p) {
      const err = validIndexed(p.mesh);
      if (err) return { ...base, error: err };
      mesh = p.mesh;
    } else {
      let r;
      if ("stlBase64" in p) {
        let bytes: Uint8Array;
        try { bytes = decodeBase64(p.stlBase64); } catch (e) { return { ...base, error: e instanceof Error ? e.message : String(e) }; }
        r = parseStl(bytes, MESH_WELD_MM);
      } else r = parseStl(p.stlAscii, MESH_WELD_MM);
      if (!r.ok) return { ...base, error: r.error };
      if (r.triangles === 0) return { ...base, error: "STL has no triangles" };
      mesh = r.mesh;
    }
    return { ...base, mesh, stats: analyzeMesh(mesh) };
  });
}
