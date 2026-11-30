// All numeric thresholds in one place. Every number here is an ASSUMPTION unless marked SOURCED
// (and its rule's RuleInfo cites it): the design guides that should back them (Prusa KB, Formlabs,
// Protolabs/Hubs, insert makers, ISO tables) could not be opened from the build environment
// (network policy blocked the hosts on 2026-11-29). See README "Limits".

import type { ScrewSize } from "./types.js";

/** Normalised material keys used by material-specific rules */
export type MaterialKey = "PLA" | "PETG" | "ABS" | "ASA" | "TPU" | "PA" | "PP" | "PC" | "resin-standard" | "resin-tough" | "resin-flexible";

export function materialKey(name: string | undefined): MaterialKey | null {
  if (!name) return null;
  const n = name.toLowerCase().replace(/\s+/g, "");
  if (/^pla/.test(n) || n.includes("pla")) return "PLA";
  if (n.includes("petg") || n === "pet") return "PETG";
  if (n.includes("asa")) return "ASA";
  if (n.includes("abs")) return "ABS";
  if (n.includes("tpu") || n.includes("tpe")) return "TPU";
  if (n.includes("nylon") || /^pa(6|12|11)?/.test(n)) return "PA";
  if (n === "pp" || n.includes("polypropylene")) return "PP";
  if (n === "pc" || n.includes("polycarbonate")) return "PC";
  if (n.includes("resin")) {
    if (n.includes("tough") || n.includes("durable") || n.includes("abs-like")) return "resin-tough";
    if (n.includes("flex") || n.includes("elastic")) return "resin-flexible";
    return "resin-standard";
  }
  return null;
}

// ── FDM, scaled by nozzle ──
/**
 * Minimum wall — SOURCED from Cura fdmprinter.def.json (commit 1a221ec): features thinner than
 * min_feature_size = wall_line_width_0 / 4 "will not be printed" → blocked below 0.25 × nozzle;
 * Cura's default wall_line_count is 2 (wall_thickness 0.8 at a 0.4 nozzle) → warning below 2 × nozzle.
 * (Line width defaults to the nozzle size: line_width value = machine_nozzle_size.)
 */
export const FDM_WALL_BLOCK_LINES = 0.25;
export const FDM_WALL_WARN_LINES = 2;
/** Resin minimum wall, mm (supported / free-standing) */
export const RESIN_WALL_SUPPORTED_MM = 0.2;
export const RESIN_WALL_FREE_MM = 0.4;
/** Free-standing wall slenderness: height / thickness */
export const WALL_SLENDER_RATIO = 10;

/** Layer height: Cura warns above 0.8 × nozzle and below 0.04 mm (fdmprinter.def.json, layer_height) — SOURCED */
export const LAYER_MAX_OF_NOZZLE = 0.8;
export const LAYER_MIN_MM = 0.04;

/** Overhang limit, degrees from vertical. FDM: Cura's default support_angle (50°, "minimum angle of overhangs for which support is added") — SOURCED. Resin: assumption */
export const FDM_OVERHANG_DEG = 50;
export const RESIN_OVERHANG_DEG = 60;
/** Angle at or above which a surface counts as a flat ceiling */
export const CEILING_DEG = 85;

/** FDM bridge span, mm */
export const FDM_BRIDGE_WARN_MM = 10;
export const FDM_BRIDGE_BLOCK_MM = 50;

/** Minimum hole diameter */
export const FDM_HOLE_WARN_MM = 2;
export const FDM_HOLE_BLOCK_LINES = 2;
export const RESIN_HOLE_WARN_MM = 0.5;
/** Horizontal FDM holes above this diameter need a teardrop / flat top or supports */
export const FDM_HORIZONTAL_HOLE_MM = 6;

/** Pins */
export const FDM_PIN_WARN_MM = 3;
export const FDM_PIN_BLOCK_LINES = 2;
export const RESIN_PIN_WARN_MM = 0.5;
export const PIN_SLENDER_RATIO = 5;

/** Boss / standoff */
export const BOSS_WALL_LINES = 2;
export const BOSS_SLENDER_RATIO = 5;

/** Text */
export const FDM_TEXT_STROKE_LINES = 2; // warning below 2 lines, blocked below 1
export const TEXT_DEPTH_LAYERS = 2;
export const RESIN_TEXT_STROKE_MM = 0.3;
export const RESIN_TEXT_DEPTH_MM = 0.3;

/** Allowed short-term bending strain for a snap hook (fraction). Assumption per material. */
export const SNAP_STRAIN: Partial<Record<MaterialKey, number>> = {
  PLA: 0.015, PETG: 0.03, ABS: 0.03, ASA: 0.03, PC: 0.03, PA: 0.05, PP: 0.06, TPU: 0.2,
  "resin-standard": 0.01, "resin-tough": 0.03, "resin-flexible": 0.1
};
export const SNAP_BLOCK_FACTOR = 2;

/** Living hinges */
export const HINGE_OK_MATERIALS: MaterialKey[] = ["PP", "PA", "TPU", "resin-flexible"];
export const HINGE_THICKNESS_MIN_LAYERS = 2;
export const HINGE_THICKNESS_MAX_MM = 0.8;

/** Printer dimensional error used when the input states none (± per printed dimension, mm). ASSUMPTION. */
export const DEFAULT_DIM_ERROR_MM: Record<"fdm" | "resin", number> = { fdm: 0.2, resin: 0.1 };

/** Fits: diametral worst-case clearance considered "loose" for a slip/slot fit, mm */
export const SLIP_LOOSE_MM = 0.6;
/** Fits: worst-case interference above which a printed part may crack, mm (diametral) */
export const PRESS_MAX_INTERFERENCE_MM = 0.3;

/** Connector openings: wanted clearance per side beyond the overmold, mm */
export const OPENING_CLEARANCE_MM = 0.5;

/** Clearance holes, medium series (ISO 273 values as remembered — ASSUMPTION, verify against ISO 273) */
export const CLEARANCE_HOLE_MM: Record<ScrewSize, number> = { M2: 2.4, "M2.5": 2.9, M3: 3.4, M4: 4.5, M5: 5.5, M6: 6.6 };
export const NOMINAL_D_MM: Record<ScrewSize, number> = { M2: 2, "M2.5": 2.5, M3: 3, M4: 4, M5: 5, M6: 6 };
/** Clearance hole is "loose" when this much bigger than the table value */
export const CLEARANCE_LOOSE_EXTRA_MM = 0.6;

/** Self-tapping pilot hole as a fraction of nominal diameter */
export const SELF_TAP_PILOT_MIN = 0.8;
export const SELF_TAP_PILOT_MAX = 0.9;
/** Self-tapping: thread engagement ≥ 2 d, wall around ≥ 1 d */
export const SELF_TAP_ENGAGE_D = 2;
export const SELF_TAP_WALL_D = 1;

/** Heat-set insert: hole may differ from the maker's recommended diameter by this much */
export const INSERT_HOLE_DEV_MM = 0.1;
/** Heat-set insert: hole deeper than the insert by at least this much (room for displaced plastic) */
export const INSERT_EXTRA_DEPTH_MM = 1;
/** Heat-set insert: wall around ≥ this fraction of insert outer diameter */
export const INSERT_WALL_OF_OD = 0.5;

/** Hex nuts, ISO 4032 (values as remembered — ASSUMPTION, verify against ISO 4032) */
export const NUT_AF_MM: Record<ScrewSize, number> = { M2: 4, "M2.5": 5, M3: 5.5, M4: 7, M5: 8, M6: 10 };
export const NUT_M_MM: Record<ScrewSize, number> = { M2: 1.6, "M2.5": 2, M3: 2.4, M4: 3.2, M5: 4.7, M6: 5.2 };
export const NUT_POCKET_LOOSE_MM = 0.6;

/** Resin drain holes */
export const RESIN_DRAIN_MIN_MM = 3.5;

/** Mesh: overhang area that warrants a warning when supports are not allowed, mm² */
export const MESH_OVERHANG_WARN_MM2 = 25;
/** Mesh: shells smaller than this volume are "tiny", mm³ */
export const MESH_TINY_SHELL_MM3 = 1;
/** Mesh: welding distance for vertices, mm */
export const MESH_WELD_MM = 1e-4;

/** Solid density, g/cm³ (typical datasheet values as remembered — ASSUMPTION) */
export const DENSITY: Partial<Record<MaterialKey, number>> = {
  PLA: 1.24, PETG: 1.27, ABS: 1.04, ASA: 1.07, TPU: 1.21, PA: 1.14, PP: 0.9, PC: 1.2,
  "resin-standard": 1.15, "resin-tough": 1.15, "resin-flexible": 1.15
};
