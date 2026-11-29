# print-rule-check

Checks whether a small device housing designed for 3D printing can actually be **printed and assembled**, and tells a beginner what to fix before anything is printed: wall thickness, overhangs, bridges, holes, pins, bosses, snap hooks, living hinges, press / slip / slot fits between parts (worst case for a stated tolerance), screw clearance holes, self-tapping pilots, heat-set inserts, nut traps, cable/USB openings, text size, part size against the bed, and, for meshes, watertightness, flipped faces, overhang area, volume and stray shells.

3D 프린트로 만들 작은 기기 하우징이 **실제로 뽑히고 조립되는지** 출력 전에 검사해요. 문구는 기본이 한국어(존댓말 해요체)이고 영어도 있어요.

- TypeScript, ESM, `strict`, **no runtime dependencies, no Node-only APIs** (runs in the browser, a Next.js route or Node 22).
- Pure functions: JSON in, JSON out. Follows [`CONTRACT.md`](CONTRACT.md) (result shape, severity meaning, honesty rules).
- MIT licence.

> **Read the limits first.** Every numeric threshold in this version is marked `assumption: true`: the design guides that should back them could not be opened from the build environment (see [Limits](#limits--what-this-does-not-check)). The rule table says, for each rule, which guide or standard has to be checked to replace the assumption.

## Use

```ts
import { checkPrint, checkMesh, parseStl, RULES } from "print-rule-check";

const result = checkPrint(input, { locale: "ko" });   // or "en"; { disable: ["text-too-small"] }
// result = { findings: Finding[], summary: { blocked, warning, info }, skipped: [{ ruleId, why }] }
```

`blocked` = following the design as-is cannot be built or cannot work; `warning` = likely trouble, a person should look; `info` = worth knowing. **A missing value is never a pass**: a rule that needs a number the input does not have goes to `skipped` with the reason.

```sh
npm install
npm test          # vitest
npm run build     # tsc → dist/ with .d.ts
npm run example   # runs examples/sam-scale*.json and examples/sam-stl/*.stl
```

## Input level 1 — parametric (primary)

Full types: [`src/types.ts`](src/types.ts). All lengths in mm, all fields optional unless shown.

```ts
type PrintInput = {
  process: {
    kind: "fdm" | "resin";
    nozzleMm?: number;          // FDM nozzle, e.g. 0.4 — FDM thresholds scale with it
    layerHeightMm?: number;     // e.g. 0.2 (FDM), 0.05 (resin)
    material?: string;          // PLA, PETG, ABS, ASA, TPU, PA/nylon, PP, PC, resin-standard, resin-tough, resin-flexible
    bedMm?: [x, y, z];          // build volume
    supportsAllowed?: boolean;
    toleranceMm?: number;       // ± error of ANY printed dimension (hole Ø, pin Ø, slot width)
  };
  parts: Array<{
    id: string; name?: string;
    sizeMm?: [x, y, z];          // as printed: X, Y on the bed, Z up
    orientation?: string;        // free text
    material?: string; toleranceMm?: number;   // per-part overrides
    hollow?: { enclosed: boolean; drainHoleDiameterMm?: number };   // resin hollowing (0 = no drain)
    features?: Feature[];        // see below; each has a unique `id` inside its part
  }>;
  fits?: Array<{
    id: string;
    kind: "press" | "slip" | "slot";
    hole:  { part: string; feature?: string; sizeMm?: number };  // inner size (hole Ø, slot / gap width)
    shaft: { part: string; feature?: string; sizeMm?: number };  // outer size (pin Ø, tab / block thickness)
    toleranceMm?: number;
    retention?: "none" | "friction" | "detent" | "snap" | "screw" | "tape" | "glue";
  }>;
};
```

"vertical" / "horizontal" (`axis`, `beamAxis`) are always **relative to the print direction** (+Z, layers stack along it).

| `type` | fields | used by |
|---|---|---|
| `wall` | `thicknessMm`, `heightMm`, `freeStanding` | wall-too-thin, wall-slender |
| `hole` | `diameterMm`, `axis`, `through`, `depthMm` | hole-too-small, hole-horizontal-sag, fits |
| `boss` | `outerDiameterMm`, `holeDiameterMm`, `heightMm` | boss-wall-thin |
| `pin` | `diameterMm`, `heightMm`, `axis` | pin-too-thin, fits |
| `overhang` | `angleDeg` (from vertical: 0 = wall, 90 = ceiling), `supported` | overhang-unsupported |
| `bridge` | `spanMm`, `supported` | bridge-too-long |
| `text` | `mode: "emboss" \| "engrave"`, `strokeWidthMm`, `depthMm`, `face: "top" \| "side" \| "bottom"` | text-too-small |
| `snap` | `lengthMm`, `thicknessMm`, `deflectionMm`, `beamAxis` | snap-strain, snap-layer-direction |
| `livingHinge` | `thicknessMm`, `printedFlat` | living-hinge |
| `slot` | `widthMm` (the gap something slides into) | fits |
| `tab` | `thicknessMm` (what slides into a slot) | fits |
| `screw` | `screw: "M2" … "M6"`, `method: "clearance" \| "self_tap" \| "heat_insert" \| "nut_trap"`, `holeDiameterMm`, `axis`, `depthMm`, `wallAroundMm`, `engagementMm`, `insert: { name, recommendedHoleMm, lengthMm, outerDiameterMm }` (**from the insert's datasheet**), `nut: { acrossFlatsMm, thicknessMm }`, `pocketAcrossFlatsMm`, `pocketDepthMm`, `clampsPrintedPart`, `loadPath: "measurement" \| "structural" \| "none"` | screw-clearance-hole, screw-self-tap, heat-insert-hole, nut-trap, clamped-plastic-creep |
| `opening` | `widthMm`, `heightMm`, `openTop`, `connector: { name, widthMm, heightMm }` (**the plug's plastic overmold**, not the metal tip) | connector-opening |

**Fits.** A fit's sizes come from `sizeMm` or, if absent, from the referenced feature (hole/slot/screw hole Ø on the hole side; pin Ø, tab/wall thickness, boss outer Ø on the shaft side). The worst-case diametral gap for a stated tolerance `t` is `(hole − shaft) ± 2t`: each printed dimension can be off by ±t. The tolerance is taken from the fit, else the hole's part, else the shaft's part, else `process.toleranceMm`; if none is given the fit is skipped. This is a worst-case check only; statistical stacking belongs to the sibling package `tolerance-stack`.

## Input level 2 — mesh (secondary, best effort)

```ts
type MeshInput = {
  process: ProcessSpec;                       // same as above; +Z is the build direction, bed = lowest Z
  parts: Array<{ id: string; name?: string; material?: string } & (
      { mesh: { positions: number[]; indices: number[] } }   // indexed, CCW seen from outside
    | { stlBase64: string }                                   // binary or ASCII STL, base64
    | { stlAscii: string })>;                                 // ASCII STL text
};
```

`parseStl(Uint8Array | ArrayBuffer | string)` is exported too (binary/ASCII auto-detect, vertex welding at 0.0001 mm, no Node APIs). Mesh rules: watertight / manifold edges, winding consistency and inside-out meshes (from triangle winding, stored STL normals are ignored), bounding box against the bed, downward-facing area beyond the overhang angle (faces lying on the bed excluded), solid volume and material mass, tiny disconnected shells, zero-area triangles. **No wall thickness on meshes** — see limits.

## Rules

31 rules: 23 parametric, 8 mesh. Generated from `RULES` (`node scripts/rule-table.mjs`). "assumption → verify against" names the published guide or standard that must be opened to confirm or replace the number.

| id | level | max severity | threshold | source | assumption → verify against |
|---|---|---|---|---|---|
| `bed-size-exceeded` | parametric | blocked | blocked when the part does not fit X×Y×Z in either XY orientation; info when it fits only rotated 90° | Geometry against the printer's stated build volume (process.bedMm); no external threshold | no |
| `boss-wall-thin` | parametric | warning | FDM: warning when (outer − hole) / 2 < 2× nozzle. Any: warning when height / outer diameter > 5 | — | yes → Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base) |
| `bridge-too-long` | parametric | blocked | FDM unsupported bridge: warning > 10 mm, blocked > 50 mm. Resin: info (resin does not bridge) | — | yes → Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base) |
| `clamped-plastic-creep` | parametric | warning | screw with clampsPrintedPart = true: warning when loadPath = measurement, info when structural. Applies to thermoplastics (FDM); resin parts also creep, same rule | Observed: Samantha scale (1dyne/sam-stock-audit-mate SAM_SPEC.md log, 2026-11-28) — after clamping the PLA pan with screws the load-cell reading drifted for 1–2 minutes and the zero shifted by hundreds to 2,000 counts; stable with the pan removed | yes → Material datasheet creep / stress-relaxation data for the filament used |
| `connector-opening` | parametric | blocked | blocked when opening < overmold; warning when worst-case per-side gap ((opening − overmold) / 2 − tol) < 0.5 mm | Geometry: opening against the connector overmold size given in the input. Per-side margin: assumption | yes → Measure the actual cable's overmold; USB-IF Type-C cable/connector specification for maximum overmold size |
| `fit-clearance` | parametric | blocked | slip/slot: blocked when nominal gap < 0, warning when nominal gap = 0 (line-to-line) or worst-case gap < 0, info when worst-case gap > 0.6 mm. press: warning when nominal gap ≥ 0, when the worst-case range crosses 0, or when worst-case interference > 0.3 mm | Worst-case arithmetic: gap = (hole − shaft) ± 2·tolerance, tolerance as stated in the input. Loose / crack limits: assumption | yes → Prusa Knowledge Base / Protolabs-Hubs FDM guidance on clearance for connecting parts; your printer's measured hole and pin error (print a tolerance test) |
| `fit-retention` | parametric | warning | slip or slot fit whose retention is none or friction: warning (a clearance fit has no reliable friction) | Observed: Samantha scale (1dyne/vibe-forge commit cc4ff63, 2026-11-27) — the pedestal slot fit had to be changed to double-sided tape during assembly | yes → Prusa Knowledge Base / Protolabs-Hubs guidance on joining printed parts |
| `heat-insert-hole` | parametric | warning | warning when \|hole − recommended\| > 0.1 mm; depth < insert length + 1 mm; wall around < 0.5× insert outer diameter. info for horizontal insert holes | Hole diameter and insert length come from the insert datasheet supplied in the input (insert.recommendedHoleMm, insert.lengthMm). Margins: assumption | yes → The insert maker's datasheet (e.g. CNC Kitchen, ruthex, McMaster/Tappex heat-set insert pages) for depth and wall recommendations |
| `hole-horizontal-sag` | parametric | warning | FDM, hole axis horizontal, supports not planned: warning when diameter > 6 mm (top of the circle is a flat overhang) | — | yes → Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base) |
| `hole-too-small` | parametric | blocked | FDM: warning < 2 mm, blocked < 2× nozzle. Resin: warning < 0.5 mm | — | yes → Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules |
| `layer-height-ratio` | parametric | warning | warning when layer > 0.75× nozzle; info when layer < 0.25× nozzle | — | yes → Prusa Knowledge Base 'Layer height' article; slicer (PrusaSlicer) layer-height limits per nozzle |
| `living-hinge` | parametric | warning | warning unless material is one of PP, PA, TPU, resin-flexible; thickness outside 2 layers … 0.8 mm; FDM hinge not printed flat | — | yes → Hubs / Protolabs living-hinge design articles; Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base) |
| `nut-trap` | parametric | blocked | nut across flats from input, else table (M2 4, M2.5 5, M3 5.5, M4 7, M5 8, M6 10 mm). blocked when pocket < nut; warning when worst-case (pocket − nut − 2·tol) < 0; info when pocket − nut > 0.6 mm; warning when depth < nut thickness | — | yes → ISO 4032 (hexagon regular nuts: s and m dimensions); the nut supplier's drawing |
| `overhang-unsupported` | parametric | blocked | limit 45° from vertical (FDM) / 60° (resin). Supports not allowed: warning above the limit, blocked at ≥ 85° (flat ceiling). Supports allowed but not planned: info | — | yes → Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules |
| `pin-too-thin` | parametric | blocked | FDM: warning < 3 mm, blocked < 2× nozzle. Resin: warning < 0.5 mm. Any: warning when length / diameter > 5 | — | yes → Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules |
| `resin-drain-hole` | parametric | blocked | resin, enclosed hollow: blocked when drainHoleDiameterMm = 0 (no drain hole); warning when drain hole < 3.5 mm | — | yes → Formlabs design guide / Formlabs support article on hollowing and drain holes |
| `screw-clearance-hole` | parametric | blocked | blocked when hole < screw nominal diameter; warning when hole < medium clearance (M2 2.4, M2.5 2.9, M3 3.4, M4 4.5, M5 5.5, M6 6.6 mm); info when > table + 0.6 mm | — | yes → ISO 273 (clearance holes for bolts and screws, medium series) |
| `screw-self-tap` | parametric | warning | pilot hole 0.8–0.9× nominal diameter; engagement ≥ 2× d; wall around ≥ 1× d (each: warning) | — | yes → Screw maker's data for thread-forming screws in plastics (e.g. EJOT PT / Würth plastic screw guides); Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base) |
| `snap-layer-direction` | parametric | warning | FDM: warning when the snap beam axis is vertical (bending loads the layer bonds) | — | yes → Hubs 'How to design snap-fit joints for 3D printing'; Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base) |
| `snap-strain` | parametric | blocked | warning when ε > allowed (PLA 1.5%, PETG 3.0%, ABS 3.0%, ASA 3.0%, PC 3.0%, PA 5.0%, PP 6.0%, TPU 20.0%, resin-standard 1.0%, resin-tough 3.0%, resin-flexible 10.0%); blocked when ε > 2× allowed | Strain formula: straight rectangular cantilever, ε = 1.5·t·y / L² (beam theory). Allowed strain per material: assumption | yes → Hubs 'How to design snap-fit joints for 3D printing'; material maker datasheets (elongation / allowable strain); Bayer/Covestro 'Snap-Fit Joints for Plastics' design guide |
| `text-too-small` | parametric | blocked | FDM: stroke blocked < 1× nozzle, warning < 2× nozzle; depth warning < 2 layers. Resin: stroke < 0.3 mm or depth < 0.3 mm warning. Text on the bed face: warning | — | yes → Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules |
| `wall-slender` | parametric | warning | warning when a free-standing wall's height / thickness > 10 | — | yes → Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base) |
| `wall-too-thin` | parametric | blocked | FDM: blocked < 1× nozzle, warning < 2× nozzle (two perimeters). Resin: warning < 0.2 mm (braced) / 0.4 mm (free-standing) | — | yes → Prusa Knowledge Base 'Modeling with 3D printing in mind' (help.prusa3d.com), Protolabs/Hubs FDM design rules (hubs.com knowledge base); Formlabs design guide (formlabs.com/blog/design-guide-3d-printing), Hubs SLA design rules |
| `mesh-bed-size` | mesh | blocked | blocked when the axis-aligned bounding box does not fit the bed in either XY orientation; info when it fits only rotated 90° | Geometry against the printer's stated build volume (process.bedMm); no external threshold | no |
| `mesh-degenerate-triangles` | mesh | info | info when any triangle has zero area | Geometric definition (triangle area below 1e-12 mm² or repeated vertex); no threshold | no |
| `mesh-inconsistent-normals` | mesh | warning | warning when any manifold edge is traversed twice in the same direction, or when the signed volume of a closed mesh is negative. Winding is used, not the stored STL normals | Geometric definition: on an oriented closed surface each shared edge is traversed once in each direction, and the signed volume is positive; no threshold | no |
| `mesh-not-watertight` | mesh | warning | warning when any edge is used by one triangle (open) or by more than two (non-manifold). Vertices are welded at 0.0001 mm first | Geometric definition of a closed 2-manifold surface: every edge is shared by exactly two triangles; no threshold | no |
| `mesh-overhang-area` | mesh | warning | faces steeper than 45° (FDM) / 60° (resin) from vertical, not on the bed. Supports not allowed: warning when area > 25 mm²; supports allowed: info. Short bridges are counted too (the mesh cannot tell them apart) | — | yes → Prusa Knowledge Base / Protolabs-Hubs FDM overhang guidance; Formlabs design guide for resin |
| `mesh-tiny-shells` | mesh | warning | warning when a part has more than one shell and a shell has \|volume\| < 1 mm³ or a bounding-box diagonal below 2× nozzle (FDM) | — | yes → Slicer documentation on small islands (PrusaSlicer / Cura) |
| `mesh-unreadable` | mesh | blocked | blocked when the file cannot be parsed or has no triangles | STL file structure (binary: 80-byte header, uint32 count, 50 bytes per triangle; ASCII: facet/vertex lines); no threshold | no |
| `mesh-volume-estimate` | mesh | info | info only. Mass = volume × density (PLA 1.24, PETG 1.27, ABS 1.04, ASA 1.07, TPU 1.21, PA 1.14, PP 0.9, PC 1.2, resin-standard 1.15, resin-tough 1.15, resin-flexible 1.15 g/cm³) as a solid upper bound; skipped for open meshes | Volume: divergence theorem over the closed mesh. Densities: assumption | yes → The filament / resin maker's datasheet density |

All numbers live in [`src/thresholds.ts`](src/thresholds.ts) so that a reviewer with network access can replace them in one place.

## Example: Samantha stock scale

[`examples/sam-scale.json`](examples/sam-scale.json) is the Samantha scale housing (88 × 58 mm body, front band, scale pan, pedestal, USB-C cover; PLA, FDM, 0.4 mm nozzle, no supports). It was converted from the Dalgrak seed (`1dyne/vibe-forge` `apps/web/lib/bench/sam-seed.json`) **and** from the CAD source the STLs were made from (`1dyne/sam-stock-audit-mate` `hardware/housing/sam_housing.scad`, branch `ccr-6cf8e7aa-0qckuv`), because the seed has no hole, pin or screw sizes. Where they differ, the `.scad` wins (body wall 1.2 mm, not 2; pan 2.4 mm, not 3). [`examples/sam-scale-slot-v0.json`](examples/sam-scale-slot-v0.json) is the same housing with the **first** pedestal design (slot fit, before `vibe-forge` commit `cc4ff63`). [`examples/sam-stl/`](examples/sam-stl) holds the five FINAL STLs (MIT, see `THIRD_PARTY_NOTICES.md`).

`npm run example` output, summarised (final design: 0 blocked, 13 warning, 0 info; first design: 0 blocked, 15 warning; meshes: 0 blocked, 1 warning, 6 info):

| finding | parts | what I conclude |
|---|---|---|
| **fit-clearance (zero clearance) + fit-retention, first design only** | pedestal under the AtomS3 | The space under the board is 6.8 mm (`ATOM_Z0 − FLOOR`) and the pedestal block is 6.8 mm: line-to-line, worst case −0.6 … +0.6 mm, and nothing holds it. The checker says: it either won't slide in or will be loose, fix it with tape/glue/screw. That is exactly the change made during the real build (`cc4ff63`: slot → double-sided tape). With the taped final design these two findings disappear. |
| **clamped-plastic-creep** (warning) | 2 × M5 body ↔ load cell, 2 × M4 pan ↔ load cell | Both load-cell ends are clamped onto printed PLA spacers. The Samantha log (`SAM_SPEC.md`, 2026-11-28) records exactly this: after tightening the pan screws the reading drifted for 1–2 min and the zero moved by hundreds to 2,000 counts, stable with the pan removed. A real, previously unflagged problem; the fix text (metal spacer / insert, or wait and re-zero) matches what was done. Note: it fires only because the example states `clampsPrintedPart` and `loadPath: "measurement"`; Dalgrak's data model does not carry these yet. |
| pin-too-thin (warning) | 3 brow pins Ø 2.4, printed standing | Plausible: thin vertical pins break between layers. Below the (assumed) 3 mm guideline. Not reported as broken in the build log — keep as warning. |
| fit-clearance (warning) | brow pins Ø 2.4 in Ø 2.7 holes; USB cover 13.3 in 13.6 notch | Nominal 0.3 mm clearance, worst case −0.3 … +0.9 mm **with ±0.3 mm per dimension**. ±0.3 is the seed's `toleranceMm`, which Dalgrak means as a fit allowance, not as printer error, so this reading is pessimistic. With a measured ±0.1 mm the fits pass. The real result for these fits is not recorded. |
| fit-retention (warning) | brow pins, USB cover | The seed calls the brow join a "snap", but the CAD has plain pins in clearance holes — nothing snaps. The brow is held only by friction / gravity. Worth a person's look; for the removable USB cover friction is intended. |
| connector-opening (warning ×2) | USB-C notch 13.6 × 8.05 vs plug 12.5 × 6.5 | Worst-case per-side gap 0.25 mm (width) and 0.48 mm (height) against a wanted 0.5 mm. The plug size is the `.scad` comment's "약 12.5x6.5" (power-bank plug), not a measurement. Borderline; a different cable could fail. |
| mesh-overhang-area (warning) | `SAM_FINAL_usbcap.stl` as stored | 144 mm² of downward faces: the cover's rim overhangs its plug part by ~1.9 mm on each side. Such short ledges usually print; the mesh check cannot tell a short ledge from a real overhang, so this one is likely over-cautious. |
| mesh-degenerate-triangles (info) | body STL | 2 zero-area triangles; harmless. All five STLs are watertight, consistently wound and single-shell. |

Skipped (reported, not guessed): printer bed size and layer height are not recorded anywhere for Samantha, so `bed-size-exceeded`, `mesh-bed-size` and `layer-height-ratio` did not run. An adapter should ask for them.

## Dalgrak adapter notes

Dalgrak's `HousingPlan` describes regions and joins in words; it has no hole, pin, screw or tolerance-per-feature data. To use this checker, an adapter needs per region at least: `method` → `process.kind` (`print_fdm` → `fdm`, `print_resin` → `resin`), `material.name` → `material`, `toleranceMm` → `toleranceMm` (and say whether it is printer error or design clearance), `process[]` text "서포트 없음" → `supportsAllowed: false`, `join[]` → `fits[]` with `retention` (`tape`, `glue`, `screw` …; Dalgrak's `slot` is a `slot` fit whose retention must be stated), the profile's maker-space `maxPrintMm` → `bedMm`. Features (pins, holes, screws, openings) must come from the CAD (`preciseMockup` or the `.scad`), not from the product-form boxes. `regionStl` output can go to `checkMesh` as `stlAscii`; it emits overlapping boxes per shape, so expect closed but multi-shell results whose volume counts the overlaps twice.

## Limits — what this does NOT check

- **Sources not opened.** On 2026-11-29 the build environment's network policy blocked every design-guide host tried (help.prusa3d.com, formlabs.com, www.hubs.com, www.protolabs.com, www.cnckitchen.com, www.ruthex.de; `support.ultimaker.com` also failed). No threshold was cited from memory: every number is `assumption: true`, and the rule table names the guide to check. The ISO 273 clearance-hole and ISO 4032 nut tables and the material densities / allowable snap strains are values as remembered and are marked as such. Re-check them against the named sources before relying on them; they are all in `src/thresholds.ts`.
- **No wall thickness on meshes.** A correct mesh wall-thickness check (ray casting or medial-axis / SDF) was not implemented; the mesh level only does topology, bounding box, overhang area, volume, shells.
- **Mesh overhangs are per-face.** Bridges, short ledges and chamfers are not distinguished; faces resting on the bed are excluded only when exactly at the lowest Z.
- **No slicing, no simulation**: no print-time or warping prediction, no thermal or structural FEA, no first-layer / elephant-foot compensation, no support-removal access.
- **No collision or placement checks** between parts and modules: overlap, gap, inside and touch checks are Dalgrak's `mockup.ts`, not here.
- **Tolerances are worst-case only** and use one ± value per dimension; no statistical stack-up (see `tolerance-stack`), no orientation-dependent hole shrinkage model (the messages mention that vertical FDM holes usually print small).
- **Screws**: metric M2–M6 only; no thread-strength or torque calculation, no countersink geometry check, no self-tapping screw types other than metric nominal.
- **Heat-set inserts**: the recommended hole and length must come from the insert's datasheet in the input; the package ships no insert dimensions.
- **Materials**: no UV, heat-deflection, food-contact, skin-contact or chemical checks.
- **Creep** is only flagged where the input says a screw clamps printed plastic (`clampsPrintedPart`, `loadPath`); it is not inferred from geometry.
- Text height (glyph size) is not checked, only stroke width and depth.
