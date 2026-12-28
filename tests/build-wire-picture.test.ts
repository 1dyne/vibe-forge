// 배선 단계의 그림은 그 단계의 글과 같은 자리를 보인다: 글에 적은 줄의 구멍에 선이 꽂히고, 부품은 한 번만 그려진다.
// 몸체 자료가 회로와 어긋난 프로젝트에서 한 단계가 터지며 모든 배선 그림이 예전 책상 그림으로 바뀐 일이 있었다(선 끝이 브레드보드 밖에 꽂혔다).
import { readFileSync } from "node:fs";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { breadGeom } from "../apps/web/lib/bench/part-models";
import { deriveBuildGuide } from "../apps/web/lib/build-guide";
import { breadboardOf } from "../apps/web/lib/build-guide/breadboard";
import { stepDiagram } from "../apps/web/lib/build-guide/diagram";
import { buildScene, pickRenderer } from "../apps/web/lib/build-guide/scene";
import { symptomsFor } from "../apps/web/lib/build-guide/stuck";
import type { GuideStep } from "../apps/web/lib/build-guide/types";
import type { LocalProject } from "../apps/web/lib/project-types";

const load = (name: string): LocalProject => { const raw = JSON.parse(readFileSync(new URL(`./${name}.fixture.json`, import.meta.url), "utf8")); return raw.project ?? raw; };
/** 하우징 부위와 이어지지 않은 조각이 있는 몸체 (조각의 regionId는 적지 않아도 되는 값이다) */
const looseBody = { source: "", parts: [], moves: [], touches: [], steps: [], printToleranceMm: 0.2, updatedAt: "2026-01-01T00:00:00.000Z", stamp: "x",
  pieces: [{ id: "shell", name: "몸통 껍데기", print: { turn: [0, 0, 0] } }, { id: "lid", name: "뚜껑", regionId: "없는-부위", print: { turn: [0, 0, 0] } }],
  result: { pieces: [{ id: "shell", sizeMm: [60, 40, 30], printMm: [60, 40, 30], volumeMm3: 1, areaMm2: 1, triangles: 12, minWallMm: 2, bedMm2: 1, overhangMm2: 0 }], findings: [], facts: [], unchecked: [], seconds: 1 } };
const VARIANTS: Array<[string, (p: LocalProject) => LocalProject]> = [
  ["그대로", (p) => p],
  ["부위 없는 몸체 조각", (p) => ({ ...p, bodyDesign: looseBody } as unknown as LocalProject)],
  ["부위의 도형이 사라짐", (p) => ({ ...p, housing: p.housing && { ...p.housing, regions: p.housing.regions.map((r) => ({ ...r, shapeRefs: [97, 98] })) } } as LocalProject)],
  ["완성품 형태의 도형이 줄어듦", (p) => ({ ...p, productForm: p.productForm && { ...p.productForm, shape: p.productForm.shape.slice(0, 1) } } as LocalProject)],
  ["부위가 하나도 없음", (p) => ({ ...p, bodyDesign: looseBody, housing: p.housing && { ...p.housing, regions: [] } } as unknown as LocalProject)],
  ["완성품 형태 없음", (p) => ({ ...p, bodyDesign: looseBody, productForm: undefined } as unknown as LocalProject)]
];
const near = (a: number[], b: number[]) => Math.hypot(a[0] - b[0], a[1] - b[1]) < 0.6;
/** 글에 적힌 줄: "왼쪽 6·7번 줄", "오른쪽 3번 줄" */
const rowsIn = (text: string) => [...text.matchAll(/(왼쪽|오른쪽) (\d+(?:·\d+)*)번 줄/g)].flatMap((m) => m[2].split("·").map((n) => ({ side: m[1] === "왼쪽" ? "L" as const : "R" as const, row: Number(n) })));
const textOf = (s: GuideStep) => [s.action, ...(s.lines ?? [])].join(" ");

describe.each(["desk-robot", "robot-breadboard"])("배선 그림과 글: %s", (name) => {
  let errors: ReturnType<typeof vi.spyOn>;
  beforeEach(() => { errors = vi.spyOn(console, "error").mockImplementation(() => {}); });
  afterEach(() => errors.mockRestore());

  describe.each(VARIANTS)("%s", (_v, change) => {
    const project = change(load(name)), spec = breadboardOf(project)!, g = breadGeom(spec.rows, spec.rails);
    const run = () => { const steps = deriveBuildGuide(project).steps; return { steps, bread: steps.filter((s) => s.bread), scene: buildScene(project, steps) }; };

    it("오류가 없고, 배선 단계마다 브레드보드를 그린 장면이 있다", () => {
      const { bread, scene } = run();
      expect(errors.mock.calls).toEqual([]);
      expect(bread.length).toBeGreaterThan(8);
      expect(bread.filter((s) => !scene.steps[s.id].stage).map((s) => s.id)).toEqual([]);
    });

    it("선 끝이 글에 적은 줄의 구멍에 꽂힌다", () => {
      const { bread, scene } = run(), wrong: string[] = []; let seen = 0;
      for (const s of bread.filter((x) => x.bread!.wires?.length)) {
        const ends = (scene.steps[s.id].stage?.ropes ?? []).filter((r) => r.fresh).flatMap((r) => [r.pts[0], r.pts[r.pts.length - 1]]);
        for (const { side, row } of rowsIn(textOf(s))) {
          seen++;
          const holes = (side === "L" ? [0, 1, 2, 3, 4] : [7, 8, 9, 10, 11]).map((col) => g.hole({ row, col }));
          if (!ends.some((e) => holes.some((h) => near(e, h)))) wrong.push(`${s.id}: ${side}${row}`);
        }
      }
      expect(seen).toBeGreaterThan(8);
      expect(wrong).toEqual([]);
    });

    it("한 부품이 두 번 그려지지 않는다", () => {
      const { bread, scene } = run(), twice: string[] = [];
      for (const s of bread) for (const st of [scene.steps[s.id].stage, ...(scene.steps[s.id].stage?.lines ?? [])]) {
        const ids = (st?.items ?? []).map((i) => i.id).filter((id) => id === "bread" || id.startsWith("part:"));
        if (new Set(ids).size !== ids.length || (spec.ref && ids.includes(`part:${spec.ref}`))) twice.push(s.id);
      }
      expect(twice).toEqual([]);
    });

    it("예전 책상 그림으로 물러나지 않는다: 3D를 못 써도 줄 번호가 있는 그림이 나온다", () => {
      const { bread, scene } = run();
      for (const s of bread) {
        const x = scene.steps[s.id];
        expect([s.id, x.bench, x.flat]).toEqual([s.id, null, null]);
        expect([s.id, pickRenderer(x, { webgl: false, hasKit: true, hasShape: false })]).toEqual([s.id, "picture"]);
        const svg = stepDiagram(s);
        for (const { side, row } of rowsIn(s.action)) expect(svg).toContain(`data-row="${side}${row}"`);
        for (const w of s.bread!.wires ?? []) for (const e of [w.from, w.to]) if (e.hole?.row) expect(svg).toContain(`data-hole="${e.hole.side}${e.hole.row}"`);
      }
    });

    it("이번에 쓰는 줄의 번호가 그림에 보인다", () => {
      const { bread, scene } = run();
      for (const s of bread.filter((x) => x.bread!.wires?.length)) {
        const words = (scene.steps[s.id].stage?.labels ?? []).map((l) => l.text).join(" ");
        for (const { row } of rowsIn(s.action)) expect(`${s.id} ${words}`).toMatch(new RegExp(`(^|\\D)${row}(\\D|$)`));
      }
    });
  });

  it("'자리를 모름'은 그림에 있는 것을 말한다: 브레드보드 단계는 줄 번호로 센다", () => {
    const steps = deriveBuildGuide(load(name)).steps, bus = steps.find((s) => s.bread?.bus)!;
    expect(symptomsFor(bus).find((x) => x.id === "find")!.firstAid).toMatch(/1번 줄/);
    expect(symptomsFor({ kind: "wire" }).find((x) => x.id === "find")!.firstAid).toMatch(/글자/);
  });
});
