import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { analyzeMesh, parseStl } from "@dalgeurak/print-check";
import { makeBody } from "../apps/web/lib/body/make";
import { formParts, partsStamp } from "../apps/web/lib/body/plan";
import { runShapes } from "../apps/web/lib/body/scad-run";
import { drawnStage } from "../apps/web/lib/build-guide/frame";
import { deriveBuildGuide } from "../apps/web/lib/build-guide/guide";
import { buildScene } from "../apps/web/lib/build-guide/scene";
import { approvedCad } from "../apps/web/lib/build-pipeline";
import { plate3mf } from "../apps/web/lib/filament/files";
import { laserPanelsSvg, regionStl } from "../apps/web/lib/housing";
import { requiredOpenings } from "../apps/web/lib/housing-fit";
import { buildRegion, buildTray } from "../apps/web/lib/housing-solid";
import { unfoldNet } from "../apps/web/lib/housing-unfold";
import { mockupCadQuery, mockupScad } from "../apps/web/lib/mockup-export";
import { partStl } from "../apps/web/lib/mockup-stl";
import type { MockupPart, MockupSpec } from "../apps/web/lib/mockup";
import type { HousingRegion, LocalProject, ProductForm } from "../apps/web/lib/project-types";
import { analyzeUpload } from "../apps/web/lib/uploads/analyze";

// 내보낸 파일이 화면과 거울상이 아닌지. 도형의 좌표는 x 오른쪽, y 앞, z 위라 왼손 좌표이고, 파일은 오른손 좌표(앞이 −y)다.
// 60×40×30 상자: 앞 벽의 창은 오른쪽(x=+10), 오른쪽 벽의 구멍은 앞쪽(8), 바닥의 구멍은 왼쪽 앞(−15, 10).

type V = [number, number, number];
type Mesh = { positions: ArrayLike<number>; indices: ArrayLike<number> };
type Probe = { at: V; full: boolean };
/** 실물의 좌표(오른손, 앞이 −y)로 적은 답. 거울상이면 넷 다 어긋난다 */
const TRUE_BOX: Probe[] = [
  { at: [10, -19, 15], full: false }, { at: [-10, -19, 15], full: true }, { at: [10, 19, 15], full: true },
  { at: [29, -8, 12], full: false }, { at: [29, 8, 12], full: true }, { at: [-29, -8, 12], full: true },
  { at: [-15, -10, 1], full: false }, { at: [15, -10, 1], full: true }, { at: [-15, 10, 1], full: true }
];
const meshOf = (stl: Uint8Array): Mesh => { const r = parseStl(stl); if (!r.ok) throw new Error(r.error); return r.mesh; };
const corner = (m: Mesh, i: number): V => [0, 1, 2].map((k) => m.positions[m.indices[i] * 3 + k]) as V;
const boundsOf = (m: Mesh) => { const lo: V = [1e9, 1e9, 1e9], hi: V = [-1e9, -1e9, -1e9]; for (let i = 0; i < m.indices.length; i++) corner(m, i).forEach((v, k) => { lo[k] = Math.min(lo[k], v); hi[k] = Math.max(hi[k], v); }); return { lo, hi }; };
/** 점이 덩어리 안에 있는가: 비스듬한 빛이 지나는 면의 방향을 센다. 면이 뒤집혀 있으면 음수가 나온다 */
function winding(m: Mesh, p: V): number {
  const d: V = [0.0312, 0.0171, 0.99937]; let sum = 0;
  for (let i = 0; i < m.indices.length; i += 3) {
    const [a, b, c] = [corner(m, i), corner(m, i + 1), corner(m, i + 2)], sub = (u: V, v: V): V => [u[0] - v[0], u[1] - v[1], u[2] - v[2]], cross = (u: V, v: V): V => [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], dot = (u: V, v: V) => u[0] * v[0] + u[1] * v[1] + u[2] * v[2];
    const e1 = sub(b, a), e2 = sub(c, a), h = cross(d, e2), det = dot(e1, h); if (Math.abs(det) < 1e-12) continue;
    const s = sub(p, a), u = dot(s, h) / det, q = cross(s, e1), v = dot(d, q) / det; if (u < 0 || v < 0 || u + v > 1) continue;
    if (dot(e2, q) / det > 0) sum += dot(cross(e1, e2), d) > 0 ? 1 : -1;
  }
  return sum;
}
const volumeOf = (m: Mesh) => { let v = 0; for (let i = 0; i < m.indices.length; i += 3) { const [a, b, c] = [corner(m, i), corner(m, i + 1), corner(m, i + 2)]; v += (a[0] * (b[1] * c[2] - b[2] * c[1]) + a[1] * (b[2] * c[0] - b[0] * c[2]) + a[2] * (b[0] * c[1] - b[1] * c[0])) / 6; } return v; };
/** 파일에 적힌 면의 방향이 꼭짓점의 차례와 같은가 */
function writtenNormals(stl: Uint8Array) { const view = new DataView(stl.buffer, stl.byteOffset), n = view.getUint32(80, true), f = (o: number) => view.getFloat32(o, true); for (let t = 0; t < n; t++) { const o = 84 + t * 50, p = [0, 1, 2].map((k) => [0, 1, 2].map((j) => f(o + 12 + k * 12 + j * 4))), u = p[1].map((x, j) => x - p[0][j]), w = p[2].map((x, j) => x - p[0][j]), c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]]; if (Math.hypot(...c) > 1e-3) expect(c[0] * f(o) + c[1] * f(o + 4) + c[2] * f(o + 8)).toBeGreaterThan(0); } }
const closed = (m: Mesh) => { const a = analyzeMesh({ positions: Array.from(m.positions), indices: Array.from(m.indices) }); return [a.openEdges, a.nonManifoldEdges, a.inconsistentEdges]; };
const holds = (m: Mesh, probes: Probe[], shift: V = [0, 0, 0]) => probes.map((p) => winding(m, p.at.map((v, k) => v + shift[k]) as V)), want = (probes: Probe[]) => probes.map((p) => (p.full ? 1 : 0));

const TURNS: Array<{ map: number[]; sign: number[]; proper: boolean }> = [[0, 1, 2], [1, 2, 0], [2, 0, 1], [0, 2, 1], [2, 1, 0], [1, 0, 2]].flatMap((map, i) => [0, 1, 2, 3, 4, 5, 6, 7].map((b) => { const sign = [0, 1, 2].map((k) => ((b >> k) & 1 ? -1 : 1)); return { map, sign, proper: (i < 3 ? 1 : -1) * sign[0] * sign[1] * sign[2] > 0 }; }));
/** 뽑는 방향으로 누인 조각을 돌리기만 해서 맞출 수 있는가(turned), 거울에 비춰야 맞는가(mirrored). lo·hi: 실물에서 조각의 바깥 상자. 갈라진 쪽처럼 모르는 끝은 null */
function fits(m: Mesh, probes: Probe[], lo: Array<number | null>, hi: Array<number | null>) {
  const b = boundsOf(m), ok = { turned: 0, mirrored: 0 };
  for (const t of TURNS) {
    const shift = [0, 1, 2].map((k) => { const i = t.map[k], s = t.sign[k], low = s > 0 ? lo[i] : hi[i], high = s > 0 ? hi[i] : lo[i]; return low != null ? b.lo[k] - s * low : b.hi[k] - s * high!; });
    const sized = [0, 1, 2].every((k) => { const i = t.map[k]; return lo[i] == null || hi[i] == null || Math.abs(b.hi[k] - b.lo[k] - (hi[i]! - lo[i]!)) < 0.1; });
    if (sized && probes.every((p) => winding(m, [0, 1, 2].map((k) => t.sign[k] * p.at[t.map[k]] + shift[k]) as V) === (p.full ? 1 : 0))) ok[t.proper ? "turned" : "mirrored"]++;
  }
  return { turned: ok.turned > 0, mirrored: ok.mirrored > 0 };
}
const RIGHT = { turned: true, mirrored: false };

const part: MockupPart = { id: "case", name: "상자", group: "housing", solids: [{ shape: "hollowBox", size: [60, 40, 30], at: [0, 0, 0], wall: 2, floor: 2, openings: [{ wall: "front", offset: 10, bottom: 11, width: 10, height: 8 }, { wall: "right", offset: 8, bottom: 9, width: 6, height: 6 }] }], cuts: [{ shape: "cylinder", diameter: 6, length: 6, at: [-15, 10, -2] }] } as MockupPart;
const turnedPart: MockupPart = { id: "arm", name: "팔", group: "housing", solids: [{ shape: "box", size: [50, 10, 6], at: [4, 9, 12], turn: [20, 35, 50] }] } as MockupPart;
const spec = { title: "상자", parts: [part, turnedPart] } as MockupSpec;

const form = (more: Partial<ProductForm> = {}): ProductForm => ({
  summary: "", answers: [], material: "", updatedAt: "", shape: [{ name: "상자", primitive: "box", size: [60, 40, 30], position: [0, 0, 0] }, { name: "코", primitive: "box", size: [6, 6, 8], position: [20, 23, 10] }],
  features: [{ name: "창", kind: "screen", facing: "front", position: [10, 20, 15], size: [10, 8] }, { name: "옆 구멍", kind: "port", facing: "right", position: [30, 8, 12], size: [6, 5] }, { name: "바닥 구멍", kind: "port", facing: "bottom", position: [-15, 10, 0], size: [7, 4] }],
  internals: [{ ref: "U1", label: "보드", size: [20, 10, 4], position: [-8, 5, 3] }, { ref: "B1", label: "전지", size: [8, 6, 4], position: [15, -9, 3] }], ...more
}) as ProductForm;
const region = (o: Partial<HousingRegion> = {}): HousingRegion => ({ id: "case", name: "상자", role: "", shapeRefs: [0], method: "print_fdm", why: "", material: { name: "PLA", thicknessMm: 2 }, join: [], toleranceMm: 0.3, outputs: [], process: [], costKRW: null, timeHours: null, feasible: "unknown", ...o }) as HousingRegion;
const project = (r: HousingRegion, f = form()): LocalProject => ({ id: "p", name: "상자", tasks: [], productForm: f, housing: { summary: "", regions: [r], environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: [], totals: { costKRW: null, timeHours: null, partial: true }, risks: [], updatedAt: "" } }) as unknown as LocalProject;

describe("앞에서 마주 보면 구멍이 오른쪽에 있다", () => {
  it("정밀 목업의 STL: 누인 자리와 조립한 자리", async () => {
    for (const place of ["model", "bed"] as const) {
      const { stl } = await partStl(part, { place }), m = meshOf(stl);
      expect(holds(m, TRUE_BOX), place).toEqual(want(TRUE_BOX)); expect(closed(m)).toEqual([0, 0, 0]); writtenNormals(stl);
      // 바깥 − 속 − 창 − 옆 구멍 − 바닥 구멍(64각형)
      expect(volumeOf(m)).toBeCloseTo(60 * 40 * 30 - 56 * 36 * 28 - 2 * 80 - 2 * 36 - 2 * 32 * 9 * Math.sin((2 * Math.PI) / 64), 0);
    }
  });
  it("OpenSCAD 글을 읽어 만든 것이 STL과 같다", async () => {
    const run = await runShapes(mockupScad(spec));
    try {
      for (const p of [part, turnedPart]) {
        const made = run.solid(`part_${p.id}`), g = made.getMesh(), pos: number[] = []; for (let i = 0; i < g.vertProperties.length / g.numProp; i++) for (let k = 0; k < 3; k++) pos.push(g.vertProperties[i * g.numProp + k]);
        const scad: Mesh = { positions: pos, indices: g.triVerts }, stl = meshOf((await partStl(p, { place: "model" })).stl), a = boundsOf(scad), b = boundsOf(stl);
        [0, 1, 2].forEach((k) => { expect(a.lo[k]).toBeCloseTo(b.lo[k], 2); expect(a.hi[k]).toBeCloseTo(b.hi[k], 2); }); expect(volumeOf(scad)).toBeCloseTo(volumeOf(stl), 0);
        let seed = 7; const next = () => (seed = (seed * 48271) % 2147483647) / 2147483647, some = Array.from({ length: 300 }, () => [0, 1, 2].map((k) => a.lo[k] + next() * (a.hi[k] - a.lo[k])) as V);
        expect(some.map((q) => winding(scad, q))).toEqual(some.map((q) => winding(stl, q)));
        if (p === part) expect(holds(scad, TRUE_BOX)).toEqual(want(TRUE_BOX));
      }
    } finally { run.dispose(); }
  });
  it("CadQuery 글은 부위마다 마지막에 한 번 뒤집고 내보낸다", () => {
    const py = mockupCadQuery(spec);
    for (const id of ["case", "arm"]) expect(py).toMatch(new RegExp(`\\n${id} = ${id}\\.mirror\\("XZ"\\)\\n`));
    expect(py.lastIndexOf(".mirror(")).toBeLessThan(py.indexOf("parts = {"));
  });
  it("외형 도면(enclosure-mockup.scad)", async () => {
    const src = approvedCad({ blueprint: { enclosure: { widthMm: 60, depthMm: 40, heightMm: 30, wallMm: 2 } }, artifacts: [] } as never, form({ shape: form().shape.slice(0, 1) })).artifacts[0].content as string, run = await runShapes(`module whole() {\n${src}\n}`);
    try { const g = run.solid("whole").getMesh(), pos: number[] = []; for (let i = 0; i < g.vertProperties.length / g.numProp; i++) for (let k = 0; k < 3; k++) pos.push(g.vertProperties[i * g.numProp + k]); expect(holds({ positions: pos, indices: g.triVerts }, TRUE_BOX)).toEqual(want(TRUE_BOX)); } finally { run.dispose(); }
  });
  it("하우징 부위의 STL: 코는 오른쪽 앞, 돌린 도형도 면이 밖을 본다", () => {
    for (const f of [form(), form({ shape: [{ name: "팔", primitive: "box", size: [50, 10, 6], position: [4, 9, 12], rotation: [20, 35, 50] }] as never })]) {
      const m = meshOf(new TextEncoder().encode(regionStl(region({ shapeRefs: f.shape.map((_, i) => i) }), f))); expect(volumeOf(m)).toBeGreaterThan(0); expect(closed(m)[2]).toBe(0);
      if (f.shape.length > 1) expect(holds(m, [{ at: [20, -25, 14], full: true }, { at: [-20, -25, 14], full: false }, { at: [20, 25, 14], full: false }])).toEqual([1, 0, 0]);
    }
  });
  it.each([
    ["z", 24, TRUE_BOX, [-30, -20, 0], [30, 20, null], 0],
    ["x", -2, TRUE_BOX.filter((p) => p.at[0] > 0), [null, -20, 0], [30, 20, 30], 1],
    ["x", -2, [...TRUE_BOX.filter((p) => p.at[0] < 0), { at: [-15, -10, 29], full: true }], [-30, -20, 0], [null, 20, 30], 0],
    ["y", -2, TRUE_BOX.filter((p) => p.at[1] < 0), [-30, -20, 0], [30, null, 30], 1]
  ] as Array<["x" | "y" | "z", number, Probe[], Array<number | null>, Array<number | null>, number]>)("속이 빈 두 쪽 껍데기: %s 방향 %d", async (axis, atMm, probes, lo, hi, which) => {
    const built = (await buildRegion(project(region({ split: { axis, atMm } })), "case"))!; expect(built.kind).toBe("shell");
    const m = meshOf(built.pieces[which].stl); expect(fits(m, probes, lo, hi)).toEqual(RIGHT); expect(closed(m)).toEqual([0, 0, 0]); expect(volumeOf(m)).toBeCloseTo(built.pieces[which].volumeMm3, 0); writtenNormals(built.pieces[which].stl);
  });
  it("두 쪽 주형 틀: 코가 들어갈 자리는 오른쪽 틀의 앞에 있다", async () => {
    const built = (await buildRegion(project(region({ method: "soft_cast", shapeRefs: [0, 1] })), "case"))!, right = meshOf(built.pieces.find((p) => p.piece === "mold-b")!.stl);
    const size = boundsOf(right), margin = (Math.max(...[0, 1, 2].map((k) => size.hi[k] - size.lo[k])) - 46) / 2; // 앞뒤 40 + 코 6에 여유를 더한 길이
    expect(fits(right, [{ at: [20, -24, 14], full: false }, { at: [20, 24, 14], full: true }, { at: [20, -24, 24], full: true }, { at: [20, -10, 28], full: false }, { at: [1, -10, 15], full: false }, { at: [32, -10, 15], full: true }, { at: [20, -10, -2], full: true }], [0, -26 - margin, -margin], [30 + margin, 20 + margin, 30])).toEqual(RIGHT); expect(closed(right)).toEqual([0, 0, 0]);
  });
  it("조립하는 몸체: 뒤쪽 구멍, 앞쪽 창, 전원 단자", async () => {
    const raw = JSON.parse(readFileSync(new URL("./desk-robot.fixture.json", import.meta.url), "utf8")), p: LocalProject = structuredClone(raw.project ?? raw), f = p.productForm!;
    f.features.find((x) => x.linkedRef === "TOF1")!.position[0] = 12; f.internals.find((x) => x.ref === "TOF1")!.position[0] = 12;
    // 전원 단자는 오른쪽 면에서 앞으로 24mm
    const base = meshOf((await buildRegion(p, "base"))!.pieces[0].stl), front = Math.max(...f.shape.slice(0, 3).map((s) => s.position[1] + s.size[1] / 2)), mid = (front - 50) / 2;
    expect(holds(base, [{ at: [54, -24 + mid, 14], full: false }, { at: [54, 24 + mid, 14], full: true }, { at: [-54, -24 + mid, 14], full: true }])).toEqual([0, 1, 1]);
    const built = (await buildRegion(p, "body"))!, face = meshOf(built.pieces.find((x) => x.piece === "body-b")!.stl);
    expect(fits(face, [{ at: [12, -27, 86], full: false }, { at: [-12, -27, 86], full: true }, { at: [12, -27, 52], full: true }], [-55, -50, 34], [55, null, 104])).toEqual(RIGHT);
    for (const x of built.pieces) expect(volumeOf(meshOf(x.stl))).toBeCloseTo(x.volumeMm3, 0);
  });
  it("부품 받침대: 보드 자리는 왼쪽 앞, 전지 자리는 오른쪽 뒤", async () => {
    const m = meshOf((await buildTray(project(region()), "case")).piece.stl), b = boundsOf(m), z = b.hi[2] - 0.5;
    // 자리 안은 비고, 두 자리가 없는 귀퉁이도 빈다. 자리를 두른 턱이 있는 쪽으로 가린다
    const rim = (x: number, y: number) => winding(m, [x, y, z]); expect([rim(b.lo[0] + 0.5, b.lo[1] + 5), rim(b.hi[0] - 0.5, b.hi[1] - 4)]).toEqual([1, 1]); expect([rim(b.lo[0] + 0.5, b.hi[1] - 4), rim(b.hi[0] - 0.5, b.lo[1] + 3)]).toEqual([0, 0]);
  });
  it("색별 판 3MF: 그대로 놓아도, 90도 돌려 놓아도 거울상이 아니다", async () => {
    const { stl } = await partStl(part), item = { id: "a", name: "상자", copy: 1, x: 0, y: 0, w: 60, d: 40 };
    for (const turned of [false, true]) {
      const m = analyzeUpload("판.3mf", plate3mf([{ ...item, turned }], new Map([["a", stl]]), { title: "PLA", hex: "#ffffff" })).mesh!;
      expect(fits(m, TRUE_BOX, [-30, -20, 0], [30, 20, 30])).toEqual(RIGHT); expect(closed(m)).toEqual([0, 0, 0]); expect(volumeOf(m)).toBeCloseTo(volumeOf(meshOf(stl)), 0);
    }
  });
});

describe("펼친 그림은 바깥 면이다", () => {
  /** 구멍 네모의 가운데를 그 면의 끝에서 잰 거리 */
  const hole = (r: HousingRegion, f: ProductForm, name: string, w: number, h: number) => { const net = unfoldNet(r, f).net!, a = net.holes.find((x) => x.name === name)!, cut = net.cut.map((c) => { const xs = c.pts.map((p) => p[0]), ys = c.pts.map((p) => p[1]); return { x: Math.min(...xs), y: Math.min(...ys), w: Math.max(...xs) - Math.min(...xs), h: Math.max(...ys) - Math.min(...ys) }; }).find((c) => (Math.abs(c.w - w) < 0.01 && Math.abs(c.h - h) < 0.01) || (Math.abs(c.w - h) < 0.01 && Math.abs(c.h - w) < 0.01))!; const x = cut.x + cut.w / 2, y = cut.y + cut.h / 2; return { piece: a.piece, left: x - a.area.x, right: a.area.x + a.area.w - x, top: y - a.area.y, bottom: a.area.y + a.area.h - y }; };
  const sheet = (style: "box" | "rounded_box", more = {}) => region({ method: "pp_sheet", unfold: { style, lid: "separate", ...more } } as never);
  it("십자로 펼친 상자: 앞 벽이 바닥의 아래쪽에 붙어 있다", () => {
    const at = (n: string, w: number, h: number) => hole(sheet("box"), form(), n, w, h);
    // 바닥은 밑에서 본 모습이라 왼쪽 구멍이 오른쪽에, 앞 끝에서 10mm
    expect(at("바닥 구멍", 7, 4)).toMatchObject({ right: 15, bottom: 10 }); expect(at("옆 구멍", 6, 5)).toMatchObject({ piece: "오른쪽", bottom: 12, right: 12 }); expect(at("창", 10, 8)).toMatchObject({ left: 20, top: 15 });
  });
  it("띠로 감는 상자: 오른쪽 면은 앞 모서리에서 시작한다", () => {
    const h = hole(sheet("rounded_box", { cornerRadiusMm: 5 }), form(), "옆 구멍", 6, 5); expect(h.left).toBeCloseTo(12 - 5, 3);
  });
  it("원통: 앞의 창은 이음의 반대쪽, 오른쪽 구멍은 그 오른쪽이다", () => {
    const f = form({ shape: [{ name: "통", primitive: "cylinder", size: [40, 40, 30], position: [0, 0, 0] }], features: [{ name: "창", kind: "screen", facing: "front", position: [0, 20, 15], size: [10, 8] }, { name: "옆 구멍", kind: "port", facing: "right", position: [20, 0, 12], size: [6, 5] }] } as never), r = region({ method: "pp_sheet" }), L = Math.PI * 40;
    expect(hole(r, f, "창", 10, 8).left).toBeCloseTo(L / 2, 1); expect(hole(r, f, "옆 구멍", 6, 5).left).toBeCloseTo((L * 3) / 4, 1);
  });
  it("판 재단과 구멍 뚫을 자리의 말", () => {
    const svg = laserPanelsSvg(region({ material: { name: "MDF", thicknessMm: 3 } }), form())!, rects = [...svg.matchAll(/<rect x="([\d.]+)" y="([\d.]+)" width="([\d.]+)" height="([\d.]+)"/g)].map((m) => m.slice(1).map(Number)), side = rects.find((r, i) => i > 0 && rects[i + 1]?.[2] === 6)!, cut = rects.find((r) => r[2] === 6 && r[3] === 5)!;
    expect(cut[0] + 3 - side[0]).toBeCloseTo(12 - 3, 1);
    // 안벽은 부품을 감싼 상자에 여유를 더한 자리라, 앞 벽과의 거리를 형태에서 다시 잰다
    const o = requiredOpenings(form()).find((x) => x.name === "옆 구멍")!, back = requiredOpenings(form({ features: [{ ...form().features[1], position: [30, 6, 12] }] } as never))[0]; expect(back.fromLeftMm - o.fromLeftMm).toBeCloseTo(2, 3);
  });
});

describe("이미 오른손 좌표인 것은 뒤집지 않는다", () => {
  it("직접 만든 조각은 글에 적힌 자리 그대로다", async () => {
    const { made } = await makeBody({ source: "module a() { union() { cube([20, 10, 5]); translate([15, -4, 0]) cube([5, 5, 5]); } }", pieces: [{ id: "a", name: "a", print: { turn: [0, 0, 0] } }], parts: [], moves: [], touches: [], printToleranceMm: 0.2, bedMm: null } as never), b = boundsOf(meshOf(made[0].model));
    expect([b.lo[1], b.hi[1]]).toEqual([-4, 10]); expect(winding(meshOf(made[0].model), [17, -3, 2])).toBe(1);
  });
  it("앞이 −y로 놓인 설계의 부품은 앞을 맞추느라 x가 바뀐다", () => {
    expect(formParts(form()).map((p) => p.atMm)).toEqual([[-8, -5, 3], [15, 9, 3]]);
    const f = form({ features: form().features.map((x) => ({ ...x, position: [x.position[0], -x.position[1], x.position[2]] })) } as never);
    expect(formParts(f).map((p) => p.atMm)).toEqual([[8, 5, 3], [-15, -9, 3]]); expect(partsStamp(f)).not.toBe(partsStamp(form()));
  });
  it("몸체 조립 그림은 뽑은 조각과 좌우가 같고, 다른 그림은 그대로다", () => {
    const raw = JSON.parse(readFileSync(new URL("./desk-robot.fixture.json", import.meta.url), "utf8")), p: LocalProject = raw.project ?? raw, scene = buildScene(p as never, deriveBuildGuide(p).steps), stages = Object.values(scene.steps).flatMap((s) => (s.stage ? [s.stage, ...(s.stage.lines ?? [])] : [])).filter((s) => !!s);
    expect(stages.some((s) => s.form)).toBe(true); expect(stages.some((s) => !s.form)).toBe(true);
    for (const s of stages) { const d = drawnStage(s); s.items.forEach((x, i) => x.prims.forEach((q, j) => { const e = d.items[i].prims[j]; expect([e.at[0], e.at[1], e.size]).toEqual([q.at[0], s.form ? -q.at[1] : q.at[1], q.size]); })); expect(d.look.dir[1]).toBe(s.form ? -s.look.dir[1] : s.look.dir[1]); }
  });
});
