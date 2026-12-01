import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { SRC } from "../sources.js";
import { FDM_BRIDGE_WARN_MM, RESIN_BRIDGE_WARN_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "bridge-too-long",
  title: "Unsupported bridge / span too long",
  source: `FDM: ${SRC.hubsFdm} — "sagging or marks from support material are to some extent always present unless the bridge is less than 5mm". Resin: ${SRC.formlabs} — "Maximum horizontal support span/bridge: 29 mm" (5 mm wide × 3 mm thick beam; "Wider beams must be kept shorter")`,
  assumption: false,
  level: "parametric",
  maxSeverity: "warning",
  threshold: `warning when an unsupported span is > ${FDM_BRIDGE_WARN_MM} mm (FDM) or > ${RESIN_BRIDGE_WARN_MM} mm (resin). (v0.3: the unsourced 'blocked above 50 mm' tier was removed)`
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const limit = ctx.process.kind === "fdm" ? FDM_BRIDGE_WARN_MM : RESIN_BRIDGE_WARN_MM;
    for (const { f, ref, label } of featuresOf(ctx, "bridge")) {
      if (f.supported) continue;
      const miss = missing(f, ["spanMm"]);
      if (miss.length) { ctx.skip(info.id, ref, label, miss); continue; }
      if (f.spanMm! > limit) ctx.emit(info.id, "warning", [ref], ctx.t["bridge-too-long"].long({ ref: label, span: f.spanMm!, limit, blocked: false }));
    }
  }
};
