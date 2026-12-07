import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { personWithCircuit } from "./code-kit";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-code-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-code-space-0123456789abcdef");
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => resetRateLimits());

describe("탐색", () => {
  it("시드", async () => {
    const a = await personWithCircuit("가");
    const list = await a.tool("code_list");
    console.log(list.content[0].text);
    for (const f of ["firmware/dalgrak_pins.h", "README.md"]) console.log((await a.tool("code_read", { path: f })).content[0].text);
    const g = await a.tool("get_project");
    console.log(JSON.stringify(g.structuredContent!.code, null, 1));
  });
});
