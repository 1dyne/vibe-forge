// ───────────── Shared checker contract (CONTRACT.md) ─────────────

export type Severity = "info" | "warning" | "blocked";

export type Finding = {
  /** Stable id, kebab-case, never reused for a different meaning. */
  ruleId: string;
  severity: Severity;
  /** What the finding is about: "partId.featureId", fit ids, part ids */
  affected: string[];
  /** One or two plain sentences a beginner can act on, in the requested locale. */
  message: string;
  /** The numbers that triggered it */
  evidence: string;
  /** What to do about it, when there is a standard fix */
  fix?: string;
};

export type RuleInfo = {
  id: string;
  title: string;
  /** Where the threshold or rule comes from (URL or citation). null when none was opened. */
  source: string | null;
  /** true when the threshold is our own assumption */
  assumption: boolean;
};

export type CheckResult = {
  findings: Finding[];
  summary: { blocked: number; warning: number; info: number };
  /** Rules that could not run because the input lacked the data */
  skipped: SkipEntry[];
};

/**
 * One rule that could not run. `ruleId` and `why` are the contract fields; `needs` and `affected`
 * are extra (optional in the type, always filled by this package).
 */
export type SkipEntry = {
  ruleId: string;
  /** Plain-language reason naming what the person should provide, in the requested locale */
  why: string;
  /** Machine-readable input paths that would let the rule run: "process.nozzleMm", "<part>.<feature>.thicknessMm", "fits.<fit>.retention", "<part>.sizeMm". Empty when no input field would help (e.g. an open mesh). */
  needs?: string[];
  /** Part / feature / fit ids the skip applies to (one entry covers all of them) */
  affected?: string[];
};

export type CheckOptions = { locale?: "ko" | "en"; disable?: string[] };

/** RuleInfo plus what this package needs to document a rule. Assignable to RuleInfo. */
export type PrintRuleInfo = RuleInfo & {
  /** Which input level the rule runs on */
  level: "parametric" | "mesh";
  /** Highest severity the rule can emit */
  maxSeverity: Severity;
  /** The threshold in words, with how it scales with nozzle / layer */
  threshold: string;
  /** When `assumption` is true: which published guide or standard should be checked to replace the assumption */
  verifyAgainst?: string;
};

// ───────────── Input level 1: parametric ─────────────

export type Vec3 = [number, number, number];

/**
 * Printing process. Every field except `kind` is optional, but rules that need a missing
 * field are reported in `skipped` instead of guessing.
 */
export type ProcessSpec = {
  kind: "fdm" | "resin";
  /** FDM nozzle diameter, mm (e.g. 0.4) */
  nozzleMm?: number;
  /** Layer height, mm (e.g. 0.2 for FDM, 0.05 for resin) */
  layerHeightMm?: number;
  /** Material name. Recognised: PLA, PETG, ABS, ASA, TPU, PA (nylon), PP, PC, resin-standard, resin-tough, resin-flexible. Others are kept but material-specific rules skip. */
  material?: string;
  /** Printable volume X × Y × Z, mm */
  bedMm?: Vec3;
  /** Are support structures allowed for this print? */
  supportsAllowed?: boolean;
  /**
   * Printer capability: ± error of any printed dimension (hole diameter, pin diameter, slot width), mm.
   * Measure it with a test print. Used for worst-case fits. Not the same as a design clearance.
   */
  dimensionalErrorMm?: number;
  /** @deprecated Same meaning as dimensionalErrorMm (printer error), kept for compatibility. Do not put a design clearance here. */
  toleranceMm?: number;
};

export type FeatureBase = {
  /** Unique inside its part */
  id: string;
  /** Name shown to people in messages (e.g. "고정 핀 1"); the id is used only in `affected` */
  name?: string;
  /** Free text, not used by rules */
  note?: string;
};

/** Axis of a hole, pin or beam relative to the print (build) direction. vertical = along +Z (layers stack along it). */
export type PrintAxis = "vertical" | "horizontal";

export type ScrewSize = "M2" | "M2.5" | "M3" | "M4" | "M5" | "M6";

export type WallFeature = FeatureBase & {
  type: "wall";
  thicknessMm?: number;
  heightMm?: number;
  /** true when the wall stands alone (not braced by corners, ribs or a lid) */
  freeStanding?: boolean;
};
export type HoleFeature = FeatureBase & {
  type: "hole";
  diameterMm?: number;
  axis?: PrintAxis;
  through?: boolean;
  depthMm?: number;
};
export type BossFeature = FeatureBase & {
  type: "boss";
  outerDiameterMm?: number;
  /** Hole inside the boss, if any */
  holeDiameterMm?: number;
  heightMm?: number;
};
export type PinFeature = FeatureBase & {
  type: "pin";
  diameterMm?: number;
  heightMm?: number;
  axis?: PrintAxis;
};
export type OverhangFeature = FeatureBase & {
  type: "overhang";
  /** Angle of the downward-facing surface measured from vertical: 0° = vertical wall, 90° = flat ceiling */
  angleDeg?: number;
  /** true when supports are planned under this surface */
  supported?: boolean;
};
export type BridgeFeature = FeatureBase & {
  type: "bridge";
  /** Unsupported distance between the two ends, mm */
  spanMm?: number;
  supported?: boolean;
};
export type TextFeature = FeatureBase & {
  type: "text";
  mode: "emboss" | "engrave";
  /** Narrowest line of a letter, mm */
  strokeWidthMm?: number;
  /** Raise (emboss) or cut depth (engrave), mm */
  depthMm?: number;
  /** Face the text is on, as printed */
  face?: "top" | "side" | "bottom";
};
export type SnapFeature = FeatureBase & {
  type: "snap";
  /** Cantilever length from root to hook, mm */
  lengthMm?: number;
  /** Beam thickness in the bending direction, mm */
  thicknessMm?: number;
  /** How far the hook must bend to pass the catch, mm */
  deflectionMm?: number;
  /** Direction the beam grows from its root, relative to the build direction */
  beamAxis?: PrintAxis;
};
export type LivingHingeFeature = FeatureBase & {
  type: "livingHinge";
  thicknessMm?: number;
  /** true when the hinge is printed lying flat so the bend line lies inside a layer */
  printedFlat?: boolean;
};
export type SlotFeature = FeatureBase & {
  type: "slot";
  /** Inner width (the gap a tab or board slides into), mm */
  widthMm?: number;
};
export type TabFeature = FeatureBase & {
  type: "tab";
  /** Thickness of the tab that goes into a slot, mm */
  thicknessMm?: number;
};
export type InsertSpec = {
  /** Name / maker part number, for the message */
  name?: string;
  /** Hole diameter the insert maker recommends, mm (from the insert datasheet) */
  recommendedHoleMm?: number;
  /** Insert length, mm */
  lengthMm?: number;
  /** Insert outer (knurl) diameter, mm */
  outerDiameterMm?: number;
};
export type NutSpec = {
  /** Nut width across flats, mm. If omitted, the ISO 4032 table value (assumption) is used. */
  acrossFlatsMm?: number;
  /** Nut thickness, mm. If omitted, the table value (assumption) is used. */
  thicknessMm?: number;
};
export type ScrewFeature = FeatureBase & {
  type: "screw";
  screw?: ScrewSize;
  /** clearance = screw passes through freely; self_tap = screw cuts its own thread in plastic; heat_insert = brass insert melted in; nut_trap = hex pocket holds a nut */
  method?: "clearance" | "self_tap" | "heat_insert" | "nut_trap";
  /** Printed hole diameter, mm */
  holeDiameterMm?: number;
  axis?: PrintAxis;
  /** Hole depth (blind) or plastic thickness the screw goes through, mm */
  depthMm?: number;
  /** Plastic between the hole and the outside of the boss / wall, mm */
  wallAroundMm?: number;
  /** Length of thread engaged in plastic (self_tap), mm */
  engagementMm?: number;
  insert?: InsertSpec;
  nut?: NutSpec;
  /** Across-flats of the printed hex pocket (nut_trap), mm */
  pocketAcrossFlatsMm?: number;
  /** Depth of the hex pocket (nut_trap), mm */
  pocketDepthMm?: number;
  /** true when tightening this screw squeezes a printed plastic part */
  clampsPrintedPart?: boolean;
  /** What the clamped joint carries: measurement = sits in a sensor's force path (e.g. load cell); structural = holds weight or force; none */
  loadPath?: "measurement" | "structural" | "none";
};
export type OpeningFeature = FeatureBase & {
  type: "opening";
  /** Opening width and height, mm */
  widthMm?: number;
  heightMm?: number;
  /** true when the opening is a U-notch open at the top (height not limiting) */
  openTop?: boolean;
  /** The plug that must pass through: measure the plastic overmold of the cable, not the metal tip */
  connector?: { name?: string; widthMm?: number; heightMm?: number };
};

export type Feature =
  | WallFeature
  | HoleFeature
  | BossFeature
  | PinFeature
  | OverhangFeature
  | BridgeFeature
  | TextFeature
  | SnapFeature
  | LivingHingeFeature
  | SlotFeature
  | TabFeature
  | ScrewFeature
  | OpeningFeature;

export type PrintPart = {
  id: string;
  name?: string;
  /** Overall size as printed: X, Y on the bed, Z up, mm */
  sizeMm?: Vec3;
  /** Free text: how the part sits on the bed */
  orientation?: string;
  /** Overrides process.material */
  material?: string;
  /** Overrides process.dimensionalErrorMm for this part */
  dimensionalErrorMm?: number;
  /** @deprecated alias of dimensionalErrorMm */
  toleranceMm?: number;
  /** Resin: hollowed part. enclosed = the cavity is closed off from the outside except through drain holes */
  hollow?: { enclosed: boolean; drainHoleDiameterMm?: number };
  features?: Feature[];
};

export type FitEnd = {
  part: string;
  /** Feature id in that part; its size is used when sizeMm is not given */
  feature?: string;
  /** Inner size for the hole side (hole diameter, slot width, gap); outer size for the shaft side (pin diameter, tab thickness, board+stack height) */
  sizeMm?: number;
};

export type Fit = {
  id: string;
  /** Name shown to people in messages */
  name?: string;
  /** press = must grip by interference; slip = must slide in freely; slot = a tab, board or block slides into a gap */
  kind: "press" | "slip" | "slot";
  hole: FitEnd;
  shaft: FitEnd;
  /**
   * Designed clearance (hole − shaft, diametral), mm: negative = interference. Used when the two sizes are not
   * both given; when they are, the sizes win.
   */
  designClearanceMm?: number;
  /** Printer error for this fit (± per dimension); overrides the parts' and the process value */
  dimensionalErrorMm?: number;
  /** @deprecated alias of dimensionalErrorMm */
  toleranceMm?: number;
  /** What keeps the two parts together once assembled */
  retention?: "none" | "friction" | "detent" | "snap" | "screw" | "tape" | "glue";
  note?: string;
};

export type PrintInput = {
  process: ProcessSpec;
  parts: PrintPart[];
  fits?: Fit[];
};

// ───────────── Input level 2: mesh ─────────────

/** Indexed triangle mesh. positions = [x0,y0,z0, x1,y1,z1, ...] in mm; indices = 3 per triangle, counter-clockwise seen from outside. */
export type IndexedMesh = { positions: number[]; indices: number[] };

export type MeshPart = {
  id: string;
  name?: string;
  /** Material for the mass estimate; overrides process.material */
  material?: string;
} & (
  | { mesh: IndexedMesh }
  /** Binary or ASCII STL as base64 */
  | { stlBase64: string }
  /** ASCII STL text */
  | { stlAscii: string }
);

export type MeshInput = {
  /** Mesh coordinates are as printed: +Z is the build direction, the bed is the lowest Z */
  process: ProcessSpec;
  parts: MeshPart[];
};
