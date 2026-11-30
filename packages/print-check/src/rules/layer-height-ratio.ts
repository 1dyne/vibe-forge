import type { Ctx, Rule } from "../engine.js";
import { LAYER_MAX_OF_NOZZLE, LAYER_MIN_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "layer-height-ratio",
  title: "Layer height out of range for the nozzle (FDM)",
  source: "Ultimaker Cura resources/definitions/fdmprinter.def.json at commit 1a221ec29a86960d16a412940becc1f63534c41f (github.com/Ultimaker/Cura): setting layer_height, maximum_value_warning = \"0.8 * min(extruderValues('machine_nozzle_size'))\", minimum_value_warning = \"0.04\"",
  assumption: false,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `warning when layer > ${LAYER_MAX_OF_NOZZLE}× nozzle; info when layer < ${LAYER_MIN_MM} mm (the values at which Cura itself warns)`
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    if (ctx.process.kind !== "fdm") return;
    const { nozzleMm: nozzle, layerHeightMm: layer } = ctx.process;
    const miss = [...(nozzle ? [] : ["process.nozzleMm"]), ...(layer ? [] : ["process.layerHeightMm"])];
    if (miss.length) { ctx.skip(info.id, "process", ctx.t.label.process, miss); return; }
    if (layer! > nozzle! * LAYER_MAX_OF_NOZZLE) ctx.emit(info.id, "warning", ["process"], ctx.t["layer-height-ratio"].tooThick({ layer: layer!, nozzle: nozzle!, max: LAYER_MAX_OF_NOZZLE }));
    else if (layer! < LAYER_MIN_MM) ctx.emit(info.id, "info", ["process"], ctx.t["layer-height-ratio"].tooThin({ layer: layer!, min: LAYER_MIN_MM }));
  }
};
