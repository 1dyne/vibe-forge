import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { SRC } from "../sources.js";
import { NOMINAL_D_MM, SELF_TAP_BITE_MM, SELF_TAP_ENGAGE_D, SELF_TAP_PILOT_MIN, SELF_TAP_WALL_D } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "screw-self-tap",
  title: "Self-tapping screw into printed plastic: pilot, engagement, wall",
  source: `${SRC.hubsEnclosure} — "Subtract 0.25 mm from the diameter of holes if you are wanting the screw or fastener to bite into the case"; "A minimum of 1 hole diameter for the wall thickness around the hole is a good starting point". Minimum pilot and engagement: assumption`,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `warning when pilot > d − ${SELF_TAP_BITE_MM} mm or wall around < ${SELF_TAP_WALL_D}× d (Hubs); warning when pilot < ${SELF_TAP_PILOT_MIN}× d or engagement < ${SELF_TAP_ENGAGE_D}× d (assumptions)`,
  verifyAgainst: "Screw maker's data for thread-forming screws in plastics (EJOT, Würth) for the minimum pilot and engagement; none of the guides opened gives them"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["screw-self-tap"];
    for (const { f, ref, label } of featuresOf(ctx, "screw")) {
      if (f.method !== "self_tap") continue;
      const miss = missing(f, ["screw", "holeDiameterMm"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const dn = NOMINAL_D_MM[f.screw!], d = f.holeDiameterMm!, lo = dn * SELF_TAP_PILOT_MIN, hi = dn - SELF_TAP_BITE_MM;
      if (d < lo || d > hi + 1e-9) ctx.emit(info.id, "warning", [ref], m.pilot({ ref: label, d, screw: f.screw!, lo, hi, small: d < lo }));
      const e = f.engagementMm ?? f.depthMm;
      if (e === undefined) ctx.skip(info.id, ref, label, ["engagementMm"]);
      else if (e < dn * SELF_TAP_ENGAGE_D) ctx.emit(info.id, "warning", [ref], m.engagement({ ref: label, e, min: dn * SELF_TAP_ENGAGE_D }));
      if (f.wallAroundMm === undefined) ctx.skip(info.id, ref, label, ["wallAroundMm"]);
      else if (f.wallAroundMm < dn * SELF_TAP_WALL_D) ctx.emit(info.id, "warning", [ref], m.wall({ ref: label, w: f.wallAroundMm, min: dn * SELF_TAP_WALL_D }));
    }
  }
};
