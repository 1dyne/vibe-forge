import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { INSERT_EXTRA_DEPTH_MM, INSERT_HOLE_DEV_MM, INSERT_WALL_OF_OD } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "heat-insert-hole",
  title: "Heat-set insert hole against the insert maker's datasheet",
  source: "Hole diameter and insert length come from the insert datasheet supplied in the input (insert.recommendedHoleMm, insert.lengthMm). Margins: assumption",
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `warning when |hole − recommended| > ${INSERT_HOLE_DEV_MM} mm; depth < insert length + ${INSERT_EXTRA_DEPTH_MM} mm; wall around < ${INSERT_WALL_OF_OD}× insert outer diameter. info for horizontal insert holes`,
  verifyAgainst: "Opened the ruthex M3 insert product page (https://www.ruthex.de/en/collections/gewindeeinsatze/products/ruthex-gewindeeinsatz-m3-100-stuck-rx-m3x5-7-messing-gewindebuchsen, 2026-12-01): its text has no hole, depth or wall figures (they appear to be in images). Hole and length still come from the user's datasheet; the depth and wall margins need a maker's datasheet"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["heat-insert-hole"];
    for (const { f, ref, label } of featuresOf(ctx, "screw")) {
      if (f.method !== "heat_insert") continue;
      const ins = f.insert ?? {};
      const name = ins.name ?? (f.screw ? `${f.screw} insert` : "insert");
      if (f.holeDiameterMm === undefined || ins.recommendedHoleMm === undefined) ctx.skip(info.id, ref, label, [...missing(f, ["holeDiameterMm"]), ...(ins.recommendedHoleMm === undefined ? ["insert.recommendedHoleMm"] : [])]);
      else if (Math.abs(f.holeDiameterMm - ins.recommendedHoleMm) > INSERT_HOLE_DEV_MM + 1e-9) ctx.emit(info.id, "warning", [ref], m.holeDev({ ref: label, d: f.holeDiameterMm, rec: ins.recommendedHoleMm, name }));
      if (f.depthMm === undefined || ins.lengthMm === undefined) ctx.skip(info.id, ref, label, [...missing(f, ["depthMm"]), ...(ins.lengthMm === undefined ? ["insert.lengthMm"] : [])]);
      else if (f.depthMm < ins.lengthMm + INSERT_EXTRA_DEPTH_MM) ctx.emit(info.id, "warning", [ref], m.shallow({ ref: label, depth: f.depthMm, min: ins.lengthMm + INSERT_EXTRA_DEPTH_MM }));
      if (f.wallAroundMm === undefined || ins.outerDiameterMm === undefined) ctx.skip(info.id, ref, label, [...missing(f, ["wallAroundMm"]), ...(ins.outerDiameterMm === undefined ? ["insert.outerDiameterMm"] : [])]);
      else if (f.wallAroundMm < ins.outerDiameterMm * INSERT_WALL_OF_OD) ctx.emit(info.id, "warning", [ref], m.thinWall({ ref: label, w: f.wallAroundMm, min: ins.outerDiameterMm * INSERT_WALL_OF_OD }));
      if (f.axis === "horizontal") ctx.emit(info.id, "info", [ref], m.horizontal({ ref: label }));
    }
  }
};
