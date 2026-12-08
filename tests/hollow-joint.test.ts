import { describe, expect, it } from "vitest";
import { makeHollow } from "../apps/web/lib/uploads/hollow-make";
import { dumbbell, finned, sphere, torus } from "./hollow-mesh";

describe("탐색", () => {
  it("모양들", async () => {
    const cases: Array<[string, any, any]> = [
      ["공", await sphere(20), { axis: "z", atMm: 0 }],
      ["원환체", await torus(30, 10), { axis: "z", atMm: 0 }],
      ["원환체x", await torus(30, 10), { axis: "x", atMm: 0 }],
      ["아령z", await dumbbell(15, 4, 40), { axis: "z", atMm: 0 }],
      ["아령x", await dumbbell(15, 4, 40), { axis: "x", atMm: 20 }],
      ["판", await finned(40, 30, 20, 2, 15), { axis: "y", atMm: 15 }],
      ["판z", await finned(40, 30, 20, 2, 15), { axis: "z", atMm: 10 }],
    ];
    for (const [name, mesh, split] of cases) {
      const t = performance.now();
      const r = await makeHollow(mesh, { wallMm: 2, split, joint: { asked: "auto", clearanceMm: 0.2, clearanceFrom: "region" }, process: { kind: "fdm", nozzleMm: 0.4 } });
      (await import("node:fs")).appendFileSync("/tmp/claude-0/-home-user/edd23b7f-3f69-5949-904b-0135775456cb/scratchpad/joint-out.txt", [name, Math.round(performance.now() - t), "ms", JSON.stringify(r.summary.joint, null, 1), r.summary.timing.stages.filter((s) => s.stage.includes("턱") || s.stage.includes("가르")), r.summary.pieces.map((p) => [p.piece, p.triangles, p.volumeMm3, p.findings.map((f) => f.ruleId + ":" + f.severity)])].map((x) => typeof x === "string" ? x : JSON.stringify(x)).join(" ") + "\n");
    }
    expect(1).toBe(1);
  }, 120000);
});
