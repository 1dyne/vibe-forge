import type { Rule } from "../engine.js";
import type { MeshCtx } from "../mesh/context.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "mesh-not-watertight",
  title: "Mesh not watertight / not manifold",
  source: "Geometric definition of a closed 2-manifold surface: every edge is shared by exactly two triangles; no threshold",
  assumption: false,
  level: "mesh",
  maxSeverity: "warning",
  threshold: "warning when any edge is used by one triangle (open) or by more than two (non-manifold). Vertices are welded at 0.0001 mm first"
};

export const rule: Rule<MeshCtx> = {
  info,
  run(ctx) {
    for (const p of ctx.meshes) {
      if (!p.stats) continue;
      const { openEdges: open, nonManifoldEdges: nonManifold } = p.stats;
      if (open || nonManifold) ctx.emit(info.id, "warning", [p.id], ctx.t["mesh-not-watertight"].open({ ref: p.name ?? p.id, open, nonManifold }));
    }
  }
};
