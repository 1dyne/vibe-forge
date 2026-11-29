import { featuresOf, missing, partMaterial, type Ctx, type Rule } from "../engine.js";
import { SNAP_BLOCK_FACTOR, SNAP_STRAIN } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "snap-strain",
  title: "Snap-hook bending strain above what the material takes",
  source: "Strain formula: straight rectangular cantilever, ε = 1.5·t·y / L² (beam theory). Allowed strain per material: assumption",
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `warning when ε > allowed (${Object.entries(SNAP_STRAIN).map(([k, v]) => `${k} ${(v! * 100).toFixed(1)}%`).join(", ")}); blocked when ε > ${SNAP_BLOCK_FACTOR}× allowed`,
  verifyAgainst: "Hubs 'How to design snap-fit joints for 3D printing'; material maker datasheets (elongation / allowable strain); Bayer/Covestro 'Snap-Fit Joints for Plastics' design guide"
};

export function snapStrain(tMm: number, yMm: number, lMm: number): number {
  return (1.5 * tMm * yMm) / (lMm * lMm);
}

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    for (const { part, f, ref, label } of featuresOf(ctx, "snap")) {
      const mat = partMaterial(ctx, part);
      const miss = [...missing(f, ["lengthMm", "thicknessMm", "deflectionMm"]), ...(mat.name ? [] : ["material"])];
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const allowed = mat.key ? SNAP_STRAIN[mat.key] : undefined;
      if (allowed === undefined) { ctx.skip(info.id, ref, label, ["material"], { kind: "unknownMaterial", material: mat.name! }); continue; }
      const eps = snapStrain(f.thicknessMm!, f.deflectionMm!, f.lengthMm!);
      if (eps > allowed) {
        const blocked = eps > allowed * SNAP_BLOCK_FACTOR;
        ctx.emit(info.id, blocked ? "blocked" : "warning", [ref], ctx.t["snap-strain"].strain({ ref: label, eps, allowed, mat: mat.key!, L: f.lengthMm!, t: f.thicknessMm!, y: f.deflectionMm!, blocked }));
      }
    }
  }
};
