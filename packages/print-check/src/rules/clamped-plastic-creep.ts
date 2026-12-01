import { featuresOf, partMaterial, type Ctx, type Rule } from "../engine.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "clamped-plastic-creep",
  title: "Screw clamping printed plastic in a force path (creep)",
  source: "Observed: Samantha scale (1dyne/sam-stock-audit-mate SAM_SPEC.md log, 2026-11-28) — after clamping the PLA pan with screws the load-cell reading drifted for 1–2 minutes and the zero shifted by hundreds to 2,000 counts; stable with the pan removed",
  assumption: true,
  level: "parametric",
  maxSeverity: "warning",
  threshold: "screw with clampsPrintedPart = true: warning when loadPath = measurement, info when structural. Applies to thermoplastics (FDM); resin parts also creep, same rule",
  verifyAgainst: "No allowed host carries filament creep data; the rule rests on the Samantha observation"
};

export const rule: Rule<Ctx> = {
  info,
  run(ctx) {
    const m = ctx.t["clamped-plastic-creep"];
    for (const { part, f, ref, label } of featuresOf(ctx, "screw")) {
      if (f.clampsPrintedPart === false || f.loadPath === "none") continue;
      if (f.clampsPrintedPart === undefined || f.loadPath === undefined) {
        // Only clearance / insert holes that may clamp need the data; say so instead of guessing.
        ctx.skip(info.id, ref, label, [...(f.clampsPrintedPart === undefined ? ["clampsPrintedPart"] : []), ...(f.loadPath === undefined ? ["loadPath"] : [])]);
        continue;
      }
      const mat = partMaterial(ctx, part).key ?? partMaterial(ctx, part).name ?? (ctx.process.kind === "fdm" ? "plastic" : "resin");
      if (f.loadPath === "measurement") ctx.emit(info.id, "warning", [ref], m.measurement({ ref: label, mat }));
      else ctx.emit(info.id, "info", [ref], m.structural({ ref: label, mat }));
    }
  }
};
