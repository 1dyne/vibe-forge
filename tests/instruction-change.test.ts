import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { POST as changePost } from "../apps/web/app/api/projects/[id]/instruction/route";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { workflowFor } from "../apps/web/lib/workflow";
import type { LocalProject } from "../apps/web/lib/project-types";

// "내 조립 설명서"의 "바꾸고 싶어요": 승인은 하지 않고, 대장 방에 첫 안내를 한 번만 남긴다.
describe("조립 설명서에서 바꾸고 싶어요", () => {
  let folder = "";
  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "forge-instruction-"));
    vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
    vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
    vi.stubEnv("SESSION_SECRET", "instruction-test-secret-0123456789abcdef");
    vi.stubEnv("APP_BASE_URL", "https://forge.example");
  });
  afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

  it("안내는 한 번만, 단계는 그대로", async () => {
    const { token } = await createUser("설명서 테스트", false);
    const created = (await (await mcpPost(new NextRequest(`http://localhost/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_project", arguments: { idea: "물 마시는 걸 자꾸 까먹어요", plan: { projectName: "물 알림", oneLiner: "물 마실 때를 알려 줘요", reply: "좋아요", slotUpdates: [], tasks: [] } } } }) }), { params: Promise.resolve({ token }) })).json()).result;
    const id = created.structuredContent.id as string;
    const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(token) };
    const post = async (body: unknown) => { const r = await changePost(new NextRequest(`http://localhost:3000/api/projects/${id}/instruction`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }); return { status: r.status, body: await r.json() }; };
    expect((await post({ action: "approve" })).status).toBe(400);
    const first = await post({ action: "change" });
    expect(first.status).toBe(200);
    const second = await post({ action: "change" });
    const project = second.body.project as LocalProject;
    const guides = project.messages.filter((m) => m.role === "assistant" && m.text.includes("어디를 바꾸고 싶은지"));
    expect(guides).toHaveLength(1);
    expect(guides[0].agent).toBe("chief");
    const w = workflowFor(project);
    expect(w.circuitApprovedAt).toBeNull();
    expect(w.mockupApprovedAt).toBeNull();
    // 남의 프로젝트에는 쓸 수 없다
    const other = await createUser("다른 사람", false);
    const r = await changePost(new NextRequest(`http://localhost:3000/api/projects/${id}/instruction`, { method: "POST", headers: { ...headers, cookie: "dalgeurak_session=" + userSessionValue(other.token) }, body: JSON.stringify({ action: "change" }) }), { params: Promise.resolve({ id }) });
    expect(r.status).toBe(404);
  });
});
