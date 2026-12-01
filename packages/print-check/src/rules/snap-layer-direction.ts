import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import type { PrintRuleInfo } from "../types.js";
import { SRC } from "../sources.js";

export const info: PrintRuleInfo = {
  id: "snap-layer-direction",
  title: "Snap hook printed standing up (FDM)",
  source: `${SRC.hubsSnap} — "If feasible, avoid snap-fit cantilevers built vertically in the Z direction. Anisotropy from layer bonding in 3D printing lowers strength and raises the risk of fracture."`,
  assumption: false,
  level: "parametric",
  maxSeverity: "warning",
  threshold: "FDM: warning when the snap beam axis is vertical (bending loads the layer bonds)",
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    if (ctx.process.kind !== "fdm") return;
    for (const { f, ref, label } of featuresOf(ctx, "snap")) {
      const miss = missing(f, ["beamAxis"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      if (f.beamAxis === "vertical") ctx.emit(info.id, "warning", [ref], ctx.t["snap-layer-direction"].vertical({ ref: label }));
    }
  }
};
