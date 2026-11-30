import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "snap-layer-direction",
  title: "Snap hook printed standing up (FDM)",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: "FDM: warning when the snap beam axis is vertical (bending loads the layer bonds)",
  verifyAgainst: "Hubs 'How to design snap-fit joints for 3D printing'; Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base)"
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
