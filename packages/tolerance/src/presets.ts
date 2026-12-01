// Tolerance presets and thermal coefficients.
//
// HONESTY NOTE: the package was first written (2026-11-29) without network access, so every value
// started as `assumption: true`. A source pass on 2026-12-01 opened the pages named in `checkSource`
// where they could be reached. A value has `assumption: false` only when `source` holds the URL that
// was opened, the figure quoted from it and the access date. Everything else is still an assumption;
// README §4 records what was opened for it and why that did not settle the value.
// Do not change `assumption` to false without filling `source` with the URL you opened.

import type { Distribution } from "./types.js";

export type SizeBand = { /** Applies to |nominal| ≤ upToMm (and > previous band). */ upToMm: number; plus: number; minus: number };

export type PercentBand = { upToMm: number; percent: number; minMm: number };

export type Preset = {
  id: string;
  title: string;
  titleKo: string;
  /** Fixed band table by nominal size, a percentage of the size with a floor, or a percentage per size band. */
  bands?: SizeBand[];
  percent?: { percent: number; minMm: number; maxSizeMm?: number };
  /** Symmetric ±max(size·percent/100, minMm), with percent and floor chosen by size band (|nominal| ≤ upToMm). */
  percentBands?: PercentBand[];
  distribution: Distribution;
  /** Position set by hand at assembly (affects fix advice). */
  adjustable?: boolean;
  source: string | null;
  assumption: boolean;
  /** What should be opened to confirm the value. */
  checkSource: string;
  note?: string;
};

const sym = (upToMm: number, t: number): SizeBand => ({ upToMm, plus: t, minus: t });
const N: Distribution = { kind: "normal", cpk: 1 };

export const PRESETS: Preset[] = [
  {
    id: "iso2768-m", title: "ISO 2768-1 general tolerance, class m (medium), linear", titleKo: "ISO 2768-1 일반 공차 m(보통) 등급, 길이",
    bands: [sym(3, 0.1), sym(6, 0.1), sym(30, 0.2), sym(120, 0.3), sym(400, 0.5)], distribution: N,
    source: null, assumption: true, checkSource: "ISO 2768-1:1989 Table 1 (linear dimensions). A supplier's reproduction is not the standard",
    note: "For machined parts. Values below 0.5 mm are not covered by the standard."
  },
  {
    id: "iso2768-f", title: "ISO 2768-1 general tolerance, class f (fine), linear", titleKo: "ISO 2768-1 일반 공차 f(정밀) 등급, 길이",
    bands: [sym(3, 0.05), sym(6, 0.05), sym(30, 0.1), sym(120, 0.15), sym(400, 0.2)], distribution: N,
    source: null, assumption: true, checkSource: "ISO 2768-1:1989 Table 1 (linear dimensions)"
  },
  {
    id: "fdm-service", title: "FDM print from a print service (prototyping / desktop-class FDM)", titleKo: "FDM 출력 (출력 서비스, 시제품용 FDM)",
    percent: { percent: 0.5, minMm: 0.5 }, distribution: N,
    source: "https://www.hubs.com/3d-printing/fdm/ (accessed 2026-12-01): Prototyping FDM \"± 0.5% with a lower limit on ± 0.5 mm\"; Industrial FDM \"± 0.3% with a lower limit of ± 0.3 mm\". Same figures on https://www.protolabs.com/services/3d-printing/fused-deposition-modeling/ (same company). This is Protolabs Network's statement of its own process.",
    assumption: false, checkSource: "Hubs / Protolabs Network FDM capabilities page",
    note: "Protolabs Network's prototyping (desktop-class) FDM. Its industrial FDM is ±0.3 % with a ±0.3 mm floor; give that as an explicit tolerance if you order industrial FDM."
  },
  {
    id: "fdm-desktop", title: "FDM print, calibrated desktop printer, XY", titleKo: "FDM 출력 (잘 맞춘 가정용 프린터), 가로·세로",
    bands: [sym(50, 0.2), sym(100, 0.25), sym(200, 0.3), sym(300, 0.4)], distribution: N,
    source: null, assumption: true, checkSource: "Your own printer: print a test coupon with the same material and settings and measure it; or the printer maker's accuracy statement",
    note: "Our assumption for a well-calibrated 0.4 mm nozzle printer. Holes usually print smaller than drawn; measure."
  },
  {
    id: "fdm-desktop-z", title: "FDM print, calibrated desktop printer, Z (height)", titleKo: "FDM 출력 (가정용 프린터), 높이",
    bands: [sym(50, 0.1), sym(300, 0.2)], distribution: N,
    source: null, assumption: true, checkSource: "Your own printer: measure a printed height coupon (height is usually within about one layer)",
    note: "Our assumption: about one 0.2 mm layer total band at small heights."
  },
  {
    id: "resin-desktop", title: "Resin (SLA / MSLA) print, desktop", titleKo: "레진(SLA·MSLA) 출력, 가정용",
    percentBands: [{ upToMm: 30, percent: 0.5, minMm: 0.08 }, { upToMm: 80, percent: 0.2, minMm: 0.08 }, { upToMm: 150, percent: 0.3, minMm: 0.15 }], distribution: N,
    source: "https://formlabs.com/3d-printers/resin/tech-specs/ (accessed 2026-12-01), Typical Dimensional Tolerances (XY): Form Studio 1 (MSLA) \"1-30 mm features ±0.5% average (lower limit: ±0.08 mm)\", \"31-80 mm features ±0.2% average (lower limit: ±0.08 mm)\"; Form 4 \"1-30 mm features: ±0.15% (lower limit: ±0.02 mm)\", \"31-80 mm features: ±0.2% (lower limit: ±0.06 mm)\", \"81-150 mm features: ±0.3% (lower limit: ±0.15 mm)\". Form 4 figures also in https://formlabs.com/white-papers/form-4-design-guide/. The printer maker's statement for its own printers and resins.",
    assumption: false, checkSource: "Formlabs Form 4 design guide / resin printer tech specs, or the resin printer maker's spec",
    note: "Per band we take the wider of Formlabs' two current desktop printers: Form Studio 1 up to 80 mm, Form 4 for 81–150 mm. Form Studio 1's 81–150 mm line (±0.03 %, floor 0.08 mm) is smaller than its own value at 80 mm, so we treat it as a likely typo and do not use it. Other makers' MSLA printers are not covered by this source."
  },
  {
    id: "laser-acrylic", title: "Laser-cut acrylic sheet, outline", titleKo: "레이저 커팅 아크릴, 외곽",
    bands: [sym(100, 0.1), sym(300, 0.2)], distribution: N,
    source: null, assumption: true, checkSource: "Ponoko or SendCutSend material tolerance page for the sheet you order (kerf about 0.1–0.2 mm is compensated by the service)"
  },
  {
    id: "laser-sheet-thickness", title: "Acrylic / plywood sheet thickness (3 mm class)", titleKo: "아크릴·합판 두께 (3mm급)",
    bands: [sym(6, 0.3)], distribution: N,
    source: null, assumption: true, checkSource: "The sheet supplier's thickness tolerance (cast acrylic varies more than extruded; plywood varies a lot)"
  },
  {
    id: "pcb-outline", title: "PCB outline, routed edge", titleKo: "PCB 외곽 (라우팅 가공)",
    bands: [sym(1000, 0.2)], distribution: N,
    source: "https://jlcpcb.com/capabilities/pcb-capabilities (accessed 2026-12-01): \"Dimension tolerance for routed board edges: ±0.2 mm (regular precision); ±0.1 mm (high precision)\" and \"Dimension tolerance for V-cut board edges: ±0.4 mm\". JLCPCB's statement of its own process.",
    assumption: false, checkSource: "JLCPCB or PCBWay capabilities page, 'board outline tolerance'",
    note: "JLCPCB regular precision, routed edge. A V-cut (V-score) edge is ±0.4 mm: give that as an explicit tolerance. Other fabs state their own value."
  },
  {
    id: "pcb-thickness", title: "PCB thickness, ±10 % (±0.1 mm below 1.0 mm)", titleKo: "PCB 두께, ±10% (1.0mm 미만은 ±0.1mm)",
    percent: { percent: 10, minMm: 0.1 }, distribution: N,
    source: "https://jlcpcb.com/capabilities/pcb-capabilities (accessed 2026-12-01): \"Thickness Tolerance (Thickness≥1.0mm) ± 10%\", e.g. 1.6 mm → 1.44–1.76 mm; below 1.0 mm \"± 0.1mm\", e.g. 0.8 mm → 0.7–0.9 mm. JLCPCB's statement of its own process.",
    assumption: false, checkSource: "JLCPCB or PCBWay capabilities page, 'board thickness tolerance'",
    note: "±10 % for boards ≥ 1.0 mm, ±0.1 mm below (the floor reproduces the thinner-board rule exactly)."
  },
  {
    id: "header-position", title: "2.54 mm pin header, pin position (non-cumulative)", titleKo: "2.54mm 핀 헤더, 핀 위치",
    bands: [sym(100, 0.1)], distribution: N,
    source: null, assumption: true, checkSource: "Connector datasheet of the header you use (e.g. Samtec TSW drawing, Amphenol FCI or Würth 61300 series)"
  },
  {
    id: "header-seat", title: "Board seated on a pin header / socket (seating height, by hand)", titleKo: "헤더·소켓에 꽂은 보드의 높이 (손으로 꽂음)",
    bands: [sym(20, 0.3)], distribution: { kind: "uniform" }, adjustable: true,
    source: null, assumption: true, checkSource: "Measure the stack height after pressing the board in fully; datasheet seating plane tolerance of the header and socket",
    note: "Our assumption: boards are rarely pushed fully home by hand."
  },
  {
    id: "module-outline", title: "Bought module outline (plastic case / PCB module)", titleKo: "사서 쓰는 모듈의 바깥 크기",
    bands: [sym(100, 0.2)], distribution: N,
    source: null, assumption: true, checkSource: "The module's mechanical drawing (e.g. docs.m5stack.com product page) or measure 3 samples with calipers"
  },
  {
    id: "hand-placement", title: "Part placed by hand and fixed with tape / glue", titleKo: "손으로 자리 잡고 테이프·접착제로 붙인 부품의 위치",
    bands: [sym(1000, 1.0)], distribution: { kind: "uniform" }, adjustable: true,
    source: null, assumption: true, checkSource: "No published source exists. Measure how far your own placements land from the mark (try 5 times)",
    note: "Our assumption: ±1 mm, every value inside equally likely."
  },
  {
    id: "it13", title: "ISO 286 grade IT13 (e.g. ISO 273 medium clearance hole H13)", titleKo: "ISO 286 IT13 등급 (예: ISO 273 보통 나사 구멍 H13)",
    // Hole basis H: 0 below, +IT above.
    bands: [{ upToMm: 3, plus: 0.14, minus: 0 }, { upToMm: 6, plus: 0.18, minus: 0 }, { upToMm: 10, plus: 0.22, minus: 0 }, { upToMm: 18, plus: 0.27, minus: 0 }], distribution: N,
    source: null, assumption: true, checkSource: "ISO 286-1:2010 Table 1 (standard tolerance grades IT13) and ISO 273 (clearance holes for bolts and screws)"
  },
  {
    id: "screw-major-6g", title: "Metric screw major diameter, 6g (M2–M5)", titleKo: "미터 나사 바깥지름, 6g (M2~M5)",
    // Below nominal: about −0.02 … −0.15 mm for M3 (assumption).
    bands: [{ upToMm: 3, plus: -0.02, minus: 0.13 }, { upToMm: 6, plus: -0.02, minus: 0.17 }], distribution: N,
    source: null, assumption: true, checkSource: "ISO 965-2 / ISO 965-3 (limits of sizes for general-purpose metric screw threads, tolerance class 6g)",
    note: "plus is negative: the whole band lies below the nominal size."
  }
];

export type ThermalMaterial = { id: string; title: string; titleKo: string; alphaPerK: number; source: string | null; assumption: boolean; checkSource: string; note?: string };

export const THERMAL_MATERIALS: ThermalMaterial[] = [
  { id: "PLA", title: "PLA (printed)", titleKo: "PLA (출력물)", alphaPerK: 101e-6,
    source: "https://www.hubs.com/3d-printing/plastic/pla/fdm-prototyping-pla/ (accessed 2026-12-01): material properties, thermal expansion coefficient \"101\" in the page's unit \"10^-6/ºC\" (unit label from https://www.hubs.com/material-subset-tables.js). Protolabs Network's value for the PLA it prints; no test standard is named.",
    assumption: false,
    checkSource: "The technical data sheet of the filament you buy (CLTE, ISO 11359-2)",
    note: "The only PLA figure we could open. It is a print service's value for its own PLA, not a filament data sheet, and the same field on Hubs' ABS pages is inconsistent (see README §4), so check your filament's data sheet when the thermal term matters." },
  { id: "PETG", title: "PETG (printed)", titleKo: "PETG (출력물)", alphaPerK: 60e-6, source: null, assumption: true,
    checkSource: "The filament maker's technical data sheet (CLTE)" },
  { id: "ABS", title: "ABS (printed)", titleKo: "ABS (출력물)", alphaPerK: 90e-6, source: null, assumption: true,
    checkSource: "The filament maker's technical data sheet (CLTE); search summaries showed 72–108 µm/m·K for ABS grades" },
  { id: "aluminium", title: "Aluminium alloy (e.g. 6061)", titleKo: "알루미늄 합금 (예: 6061)", alphaPerK: 23e-6,
    source: "https://www.hubs.com/cnc-machining/metal/aluminum/aluminum-6061/ (accessed 2026-12-01): Aluminum 6061-T6 material properties, thermal expansion coefficient \"22,7 - 23,9\" in the page's unit \"10^-6/ºC\" (unit label from https://www.hubs.com/material-subset-tables.js). 23 lies inside that range.",
    assumption: false,
    checkSource: "The alloy datasheet (e.g. ASM / MatWeb entry for 6061-T6)",
    note: "Stated for 6061-T6; other alloys differ." }
];

export function findPreset(id: string): Preset | undefined {
  return PRESETS.find((p) => p.id === id);
}

/** Tolerance band of a preset for a given nominal size. null when the size is outside the preset's table. */
export function presetTolerance(p: Preset, nominal: number): { plus: number; minus: number } | null {
  const size = Math.abs(nominal);
  if (p.percent) {
    if (p.percent.maxSizeMm != null && size > p.percent.maxSizeMm) return null;
    const t = Math.max(size * p.percent.percent / 100, p.percent.minMm);
    return { plus: t, minus: t };
  }
  if (p.percentBands) {
    for (const b of p.percentBands) if (size <= b.upToMm) {
      const t = Math.max(size * b.percent / 100, b.minMm);
      return { plus: t, minus: t };
    }
    return null;
  }
  for (const b of p.bands ?? []) if (size <= b.upToMm) return { plus: b.plus, minus: b.minus };
  return null;
}
