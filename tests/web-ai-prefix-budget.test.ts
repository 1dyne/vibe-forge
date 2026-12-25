import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { PREFIX_BASELINE, PREFIX_BUDGET, prefixEstimate, prefixParts } from "../apps/web/lib/web-ai/prefix-budget";
import { approxTokens } from "../apps/web/lib/web-ai/estimate";

// 웹 안의 AI 앞부분(도구 목록 + 바뀌지 않는 지침)의 크기 지킴이.
// 앞부분은 모든 사용자의 모든 턴이 읽고, 캐시가 식으면 운영자가 새로 쓰는 값을 낸다. 조금씩 다시 커지는 것을 여기서 막는다.
// 넘었으면: NODE_ENV=test npx tsx scripts/measure-prefix.mts 로 무엇이 커졌는지 보고, 줄이거나(가끔 쓰는 것은 lib/web-ai/tool-groups.ts의 묶음으로)
// 정말 필요한 만큼이면 lib/web-ai/prefix-budget.ts의 PREFIX_BUDGET을 새 크기로 고친다.
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-prefix-budget-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("SESSION_SECRET", "test-secret-for-prefix-budget-0123456789");
  vi.stubEnv("WEB_AI_TOOL_GROUPS", "");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

describe("앞부분 크기", () => {
  it("정해 둔 크기 + 10%를 넘지 않는다", async () => {
    const now = await prefixEstimate();
    const top = (await prefixParts()).map((part) => ({ name: part.name, tokens: approxTokens(part.value) })).sort((a, b) => b.tokens - a.tokens).slice(0, 8).map((part) => `${part.name} ${part.tokens}`).join(", ");
    expect(now.total, `앞부분이 ${now.total} 토큰(어림)이에요. 정해 둔 크기는 ${PREFIX_BUDGET.total}. 큰 것: ${top}`).toBeLessThanOrEqual(Math.round(PREFIX_BUDGET.total * 1.1));
    expect(now.tools).toBeLessThanOrEqual(Math.round(PREFIX_BUDGET.tools * 1.1));
    expect(now.instructions).toBeLessThanOrEqual(Math.round(PREFIX_BUDGET.instructions * 1.1));
  });

  it("정해 둔 크기는 줄이기 전보다 35% 넘게 작다", () => {
    expect(PREFIX_BUDGET.total).toBeLessThanOrEqual(PREFIX_BASELINE.total * 0.65);
  });

  it("도구 하나, 지침 한 덩어리가 혼자 너무 크지 않다", async () => {
    for (const part of await prefixParts()) expect(approxTokens(part.value), part.name).toBeLessThanOrEqual(4500);
  });
});
