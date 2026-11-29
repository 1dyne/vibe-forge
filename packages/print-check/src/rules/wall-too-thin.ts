import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { n } from "../messages/format.js";
import { FDM_WALL_BLOCK_LINES, FDM_WALL_WARN_LINES, RESIN_WALL_FREE_MM, RESIN_WALL_SUPPORTED_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "wall-too-thin",
  title: "Wall thinner than the process can print",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `FDM: blocked < ${FDM_WALL_BLOCK_LINES}× nozzle, warning < ${FDM_WALL_WARN_LINES}× nozzle (two perimeters). Resin: warning < ${RESIN_WALL_SUPPORTED_MM} mm (braced) / ${RESIN_WALL_FREE_MM} mm (free-standing)`,
  verifyAgainst: "Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    for (const { f, ref } of featuresOf(ctx.input, "wall")) {
      if (ctx.process.kind === "fdm") {
        const miss = [...missing(f, ["thicknessMm"]), ...(ctx.process.nozzleMm ? [] : ["process.nozzleMm"])];
        if (miss.length) { ctx.skip(info.id, ctx.t.skip(ref, miss)); continue; }
        const t = f.thicknessMm!, nz = ctx.process.nozzleMm!;
        const block = nz * FDM_WALL_BLOCK_LINES, warn = nz * FDM_WALL_WARN_LINES;
        if (t < block) ctx.emit(info.id, "blocked", [ref], ctx.t["wall-too-thin"].thin({ ref, t, min: warn, basis: `${FDM_WALL_BLOCK_LINES}× nozzle ${n(nz)}mm`, blocked: true }));
        else if (t < warn) ctx.emit(info.id, "warning", [ref], ctx.t["wall-too-thin"].thin({ ref, t, min: warn, basis: `${FDM_WALL_WARN_LINES}× nozzle ${n(nz)}mm`, blocked: false }));
      } else {
        const miss = missing(f, ["thicknessMm"]);
        if (miss.length) { ctx.skip(info.id, ctx.t.skip(ref, miss)); continue; }
        const min = f.freeStanding ? RESIN_WALL_FREE_MM : RESIN_WALL_SUPPORTED_MM;
        if (f.thicknessMm! < min) ctx.emit(info.id, "warning", [ref], ctx.t["wall-too-thin"].thin({ ref, t: f.thicknessMm!, min, basis: f.freeStanding ? "resin, free-standing" : "resin, braced", blocked: false }));
      }
    }
  }
};
