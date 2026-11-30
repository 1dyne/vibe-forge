import type { Rule } from "../engine.js";
import type { MeshCtx } from "../mesh/context.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "mesh-inconsistent-normals",
  title: "Flipped faces or inside-out mesh",
  source: "Geometric definition: on an oriented closed surface each shared edge is traversed once in each direction, and the signed volume is positive; no threshold",
  assumption: false,
  level: "mesh",
  maxSeverity: "warning",
  threshold: "warning when any manifold edge is traversed twice in the same direction, or when the signed volume of a closed mesh is negative. Winding is used, not the stored STL normals"
};

export const rule: Rule<MeshCtx> = {
  info,
  run(ctx) {
    const m = ctx.t["mesh-inconsistent-normals"];
    for (const p of ctx.meshes) {
      const s = p.stats;
      if (!s) continue;
      if (s.inconsistentEdges) ctx.emit(info.id, "warning", [p.id], m.mixed({ ref: p.name ?? p.id, count: s.inconsistentEdges }));
      else if (s.openEdges === 0 && s.nonManifoldEdges === 0 && s.signedVolume < 0) ctx.emit(info.id, "warning", [p.id], m.inverted({ ref: p.name ?? p.id, volume: s.signedVolume }));
    }
  }
};
