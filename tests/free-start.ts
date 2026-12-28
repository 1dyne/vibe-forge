import { afterAll, beforeAll, expect, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { callTool } from "../apps/web/lib/mcp-tools";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { analyzeAndStart } from "./build-gate";

// 회로까지 낸 프로젝트 하나를 도구로 만든다. free-*.test.ts가 함께 쓴다.
export type J = Record<string, any>;
const review = { summary: "첫 설계예요.", hwVerdict: "unknown", hwFinding: "", measurement: "", swVerdict: "unknown", swFinding: "", firmwareRun: "" };
let folder: string;
/** 시험 파일마다 저장 자리를 따로 둔다 */
export function useForge() {
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-free-rest-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", "test-secret-for-free-rest-0123456789"); vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
}

export async function start(name: string, blueprint: J) {
  const { user, token } = await createUser(name, false);
  const vault = vaultFor(token, user.id), context = { user, dashboardUrl: "https://forge.example/" };
  const raw = (tool: string, args: J) => withVault(vault, () => callTool(tool, args, context));
  const id = (await raw("create_project", { idea: name, plan: { projectName: name, oneLiner: name, reply: "정리할게요.", slotUpdates: [], tasks: [] } })).structuredContent!.id as string;
  await analyzeAndStart(token, id, raw);
  const ok = async (tool: string, args: J) => { const r = await raw(tool, { projectId: id, ...args }); expect(r.isError, `${tool}: ${r.content![0].text}`).toBeFalsy(); return r.content![0].text!; };
  await ok("submit_circuit", { blueprint, review });
  return { ok, raw, id, project: async () => (await withVault(vault, () => getProject(id)))!, edit: (fn: (p: any) => void) => withVault(vault, () => mutateProject(id, fn)) };
}
export const comp = (ref: string, type: string, valueOrModel: string) => ({ ref, type, valueOrModel, reason: "필요해요", connection: "socket" });
export const simple = (board: string, more: J[] = []) => ({ title: "작은 물건", board, supplyVoltage: 5, behavior: "값을 읽어요", loopSteps: ["읽기"], pinAssignments: [{ symbol: "BUTTON", pin: 17, role: "digital_input" }], components: [comp("U1", "board", board), ...more], nets: [{ name: "GND", kind: "ground", members: ["U1.GND", `${more[0]?.ref ?? "U1"}.GND2`] }] });
