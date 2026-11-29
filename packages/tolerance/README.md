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

`npm test` · `npm run build` · `npm run example` (runs the Samantha example).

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
  title?: string; titleEn?: string;
  contributors: Contributor[];              // the closed 1-D loop, in order
  requirement?: Requirement;                // on the closing gap
  uncertaintyMm?: number;                   // see "Severity" (default 0)
  note?: string;
};

type Contributor = DimensionContributor | ThermalContributor;

type DimensionContributor = {
  kind?: "dimension";
  id: string; label?: string;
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
};
```

A contributor without `tolerance` and without a usable `preset`, a non-numeric nominal, an unknown
preset, a duplicate id or an inverted requirement does **not** produce a result: the stack's rules go
into `skipped` with the reason. A missing value is never a pass.

### Fit helpers

So callers do not hand-write loops for the common cases. Each returns plain `Stack` objects.

| Helper | Closing gap | Default requirement |
|---|---|---|
| `shaftInHole({ hole, shaft, minClearance?, maxClearance? })` | hole Ø − shaft Ø | min 0 (must); max = "must not wobble" (should) |
| `partInPocket({ part, pocket \| walls: [A, B], minClearance?, maxPlay? })` | pocket − part (or wall B − wall A − part) | min 0 (must); max = "must not rattle" (should) |
| `stackUnderLid({ lid, parts[], minClearance?, maxClearance? })` | lid inner height − Σ heights | min 0 "lid must close" (must) |
| `openingToConnector({ openingCenter, openingSize, connectorCenter (chain), connectorSize, minClearance? })` | returns **two** stacks: low-side and high-side clearance; sizes enter with sensitivity ½ | min 0 (must) |
| `thermal({ material \| alphaPerK, lengthMm, deltaTMinK, deltaTMaxK, direction })` | a contributor α·L·ΔT | — |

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

**B. Samantha `board-in-pocket`**: lip placed by hand 26.5 ± 0.5 (uniform), wall 2.0 ± 0.3, board 24.0 ± 0.2.
- nominal = 26.5 − 2.0 − 24.0 = **0.50**; worst case = 0.50 ± 1.0 = **−0.50 … 1.50**
- σ = √((0.5/√3)² + (0.3/3)² + (0.2/3)²) = √(0.08333 + 0.01 + 0.00444) = 0.3127; RSS = 0.50 ± 0.938 = **−0.44 … 1.44**

**C. Samantha `plate-clearance`** (lowest plate corner, 5 kg on the plate):
- nominal = 6.0 + 12.7 + 4.3 − 21.0 − 0.30 (deflection) − 0 (warp) − 0.0143 (PLA rim, α·21·10 K) + 0.0029 (aluminium cell) = **1.69**
- the warp band is +0.4/−0 on a −1 contributor, so the mean is 0.2 lower: ḡ = 1.49
- T_wc = 0.3 + 0.2 + 0.3 + 0.3 + 0.2 + 0.2 + 0.0143 + 0.0029 = 1.517 → worst case **−0.03 … 3.01**

### Severity (what Dalgrak acts on)

Per side of the requirement (min, max):

| Worst case | RSS | must | should |
|---|---|---|---|
| passes | — | no finding | no finding |
| fails by more than `uncertaintyMm` | fails | **blocked** (`fit-fails`) | warning (`fit-fails`) |
| fails | passes (or fails within `uncertaintyMm`) | **warning** (`fit-fails-sometimes`): "most builds fit, some will not" | info |

`uncertaintyMm` (default 0) is how far past the limit the worst case must go before the result counts as
definite. Use it for the measurement or model uncertainty of your numbers. The Monte Carlo fraction appears
in every message ("about 2 of every 1,000 builds do not fit") but does not change the severity.

## 3. Rules (`RULES`)

| ruleId | Severity | When | Source |
|---|---|---|---|
| `fit-fails` | blocked (must) / warning (should) | worst case and RSS both violate the requirement | methods above; the decision rule is this package's own policy (`assumption: true`) |
| `fit-fails-sometimes` | warning (must) / info (should) | worst case violates, RSS passes | same (`assumption: true`) |
| `suggested-fix` | info | any worst-case violation. Options: open/close the gap by X (all builds, and the smaller X for most builds); tighten the biggest contributor from ±a to ±b; when the window is narrower than the tolerance sum or tightening alone is not enough, a locating feature (slot, ledge, dowel) or a fit adjustable at assembly (slotted hole + screw) instead of hand-placed tape | arithmetic on the stack |
| `top-contributor` | info | always, when anything varies | arithmetic on the stack |
| `assumed-tolerance` | info | the stack uses preset or material values flagged `assumption: true` | — |

Findings are sorted blocked → warning → info. `affected` holds the stack id and `stackId.contributorId`.
`options.disable` removes rules by id.

## 4. Presets and their sources

**Every preset value below is `assumption: true`.** This package was written on 2026-11-29 in a cloud
environment whose network allowed package registries only. Every page we tried to open for these numbers
was blocked: ISO 2768 reproductions, the Hubs/Xometry/Formlabs design guides, Ponoko, JLCPCB, Samtec,
M5Stack and USB-IF. We did not fill a `source` from memory. Each preset carries `checkSource`, the
document to open. Once someone has read that page, set `source` to its URL and `assumption` to false.

| id | Value | Distribution | Check against |
|---|---|---|---|
| `iso2768-m` | ≤3: ±0.1 · ≤6: ±0.1 · ≤30: ±0.2 · ≤120: ±0.3 · ≤400: ±0.5 | normal | ISO 2768-1:1989 Table 1 |
| `iso2768-f` | ≤3: ±0.05 · ≤6: ±0.05 · ≤30: ±0.1 · ≤120: ±0.15 · ≤400: ±0.2 | normal | ISO 2768-1:1989 Table 1 |
| `fdm-service` | ±0.5 % of size, floor ±0.5 | normal | Hubs / Protolabs Network FDM accuracy page |
| `fdm-desktop` | ≤50: ±0.2 · ≤100: ±0.25 · ≤200: ±0.3 · ≤300: ±0.4 (XY) | normal | your printer: print and measure a coupon |
| `fdm-desktop-z` | ≤50: ±0.1 · ≤300: ±0.2 (height) | normal | your printer: height coupon |
| `resin-desktop` | ≤30: ±0.1 · ≤80: ±0.15 · ≤150: ±0.25 | normal | Formlabs Form 3/4 design guide, resin printer spec |
| `laser-acrylic` | ≤100: ±0.1 · ≤300: ±0.2 | normal | Ponoko / SendCutSend material page |
| `laser-sheet-thickness` | 3 mm class: ±0.3 | normal | the sheet supplier's thickness tolerance |
| `pcb-outline` | ±0.2 (routed) | normal | JLCPCB / PCBWay capabilities |
| `pcb-thickness` | ±10 %, floor ±0.1 | normal | JLCPCB / PCBWay capabilities |
| `header-position` | ±0.1 | normal | header datasheet (Samtec TSW, Amphenol FCI, Würth 61300) |
| `header-seat` | ±0.3, adjustable | uniform | measure after pressing the board home |
| `module-outline` | ±0.2 | normal | the module's mechanical drawing or 3 caliper samples |
| `hand-placement` | ±1.0, adjustable | uniform | no published source exists: measure 5 of your own placements |
| `it13` | H13: ≤3: +0.14 · ≤6: +0.18 · ≤10: +0.22 · ≤18: +0.27 (−0) | normal | ISO 286-1:2010 Table 1, ISO 273 |
| `screw-major-6g` | ≤3: −0.02…−0.13 · ≤6: −0.02…−0.17 | normal | ISO 965-2/-3 |

Thermal coefficients (`THERMAL_MATERIALS`, all assumptions): PLA 68 µm/m·K (the high end of the
roughly 40–70 we saw in search summaries, so growth is not under-estimated), PETG 60, ABS 90, aluminium 23.
Check against the technical data sheet of the filament or alloy you actually use.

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

## 6. The Samantha example (`examples/sam-scale.json`)

Samantha is a stock scale: an ATOMS3 Lite on a header over an HX711 board, a 5 kg bar load cell, a printed
88×58×21 mm body with a 2 mm wall, an L-bracket taped behind the board, and a scale plate on the load cell's
free end. The nominal geometry comes from `1dyne/vibe-forge` `apps/web/lib/bench/sam-seed.json`. Printed-part
tolerances use that housing plan's own `toleranceMm: 0.3`. Run it with `npm run example` (add `en` for English).

| Stack | Nominal | Worst case | RSS (3σ) | MC out of spec | Result |
|---|---|---|---|---|---|
| `board-in-pocket` (taped bracket lip, hand-placed ±0.5) | 0.50 | −0.50 … 1.50 | −0.44 … 1.44 | 9.7 % | **blocked** |
| `board-in-pocket-printed-ledge` (proposed fix) | 0.50 | −0.30 … 1.30 | 0.03 … 0.97 | 0.11 % | warning |
| `usb-notch-z` (bottom edge of the U-notch) | 1.90 | 0.45 … 3.35 | 1.29 … 2.51 | 0 % | ok |
| `usb-notch-x` (side of the notch, board placed by hand ±1) | 2.30 | 0.75 … 3.85 | 0.75 … 3.85 | 0 % | ok |
| `plate-clearance` (5 kg on the plate, warm-up +20 K) | 1.69 | −0.03 … 3.01 | 0.80 … 2.17 | 0 % | warning |
| `plate-to-strip` (plate vs front strip, y) | 1.50 | −0.20 … 3.20 | 0.62 … 2.38 | 0.02 % | warning |
| `usb-plug-reach` | — | — | — | — | **skipped** (plug length and mating depth unknown) |

What it means, in plain words:

- **The taped bracket is the weak point.** With only 0.5 mm of designed play, placing the bracket by hand
  (assumed ±0.5 mm) decides whether the board fits. In about 1 of 10 builds the bracket either pushes the
  board or leaves room for it to slide back when the USB plug is pushed in. The bracket position is the
  biggest contributor (50 %). This is exactly what went wrong at the 2026-11-28 meetup: the fixing turned
  out to be tape, and people had to correct the assembly by hand. The fix the library proposes is to print a
  locating ledge into the body instead of taping. The `board-in-pocket-printed-ledge` stack shows that this
  drops the result to a warning (about 1 in 1,000 builds). The "blocked" depends on the ±0.5 mm placement
  assumption. Measuring five real placements would settle it.
- **The USB notch is fine.** The 13×6 mm U-notch leaves at least 0.45 mm below the plug and 0.75 mm at
  the side even in the worst case. Whether the plug goes in **far enough** through the 2 mm wall could not
  be checked: no plug or receptacle dimension could be opened. That stack is reported as skipped, not as passed.
- **Plate clearance under load: most builds fit, some will not.** With 5 kg on the plate (assumed load-cell
  deflection 0.1–0.5 mm), print warp of the plate corner (0–0.4 mm, assumed) and a warm room, the plate keeps
  0.8–2.2 mm from the body in practically every build. Only the theoretical worst case touches (−0.03 mm).
  Opening the designed 2 mm gap by 0.03 mm removes even that. Measure the real deflection with 5 kg before
  changing anything.
- **Plate to front strip: most builds fit, some will not.** The 1.5 mm gap is eaten by seven small errors in a
  chain: plate edge to its holes, screw play, load-cell holes, load-cell screw play, body boss, strip pins,
  strip edge. About 2 in 10,000 builds rub. The fix is to open the gap by 0.7 mm, or to locate the strip
  and the plate on the same part, so the chain is shorter.

Values marked "assumption" in the JSON notes are guesses with stated ranges, not measurements: load-cell
deflection, plate warp, tape thickness, plug shell size, hand-placement spread, and the USB receptacle height
on the module (derived from the seed's notch position).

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
- **Preset values are unverified assumptions** (see §4), and the textbook examples were checked through
  open-source restatements, not the books (see §5).
- **Not checked because the data could not be opened:** USB Type-C plug and receptacle dimensions, the
  ATOMS3 Lite mechanical drawing (USB-C position), and the 5 kg load-cell deflection.

## 8. API summary

`checkTolerances(input, options?)` (alias `check`) → `CheckResult & { analyses }` ·
`analyzeStack(stack, settings?)` · `RULES` · `PRESETS`, `findPreset`, `presetTolerance` · `THERMAL_MATERIALS` ·
`shaftInHole`, `partInPocket`, `stackUnderLid`, `openingToConnector`, `thermal` ·
`worstCase`, `rss`, `mrss`, `drakeFactor`, `monteCarlo`, `contributions`, `nominalGap`, `meanGap`, `gapStdDev` ·
`createRng` · `planFix` · `MESSAGES` (ko/en, with a `glossary`).

MIT licence. Contributions that replace an `assumption: true` with a source you actually opened are very welcome.
