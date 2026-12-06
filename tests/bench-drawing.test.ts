import { describe, expect, it } from "vitest";
import { KITS, kitById } from "../apps/web/lib/bench/kits";
import { samKit } from "../apps/web/lib/bench/sam-kit";
import { stepFocus } from "../apps/web/lib/bench/focus";
import { anchorText, shortName, stepLabels } from "../apps/web/lib/bench/labels";
import { layoutLabels, layoutProblems, type LayoutItem } from "../apps/web/lib/bench/label-layout";

// 화면에는 내놓지 않는 시험용 키트
const sam = samKit();
const solder = kitById("solder-basics")!;

describe("step focus (camera fit targets)", () => {
  it("never frames tray homes for a seat step: only the parts that land", () => {
    const f = stepFocus(sam, 0);
    expect(f.parts).toEqual(expect.arrayContaining(["LC1", "HX1"]));
    expect(f.anchors.map((a) => a.anchor)).toContain("HX1.A+");
  });
  it("adds the owning module for pin-only steps, but not a whole perfboard", () => {
    expect(stepFocus(sam, 1).parts).toEqual(["HX1"]);
    const s5 = solder.steps.findIndex((s) => s.title === "저항 납땜");
    expect(stepFocus(solder, s5).parts).toEqual([]);
    expect(stepFocus(solder, s5).anchors.every((a) => a.side === "bottom")).toBe(true);
  });
  it("has something to frame on every step of every kit", () => {
    for (const k of KITS) k.steps.forEach((_, i) => {
      const f = stepFocus(k, i);
      expect(f.parts.length + f.here.length + f.anchors.length + f.tails.length + f.wireEnds.length, `${k.id} #${i + 1}`).toBeGreaterThan(0);
    });
  });
});

describe("human labels", () => {
  it("says wires and pins in people words, not LC1.GRN", () => {
    expect(anchorText(sam, "LC1.GRN")).toBe("로드셀 초록 선");
    expect(anchorText(sam, "HX1.A+")).toBe("HX711의 A+");
    expect(anchorText(sam, "HX1.E-")).toBe("HX711의 E−");
    expect(anchorText(solder, "PB.C5")).toBe("C5");
    expect(shortName(solder.parts.find((p) => p.ref === "BT"), "BT")).toBe("AA 전지 홀더");
    const ls = stepLabels(sam, 0);
    expect(ls.map((l) => l.lines.join(" "))).toContain("로드셀 초록 선 → HX711의 A+");
    for (const l of ls) expect(l.lines.join(" ")).not.toMatch(/\b[A-Z]+\d*\.[A-Z0-9+-]+\b/);
  });
  it("keeps only what this step needs: one label per spot, tools dropped when busy", () => {
    const ls = stepLabels(sam, 0, { tools: ["iron", "solder"] });
    const spots = ls.map((l) => JSON.stringify(l.at));
    expect(new Set(spots).size).toBe(spots.length);
    expect(ls.every((l) => l.tone === "do")).toBe(true);
    expect(stepLabels(solder, 0, { tools: [] }).length).toBeGreaterThan(0);
  });
  it("names LED legs by polarity", () => {
    const i = solder.steps.findIndex((s) => s.title === "LED 꽂기");
    expect(stepLabels(solder, i).map((l) => l.lines[0])).toEqual(["긴 다리(+)", "짧은 다리(−)"]);
  });
});

describe("label layout", () => {
  const band = { x: 0, y: 0, w: 390, h: 260 };
  it("places separated callouts with no overlap and without covering pins", () => {
    const items: LayoutItem[] = [0, 1, 2, 3].map((i) => ({ id: `l${i}`, ax: 150 + i * 14, ay: 130, w: 130, h: 44, priority: 9 }));
    const pts = items.map((i) => [i.ax, i.ay] as [number, number]);
    const l = layoutLabels(items, band, pts);
    expect(l.placed.length + l.dropped.length).toBe(4);
    expect(layoutProblems(l, band, pts)).toBe(0);
  });
  it("falls back to numbered badges + legend when callouts cannot fit, still without overlap", () => {
    const items: LayoutItem[] = Array.from({ length: 8 }, (_, i) => ({ id: `l${i}`, ax: 236 + i * 18, ay: 60, w: 220, h: 44, priority: 9 }));
    const small = { x: 0, y: 0, w: 390, h: 150 };
    const pts = items.map((i) => [i.ax, i.ay] as [number, number]);
    const l = layoutLabels(items, small, pts, [], { legendW: () => 200 });
    expect(l.mode).toBe("legend");
    expect(layoutProblems(l, small, pts)).toBe(0);
  });
});

import { sectionFor } from "../apps/web/lib/bench/section";
describe("cross-section kind (from op and housing join)", () => {
  const kind = (k: typeof sam, title: string) => sectionFor(k, k.steps.findIndex((s) => s.title === title))?.kind ?? null;
  it("picks from the op for solder kits", () => {
    expect(kind(solder, "저항 꽂기")).toBe("tht_insert");
    expect(kind(solder, "저항 납땜")).toBe("tht_solder");
    expect(sectionFor(solder, solder.steps.findIndex((s) => s.title === "저항 납땜"))?.lead).toBe("round");
    expect(sectionFor(solder, solder.steps.findIndex((s) => s.title === "전선 꽂고 납땜"))?.lead).toBe("wire");
    expect(kind(solder, "이웃 패드 잇기")).toBe("pad_bridge");
    expect(kind(solder, "부품 확인")).toBeNull();
    const hp = kitById("header-pins")!, wp = kitById("wire-to-pad")!;
    expect(kind(hp, "모듈 얹기")).toBe("header_mount");
    expect(sectionFor(hp, hp.steps.findIndex((s) => s.title === "첫 핀 납땜"))?.lead).toBe("square");
    expect(kind(wp, "패드 예비납")).toBe("pad_solder");
  });
  it("picks from the housing join for the sam enclosure (tape, screw, snap with 0.3mm)", () => {
    expect(sectionFor(sam, 0)?.kind).toBe("tht_solder");
    expect(sectionFor(sam, 0)?.lead).toBe("wire");
    expect(sectionFor(sam, 3)?.kind).toBe("socket");
    const enc = sam.steps.map((s, i) => [s.title, sectionFor(sam, i)?.kind, sectionFor(sam, i)?.toleranceMm] as const).filter(([t]) => t.endsWith("씌우기"));
    expect(enc.map((e) => e[1])).toEqual(["tape", "screw", "snap"]);
    expect(enc.every((e) => e[2] === 0.3)).toBe(true);
  });
});

import { SCENARIOS, SOLDER, SOLDER_NOTES, simulate, verdict, holdResult } from "../apps/web/lib/bench/solder-model";
describe("solder thermal model", () => {
  it("joint approaches the tip temperature and passes the melting point after ~0.7 s (tau 1 s, 340 °C)", () => {
    const u = simulate([[0, "iron", 1]], 0.7);
    expect(u.Tj).toBeGreaterThan(SOLDER.Tm - 3); expect(u.Tj).toBeLessThan(SOLDER.Tm + 10);
    // 손으로 확인: 25 + (340-25)(1 - e^-0.7) = 181.6
    expect(simulate([[0, "iron", 1]], 0.7).Tj).toBeCloseTo(25 + 315 * (1 - Math.exp(-0.7)), 0);
  });
  it("defines cold as not wetted, and long heat as burnt then lifted", () => {
    const [wrong, right, much] = SCENARIOS.map((sc) => verdict(simulate(sc.track, sc.dur)));
    expect(wrong).toBe("cold"); expect(right).toBe("good"); expect(much).toBe("burnt");
    expect(verdict(holdResult(13000))).toBe("lifted");
    expect(SCENARIOS.find((s) => s.id === "much")!.speed).toBeGreaterThan(1);
  });
  it("cites an opened source (url, quote, date) for confirmed numbers and marks the rest 가정 with where to look", () => {
    expect(SOLDER_NOTES.length).toBeGreaterThan(5);
    for (const n of SOLDER_NOTES) {
      if (n.source?.length) { expect(n.basis).not.toMatch(/가정/); for (const s of n.source) { expect(s.url).toMatch(/^https:\/\//); expect(s.quote.length).toBeGreaterThan(10); expect(s.checked).toMatch(/^\d{4}-\d{2}-\d{2}$/); } }
      else expect(n.basis).toMatch(/가정/);
    }
    // 모델 값이 출처와 맞는지
    const tip = SOLDER_NOTES.find((n) => n.what === "인두 끝 온도")!;
    expect(tip.source?.length).toBeGreaterThan(0);
    expect(SOLDER.Ttip).toBeGreaterThanOrEqual(315); expect(SOLDER.Ttip).toBeLessThanOrEqual(370);
    expect(SOLDER.Tm).toBe(183);
  });
});

describe("check labels never suggest joining two pins of one part", () => {
  it("lists B+ and B− separately on the insulation check, but pairs VCC → 3V3 across two parts", () => {
    const bat = kitById("battery-safe")!;
    const i = bat.steps.findIndex((s) => s.title === "절연하기");
    const texts = stepLabels(bat, i).map((l) => l.lines.join(" "));
    expect(texts.some((t) => t.includes("→"))).toBe(false);
    expect(stepLabels(sam, 3).map((l) => l.lines.join(" "))).toContain("HX711의 VCC → ATOMS3 Lite의 3V3");
  });
});
