import { featuresOf, partMaterial, type Ctx, type Rule } from "../engine.js";
import { SRC } from "../sources.js";
import { HINGE_FDM_MAX_MM, HINGE_FDM_MIN_MM, HINGE_OK_MATERIALS, HINGE_THICKNESS_MAX_MM, HINGE_THICKNESS_MIN_LAYERS } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "living-hinge",
  title: "Living hinge in a brittle material, wrong thickness or wrong orientation",
  source: `FDM thickness: ${SRC.hubsHinge} — "Recommended hinge specifications: 0.4-0.6mm thick with a minimum of two layers"; FDM orientation: same page, "the living hinge should be printed in a single strand of thermoplastic" (top view of the build). Material list, resin thickness range: assumption`,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `FDM: warning outside max(${HINGE_FDM_MIN_MM} mm, ${HINGE_THICKNESS_MIN_LAYERS} layers) … ${HINGE_FDM_MAX_MM} mm, or when not printed flat (Hubs). Any: warning unless material is one of ${HINGE_OK_MATERIALS.join(", ")} (assumption). Resin: warning outside ${HINGE_THICKNESS_MIN_LAYERS} layers … ${HINGE_THICKNESS_MAX_MM} mm (assumption)`,
  verifyAgainst: "The Hubs hinge article says 3D-printed hinges in general last only a few cycles (it shows a working PLA hinge, SLS hinges ~30–50 cycles) but gives no material pass/fail list; its 0.3–0.8 mm range is for SLS, not resin. Check a resin maker's flexible-resin guide"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["living-hinge"];
    for (const { part, f, ref, label } of featuresOf(ctx, "livingHinge")) {
      const mat = partMaterial(ctx, part);
      if (!mat.name) ctx.skip(info.id, ref, label, ["material"]);
      else if (!mat.key) ctx.skip(info.id, ref, label, ["material"], { kind: "unknownMaterial", material: mat.name });
      else if (!HINGE_OK_MATERIALS.includes(mat.key)) ctx.emit(info.id, "warning", [ref], m.material({ ref: label, mat: mat.key }));
      const fdm = ctx.process.kind === "fdm";
      if (f.thicknessMm === undefined) ctx.skip(info.id, ref, label, ["thicknessMm"]);
      else if (!ctx.process.layerHeightMm) ctx.skip(info.id, ref, label, ["process.layerHeightMm"]);
      else {
        const twoLayers = ctx.process.layerHeightMm * HINGE_THICKNESS_MIN_LAYERS;
        const min = fdm ? Math.max(HINGE_FDM_MIN_MM, twoLayers) : twoLayers, max = fdm ? HINGE_FDM_MAX_MM : HINGE_THICKNESS_MAX_MM;
        if (f.thicknessMm < min || f.thicknessMm > max) ctx.emit(info.id, "warning", [ref], m.thickness({ ref: label, t: f.thicknessMm, min, max }));
      }
      if (fdm) {
        if (f.printedFlat === undefined) ctx.skip(info.id, ref, label, ["printedFlat"]);
        else if (!f.printedFlat) ctx.emit(info.id, "warning", [ref], m.notFlat({ ref: label }));
      }
    }
  }
};
