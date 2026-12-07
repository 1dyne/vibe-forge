import { readdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { NextRequest } from "next/server";
import { expect } from "vitest";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { mutateProject } from "../apps/web/lib/local-project-store";
import { userSessionValue } from "../apps/web/lib/session";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { workflowFor } from "../apps/web/lib/workflow";
import { pressBuildStart } from "./build-gate";

// 코드 작업 공간 테스트가 함께 쓰는 준비물: 회로까지 있는 프로젝트를 가진 사람 한 명.
export const ORIGIN = "https://forge.example";
type ToolAnswer = { content: Array<{ text: string }>; structuredContent?: Record<string, any>; isError?: boolean };

let rpc = 0;
export const mcp = async (token: string, name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`${ORIGIN}/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as ToolAnswer;
export const cookie = (token: string) => ({ cookie: `dalgeurak_session=${userSessionValue(token)}` });
export const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });
export const get = (url: string, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { headers });

/** 저장소에 있는 기준 시드(회로·핀 배정까지 있는 설계)의 도구 호출 목록 */
async function seedCalls() {
  const dir = path.join(__dirname, "..", "apps", "web", "lib", "bench");
  const file = readdirSync(dir).find((name) => name.endsWith("-seed.json"))!;
  return (JSON.parse(await readFile(path.join(dir, file), "utf8")) as { calls: Array<{ tool: string; args: Record<string, unknown> }> }).calls;
}

export type Person = { userId: string; token: string; projectId: string; tool: (name: string, args?: Record<string, unknown>) => Promise<ToolAnswer>; inVault: <T>(work: () => Promise<T>) => Promise<T> };

/** 회로(핀 배정)까지 있는 프로젝트를 가진 사람. until을 주면 그 도구까지만 넣는다 */
export async function personWithCircuit(name: string, opts: { webAi?: boolean; until?: string } = {}): Promise<Person> {
  const { user, token } = await createUser(name, opts.webAi ?? false);
  let projectId = "";
  for (const call of await seedCalls()) {
    const result = await mcp(token, call.tool, JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", projectId)));
    expect(result.isError, `${call.tool}: ${result.content?.[0]?.text}`).toBeFalsy();
    if (call.tool === "create_project") projectId = result.structuredContent!.id as string;
    if (call.tool === "set_project_scope") expect((await pressBuildStart(token, projectId)).status).toBe(200);
    if (call.tool === (opts.until ?? "submit_circuit")) break;
  }
  const inVault = <T>(work: () => Promise<T>) => withVault(vaultFor(token, user.id), work);
  return { userId: user.id, token, projectId, tool: (tname, args = {}) => mcp(token, tname, { projectId, ...args }), inVault };
}

/** 사람이 회로를 승인한 것으로 만든다(화면의 승인 단추가 남기는 표시) */
export const approveCircuit = (p: Person) => p.inVault(() => mutateProject(p.projectId, (project) => { project.workflow = { ...workflowFor(project), circuitApprovedAt: new Date().toISOString() }; }));

/** 기준 시드의 회로 제출 입력(projectId 없이). 핀을 바꿔 다시 내는 테스트가 쓴다 */
export async function seedCircuit(): Promise<{ blueprint: Record<string, any>; review: Record<string, any> }> {
  const { projectId: _drop, ...args } = structuredClone((await seedCalls()).find((call) => call.tool === "submit_circuit")!.args) as Record<string, any>;
  return args as { blueprint: Record<string, any>; review: Record<string, any> };
}
