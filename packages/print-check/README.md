# print-rule-check

Checks whether a small device housing designed for 3D printing can actually be **printed and assembled**, and tells a beginner what to fix before anything is printed: wall thickness, overhangs, bridges, holes, pins, bosses, snap hooks, living hinges, press / slip / slot fits between parts (worst case for a stated tolerance), screw clearance holes, self-tapping pilots, heat-set inserts, nut traps, cable/USB openings, text size, part size against the bed, and, for meshes, watertightness, flipped faces, overhang area, volume and stray shells.

3D 프린트로 만들 작은 기기 하우징이 **실제로 뽑히고 조립되는지** 출력 전에 검사해요. 문구는 기본이 한국어(존댓말 해요체)이고 영어도 있어요.

- TypeScript, ESM, `strict`, **no runtime dependencies, no Node-only APIs** (runs in the browser, a Next.js route or Node 22).
- Pure functions: JSON in, JSON out. Follows [`CONTRACT.md`](CONTRACT.md) (result shape, severity meaning, honesty rules).
- MIT licence.

> **Sources.** On 2026-12-01 the design guides were opened and read (Hubs/Protolabs Network FDM, snap-fit, living-hinge and enclosure guides; Prusa Knowledge Base; Protolabs FDM guidelines; Formlabs Form 4 design guide; plus Cura's setting file from 2026-11-29). 14 of 32 rules now rest only on those sources or on arithmetic/geometry (`assumption: false`). 18 still contain at least one number no opened source gives; each says which part is assumed and what was looked at ([Source verification](#source-verification-2026-12-01)).

## Use

```ts
import { checkPrint, checkMesh, parseStl, RULES } from "print-rule-check";

const result = checkPrint(input, { locale: "ko" });   // or "en"; { disable: ["text-too-small"] }
// result = { findings: Finding[], summary: { blocked, warning, info }, skipped: SkipEntry[] }
// SkipEntry = { ruleId, why, needs: string[], affected: string[] }
```

`blocked` = following the design as-is cannot be built or cannot work; `warning` = likely trouble, a person should look; `info` = worth knowing. **A missing value is never a pass**: a rule that needs a number the input does not have goes to `skipped`.

`skipped` entries (extended compatibly with the contract's `{ ruleId, why }`):

- `why` says in plain words what the person should provide, in the requested locale ("다음을 알려 주시면 확인할 수 있어요: 프린터 노즐 굵기(mm, 보통 0.4) (대상: 몸통, 앞쪽 띠)").
- `needs` lists the input paths that would let the rule run, so a caller can group them: `process.nozzleMm`, `<part>.<feature>.thicknessMm`, `<part>.sizeMm`, `fits.<fit>.retention`. Empty when no field would help (an open mesh, an unknown material name).
- `affected` lists the part / feature / fit ids. A value missing for many parts gives **one** entry, not one per part.

Messages name things by their `name` (part, feature, fit). Without a name a feature is called by its part and kind ("몸통의 벽" / "body wall"). Internal ids appear only in `affected` and `needs`.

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
    dimensionalErrorMm?: number; // printer capability: ± error of ANY printed dimension; measure a test print
    toleranceMm?: number;        // deprecated alias of dimensionalErrorMm — never put a design clearance here
  };
  parts: Array<{
    id: string; name?: string;
    sizeMm?: [x, y, z];          // as printed: X, Y on the bed, Z up
    orientation?: string;        // free text
    material?: string; dimensionalErrorMm?: number;   // per-part overrides
    hollow?: { enclosed: boolean; drainHoleDiameterMm?: number };   // resin hollowing (0 = no drain)
    features?: Feature[];        // see below; each has a unique `id` inside its part and an optional `name`
  }>;
  fits?: Array<{
    id: string; name?: string;
    kind: "press" | "slip" | "slot";
    hole:  { part: string; feature?: string; sizeMm?: number };  // inner size (hole Ø, slot / gap width)
    shaft: { part: string; feature?: string; sizeMm?: number };  // outer size (pin Ø, tab / block thickness)
    designClearanceMm?: number;  // designed hole − shaft (negative = interference); used when the sizes are not both given
    dimensionalErrorMm?: number; // printer error for this fit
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

**Fits.** Two different numbers, kept apart since v0.2:

- **Design clearance** (what you drew): `hole − shaft`. The sizes come from `sizeMm` or the referenced feature (hole/slot/screw hole Ø on the hole side; pin Ø, tab/wall thickness, boss outer Ø on the shaft side). When the two sizes are not both known, `fit.designClearanceMm` is used.
- **Printer error** (what the printer does): `dimensionalErrorMm` ± per printed dimension, from the fit, else the hole's part, else the shaft's part, else the process. The worst-case gap is `clearance ± 2 × error`.

`fit-clearance` (no assumption) checks the arithmetic: negative clearance cannot assemble (blocked), zero clearance is line-to-line (warning), and the worst case with a **stated** printer error. If no error is stated it skips that part with `needs: ["process.dimensionalErrorMm"]`. `fit-margin` (assumption) holds the loose / crack limits (assumed), and the worst case with the guides' typical error when none is stated: ±0.2 mm FDM (Prusa: "accurate to at least 0.2 mm") and, for resin, Formlabs' bands by feature size (±0.15 % ≥ 0.02 mm up to 30 mm, ±0.2 % ≥ 0.06 mm up to 80 mm, ±0.3 % ≥ 0.15 mm up to 150 mm). The evidence then says the value was not stated. Worst case only; statistical stacking belongs to the sibling package `tolerance-stack`.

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

32 rules: 24 parametric, 8 mesh; 14 sourced, 18 with at least one assumed number. Generated from `RULES` (`node scripts/rule-table.mjs`). "assumption → verify against" names the published guide or standard that must be opened to confirm or replace the number.

| id | level | max severity | threshold | source | assumption → verify against |
|---|---|---|---|---|---|
| `bed-size-exceeded` | parametric | blocked | blocked when the part does not fit X×Y×Z in either XY orientation; info when it fits only rotated 90° | Geometry against the printer's stated build volume (process.bedMm); no external threshold | no |
| `boss-wall-thin` | parametric | warning | FDM: warning when (outer − hole) / 2 < 2× nozzle. Any: warning when height / outer diameter > 5 | — | yes → Opened Hubs enclosure guide (2026-12-01): '1 hole diameter' of wall applies to threaded fasteners (used in screw-self-tap); it gives nothing for pin bosses or standoff slenderness |
| `bridge-too-long` | parametric | warning | warning when an unsupported span is > 5 mm (FDM) or > 29 mm (resin). (v0.3: the unsourced 'blocked above 50 mm' tier was removed) | FDM: Hubs / Protolabs Network, "How to design parts for FDM 3D printing", https://www.hubs.com/knowledge-base/how-design-parts-fdm-3d-printing/ (accessed 2026-12-01) — "sagging or marks from support material are to some extent always present unless the bridge is less than 5mm". Resin: Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01) — "Maximum horizontal support span/bridge: 29 mm" (5 mm wide × 3 mm thick beam; "Wider beams must be kept shorter") | no |
| `clamped-plastic-creep` | parametric | warning | screw with clampsPrintedPart = true: warning when loadPath = measurement, info when structural. Applies to thermoplastics (FDM); resin parts also creep, same rule | Observed: Samantha scale (1dyne/sam-stock-audit-mate SAM_SPEC.md log, 2026-11-28) — after clamping the PLA pan with screws the load-cell reading drifted for 1–2 minutes and the zero shifted by hundreds to 2,000 counts; stable with the pan removed | yes → No allowed host carries filament creep data; the rule rests on the Samantha observation |
| `connector-opening` | parametric | blocked | blocked when opening < overmold; warning when worst-case per-side gap ((opening − overmold) / 2 − error) < 1 mm. Error = stated dimensionalErrorMm, else the guides' typical error (±0.2 mm FDM; Formlabs bands for resin), flagged as not stated in the evidence | Blocked: geometry (opening vs the plug overmold given in the input). Margin: Hubs / Protolabs Network, "Enclosure design for 3D printing: step-by-step guide", https://www.hubs.com/knowledge-base/enclosure-design-3d-printing-step-step-guide/ (accessed 2026-12-01) — "For all ports or plugs allow 2 mm clearance (1mm each side)". Default printer error: Prusa Knowledge Base, "Modeling with 3D printing in mind", https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135 (accessed 2026-12-01) ("accurate to at least 0.2 mm") / Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01) (size bands) | no |
| `fit-clearance` | parametric | blocked | slip/slot: blocked when nominal gap < 0; warning when nominal gap = 0 (line-to-line); warning when the worst case with the STATED printer error is < 0. press: warning when nominal gap ≥ 0 (no interference); warning when the worst case with the stated error crosses 0. Worst-case checks run only when dimensionalErrorMm is given (otherwise see fit-margin) | Arithmetic on the input: nominal gap = hole − shaft (or the stated design clearance); worst case = nominal ± 2 × the printer error stated in the input. No external threshold | no |
| `fit-margin` | parametric | warning | slip/slot: info when worst-case gap > 0.6 mm (loose). press: warning when worst-case interference > 0.3 mm (may crack). When no printer error is given, the worst case uses the guides' typical error: ±0.2 mm (FDM, Prusa) / Formlabs size bands (resin, ±0.15 mm when the size is unknown) and also warns when a slip/slot fit may not go in or a press fit may not grip; the evidence then says the error was assumed. (Split from fit-clearance in v0.2.) | Default printer error: Prusa Knowledge Base, "Modeling with 3D printing in mind", https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135 (accessed 2026-12-01) — "An Original Prusa will be accurate to at least 0.2 mm" (FDM; Protolabs, "FDM Design Guidelines and Capabilities", https://www.protolabs.com/services/3d-printing/fused-deposition-modeling/ (accessed 2026-12-01) gives ±0.3 mm industrial, ±0.5 mm prototyping — desktop value chosen); Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01) — typical tolerances "1–30 mm features: ±0.15% (lower limit: ±0.02 mm)", "31–80 mm: ±0.2% (±0.06 mm)", "81–150 mm: ±0.3% (±0.15 mm)" (resin, by feature size). Loose and crack limits: assumption | yes → Loose (0.6 mm) and crack (0.3 mm) limits: none of the guides opened gives them. Prusa gives 'at least 0.3 mm' for movable parts, Hubs 0.5 mm for FDM snap-fits, Formlabs 0.4 mm minimum clearance between printed parts — starting clearances, not loose/crack limits |
| `fit-retention` | parametric | warning | slip or slot fit whose retention is none or friction: warning (a clearance fit has no reliable friction) | Observed: Samantha scale (1dyne/vibe-forge commit cc4ff63, 2026-11-27) — the pedestal slot fit had to be changed to double-sided tape during assembly | yes → Opened Hubs enclosure and snap-fit guides (2026-12-01): they recommend lugs, lips, snap-fits and glue for joining but give no rule about clearance fits without retention; the rule rests on the Samantha observation |
| `heat-insert-hole` | parametric | warning | warning when \|hole − recommended\| > 0.1 mm; depth < insert length + 1 mm; wall around < 0.5× insert outer diameter. info for horizontal insert holes | Hole diameter and insert length come from the insert datasheet supplied in the input (insert.recommendedHoleMm, insert.lengthMm). Margins: assumption | yes → Opened the ruthex M3 insert product page (https://www.ruthex.de/en/collections/gewindeeinsatze/products/ruthex-gewindeeinsatz-m3-100-stuck-rx-m3x5-7-messing-gewindebuchsen, 2026-12-01): its text has no hole, depth or wall figures (they appear to be in images). Hole and length still come from the user's datasheet; the depth and wall margins need a maker's datasheet |
| `hole-horizontal-sag` | parametric | warning | FDM, hole axis horizontal, supports not planned: warning when diameter > 6 mm (top of the circle is a flat overhang) | — | yes → Opened Hubs FDM guide (2026-12-01): it says horizontal holes need support or a 90° reorientation, but names no diameter |
| `hole-too-small` | parametric | warning | warning when diameter < 2 mm (FDM) / < 0.5 mm (resin). (v0.3: the unsourced 'blocked below 2× nozzle' tier was removed) | FDM: Protolabs, "FDM Design Guidelines and Capabilities", https://www.protolabs.com/services/3d-printing/fused-deposition-modeling/ (accessed 2026-12-01) — "Minimum Hole Diameter 2.0mm". Resin: Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01) — "Holes with a diameter of less than 0.5 mm ... may close during printing" | no |
| `layer-height-ratio` | parametric | warning | warning when layer > 0.8× nozzle; info when layer < 0.04 mm (the values at which Cura itself warns) | Ultimaker Cura resources/definitions/fdmprinter.def.json at commit 1a221ec29a86960d16a412940becc1f63534c41f (github.com/Ultimaker/Cura): setting layer_height, maximum_value_warning = "0.8 * min(extruderValues('machine_nozzle_size'))", minimum_value_warning = "0.04" | no |
| `living-hinge` | parametric | warning | FDM: warning outside max(0.4 mm, 2 layers) … 0.6 mm, or when not printed flat (Hubs). Any: warning unless material is one of PP, PA, TPU, resin-flexible (assumption). Resin: warning outside 2 layers … 0.8 mm (assumption) | FDM thickness: Hubs / Protolabs Network, "How to design living hinges for 3D printing", https://www.hubs.com/knowledge-base/how-design-living-hinges-3d-printing/ (accessed 2026-12-01) — "Recommended hinge specifications: 0.4-0.6mm thick with a minimum of two layers"; FDM orientation: same page, "the living hinge should be printed in a single strand of thermoplastic" (top view of the build). Material list, resin thickness range: assumption | yes → The Hubs hinge article says 3D-printed hinges in general last only a few cycles (it shows a working PLA hinge, SLS hinges ~30–50 cycles) but gives no material pass/fail list; its 0.3–0.8 mm range is for SLS, not resin. Check a resin maker's flexible-resin guide |
| `nut-trap` | parametric | blocked | nut across flats from input, else table (M2 4, M2.5 5, M3 5.5, M4 7, M5 8, M6 10 mm). blocked when pocket < nut; warning when worst case (pocket − nut − 2·error) < 0, error stated or the guides' typical default (Prusa ±0.2 mm FDM, Formlabs bands resin); info when pocket − nut > 0.6 mm; warning when depth < nut thickness | — | yes → ISO 4032 (hexagon regular nuts: s and m dimensions) — iso.org is not an allowed host; none of the guides opened lists nut sizes |
| `overhang-unsupported` | parametric | blocked | limit 45° from vertical (FDM) / 80° (resin). Supports not allowed: warning above the limit, blocked at ≥ 85° (flat ceiling). Supports allowed but not planned: info | FDM: Hubs / Protolabs Network, "How to design parts for FDM 3D printing", https://www.hubs.com/knowledge-base/how-design-parts-fdm-3d-printing/ (accessed 2026-12-01) — "an overhang can usually be printed up to 45° without compromising quality"; Prusa Knowledge Base, "Modeling with 3D printing in mind", https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135 (accessed 2026-12-01) — "between 45 and 60 degrees, depending on your nozzle diameter and settings" (0.4 mm nozzle); Ultimaker Cura resources/definitions/fdmprinter.def.json at commit 1a221ec29a86960d16a412940becc1f63534c41f (github.com/Ultimaker/Cura, accessed 2026-11-29) — support_angle default 50°. Range 45–60°, 45° chosen. Resin: Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01) — "Minimum unsupported overhang angle: 10° from level" (= 80° from vertical). The 'blocked at ≥ 85°' ceiling split: assumption | yes → Only the blocked/warning split at 85° is ours: the guides say supports are needed above the limit and that flat horizontal overhangs do not form (Formlabs, beyond 5 mm), but do not name an angle at which a design is unbuildable |
| `pin-too-thin` | parametric | blocked | FDM: warning < 5 mm (Hubs); blocked < 2× nozzle and warning when length / diameter > 5 (assumptions). Resin: warning when diameter < 0.3 mm (height ≤ 7 mm) or < 0.6 mm (height ≤ 30 mm) (Formlabs) | FDM: Hubs / Protolabs Network, "How to design parts for FDM 3D printing", https://www.hubs.com/knowledge-base/how-design-parts-fdm-3d-printing/ (accessed 2026-12-01) — "Smaller diameter pins (less than 5mm diameter) can be made up of only perimeter prints with no infill ... resulting in a weak connection susceptible to breaking". Resin: Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01) — minimum vertical-wire diameter "0.3 mm" for a 7 mm-tall wire, "0.6 mm" for a 30 mm-tall wire. FDM 'blocked below 2× nozzle' and FDM slenderness: assumption | yes → No guide opened gives an FDM pin slenderness limit or an absolute FDM minimum pin diameter (Hubs only says < 5 mm is weak). Check a printer maker's feature-size test data |
| `resin-drain-hole` | parametric | blocked | resin, enclosed hollow: blocked when drainHoleDiameterMm = 0 (no drain hole); warning when drain hole < 0.75 mm | Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01) — "Drain holes are recommended for resin to escape in models that are a fully enclosed cavity ... Without drain holes of at least 0.75 mm in diameter, the part may trap resin or air and lead to a cupping blowout failure" | no |
| `screw-clearance-hole` | parametric | blocked | blocked when hole < nominal diameter (geometry); warning when hole < nominal + 0.25 mm (Hubs); info when hole > nominal + 0.25 + 0.6 mm (assumption). (v0.3: replaces the remembered ISO 273 table) | Hubs / Protolabs Network, "Enclosure design for 3D printing: step-by-step guide", https://www.hubs.com/knowledge-base/enclosure-design-3d-printing-step-step-guide/ (accessed 2026-12-01) — "Add 0.25 mm to the diameter of screw and fastener clearance holes. For more accurate clearance holes, drill the holes after printing." Nominal diameter = the M size (M3 = 3 mm). 'Loose' limit: assumption | yes → ISO 273 for the loose limit (not reachable: iso.org is not an allowed host) |
| `screw-self-tap` | parametric | warning | warning when pilot > d − 0.25 mm or wall around < 1× d (Hubs); warning when pilot < 0.8× d or engagement < 2× d (assumptions) | Hubs / Protolabs Network, "Enclosure design for 3D printing: step-by-step guide", https://www.hubs.com/knowledge-base/enclosure-design-3d-printing-step-step-guide/ (accessed 2026-12-01) — "Subtract 0.25 mm from the diameter of holes if you are wanting the screw or fastener to bite into the case"; "A minimum of 1 hole diameter for the wall thickness around the hole is a good starting point". Minimum pilot and engagement: assumption | yes → Screw maker's data for thread-forming screws in plastics (EJOT, Würth) for the minimum pilot and engagement; none of the guides opened gives them |
| `snap-layer-direction` | parametric | warning | FDM: warning when the snap beam axis is vertical (bending loads the layer bonds) | Hubs / Protolabs Network, "How to design snap-fit joints for 3D printing", https://www.hubs.com/knowledge-base/how-design-snap-fit-joints-3d-printing/ (accessed 2026-12-01) — "If feasible, avoid snap-fit cantilevers built vertically in the Z direction. Anisotropy from layer bonding in 3D printing lowers strength and raises the risk of fracture." | no |
| `snap-strain` | parametric | blocked | warning when ε > allowed (PLA 1.5%, PETG 3.0%, ABS 3.0%, ASA 3.0%, PC 3.0%, PA 5.0%, PP 6.0%, TPU 20.0%, resin-standard 1.0%, resin-tough 3.0%, resin-flexible 10.0%); blocked when ε > 2× allowed | Strain formula: straight rectangular cantilever, ε = 1.5·t·y / L² (beam theory). Allowed strain per material: assumption | yes → Opened Hubs 'How to design snap-fit joints for 3D printing' (2026-12-01): it gives no allowable strain per material (only 'choose strain-resistant materials such as ABS, nylon and TPU' for FDM, 1 mm minimum cantilever base for MJF). Check material makers' datasheets or the Covestro snap-fit guide |
| `text-too-small` | parametric | blocked | FDM: stroke blocked < 1× nozzle, warning < 2× nozzle; depth warning < 2 layers (assumptions). Resin: embossed < 0.1 mm or engraved < 0.15 mm (stroke or depth) warning (Formlabs). Text on the bed face: warning (assumption) | Resin: Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01) — "Embossed details ... less than 0.1 mm thick and 0.1 mm tall may not be visible"; "Details recessed less than 0.15 mm deep or 0.15 mm wide may fuse". FDM thresholds and the bed-face check: assumption | yes → The FDM pages opened (Hubs FDM guide, Prusa KB, Protolabs FDM) give no text size; check a printer maker's text test or Hubs' design-rules table (its table did not appear in the page text) |
| `wall-slender` | parametric | warning | warning when a free-standing wall's height / thickness > 10 | — | yes → Opened Hubs FDM, Prusa KB, Protolabs FDM, Formlabs Form 4 guide (2026-12-01): none gives a height/thickness limit for free-standing walls |
| `wall-too-thin` | parametric | blocked | FDM: blocked < 1.125× nozzle (one perimeter, 0.45 mm at 0.4), warning < 2.25× nozzle (two perimeters, 0.9 mm at 0.4); info when a braced (enclosure) wall is < 2 mm. Resin: warning < 0.2 mm | FDM: Prusa Knowledge Base, "Modeling with 3D printing in mind", https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135 (accessed 2026-12-01) — "Walls thinner than one nozzle perimeter are not printable"; 0.4 mm nozzle = 0.45 mm extrusion width; 1/2/3/4 perimeters = 0.45/0.9/1.35/1.8 mm. Also Protolabs, "FDM Design Guidelines and Capabilities", https://www.protolabs.com/services/3d-printing/fused-deposition-modeling/ (accessed 2026-12-01) — "Unsupported/Supported Walls Minimum 0.8mm" (range 0.8–0.9 mm at 0.4 nozzle; Prusa chosen). Enclosure walls: Hubs / Protolabs Network, "Enclosure design for 3D printing: step-by-step guide", https://www.hubs.com/knowledge-base/enclosure-design-3d-printing-step-step-guide/ (accessed 2026-12-01) — "A minimum wall thickness of 2 mm is recommended for all enclosure walls". Resin: Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01) — minimum supported and unsupported wall thickness "0.2 mm" | no |
| `mesh-unreadable` | mesh | blocked | blocked when the file cannot be parsed or has no triangles | STL file structure (binary: 80-byte header, uint32 count, 50 bytes per triangle; ASCII: facet/vertex lines); no threshold | no |
| `mesh-not-watertight` | mesh | warning | warning when any edge is used by one triangle (open) or by more than two (non-manifold). Vertices are welded at 0.0001 mm first | Geometric definition of a closed 2-manifold surface: every edge is shared by exactly two triangles; no threshold | no |
| `mesh-inconsistent-normals` | mesh | warning | warning when any manifold edge is traversed twice in the same direction, or when the signed volume of a closed mesh is negative. Winding is used, not the stored STL normals | Geometric definition: on an oriented closed surface each shared edge is traversed once in each direction, and the signed volume is positive; no threshold | no |
| `mesh-bed-size` | mesh | blocked | blocked when the axis-aligned bounding box does not fit the bed in either XY orientation; info when it fits only rotated 90° | Geometry against the printer's stated build volume (process.bedMm); no external threshold | no |
| `mesh-overhang-area` | mesh | warning | faces steeper than 45° (FDM) / 80° (resin) from vertical, not on the bed. Supports not allowed: warning when area > 25 mm²; supports allowed: info. Short bridges are counted too (the mesh cannot tell them apart) | Angle limits as overhang-unsupported: FDM 45° (Hubs / Protolabs Network, "How to design parts for FDM 3D printing", https://www.hubs.com/knowledge-base/how-design-parts-fdm-3d-printing/ (accessed 2026-12-01); Prusa 45–60°, Cura 50°), resin 80° from vertical (Formlabs, "Form 4 design guide", https://formlabs.com/white-papers/form-4-design-guide/ (accessed 2026-12-01)). The 25 mm² area threshold: assumption | yes → No guide opened gives an area threshold; the guides speak of angles and of bridge length (Hubs < 5 mm) |
| `mesh-volume-estimate` | mesh | info | info only. Mass = volume × density (PLA 1.24, PETG 1.27, ABS 1.04, ASA 1.07, TPU 1.21, PA 1.14, PP 0.9, PC 1.2, resin-standard 1.15, resin-tough 1.15, resin-flexible 1.15 g/cm³) as a solid upper bound; skipped for open meshes | Volume: divergence theorem over the closed mesh. Densities: assumption | yes → Filament makers' datasheets are not on the allowed hosts; densities stay as remembered |
| `mesh-tiny-shells` | mesh | warning | warning when a part has more than one shell and a shell has \|volume\| < 1 mm³ or a bounding-box diagonal below 2× nozzle (FDM) | — | yes → No guide opened mentions loose shells; slicer documentation (PrusaSlicer/Cura) would be the source |
| `mesh-degenerate-triangles` | mesh | info | info when any triangle has zero area | Geometric definition (triangle area below 1e-12 mm² or repeated vertex); no threshold | no |

All numbers live in [`src/thresholds.ts`](src/thresholds.ts) so that a reviewer with network access can replace them in one place.

## Example: Samantha stock scale

[`examples/sam-scale.json`](examples/sam-scale.json) is the Samantha scale housing (88 × 58 mm body, front band, scale pan, pedestal, USB-C cover; PLA, FDM, 0.4 mm nozzle, no supports). It was converted from the Dalgrak seed (`1dyne/vibe-forge` `apps/web/lib/bench/sam-seed.json`) **and** from the CAD source the STLs were made from (`1dyne/sam-stock-audit-mate` `hardware/housing/sam_housing.scad`, branch `ccr-6cf8e7aa-0qckuv`), because the seed has no hole, pin or screw sizes. Where they differ, the `.scad` wins (body wall 1.2 mm, not 2; pan 2.4 mm, not 3). [`examples/sam-scale-slot-v0.json`](examples/sam-scale-slot-v0.json) is the same housing with the **first** pedestal design (slot fit, before `vibe-forge` commit `cc4ff63`). [`examples/sam-stl/`](examples/sam-stl) holds the five FINAL STLs (MIT, see `THIRD_PARTY_NOTICES.md`).

`npm run example` output, summarised (v0.3, sourced thresholds). Final design: 0 blocked, 16 warning, 1 info. First design: 0 blocked, 18 warning, 1 info. Meshes: 0 blocked, 1 warning, 6 info. The seed's `toleranceMm 0.3` is a design allowance, so it is **not** used as printer error; worst cases use the guides' typical ±0.2 mm (Prusa) and say the value was not stated.

| finding | parts | what I conclude |
|---|---|---|
| **fit-clearance "zero clearance" + fit-retention, first design only** | 보드 밑에 밀어 넣는 받침대 (pedestal) | The space under the board is 6.8 mm (`ATOM_Z0 − FLOOR`) and the pedestal block is 6.8 mm: line-to-line, and nothing holds it. This is pure arithmetic (no assumption): it either won't slide in or will be loose. The fix offered is tape, glue or a screw, which is exactly the change made during the real build (`cc4ff63`: slot → double-sided tape). Both findings disappear for the taped final design. |
| **clamped-plastic-creep** (warning) | 2 × M5 body ↔ load cell, 2 × M4 pan ↔ load cell | Both load-cell ends are clamped onto printed PLA spacers. The Samantha log (`SAM_SPEC.md`, 2026-11-28) records exactly this: after tightening the pan screws the reading drifted for 1–2 min and the zero moved by hundreds to 2,000 counts, stable with the pan removed. A real, previously unflagged problem; the fix text (metal spacer / insert, or wait and re-zero) matches what was done. It fires only because the example states `clampsPrintedPart` and `loadPath: "measurement"`; Dalgrak's data model does not carry these yet. |
| pin-too-thin (warning) | 앞쪽 띠 고정 핀 1–3 (Ø 2.4), 선 감는 기둥 1–2 (Ø 3.5), printed standing | Below Hubs' 5 mm: "pins less than 5mm ... weak connection susceptible to breaking"; Hubs' fix is a fillet at the base or a metal pin. Not reported broken in the build log; the cable posts carry little load, so for them this is cautious. |
| wall-too-thin (warning / info) | USB-C 마개 rim 0.8 mm; 몸통 옆벽 1.2 mm | The rim is under Prusa's two perimeters (0.9 mm at a 0.4 nozzle): it prints, but thin. The body wall prints (> 0.9 mm) but is under Hubs' 2 mm for enclosure walls: info only, and a real trade-off the `.scad` made on purpose ("출력 시간 단축"). |
| fit-margin (warning, assumed error) | 앞쪽 띠 고정 핀, USB-C 마개 | Designed clearance 0.3 mm; with the assumed ±0.2 mm the worst case is −0.1 … +0.7 mm. With a measured error ≤ ±0.15 mm these pass. `fit-clearance` skips them and asks for `process.dimensionalErrorMm`. |
| fit-retention (warning) | 앞쪽 띠 고정 핀, USB-C 마개 | The seed calls the band join a "snap", but the CAD has plain pins in clearance holes: nothing snaps, it is held by friction / gravity. For the removable USB cover friction is intended. |
| connector-opening (warning ×2) | 몸통의 USB-C 홈 13.6 × 8.05 mm vs plug 12.5 × 6.5 mm | Hubs asks for 1 mm per side around ports; worst case is 0.35 mm (width) and 0.58 mm (height) per side with ±0.2 mm. The plug size is the `.scad` comment's "약 12.5x6.5", not a measurement. |
| mesh-overhang-area (warning) | `SAM_FINAL_usbcap.stl` as stored | 144 mm² of downward faces, more than 45° from vertical: the cover's rim overhangs its plug part by ~1.9 mm per side. Short ledges like this usually print; the mesh check cannot tell them from real overhangs, so likely over-cautious. |
| mesh-degenerate-triangles (info) | body STL | 2 zero-area triangles; harmless. All five STLs are watertight, consistently wound and single-shell. |

Skipped (reported, not guessed), each as one entry: printer bed size (all five parts), layer height, printer dimensional error. An adapter should ask for them; `needs` gives the exact paths.

## Dalgrak adapter notes

Dalgrak's `HousingPlan` describes regions and joins in words; it has no hole, pin, screw or tolerance-per-feature data. To use this checker, an adapter needs per region at least: `method` → `process.kind` (`print_fdm` → `fdm`, `print_resin` → `resin`), `material.name` → `material`, `name` → part `name`, Dalgrak's `toleranceMm` → `fits[].designClearanceMm` (it is a design allowance; do **not** map it to `dimensionalErrorMm`), `process[]` text "서포트 없음" → `supportsAllowed: false`, `join[]` → `fits[]` with `retention` (`tape`, `glue`, `screw` …; Dalgrak's `slot` is a `slot` fit whose retention must be stated), the profile's maker-space `maxPrintMm` → `bedMm`. Features (pins, holes, screws, openings) must come from the CAD (`preciseMockup` or the `.scad`), not from the product-form boxes. `regionStl` output can go to `checkMesh` as `stlAscii`; it emits overlapping boxes per shape, so expect closed but multi-shell results whose volume counts the overlaps twice.

## Changes

- **0.3.0** — source-verification pass (2026-12-01). Moved to `assumption: false`: `wall-too-thin`, `bridge-too-long`, `hole-too-small`, `snap-layer-direction`, `connector-opening`, `resin-drain-hole`. Values changed to what the sources say: FDM wall blocked < 1 perimeter (1.125 × nozzle, was 0.25 ×) and warning < 2 perimeters (2.25 ×, was 2 ×), new info for enclosure walls < 2 mm; resin wall 0.2 mm (free-standing was 0.4); overhang 45° FDM (was 50°) and 80° resin (was 60°), parametric and mesh; FDM bridge warning > 5 mm (was 10), resin span warning > 29 mm (was info); FDM pin warning < 5 mm (was 3); resin pins by Formlabs wire table (was 0.5 mm); resin text 0.1 mm embossed / 0.15 mm engraved (was 0.3); FDM hinge 0.4–0.6 mm; clearance holes d + 0.25 mm (was the remembered ISO 273 table); self-tap pilot ≤ d − 0.25 mm (was ≤ 0.9 d); port clearance 1 mm per side (was 0.5); resin drain hole ≥ 0.75 mm (was 3.5); default printer error FDM ±0.2 mm (Prusa), resin by Formlabs size bands (was ±0.1). Removed unsourced tiers: "blocked" for bridges > 50 mm and holes < 2 × nozzle.

- **0.2.0** — `fit-clearance` is now arithmetic only (`assumption: false`): negative clearance, zero clearance, and the worst case with a *stated* printer error. Its loose and crack limits, and worst cases with an assumed error, moved to the new rule **`fit-margin`** (`assumption: true`). New inputs: `dimensionalErrorMm` (process / part / fit; `toleranceMm` stays as a deprecated alias with the same printer-error meaning), `fit.designClearanceMm`, and `name` on features and fits. Skipped entries gain `needs` and `affected` and are merged when the same value is missing for many parts; `why` now says what to provide. Messages use names instead of ids, with Korean particles chosen to match the name. Layer height, wall and overhang thresholds are now sourced from Cura where noted (wall blocked limit 1× → 0.25× nozzle, overhang 45° → 50°, layer 0.75× → 0.8× nozzle and 0.04 mm).
- **0.1.0** — first release, 31 rules.

## Source verification (2026-12-01)

Pages fetched with `curl` through the session proxy and read as text: Hubs/Protolabs Network [FDM guide](https://www.hubs.com/knowledge-base/how-design-parts-fdm-3d-printing/), [snap-fits](https://www.hubs.com/knowledge-base/how-design-snap-fit-joints-3d-printing/), [living hinges](https://www.hubs.com/knowledge-base/how-design-living-hinges-3d-printing/), [enclosures](https://www.hubs.com/knowledge-base/enclosure-design-3d-printing-step-step-guide/); [Prusa KB "Modeling with 3D printing in mind"](https://help.prusa3d.com/article/modeling-with-3d-printing-in-mind_164135); [Protolabs FDM guidelines](https://www.protolabs.com/services/3d-printing/fused-deposition-modeling/); [Formlabs Form 4 design guide](https://formlabs.com/white-papers/form-4-design-guide/); the [ruthex M3 insert page](https://www.ruthex.de/en/collections/gewindeeinsatze/products/ruthex-gewindeeinsatz-m3-100-stuck-rx-m3x5-7-messing-gewindebuchsen). Not found at the URLs tried: Hubs SLA guide, Formlabs `/blog/design-guide-3d-printing/` (404; the Form 4 guide replaced it). Each rule's `source` quotes the figure it uses.

Where guides disagree:

| value | range found | chosen |
|---|---|---|
| FDM overhang without support | Hubs 45°; Prusa 45–60° (0.4 nozzle, up to 75° on some printers); Cura default 50° | 45° (Hubs, Prusa's lower bound) |
| FDM minimum wall | Prusa 0.45 mm = 1 perimeter (not printable below), 0.9 mm = 2; Protolabs 0.8 mm; Cura default 0.8 mm, drops < nozzle/4 | Prusa: blocked < 1, warning < 2 perimeters |
| FDM printer error | Prusa ±0.2 mm (desktop); Protolabs ±0.3 mm (industrial), ±0.5 mm (prototyping) | ±0.2 mm, used only when none is stated |
| FDM clearances | Prusa ≥ 0.3 mm for movable parts; Hubs 0.5 mm (snap-fits, around components); Hubs +0.25 mm for screw holes | each used only where its guide applies |

What stays assumed, and why:

| rule | assumed part | what was looked at |
|---|---|---|
| overhang-unsupported, mesh-overhang-area | blocked split at ≥ 85°; 25 mm² area | angles are sourced; no guide names an "unbuildable" angle or an area |
| pin-too-thin | FDM blocked < 2 × nozzle, FDM slenderness 5 | Hubs gives only "< 5 mm is weak" |
| text-too-small | all FDM text sizes, bed-face check | Hubs FDM, Prusa, Protolabs pages have no text sizes (Hubs' design-rules table did not appear in the page text); resin is sourced |
| living-hinge | material list; resin thickness | Hubs gives FDM 0.4–0.6 mm and SLS 0.3–0.8 mm, no material pass/fail list, nothing for resin |
| fit-margin | loose 0.6 mm, crack 0.3 mm | guides give starting clearances, not loose/crack limits; default error is sourced |
| screw-clearance-hole | loose limit | Hubs gives d + 0.25 mm only |
| screw-self-tap | pilot ≥ 0.8 d, engagement ≥ 2 d | Hubs gives d − 0.25 mm and 1 d wall only |
| heat-insert-hole | +1 mm depth, wall ≥ 0.5 × insert OD | ruthex page text has no figures (they look like images) |
| nut-trap | ISO 4032 nut sizes | iso.org not allowed; no guide lists nut sizes |
| snap-strain | allowable strain per material | Hubs snap-fit page gives no strain values |
| wall-slender, hole-horizontal-sag, boss-wall-thin | ratio 10, 6 mm, 2 × nozzle / ratio 5 | no guide opened gives these |
| fit-retention, clamped-plastic-creep | rule itself | rest on the Samantha build observations |
| mesh-volume-estimate, mesh-tiny-shells | densities; tiny-shell size | no datasheet or slicer docs on allowed hosts |

## Limits — what this does NOT check

- **Thresholds still assumed.** 18 rules contain at least one number that no opened source gives; see [Source verification](#source-verification-2026-12-01). The ISO 273 / ISO 4032 tables could not be checked (iso.org is not an allowed host); the ISO 273 table is no longer used, the ISO 4032 nut sizes still are. Material densities and snap strains are values as remembered.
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
