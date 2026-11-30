import { errorOrDefault, featuresOf, type Ctx, type Rule } from "../engine.js";
import { DEFAULT_DIM_ERROR_MM, OPENING_CLEARANCE_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "connector-opening",
  title: "Cable / USB opening against the plug's overmold",
  source: "Geometry: opening against the connector overmold size given in the input. Per-side margin and default printer error: assumption",
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `blocked when opening < overmold; warning when worst-case per-side gap ((opening − overmold) / 2 − error) < ${OPENING_CLEARANCE_MM} mm. Error = stated dimensionalErrorMm, else ±${DEFAULT_DIM_ERROR_MM.fdm} mm FDM / ±${DEFAULT_DIM_ERROR_MM.resin} mm resin (assumed, said in the evidence)`,
  verifyAgainst: "Measure the actual cable's overmold; USB-IF Type-C cable/connector specification for maximum overmold size"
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
      const { tol, assumed } = errorOrDefault(ctx, part);
      for (const a of axes) {
        const min = (a.open! - a.plug!) / 2 - tol;
        if (min < OPENING_CLEARANCE_MM) ctx.emit(info.id, "warning", [ref], m.tight({ ref: label, axis: a.axis, open: a.open!, plug: a.plug!, min, tol, assumed, name }));
      }
    }
  }
};
