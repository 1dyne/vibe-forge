import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { NOMINAL_D_MM, SELF_TAP_ENGAGE_D, SELF_TAP_PILOT_MAX, SELF_TAP_PILOT_MIN, SELF_TAP_WALL_D } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "screw-self-tap",
  title: "Self-tapping screw into printed plastic: pilot, engagement, wall",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `pilot hole ${SELF_TAP_PILOT_MIN}–${SELF_TAP_PILOT_MAX}× nominal diameter; engagement ≥ ${SELF_TAP_ENGAGE_D}× d; wall around ≥ ${SELF_TAP_WALL_D}× d (each: warning)`,
  verifyAgainst: "Screw maker's data for thread-forming screws in plastics (e.g. EJOT PT / Würth plastic screw guides); Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base)"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["screw-self-tap"];
    for (const { f, ref, label } of featuresOf(ctx, "screw")) {
      if (f.method !== "self_tap") continue;
      const miss = missing(f, ["screw", "holeDiameterMm"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const dn = NOMINAL_D_MM[f.screw!], d = f.holeDiameterMm!, lo = dn * SELF_TAP_PILOT_MIN, hi = dn * SELF_TAP_PILOT_MAX;
      if (d < lo || d > hi) ctx.emit(info.id, "warning", [ref], m.pilot({ ref: label, d, screw: f.screw!, lo, hi, small: d < lo }));
      const e = f.engagementMm ?? f.depthMm;
      if (e === undefined) ctx.skip(info.id, ref, label, ["engagementMm"]);
      else if (e < dn * SELF_TAP_ENGAGE_D) ctx.emit(info.id, "warning", [ref], m.engagement({ ref: label, e, min: dn * SELF_TAP_ENGAGE_D }));
      if (f.wallAroundMm === undefined) ctx.skip(info.id, ref, label, ["wallAroundMm"]);
      else if (f.wallAroundMm < dn * SELF_TAP_WALL_D) ctx.emit(info.id, "warning", [ref], m.wall({ ref: label, w: f.wallAroundMm, min: dn * SELF_TAP_WALL_D }));
    }
  }
};
