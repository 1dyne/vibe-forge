import { readFileSync } from "node:fs";
import type { LabConfig } from "./config";
import type { PressName } from "./types";

// 달그락 서버와 주고받는 것: 시험 계정 만들기(로컬, 운영자 비밀번호), 프로젝트 읽기, 사람만 하는 동작.
// 토큰과 쿠키는 기록·보고서·로그에 남기지 않는다.

export type Account = { name: string; userId: string | null; cookieValue: string; mcpUrl: string | null; usageLog: string | null };

const COOKIE = "dalgeurak_session";
export const cookieHeader = (account: Account) => `${COOKIE}=${account.cookieValue}`;

export async function health(baseUrl: string): Promise<{ ok: boolean; mode: string | null }> {
  try {
    const body = await (await fetch(`${baseUrl}/api/health`, { signal: AbortSignal.timeout(8000) })).json() as { ok?: boolean; mode?: string };
    return { ok: body.ok === true, mode: body.mode ?? null };
  } catch { return { ok: false, mode: null }; }
}

/** 로컬 서버에 운영자로 로그인해 쿠키를 받는다(/api/session, APP_PASSWORD) */
export async function operatorLogin(config: LabConfig): Promise<string> {
  if (!config.appPassword) throw new Error("LAB_APP_PASSWORD가 비어 있어요. 로컬 서버를 띄울 때 넣은 APP_PASSWORD를 넣어 주세요.");
  const form = new FormData(); form.set("password", config.appPassword);
  const response = await fetch(`${config.baseUrl}/api/session`, { method: "POST", body: form, redirect: "manual" });
  const cookie = response.headers.get("set-cookie")?.split(";", 1)[0];
  if (response.status !== 303 || !cookie) throw new Error(`운영자 로그인이 안 됐어요(상태 ${response.status}). 비밀번호와 서버 주소를 확인해 주세요.`);
  return cookie;
}

/**
 * 시험 계정 하나를 만든다. 운영자 화면(/admin)의 '링크 만들기'와 같은 길(POST /api/admin/users)이다.
 * 돌아오는 개인 링크의 토큰으로 대시보드 쿠키(u.<토큰>)와 예전 형식 커넥터 주소(/api/mcp/<토큰>)를 만든다.
 */
export async function createAccount(config: LabConfig, operatorCookie: string, name: string, webAi: boolean): Promise<Account> {
  const response = await fetch(`${config.baseUrl}/api/admin/users`, { method: "POST", headers: { cookie: operatorCookie, origin: config.baseUrl, "content-type": "application/json" }, body: JSON.stringify({ name: name.slice(0, 60), webAi }) });
  if (!response.ok) throw new Error(`시험 계정을 만들지 못했어요(상태 ${response.status}).`);
  const body = await response.json() as { user: { id: string }; dashboardUrl: string };
  const link = new URL(body.dashboardUrl);
  const token = link.hash ? link.hash.slice(1) : link.pathname.split("/").pop() ?? "";
  if (!/^[A-Za-z0-9_-]{20,100}$/.test(token)) throw new Error("개인 링크에서 토큰을 읽지 못했어요.");
  return { name, userId: body.user.id, cookieValue: `u.${token}`, mcpUrl: `${config.baseUrl}/api/mcp/${token}`, usageLog: null };
}

/** 연결 앱 쪽 계정 목록을 파일에서 읽는다. link(개인 링크) 또는 cookie(브라우저에서 복사한 세션 쿠키 값) 가운데 하나 */
export function helperAccounts(config: LabConfig): Account[] {
  if (!config.helperAccountsFile) return [];
  const list = JSON.parse(readFileSync(config.helperAccountsFile, "utf8")) as Array<{ name?: string; link?: string; cookie?: string; usageLog?: string }>;
  return list.map((item, index) => {
    let cookieValue = item.cookie ?? "";
    if (!cookieValue && item.link) { const link = new URL(item.link); cookieValue = `u.${link.hash ? link.hash.slice(1) : link.pathname.split("/").pop()}`; }
    if (!cookieValue) throw new Error(`계정 목록 ${index + 1}번째에 link나 cookie가 없어요.`);
    return { name: item.name ?? `연결 앱 계정 ${index + 1}`, userId: null, cookieValue, mcpUrl: null, usageLog: item.usageLog ?? (config.helperUsageLog || null) };
  });
}

export type ProjectLite = { id: string; name: string; stage: string; updatedAt?: string; createdAt?: string; messages: Array<{ id: string; role: string; text: string; channel?: string; auto?: boolean; shared?: boolean }>; activity?: Array<{ id: string; at: string; source: string; title: string; detail?: string }>; [key: string]: unknown };

export async function listProjects(config: LabConfig, account: Account): Promise<ProjectLite[]> {
  const response = await fetch(`${config.baseUrl}/api/projects`, { headers: { cookie: cookieHeader(account) } });
  if (!response.ok) throw new Error(`프로젝트 목록을 읽지 못했어요(상태 ${response.status}).`);
  return ((await response.json()) as { projects: ProjectLite[] }).projects ?? [];
}

/** 이번 실행에서 새로 생긴 프로젝트(가장 최근에 바뀐 것). 없으면 null */
export function newestProject(projects: ProjectLite[], before: Set<string>): ProjectLite | null {
  const fresh = projects.filter((p) => !before.has(p.id));
  fresh.sort((a, b) => String(b.updatedAt ?? b.createdAt ?? "").localeCompare(String(a.updatedAt ?? a.createdAt ?? "")));
  return fresh[0] ?? null;
}

/** 화면에서 누르지 못했을 때만 쓰는 길: 사람만 하는 동작을 화면과 같은 주소로 보낸다 */
export async function pressByApi(config: LabConfig, account: Account, projectId: string, name: PressName): Promise<{ ok: boolean; note: string }> {
  const response = await fetch(`${config.baseUrl}/api/projects/${projectId}/workflow`, { method: "POST", headers: { cookie: cookieHeader(account), origin: config.baseUrl, "content-type": "application/json" }, body: JSON.stringify({ action: name }) });
  if (response.ok) return { ok: true, note: "" };
  const body = await response.json().catch(() => ({})) as { error?: string };
  return { ok: false, note: String(body.error ?? `상태 ${response.status}`).slice(0, 300) };
}

/** MCP 도구를 직접 한 번 부른다(가짜 대장과 테스트가 쓴다). 실제 대장은 claude가 부른다 */
export async function mcpCall(account: Account, name: string, args: unknown): Promise<{ ok: boolean; text: string; data: Record<string, unknown> | null }> {
  if (!account.mcpUrl) throw new Error("이 계정에는 커넥터 주소가 없어요.");
  const response = await fetch(account.mcpUrl, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }) });
  const body = await response.json().catch(() => null) as { result?: { content?: Array<{ type: string; text?: string }>; structuredContent?: Record<string, unknown>; isError?: boolean }; error?: { message?: string } } | null;
  if (!body?.result) return { ok: false, text: body?.error?.message ?? `상태 ${response.status}`, data: null };
  return { ok: !body.result.isError, text: (body.result.content ?? []).map((part) => part.text ?? "").join("\n"), data: body.result.structuredContent ?? null };
}
