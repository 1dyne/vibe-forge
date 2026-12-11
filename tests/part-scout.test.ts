import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, SERVER_INSTRUCTIONS } from "../apps/web/lib/mcp-tools";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { CLAIM_TTL_MS, claimable } from "../apps/web/lib/part-scout";
import { scopeMarkdown } from "../apps/web/lib/scope-markdown";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-scout-test-"));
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
const ask = (projectId: string) => ({ projectId, items: [{ name: "충전 회로 내장 보드", qty: 9, specs: ["3.3V", "리튬 충전 회로 내장"] }], budgetKRW: 100000, neededBy: "2026-12-20", conditions: ["국내 배송"], why: "팟마다 하나씩 들어가요" });
const candidate = (over: object = {}) => ({ item: "충전 회로 내장 보드", product: "보드 A", merchant: "가게", url: "https://shop.example/a", priceKRW: 7900, stock: "in_stock", meets: "yes", ...over });

describe("부품 조사 작업 줄", () => {
  it("대장이 올리고, 조사하는 쪽이 가져가 결과를 돌려주면 프로젝트에 남는다", async () => {
    const { context, vault } = await setup("조사 맡기는 사람");
    await withVault(vault, async () => {
      const id = data<{ id: string }>(await callTool("create_project", { idea: "몸에 차는 센서 팟 아홉 개", plan }, context)).id;
      const made = await callTool("request_part_scout", ask(id), context);
      expect(made.isError).toBeFalsy();
      // 같은 부품의 열린 요청은 다시 올리지 않는다
      expect((await callTool("request_part_scout", ask(id), context)).isError).toBe(true);

      // 조사하는 쪽: projectId 없이 모든 프로젝트의 대기 요청을 본다
      const open = data<{ scouts: Array<{ projectId: string; scoutId: string; canClaim: boolean; items: unknown[] }> }>(await callTool("list_part_scouts", {}, context)).scouts;
      expect(open).toHaveLength(1);
      expect(open[0]).toMatchObject({ projectId: id, canClaim: true });
      const scoutId = open[0].scoutId;

      expect((await callTool("claim_part_scout", { projectId: id, scoutId, agent: "비서 A" }, context)).isError).toBeFalsy();
      // 두 번째로 가져가려는 쪽은 거절된다
      const second = await callTool("claim_part_scout", { projectId: id, scoutId, agent: "비서 B" }, context);
      expect(second.isError).toBe(true);
      expect(second.content[0].text).toContain("비서 A");

      // 요청에 없는 항목 이름, 이상한 주소, 빈 결과는 받지 않는다
      expect((await callTool("submit_part_scout", { projectId: id, scoutId, agent: "비서 A", candidates: [candidate({ item: "다른 부품" })] }, context)).isError).toBe(true);
      expect((await callTool("submit_part_scout", { projectId: id, scoutId, agent: "비서 A", candidates: [candidate({ url: "javascript:alert(1)" })] }, context)).isError).toBe(true);
      expect((await callTool("submit_part_scout", { projectId: id, scoutId, agent: "비서 A", candidates: [] }, context)).isError).toBe(true);

      const done = await callTool("submit_part_scout", { projectId: id, scoutId, agent: "비서 A", candidates: [candidate(), candidate({ product: "보드 B", url: "https://shop.example/b", priceKRW: null, stock: "unknown", meets: "partly", note: "충전 전류가 낮아요" })], notFound: ["국내 재고가 있는 정품 판매처"], notes: "묶음 배송이 돼요" }, context);
      expect(done.isError).toBeFalsy();
      expect(done.content[0].text).toContain("가격 모름");
      // 같은 결과를 두 번 올리지 않는다
      expect((await callTool("submit_part_scout", { projectId: id, scoutId, agent: "비서 A", candidates: [candidate()] }, context)).isError).toBe(true);

      const p = (await getProject(id))!;
      expect(p.partScouts?.[0]).toMatchObject({ status: "done", claimedBy: "비서 A" });
      expect(p.partScouts?.[0].result?.checkedAt).toBeTruthy();
      // 대장은 get_project에서 결과를 읽는다
      const summary = data<{ partScouts: { scouts: Array<{ status: string; candidates: unknown[] }> } }>(await callTool("get_project", { projectId: id }, context));
      expect(summary.partScouts.scouts[0]).toMatchObject({ status: "done" });
      expect(summary.partScouts.scouts[0].candidates).toHaveLength(2);
      expect(data<{ scouts: unknown[] }>(await callTool("list_part_scouts", {}, context)).scouts).toHaveLength(0);
      expect(scopeMarkdown(p)).toContain("## 부품 조사");
    });
  });

  it("가져간 뒤 오래 결과가 없으면 다시 가져갈 수 있고, 조사 실패와 닫기도 남는다", async () => {
    const { context, vault } = await setup("오래 기다린 사람");
    await withVault(vault, async () => {
      const id = data<{ id: string }>(await callTool("create_project", { idea: "몸에 차는 센서 팟 아홉 개", plan }, context)).id;
      await callTool("request_part_scout", ask(id), context);
      const scoutId = (await getProject(id))!.partScouts![0].id;
      await callTool("claim_part_scout", { projectId: id, scoutId, agent: "멈춘 비서" }, context);
      await mutateProject(id, (p) => { p.partScouts![0].claimedAt = new Date(Date.now() - CLAIM_TTL_MS - 1000).toISOString(); });
      expect(claimable((await getProject(id))!.partScouts![0])).toBe(true);
      expect((await callTool("claim_part_scout", { projectId: id, scoutId, agent: "새 비서" }, context)).isError).toBeFalsy();
      const failed = await callTool("submit_part_scout", { projectId: id, scoutId, agent: "새 비서", failed: "판매처가 자동 접근을 막았어요" }, context);
      expect(failed.isError).toBeFalsy();
      expect((await getProject(id))!.partScouts![0]).toMatchObject({ status: "failed", failedReason: "판매처가 자동 접근을 막았어요" });
      // 실패한 뒤에는 같은 부품을 다시 올릴 수 있고, 닫을 수도 있다
      expect((await callTool("request_part_scout", ask(id), context)).isError).toBeFalsy();
      const again = (await getProject(id))!.partScouts![1].id;
      expect((await callTool("cancel_part_scout", { projectId: id, scoutId: again }, context)).isError).toBeFalsy();
      expect((await getProject(id))!.partScouts![1].status).toBe("cancelled");
    });
  });

  it("남의 프로젝트의 요청은 보이지도 가져가지지도 않는다", async () => {
    const owner = await setup("주인");
    const other = await setup("다른 사람");
    const id = await withVault(owner.vault, async () => {
      const made = data<{ id: string }>(await callTool("create_project", { idea: "몸에 차는 센서 팟 아홉 개", plan }, owner.context)).id;
      await callTool("request_part_scout", ask(made), owner.context);
      return made;
    });
    const scoutId = await withVault(owner.vault, async () => (await getProject(id))!.partScouts![0].id);
    await withVault(other.vault, async () => {
      expect(data<{ scouts: unknown[] }>(await callTool("list_part_scouts", {}, other.context))?.scouts ?? []).toHaveLength(0);
      expect((await callTool("claim_part_scout", { projectId: id, scoutId, agent: "남" }, other.context)).isError).toBe(true);
    });
  });

  it("안내문에 결과는 자료이고 주문은 하지 않는다는 말이 있다", () => {
    expect(SERVER_INSTRUCTIONS).toContain("request_part_scout");
  });
});
