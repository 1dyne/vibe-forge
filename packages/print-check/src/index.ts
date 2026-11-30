// Public API of print-rule-check.
import { runRules, type Ctx, type Rule } from "./engine.js";
import { prepareMeshes, type MeshCtx } from "./mesh/context.js";
import type { CheckOptions, CheckResult, MeshInput, PrintInput, PrintRuleInfo } from "./types.js";
import { rule as bedSizeExceeded } from "./rules/bed-size-exceeded.js";
import { rule as bossWallThin } from "./rules/boss-wall-thin.js";
import { rule as bridgeTooLong } from "./rules/bridge-too-long.js";
import { rule as clampedPlasticCreep } from "./rules/clamped-plastic-creep.js";
import { rule as connectorOpening } from "./rules/connector-opening.js";
import { rule as fitClearance } from "./rules/fit-clearance.js";
import { rule as fitMargin } from "./rules/fit-margin.js";
import { rule as fitRetention } from "./rules/fit-retention.js";
import { rule as heatInsertHole } from "./rules/heat-insert-hole.js";
import { rule as holeHorizontalSag } from "./rules/hole-horizontal-sag.js";
import { rule as holeTooSmall } from "./rules/hole-too-small.js";
import { rule as layerHeightRatio } from "./rules/layer-height-ratio.js";
import { rule as livingHinge } from "./rules/living-hinge.js";
import { rule as nutTrap } from "./rules/nut-trap.js";
import { rule as overhangUnsupported } from "./rules/overhang-unsupported.js";
import { rule as pinTooThin } from "./rules/pin-too-thin.js";
import { rule as resinDrainHole } from "./rules/resin-drain-hole.js";
import { rule as screwClearanceHole } from "./rules/screw-clearance-hole.js";
import { rule as screwSelfTap } from "./rules/screw-self-tap.js";
import { rule as snapLayerDirection } from "./rules/snap-layer-direction.js";
import { rule as snapStrain } from "./rules/snap-strain.js";
import { rule as textTooSmall } from "./rules/text-too-small.js";
import { rule as wallSlender } from "./rules/wall-slender.js";
import { rule as wallTooThin } from "./rules/wall-too-thin.js";
import { rule as meshBedSize } from "./rules/mesh-bed-size.js";
import { rule as meshDegenerateTriangles } from "./rules/mesh-degenerate-triangles.js";
import { rule as meshInconsistentNormals } from "./rules/mesh-inconsistent-normals.js";
import { rule as meshNotWatertight } from "./rules/mesh-not-watertight.js";
import { rule as meshOverhangArea } from "./rules/mesh-overhang-area.js";
import { rule as meshTinyShells } from "./rules/mesh-tiny-shells.js";
import { rule as meshUnreadable } from "./rules/mesh-unreadable.js";
import { rule as meshVolumeEstimate } from "./rules/mesh-volume-estimate.js";

/** Parametric rules, in the order they run */
const PARAM_RULES: Array<Rule<Ctx>> = [bedSizeExceeded, bossWallThin, bridgeTooLong, clampedPlasticCreep, connectorOpening, fitClearance, fitMargin, fitRetention, heatInsertHole, holeHorizontalSag, holeTooSmall, layerHeightRatio, livingHinge, nutTrap, overhangUnsupported, pinTooThin, resinDrainHole, screwClearanceHole, screwSelfTap, snapLayerDirection, snapStrain, textTooSmall, wallSlender, wallTooThin];
/** Mesh rules, in the order they run */
const MESH_RULES: Array<Rule<MeshCtx>> = [meshUnreadable, meshNotWatertight, meshInconsistentNormals, meshBedSize, meshOverhangArea, meshVolumeEstimate, meshTinyShells, meshDegenerateTriangles];

/** Every rule this package can emit, with its threshold and source. */
export const RULES: PrintRuleInfo[] = [...PARAM_RULES.map((r) => r.info), ...MESH_RULES.map((r) => r.info)];

/** Check a parametric description (process + parts + typed features + fits). */
export function checkPrint(input: PrintInput, options?: CheckOptions): CheckResult {
  return runRules(PARAM_RULES, (base) => ({ ...base, input }), input.process, options);
}

/** Check triangle meshes (STL or indexed). Best effort: topology, bed size, overhang area, volume, shells. */
export function checkMesh(input: MeshInput, options?: CheckOptions): CheckResult {
  const meshes = prepareMeshes(input);
  return runRules(MESH_RULES, (base) => ({ ...base, meshes }), input.process, options);
}

export { analyzeMesh, overhangArea, type MeshStats } from "./mesh/analyze.js";
export { decodeBase64, parseStl, weld, type StlParseResult } from "./mesh/stl.js";
export { snapStrain } from "./rules/snap-strain.js";
export { materialKey, type MaterialKey } from "./thresholds.js";
export * from "./types.js";
