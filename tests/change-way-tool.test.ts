import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { callTool } from "../apps/web/lib/mcp-tools";
import { createProject, getProject, mutateProject } from "../apps/web/lib/local-project-store";

// 사람이 대장에게 "브레드보드 안 써요"라고 하면, 대장이 설계도를 통째로 다시 쓰지 않고 잇는 방식만 바꾼다.
let folder: string;
beforeAll(async () => { folder = await mkdtemp(path.join(tmpdir(), "forge-way-")); vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json")); vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json")); });
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
const context = { user: { id: "11111111-1111-4111-8111-111111111111", name: "시험" }, dashboardUrl: "http://localhost/u" } as never;
const make = async (plan: boolean) => {
  const id = (await createProject("온실 온도를 보는 장치", { projectName: "온실 감시", oneLiner: "온실 감시", reply: "같이 정해 봐요.", slotUpdates: [], tasks: [] } as never, "live", [], { ownerId: "11111111-1111-4111-8111-111111111111", origin: "connector" } as never)).id;
  await mutateProject(id, (p) => {
    p.workflow!.phase = "workshop";
    if (!plan) return;
    p.buildPlan = { track: "both", summary: "s", board: { choice: "xiao", model: "XIAO", why: "w", alternatives: "" }, connection: { method: "mixed", why: "먼저 꽂아 봐요." }, modules: [], stages: [], prerequisites: [], structure: [], fabrication: { needs3DPrint: false, plan: "p" }, risks: [], cost: { options: [], totalKRW: 0, toBuyKRW: 0 }, updatedAt: "2026-01-02T00:00:00.000Z" } as never;
    p.assembly = { stage: "연습", updatedAt: "2026-01-02T00:00:00.000Z", base: { name: "브레드보드", kind: "breadboard", width: 82, height: 55 }, parts: [], steps: [{ title: "꽂아요", action: "꽂아요.", place: ["U1"], wires: [], check: "c", cards: [] }] } as never;
    p.build = { status: "ready", checks: [], artifacts: [], createdAt: "2026-01-02T00:00:00.000Z", blueprint: { title: "t", board: "XIAO", behavior: "b", supplyVoltage: 5, enclosure: { widthMm: 50, depthMm: 40, heightMm: 20, wallMm: 2 }, firmware: { behavior: "b", pinAssignments: [], loopSteps: [] }, components: [{ ref: "U1", type: "board", valueOrModel: "XIAO", reason: "r", connection: "solder" }], nets: [{ name: "G", kind: "ground", members: ["U1.GND", "S1.GND"] }] } } as never;
  });
  return id;
};

describe("잇는 방식만 바꾸기 (set_build_plan way)", () => {
  it("설계도의 나머지는 그대로 두고 바로 납땜으로 바꾸고, 되돌린다", async () => {
    const id = await make(true), before = (await getProject(id))!.buildPlan!;
    const r = await callTool("set_build_plan", { projectId: id, way: "solder" }, context);
    expect(r.isError, r.content[0].text).toBeFalsy(); expect(r.content[0].text).toContain("바로 납땜");
    const after = (await getProject(id))!.buildPlan!; expect(after.connection.method).toBe("solder"); expect({ ...after, connection: 0 }).toEqual({ ...before, connection: 0 });
    await callTool("set_build_plan", { projectId: id, way: "breadboard" }, context); expect((await getProject(id))!.buildPlan!.connection).toEqual(before.connection);
  });
  it("설계도가 없으면 거절한다", async () => { expect((await callTool("set_build_plan", { projectId: await make(false), way: "solder" }, context)).isError).toBe(true); });
  it("남의 프로젝트는 바꾸지 못한다", async () => { expect((await callTool("set_build_plan", { projectId: await make(true), way: "solder" }, { user: { id: "22222222-2222-4222-8222-222222222222", name: "남" }, dashboardUrl: "x" } as never)).isError).toBe(true); });
});
