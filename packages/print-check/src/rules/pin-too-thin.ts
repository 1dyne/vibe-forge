import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { FDM_PIN_BLOCK_LINES, FDM_PIN_WARN_MM, PIN_SLENDER_RATIO, RESIN_PIN_WARN_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "pin-too-thin",
  title: "Thin or slender pin",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `FDM: warning < ${FDM_PIN_WARN_MM} mm, blocked < ${FDM_PIN_BLOCK_LINES}× nozzle. Resin: warning < ${RESIN_PIN_WARN_MM} mm. Any: warning when length / diameter > ${PIN_SLENDER_RATIO}`,
  verifyAgainst: "Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["pin-too-thin"];
    for (const { f, ref } of featuresOf(ctx.input, "pin")) {
      const miss = [...missing(f, ["diameterMm"]), ...(ctx.process.kind === "fdm" && !ctx.process.nozzleMm ? ["process.nozzleMm"] : [])];
      if (miss.length) { ctx.skip(info.id, ctx.t.skip(ref, miss)); continue; }
      const d = f.diameterMm!, vertical = ctx.process.kind === "fdm" && f.axis === "vertical";
      if (ctx.process.kind === "fdm") {
        const block = ctx.process.nozzleMm! * FDM_PIN_BLOCK_LINES;
        if (d < block) ctx.emit(info.id, "blocked", [ref], m.thin({ ref, d, min: FDM_PIN_WARN_MM, blocked: true, vertical }));
        else if (d < FDM_PIN_WARN_MM) ctx.emit(info.id, "warning", [ref], m.thin({ ref, d, min: FDM_PIN_WARN_MM, blocked: false, vertical }));
      } else if (d < RESIN_PIN_WARN_MM) ctx.emit(info.id, "warning", [ref], m.thin({ ref, d, min: RESIN_PIN_WARN_MM, blocked: false, vertical }));
      if (f.heightMm === undefined) ctx.skip(info.id, ctx.t.skip(ref, ["heightMm"]));
      else if (f.heightMm / d > PIN_SLENDER_RATIO) ctx.emit(info.id, "warning", [ref], m.slender({ ref, h: f.heightMm, d, max: PIN_SLENDER_RATIO }));
    }
  }
};
