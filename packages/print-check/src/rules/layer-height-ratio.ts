import type { Ctx, Rule } from "../engine.js";
import { LAYER_MAX_OF_NOZZLE, LAYER_MIN_OF_NOZZLE } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "layer-height-ratio",
  title: "Layer height out of range for the nozzle (FDM)",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `warning when layer > ${LAYER_MAX_OF_NOZZLE}× nozzle; info when layer < ${LAYER_MIN_OF_NOZZLE}× nozzle`,
  verifyAgainst: "Prusa Knowledge Base 'Layer height' article; slicer (PrusaSlicer) layer-height limits per nozzle"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    if (ctx.process.kind !== "fdm") return;
    const { nozzleMm: nozzle, layerHeightMm: layer } = ctx.process;
    const miss = [...(nozzle ? [] : ["process.nozzleMm"]), ...(layer ? [] : ["process.layerHeightMm"])];
    if (miss.length) { ctx.skip(info.id, ctx.t.skip("process", miss)); return; }
    if (layer! > nozzle! * LAYER_MAX_OF_NOZZLE) ctx.emit(info.id, "warning", ["process"], ctx.t["layer-height-ratio"].tooThick({ layer: layer!, nozzle: nozzle!, max: LAYER_MAX_OF_NOZZLE }));
    else if (layer! < nozzle! * LAYER_MIN_OF_NOZZLE) ctx.emit(info.id, "info", ["process"], ctx.t["layer-height-ratio"].tooThin({ layer: layer!, nozzle: nozzle!, min: LAYER_MIN_OF_NOZZLE }));
  }
};
