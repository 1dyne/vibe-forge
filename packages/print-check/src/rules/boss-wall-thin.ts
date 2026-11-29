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
  verifyAgainst: "Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base)"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["boss-wall-thin"];
    for (const { f, ref } of featuresOf(ctx.input, "boss")) {
      const miss = missing(f, ["outerDiameterMm"]);
      if (miss.length) { ctx.skip(info.id, ctx.t.skip(ref, miss)); continue; }
      const od = f.outerDiameterMm!;
      if (f.holeDiameterMm !== undefined && ctx.process.kind === "fdm") {
        if (!ctx.process.nozzleMm) ctx.skip(info.id, ctx.t.skip(ref, ["process.nozzleMm"]));
        else {
          const wall = (od - f.holeDiameterMm) / 2, min = ctx.process.nozzleMm * BOSS_WALL_LINES;
          if (wall < min) ctx.emit(info.id, "warning", [ref], m.thinWall({ ref, wall, min }));
        }
      }
      if (f.heightMm === undefined) ctx.skip(info.id, ctx.t.skip(ref, ["heightMm"]));
      else if (f.heightMm / od > BOSS_SLENDER_RATIO) ctx.emit(info.id, "warning", [ref], m.slender({ ref, h: f.heightMm, od, max: BOSS_SLENDER_RATIO }));
    }
  }
};
