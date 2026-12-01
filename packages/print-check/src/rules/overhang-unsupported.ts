import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { CEILING_DEG, FDM_OVERHANG_DEG, RESIN_OVERHANG_DEG } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";
import { SRC } from "../sources.js";

export const info: PrintRuleInfo = {
  id: "overhang-unsupported",
  title: "Overhang steeper than the process can print unsupported",
  source: `FDM: ${SRC.hubsFdm} — "an overhang can usually be printed up to 45° without compromising quality"; ${SRC.prusa} — "between 45 and 60 degrees, depending on your nozzle diameter and settings" (0.4 mm nozzle); ${SRC.cura} — support_angle default 50°. Range 45–60°, 45° chosen. Resin: ${SRC.formlabs} — "Minimum unsupported overhang angle: 10° from level" (= 80° from vertical). The 'blocked at ≥ 85°' ceiling split: assumption`,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `limit ${FDM_OVERHANG_DEG}° from vertical (FDM) / ${RESIN_OVERHANG_DEG}° (resin). Supports not allowed: warning above the limit, blocked at ≥ ${CEILING_DEG}° (flat ceiling). Supports allowed but not planned: info`,
  verifyAgainst: "Only the blocked/warning split at 85° is ours: the guides say supports are needed above the limit and that flat horizontal overhangs do not form (Formlabs, beyond 5 mm), but do not name an angle at which a design is unbuildable"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const limit = ctx.process.kind === "fdm" ? FDM_OVERHANG_DEG : RESIN_OVERHANG_DEG;
    for (const { f, ref, label } of featuresOf(ctx, "overhang")) {
      const miss = [...missing(f, ["angleDeg"]), ...(ctx.process.supportsAllowed === undefined ? ["process.supportsAllowed"] : [])];
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const angle = f.angleDeg!;
      if (angle <= limit || f.supported) continue;
      const m = ctx.t["overhang-unsupported"];
      if (!ctx.process.supportsAllowed) {
        if (angle >= CEILING_DEG) ctx.emit(info.id, "blocked", [ref], m.ceiling({ ref: label, angle }));
        else ctx.emit(info.id, "warning", [ref], m.sag({ ref: label, angle, limit }));
      } else ctx.emit(info.id, "info", [ref], m.plan({ ref: label, angle, limit }));
    }
  }
};
