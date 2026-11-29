import type { Rule } from "../engine.js";
import type { MeshCtx } from "../mesh/context.js";
import type { PrintRuleInfo, Vec3 } from "../types.js";
import { bedFit } from "./bed-size-exceeded.js";

export const info: PrintRuleInfo = {
  id: "mesh-bed-size",
  title: "Mesh bounding box larger than the build volume",
  source: "Geometry against the printer's stated build volume (process.bedMm); no external threshold",
  assumption: false,
  level: "mesh",
  maxSeverity: "blocked",
  threshold: "blocked when the axis-aligned bounding box does not fit the bed in either XY orientation; info when it fits only rotated 90°"
};

export const rule: Rule<MeshCtx> = {
  info,
  run(ctx) {
    const bed = ctx.process.bedMm;
    for (const p of ctx.meshes) {
      if (!p.stats) continue;
      if (!bed) { ctx.skip(info.id, p.id, p.name ?? p.id, ["process.bedMm"]); continue; }
      const { min, max } = p.stats.bbox;
      const size: Vec3 = [max[0] - min[0], max[1] - min[1], max[2] - min[2]];
      const fit = bedFit(size, bed);
      if (fit === 2) ctx.emit(info.id, "blocked", [p.id], ctx.t["bed-size-exceeded"].tooBig({ ref: p.name ?? p.id, size, bed }));
      else if (fit === 1) ctx.emit(info.id, "info", [p.id], ctx.t["bed-size-exceeded"].rotate({ ref: p.name ?? p.id, size, bed }));
    }
  }
};
