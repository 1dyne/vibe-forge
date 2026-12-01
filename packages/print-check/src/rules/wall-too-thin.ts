import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { SRC } from "../sources.js";
import { FDM_ENCLOSURE_WALL_MM, FDM_WALL_BLOCK_LINES, FDM_WALL_WARN_LINES, RESIN_WALL_FREE_MM, RESIN_WALL_SUPPORTED_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "wall-too-thin",
  title: "Wall thinner than the process can print (or than an enclosure wall should be)",
  source: `FDM: ${SRC.prusa} — "Walls thinner than one nozzle perimeter are not printable"; 0.4 mm nozzle = 0.45 mm extrusion width; 1/2/3/4 perimeters = 0.45/0.9/1.35/1.8 mm. Also ${SRC.protolabsFdm} — "Unsupported/Supported Walls Minimum 0.8mm" (range 0.8–0.9 mm at 0.4 nozzle; Prusa chosen). Enclosure walls: ${SRC.hubsEnclosure} — "A minimum wall thickness of 2 mm is recommended for all enclosure walls". Resin: ${SRC.formlabs} — minimum supported and unsupported wall thickness "0.2 mm"`,
  assumption: false,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `FDM: blocked < ${FDM_WALL_BLOCK_LINES}× nozzle (one perimeter, 0.45 mm at 0.4), warning < ${FDM_WALL_WARN_LINES}× nozzle (two perimeters, 0.9 mm at 0.4); info when a braced (enclosure) wall is < ${FDM_ENCLOSURE_WALL_MM} mm. Resin: warning < ${RESIN_WALL_SUPPORTED_MM} mm`
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["wall-too-thin"];
    for (const { f, ref, label } of featuresOf(ctx, "wall")) {
      if (ctx.process.kind === "fdm") {
        const miss = [...missing(f, ["thicknessMm"]), ...(ctx.process.nozzleMm ? [] : ["process.nozzleMm"])];
        if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
        const t = f.thicknessMm!, nz = ctx.process.nozzleMm!;
        const block = nz * FDM_WALL_BLOCK_LINES, warn = nz * FDM_WALL_WARN_LINES;
        if (t < block) ctx.emit(info.id, "blocked", [ref], m.thin({ ref: label, t, min: block, basis: ctx.t.label.perimeters(1, nz), blocked: true }));
        else if (t < warn) ctx.emit(info.id, "warning", [ref], m.thin({ ref: label, t, min: warn, basis: ctx.t.label.perimeters(2, nz), blocked: false }));
        else if (f.freeStanding === false && t < FDM_ENCLOSURE_WALL_MM) ctx.emit(info.id, "info", [ref], m.enclosure({ ref: label, t, min: FDM_ENCLOSURE_WALL_MM }));
      } else {
        const miss = missing(f, ["thicknessMm"]);
        if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
        const min = f.freeStanding ? RESIN_WALL_FREE_MM : RESIN_WALL_SUPPORTED_MM;
        if (f.thicknessMm! < min) ctx.emit(info.id, "warning", [ref], m.thin({ ref: label, t: f.thicknessMm!, min, basis: ctx.t.label.resin, blocked: false }));
      }
    }
  }
};
