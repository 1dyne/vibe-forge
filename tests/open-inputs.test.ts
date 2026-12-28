import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { callTool } from "../apps/web/lib/mcp-tools";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { GET as workbenchGet } from "../apps/web/app/api/projects/[id]/workbench/[itemId]/route";
import { mockMeshes, mockSolids } from "../apps/web/app/artifact-views";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { designChecks } from "../apps/web/lib/checkers";
import { designFixes } from "../apps/web/lib/design-fixes";
import { deriveBuildGuide } from "../apps/web/lib/build-guide/guide";
import { housingFiles, housingMarkdown, regionStl } from "../apps/web/lib/housing";
import { fabLabel, joinLabel, opensBattery, pathLabel } from "../apps/web/lib/housing-words";
import { shapeBox, turnPoint } from "../apps/web/lib/housing-geom";
import { checkMockup, expand, type MockupSpec } from "../apps/web/lib/mockup";
import { mockupCadQuery, mockupScad } from "../apps/web/lib/mockup-export";
import { loadKernel, partStl } from "../apps/web/lib/mockup-stl";
import { pendingSafety, requiredSafety } from "../apps/web/lib/safety";
import { shapeRecordOf, toMockupSpec, toProductShape } from "../apps/web/lib/shape/record";
import { workbenchItems } from "../apps/web/lib/workbench";
import { analyzeAndStart } from "./build-gate";
import type { HousingRegion, ProductForm, ShapePart } from "../apps/web/lib/project-types";
import type { ShapeUpload } from "../apps/web/lib/uploads/types";

// 모르는 값도 받는다: 먼저 저장하고, 검사하지 못한 것은 '검사하지 않음'으로, 고칠 것은 고칠 곳에 남긴다.
// 사람이 누르는 승인과 안전 확인은 그대로 막는다.

const SECRET = "test-secret-for-open-inputs-0123456789ab";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-open-inputs-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

type Result = Awaited<ReturnType<typeof callTool>>;
type J = Record<string, any>;

async function session(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  const vault = vaultFor(token, user.id);
  const call = (tool: string, args: J) => withVault(vault, () => callTool(tool, args, context));
  const text = (r: Result) => r.content?.[0]?.text ?? "";
  const ok = async (tool: string, args: J): Promise<Result> => { const r = await call(tool, args); expect(r.isError, `${tool}: ${text(r).slice(0, 600)}`).toBeFalsy(); return r; };
  const rejected = async (tool: string, args: J): Promise<string> => { const r = await call(tool, args); expect(r.isError, `${tool}은 거절되어야 해요: ${text(r).slice(0, 300)}`).toBe(true); return text(r); };
  const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(token) };
  const person = async (id: string, body: unknown) => {
    const res = await workflowPost(new NextRequest(`http://localhost:3000/api/projects/${id}/workflow`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    return { status: res.status, body: await res.json() as J };
  };
  const download = async (id: string, itemId: string) => {
    const res = await workbenchGet(new NextRequest(`http://localhost:3000/api/projects/${id}/workbench/${encodeURIComponent(itemId)}`, { headers }), { params: Promise.resolve({ id, itemId }) });
    return { status: res.status, text: await res.text() };
  };
  const read = async (id: string) => (await withVault(vault, () => getProject(id)))!;
  const status = async (id: string) => (await ok("get_project", { projectId: id })).structuredContent!.housingStatus as J;
  return { ok, rejected, text, person, download, read, status, call, token, vault };
}
type S = Awaited<ReturnType<typeof session>>;

// ── 입력 틀: USB로 켜는 작은 표시등 상자 ─────────────────────────────────────
const internals = (boardWidth = 30) => [
  { ref: "U1", label: "보드", size: [boardWidth, 20, 5], position: [0, 0, 2], sizeBasis: "measured" },
  { ref: "LED1", label: "표시등 모듈", size: [10, 10, 4], position: [0, 0, 9], sizeBasis: "measured" }
];
const features = [{ name: "USB 구멍", kind: "port", facing: "back", position: [0, -10, 4], size: [9, 4], linkedRef: "U1" }];
const formArgs = (over: J = {}) => ({ summary: "책상 위에 두는 작은 표시등 상자예요.", answers: [{ question: "몸의 느낌은요?", answer: "딱딱한 상자요." }], shape: [{ name: "몸통", primitive: "box", size: [50, 40, 24], position: [0, 0, 0] }, { name: "뚜껑", primitive: "box", size: [50, 40, 2], position: [0, 0, 24] }], features, internals: internals(), material: "플라스틱", ...over });
const region = (over: J = {}) => ({ id: "body", name: "몸통", role: "부품을 담아요", shapeRefs: [0], method: "print_fdm", why: "프린터를 쓸 수 있어요", material: { name: "PLA", thicknessMm: 2 }, join: [{ to: "lid", method: "screw", detail: "M2×6 나사 4개" }], toleranceMm: 0.3, outputs: [], process: ["바닥을 아래로 출력 방향을 잡고 서포트 없이 뽑아요"], costKRW: 3000, timeHours: 3, ...over });
const lid = (over: J = {}) => region({ id: "lid", name: "뚜껑", role: "위를 덮어요", shapeRefs: [1], join: [{ to: "body", method: "screw", detail: "M2×6 나사 4개" }], costKRW: 1000, timeHours: 1, ...over });
const housingArgs = (regions: J[]) => ({ summary: "몸통과 뚜껑으로 나눠요.", regions, environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: [] });
async function start(s: S, name: string, profile: J = {}) {
  const created = await s.ok("create_project", { idea: "USB로 켜면 깜빡이는 작은 표시등 상자를 만들고 싶어요.", plan: { projectName: name, oneLiner: "USB로 켜는 표시등 상자", reply: "같이 정해 봐요.", slotUpdates: [], tasks: [] } });
  const projectId = created.structuredContent!.id as string;
  // 설계 받기 문: 달그락이 분석을 저장하고 사람이 '설계 받기'를 눌러야 설계 도구가 열린다
  await analyzeAndStart(s.token, projectId, s.call);
  await s.ok("set_maker_profile", { projectId, coreBehavior: "USB를 꽂으면 표시등이 1초마다 깜빡인다", tools: ["칼", "자"], toolsConfirmed: true, firmwareExperience: "guided", printerAccess: "none", ...profile });
  return projectId;
}

const upload = (over: Partial<ShapeUpload> = {}): ShapeUpload => ({ id: "up1", name: "wing.stl", format: "stl", bytes: 1, sha256: "", key: "", uploadedAt: "", measure: { sizeMm: [620, 40, 30], bboxMin: [0, 0, 0], bboxMax: [620, 40, 30], watertight: true, triangles: 12 } as never, findings: [], skipped: [], ...over });

describe("모르는 방식·결합·여는 까닭", () => {
  it("CNC·금속 판·경첩·케이블 타이를 저장하고 검사하지 않음으로 보인다. 화면·문서·만들기도 읽는다", async () => {
    const s = await session("자유"), projectId = await start(s, "자유로운 상자");
    await s.ok("set_product_form", { projectId, form: formArgs({ bodyFeel: "rigid" }) });
    const saved = await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ method: "cnc", join: [{ to: "lid", method: "hinge", detail: "황동 경첩 두 개" }], access: { purpose: "memory_card", how: "뚜껑을 젖혀요" } }), lid({ method: "sheet_metal", join: [{ to: "internal", method: "zip_tie", detail: "타이 두 개" }] })]) });
    expect(s.text(saved)).toMatch(/CNC 가공.*검사하지 않음/); expect(s.text(saved)).toMatch(/경첩.*검사하지 않음/);
    const p = await s.read(projectId);
    expect(p.housing!.regions.map((r) => [r.method, r.join[0].method, r.feasible])).toEqual([["cnc", "hinge", "unknown"], ["sheet_metal", "zip_tie", "unknown"]]);
    expect(housingFiles(p)).toEqual([]);
    expect(designChecks(p).print!.notBuilt.join(" ")).toMatch(/CNC 가공.*검사하지 않음/);
    const doc = housingMarkdown(p); expect(doc).toContain("CNC 가공"); expect(doc).toContain("경첩"); expect(doc).not.toMatch(/undefined/);
    const guide = JSON.stringify(deriveBuildGuide(p)); expect(guide).not.toMatch(/undefined/);
    expect(workbenchItems(p, { files: true }).length).toBeGreaterThan(0);
  });
  it("모르는 이름은 적힌 그대로 읽고, 배터리 여는 곳은 자유롭게 적어도 알아듣는다", () => {
    expect([fabLabel("물레"), fabLabel("water_jet"), fabLabel("constructor"), joinLabel("hinge"), joinLabel("매듭"), pathLabel({ path: "cnc" })]).toEqual(["물레", "water jet", "constructor", "경첩", "매듭", "CNC 가공"]);
    const open = (purpose: string) => opensBattery({ access: { purpose, how: "" } });
    expect([open("battery_swap"), open("전지 갈기"), open("USB 충전"), open("button")]).toEqual([true, true, true, false]);
  });
});

describe("배터리를 꺼낼 곳이 없는 하우징", () => {
  it("저장되지만 맨 앞에서 알리고, 안전 확인에 사람이 누를 항목으로 남아 대장간을 막는다", async () => {
    const s = await session("전지"), projectId = await start(s, "전지 상자");
    await s.ok("set_product_form", { projectId, form: formArgs({ bodyFeel: "rigid", internals: [{ ref: "BAT1", label: "LiPo 배터리", size: [25, 19, 2], position: [0, 0, 3], sizeBasis: "measured" }] }) });
    const saved = await s.ok("set_housing_plan", { projectId, plan: housingArgs([region(), lid()]) });
    expect(s.text(saved)).toMatch(/배터리 안전/);
    const p = await s.read(projectId);
    expect(requiredSafety(p).find((i) => i.id === "bat-access")).toMatchObject({ required: true });
    expect(pendingSafety(p).some((i) => i.id === "bat-access")).toBe(true);
    expect(designFixes(p).list.some((f) => f.id.startsWith("check-bat-access"))).toBe(true);
    // AI가 괜찮다고 적어도 사람의 확인은 남는다
    await s.ok("set_safety_review", { projectId, items: [{ id: "bat-access", topic: "전지", text: "괜찮아요", status: "ok" }] });
    expect(pendingSafety(await s.read(projectId)).some((i) => i.id === "bat-access")).toBe(true);
    expect((await s.person(projectId, { action: "enter_workshop" })).status).toBeGreaterThanOrEqual(400);
    await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ access: { purpose: "배터리 갈기", how: "뒤 뚜껑" } }), lid()]) });
    expect(requiredSafety(await s.read(projectId)).some((i) => i.id === "bat-access")).toBe(false);
  });
  it("겹친 id와 없는 도형만 거절한다", async () => {
    const s = await session("구조"), projectId = await start(s, "구조 상자");
    await s.ok("set_product_form", { projectId, form: formArgs() });
    await s.rejected("set_housing_plan", { projectId, plan: housingArgs([region(), region()]) });
    await s.rejected("set_housing_plan", { projectId, plan: housingArgs([region({ shapeRefs: [7] })]) });
    await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ material: { name: "PLA", thicknessMm: 0.5 }, toleranceMm: null, process: ["뽑기"] })]) });
  });
});

describe("돌린 도형과 파일로 된 도형", () => {
  it("돌린 자리는 화면·상자·STL이 같은 약속을 쓴다", async () => {
    const at = (v: number[]) => v.map((n) => Math.round(n * 1000) / 1000 + 0);
    expect(at(turnPoint([1, 0, 0], [0, 0, 90]))).toEqual([0, 1, 0]);
    const shape: ShapePart = { name: "날개", primitive: "box", size: [100, 20, 10], position: [5, 6, 30], rotation: [30, 45, 60] }, b = shapeBox(shape);
    const { Manifold } = await loadKernel(), real = Manifold.cube(shape.size, true).rotate(shape.rotation!).translate([5, 6, 35]).boundingBox();
    [0, 1, 2].forEach((k) => { expect(b.min[k]).toBeCloseTo(real.min[k], 3); expect(b.max[k]).toBeCloseTo(real.max[k], 3); });
    const stl = regionStl({ id: "w", shapeRefs: [0], material: { name: "PLA", thicknessMm: 2 } } as unknown as HousingRegion, { shape: [shape] } as ProductForm);
    const v = [...stl.matchAll(/vertex (\S+) (\S+) (\S+)/g)].map((m) => m.slice(1).map(Number)).map(([x, y, z]) => [x, -y, z]); // 파일은 앞이 −y다
    [0, 1, 2].forEach((k) => { expect(Math.min(...v.map((p) => p[k]))).toBeCloseTo(b.min[k], 1); expect(Math.max(...v.map((p) => p[k]))).toBeCloseTo(b.max[k], 1); });
  });
  it("400mm보다 크고 돌아간 형태와, 찾지 못한 파일을 가리키는 형태도 저장한다", async () => {
    const s = await session("큰"), projectId = await start(s, "큰 날개");
    const r = await s.ok("set_product_form", { projectId, form: formArgs({ shape: [{ name: "긴 날개", primitive: "box", size: [900, 60, 20], position: [0, 0, 40], rotation: [0, 20, 0] }, { name: "모르는 조각", mesh: { from: "piece", id: "wing" }, position: [0, 0, 0] }] }) });
    expect(s.text(r)).toMatch(/wing.*검사하지 않음/);
    expect((await s.read(projectId)).productForm!.shape[1]).toMatchObject({ mesh: { from: "piece", id: "wing" }, primitive: "box", size: [10, 10, 10] });
    expect(await s.rejected("set_product_form", { projectId, form: formArgs({ shape: [{ name: "크기 없음", primitive: "box", position: [0, 0, 0] }] }) })).toContain("크기");
    const plan = await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ shapeRefs: [0] }), lid({ shapeRefs: [1] })]) });
    expect(s.text(plan)).toMatch(/wing.*검사하지 않음/);
    const p = await s.read(projectId); expect(housingFiles(p).map((f) => f.regionId)).toEqual(["body"]);
    expect(p.housing!.regions[1].outputs[0]).toMatchObject({ kind: "stl", status: "todo" });
  });
  it("올린 파일을 가리키면 실제 크기로 놓고, 그 부위의 제작 파일로 잇는다", async () => {
    const s = await session("올린"), projectId = await start(s, "올린 날개");
    await withVault(s.vault, () => mutateProject(projectId, (p) => { p.uploads = [upload()]; }));
    await s.ok("set_product_form", { projectId, form: formArgs({ shape: [{ name: "날개", mesh: { from: "upload", id: "up1" }, position: [0, 0, 0], rotation: [0, 0, 90] }] }) });
    await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ join: [] })]) });
    const p = await s.read(projectId), wing = p.productForm!.shape[0];
    expect(wing.size).toEqual([620, 40, 30]); expect(p.uploads![0].regionId).toBe("body");
    expect(p.housing!.regions[0].outputs).toEqual([expect.objectContaining({ kind: "upload", uploadId: "up1" })]); expect(housingFiles(p)).toEqual([]);
    // 화면: 상자 대신 파일을 그 자리에 세운다
    const bp = { enclosure: { widthMm: 1, depthMm: 1, heightMm: 1, wallMm: 1 } } as never;
    expect(mockSolids(bp, p.productForm, true).some((x) => x.role === "shell")).toBe(false); expect(mockSolids(bp, p.productForm).some((x) => x.role === "shell")).toBe(true);
    expect(mockMeshes(p.productForm!.shape, "p")[0]).toMatchObject({ rotation: [0, 0, 90], sizeMm: [620, 40, 30] });
    const { record } = shapeRecordOf(p); expect(record!.bodies[0].shell).toMatchObject({ kind: "mesh", uploadId: "up1", rotation: [0, 0, 90] });
  });
  it("외형 기록이 만든 조각을 가리키고 돌려 놓을 수 있다", async () => {
    const s = await session("기록"), projectId = await start(s, "기록 조각");
    const r = await s.ok("set_shape_record", { projectId, bodies: [{ id: "cap", name: "뚜껑", shell: { kind: "mesh", pieceId: "cap", size: [40, 20, 10], rotation: [90, 0, 0] }, items: [], openings: [] }] });
    expect(s.text(r)).toMatch(/cap.*검사하지 않음/);
    const record = (await s.read(projectId)).shapeRecord!, [shape] = toProductShape(record), b = shapeBox(shape);
    [-20, -5, 0].forEach((n, k) => expect(b.min[k]).toBeCloseTo(n, 3)); [20, 5, 20].forEach((n, k) => expect(b.max[k]).toBeCloseTo(n, 3));
    expect(toMockupSpec(record).parts[0].solids[0]).toMatchObject({ shape: "mesh", from: "piece", id: "cap", turn: [90, 0, 0] });
  });
});

describe("정밀 목업의 돌린 도형과 파일", () => {
  const spec = (gap: number): MockupSpec => ({ title: "t", summary: "s", parts: [
    { id: "shell", name: "몸통", group: "housing", basis: "design", solids: [{ shape: "mesh", from: "piece", id: "body", size: [40, 40, 40], at: [0, 0, 0] }] },
    { id: "bar", name: "막대", group: "housing", basis: "design", solids: [{ shape: "box", size: [40, 10, 10], at: [gap, 0, 0], turn: [0, 45, 0] }] },
    { id: "pcb", name: "보드", group: "measured", basis: "measured", solids: [{ shape: "box", size: [10, 10, 2], at: [0, 0, 10] }] }
  ] });
  it("감싸는 상자로만 본 것은 겹침 실패로 적지 않고 검사하지 않음으로 남긴다. 떨어져 있으면 통과다", () => {
    const near = checkMockup(spec(20)); expect(near.failed).toEqual([]); expect(near.warnings.join(" ")).toMatch(/검사하지 않음/);
    const far = checkMockup(spec(200)); expect(far.failed).toEqual([]); expect(far.warnings.filter((w) => w.includes("막대")).join(" ")).not.toMatch(/검사하지 않음/);
    const [b] = expand(spec(0).parts[1].solids[0]); expect(b.max[0] - b.min[0]).toBeCloseTo(50 / Math.SQRT2, 3);
  });
  it("돌린 도형은 STL·OpenSCAD·CadQuery에 그대로 나가고, 파일로 된 부위는 상자로 바꿔 내지 않는다", async () => {
    const m = spec(0), bar = await partStl(m.parts[1]); expect(bar.volumeMm3).toBeCloseTo(4000, 0); expect(bar.size[0]).toBeCloseTo(50 / Math.SQRT2, 2);
    expect(mockupScad(m)).toContain("rotate([0, 45, 0])"); expect(mockupCadQuery(m)).toContain(".rotate(");
    await expect(partStl(m.parts[0])).rejects.toThrow();
  });
  it("도구가 그대로 받고, 검사에서 걸린 목업도 저장해 고칠 곳에 남긴다", async () => {
    const s = await session("목업"), projectId = await start(s, "목업 상자");
    const mockup = spec(20); const r = await s.ok("set_precise_mockup", { projectId, mockup });
    expect(s.text(r)).toMatch(/body.*찾지 못/);
    const hit = { ...mockup, parts: [{ ...mockup.parts[2], id: "a", name: "보드 하나" }, { ...mockup.parts[2], id: "b", name: "보드 둘" }] };
    await s.ok("set_precise_mockup", { projectId, mockup: hit });
    expect(designFixes(await s.read(projectId)).list.some((f) => f.id.startsWith("check-mockup"))).toBe(true);
  });
});
