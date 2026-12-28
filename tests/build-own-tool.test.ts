// edit_build_steps 도구와 사람의 되돌리기: 저장·주인 확인·거절하지 않기.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST } from "../apps/web/app/api/projects/[id]/build-guide/route";
import { callTool, TOOLS, toolVisible } from "../apps/web/lib/mcp-tools";
import { mutateProject } from "../apps/web/lib/local-project-store";
import { userSessionValue } from "../apps/web/lib/session";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { samProject } from "./build-guide-fixtures";

type J = Record<string, any>;
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-own-steps-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json")); vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", "test-secret-for-own-steps-0123456789ab"); vi.stubEnv("APP_BASE_URL", "http://localhost:3000");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
async function session(name: string) {
  const { user, token } = await createUser(name, false), vault = vaultFor(token, user.id);
  const call = async (tool: string, args: J) => { const r = await withVault(vault, () => callTool(tool, args, { user, dashboardUrl: "http://localhost:3000/" })); return { bad: !!r.isError, text: r.content[0].text, data: r.structuredContent as J }; };
  const id = (await call("create_project", { idea: "저울을 만들고 싶어요.", plan: { projectName: name, oneLiner: "저울", reply: "같이 봐요.", slotUpdates: [], tasks: [] } })).data.id as string;
  const sam = samProject(); await withVault(vault, () => mutateProject(id, (p) => { p.build = sam.build; p.housing = sam.housing; p.productForm = sam.productForm; }));
  const press = async (projectId: string, body: J) => { const r = await POST(new NextRequest(`http://localhost:3000/api/projects/${projectId}/build-guide`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(token) }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: projectId }) }); return { status: r.status, body: await r.json() as J }; };
  return { id, call, press, vault };
}
const LONG = "선을 한 가닥씩 색을 보며 끼워요. ".repeat(20).trim();

describe("edit_build_steps", () => {
  it("세 길 모두에 있고, 저장한 것이 다음 읽기에 남고, 뺀 안전 단계는 사람이 되돌린다", async () => {
    const def = TOOLS.find((t) => t.name === "edit_build_steps")!; expect(toolVisible(def, "web") && toolVisible(def, "own")).toBe(true);
    const s = await session("가");
    const r = await s.call("edit_build_steps", { projectId: s.id, edits: [
      { op: "add", key: "oil", after: "prepare", step: { title: "나사산에 윤활유 바르기", action: LONG, kind: "윤활하기" } },
      { op: "add", key: "odd", after: "own:oil", step: { title: "없는 부품 잇기", action: "이어요.", wires: [{ from: "NOPE.X", to: "U1.GND" }] } },
      { op: "remove", id: "check:short", why: "시험" }, { op: "move", id: "없음", after: "prepare" }] });
    expect(r.bad, r.text).toBe(false); expect(r.data.missed).toHaveLength(1); expect(r.data.steps.slice(0, 3).map((x: J) => x.id)).toEqual(["prepare", "own:oil", "own:odd"]);
    expect(r.data.findings.map((f: J) => f.code)).toEqual(expect.arrayContaining(["safety_step_removed", "wire_not_in_circuit"]));
    const read = await s.call("get_build_guide", { projectId: s.id }); expect(read.text).toContain("꼭 볼 것"); expect(read.data.findings.length).toBeGreaterThan(1);
    const back = await s.press(s.id, { action: "restore", stepId: "check:short" }); expect(back.status).toBe(200);
    expect(back.body.view.sessions.flatMap((x: J) => x.steps).map((x: J) => x.id)).toContain("check:short"); expect(back.body.view.findings.map((f: J) => f.code)).not.toContain("safety_step_removed");
    expect((await s.press(s.id, { action: "restore", stepId: "check:short" })).status).toBe(409);
  });
  it("단계에서 묻는 것은 아무것도 적지 않고, 맥락을 붙인 글만 돌려준다", async () => {
    const s = await session("라"), before = (await s.call("get_build_guide", { projectId: s.id })).text;
    const r = await s.press(s.id, { action: "ask", stepId: "check:short", text: "어디를 짚어요?" }); expect(r.status).toBe(200);
    expect(r.body.ask.chief).toContain("어디를 짚어요?"); expect(r.body.ask.chief).toContain("[check:short]"); expect(r.body.ask.chief).not.toContain("막혔어요"); expect(r.body.project).toBeUndefined();
    expect((await s.call("get_build_guide", { projectId: s.id })).text).toBe(before);
    expect((await s.press(s.id, { action: "ask", stepId: "check:short" })).status).toBe(409); expect((await s.press(s.id, { action: "ask", stepId: "없음", text: "?" })).status).toBe(409);
  });
  it("몰아서 하는 납땜은 구멍 하나씩 끝냈다고 적힌다", async () => {
    const s = await session("마"); await withVault(s.vault, () => mutateProject(s.id, (p) => { p.buildPlan = { ...p.buildPlan, connection: { method: "solder", why: "" }, modules: [] } as never; }));
    const steps = (b: J) => b.view.sessions.flatMap((x: J) => x.steps);
    const open = await s.press(s.id, { action: "session_minutes", minutes: 120 }), side = steps(open.body).find((x: J) => x.join?.stage === "side"); expect(side).toBeTruthy();
    const key = side.join.holes[0].key, r = await s.press(s.id, { action: "tick", stepId: side.id, key, on: true }); expect(r.status).toBe(200);
    const now = steps(r.body).find((x: J) => x.id === side.id); expect(now.ticks.on).toEqual([key]); expect(now.status).toBe("todo");
    expect((await s.press(s.id, { action: "tick", stepId: side.id, key: "hole:none", on: true })).status).toBe(409);
  });
  it("다른 사람의 프로젝트는 고치지도 되돌리지도 못한다", async () => {
    const a = await session("나"), b = await session("다");
    expect((await b.call("edit_build_steps", { projectId: a.id, edits: [{ op: "remove", id: "check:short" }] })).bad).toBe(true);
    expect((await b.press(a.id, { action: "restore", stepId: "all" })).status).toBe(404);
    expect((await a.call("get_build_guide", { projectId: a.id })).data.findings).toBeUndefined();
  });
});
