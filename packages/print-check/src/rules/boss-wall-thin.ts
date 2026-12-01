import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { BOSS_SLENDER_RATIO, BOSS_WALL_LINES } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "boss-wall-thin",
  title: "Boss / standoff with thin wall or too slender",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `FDM: warning when (outer − hole) / 2 < ${BOSS_WALL_LINES}× nozzle. Any: warning when height / outer diameter > ${BOSS_SLENDER_RATIO}`,
  verifyAgainst: "Opened Hubs enclosure guide (2026-12-01): '1 hole diameter' of wall applies to threaded fasteners (used in screw-self-tap); it gives nothing for pin bosses or standoff slenderness"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["boss-wall-thin"];
    for (const { f, ref, label } of featuresOf(ctx, "boss")) {
      const miss = missing(f, ["outerDiameterMm"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      const od = f.outerDiameterMm!;
      if (f.holeDiameterMm !== undefined && ctx.process.kind === "fdm") {
        if (!ctx.process.nozzleMm) ctx.skip(info.id, ref, label, ["process.nozzleMm"]);
        else {
          const wall = (od - f.holeDiameterMm) / 2, min = ctx.process.nozzleMm * BOSS_WALL_LINES;
          if (wall < min) ctx.emit(info.id, "warning", [ref], m.thinWall({ ref: label, wall, min }));
        }
      }
      if (f.heightMm === undefined) ctx.skip(info.id, ref, label, ["heightMm"]);
      else if (f.heightMm / od > BOSS_SLENDER_RATIO) ctx.emit(info.id, "warning", [ref], m.slender({ ref: label, h: f.heightMm, od, max: BOSS_SLENDER_RATIO }));
    }
  }
};
