import type { Rule } from "../engine.js";
import type { MeshCtx } from "../mesh/context.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "mesh-degenerate-triangles",
  title: "Zero-area triangles",
  source: "Geometric definition (triangle area below 1e-12 mm² or repeated vertex); no threshold",
  assumption: false,
  level: "mesh",
  maxSeverity: "info",
  threshold: "info when any triangle has zero area"
};

export const rule: Rule<MeshCtx> = {
  info,
  run(ctx) {
    for (const p of ctx.meshes) if (p.stats?.degenerate) ctx.emit(info.id, "info", [p.id], ctx.t["mesh-degenerate-triangles"].degenerate({ ref: p.name ?? p.id, count: p.stats.degenerate }));
  }
};
