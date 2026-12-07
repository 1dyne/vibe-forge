import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { parseStl, analyzeMesh, type IndexedMesh } from "@dalgeurak/print-check";
import { callTool, TOOLS, SERVER_INSTRUCTIONS } from "../apps/web/lib/mcp-tools";
import { POST as uploadPost } from "../apps/web/app/api/projects/[id]/uploads/route";
import { GET as uploadGet, PATCH as uploadPatch } from "../apps/web/app/api/projects/[id]/uploads/[uploadId]/route";
import { GET as workbenchGet } from "../apps/web/app/api/projects/[id]/workbench/[itemId]/route";
import { GET as makeGet } from "../apps/web/app/api/projects/[id]/housing-files/route";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { finalizeHousing } from "../apps/web/lib/housing";
import { loadKernel } from "../apps/web/lib/mockup-stl";
import { analyzeHollow, hollowGuide } from "../apps/web/lib/uploads/hollow";
import { isWearable, WEARABLE_NOTICE } from "../apps/web/lib/scope";
import type { HousingPlan, HousingRegion, LocalProject, ProductForm } from "../apps/web/lib/project-types";
import type { ShapeUpload } from "../apps/web/lib/uploads/types";
import { binaryBox } from "./shape-mesh";

// 올린 캐릭터 껍데기의 속 분석(스펙 3 가~라)과, 만든 파일을 사람과 AI가 받는 길(라우트·도구).

const SECRET = "test-secret-for-make-files-0123456789abcdef";
const ORIGIN = "http://localhost:3000";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-make-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

type J = Record<string, any>;
const form: ProductForm = {
  summary: "캐릭터 키링", answers: [{ question: "크기", answer: "손바닥" }],
  shape: [{ name: "케이스", primitive: "box", size: [60, 40, 24], position: [0, 0, 0] }, { name: "머리", primitive: "sphere", size: [70, 70, 70], position: [200, 0, 0] }, { name: "덮개", primitive: "box", size: [60, 40, 20], position: [0, 100, 0] }],
  features: [{ name: "충전 구멍", kind: "port", facing: "front", position: [10, -20, 8], size: [10, 4] }],
  internals: [{ ref: "U1", label: "보드", size: [30, 20, 5], position: [0, 0, 3] }],
  material: "실리콘", updatedAt: "2026-01-01T00:00:00.000Z"
};
const region = (o: Partial<HousingRegion>): HousingRegion => ({ id: "case", name: "케이스", role: "부품을 감싼다", shapeRefs: [0], method: "soft_cast", why: "말랑해야 해서", material: { name: "실리콘 쇼어 20A", thicknessMm: 2 }, join: [], toleranceMm: 0.3, access: { purpose: "charging", how: "앞 구멍" }, outputs: [], process: ["틀 뽑기", "섞어 붓기", "굳히고 빼기"], costKRW: null, timeHours: null, feasible: "unknown", ...o });
const regions = [region({}), region({ id: "head", name: "머리", shapeRefs: [1], method: "print_fdm", material: { name: "PLA", thicknessMm: 2 }, access: undefined, process: ["가른 면이 바닥으로, 서포트 있음"] }), region({ id: "lid", name: "덮개", shapeRefs: [2], method: "pp_sheet", material: { name: "PP", thicknessMm: 0.75 }, toleranceMm: null, access: undefined, unfold: { style: "rounded_box", lid: "separate" } })];

async function session(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  const vault = vaultFor(token, user.id);
  const call = (tool: string, args: J) => withVault(vault, () => callTool(tool, args, context));
  const cookie = "dalgeurak_session=" + userSessionValue(token);
  const created = await call("create_project", { idea: "말랑한 캐릭터 키링을 만들고 싶어요.", plan: { projectName: `${name} 키링`, oneLiner: "캐릭터 키링", reply: "같이 봐요.", slotUpdates: [], tasks: [] } });
  const projectId = created.structuredContent!.id as string;
  const params = <T extends J>(extra: T) => ({ params: Promise.resolve({ id: projectId, ...extra }) });
  const upload = async (fileName: string, bytes: Uint8Array) => { const res = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${projectId}/uploads?name=${encodeURIComponent(fileName)}`, { method: "POST", headers: { "content-type": "application/octet-stream", cookie, origin: ORIGIN }, body: bytes as unknown as BodyInit }), params({})); return { status: res.status, body: await res.json() as J }; };
  const getUpload = (uploadId: string, query = "") => uploadGet(new NextRequest(`${ORIGIN}/api/projects/${projectId}/uploads/${uploadId}${query}`, { headers: { cookie } }), params({ uploadId }));
  const patch = async (uploadId: string, body: J) => { const res = await uploadPatch(new NextRequest(`${ORIGIN}/api/projects/${projectId}/uploads/${uploadId}`, { method: "PATCH", headers: { "content-type": "application/json", origin: ORIGIN, cookie }, body: JSON.stringify(body) }), params({ uploadId })); return { status: res.status, body: await res.json() as J }; };
  const file = (itemId: string) => workbenchGet(new NextRequest(`${ORIGIN}/api/projects/${projectId}/workbench/${encodeURIComponent(itemId)}`, { headers: { cookie } }), params({ itemId }));
  const made = async () => { const res = await makeGet(new NextRequest(`${ORIGIN}/api/projects/${projectId}/housing-files`, { headers: { cookie } }), params({})); return { status: res.status, body: await res.json() as J }; };
  const change = (fn: (p: LocalProject) => void) => withVault(vault, () => mutateProject(projectId, fn));
  const read = async () => (await withVault(vault, () => getProject(projectId)))!;
  return { projectId, call, upload, getUpload, patch, file, made, change, read };
}

/** manifold로 만든 시험 메시 */
async function meshOf(make: (M: any) => any): Promise<{ mesh: IndexedMesh; stl: Uint8Array }> {
  const { Manifold: M } = await loadKernel();
  const g = make(M).getMesh();
  const positions: number[] = [];
  for (let i = 0; i < g.vertProperties.length / g.numProp; i++) positions.push(g.vertProperties[i * g.numProp], g.vertProperties[i * g.numProp + 1], g.vertProperties[i * g.numProp + 2]);
  const indices = Array.from(g.triVerts as ArrayLike<number>);
  const stl = Buffer.alloc(84 + (indices.length / 3) * 50);
  stl.writeUInt32LE(indices.length / 3, 80);
  for (let t = 0; t < indices.length / 3; t++) { let o = 84 + t * 50 + 12; for (let k = 0; k < 3; k++) for (let c = 0; c < 3; c++) { stl.writeFloatLE(positions[indices[t * 3 + k] * 3 + c], o); o += 4; } }
  return { mesh: { positions, indices }, stl: new Uint8Array(stl) };
}
const boxAt = (M: any, s: number[], at: number[]) => M.cube(s).translate(at);

describe("올린 껍데기의 속 (스펙 3 가~라)", () => {
  it("(가) 이미 속이 비었는지 판정한다: 막힌 빈 속, 얇은 그릇, 속이 찬 덩어리, 닫히지 않은 면", async () => {
    const sealed = await meshOf((M) => boxAt(M, [60, 40, 30], [0, 0, 0]).subtract(boxAt(M, [56, 36, 26], [2, 2, 2])));
    const a = analyzeHollow(sealed.mesh, true);
    expect(a.kind).toBe("hollow_closed"); expect(a.cavities).toBe(1);
    expect(a.innerBoxMm).toEqual([56, 36, 26]); expect(a.wallEstimateMm).toBeCloseTo(2, 3);
    expect(a.cavityMm3).toBeCloseTo(56 * 36 * 26, 0);
    const cup = await meshOf((M) => boxAt(M, [60, 40, 30], [0, 0, 0]).subtract(boxAt(M, [56, 36, 30], [2, 2, 2])));
    const b = analyzeHollow(cup.mesh, true);
    expect(b.kind).toBe("thin_shell"); expect(b.wallEstimateMm!).toBeGreaterThan(1.5); expect(b.wallEstimateMm!).toBeLessThan(2.5);
    const full = parseStl(binaryBox(60, 40, 30)); if (!full.ok) throw new Error("stl");
    expect(analyzeHollow(full.mesh, true)).toMatchObject({ kind: "solid", innerBoxMm: null, wallEstimateMm: null });
    // 닫히지 않은 면: 판정하지 않는다 (값이 없으면 통과가 아니다)
    expect(analyzeHollow(full.mesh, false)).toMatchObject({ kind: "unknown", innerBoxMm: null });
    expect(analyzeMesh(sealed.mesh).openEdges).toBe(0);
  });

  it("(나) 어느 방향으로 얼마나 모자란지, (다) 이 파일의 치수에 맞춘 슬라이서 안내, (라) 달그락이 만드는 것", () => {
    const upload = (size: [number, number, number], hollow: ShapeUpload["hollow"]): ShapeUpload => ({ id: "u", name: "캐릭터.stl", format: "stl", bytes: 1, sha256: "", key: "", uploadedAt: "", findings: [], skipped: [], hollow, measure: { triangles: 12, sizeMm: size, bboxMin: [0, 0, 0], bboxMax: size, volumeMm3: 1, watertight: true, openEdges: 0, nonManifoldEdges: 0, shells: 1 } });
    const solid = { kind: "solid" as const, why: "", outerMm3: 1, cavityMm3: null, wallEstimateMm: null, innerBoxMm: null, cavities: 0 };
    const housing = (o: Partial<HousingRegion>, printer?: HousingPlan["printer"]) => ({ regions: [region({ id: "shell", method: "print_fdm", material: { name: "PLA", thicknessMm: 2 }, ...o })], ...(printer ? { printer } : {}) }) as unknown as HousingPlan;
    // 부품에 필요한 안쪽: 30+4, 20+4, 5+3 = 34 × 24 × 8. 파일 36×30×10에서 벽 2mm씩 빼면 32×26×6 → 가로 2mm, 높이 2mm 모자람
    const small = hollowGuide({ productForm: form, housing: housing({}, { nozzleMm: 0.4, layerHeightMm: 0.2 } as HousingPlan["printer"]) }, { ...upload([36, 30, 10], solid), regionId: "shell" });
    expect(small.shortage!.verdict).toBe("short");
    expect(small.shortage!.perAxis).toEqual([{ axis: "x", shortMm: 2 }, { axis: "z", shortMm: 2 }]);
    expect(small.shortage!.text).toContain("가로 방향으로 2mm"); expect(small.shortage!.text).toContain("높이 방향으로 2mm");
    // 슬라이서 안내: 벽 2mm ÷ 노즐 0.4 = 5줄, ÷ 층 0.2 = 10층, 속 채움 0%, 가르는 자리(가장 짧은 높이의 가운데 5mm), 끼움 여유 0.3
    const text = small.slicer.join("\n");
    expect(text).toContain("0%"); expect(text).toContain("5줄"); expect(text).toContain("10층"); expect(text).toContain("높이 방향 5mm"); expect(text).toContain("0.3mm");
    expect(small.split).toMatchObject({ axis: "z", atMm: 5, openingMm: [36, 30] });
    expect(small.kit.tray).toBe(true);
    // 넉넉한 파일: 상자끼리는 모자라지 않지만 들어간다고 단정하지 않는다
    const big = hollowGuide({ productForm: form, housing: housing({}) }, { ...upload([80, 60, 40], solid), regionId: "shell" });
    expect(big.shortage!.verdict).toBe("box_ok"); expect(big.shortage!.text).toContain("확인한 것이 아니에요");
    // 값이 없으면 계산하지 않고 '확인하지 못함'으로 남긴다
    const bare = hollowGuide({ productForm: form }, upload([80, 60, 40], solid));
    expect(bare.unknown.join(" ")).toContain("노즐 지름"); expect(bare.unknown.join(" ")).toContain("층 높이"); expect(bare.unknown.join(" ")).toContain("끼움 여유");
    expect(bare.slicer.join("\n")).not.toMatch(/\d+줄이에요/); expect(bare.kit.tray).toBe(false);
    // 돌려 넣으면 들어가는 경우: 가장 덜 모자란 방향으로 견준다
    const turned = hollowGuide({ productForm: form, housing: housing({}) }, { ...upload([14, 40, 30], solid), regionId: "shell" });
    expect(turned.shortage!.text).toContain("돌려 넣은 경우");
    // 이미 빈 파일은 잰 속으로 견주고, 다시 비우라고 하지 않는다
    const sealed = hollowGuide({ productForm: form }, upload([60, 40, 30], { kind: "hollow_closed", why: "", outerMm3: 1, cavityMm3: 1, wallEstimateMm: 2, innerBoxMm: [56, 36, 26], cavities: 1 }));
    expect(sealed.inner!.boxMm).toEqual([56, 36, 26]); expect(sealed.slicer[0]).toContain("이미 속이 비어 있어요");
    // 분석 전의 예전 파일
    expect(hollowGuide({ productForm: form }, upload([60, 40, 30], undefined)).unknown.join(" ")).toContain("속 분석");
  });

  it("올리면 속을 재서 저장하고, AI는 list_shape_uploads에서 읽고, 받침대 STL을 받는다. 예전 파일은 다시 잰다", async () => {
    const s = await session("속분석");
    const cup = await meshOf((M) => boxAt(M, [60, 40, 30], [0, 0, 0]).subtract(boxAt(M, [56, 36, 30], [2, 2, 2])));
    const up = await s.upload("그릇.stl", cup.stl);
    expect(up.status).toBe(200);
    const id = up.body.uploadId as string;
    expect((await s.read()).uploads![0].hollow?.kind).toBe("thin_shell");
    expect(up.body.uploads[0].inside.hollow.kind).toBe("thin_shell");
    // 부품 배치도 끼움 여유도 없으면 받침대를 만들지 않고 이유를 말한다
    const none = await s.getUpload(id, "?kit=tray");
    expect(none.status).toBe(422); expect((await none.json()).error).toContain("부품 배치");
    await s.change((p) => { p.productForm = form; p.housing = finalizeHousing({ summary: "s", regions: [region({ id: "shell", name: "껍데기", shapeRefs: [0], method: "print_fdm", material: { name: "PLA", thicknessMm: 2 }, join: [{ to: "internal", method: "screw", detail: "M2.5×6 4개" }] })], environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: [] }, p, []); });
    expect((await s.patch(id, { regionId: "shell" })).status).toBe(200);
    const tray = await s.getUpload(id, "?kit=tray");
    expect(tray.status).toBe(200); expect(tray.headers.get("content-type")).toBe("model/stl");
    const parsed = parseStl(new Uint8Array(await tray.arrayBuffer()));
    expect(parsed.ok && analyzeMesh(parsed.mesh).openEdges).toBe(0);
    // 예전 기록(속 분석 없음): 도구가 읽을 때 다시 잰다
    await s.change((p) => { delete p.uploads![0].hollow; });
    const listed = await s.call("list_shape_uploads", { projectId: s.projectId });
    const text = listed.content[0].text as string;
    expect(text).toContain("속: 얇은 껍데기 모양이에요"); expect(text).toContain("슬라이서 안내"); expect(text).toContain("달그락이 만드는 것");
    expect((await s.read()).uploads![0].hollow?.kind).toBe("thin_shell");
    // 화면의 '속 분석하기'
    await s.change((p) => { delete p.uploads![0].hollow; });
    const again = await s.patch(id, { analyzeInside: true });
    expect(again.status).toBe(200); expect(again.body.project.uploads[0].hollow.kind).toBe("thin_shell");
  });
});

describe("만든 파일을 받는 길: 작업대 내려받기, 요약, get_housing_files (스펙 1·2·3·5)", () => {
  it("틀·껍데기 STL과 전개도 PDF를 내려받고, 값이 빠진 파일은 이유와 함께 막힌다", async () => {
    const s = await session("만들파일");
    await s.change((p) => { p.productForm = form; p.housing = finalizeHousing({ summary: "s", regions, environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: [] }, p, []); });
    for (const id of ["housing:case:mold-a", "housing:case:mold-b", "housing:case:mold-core", "housing:head:shell-a", "housing:head:shell-b"]) {
      const res = await s.file(id);
      expect(res.status, id).toBe(200); expect(res.headers.get("content-type")).toBe("model/stl");
      const parsed = parseStl(new Uint8Array(await res.arrayBuffer()));
      expect(parsed.ok, id).toBe(true);
      if (parsed.ok) { const m = analyzeMesh(parsed.mesh); expect(m.openEdges + m.nonManifoldEdges, id).toBe(0); }
    }
    // 둥근 모서리인데 반지름이 없다: 전개도는 없고 산출물에 이유가 남는다
    expect((await s.file("housing:lid:unfold")).status).toBe(404);
    expect((await s.read()).housing!.regions[2].outputs.find((o) => o.kind === "dxf_unfold")).toMatchObject({ status: "todo" });
    const made = await s.made();
    expect(made.status).toBe(200);
    expect(made.body.regions.map((r: J) => [r.regionId, r.kind, r.pieces.length])).toEqual([["case", "mold", 3], ["head", "shell", 2]]);
    expect(made.body.regions[0].cast.hollow).toBe(true); expect(made.body.regions[0].cast.ml).toBeGreaterThan(0);
    expect(made.body.regions[0].questions.join(" ")).toContain("빼기 기울기");
    expect(JSON.stringify(made.body)).not.toContain('"stl"');

    const tool = await s.call("get_housing_files", { projectId: s.projectId });
    const text = tool.content[0].text as string;
    expect(text).toContain("틀: 부을 양 약"); expect(text).toContain("속 빈 모양"); expect(text).toContain("속 빈 두 쪽 껍데기");
    expect(text).toContain("전개도를 만들지 못했어요"); expect(text).toContain("반지름"); expect(text).toContain("사람에게 물어 정할 것");
    expect(text).toContain("메시 검사");
    expect(tool.structuredContent!.files.map((f: J) => f.id)).toEqual(expect.arrayContaining(["housing:case:mold-a", "housing:head:shell-b"]));

    // 반지름을 정하면 SVG와 PDF가 나온다
    await s.change((p) => { p.housing = finalizeHousing({ ...p.housing!, regions: p.housing!.regions.map((r) => r.id === "lid" ? { ...r, unfold: { style: "rounded_box", lid: "separate", cornerRadiusMm: 6 } } : r) }, p, []); });
    const pdf = await s.file("housing:lid:unfold-pdf");
    expect(pdf.status).toBe(200); expect(pdf.headers.get("content-type")).toBe("application/pdf");
    const pdfText = Buffer.from(await pdf.arrayBuffer()).toString("latin1");
    expect(pdfText.startsWith("%PDF-1.4")).toBe(true); expect(pdfText).toContain("/FontFile2"); expect(pdfText).toContain("+IBMPlexSansKR-Regular");
    const svgText = await (await s.file("housing:lid:unfold")).text();
    expect(svgText).toContain("50mm 눈금"); expect(svgText).toContain("@font-face");
    // 딱딱한 레진에 기울기가 없으면 틀을 만들지 않는다
    await s.change((p) => { p.housing = finalizeHousing({ ...p.housing!, regions: p.housing!.regions.map((r) => r.id === "case" ? { ...r, method: "resin_cast" as const } : r) }, p, []); });
    expect((await s.file("housing:case:mold-a")).status).toBe(404);
    expect((await s.call("get_housing_files", { projectId: s.projectId })).content[0].text).toContain("빼기 기울기가 필요해요");
  });

  it("도구 설명과 지침에 들어 있고, 새로 쓰면 안 되는 낱말이 없다", () => {
    const names = TOOLS.map((t) => t.name);
    expect(names).toContain("get_housing_files");
    const plan = TOOLS.find((t) => t.name === "set_housing_plan")!;
    const props = (plan.inputSchema as J).properties.plan.properties.regions.items.properties;
    expect(Object.keys(props)).toEqual(expect.arrayContaining(["unfold", "mold", "split"]));
    expect(props.outputs.items.properties.kind.enum).toEqual(expect.arrayContaining(["pdf_unfold", "mold_stl", "shell_stl"]));
    expect(plan.description).toContain("get_housing_files");
    expect(SERVER_INSTRUCTIONS).toContain("get_housing_files"); expect(SERVER_INSTRUCTIONS).toContain("지어내지 않고 사용자에게 묻는다");
    const all = [...TOOLS.filter((t) => ["get_housing_files", "list_shape_uploads", "set_housing_plan"].includes(t.name)).map((t) => t.description)].join("\n");
    expect(all).not.toMatch(/—/);
  });
});

describe("몸에 차는 기기 문구 (스펙 4 라)", () => {
  it("의료 기기가 아니고 진단·치료에 쓰지 않는다고 말하고, 몸에 차는 프로젝트에만 붙는다", () => {
    expect(WEARABLE_NOTICE).toContain("의료 기기가 아니에요"); expect(WEARABLE_NOTICE).toMatch(/진단하거나 치료하는 데 쓰지 않아요/);
    expect(WEARABLE_NOTICE).not.toMatch(/—/);
    expect(isWearable({ scope: { domains: ["wearable"] } })).toBe(true);
    expect(isWearable({ housing: { environment: { skinContact: true } } })).toBe(true);
    expect(isWearable({ scope: { domains: ["battery"] }, housing: { environment: { skinContact: false } } })).toBe(false);
    expect(isWearable({})).toBe(false);
  });
});
