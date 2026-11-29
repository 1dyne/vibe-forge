import { missing, partLabel, type Ctx, type Rule } from "../engine.js";
import type { PrintRuleInfo, Vec3 } from "../types.js";

export const info: PrintRuleInfo = {
  id: "bed-size-exceeded",
  title: "Part larger than the printer's build volume",
  source: "Geometry against the printer's stated build volume (process.bedMm); no external threshold",
  assumption: false,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: "blocked when the part does not fit X×Y×Z in either XY orientation; info when it fits only rotated 90°"
};

/** 0 = fits as is, 1 = fits only rotated 90° about Z, 2 = does not fit */
export function bedFit(size: Vec3, bed: Vec3): 0 | 1 | 2 {
  if (size[2] > bed[2]) return 2;
  if (size[0] <= bed[0] && size[1] <= bed[1]) return 0;
  if (size[1] <= bed[0] && size[0] <= bed[1]) return 1;
  return 2;
}

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const bed = ctx.process.bedMm;
    for (const part of ctx.input.parts) {
      const label = partLabel(ctx, part);
      const miss = [...(bed ? [] : ["process.bedMm"]), ...missing(part, ["sizeMm"])];
      if (miss.length) { ctx.skip(info.id, part.id, label, miss); continue; }
      const size = part.sizeMm!, fit = bedFit(size, bed!);
      if (fit === 2) ctx.emit(info.id, "blocked", [part.id], ctx.t["bed-size-exceeded"].tooBig({ ref: label, size, bed: bed! }));
      else if (fit === 1) ctx.emit(info.id, "info", [part.id], ctx.t["bed-size-exceeded"].rotate({ ref: label, size, bed: bed! }));
    }
  }
};
