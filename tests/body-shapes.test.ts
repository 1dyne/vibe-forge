import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { callTool } from "../apps/web/lib/mcp-tools";
import { GET as workbenchGet } from "../apps/web/app/api/projects/[id]/workbench/[itemId]/route";
import { BODY_EXAMPLES } from "../apps/web/lib/body/examples";
import { makeBody } from "../apps/web/lib/body/make";
import { runShapes, SHAPE_LIMITS } from "../apps/web/lib/body/scad-run";
import { userSessionValue } from "../apps/web/lib/session";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { getProject } from "../apps/web/lib/local-project-store";
import { designChecks } from "../apps/web/lib/checkers";
import { workbenchItems } from "../apps/web/lib/workbench";
import { analyzeUpload } from "../apps/web/lib/uploads/analyze";
import { checkReadiness, deriveBuildGuide } from "../apps/web/lib/build-guide/guide";
import { analyzeAndStart } from "./build-gate";

// 몸체 모양 직접 만들기: 대장이 적은 글로 어떤 모양이든 만들고, 만든 덩어리를 재서 고칠 곳을 알려 준다.

type J = Record<string, any>;
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-body-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json")); vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json")); vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", "test-secret-for-body-shapes-0123456789"); vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

const volume = async (src: string) => { const made = await runShapes(`module a() { ${src} }`); try { return made.solid("a").volume(); } finally { made.dispose(); } };
const box = (more: Partial<Parameters<typeof makeBody>[0]> & { source: string }, ids = ["a"]) => makeBody({ pieces: ids.map((id) => ({ id, name: id, print: { turn: [0, 0, 0] as [number, number, number] } })), parts: [], moves: [], touches: [], printToleranceMm: 0.2, bedMm: null, ...more });
const codes = async (...args: Parameters<typeof box>) => (await box(...args)).result.findings.map((f) => f.code);

describe("모양을 적는 말", () => {
  it("도형·합치기·빼기·세우기를 계산한다", async () => {
    expect(await volume("cube([10, 20, 30]);")).toBeCloseTo(6000, 3);
    expect(await volume("difference() { cube(10); translate([2, 2, -1]) cube([6, 6, 12]); }")).toBeCloseTo(640, 3);
    expect(await volume("linear_extrude(5) offset(delta = 1) square([8, 8]);")).toBeCloseTo(500, 1);
    expect(await volume("for (i = [0:2]) translate([i * 20, 0, 0]) cube(2 + i);")).toBeCloseTo(8 + 27 + 64, 3);
    expect(await volume("rotate_extrude($fn = 128) translate([10, 0]) square([2, 3]);") / (Math.PI * (144 - 100) * 3)).toBeCloseTo(1, 2);
  });
  it("틀리면 몇 번째 줄인지 말한다", async () => {
    await expect(runShapes("x = 1;\nmodule a() { cub(3); }").then((m) => m.solid("a"))).rejects.toThrow(/2번째 줄/);
    await expect(runShapes("module a() { cube(3) }")).rejects.toThrow(/번째 줄/);
    await expect(runShapes(`module a() cube(1);${" ".repeat(SHAPE_LIMITS.chars ?? 60_000)}`)).rejects.toThrow();
  });
  it("끝나지 않는 글은 멈춘다", async () => {
    await expect(runShapes("module a() { a(); }").then((m) => m.solid("a"))).rejects.toThrow();
    await expect(runShapes("module a() for (i = [0:1e9]) cube(i);").then((m) => m.solid("a"))).rejects.toThrow();
  });
});

describe("만든 덩어리를 잰다", () => {
  it("얇은 벽과 떨어진 조각", async () => {
    expect(await codes({ source: "module a() difference() { cube(20); translate([0.5, 2, 2]) cube([17, 16, 30]); }" })).toContain("shape-thin");
    expect(await codes({ source: "module a() { cube(5); translate([20, 0, 0]) cube(5); }" })).toContain("shape-loose");
    expect(await codes({ source: "module a() cube(20);" })).toEqual([]);
  });
  it("속이 빈 덩어리를 떨어진 조각으로 잘못 보지 않는다", async () => {
    const found = await codes({ source: "module a() difference() { cube(30); translate([3, 3, 3]) cube(24); }" }); expect(found).toContain("shape-void"); expect(found).not.toContain("shape-loose");
  });
  it("조각끼리 겹치면 알리고, 여유가 있으면 조용하다", async () => {
    const two = (gap: number) => `module a() cube(20); module b() translate([${20 + gap}, 0, 0]) cube(20);`;
    expect(await codes({ source: two(-1) }, ["a", "b"])).toContain("shape-overlap");
    expect(await codes({ source: two(1) }, ["a", "b"])).not.toContain("shape-overlap");
  });
  it("부품이 벽에 박히거나 앞이 막히면 알린다", async () => {
    const source = "module a() difference() { cube([30, 30, 20]); translate([2, 2, 2]) cube([26, 26, 16]); }";
    expect(await codes({ source, parts: [{ ref: "p", name: "부품", sizeMm: [27, 10, 5], atMm: [15, 15, 5] }] })).toContain("part-overlap");
    expect(await codes({ source, parts: [{ ref: "p", name: "화면", sizeMm: [10, 10, 2], atMm: [15, 15, 15], opens: [{ to: "+z" }] }] })).toContain("part-covered");
  });
  it("움직이다 걸리는 조각을 찾는다", async () => {
    const source = "module a() cube([20, 20, 10]); module b() translate([0, 0, 10.4]) cube([20, 20, 5]);";
    const turn = (to: number) => ({ name: "뚜껑", pieces: ["b"], kind: "turn" as const, axis: [0, 1, 0] as [number, number, number], atMm: [0, 0, 10.4] as [number, number, number], to });
    expect(await codes({ source, moves: [turn(60)] }, ["a", "b"])).toContain("move-hit");
    expect(await codes({ source, moves: [turn(-60)] }, ["a", "b"])).not.toContain("move-hit");
  });
  for (const [name, x] of Object.entries(BODY_EXAMPLES)) it(`보기 ${name}은 고칠 곳이 없고 메시가 닫혀 있다`, async () => {
    const { result, made } = await makeBody({ ...x, printToleranceMm: 0.2, bedMm: [220, 220, 220] });
    expect(result.findings).toEqual([]); expect(made).toHaveLength(x.pieces.length);
    for (const m of made) { const a = analyzeUpload(`${m.id}.stl`, m.bed); expect({ id: m.id, closed: a.measure?.watertight, shells: a.measure?.shells }).toEqual({ id: m.id, closed: true, shells: 1 }); }
  }, 60_000);
});

describe("도구로 만들고 받는다", () => {
  async function start() {
    const { user, token } = await createUser(`몸체-${Math.random().toString(36).slice(2, 8)}`, false), context = { user, dashboardUrl: "https://forge.example/" }, vault = vaultFor(token, user.id);
    const call = async (tool: string, args: J) => { const r = await withVault(vault, () => callTool(tool, args, context)); return { error: !!r.isError, text: r.content?.[0]?.text ?? "", data: r.structuredContent as J }; };
    const made = await call("create_project", { idea: "뚜껑을 열면 켜지는 작은 불꽃 상자를 만들고 싶어요.", plan: { projectName: "불꽃 상자", oneLiner: "뚜껑을 열면 켜지는 상자", reply: "같이 정해 봐요.", slotUpdates: [], tasks: [] } }); expect(made.error, made.text).toBe(false);
    const id = made.data.id as string;
    await analyzeAndStart(token, id, (t, a) => withVault(vault, () => callTool(t, a, context)));
    const read = async () => (await withVault(vault, () => getProject(id)))!;
    const get = async (item: string, q = "") => { const r = await workbenchGet(new NextRequest(`http://localhost:3000/api/projects/${id}/workbench/${encodeURIComponent(item)}${q}`, { headers: { cookie: "dalgeurak_session=" + userSessionValue(token) } }), { params: Promise.resolve({ id, itemId: item }) }); return { status: r.status, bytes: new Uint8Array(await r.arrayBuffer()) }; };
    return { call, id, read, get };
  }
  it("뚜껑이 젖혀지는 몸체를 저장하고 STL을 받는다", async () => {
    const s = await start(), { title: _t, shows: _s, ...lighter } = BODY_EXAMPLES.flip_lid;
    const saved = await s.call("set_body_shapes", { projectId: s.id, ...lighter }); expect(saved.error, saved.text).toBe(false); expect(saved.text).toContain("고칠 곳이 없어요");
    const p = await s.read(), items = workbenchItems(p, { files: true }).filter((i) => i.id.startsWith("body:")); expect(items.map((i) => i.id)).toEqual(["body:body_back", "body:body_front", "body:cap", "body:flame", "body:source"]);
    const stl = await s.get("body:cap"), place = await s.get("body:cap", "?place=model"); expect(stl.status).toBe(200); expect(new DataView(stl.bytes.buffer).getUint32(80, true)).toBe((stl.bytes.length - 84) / 50); expect(Buffer.compare(Buffer.from(stl.bytes), Buffer.from(place.bytes))).not.toBe(0);
    // 바뀌는 곳만 보내 고친다. 문제가 있어도 저장되고 고칠 곳으로 알린다
    const worse = await s.call("set_body_shapes", { projectId: s.id, moves: [{ ...lighter.moves[0], to: 60 }] }); expect(worse.error, worse.text).toBe(false); expect(worse.text).toContain("고칠 곳");
    expect(designChecks(await s.read()).tolerance!.findings.some((f) => f.ruleId === "shape:move-hit")).toBe(true);
    const only = await s.call("set_body_shapes", { projectId: s.id, moves: lighter.moves, checkOnly: true }); expect(only.text).toContain("저장하지 않았어요"); expect((await s.read()).bodyDesign!.moves[0].to).toBe(60);
    const bad = await s.call("set_body_shapes", { projectId: s.id, source: "module cap() { cube(3 }" }); expect(bad.error).toBe(true); expect(bad.text).toContain("1번째 줄");
  }, 60_000);
  it("만들기의 단계가 직접 만든 조각에서 나온다", async () => {
    const s = await start(), { title: _t, shows: _s, ...lighter } = BODY_EXAMPLES.flip_lid;
    await s.call("set_body_shapes", { projectId: s.id, ...lighter });
    const guide = deriveBuildGuide(await s.read()); expect(guide.print.jobs.map((j) => j.name)).toEqual(lighter.pieces.map((p) => p.name)); expect(guide.print.jobs.every((j) => j.minutes! > 0)).toBe(true);
    const titles = guide.steps.filter((x) => x.shape).map((x) => x.title); expect(titles).toEqual(lighter.steps.map((x) => x.title));
    const hinge = guide.steps.find((x) => x.title === "뚜껑 끼우기")!; expect(hinge.lines![0]).toBe("1.75mm 필라멘트를 11mm 길이로 잘라요."); expect(checkReadiness({ ...(await s.read()), build: undefined }, guide).ok).toBe(true);
    // 차례를 적지 않으면 아는 단계만 내고, 무엇이 비었는지 말한다
    await s.call("set_body_shapes", { projectId: s.id, steps: [] }); const plain = deriveBuildGuide(await s.read()), got = plain.steps.filter((x) => x.shape);
    expect(got.map((x) => x.id)).toEqual(["body:try", "body:in:body_back", "body:in:body_front", "body:move:1", "body:press:lid_switch", "body:close"]); expect(plain.notes.join(" ")).toContain("조립 차례가 없어"); expect(got.every((x) => x.action && x.doneLook)).toBe(true);
  }, 60_000);
  it("보기를 읽는다", async () => { const s = await start(), r = await s.call("get_body_shapes", { projectId: s.id, example: "wrist_pod" }); expect(r.error, r.text).toBe(false); expect(r.text).toContain("module pod_base"); });
});
