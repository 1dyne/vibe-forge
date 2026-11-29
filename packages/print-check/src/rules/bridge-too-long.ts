import { featuresOf, missing, type Ctx, type Rule } from "../engine.js";
import { FDM_BRIDGE_BLOCK_MM, FDM_BRIDGE_WARN_MM } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "bridge-too-long",
  title: "Bridge span too long (FDM)",
  source: null,
  assumption: true,
  level: "parametric",
  maxSeverity: "blocked",
  threshold: `FDM unsupported bridge: warning > ${FDM_BRIDGE_WARN_MM} mm, blocked > ${FDM_BRIDGE_BLOCK_MM} mm. Resin: info (resin does not bridge)`,
  verifyAgainst: "Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base)"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    for (const { f, ref } of featuresOf(ctx.input, "bridge")) {
      if (f.supported) continue;
      if (ctx.process.kind === "resin") { ctx.emit(info.id, "info", [ref], ctx.t["bridge-too-long"].resin({ ref })); continue; }
      const miss = missing(f, ["spanMm"]);
      if (miss.length) { ctx.skip(info.id, ctx.t.skip(ref, miss)); continue; }
      const span = f.spanMm!;
      if (span > FDM_BRIDGE_BLOCK_MM) ctx.emit(info.id, "blocked", [ref], ctx.t["bridge-too-long"].long({ ref, span, limit: FDM_BRIDGE_BLOCK_MM, blocked: true }));
      else if (span > FDM_BRIDGE_WARN_MM) ctx.emit(info.id, "warning", [ref], ctx.t["bridge-too-long"].long({ ref, span, limit: FDM_BRIDGE_WARN_MM, blocked: false }));
    }
  }
};
