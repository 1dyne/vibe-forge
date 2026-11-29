import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { CEILING_DEG, FDM_OVERHANG_DEG, RESIN_OVERHANG_DEG } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "overhang-unsupported",
  title: "Overhang steeper than the process can print unsupported",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `limit ${FDM_OVERHANG_DEG}° from vertical (FDM) / ${RESIN_OVERHANG_DEG}° (resin). Supports not allowed: warning above the limit, blocked at ≥ ${CEILING_DEG}° (flat ceiling). Supports allowed but not planned: info`,
  verifyAgainst: "Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const limit = ctx.process.kind === "fdm" ? FDM_OVERHANG_DEG : RESIN_OVERHANG_DEG;
    for (const { f, ref } of featuresOf(ctx.input, "overhang")) {
      const miss = [...missing(f, ["angleDeg"]), ...(ctx.process.supportsAllowed === undefined ? ["process.supportsAllowed"] : [])];
      if (miss.length) { ctx.skip(info.id, ctx.t.skip(ref, miss)); continue; }
      const angle = f.angleDeg!;
      if (angle <= limit || f.supported) continue;
      const m = ctx.t["overhang-unsupported"];
      if (!ctx.process.supportsAllowed) {
        if (angle >= CEILING_DEG) ctx.emit(info.id, "blocked", [ref], m.ceiling({ ref, angle }));
        else ctx.emit(info.id, "warning", [ref], m.sag({ ref, angle, limit }));
      } else ctx.emit(info.id, "info", [ref], m.plan({ ref, angle, limit }));
    }
  }
};
