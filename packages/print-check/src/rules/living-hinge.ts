import { featuresOf, partMaterial, type Ctx, type Rule } from "../engine.js";
import { HINGE_OK_MATERIALS, HINGE_THICKNESS_MAX_MM, HINGE_THICKNESS_MIN_LAYERS } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "living-hinge",
  title: "Living hinge in a brittle material, wrong thickness or wrong orientation",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `warning unless material is one of ${HINGE_OK_MATERIALS.join(", ")}; thickness outside ${HINGE_THICKNESS_MIN_LAYERS} layers … ${HINGE_THICKNESS_MAX_MM} mm; FDM hinge not printed flat`,
  verifyAgainst: "Hubs / Protolabs living-hinge design articles; Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base)"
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
      if (f.thicknessMm === undefined) ctx.skip(info.id, ref, label, ["thicknessMm"]);
      else if (!ctx.process.layerHeightMm) ctx.skip(info.id, ref, label, ["process.layerHeightMm"]);
      else {
        const min = ctx.process.layerHeightMm * HINGE_THICKNESS_MIN_LAYERS;
        if (f.thicknessMm < min || f.thicknessMm > HINGE_THICKNESS_MAX_MM) ctx.emit(info.id, "warning", [ref], m.thickness({ ref: label, t: f.thicknessMm, min, max: HINGE_THICKNESS_MAX_MM }));
      }
      if (ctx.process.kind === "fdm") {
        if (f.printedFlat === undefined) ctx.skip(info.id, ref, label, ["printedFlat"]);
        else if (!f.printedFlat) ctx.emit(info.id, "warning", [ref], m.notFlat({ ref: label }));
      }
    }
  }
};
