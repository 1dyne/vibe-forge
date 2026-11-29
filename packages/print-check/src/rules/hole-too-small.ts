import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { FDM_HOLE_BLOCK_LINES, FDM_HOLE_WARN_MM, RESIN_HOLE_WARN_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "hole-too-small",
  title: "Hole too small to print open",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `FDM: warning < ${FDM_HOLE_WARN_MM} mm, blocked < ${FDM_HOLE_BLOCK_LINES}× nozzle. Resin: warning < ${RESIN_HOLE_WARN_MM} mm`,
  verifyAgainst: "Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["hole-too-small"];
    for (const { f, ref, label } of featuresOf(ctx, "hole")) {
      const miss = [...missing(f, ["diameterMm"]), ...(ctx.process.kind === "fdm" && !ctx.process.nozzleMm ? ["process.nozzleMm"] : [])];
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const d = f.diameterMm!;
      if (ctx.process.kind === "fdm") {
        const block = ctx.process.nozzleMm! * FDM_HOLE_BLOCK_LINES;
        if (d < block) ctx.emit(info.id, "blocked", [ref], m.small({ ref: label, d, min: block, blocked: true }));
        else if (d < FDM_HOLE_WARN_MM) ctx.emit(info.id, "warning", [ref], m.small({ ref: label, d, min: FDM_HOLE_WARN_MM, blocked: false }));
      } else if (d < RESIN_HOLE_WARN_MM) ctx.emit(info.id, "warning", [ref], m.small({ ref: label, d, min: RESIN_HOLE_WARN_MM, blocked: false }));
    }
  }
};
