import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { SRC } from "../sources.js";
import { FDM_PIN_BLOCK_LINES, FDM_PIN_WARN_MM, PIN_SLENDER_RATIO, RESIN_WIRE } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "pin-too-thin",
  title: "Thin or slender pin",
  source: `FDM: ${SRC.hubsFdm} — "Smaller diameter pins (less than 5mm diameter) can be made up of only perimeter prints with no infill ... resulting in a weak connection susceptible to breaking". Resin: ${SRC.formlabs} — minimum vertical-wire diameter "0.3 mm" for a 7 mm-tall wire, "0.6 mm" for a 30 mm-tall wire. FDM 'blocked below 2× nozzle' and FDM slenderness: assumption`,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `FDM: warning < ${FDM_PIN_WARN_MM} mm (Hubs); blocked < ${FDM_PIN_BLOCK_LINES}× nozzle and warning when length / diameter > ${PIN_SLENDER_RATIO} (assumptions). Resin: warning when diameter < 0.3 mm (height ≤ 7 mm) or < 0.6 mm (height ≤ 30 mm) (Formlabs)`,
  verifyAgainst: "No guide opened gives an FDM pin slenderness limit or an absolute FDM minimum pin diameter (Hubs only says < 5 mm is weak). Check a printer maker's feature-size test data"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["pin-too-thin"];
    for (const { f, ref, label } of featuresOf(ctx, "pin")) {
      const fdm = ctx.process.kind === "fdm";
      const miss = [...missing(f, ["diameterMm"]), ...(fdm && !ctx.process.nozzleMm ? ["process.nozzleMm"] : [])];
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const d = f.diameterMm!, vertical = fdm && f.axis === "vertical";
      if (fdm) {
        const block = ctx.process.nozzleMm! * FDM_PIN_BLOCK_LINES;
        if (d < block) ctx.emit(info.id, "blocked", [ref], m.thin({ ref: label, d, min: FDM_PIN_WARN_MM, blocked: true, vertical }));
        else if (d < FDM_PIN_WARN_MM) ctx.emit(info.id, "warning", [ref], m.thin({ ref: label, d, min: FDM_PIN_WARN_MM, blocked: false, vertical }));
        if (f.heightMm === undefined) ctx.skip(info.id, ref, label, ["heightMm"]);
        else if (f.heightMm / d > PIN_SLENDER_RATIO) ctx.emit(info.id, "warning", [ref], m.slender({ ref: label, h: f.heightMm, d, max: PIN_SLENDER_RATIO }));
      } else {
        if (f.heightMm === undefined) { ctx.skip(info.id, ref, label, ["heightMm"]); continue; }
        const row = RESIN_WIRE.find((r) => f.heightMm! <= r.maxHeightMm);
        const min = row ? row.minDiameterMm : RESIN_WIRE[RESIN_WIRE.length - 1]!.minDiameterMm;
        if (!row) { if (f.heightMm / d > 30 / 0.6) ctx.emit(info.id, "warning", [ref], m.slender({ ref: label, h: f.heightMm, d, max: 50 })); }
        else if (d < min) ctx.emit(info.id, "warning", [ref], m.thin({ ref: label, d, min, blocked: false, vertical: false }));
      }
    }
  }
};
