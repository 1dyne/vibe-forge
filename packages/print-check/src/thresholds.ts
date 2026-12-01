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
 * Minimum wall, FDM — SOURCED (Prusa KB "Modeling with 3D printing in mind", 2026-12-01): "Walls thinner than
 * one nozzle perimeter are not printable"; 0.4 mm nozzle → 0.45 mm extrusion width; table 1/2/3/4 perimeters =
 * 0.45/0.9/1.35/1.8 mm. So one perimeter = 1.125 × nozzle (blocked below), two perimeters = 2.25 × nozzle (warning below).
 * Protolabs FDM: minimum wall 0.8 mm; Cura default wall 0.8 mm (2 lines). Range 0.8–0.9 at 0.4 nozzle; Prusa chosen.
 */
export const FDM_WALL_BLOCK_LINES = 1.125;
export const FDM_WALL_WARN_LINES = 2.25;
/** Enclosure walls, FDM — SOURCED (Hubs enclosure guide): "A minimum wall thickness of 2 mm is recommended for all enclosure walls" (info) */
export const FDM_ENCLOSURE_WALL_MM = 2;
/** Resin minimum wall, mm — SOURCED (Formlabs Form 4 design guide): supported 0.2 mm, unsupported 0.2 mm */
export const RESIN_WALL_SUPPORTED_MM = 0.2;
export const RESIN_WALL_FREE_MM = 0.2;
/** Free-standing wall slenderness: height / thickness */
export const WALL_SLENDER_RATIO = 10;

/** Layer height: Cura warns above 0.8 × nozzle and below 0.04 mm (fdmprinter.def.json, layer_height) — SOURCED */
export const LAYER_MAX_OF_NOZZLE = 0.8;
export const LAYER_MIN_MM = 0.04;

/**
 * Overhang limit, degrees from vertical — SOURCED.
 * FDM: Hubs FDM guide "an overhang can usually be printed up to 45°"; Prusa KB "between 45 and 60 degrees" (0.4 mm
 * nozzle; up to 75° on some models); Cura default support_angle 50°. Range 45–60°; 45° chosen (Hubs, Prusa's lower bound).
 * Resin: Formlabs Form 4 design guide "minimum unsupported overhang angle: 10° from level" = 80° from vertical.
 */
export const FDM_OVERHANG_DEG = 45;
export const RESIN_OVERHANG_DEG = 80;
/** Angle at or above which a surface counts as a flat ceiling */
export const CEILING_DEG = 85;

/** Bridge span, mm — SOURCED. FDM: Hubs "sagging or marks ... unless the bridge is less than 5mm". Resin: Formlabs "maximum horizontal support span/bridge 29 mm" (for a 5 mm wide × 3 mm thick beam; wider beams must be shorter) */
export const FDM_BRIDGE_WARN_MM = 5;
export const RESIN_BRIDGE_WARN_MM = 29;

/** Minimum hole diameter — SOURCED. FDM: Protolabs FDM guidelines "Minimum Hole Diameter 2.0mm". Resin: Formlabs "0.5 mm" */
export const FDM_HOLE_WARN_MM = 2;
export const RESIN_HOLE_WARN_MM = 0.5;
/** Horizontal FDM holes above this diameter need a teardrop / flat top or supports */
export const FDM_HORIZONTAL_HOLE_MM = 6;

/**
 * Pins. FDM — SOURCED: Hubs FDM guide, pins "less than 5mm diameter" are perimeter-only and weak (warning below 5 mm).
 * FDM blocked below 2 × nozzle and the FDM slenderness ratio: ASSUMPTION.
 * Resin — SOURCED: Formlabs "minimum vertical-wire diameter": 0.3 mm up to 7 mm tall, 0.6 mm up to 30 mm tall.
 */
export const FDM_PIN_WARN_MM = 5;
export const FDM_PIN_BLOCK_LINES = 2;
export const PIN_SLENDER_RATIO = 5;
export const RESIN_WIRE: Array<{ maxHeightMm: number; minDiameterMm: number }> = [{ maxHeightMm: 7, minDiameterMm: 0.3 }, { maxHeightMm: 30, minDiameterMm: 0.6 }];

/** Boss / standoff */
export const BOSS_WALL_LINES = 2;
export const BOSS_SLENDER_RATIO = 5;

/** Text */
export const FDM_TEXT_STROKE_LINES = 2; // warning below 2 lines, blocked below 1
export const TEXT_DEPTH_LAYERS = 2;
/** Resin text — SOURCED (Formlabs): embossed details ≥ 0.1 mm thick and tall; engraved ≥ 0.15 mm deep and wide */
export const RESIN_TEXT_MM: Record<"emboss" | "engrave", number> = { emboss: 0.1, engrave: 0.15 };

/** Allowed short-term bending strain for a snap hook (fraction). Assumption per material. */
export const SNAP_STRAIN: Partial<Record<MaterialKey, number>> = {
  PLA: 0.015, PETG: 0.03, ABS: 0.03, ASA: 0.03, PC: 0.03, PA: 0.05, PP: 0.06, TPU: 0.2,
  "resin-standard": 0.01, "resin-tough": 0.03, "resin-flexible": 0.1
};
export const SNAP_BLOCK_FACTOR = 2;

/** Living hinges */
export const HINGE_OK_MATERIALS: MaterialKey[] = ["PP", "PA", "TPU", "resin-flexible"];
/** FDM hinge thickness — SOURCED (Hubs living-hinge article): "0.4-0.6mm thick with a minimum of two layers". Resin: ASSUMPTION (2 layers … 0.8 mm) */
export const HINGE_FDM_MIN_MM = 0.4;
export const HINGE_FDM_MAX_MM = 0.6;
export const HINGE_THICKNESS_MIN_LAYERS = 2;
export const HINGE_THICKNESS_MAX_MM = 0.8;

/**
 * Printer dimensional error used when the input states none (± per printed dimension, mm) — SOURCED.
 * FDM: Prusa KB "An Original Prusa will be accurate to at least 0.2 mm" (Protolabs industrial FDM: ±0.3 mm, prototyping ±0.5 mm;
 * desktop value chosen). Resin: Formlabs Form 4 typical tolerances, by feature size: 1–30 mm ±0.15% (≥ ±0.02 mm),
 * 31–80 mm ±0.2% (≥ ±0.06 mm), 81–150 mm ±0.3% (≥ ±0.15 mm); size unknown → ±0.15 mm.
 */
export const DEFAULT_DIM_ERROR_MM: Record<"fdm" | "resin", number> = { fdm: 0.2, resin: 0.15 };
export function resinErrorForSize(sizeMm: number | undefined): number {
  if (sizeMm === undefined || !Number.isFinite(sizeMm)) return DEFAULT_DIM_ERROR_MM.resin;
  if (sizeMm <= 30) return Math.max(0.0015 * sizeMm, 0.02);
  if (sizeMm <= 80) return Math.max(0.002 * sizeMm, 0.06);
  return Math.max(0.003 * sizeMm, 0.15);
}

/** Fits: diametral worst-case clearance considered "loose" for a slip/slot fit, mm */
export const SLIP_LOOSE_MM = 0.6;
/** Fits: worst-case interference above which a printed part may crack, mm (diametral) */
export const PRESS_MAX_INTERFERENCE_MM = 0.3;

/** Connector openings: clearance per side beyond the plug — SOURCED (Hubs enclosure guide): "For all ports or plugs allow 2 mm clearance (1mm each side)" */
export const OPENING_CLEARANCE_MM = 1;

/** Clearance holes — SOURCED (Hubs enclosure guide): "Add 0.25 mm to the diameter of screw and fastener clearance holes" */
export const CLEARANCE_EXTRA_MM = 0.25;
export const NOMINAL_D_MM: Record<ScrewSize, number> = { M2: 2, "M2.5": 2.5, M3: 3, M4: 4, M5: 5, M6: 6 };
/** Clearance hole is "loose" when this much bigger than d + 0.25 mm — ASSUMPTION */
export const CLEARANCE_LOOSE_EXTRA_MM = 0.6;

/**
 * Self-tapping. SOURCED (Hubs enclosure guide): "Subtract 0.25 mm from the diameter of holes if you are wanting the screw
 * ... to bite" → pilot at most d − 0.25; "A minimum of 1 hole diameter for the wall thickness around the hole".
 * ASSUMPTION: pilot at least 0.8 d, thread engagement ≥ 2 d.
 */
export const SELF_TAP_BITE_MM = 0.25;
export const SELF_TAP_PILOT_MIN = 0.8;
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

/** Resin drain holes — SOURCED (Formlabs): "Without drain holes of at least 0.75 mm in diameter, the part may trap resin or air and lead to a cupping blowout failure" */
export const RESIN_DRAIN_MIN_MM = 0.75;

/** Mesh: overhang area that warrants (ASSUMPTION) a warning when supports are not allowed, mm² */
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
