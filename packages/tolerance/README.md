# tolerance-stack

Tolerance stack-up analysis for small devices, as a dependency-free TypeScript library (MIT).
It answers the questions a nominal 3-D mock-up cannot: when every part is somewhere inside its
tolerance, **does the board still fit the housing, does the USB plug still reach the port through
the opening, does the lid still close?**

> 공차 쌓임 계산기예요. 부품마다 조금씩 크거나 작게 만들어져도 보드가 상자에 들어가는지, USB가 구멍으로
> 꽂히는지, 뚜껑이 닫히는지를 계산해서, 하드웨어를 처음 만드는 사람도 알아들을 수 있는 말로 알려 줘요.
> - **최악의 경우**: 모든 부품이 하필 가장 나쁜 쪽 끝 치수로 만들어졌다고 보고 계산한 값이에요.
> - **통계로 보면**: 실제로는 오차가 서로 조금씩 상쇄되기 때문에, 대부분(약 99.7%)의 조합이 들어오는 범위로 계산한 값이에요.

It is one of three checkers consumed by Dalgrak Forge and follows [`CONTRACT.md`](CONTRACT.md):
JSON in, `{ findings, summary, skipped }` out, no I/O, no clock, no `Math.random`, runs in a browser,
a Next.js route and Node 22.

```ts
import { checkTolerances, partInPocket } from "tolerance-stack";

const result = checkTolerances({
  stacks: [
    partInPocket({
      id: "board-pocket",
      pocket: { id: "pocket", nominal: 24.5, preset: "fdm-desktop" },
      part: { id: "board", nominal: 24.0, tolerance: 0.2 },
      maxPlay: 1.0
    })
  ]
}, { locale: "ko" });          // "ko" (default) or "en"

result.findings;   // blocked / warning / info, plain-language messages
result.analyses;   // every number: nominal, worst case, RSS, MRSS, Monte Carlo, contributions
```

`npm test` · `npm run build` · `npm run example` (runs the load-cell scale example).

---

## 1. Input schema

All lengths are millimetres. Everything is plain JSON.

```ts
type ToleranceInput = {
  stacks: Stack[];
  settings?: {
    sigma?: number;                         // RSS limits at ±sigma·σ. Default 3
    mrssFactor?: number | "drake";          // modified-RSS factor. Default 1.5
    monteCarlo?: { samples?: number; seed?: number };  // default 20000, seed 1; samples 0 = off
  };
};

type Stack = {
  id: string;
  title?: string; titleEn?: string;         // shown to people; `name` is accepted as an alias
  assumed?: string[]; assumedEn?: string[]; // what the caller had to assume to build the stack
  contributors: Contributor[];              // the closed 1-D loop, in order
  requirement?: Requirement;                // on the closing gap
  uncertaintyMm?: number;                   // see "Severity" (default 0)
  note?: string;
};

type Contributor = DimensionContributor | ThermalContributor;

type DimensionContributor = {
  kind?: "dimension";
  id: string; label?: string; labelEn?: string;  // `name` is accepted as an alias for label
  nominal: number;
  tolerance?: number | { plus: number; minus: number };  // part lies in [nominal − minus, nominal + plus]
  preset?: string;                          // used when tolerance is absent (see §4)
  direction: 1 | -1;                        // +1 opens the gap, −1 closes it
  sensitivity?: number;                     // default 1; cos θ, lever ratio, 0.5 for "half a width"
  distribution?: { kind: "normal"; cpk?: number } | { kind: "uniform" } | { kind: "triangular" };
  adjustable?: boolean;                     // placed by hand (tape, glue, slotted hole)
  note?: string;
};

type ThermalContributor = {
  kind: "thermal";
  id: string; label?: string;
  material?: "PLA" | "PETG" | "ABS" | "aluminium";  // or give alphaPerK
  alphaPerK?: number;                       // 1/K
  lengthMm: number;
  deltaTMinK: number; deltaTMaxK: number;   // temperature change from the measuring temperature
  direction: 1 | -1;
  sensitivity?: number;
};

type Requirement = {
  min?: number;                             // gap ≥ min   e.g. 0   "board must slide in"
  max?: number;                             // gap ≤ max   e.g. 0.6 "must not rattle"
  label: string; labelEn?: string;          // plain words, Korean first
  kind?: "must" | "should";                 // default "must"
  maxLabel?: string; maxLabelEn?: string;   // the max side can protect something else…
  maxKind?: "must" | "should";              // …with its own severity
  failText?: string;                        // what a person sees when it fails, one 해요체 sentence
  failTextEn?: string;                      // e.g. "the board jams or slides back" (clause, no full stop)
};
```

A contributor without `tolerance` and without a usable `preset`, a non-numeric nominal, an unknown
preset, a duplicate id or an inverted requirement does **not** produce a result: the stack's rules go
into `skipped` with the reason. A missing value is never a pass. Each skipped entry also carries
`needs`: dotted paths of what to ask the person for, e.g. `"usb-plug-reach.plug-length.nominal"`,
`"board-pocket.board.tolerance"`, `"<stackId>.requirement"` or `"stacks"`. The field is one of `nominal`,
`tolerance`, `direction`, `sensitivity`, `distribution`, `thermal` or `id`.

### Fit helpers

So callers do not hand-write loops for the common cases. Each returns plain `Stack` objects.

| Helper | Closing gap | Default requirement |
|---|---|---|
| `shaftInHole({ hole, shaft, minClearance?, maxClearance? })` | hole Ø − shaft Ø | min 0 (must); max = "must not wobble" (should) |
| `partInPocket({ part, pocket \| walls: [A, B], minClearance?, maxPlay? })` | pocket − part (or wall B − wall A − part) | min 0 (must); max = "must not rattle" (should) |
| `stackUnderLid({ lid, parts[], minClearance?, maxClearance? })` | lid inner height − Σ heights | min 0 "lid must close" (must) |
| `openingToConnector({ openingCenter, openingSize, connectorCenter (chain), connectorSize, minClearance? })` | returns **two** stacks: low-side and high-side clearance; sizes enter with sensitivity ½ | min 0 (must) |
| `thermal({ material \| alphaPerK, lengthMm, deltaTMinK, deltaTMaxK, direction })` | a contributor α·L·ΔT | — |
| `quickFit({ kind: "pocket" \| "hole" \| "lid", part, space, spaceToleranceMm \| spacePreset, minClearance?, maxPlay? })` | space − part, where the space is given directly or as outer size − n × wall | min 0 (must); max (should). Fills gaps with labelled assumptions |

#### Minimum data a caller needs

Messages use `label`/`name` and `title`/`name`. Ids appear only in `affected`, so give people-facing names.

| Helper | Needs at least | If a tolerance is missing |
|---|---|---|
| `shaftInHole` | hole Ø and shaft Ø, each with `tolerance` or `preset` | stack skipped |
| `partInPocket` | part size; pocket size **or** the two wall positions from one datum; each with `tolerance` or `preset` | stack skipped |
| `stackUnderLid` | inner height under the lid; every part height; each with `tolerance` or `preset` | stack skipped |
| `openingToConnector` | opening centre and size; connector centre (one value or a chain from the same datum) and size; each with `tolerance` or `preset` | stack skipped |
| `quickFit` | part size; space size **or** outer size + wall thickness; one process preset **or** a ± tolerance for the space (e.g. Dalgrak's `HousingRegion.toleranceMm`) | the part tolerance falls back to `module-outline` and the inner size to outer − walls, both written to `assumed`. Without any space tolerance the stack is skipped |

`quickFit` exists for callers like Dalgrak whose product model has box sizes, wall thickness, internal part
sizes and a region tolerance, but no hole, pin or pocket dimensions. Its answer is a first estimate. The
`assumed-tolerance` finding lists every assumption it made.

## 2. Methods and formulas

For contributor *i*: coefficient aᵢ = directionᵢ · sensitivityᵢ, band centre mᵢ = nominalᵢ + (plusᵢ − minusᵢ)/2,
half-band hᵢ = (plusᵢ + minusᵢ)/2.

| Method | Formula | Meaning |
|---|---|---|
| Nominal | g₀ = Σ aᵢ·nominalᵢ | every part exactly as drawn |
| Mean | ḡ = Σ aᵢ·mᵢ | differs from g₀ when tolerances are asymmetric |
| **Worst case** | ḡ ± T_wc, T_wc = Σ \|aᵢ\|·hᵢ | every part at its worst end at once |
| **RSS** (statistical) | ḡ ± min(k·σ, T_wc), σ = √Σ (aᵢ·σᵢ)² | k = `sigma` (3). σᵢ = hᵢ/(3·Cpk) normal (Cpk default 1 → band = ±3σ), hᵢ/√3 uniform, hᵢ/√6 triangular. With all-normal inputs this is the textbook √Σ(aᵢhᵢ)². Capped at the worst case because a few bounded parts can make k·σ wider than physically possible |
| **Modified RSS** | ḡ ± min(Cf·T_rss, T_wc) | Cf = 1.5 by default (the fixed factor of Fischer's "adjusted RSS"), or `"drake"`: Cf = 0.5·(T_wc − T_rss)/(T_rss·(√n − 1)) + 1, n = contributors with a tolerance (Drake, *Dimensioning and Tolerancing Handbook*, ch. 9) |
| **Monte Carlo** | N builds, each dimension drawn from its distribution, gap summed; counts builds outside the requirement | Seeded xoshiro128** PRNG (splitmix32 seeding, integer arithmetic only) and Box–Muller normals: the same seed gives the same numbers everywhere. Normals are not truncated (Cpk < 1 means parts outside the band, as in a real process). Reports mean, σ (Welford), min, max, out-of-spec fraction and its binomial standard error √(p(1−p)/N) |
| Contributions | worst-case share \|aᵢ\|hᵢ / T_wc, variance share (aᵢσᵢ)²/σ² | ranking of what eats the budget |

Assumptions to know: normal "Cpk" means a **centred** process with σ = h/(3·Cpk); mean shift is not modelled.
Contributors are independent (no correlation).

### Worked by hand

The tests check each of these.

**A. Board in a pocket**: pocket 24.5 ± 0.3, board 24.0 ± 0.2, both normal with Cpk 1.
- nominal gap = 24.5 − 24.0 = **0.50**
- worst case = 0.50 ± (0.3 + 0.2) = **0.00 … 1.00**
- RSS = 0.50 ± √(0.3² + 0.2²) = 0.50 ± 0.3606 = **0.14 … 0.86** (σ = 0.1202)
- modified RSS = 0.50 ± min(1.5 · 0.3606, 0.5) = 0.50 ± 0.50: capped at the worst case
- P(gap < 0.2) = Φ(−0.3 / 0.1202) = Φ(−2.50) ≈ **0.63 %** (the Monte Carlo test checks this within 4 standard errors)

**B. Load-cell scale `board-in-pocket`**: lip placed by hand 26.5 ± 0.5 (uniform), wall 2.0 ± 0.3, board 24.0 ± 0.2.
- nominal = 26.5 − 2.0 − 24.0 = **0.50**; worst case = 0.50 ± 1.0 = **−0.50 … 1.50**
- σ = √((0.5/√3)² + (0.3/3)² + (0.2/3)²) = √(0.08333 + 0.01 + 0.00444) = 0.3127; RSS = 0.50 ± 0.938 = **−0.44 … 1.44**

**C. Load-cell scale `plate-clearance`** (lowest plate corner, 5 kg on the plate):
- nominal = 6.0 + 12.7 + 4.3 − 21.0 − 0.30 (deflection) − 0 (warp) − 0.0212 (PLA rim, α·21·10 K with α = 101e-6) + 0.0029 (aluminium cell) = **1.68**
- the warp band is +0.4/−0 on a −1 contributor, so the mean is 0.2 lower: ḡ = 1.48
- T_wc = 0.3 + 0.2 + 0.3 + 0.3 + 0.2 + 0.2 + 0.0212 + 0.0029 = 1.524 → worst case **−0.04 … 3.01**

### Severity (what Dalgrak acts on)

Per side of the requirement (min, max):

| Nominal (as drawn) | Worst case | RSS | must | should | Rule is an assumption? |
|---|---|---|---|---|---|
| passes | passes | — | no finding | no finding | — |
| **fails** | fails | — | **blocked** (`nominal-fails`) | warning | **no**: pure arithmetic. If the design as drawn does not fit, it does not fit |
| passes | fails by more than `uncertaintyMm` | fails | **blocked** (`fit-fails`) | warning | yes: statistical threshold |
| passes | fails | passes (or fails within `uncertaintyMm`) | **warning** (`fit-fails-sometimes`): "most builds fit, some will not" | info | yes |

`uncertaintyMm` (default 0) is how far past the limit the worst case must go before the result counts as
definite. Use it for the measurement or model uncertainty of your numbers. The Monte Carlo fraction appears
in every message ("about 2 of every 1,000 builds do not fit") but does not change the severity.

## 3. Rules (`RULES`)

| ruleId | Severity | When | Source |
|---|---|---|---|
| `nominal-fails` | blocked (must) / warning (should) | the nominal gap and the worst case both violate the requirement | arithmetic on the input (`assumption: false`) |
| `fit-fails` | blocked (must) / warning (should) | nominal fits, but worst case and RSS both violate the requirement | methods above; the decision rule is this package's own policy (`assumption: true`) |
| `fit-fails-sometimes` | warning (must) / info (should) | worst case violates, RSS passes | same (`assumption: true`) |
| `suggested-fix` | info | any worst-case violation. `message` gives the shortfall per side (worst case and statistical, in mm). `fix` gives the action only. Options: open/close the gap by X (all builds, and the smaller X for most builds); tighten the biggest contributor from ±a to ±b; when the window is narrower than the tolerance sum or tightening alone is not enough, a locating feature (slot, ledge, dowel) or a fit adjustable at assembly (slotted hole + screw) instead of hand-placed tape | arithmetic on the stack |
| `top-contributor` | info | always, when anything varies | arithmetic on the stack |
| `assumed-tolerance` | info | the stack uses preset or material values flagged `assumption: true`, or carries `assumed` notes (e.g. from `quickFit`). Evidence names presets for people, not by id | flags on the presets |

**Message form.** The `nominal-fails`, `fit-fails` and `fit-fails-sometimes` messages are written for a phone
screen and a reader with no engineering background. They are at most two short everyday sentences: what goes
wrong (the requirement's `failText` when given, otherwise "틈이 모자라요 / 틈이 너무 커요") and how often ("100개를
만들면 약 10개가 그래요"). Titles, requirement labels, the worst-case, statistical and modified-RSS ranges and the
Monte Carlo count are all in `evidence`. `fix` is the action in one or two sentences, most practical option
first: a locating feature when a hand-placed part is involved, then the gap change, then tightening one part.
English uses `labelEn` / `failTextEn` / `titleEn`.

Korean messages choose particles (을/를, 이/가, 은/는, 과/와, 으로/로, 이에요/예요) from the last sound of the
word, including numbers, units (mm, kg, %, σ) and Latin ids. The helper is exported as `josa(word, pair)` and
`particle(word, pair)`.

Findings are sorted blocked → warning → info. `affected` holds the stack id and `stackId.contributorId`.
`options.disable` removes rules by id.

## 4. Presets and their sources

The package was first written on 2026-11-29 without network access, so every value started as an assumption.
A source pass on **2026-12-01** opened the documents named in each preset's `checkSource` where the host could be
reached. A value is marked **sourced** (`assumption: false`) only when its `source` field holds the URL that was
opened, the figure quoted from that page and the access date. Nothing was filled in from memory, and a supplier's
reproduction of a paywalled ISO table is not cited as the standard. Figures from a service bureau or a printer maker
describe **that company's own process**, and the `source` text says so.

**Result: 6 of 20 values are sourced**: 4 of the 16 tolerance presets and 2 of the 4 thermal coefficients.

| id | Value | Distribution | Status | Source opened (2026-12-01) |
|---|---|---|---|---|
| `iso2768-m` | ≤3: ±0.1 · ≤6: ±0.1 · ≤30: ±0.2 · ≤120: ±0.3 · ≤400: ±0.5 | normal | assumption | see "Still assumed" below |
| `iso2768-f` | ≤3: ±0.05 · ≤6: ±0.05 · ≤30: ±0.1 · ≤120: ±0.15 · ≤400: ±0.2 | normal | assumption | see below |
| `fdm-service` | ±0.5 % of size, floor ±0.5 (prototyping / desktop-class FDM) | normal | **sourced** (confirmed) | [Hubs FDM page](https://www.hubs.com/3d-printing/fdm/): Prototyping FDM "± 0.5% with a lower limit on ± 0.5 mm"; Industrial FDM "± 0.3% with a lower limit of ± 0.3 mm". Same figures on [Protolabs FDM](https://www.protolabs.com/services/3d-printing/fused-deposition-modeling/) (same company). Protolabs Network's own process |
| `fdm-desktop` | ≤50: ±0.2 · ≤100: ±0.25 · ≤200: ±0.3 · ≤300: ±0.4 (XY) | normal | assumption | see below |
| `fdm-desktop-z` | ≤50: ±0.1 · ≤300: ±0.2 (height) | normal | assumption | see below |
| `resin-desktop` | ≤30: ±0.5 %, floor 0.08 · ≤80: ±0.2 %, floor 0.08 · ≤150: ±0.3 %, floor 0.15 | normal | **sourced** (corrected) | [Formlabs resin printer tech specs](https://formlabs.com/3d-printers/resin/tech-specs/) and [Form 4 design guide](https://formlabs.com/white-papers/form-4-design-guide/), see "Disagreements" |
| `laser-acrylic` | ≤100: ±0.1 · ≤300: ±0.2 | normal | assumption | see below |
| `laser-sheet-thickness` | 3 mm class: ±0.3 | normal | assumption | see below |
| `pcb-outline` | ±0.2 (routed, regular precision) | normal | **sourced** (confirmed) | [JLCPCB capabilities](https://jlcpcb.com/capabilities/pcb-capabilities): "Dimension tolerance for routed board edges: ±0.2 mm (regular precision); ±0.1 mm (high precision)"; V-cut edges ±0.4 mm. JLCPCB's own process |
| `pcb-thickness` | ±10 %, floor ±0.1 | normal | **sourced** (confirmed) | [JLCPCB capabilities](https://jlcpcb.com/capabilities/pcb-capabilities): "Thickness Tolerance (Thickness≥1.0mm) ± 10%", below 1.0 mm "± 0.1mm". JLCPCB's own process |
| `header-position` | ±0.1 | normal | assumption | see below |
| `header-seat` | ±0.3, adjustable | uniform | assumption | no published source exists |
| `module-outline` | ±0.2 | normal | assumption | see below |
| `hand-placement` | ±1.0, adjustable | uniform | assumption | no published source exists |
| `it13` | H13: ≤3: +0.14 · ≤6: +0.18 · ≤10: +0.22 · ≤18: +0.27 (−0) | normal | assumption | see below |
| `screw-major-6g` | ≤3: −0.02…−0.13 · ≤6: −0.02…−0.17 | normal | assumption | see below |

Thermal coefficients (`THERMAL_MATERIALS`, the page's unit is 10⁻⁶/°C, read from the label table in
`https://www.hubs.com/material-subset-tables.js`):

| material | α (1/K) | Status | Source opened (2026-12-01) |
|---|---|---|---|
| `PLA` | 101e-6 (was 68e-6) | **sourced** (corrected) | [Hubs prototyping PLA](https://www.hubs.com/3d-printing/plastic/pla/fdm-prototyping-pla/): thermal expansion coefficient "101". Protolabs Network's value for its PLA, no test standard named, not a filament data sheet |
| `PETG` | 60e-6 | assumption | see below |
| `ABS` | 90e-6 | assumption | see below |
| `aluminium` | 23e-6 | **sourced** (confirmed) | [Hubs aluminium 6061-T6](https://www.hubs.com/cnc-machining/metal/aluminum/aluminum-6061/): "22,7 - 23,9" |

#### Values that changed

- `resin-desktop`: fixed ±0.1 / ±0.15 / ±0.25 mm (≤30 / ≤80 / ≤150) → a percentage per size band (new `percentBands`
  field): ±0.5 % floor 0.08 / ±0.2 % floor 0.08 / ±0.3 % floor 0.15. At 10 mm ±0.1 → ±0.08, at 30 mm ±0.1 → ±0.15,
  at 80 mm ±0.15 → ±0.16, at 150 mm ±0.25 → ±0.45.
- `PLA`: 68e-6 → 101e-6 per K.
- `fdm-service`: value unchanged, but its title said "industrial machine". The page gives ±0.5 %/0.5 mm for
  **prototyping (desktop-class)** FDM and ±0.3 %/0.3 mm for industrial FDM, so the title now says prototyping.
- `pcb-thickness`: value unchanged, title now states the ±0.1 mm rule below 1.0 mm.

#### Disagreements, and what we chose

- **Resin.** Formlabs' tech-spec page gives two current desktop tables. Form Studio 1 (MSLA): "1-30 mm features ±0.5%
  average (lower limit: ±0.08 mm)", "31-80 mm features ±0.2% average (lower limit: ±0.08 mm)", "81-150 mm ±0.03% average
  (lower limit: ±0.08 mm)". Form 4: "1-30 mm features: ±0.15% (lower limit: ±0.02 mm)", "31-80 mm features: ±0.2% (lower
  limit: ±0.06 mm)", "81-150 mm features: ±0.3% (lower limit: ±0.15 mm)" (the same Form 4 table is in the Form 4 design
  guide and, without the larger floors, in Formlabs' [tolerance guide](https://formlabs.com/blog/understanding-accuracy-precision-tolerance-in-3d-printing/)).
  The range at 30 mm is therefore ±0.045…±0.15 mm. We take the wider value per band, so a cheaper MSLA print is not
  under-estimated: Form Studio 1 up to 80 mm, Form 4 for 81–150 mm. Form Studio 1's 81–150 mm line gives ±0.08 mm at
  150 mm, less than its own ±0.16 mm at 80 mm, so we treat it as a likely typo and do not use it. For comparison, Hubs
  states "± 0.3% with a lower limit of ± 0.3 mm" for its prototyping SLA service. These are the makers' figures for their
  own printers and resins; other makers' MSLA printers are not covered.
- **PLA.** Only one PLA figure could be opened (Hubs, 101 ×10⁻⁶/°C). It is higher than our old 68, which came from search
  summaries, not from a page. We use 101: it is the only opened value and it is on the safe side (growth is not
  under-estimated). Caution: the same Hubs field is internally inconsistent for ABS (see below), so check your filament's
  data sheet when the thermal term matters. In the load-cell scale example the PLA term is 0.02 mm.

#### Still assumed, and why

| id | What was opened on 2026-12-01 | Why it does not settle the value |
|---|---|---|
| `iso2768-m`, `iso2768-f` | [Hubs ISO 2768 guide](https://www.hubs.com/knowledge-base/cnc-machining-iso-based-tolerances-and-finishes/) (plastics to m, metals to f) and [Protolabs precision machining tolerances](https://www.protolabs.com/services/cnc-machining/precision-machining-tolerances/) (class f). Both list exactly our band values (m: ±0.1/0.1/0.2/0.3/0.5; f: ±0.05/0.05/0.1/0.15/0.2) | They are suppliers' reproductions of a paywalled standard, not ISO 2768-1. The values agree with ours; they would be a valid source for "Protolabs Network's default machining tolerance", not for the ISO class |
| `it13`, `screw-major-6g` | nothing reachable states ISO 286 IT13 or ISO 965 6g limits | paywalled standards; no primary source on the allowed hosts |
| `fdm-desktop`, `fdm-desktop-z` | Prusa help centre [PLA](https://help.prusa3d.com/article/pla_2062), [PETG](https://help.prusa3d.com/article/petg_2059), [ABS](https://help.prusa3d.com/article/abs_2058) guides and the [material table](https://help.prusa3d.com/filament-material-guide); searched the help-centre sitemap for an accuracy article; UltiMaker support (support.ultimaker.com is a login-gated JS app, no text) | No printer maker accuracy statement found. Prusa only says ABS shrinks "around 1-2%". Note: Hubs' prototyping (desktop-class) FDM is ±0.5 %/±0.5 mm, wider than our ±0.2–0.4 mm for a calibrated own printer. That is a bureau's guarantee across machines, not a calibrated single printer, so it does not replace the value. Measure a coupon |
| `laser-acrylic`, `laser-sheet-thickness` | www.ponoko.com: material and tolerance pages are a JS app (no text); blog [acrylic guide](https://www.ponoko.com/blog/digital-manufacturing/laser-cutting/how-to-laser-cut-acrylic/) says to "design your part to our manufacturing tolerances" without numbers; blog [kerf post](https://www.ponoko.com/blog/ponoko/figuring-out-kerf-for-precision-parts/) (2011, a user's 40 W laser: 3 mm acrylic kerf 0.125 mm) | no outline or sheet-thickness tolerance stated on any readable page |
| `header-position` | [Samtec TSW page](https://www.samtec.com/products/tsw) (pitch .100" / 2.54 mm, no tolerance); its drawings are on suddendocs.samtec.com, which is not reachable from here. [SparkFun straight header](https://www.sparkfun.com/break-away-headers-straight.html): no datasheet link | no tolerance stated on a reachable page |
| `module-outline` | [M5Stack AtomS3-Lite docs](https://docs.m5stack.com/en/core/AtomS3-Lite): "Product Size 24.0 x 24.0 x 9.5mm" | confirms the nominal size used in the load-cell scale example, gives no tolerance |
| `header-seat`, `hand-placement` | — | no published source exists; measure |
| `PETG` | [Hubs prototyping PETG](https://www.hubs.com/3d-printing/plastic/petg/fdm-prototyping-petg/) and [PETG ESD](https://www.hubs.com/3d-printing/plastic/petg/fdm-prototyping-petg-esd/): no thermal expansion field; Prusa PETG guide: "very little thermal expansion", no number | no figure |
| `ABS` | Hubs [prototyping ABS](https://www.hubs.com/3d-printing/plastic/abs/fdm-prototyping-abs/) "0.882", [Stratasys ABS-M30](https://www.hubs.com/3d-printing/plastic/abs/stratasys-abs-m30/) "8.82 - 8.46", [CNC ABS](https://www.hubs.com/cnc-machining/plastic/abs/abs/) "84.6 - 234", all labelled 10⁻⁶/°C | the three Hubs pages disagree by factors of 10 and 100, so the field is not reliable for ABS; the CNC range is bulk ABS and too wide to choose from |

Not reached: www.ruthex.de, www.usb.org and the electronics hosts (Espressif, Raspberry Pi, Microchip, NXP, Arduino,
SparkFun CDN) were not needed for any preset or coefficient and were not opened in this pass.

#### Primary data that could be reached (2026-11-29, through GitHub)

These do not give tolerances, so no preset changed. They are recorded so the next person does not search again.

| What | Value | Where (opened) | Status |
|---|---|---|---|
| ATOMS3 Lite outer size | 24.0 × 24.0 × 9.507 mm (nominal CAD bounding box) | [M5Stack's own CAD](https://raw.githubusercontent.com/m5stack/M5_Hardware/master/Products/C124_AtomS3-Lite/Structures/AtomS3-Lite.stl) | primary, nominal only; used in the load-cell scale example notes. USB-C position not extracted |
| UltiMaker shrinkage compensation | PLA 100.2 % XY / 100.1 % Z (S3/S5), PETG 100.5 % / 100.1 %, ABS 100 % | [UltiMaker material profiles](https://raw.githubusercontent.com/Ultimaker/fdm_materials/master/ultimaker_pla_black.xml.fdm_material) (plus the PETG, Tough PLA and ABS black profiles) | primary, but compensation factors, not accuracy or CLTE |
| TAL220 bar load cell | 80 × 12.7 × 12.7 mm, M4/M5 holes; no deflection stated | [maker's datasheet PDF in a third-party repo](https://raw.githubusercontent.com/uwo-fast/mass-scale/241c8ed29992aa2d2282416d0fcf0b86f095de06/docs/datasheets/TAL220.pdf) | publisher's document, third-party copy; deflection still unknown |
| USB Type-C overmold clearance | plug overmold ≥ 0.05 mm from the product's outer surface | USB Type-C Cable and Connector Specification R2.0 (2019), Fig. 3-80, [copy in a third-party repo](https://raw.githubusercontent.com/jenschr/USB-C-Connectors/6525e55a1f1ddc363e8e2e90b5322b41c78ad0b7/datasheets/USB%20Type-C%20Spec%20R2.0%20-%20August%202019.pdf) | publisher's document, third-party copy; plug/receptacle depths not extracted |

Not found in any reachable repository: pin-header tolerance datasheets, filament CLTE data sheets, printer
accuracy statements, PCB fab tolerances.

Thermal coefficients: see the table above. Check against the technical data sheet of the filament or alloy you
actually use.

## 5. Verification

- **Published worked examples** (`test/textbook-examples.test.ts`). The books could not be opened here.
  Each example was read from an open-source project that restates the textbook example with its numbers.
  The URL opened is in the test, and the extracted data and quotes are kept in
  `test/fixtures/textbook-sources.json`.
  1. Fischer, *Mechanical Tolerance Stackup and Analysis*, 2nd ed., Figs 8.9–8.14: WC ±3.5, RSS ±1.9365 (book ±1.94), adjusted RSS ±2.9047, MC ≈ 2 % outside 10…13 (via `Foadsf/Katydid`)
  2. Fischer, Example 7.1 / 8.1 (pin groove): WC 0.6…3.0, RSS ±0.7348, adjusted 0.6977…2.9023 (via `Foadsf/freecad-nxstyle`)
  3. Fischer, Fig 14.11 / 8.15 (13-line ground plate): WC −0.13…5.13, RSS ±1.0721, adjusted ±1.6082, percent contributions
  4. Drake (ed.), *Dimensioning and Tolerancing Handbook*, ch. 9 (motor assembly): mean 0.0615, WC −0.034…0.157, RSS ±0.03808, MRSS with Drake's Cf 1.3252 → ±0.05047 (via `phcreery/dimstack` tests). The source rounds T_wc and T_rss before computing Cf; unrounded inputs give 1.3255. The test checks both
  5. MITCalc Tolerance Analysis 1D demo: mean 0.4, WC 0.017…0.783, RSS ±0.17825 (via dimstack)
  6. newconceptzdesign "My first stackup": WC ±0.020, RSS ±0.0122 (via dimstack)

  Caveat: examples 1–3 come from two repositories by the same author, and examples 4–6 from one library.
  They are independent of this code, but they are not the books.
- **Property tests** (`test/properties.test.ts`, 200 random stacks each, generated with the seeded PRNG):
  the worst case encloses RSS, MRSS and every Monte Carlo build of bounded inputs; reversing every direction
  flips the sign of every result; zero tolerances give the nominal from every method.
- **Hand calculations** above: `test/worst-case`, `rss`, `mrss` and `monte-carlo` tests.
- One test file per rule, each with a passing and a failing case (`test/rule-*.test.ts`).

## 6. The load-cell scale example (`examples/load-cell-scale.json`)

The example is a load-cell stock scale: an ATOMS3 Lite on a header over an HX711 board, a 5 kg bar load cell, a printed
88×58×21 mm body with a 2 mm wall, an L-bracket taped behind the board, and a scale plate on the load cell's
free end. The nominal geometry was converted from an in-house design. Printed-part
tolerances use that housing plan's own `toleranceMm: 0.3`. Run it with `npm run example` (add `en` for English).

| Stack | Nominal | Worst case | RSS (3σ) | MC out of spec | Result |
|---|---|---|---|---|---|
| `board-in-pocket` (taped bracket lip, hand-placed ±0.5) | 0.50 | −0.50 … 1.50 | −0.44 … 1.44 | 9.7 % | **blocked** |
| `board-in-pocket-printed-ledge` (proposed fix) | 0.50 | −0.30 … 1.30 | 0.03 … 0.97 | 0.11 % | warning |
| `usb-notch-z` (bottom edge of the U-notch) | 1.90 | 0.45 … 3.35 | 1.29 … 2.51 | 0 % | ok |
| `usb-notch-x` (side of the notch, board placed by hand ±1) | 2.30 | 0.75 … 3.85 | 0.75 … 3.85 | 0 % | ok |
| `plate-clearance` (5 kg on the plate, warm-up +20 K) | 1.68 | −0.04 … 3.01 | 0.80 … 2.17 | 0 % | warning |
| `plate-to-strip` (plate vs front strip, y) | 1.50 | −0.20 … 3.20 | 0.62 … 2.38 | 0.02 % | warning |
| `usb-plug-reach` | — | — | — | — | **skipped** (plug length and mating depth unknown) |

What it means, in plain words:

- **The taped bracket is the weak point.** With only 0.5 mm of designed play, placing the bracket by hand
  (assumed ±0.5 mm) decides whether the board fits. In about 1 of 10 builds the bracket either pushes the
  board or leaves room for it to slide back when the USB plug is pushed in. The bracket position is the
  biggest contributor (50 %). This is what was observed in one in-house build (2026-11): the fixing turned
  out to be tape, and the assembly had to be corrected by hand. The fix the library proposes is to print a
  locating ledge into the body instead of taping. The `board-in-pocket-printed-ledge` stack shows that this
  drops the result to a warning (about 1 in 1,000 builds). The "blocked" depends on the ±0.5 mm placement
  assumption. Measuring five real placements would settle it.
- **The USB notch is fine.** The 13×6 mm U-notch leaves at least 0.45 mm below the plug and 0.75 mm at
  the side even in the worst case. Whether the plug goes in **far enough** through the 2 mm wall could not
  be checked: no plug or receptacle dimension could be opened. That stack is reported as skipped, not as passed.
- **Plate clearance under load: most builds fit, some will not.** With 5 kg on the plate (assumed load-cell
  deflection 0.1–0.5 mm), print warp of the plate corner (0–0.4 mm, assumed) and a warm room, the plate keeps
  0.8–2.2 mm from the body in practically every build. Only the theoretical worst case touches (−0.04 mm).
  Opening the designed 2 mm gap by 0.04 mm removes even that. Measure the real deflection with 5 kg before
  changing anything.
- **Plate to front strip: most builds fit, some will not.** The 1.5 mm gap is eaten by seven small errors in a
  chain: plate edge to its holes, screw play, load-cell holes, load-cell screw play, body boss, strip pins,
  strip edge. About 2 in 10,000 builds rub. The fix is to open the gap by 0.7 mm, or to locate the strip
  and the plate on the same part, so the chain is shorter.

**Effect of the 2026-12-01 source pass:** the only preset or coefficient the example uses that changed is PLA
(68e-6 → 101e-6 per K). `plate-clearance` moves from nominal 1.69 / worst case −0.03 to 1.68 / −0.04 mm, and the
suggested gap change from 0.03 to 0.04 mm. Every severity, the summary (1 blocked, 3 warnings, 15 info) and every
Monte Carlo count are unchanged. The `assumed-tolerance` note for `plate-clearance` now lists one assumed value
(the load-cell height, ISO 2768-m) instead of three, because both thermal coefficients are now sourced.

Values marked "assumption" in the JSON notes are guesses with stated ranges, not measurements: load-cell
deflection, plate warp, tape thickness, plug shell size, hand-placement spread, and the USB receptacle height
on the module (derived from the design's notch position).

## 7. What this does NOT do

- **No GD&T.** There is no position, profile, flatness or runout tolerance, and no datum reference frames or
  material condition (MMC/LMC) bonus. Model a geometric tolerance yourself as a ± contributor if you know its
  1-D effect.
- **No true 3-D assemblies.** Each stack is a single 1-D loop. 2-D effects can only be approximated with a
  constant `sensitivity` (cos θ, lever ratio). There is no vector-loop or Jacobian analysis, no rotation of
  parts, no contact that changes with the dimensions, and no automatic loop finding from CAD or from
  Dalgrak's mock-up.
- **No correlation and no mean shift.** Contributors are independent. Cpk is treated as a centred process,
  and the "6-sigma with mean shift" method (e.g. MITCalc's) is not implemented.
- **No part deformation.** Deflection under load and thermal growth must be given as contributors. The
  library does not compute stiffness, creep or warp.
- **Most preset values are still assumptions** (14 of 20, see §4). The sourced ones are a fab's, print service's
  or printer maker's statement of its own process, not a guarantee for yours. The textbook examples were checked
  through open-source restatements, not the books (see §5).
- **Not checked because the data could not be opened:** USB Type-C plug and receptacle mating dimensions, the
  USB-C position on the ATOMS3 Lite (its outer size is confirmed from M5Stack's CAD), and the 5 kg load-cell deflection.

## 8. API summary

`checkTolerances(input, options?)` (alias `check`) → `CheckResult & { analyses }` ·
`analyzeStack(stack, settings?)` · `RULES` · `PRESETS`, `findPreset`, `presetTolerance` · `THERMAL_MATERIALS` ·
`shaftInHole`, `partInPocket`, `stackUnderLid`, `openingToConnector`, `thermal` ·
`worstCase`, `rss`, `mrss`, `drakeFactor`, `monteCarlo`, `contributions`, `nominalGap`, `meanGap`, `gapStdDev` ·
`quickFit` · `createRng` · `planFix` · `MESSAGES` (ko/en, with a `glossary`) · `josa`, `particle`.

MIT licence. Contributions that replace an `assumption: true` with a source you actually opened are very welcome.
