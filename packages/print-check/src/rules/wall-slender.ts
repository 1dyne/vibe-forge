import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { WALL_SLENDER_RATIO } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "wall-slender",
  title: "Tall, thin free-standing wall",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `warning when a free-standing wall's height / thickness > ${WALL_SLENDER_RATIO}`,
  verifyAgainst: "Opened Hubs FDM, Prusa KB, Protolabs FDM, Formlabs Form 4 guide (2026-12-01): none gives a height/thickness limit for free-standing walls"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    for (const { f, ref, label } of featuresOf(ctx, "wall")) {
      if (f.freeStanding === false) continue;
      const miss = missing(f, ["thicknessMm", "heightMm", "freeStanding"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      if (f.heightMm! / f.thicknessMm! > WALL_SLENDER_RATIO) ctx.emit(info.id, "warning", [ref], ctx.t["wall-slender"].slender({ ref: label, h: f.heightMm!, t: f.thicknessMm!, max: WALL_SLENDER_RATIO }));
    }
  }
};
