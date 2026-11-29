import type { Ctx, Rule } from "../engine.js";
import { RESIN_DRAIN_MIN_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "resin-drain-hole",
  title: "Hollow resin part without (adequate) drain holes",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `resin, enclosed hollow: blocked when drainHoleDiameterMm = 0 (no drain hole); warning when drain hole < ${RESIN_DRAIN_MIN_MM} mm`,
  verifyAgainst: "Formlabs design guide / Formlabs support article on hollowing and drain holes"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    if (ctx.process.kind !== "resin") return;
    const m = ctx.t["resin-drain-hole"];
    for (const part of ctx.input.parts) {
      if (!part.hollow?.enclosed) continue;
      const d = part.hollow.drainHoleDiameterMm;
      if (d === undefined) { ctx.skip(info.id, ctx.t.skip(part.id, ["hollow.drainHoleDiameterMm (0 = none)"])); continue; }
      if (d <= 0) ctx.emit(info.id, "blocked", [part.id], m.none({ ref: part.id }));
      else if (d < RESIN_DRAIN_MIN_MM) ctx.emit(info.id, "warning", [part.id], m.small({ ref: part.id, d, min: RESIN_DRAIN_MIN_MM }));
    }
  }
};
