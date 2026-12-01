// English messages. Same keys and parameters as ko.ts (checked by the type).
// `ref` is a display name ("body wall", or the feature's own name), never only an internal id.
import { dims, n, pct, type Msg } from "./format.js";
import type { Messages } from "./ko.js";
import type { Feature } from "../types.js";

type Ref = { ref: string };
const C = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const err = (tol: number, assumed: boolean) => `±${n(tol)} mm${assumed ? " (typical value from the guides, none was given)" : ""}`;

const FEATURE_WORD: Record<Feature["type"], string> = {
  wall: "wall", hole: "hole", boss: "boss", pin: "pin", overhang: "overhang", bridge: "bridge", text: "text",
  snap: "snap hook", livingHinge: "living hinge", slot: "slot", tab: "tab", screw: "screw hole", opening: "cable opening"
};

const FIELDS: Record<string, string> = {
  "process.nozzleMm": "the printer's nozzle diameter (mm, often 0.4)",
  "process.layerHeightMm": "the layer height (mm, often 0.2)",
  "process.bedMm": "the printer's build volume (X × Y × Z mm)",
  "process.supportsAllowed": "whether supports may be used",
  "process.dimensionalErrorMm": "the printer's dimensional error (± mm; print and measure a test piece)",
  "dimensionalErrorMm": "the printer's dimensional error (± mm; print and measure a test piece)",
  "material": "the material (PLA, PETG, …)",
  "sizeMm": "the part's overall size (X × Y × Z mm)",
  "thicknessMm": "its thickness (mm)",
  "heightMm": "its height (mm)",
  "freeStanding": "whether the wall stands alone with nothing bracing it",
  "diameterMm": "its diameter (mm)",
  "axis": "whether it is printed standing up or lying down",
  "outerDiameterMm": "its outer diameter (mm)",
  "angleDeg": "its angle (degrees from vertical)",
  "spanMm": "the distance between its two ends (mm)",
  "strokeWidthMm": "the letter stroke width (mm)",
  "depthMm": "its depth (mm)",
  "lengthMm": "its length (mm)",
  "deflectionMm": "how far the hook bends to pass the catch (mm)",
  "beamAxis": "whether the hook is printed standing up or lying down",
  "printedFlat": "whether the hinge is printed lying flat",
  "screw": "the screw size (e.g. M3)",
  "holeDiameterMm": "the hole diameter (mm)",
  "engagementMm": "how much thread grips the plastic (mm)",
  "wallAroundMm": "the plastic thickness around the hole (mm)",
  "insert.recommendedHoleMm": "the hole size the insert maker recommends (datasheet)",
  "insert.lengthMm": "the insert length (datasheet)",
  "insert.outerDiameterMm": "the insert outer diameter (datasheet)",
  "pocketAcrossFlatsMm": "the nut pocket width across flats (mm)",
  "pocketDepthMm": "the nut pocket depth (mm)",
  "nut.acrossFlatsMm": "the nut width across flats (mm)",
  "nut.thicknessMm": "the nut thickness (mm)",
  "widthMm": "its width (mm)",
  "connector.widthMm": "the width of the plug's plastic body (mm)",
  "connector.heightMm": "the height of the plug's plastic body (mm)",
  "clampsPrintedPart": "whether this screw squeezes a printed plastic part",
  "loadPath": "whether this screw sits where a sensor's force passes (e.g. a scale)",
  "retention": "what holds it once assembled (tape, screw, glue, nothing)",
  "hole.sizeMm": "the inner size of the hole or slot (mm)",
  "shaft.sizeMm": "the outer size of the part that goes in (mm)",
  "designClearanceMm": "the designed clearance (mm)",
  "hollow.drainHoleDiameterMm": "the drain hole diameter (mm, 0 if none)"
};

export const en: Messages = {
  field(path: string): string {
    const parts = path.split(".");
    for (let i = 0; i < parts.length; i++) {
      const key = parts.slice(i).join(".");
      if (FIELDS[key]) return FIELDS[key];
    }
    return parts[parts.length - 1] ?? path;
  },
  label: {
    part: (name: string) => name,
    feature: (part: string, type: Feature["type"], name?: string) => `${part} ${name ?? FEATURE_WORD[type]}`,
    fit: (hole: string, shaft: string) => `${shaft} in ${hole}`,
    process: "printer settings",
    perimeters: (k: number, nozzle: number) => `${k} perimeter${k > 1 ? "s" : ""} at a ${n(nozzle)} mm nozzle`,
    resin: "resin"
  },
  skip: (subjects: string[], needs: string[]): string => `Tell me ${needs.join(", ")} to check this (for: ${subjects.join(", ")}).`,
  notClosed: (subjects: string[]): string => `The mesh is not closed, so its volume cannot be measured. Repair the mesh first (for: ${subjects.join(", ")}).`,
  unknownMaterial: (subjects: string[], material: string): string => `No reference value for the material "${material}". Name one of PLA, PETG, ABS, ASA, PA, PP, TPU to check this (for: ${subjects.join(", ")}).`,
  unknownRef: (subjects: string[], ref: string): string => `"${ref}" was not found among the parts and features. Correct the id to check this (for: ${subjects.join(", ")}).`,

  "bed-size-exceeded": {
    tooBig: (p: Ref & { size: number[]; bed: number[] }): Msg => ({
      message: `${C(p.ref)} is larger than the printer can print in one piece.`,
      evidence: `part ${dims(p.size)} mm, build volume ${dims(p.bed)} mm`,
      fix: "Split the part in two and join it with screws or glue, or use a larger printer (makerspace or print service)."
    }),
    rotate: (p: Ref & { size: number[]; bed: number[] }): Msg => ({
      message: `${C(p.ref)} only fits if it is turned 90° on the bed.`,
      evidence: `part ${dims(p.size)} mm, build volume ${dims(p.bed)} mm`,
      fix: "Rotate the part 90° about the vertical axis in the slicer."
    })
  },
  "wall-too-thin": {
    thin: (p: Ref & { t: number; min: number; basis: string; blocked: boolean }): Msg => ({
      message: p.blocked ? `${C(p.ref)} is too thin for the printer to draw at all; it will be missing.` : `${C(p.ref)} is thin, so it will be weak and may show gaps.`,
      evidence: `thickness ${n(p.t)} mm < ${n(p.min)} mm (${p.basis})`,
      fix: `Make it at least ${n(p.min)} mm thick.`
    }),
    enclosure: (p: Ref & { t: number; min: number }): Msg => ({
      message: `${C(p.ref)} prints, but is thin for an enclosure wall; it can crack if dropped or pressed.`,
      evidence: `thickness ${n(p.t)} mm < recommended enclosure wall ${n(p.min)} mm`,
      fix: `If it must be sturdy, make it at least ${n(p.min)} mm or add ribs inside.`
    })
  },
  "wall-slender": {
    slender: (p: Ref & { h: number; t: number; max: number }): Msg => ({
      message: `${C(p.ref)} is a tall, thin, free-standing wall; it can wobble while printing and break in use.`,
      evidence: `height ${n(p.h)} mm ÷ thickness ${n(p.t)} mm = ${n(p.h / p.t)} > ${p.max}`,
      fix: "Make it thicker or brace it with corners or ribs."
    })
  },
  "layer-height-ratio": {
    tooThick: (p: { layer: number; nozzle: number; max: number }): Msg => ({
      message: "The layer height is large for this nozzle, so layers may not bond well and the part gets weak.",
      evidence: `layer ${n(p.layer)} mm > nozzle ${n(p.nozzle)} mm × ${p.max} = ${n(p.nozzle * p.max)} mm`,
      fix: `Use a layer height of ${n(p.nozzle * p.max)} mm or less.`
    }),
    tooThin: (p: { layer: number; min: number }): Msg => ({
      message: "The layer height is very small: a much longer print for little gain.",
      evidence: `layer ${n(p.layer)} mm < ${n(p.min)} mm`
    })
  },
  "overhang-unsupported": {
    ceiling: (p: Ref & { angle: number }): Msg => ({
      message: `${C(p.ref)} is a flat ceiling hanging in the air. It cannot be printed without supports.`,
      evidence: `${n(p.angle)}° from vertical, no supports`,
      fix: "Flip the part so that face sits on the bed, change it to a 45° chamfer, or allow supports."
    }),
    sag: (p: Ref & { angle: number; limit: number }): Msg => ({
      message: `${C(p.ref)} is a steep downward-facing surface; without supports it will droop or print messy.`,
      evidence: `${n(p.angle)}° from vertical > limit ${p.limit}°, no supports`,
      fix: `Reduce the angle to ${p.limit}° or less (chamfer), reorient the part, or allow supports.`
    }),
    plan: (p: Ref & { angle: number; limit: number }): Msg => ({
      message: `${C(p.ref)} needs supports. Turn supports on in the slicer.`,
      evidence: `${n(p.angle)}° from vertical > limit ${p.limit}°`,
      fix: "Check that support marks are acceptable on that face; otherwise use a chamfer."
    })
  },
  "bridge-too-long": {
    long: (p: Ref & { span: number; limit: number; blocked: boolean }): Msg => ({
      message: p.blocked ? `${C(p.ref)} spans too far to bridge in mid-air; it will collapse as designed.` : `${C(p.ref)} is a long bridge; the middle may sag.`,
      evidence: `span ${n(p.span)} mm > ${n(p.limit)} mm`,
      fix: "Add a post or rib to split the span, use supports, or reorient the part."
    }),
    resin: (p: Ref): Msg => ({
      message: `${C(p.ref)}: resin printing does not bridge; the underside needs supports like an overhang.`,
      evidence: "process = resin"
    })
  },
  "hole-too-small": {
    small: (p: Ref & { d: number; min: number; blocked: boolean }): Msg => ({
      message: p.blocked ? `${C(p.ref)} is so small it will close up when printed.` : `${C(p.ref)} is small and may come out narrow or closed.`,
      evidence: `diameter ${n(p.d)} mm < ${n(p.min)} mm`,
      fix: "Make the hole larger, or print it small and drill it to size."
    })
  },
  "hole-horizontal-sag": {
    sag: (p: Ref & { d: number; limit: number }): Msg => ({
      message: `${C(p.ref)} is a large hole lying sideways; its top will sag and it will not come out round.`,
      evidence: `horizontal hole diameter ${n(p.d)} mm > ${n(p.limit)} mm, no supports`,
      fix: "Give the top of the hole a teardrop (45° point), or reorient so the hole is vertical."
    })
  },
  "pin-too-thin": {
    thin: (p: Ref & { d: number; min: number; blocked: boolean; vertical: boolean }): Msg => ({
      message: (p.blocked ? `${C(p.ref)} is too thin to print properly.` : `${C(p.ref)} is thin and breaks easily when inserted or removed.`)
        + (p.vertical ? " A pin printed standing up is weak between layers and snaps when pushed sideways." : ""),
      evidence: `diameter ${n(p.d)} mm < ${n(p.min)} mm`,
      fix: `Make it at least ${n(p.min)} mm thick, or use a metal pin (wire, screw).`
    }),
    slender: (p: Ref & { h: number; d: number; max: number }): Msg => ({
      message: `${C(p.ref)} is long for its diameter; it wobbles while printing and bends in use.`,
      evidence: `length ${n(p.h)} mm ÷ diameter ${n(p.d)} mm = ${n(p.h / p.d)} > ${p.max}`,
      fix: "Make it shorter or thicker and add a fillet at the root."
    })
  },
  "boss-wall-thin": {
    thinWall: (p: Ref & { wall: number; min: number }): Msg => ({
      message: `${C(p.ref)} has little plastic around its hole and can split when a screw or pin goes in.`,
      evidence: `wall around the hole ${n(p.wall)} mm < ${n(p.min)} mm`,
      fix: "Increase the outer diameter or reduce the hole."
    }),
    slender: (p: Ref & { h: number; od: number; max: number }): Msg => ({
      message: `${C(p.ref)} is tall for its width and breaks easily if it stands alone.`,
      evidence: `height ${n(p.h)} mm ÷ diameter ${n(p.od)} mm = ${n(p.h / p.od)} > ${p.max}`,
      fix: "Join it to a wall, brace it with ribs, or make it thicker."
    })
  },
  "text-too-small": {
    stroke: (p: Ref & { w: number; min: number; blocked: boolean; mode: "emboss" | "engrave" }): Msg => ({
      message: p.blocked ? `${C(p.ref)} has strokes too thin to print.` : `${C(p.ref)} has thin strokes and may blur or be hard to read.`,
      evidence: `stroke ${n(p.w)} mm < ${n(p.min)} mm (${p.mode === "emboss" ? "raised" : "engraved"})`,
      fix: "Use larger text or a bolder font."
    }),
    depth: (p: Ref & { d: number; min: number; mode: "emboss" | "engrave" }): Msg => ({
      message: `${C(p.ref)} is ${p.mode === "emboss" ? "raised" : "cut"} too little to be seen well.`,
      evidence: `${p.mode === "emboss" ? "height" : "depth"} ${n(p.d)} mm < ${n(p.min)} mm`,
      fix: `Use at least ${n(p.min)} mm.`
    }),
    bottom: (p: Ref & { mode: "emboss" | "engrave" }): Msg => ({
      message: p.mode === "emboss"
        ? `${C(p.ref)}: raised text on the face that sits on the bed lifts the part onto the letters; it will not sit flat.`
        : `${C(p.ref)}: engraved text on the bed face can fill in as the first layer spreads.`,
      evidence: "text face = bottom (on the bed)",
      fix: "Move the text to the top or a side; on the bottom, use engraved, slightly bolder text."
    })
  },
  "snap-strain": {
    strain: (p: Ref & { eps: number; allowed: number; mat: string; L: number; t: number; y: number; blocked: boolean }): Msg => ({
      message: p.blocked ? `${C(p.ref)} has to bend so far that it will break the first time.` : `${C(p.ref)} bends a lot and may crack after a few uses.`,
      evidence: `bending strain ≈ 1.5 × thickness ${n(p.t)} × deflection ${n(p.y)} ÷ length ${n(p.L)}² = ${pct(p.eps)} > ${p.mat} allowed ${pct(p.allowed)}`,
      fix: "Make the hook longer or thinner, or the catch lower. For parts opened often, use screws instead."
    })
  },
  "snap-layer-direction": {
    vertical: (p: Ref): Msg => ({
      message: `${C(p.ref)} is printed standing up; bending splits it between layers.`,
      evidence: "beam axis = vertical (along the build direction)",
      fix: "Reorient so the hook lies parallel to the bed."
    })
  },
  "living-hinge": {
    material: (p: Ref & { mat: string }): Msg => ({
      message: `${C(p.ref)}: a thin hinge in ${p.mat} snaps after a few bends.`,
      evidence: `material ${p.mat}`,
      fix: "Print it in a tough material (PP, nylon, TPU), or use a pin hinge or a bought hinge."
    }),
    thickness: (p: Ref & { t: number; min: number; max: number }): Msg => ({
      message: `${C(p.ref)} has the wrong thickness: too thin tears, too thick will not fold.`,
      evidence: `thickness ${n(p.t)} mm, recommended ${n(p.min)}–${n(p.max)} mm`,
      fix: `Make it ${n(p.min)}–${n(p.max)} mm thick.`
    }),
    notFlat: (p: Ref): Msg => ({
      message: `${C(p.ref)} is not printed flat; if the fold line runs between layers it splits right away.`,
      evidence: "printed flat = no",
      fix: "Orient the part so the hinge lies flat on the bed."
    })
  },
  "fit-clearance": {
    noRoom: (p: Ref & { gap: number; kind: string }): Msg => ({
      message: `${C(p.ref)}: even on paper, the inner part is bigger than its space, so it cannot be assembled.`,
      evidence: `nominal gap ${n(p.gap)} mm < 0`,
      fix: "Enlarge the hole or slot, or shrink the inner part, to leave a gap."
    }),
    zero: (p: Ref & { gap: number; kind: string }): Msg => ({
      message: `${C(p.ref)}: the design has zero clearance (line-to-line). A slide-in fit then fails to go in with a little error one way and is loose with error the other way; you cannot tell which until it is printed.`,
      evidence: `nominal gap ${n(p.gap)} mm`,
      fix: "Instead of sliding it in, fix it with double-sided tape, glue or a screw; or give it clearance and a separate way to hold it."
    }),
    mayNotFit: (p: Ref & { gap: number; min: number; max: number; tol: number; assumed: boolean }): Msg => ({
      message: `${C(p.ref)}: if the printer's errors add up the wrong way, it will not go in.`,
      evidence: `nominal gap ${n(p.gap)} mm; with ${err(p.tol, p.assumed)} the worst case is ${n(p.min)} to ${n(p.max)} mm`,
      fix: `Add about ${n(2 * p.tol)} mm clearance, chamfer the entry, and print a small test piece first. Vertical holes usually print undersized.`
    }),
    noGrip: (p: Ref & { gap: number }): Msg => ({
      message: `${C(p.ref)}: this is meant to be a press fit, but the design leaves a gap, so it will not grip.`,
      evidence: `nominal gap ${n(p.gap)} mm ≥ 0`,
      fix: "Make the inner part a little larger, or fix it with glue or a screw."
    }),
    uncertain: (p: Ref & { gap: number; min: number; max: number; tol: number; assumed: boolean }): Msg => ({
      message: `${C(p.ref)}: depending on printer error this press fit may be too tight or too loose. FDM press fits are unpredictable.`,
      evidence: `nominal gap ${n(p.gap)} mm; with ${err(p.tol, p.assumed)} the worst case is ${n(p.min)} to ${n(p.max)} mm (crosses 0)`,
      fix: "Print a small test piece first, or make it a slight clearance fit and secure it with glue or a screw."
    })
  },
  "fit-margin": {
    loose: (p: Ref & { gap: number; min: number; max: number; tol: number; limit: number; assumed: boolean }): Msg => ({
      message: `${C(p.ref)}: if the errors go the other way, it will be loose and wobble.`,
      evidence: `nominal gap ${n(p.gap)} mm; with ${err(p.tol, p.assumed)} worst case ${n(p.min)} to ${n(p.max)} mm > loose limit ${n(p.limit)} mm`,
      fix: "Reduce the gap, or fix it with a screw or double-sided tape where it must not move."
    }),
    crack: (p: Ref & { gap: number; min: number; tol: number; limit: number; assumed: boolean }): Msg => ({
      message: `${C(p.ref)}: the press fit is so tight the plastic may split when pressed in.`,
      evidence: `with ${err(p.tol, p.assumed)} worst-case interference ${n(-p.min)} mm > ${n(p.limit)} mm`,
      fix: "Reduce the interference and chamfer the entry."
    })
  },
  "fit-retention": {
    noHold: (p: Ref & { kind: string; retention: string }): Msg => ({
      message: `${C(p.ref)}: this part slides in, but nothing holds it. Depending on print error it either will not go in, or goes in loose and falls out or shifts.`,
      evidence: `${p.kind} fit, held by ${p.retention === "none" ? "nothing" : "friction only"}`,
      fix: "Stick it with double-sided tape or glue, hold it with a screw, or add a detent. With tape, tell the builder to test the position before peeling the liner."
    })
  },
  "screw-clearance-hole": {
    tooSmall: (p: Ref & { d: number; screw: string; nominal: number }): Msg => ({
      message: `${C(p.ref)} is smaller than the ${p.screw} screw, so the screw will not pass.`,
      evidence: `hole ${n(p.d)} mm < screw diameter ${n(p.nominal)} mm`,
      fix: "Enlarge the hole to the recommended size."
    }),
    tight: (p: Ref & { d: number; screw: string; want: number; vertical: boolean }): Msg => ({
      message: `${C(p.ref)} is tight for an ${p.screw} screw to pass.${p.vertical ? " Vertical holes usually print smaller than designed." : ""}`,
      evidence: `hole ${n(p.d)} mm < recommended ${n(p.want)} mm`,
      fix: `Make the hole ${n(p.want)} mm, or drill it out to ${n(p.want)} mm after printing.`
    }),
    loose: (p: Ref & { d: number; screw: string; want: number }): Msg => ({
      message: `${C(p.ref)} is generous for an ${p.screw} screw, so the part can shift a little.`,
      evidence: `hole ${n(p.d)} mm, recommended ${n(p.want)} mm`,
      fix: "If position matters, reduce the hole or use a washer."
    })
  },
  "screw-self-tap": {
    pilot: (p: Ref & { d: number; screw: string; lo: number; hi: number; small: boolean }): Msg => ({
      message: p.small ? `${C(p.ref)}: the pilot hole is too small for the screw to cut its own thread; the boss may split while tightening.` : `${C(p.ref)}: the pilot hole is large, so the thread does not bite enough and may strip.`,
      evidence: `hole ${n(p.d)} mm, ${p.screw} recommended ${n(p.lo)}–${n(p.hi)} mm`,
      fix: `Make the hole ${n(p.lo)}–${n(p.hi)} mm. Where it will be undone often, use a heat-set insert.`
    }),
    engagement: (p: Ref & { e: number; min: number }): Msg => ({
      message: `${C(p.ref)}: the screw grips only a short length of plastic and can pull out.`,
      evidence: `engagement ${n(p.e)} mm < ${n(p.min)} mm`,
      fix: "Make the boss taller or use a longer screw."
    }),
    wall: (p: Ref & { w: number; min: number }): Msg => ({
      message: `${C(p.ref)}: the plastic around the screw hole is thin and may split when tightened.`,
      evidence: `wall ${n(p.w)} mm < ${n(p.min)} mm`,
      fix: "Make the boss thicker."
    })
  },
  "heat-insert-hole": {
    holeDev: (p: Ref & { d: number; rec: number; name: string }): Msg => ({
      message: `${C(p.ref)}: the insert hole differs from the maker's recommendation. Too small overflows melted plastic; too large lets the insert spin.`,
      evidence: `hole ${n(p.d)} mm, ${p.name} recommends ${n(p.rec)} mm`,
      fix: `Make the hole ${n(p.rec)} mm. If your printer makes vertical holes small, tune it with a test piece.`
    }),
    shallow: (p: Ref & { depth: number; min: number }): Msg => ({
      message: `${C(p.ref)}: the insert hole is shallow; the insert will not seat and displaced plastic has nowhere to go.`,
      evidence: `depth ${n(p.depth)} mm < insert length + margin = ${n(p.min)} mm`,
      fix: `Make the hole at least ${n(p.min)} mm deep.`
    }),
    thinWall: (p: Ref & { w: number; min: number }): Msg => ({
      message: `${C(p.ref)}: the plastic around the insert is thin and may bulge or split when the insert goes in.`,
      evidence: `wall ${n(p.w)} mm < ${n(p.min)} mm`,
      fix: "Make the boss thicker."
    }),
    horizontal: (p: Ref): Msg => ({
      message: `${C(p.ref)}: a sideways insert hole needs the iron held horizontally, which makes a straight insert hard.`,
      evidence: "hole axis = horizontal",
      fix: "Where possible, point insert holes up; otherwise clamp the part on its side while inserting."
    })
  },
  "nut-trap": {
    tooSmall: (p: Ref & { pocket: number; af: number }): Msg => ({
      message: `${C(p.ref)}: the nut pocket is smaller than the nut, so the nut will not go in.`,
      evidence: `pocket ${n(p.pocket)} mm < nut ${n(p.af)} mm (across flats)`,
      fix: "Make the pocket 0.2–0.4 mm larger."
    }),
    tight: (p: Ref & { pocket: number; af: number; min: number; tol: number; assumed: boolean }): Msg => ({
      message: `${C(p.ref)}: with unlucky printer error the nut will not go in.`,
      evidence: `nominal gap ${n(p.pocket - p.af)} mm; with ${err(p.tol, p.assumed)} worst case ${n(p.min)} mm`,
      fix: "Enlarge the pocket a little, or press the nut in with a warm soldering iron."
    }),
    loose: (p: Ref & { pocket: number; af: number }): Msg => ({
      message: `${C(p.ref)}: the nut pocket is large; the nut may turn while tightening.`,
      evidence: `pocket ${n(p.pocket)} mm, nut ${n(p.af)} mm (across flats)`,
      fix: "Reduce the pocket or glue the nut in."
    }),
    shallow: (p: Ref & { depth: number; m: number }): Msg => ({
      message: `${C(p.ref)}: the nut pocket is shallow, so the nut sticks out.`,
      evidence: `depth ${n(p.depth)} mm < nut thickness ${n(p.m)} mm`,
      fix: "Make the pocket deeper than the nut."
    })
  },
  "connector-opening": {
    blocked: (p: Ref & { axis: "width" | "height"; open: number; plug: number; name: string }): Msg => ({
      message: `${C(p.ref)}: the ${p.name} plug body is bigger than the opening, so the cable cannot be pushed fully in.`,
      evidence: `${p.axis}: opening ${n(p.open)} mm < plug ${n(p.plug)} mm`,
      fix: "Make the opening at least 0.5 mm per side larger than the plug's plastic body."
    }),
    tight: (p: Ref & { axis: "width" | "height"; open: number; plug: number; min: number; tol: number; assumed: boolean; name: string }): Msg => ({
      message: `${C(p.ref)}: the ${p.name} plug is tight in the opening; with print error or another cable it may not seat fully.`,
      evidence: `${p.axis}: opening ${n(p.open)} mm, plug ${n(p.plug)} mm; with ${err(p.tol, p.assumed)} worst-case gap per side ${n(p.min)} mm`,
      fix: "Enlarge the opening a little. Plug bodies differ from cable to cable."
    })
  },
  "clamped-plastic-creep": {
    measurement: (p: Ref & { mat: string }): Msg => ({
      message: `${C(p.ref)}: a screw clamps a printed ${p.mat} part where a sensor's force passes. Plastic slowly gives under clamping (creep), so readings drift and the zero shifts.`,
      evidence: `clamped part material ${p.mat}, load path = measurement`,
      fix: "Put a metal washer or spacer between sensor and plastic, or use a heat-set insert so metal clamps metal. If kept as is, tell the user to wait a few minutes after tightening and re-zero before each weighing."
    }),
    structural: (p: Ref & { mat: string }): Msg => ({
      message: `${C(p.ref)}: a screw clamps a printed ${p.mat} part; it can loosen a little over time.`,
      evidence: `clamped part material ${p.mat}, load path = structural`,
      fix: "Use a washer and re-tighten later if needed."
    })
  },
  "resin-drain-hole": {
    none: (p: Ref): Msg => ({
      message: `${C(p.ref)}: a hollow resin part has no drain hole. Uncured resin is trapped inside; suction can fail the print and the part can crack later.`,
      evidence: "enclosed cavity, no drain hole",
      fix: "Add at least two drain holes, one near the build plate."
    }),
    small: (p: Ref & { d: number; min: number }): Msg => ({
      message: `${C(p.ref)}: the drain hole is small and resin will not drain well.`,
      evidence: `hole ${n(p.d)} mm < ${n(p.min)} mm`,
      fix: `Make it at least ${n(p.min)} mm.`
    })
  },

  "mesh-unreadable": {
    bad: (p: Ref & { why: string }): Msg => ({
      message: `${C(p.ref)}: the 3D file cannot be read; a slicer may not open it either.`,
      evidence: p.why,
      fix: "Export the STL again (binary STL preferred)."
    })
  },
  "mesh-not-watertight": {
    open: (p: Ref & { open: number; nonManifold: number }): Msg => ({
      message: `${C(p.ref)}: the model surface has gaps or overlapping faces. The slicer can confuse inside and outside and drop or garble layers.`,
      evidence: `${p.open} open edges, ${p.nonManifold} edges shared by more than two faces`,
      fix: "Run the slicer's mesh repair or a mesh editor, then check the layer preview has no missing layers."
    })
  },
  "mesh-inconsistent-normals": {
    mixed: (p: Ref & { count: number }): Msg => ({
      message: `${C(p.ref)}: some faces are flipped (inside and outside mixed). Depending on the slicer you get holes or missing faces.`,
      evidence: `${p.count} edges where neighbouring faces disagree on direction`,
      fix: "Unify face orientation with a mesh repair tool."
    }),
    inverted: (p: Ref & { volume: number }): Msg => ({
      message: `${C(p.ref)}: all faces point inward (the model is inside out).`,
      evidence: `signed volume ${n(p.volume)} mm³ < 0`,
      fix: "Flip the normals in a mesh repair tool."
    })
  },
  "mesh-overhang-area": {
    area: (p: Ref & { area: number; limit: number; deg: number; supports: boolean }): Msg => ({
      message: p.supports
        ? `${C(p.ref)}: some downward faces need supports. Turn supports on and check where marks are acceptable.`
        : `${C(p.ref)}: some downward faces are hard to print without supports. Short ledges and bridges are fine; otherwise they droop.`,
      evidence: `downward area steeper than ${p.deg}° from vertical: ${n(p.area)} mm² (faces on the bed excluded)${p.supports ? "" : ` > ${n(p.limit)} mm²`}`,
      fix: "Reorient the part, add chamfers, or allow supports."
    })
  },
  "mesh-volume-estimate": {
    volume: (p: Ref & { volume: number; grams: number | null; mat: string | null }): Msg => ({
      message: `${C(p.ref)}: volume and material for a fully solid print. Lower infill uses less.`,
      evidence: `volume ${n(p.volume / 1000)} cm³${p.grams != null ? `, ${p.mat} at most about ${n(p.grams)} g` : ""}`
    })
  },
  "mesh-tiny-shells": {
    tiny: (p: Ref & { count: number; total: number }): Msg => ({
      message: `${C(p.ref)}: there are tiny pieces separate from the main body. They come loose on the bed and catch the nozzle, or just end up as waste.`,
      evidence: `${p.count} tiny of ${p.total} separate shells`,
      fix: "Delete the small pieces or join them to the body."
    })
  },
  "mesh-degenerate-triangles": {
    degenerate: (p: Ref & { count: number }): Msg => ({
      message: `${C(p.ref)}: there are zero-area triangles. Most slicers ignore them, but the file is not clean.`,
      evidence: `${p.count} zero-area triangles`
    })
  }
};
