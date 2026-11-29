import { featuresOf, type Ctx, type Rule } from "../engine.js";
import { FDM_TEXT_STROKE_LINES, RESIN_TEXT_DEPTH_MM, RESIN_TEXT_STROKE_MM, TEXT_DEPTH_LAYERS } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "text-too-small",
  title: "Embossed / engraved text too fine",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `FDM: stroke blocked < 1× nozzle, warning < ${FDM_TEXT_STROKE_LINES}× nozzle; depth warning < ${TEXT_DEPTH_LAYERS} layers. Resin: stroke < ${RESIN_TEXT_STROKE_MM} mm or depth < ${RESIN_TEXT_DEPTH_MM} mm warning. Text on the bed face: warning`,
  verifyAgainst: "Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["text-too-small"];
    const fdm = ctx.process.kind === "fdm";
    for (const { f, ref, label } of featuresOf(ctx, "text")) {
      const mode = f.mode;
      // stroke
      if (f.strokeWidthMm === undefined) ctx.skip(info.id, ref, label, ["strokeWidthMm"]);
      else if (fdm && !ctx.process.nozzleMm) ctx.skip(info.id, ref, label, ["process.nozzleMm"]);
      else if (fdm) {
        const nz = ctx.process.nozzleMm!, w = f.strokeWidthMm, min = nz * FDM_TEXT_STROKE_LINES;
        if (w < nz) ctx.emit(info.id, "blocked", [ref], m.stroke({ ref: label, w, min, blocked: true, mode }));
        else if (w < min) ctx.emit(info.id, "warning", [ref], m.stroke({ ref: label, w, min, blocked: false, mode }));
      } else if (f.strokeWidthMm < RESIN_TEXT_STROKE_MM) ctx.emit(info.id, "warning", [ref], m.stroke({ ref: label, w: f.strokeWidthMm, min: RESIN_TEXT_STROKE_MM, blocked: false, mode }));
      // depth
      if (f.depthMm === undefined) ctx.skip(info.id, ref, label, ["depthMm"]);
      else if (fdm && !ctx.process.layerHeightMm) ctx.skip(info.id, ref, label, ["process.layerHeightMm"]);
      else {
        const min = fdm ? ctx.process.layerHeightMm! * TEXT_DEPTH_LAYERS : RESIN_TEXT_DEPTH_MM;
        if (f.depthMm < min) ctx.emit(info.id, "warning", [ref], m.depth({ ref: label, d: f.depthMm, min, mode }));
      }
      if (f.face === "bottom") ctx.emit(info.id, "warning", [ref], m.bottom({ ref: label, mode }));
    }
  }
};
