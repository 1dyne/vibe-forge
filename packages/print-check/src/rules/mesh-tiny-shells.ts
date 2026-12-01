import type { Rule } from "../engine.js";
import type { MeshCtx } from "../mesh/context.js";
import { MESH_TINY_SHELL_MM3 } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "mesh-tiny-shells",
  title: "Tiny disconnected shells",
  source: null,
  assumption: true,
  level: "mesh",
  maxSeverity: "warning",
  threshold: `warning when a part has more than one shell and a shell has |volume| < ${MESH_TINY_SHELL_MM3} mm³ or a bounding-box diagonal below 2× nozzle (FDM)`,
  verifyAgainst: "No guide opened mentions loose shells; slicer documentation (PrusaSlicer/Cura) would be the source"
};

export const rule: Rule<MeshCtx> = {
  info,
  run(ctx) {
    const minDiag = ctx.process.kind === "fdm" && ctx.process.nozzleMm ? ctx.process.nozzleMm * 2 : 0;
    for (const p of ctx.meshes) {
      const s = p.stats;
      if (!s || s.shells.length < 2) continue;
      const tiny = s.shells.filter((sh) => Math.abs(sh.volume) < MESH_TINY_SHELL_MM3 || sh.diagonal < minDiag).length;
      if (tiny) ctx.emit(info.id, "warning", [p.id], ctx.t["mesh-tiny-shells"].tiny({ ref: p.name ?? p.id, count: tiny, total: s.shells.length }));
    }
  }
};
