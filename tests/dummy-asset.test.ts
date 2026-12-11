import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, SERVER_INSTRUCTIONS } from "../apps/web/lib/mcp-tools";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-dummy-test-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-scout-tools-0123456789");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

const plan = { projectName: "센서 팟", oneLiner: "몸에 차는 센서", reply: "좋아요", slotUpdates: [], tasks: [] };
async function setup(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  return { context, vault: vaultFor(token, user.id) };
}
const data = <T>(r: { structuredContent?: Record<string, unknown> }) => r.structuredContent as T;

describe("더미는 올리는 파일이 아니라 기본 제공 에셋", () => {
  it("'더미'로 찾으면 사람 몸 에셋이 나오고, 빈 외형 파일 목록도 에셋으로 가라고 알려 준다", async () => {
    const { context, vault } = await setup("더미 찾는 사람");
    await withVault(vault, async () => {
      const id = data<{ id: string }>(await callTool("create_project", { idea: "몸에 차는 센서 팟 아홉 개", plan }, context)).id;
      for (const query of ["더미", "마네킹", "사람 모형"]) {
        const found = data<{ assets: Array<{ id: string }> }>(await callTool("list_assets", { query }, context)).assets.map((a) => a.id);
        expect(found).toEqual(expect.arrayContaining(["human/male", "human/female"]));
      }
      const empty = await callTool("list_shape_uploads", { projectId: id }, context);
      expect(empty.content[0].text).toContain("human/male");
      expect(empty.content[0].text).toContain("list_assets");
      const before = data<{ bodyAssets: { ids: string[]; inSketch: boolean } }>(await callTool("get_project", { projectId: id }, context)).bodyAssets;
      expect(before).toMatchObject({ ids: ["human/male", "human/female"], inSketch: false });
      // 더미를 이름으로 세우면 스케치에 들어간다
      const shown = await callTool("show_concept", { projectId: id, title: "차는 자리", assets: [{ asset: "human/female", heightMm: 1620 }], parts: [{ name: "골반 포드", primitive: "box", size: [40, 15, 30], position: [0, -120, 950] }] }, context);
      expect(shown.isError).toBeFalsy();
      const after = data<{ bodyAssets: { inSketch: boolean }; concepts: Array<{ assets: string[] | null }> }>(await callTool("get_project", { projectId: id }, context));
      expect(after.bodyAssets.inSketch).toBe(true);
      expect(after.concepts.at(-1)?.assets).toEqual(["human/female"]);
    });
    expect(SERVER_INSTRUCTIONS).toContain("'더미'");
  });
});
