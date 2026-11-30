import type { Rule } from "../engine.js";
import type { MeshCtx } from "../mesh/context.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "mesh-unreadable",
  title: "Mesh / STL could not be read",
  source: "STL file structure (binary: 80-byte header, uint32 count, 50 bytes per triangle; ASCII: facet/vertex lines); no threshold",
  assumption: false,
  level: "mesh",
  maxSeverity: "blocked",
  threshold: "blocked when the file cannot be parsed or has no triangles"
};

export const rule: Rule<MeshCtx> = {
  info,
  run(ctx) {
    for (const p of ctx.meshes) if (p.error) ctx.emit(info.id, "blocked", [p.id], ctx.t["mesh-unreadable"].bad({ ref: p.name ?? p.id, why: p.error }));
  }
};
