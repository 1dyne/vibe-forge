import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { n } from "../messages/format.js";
import { FDM_WALL_BLOCK_LINES, FDM_WALL_WARN_LINES, RESIN_WALL_FREE_MM, RESIN_WALL_SUPPORTED_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "wall-too-thin",
  title: "Wall thinner than the process can print",
  source: "FDM: Ultimaker Cura resources/definitions/fdmprinter.def.json at commit 1a221ec29a86960d16a412940becc1f63534c41f (github.com/Ultimaker/Cura) — min_feature_size = wall_line_width_0 / 4 ('features thinner than this value will not be printed'), wall_line_count default 2, line_width = machine_nozzle_size. Resin: assumption",
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `FDM: blocked < ${FDM_WALL_BLOCK_LINES}× nozzle (Cura drops it), warning < ${FDM_WALL_WARN_LINES}× nozzle (Cura's default two walls). Resin: warning < ${RESIN_WALL_SUPPORTED_MM} mm (braced) / ${RESIN_WALL_FREE_MM} mm (free-standing)`,
  verifyAgainst: "Resin values: Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    for (const { f, ref, label } of featuresOf(ctx, "wall")) {
      if (ctx.process.kind === "fdm") {
        const miss = [...missing(f, ["thicknessMm"]), ...(ctx.process.nozzleMm ? [] : ["process.nozzleMm"])];
        if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
        const t = f.thicknessMm!, nz = ctx.process.nozzleMm!;
        const block = nz * FDM_WALL_BLOCK_LINES, warn = nz * FDM_WALL_WARN_LINES;
        if (t < block) ctx.emit(info.id, "blocked", [ref], ctx.t["wall-too-thin"].thin({ ref: label, t, min: warn, basis: `${FDM_WALL_BLOCK_LINES}× nozzle ${n(nz)}mm`, blocked: true }));
        else if (t < warn) ctx.emit(info.id, "warning", [ref], ctx.t["wall-too-thin"].thin({ ref: label, t, min: warn, basis: `${FDM_WALL_WARN_LINES}× nozzle ${n(nz)}mm`, blocked: false }));
      } else {
        const miss = missing(f, ["thicknessMm"]);
        if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
        const min = f.freeStanding ? RESIN_WALL_FREE_MM : RESIN_WALL_SUPPORTED_MM;
        if (f.thicknessMm! < min) ctx.emit(info.id, "warning", [ref], ctx.t["wall-too-thin"].thin({ ref: label, t: f.thicknessMm!, min, basis: f.freeStanding ? "resin, free-standing" : "resin, braced", blocked: false }));
      }
    }
  }
};
