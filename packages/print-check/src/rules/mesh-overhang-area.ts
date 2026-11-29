import type { Rule } from "../engine.js";
import { overhangArea } from "../mesh/analyze.js";
import type { MeshCtx } from "../mesh/context.js";
import { FDM_OVERHANG_DEG, MESH_OVERHANG_WARN_MM2, RESIN_OVERHANG_DEG } from "../thresholds.js";
import type { PrintRuleInfo } from "../types.js";

export const info: PrintRuleInfo = {
  id: "mesh-overhang-area",
  title: "Downward-facing area beyond the overhang limit",
  source: "FDM limit: Ultimaker Cura resources/definitions/fdmprinter.def.json at commit 1a221ec29a86960d16a412940becc1f63534c41f (github.com/Ultimaker/Cura) — support_angle default_value 50 ('the minimum angle of overhangs for which support is added'). Resin limit and other numbers: assumption",
  assumption: true,
  level: "mesh",
  maxSeverity: "warning",
  threshold: `faces steeper than ${FDM_OVERHANG_DEG}° (FDM) / ${RESIN_OVERHANG_DEG}° (resin) from vertical, not on the bed. Supports not allowed: warning when area > ${MESH_OVERHANG_WARN_MM2} mm²; supports allowed: info. Short bridges are counted too (the mesh cannot tell them apart)`,
  verifyAgainst: "Prusa Knowledge Base / Protolabs-Hubs FDM overhang guidance; Formlabs design guide for resin"
};

export const rule: Rule<MeshCtx> = {
  info,
  run(ctx) {
    const deg = ctx.process.kind === "fdm" ? FDM_OVERHANG_DEG : RESIN_OVERHANG_DEG;
    for (const p of ctx.meshes) {
      if (!p.mesh) continue;
      if (ctx.process.supportsAllowed === undefined) { ctx.skip(info.id, p.id, p.name ?? p.id, ["process.supportsAllowed"]); continue; }
      const area = overhangArea(p.mesh, deg);
      if (area <= 0) continue;
      const supports = ctx.process.supportsAllowed;
      if (supports) ctx.emit(info.id, "info", [p.id], ctx.t["mesh-overhang-area"].area({ ref: p.name ?? p.id, area, limit: MESH_OVERHANG_WARN_MM2, deg, supports }));
      else if (area > MESH_OVERHANG_WARN_MM2) ctx.emit(info.id, "warning", [p.id], ctx.t["mesh-overhang-area"].area({ ref: p.name ?? p.id, area, limit: MESH_OVERHANG_WARN_MM2, deg, supports }));
    }
  }
};
