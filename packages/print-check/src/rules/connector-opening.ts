import { errorOrDefault, featuresOf, type Ctx, type Rule } from "../engine.js";
import { DEFAULT_DIM_ERROR_MM, OPENING_CLEARANCE_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";
import { SRC } from "../sources.js";

export const info: PrintRuleInfo = {
  id: "connector-opening",
  title: "Cable / USB opening against the plug's overmold",
  source: `Blocked: geometry (opening vs the plug overmold given in the input). Margin: ${SRC.hubsEnclosure} — "For all ports or plugs allow 2 mm clearance (1mm each side)". Default printer error: ${SRC.prusa} ("accurate to at least 0.2 mm") / ${SRC.formlabs} (size bands)`,
  assumption: false,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `blocked when opening < overmold; warning when worst-case per-side gap ((opening − overmold) / 2 − error) < ${OPENING_CLEARANCE_MM} mm. Error = stated dimensionalErrorMm, else the guides' typical error (±${DEFAULT_DIM_ERROR_MM.fdm} mm FDM; Formlabs bands for resin), flagged as not stated in the evidence`,
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["connector-opening"];
    for (const { part, f, ref, label } of featuresOf(ctx, "opening")) {
      const c = f.connector;
      const name = c?.name ?? "connector";
      const axes: Array<{ axis: "width" | "height"; open: number | undefined; plug: number | undefined; field: string }> = [
        { axis: "width", open: f.widthMm, plug: c?.widthMm, field: "widthMm" }
      ];
      if (!f.openTop) axes.push({ axis: "height", open: f.heightMm, plug: c?.heightMm, field: "heightMm" });
      const miss = axes.flatMap((a) => [...(a.open === undefined ? [a.field] : []), ...(a.plug === undefined ? [`connector.${a.field}`] : [])]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      let blocked = false;
      for (const a of axes) if (a.open! < a.plug!) { blocked = true; ctx.emit(info.id, "blocked", [ref], m.blocked({ ref: label, axis: a.axis, open: a.open!, plug: a.plug!, name })); }
      if (blocked) continue;
      const { tol, assumed } = errorOrDefault(ctx, f.widthMm, part);
      for (const a of axes) {
        const min = (a.open! - a.plug!) / 2 - tol;
        if (min < OPENING_CLEARANCE_MM) ctx.emit(info.id, "warning", [ref], m.tight({ ref: label, axis: a.axis, open: a.open!, plug: a.plug!, min, tol, assumed, name }));
      }
    }
  }
};
