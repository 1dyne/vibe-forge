import { featuresOf, type Ctx, type Rule } from "../engine.js";
import { SRC } from "../sources.js";
import { FDM_TEXT_STROKE_LINES, RESIN_TEXT_MM, TEXT_DEPTH_LAYERS } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "text-too-small",
  title: "Embossed / engraved text too fine",
  source: `Resin: ${SRC.formlabs} — "Embossed details ... less than 0.1 mm thick and 0.1 mm tall may not be visible"; "Details recessed less than 0.15 mm deep or 0.15 mm wide may fuse". FDM thresholds and the bed-face check: assumption`,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `FDM: stroke blocked < 1× nozzle, warning < ${FDM_TEXT_STROKE_LINES}× nozzle; depth warning < ${TEXT_DEPTH_LAYERS} layers (assumptions). Resin: embossed < ${RESIN_TEXT_MM.emboss} mm or engraved < ${RESIN_TEXT_MM.engrave} mm (stroke or depth) warning (Formlabs). Text on the bed face: warning (assumption)`,
  verifyAgainst: "The FDM pages opened (Hubs FDM guide, Prusa KB, Protolabs FDM) give no text size; check a printer maker's text test or Hubs' design-rules table (its table did not appear in the page text)"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["text-too-small"];
    const fdm = ctx.process.kind === "fdm";
    for (const { f, ref, label } of featuresOf(ctx, "text")) {
      const mode = f.mode;
      if (f.strokeWidthMm === undefined) ctx.skip(info.id, ref, label, ["strokeWidthMm"]);
      else if (fdm && !ctx.process.nozzleMm) ctx.skip(info.id, ref, label, ["process.nozzleMm"]);
      else if (fdm) {
        const nz = ctx.process.nozzleMm!, w = f.strokeWidthMm, min = nz * FDM_TEXT_STROKE_LINES;
        if (w < nz) ctx.emit(info.id, "blocked", [ref], m.stroke({ ref: label, w, min, blocked: true, mode }));
        else if (w < min) ctx.emit(info.id, "warning", [ref], m.stroke({ ref: label, w, min, blocked: false, mode }));
      } else if (f.strokeWidthMm < RESIN_TEXT_MM[mode]) ctx.emit(info.id, "warning", [ref], m.stroke({ ref: label, w: f.strokeWidthMm, min: RESIN_TEXT_MM[mode], blocked: false, mode }));
      if (f.depthMm === undefined) ctx.skip(info.id, ref, label, ["depthMm"]);
      else if (fdm && !ctx.process.layerHeightMm) ctx.skip(info.id, ref, label, ["process.layerHeightMm"]);
      else {
        const min = fdm ? ctx.process.layerHeightMm! * TEXT_DEPTH_LAYERS : RESIN_TEXT_MM[mode];
        if (f.depthMm < min) ctx.emit(info.id, "warning", [ref], m.depth({ ref: label, d: f.depthMm, min, mode }));
      }
      if (f.face === "bottom") ctx.emit(info.id, "warning", [ref], m.bottom({ ref: label, mode }));
    }
  }
};
