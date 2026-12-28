import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { POST as compile } from "../apps/web/app/api/helper/compile/route";
import { POST as compileNext } from "../apps/web/app/api/helper/compile/next/route";
import { POST as chat } from "../apps/web/app/api/helper/chat/route";
import { GET as readJob, POST as reportJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { POST as poll } from "../apps/web/app/api/helper/poll/route";
import { GET as statusRoute } from "../apps/web/app/api/helper/status/route";
import { POST as aiPath } from "../apps/web/app/api/me/ai-path/route";
import { POST as planRoute } from "../apps/web/app/api/me/plan/route";
import { POST as authorize } from "../apps/web/app/api/oauth/authorize/route";
import { POST as register } from "../apps/web/app/api/oauth/register/route";
import { POST as token } from "../apps/web/app/api/oauth/token/route";
import { POST as boardPost } from "../apps/web/app/api/projects/[id]/board/route";
import { GET as joGet } from "../apps/web/app/api/projects/[id]/jo/route";
import { boardOf, emptyBoard, upsertCards } from "../apps/web/lib/board";
import { dispatchForUser } from "../apps/web/lib/dispatcher";
import { resetCompileRelay } from "../apps/web/lib/firmware-flash";
import { CLAUDE_LOGIN_TEXT, readHelperError } from "../apps/web/lib/helper-link";
import { ONLINE_WINDOW_MS, claimJob, enqueueJob, helperSeen, helperStatus, openServerJob, pushJobEvent, resetHelperRelay, touchHelper } from "../apps/web/lib/helper-relay";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { shape3dAdvice } from "../apps/web/lib/shape3d";
import { takeOverLine, turnKindFor } from "../apps/web/lib/turn-cost";
import { accountById, updateUser } from "../apps/web/lib/users";
import { choosePath, pathFor, prefersWeb } from "../apps/web/lib/web-ai/path";
import { planView } from "../apps/web/lib/web-ai/plan";
import { serverTurnDone, setWebAiModelFactory } from "../apps/web/lib/web-ai/server-turn";
import { approveCircuit, cookie, get, ORIGIN, personWithCircuit, post, type Person } from "./code-kit";

// 연결 앱은 켜져 있는데 그 컴퓨터의 AI 로그인이 끝났다(2026-12-28 실제 사용자). 휴대폰만 든 사람이 달그락 AI로 받고,
// 다음 말도 달그락 AI가 답하고, 다시 내 AI로 돌아올 수 있어야 한다. 돈이 드는 길로 서버가 스스로 넘기지는 않는다.

/** 옛 연결 앱(0.6.3)이 실제로 올린 글(160자에서 잘려 있다) */
const REAL = "Claude Code가 답을 끝내지 못했어요 (Failed to authenticate: this login reached its time limit and cannot be renewed. Run `claude auth login` to sign in again, or use `claude setup-token` and set C).";
const CALLBACK = "http://127.0.0.1:1466/callback";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-ai-fallback-"));
  for (const [name, file] of [["DATA", "projects.json"], ["USERS", "users.json"], ["OAUTH", "oauth.json"], ["SPEND", "spend.json"], ["AUDIT", "audit.jsonl"]]) vi.stubEnv(`FORGE_TEST_${name}_FILE`, path.join(folder, file));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-ai-fallback-0123456789ab");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
});
afterAll(async () => { setWebAiModelFactory(null); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { vi.useRealTimers(); resetRateLimits(); resetHelperRelay(); resetCompileRelay(); setWebAiModelFactory(null); });

const params = (id: string) => ({ params: Promise.resolve({ id }) });
type Helped = Person & { bearer: Record<string, string> };
async function person(name: string, webAi = true): Promise<Helped> {
  const p = await personWithCircuit(name, { webAi });
  const client = await (await register(post("/api/oauth/register", { client_name: "달그락 도우미", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }))).json();
  const verifier = randomBytes(32).toString("base64url");
  const allowed = await (await authorize(post("/api/oauth/authorize", { client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }, cookie(p.token)))).json();
  const form = new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code: new URL(allowed.redirect).searchParams.get("code")!, redirect_uri: CALLBACK, code_verifier: verifier });
  const tokens = await (await token(new NextRequest(`${ORIGIN}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: form.toString() }))).json();
  return { ...p, bearer: { authorization: `Bearer ${tokens.access_token}` } };
}
// 옛 연결 앱의 인사: 상태(state)를 싣지 않는다
const hello = async (p: Helped, more: Record<string, unknown> = {}) => (await (await poll(post("/api/helper/poll", { model: "claude:sonnet", version: "0.6.3", wait: false, ...more }, p.bearer))).json()).job;
const report = (p: Helped, id: string, event: Record<string, unknown>) => reportJob(post(`/api/helper/jobs/${id}`, { events: [event] }, p.bearer), params(id));
const status = async (p: Helped) => (await statusRoute(get("/api/helper/status", cookie(p.token)))).json();
const say = async (p: Helped, body: Record<string, unknown>) => { const r = await chat(post("/api/helper/chat", { projectId: p.projectId, ...body }, cookie(p.token))); return { status: r.status, body: await r.json() }; };
const choose = (p: Helped, choice: string) => aiPath(post("/api/me/ai-path", { path: choice }, cookie(p.token)));
const events = async (p: Helped, id: string) => (await (await readJob(get(`/api/helper/jobs/${id}?from=0`, cookie(p.token)), params(id))).json()).events as Array<Record<string, any>>;
const messages = async (p: Helped) => (await p.inVault(() => getProject(p.projectId)))!.messages;
/** 말 한마디를 연결 앱이 가져가 실패로 끝낸다 */
async function failOnHelper(p: Helped, text: string, code = "claude_failed", message = REAL) {
  await hello(p);
  const sent = await say(p, { text });
  const job = await hello(p);
  expect(job.id).toBe(sent.body.jobId);
  await report(p, job.id, { type: "error", code, message });
  return job.id as string;
}

describe("실패의 까닭 읽기", () => {
  it("옛 연결 앱의 로그인 만료 문구를 로그인 필요로 읽고, 쉬운 말로 바꾼다", () => {
    expect(readHelperError("claude_failed", REAL)).toEqual({ code: "claude_signed_out", message: CLAUDE_LOGIN_TEXT });
    for (const said of ["Failed to authenticate. API Error: 401 Invalid authentication credentials", "OAuth token has expired", "Not logged in · Please run /login"]) expect(readHelperError("claude_failed", `Claude Code가 답을 끝내지 못했어요 (${said}).`).code).toBe("claude_signed_out");
    expect(readHelperError("claude_signed_out", "아무 말").code).toBe("claude_signed_out");
    expect(CLAUDE_LOGIN_TEXT).not.toMatch(/[A-Za-z]{8,}/);
  });
  it("사용 한도와 과부하는 로그인이 아니고, 다른 실패는 그대로 둔다", () => {
    for (const said of ["You've hit your session limit · resets 3pm", "Claude AI usage limit reached", "API Error: 529 Overloaded", "429 rate_limit_error"]) expect(readHelperError("claude_failed", `Claude Code가 답을 끝내지 못했어요 (${said}).`).code).toBe("claude_usage");
    expect(readHelperError("claude_failed", "Claude Code가 답을 끝내지 못했어요 (You've hit your limit · resets 3pm).").message).toContain("resets 3pm");
    expect(readHelperError("claude_usage", "Claude 구독의 사용 한도에 닿았어요.").code).toBe("claude_usage");
    for (const [code, message] of [["claude_failed", "Claude Code가 답을 끝내지 못했어요 (종료 코드 1)."], ["claude_timeout", "너무 오래 걸려 멈췄어요."], ["claude_failed", "Claude Code가 답을 끝내지 못했어요 (request timed out: time limit)."]]) expect(readHelperError(code, message)).toEqual({ code, message });
  });
});

describe("서버가 로그인 상태를 기억한다", () => {
  const device = (id: string, startedAt = Date.now()) => ({ id, startedAt, label: "Windows x64" });
  async function fail(user: string, id: string, code = "claude_failed", message = REAL) {
    enqueueJob({ userId: user, projectId: null, channel: "main", text: "말" });
    const job = (await claimJob(user, 0, id))!;
    pushJobEvent(job.id, user, { type: "error", code, message });
  }
  it("로그인 실패면 login. 같은 연결 앱의 인사로는 풀리지 않고, 답이 나오거나 ok를 알리면 풀린다", async () => {
    const one = device("device-one");
    touchHelper("u", { model: "m" }, one); await fail("u", one.id);
    expect(helperSeen("u").state).toBe("login");
    touchHelper("u", { model: "m" }, one);
    expect(helperSeen("u").state).toBe("login");
    enqueueJob({ userId: "u", projectId: null, channel: "main", text: "말" });
    const job = (await claimJob("u", 0, one.id))!;
    pushJobEvent(job.id, "u", { type: "done", text: "답" });
    expect(helperSeen("u").state).toBe("ok");
    await fail("u", one.id); expect(helperSeen("u").state).toBe("login");
    touchHelper("u", { state: "ok" }, one);
    expect(helperSeen("u").state).toBe("ok");
  });
  it("연결 앱을 새로 켜면 풀린다 (이름표가 새것이거나, 이름표 없는 옛 앱이 끊겼다가 돌아왔을 때)", async () => {
    touchHelper("u", { model: "m" }, device("device-one", 1000)); await fail("u", "device-one");
    touchHelper("u", { model: "m" }, device("device-two", 2000));
    expect(helperSeen("u").state).toBeNull();
    vi.useFakeTimers({ now: Date.now(), toFake: ["Date"] });
    const legacy = { id: "legacy", startedAt: 0, label: null };
    touchHelper("v", { model: "m" }, legacy); await fail("v", "legacy");
    touchHelper("v", { model: "m" }, legacy); expect(helperSeen("v").state).toBe("login");
    vi.setSystemTime(Date.now() + ONLINE_WINDOW_MS + 1000);
    touchHelper("v", { model: "m" }, legacy); expect(helperSeen("v").state).toBeNull();
  });
  it("한도 실패와 웹 안의 AI의 성공·실패는 연결 앱의 상태를 바꾸지 않는다", async () => {
    const one = device("device-one");
    touchHelper("u", { model: "m" }, one);
    await fail("u", one.id, "claude_usage", "Claude 구독의 사용 한도에 닿았어요."); expect(helperSeen("u").state).toBeNull();
    await fail("u", one.id);
    const server = openServerJob({ userId: "u", projectId: null, channel: "main", text: "말" });
    pushJobEvent(server.id, "u", { type: "done", text: "답" });
    expect(helperSeen("u").state).toBe("login");
  });
});

describe("길 고르기", () => {
  it("달그락 AI를 고르면 연결 앱이 켜져 있어도 server, 돌아가면 고르기 전의 길", () => {
    for (const before of ["web", "own", undefined] as const) {
      const user: { webAi: boolean; aiPath?: "web" | "own"; webFirst?: boolean } = { webAi: true, ...(before ? { aiPath: before } : {}) };
      const was = [pathFor(user, true), pathFor(user, false)];
      choosePath(user, "server");
      expect([pathFor(user, true), pathFor(user, false), prefersWeb(user)]).toEqual(["server", "server", true]);
      choosePath(user, "mine");
      expect([pathFor(user, true), pathFor(user, false)]).toEqual(was);
      expect(user).toEqual({ webAi: true, ...(before ? { aiPath: before } : {}) });
    }
    const user = { webAi: true, webFirst: true, aiPath: "web" as const };
    choosePath(user as never, "own"); expect(pathFor(user, true)).toBe("helper"); expect(pathFor(user, false)).toBe("own");
  });
  it("운영자가 막은 계정은 고른 적이 있어도 server가 아니다", () => {
    expect(pathFor({ webAi: false, webFirst: true }, true)).toBe("helper");
    expect(pathFor({ webAi: false, webFirst: true }, false)).toBe("own");
  });
  it("단추 곁의 한 줄: 값과 잔액에서 빠진다는 것. 막힌 계정이면 없고, 모자라면 못 누른다", () => {
    const estimate = { turn: { minKrw: 100, maxKrw: 300, minUsd: 0.05, startKrw: 100, wait: "1분" } };
    const ai = { allowed: true, chosen: true, balanceUsd: 1, balanceKrw: 1400, estimate };
    expect(takeOverLine(ai, "turn")).toEqual({ line: "잔액에서 빠져요 · 약 100원~300원 · 잔액 약 1,400원", short: false });
    expect(takeOverLine({ ...ai, balanceUsd: 0.01, balanceKrw: 14 }, "turn")!.short).toBe(true);
    // '내 AI만'으로 쓰던 계정은 시작 한도가 아직 안 들어가 있을 수 있다: 화면이 막지 않고 서버가 본다
    expect(takeOverLine({ ...ai, chosen: false, balanceUsd: 0, balanceKrw: 0 }, "turn")).toEqual({ line: "잔액에서 빠져요 · 약 100원~300원", short: false });
    expect(takeOverLine({ ...ai, allowed: false }, "turn")).toBeNull();
    expect(takeOverLine(null, "turn")).toBeNull();
    expect(turnKindFor(null, "main")).toBe("turn"); expect(turnKindFor(null, "main", true)).toBe("design");
  });
});

describe("실패 → 달그락 AI로 받기 → 돌아오기", () => {
  it("스스로 넘기지 않고, 누르면 같은 말이 한 번만 기록된 채 답이 오고, 다음 말도 달그락 AI다", async () => {
    const p = await person("밖에 있는 사람");
    const id = await failOnHelper(p, "뚜껑을 열면 켜지게 해 줘");
    expect((await events(p, id)).at(-1)).toEqual({ type: "error", code: "claude_signed_out", message: CLAUDE_LOGIN_TEXT });
    // 실패했다고 돈이 드는 길로 넘어가지 않는다
    expect(await status(p)).toMatchObject({ online: true, link: "login", path: "helper", webAi: { allowed: true, first: false } });
    expect((await messages(p)).filter((m) => m.text === "뚜껑을 열면 켜지게 해 줘")).toHaveLength(1);

    expect((await choose(p, "server")).status).toBe(200);
    expect(await status(p)).toMatchObject({ online: true, link: "login", path: "server", webAi: { first: true } });
    const again = await say(p, { text: "뚜껑을 열면 켜지게 해 줘", retry: true });
    expect(again.body.path).toBe("server");
    await serverTurnDone(again.body.jobId);
    expect((await events(p, again.body.jobId)).at(-1)!.type).toBe("done");
    const log = await messages(p);
    expect(log.filter((m) => m.role === "user" && m.text === "뚜껑을 열면 켜지게 해 줘")).toHaveLength(1);
    expect(log.at(-1)!.role).toBe("assistant");
    expect(log.at(-2)!.text).toBe("뚜껑을 열면 켜지게 해 줘");
    // 연결 앱에는 아무 일도 가지 않았다
    expect(await hello(p)).toBeNull();

    const next = await say(p, { text: "배터리는 어디에 둬?" });
    expect(next.body.path).toBe("server");
    await serverTurnDone(next.body.jobId);
    expect((await status(p)).link).toBe("login");
    // 조에게 묻는 것과 요금 화면도 같은 길을 본다
    expect((await (await joGet(get(`/api/projects/${p.projectId}/jo`, cookie(p.token)), params(p.projectId))).json()).own).toBeUndefined();
    expect((await planView(p.userId))!.path).toBe("web");

    expect((await choose(p, "mine")).status).toBe(200);
    expect(await status(p)).toMatchObject({ path: "helper", webAi: { first: false } });
    expect((await accountById(p.userId))!.webFirst).toBeUndefined();
    const back = await say(p, { text: "이제 내 AI로" });
    const job = await hello(p);
    expect(job.id).toBe(back.body.jobId);
    await report(p, job.id, { type: "done", text: "네, 다시 왔어요." });
    expect((await status(p)).link).toBe("connected");
  });
  it("사용 한도로 실패하면 연결 표시는 그대로고, 달그락 AI로는 받을 수 있다", async () => {
    const p = await person("한도에 닿은 사람");
    const id = await failOnHelper(p, "색을 바꿔 줘", "claude_usage", "Claude 구독의 사용 한도에 닿았어요.");
    expect((await events(p, id)).at(-1)!.code).toBe("claude_usage");
    expect((await status(p)).link).toBe("connected");
    await choose(p, "server");
    const again = await say(p, { text: "색을 바꿔 줘", retry: true });
    expect(again.body.path).toBe("server");
    await serverTurnDone(again.body.jobId);
  });
  it("웹 AI가 막힌 계정: 고를 수 없고, 고른 뒤에 막혀도 연결 앱으로 간다", async () => {
    const p = await person("막힌 사람", false);
    await failOnHelper(p, "안녕");
    expect((await status(p)).webAi.allowed).toBe(false);
    expect((await choose(p, "server")).status).toBe(403);
    expect((await status(p)).path).toBe("helper");
    const q = await person("나중에 막힌 사람");
    await choose(q, "server"); await updateUser(q.userId, { webAi: false }); await hello(q);
    expect(await status(q)).toMatchObject({ path: "helper", webAi: { allowed: false, first: false } });
    expect((await say(q, { text: "안녕" })).body.path).toBeUndefined();
  });
  it("요금 화면에서 내 AI를 고르면 달그락 AI 고르기도 풀린다", async () => {
    const p = await person("요금 화면"); await hello(p); await choose(p, "server");
    expect((await planRoute(post("/api/me/plan", { action: "path", path: "own" }, cookie(p.token)))).status).toBe(200);
    expect((await status(p)).path).toBe("helper");
  });
});

describe("연결 앱의 다른 일", () => {
  async function withAuto(name: string) {
    const p = await person(name);
    await p.inVault(() => mutateProject(p.projectId, (project) => {
      project.workflow = { ...project.workflow!, activeAgents: ["hw", "me"] };
      project.board = { ...upsertCards(emptyBoard(), [{ id: "circuit", title: "1단계 회로", detail: "값 읽기", owner: "hw" }], ["hw", "me"], "chief"), auto: { on: true } };
    }));
    return p;
  }
  const autos = async (p: Helped) => (await messages(p)).filter((m) => m.auto).length;
  it("자동 진행은 로그인이 끝난 연결 앱에 일을 넣지 않고, 연결 앱을 다시 켜면 이어진다", async () => {
    const p = await withAuto("자동 진행 로그인");
    const device = { id: "device-one", startedAt: 1000 };
    const first = await hello(p, { device });
    expect(first.text).toContain("[대장의 작업 지시]");
    await report(p, first.id, { type: "error", code: "claude_failed", message: REAL });
    for (let i = 0; i < 3; i++) expect(await hello(p, { device })).toBeNull();
    expect(await autos(p)).toBe(1);
    const back = await hello(p, { device: { id: "device-two", startedAt: 2000 } });
    expect(back.text).toContain("[대장의 작업 지시]");
  });
  it("달그락 AI를 고른 동안 자동 진행은 쉰다: 연결 앱에도, 잔액이 드는 길로도 가지 않는다", async () => {
    const p = await withAuto("자동 진행 쉼");
    await choose(p, "server");
    const before = (await accountById(p.userId))!.credit?.lines.length;
    expect(await hello(p)).toBeNull();
    expect((await boardPost(post(`/api/projects/${p.projectId}/board`, { action: "auto", on: true }, cookie(p.token)), params(p.projectId))).status).toBe(200);
    expect(await p.inVault(() => dispatchForUser(p.userId))).toBeNull();
    expect(await autos(p)).toBe(0);
    expect((await accountById(p.userId))!.credit?.lines.length).toBe(before);
    expect(boardOf((await p.inVault(() => getProject(p.projectId)))!).auto!.on).toBe(true);
    await choose(p, "mine");
    expect((await hello(p)).text).toContain("[대장의 작업 지시]");
  });
  it("펌웨어 만들기와 그림으로 외형 만들기는 달그락 AI를 골랐어도 연결 앱이 한다", async () => {
    const p = await person("컴파일"); await approveCircuit(p);
    await failOnHelper(p, "안녕"); await choose(p, "server");
    await hello(p, { shape3d: { state: "ready", gpu: { name: "RTX", vramMb: 12000 } } });
    const sent = await (await compile(post("/api/helper/compile", { projectId: p.projectId }, cookie(p.token)))).json();
    expect(sent.by).toBe("helper");
    expect((await (await compileNext(post("/api/helper/compile/next", { wait: false }, p.bearer))).json()).job.id).toBe(sent.jobId);
    const helper = helperStatus(p.userId);
    expect(shape3dAdvice(helper.online, helper.shape3d)).toEqual(shape3dAdvice(true, { state: "ready", gpu: { name: "RTX", vramMb: 12000 } }));
  });
});
