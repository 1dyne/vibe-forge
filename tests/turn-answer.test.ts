import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { POST as chat } from "../apps/web/app/api/helper/chat/route";
import { GET as readJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { GET as joGet, POST as joPost } from "../apps/web/app/api/projects/[id]/jo/route";
import { resetHelperRelay } from "../apps/web/lib/helper-relay";
import { dropUnanswered, joHistory, type JoState } from "../apps/web/lib/jo-chat";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { userSessionValue } from "../apps/web/lib/session";
import { createUser } from "../apps/web/lib/users";
import { balanceOf, ensureStartCredit } from "../apps/web/lib/web-ai/credit";
import { joLimits, joTurnDone } from "../apps/web/lib/web-ai/jo-turn";
import { WRAP_NOTE, runToolLoop, type TurnLimits } from "../apps/web/lib/web-ai/loop";
import { scriptedModel } from "../apps/web/lib/web-ai/model";
import { costUsd } from "../apps/web/lib/web-ai/pricing";
import { NO_ANSWER_FREE, WRAPPED_NOTE, serverTurnDone, setWebAiModelFactory, turnAnswered } from "../apps/web/lib/web-ai/server-turn";
import { resetSpendMemory, spendSummary } from "../apps/web/lib/web-ai/spend-guard";

// 돈을 냈는데 답이 없는 턴을 만들지 않는다 (2026-12 사용자 테스트 r2C).
// - 대장: 842원을 내고 "이번 답에 쓸 수 있는 비용만큼 썼어요, 이어서 할까요?"만 받았다.
// - 조: "답을 만들다가 멈췄어요"인데 39원·51원이 빠졌고, 밀린 답이 네 번째 물음에 한꺼번에 왔다.
// 규칙: 상한에 가까워지면 도구를 멈추고 답을 쓴다(답 쓸 몫을 남겨 둔다). 그래도 답이 없으면 사람에게 받지 않고 운영자가 낸다.

const ORIGIN = "https://forge.example";
const PRICE = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 };
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-turn-answer-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_SPEND_FILE", path.join(folder, "spend.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-turn-answer-0123456789ab");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
  vi.stubEnv("WEB_AI_PRICE_INPUT_PER_M", String(PRICE.input));
  vi.stubEnv("WEB_AI_PRICE_OUTPUT_PER_M", String(PRICE.output));
  vi.stubEnv("WEB_AI_PRICE_CACHE_READ_PER_M", String(PRICE.cacheRead));
  vi.stubEnv("WEB_AI_PRICE_CACHE_WRITE_PER_M", String(PRICE.cacheWrite));
});
afterAll(async () => { setWebAiModelFactory(null); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); resetSpendMemory(); setWebAiModelFactory(null); });

const seed = async () => JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, unknown> }> };
let rpc = 0;
const mcp = async (token: string, name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`${ORIGIN}/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as { structuredContent?: Record<string, any> };
const cookie = (token: string) => ({ cookie: `dalgeurak_session=${userSessionValue(token)}` });
const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });
async function person(name: string) {
  const { user, token } = await createUser(name, true);
  const created = await mcp(token, "create_project", (await seed()).calls[0].args);
  await ensureStartCredit(user.id);
  return { user, userId: user.id, token, projectId: created.structuredContent!.id as string };
}
async function say(token: string, body: Record<string, unknown>) {
  const response = await chat(post("/api/helper/chat", body, cookie(token)));
  const sent = await response.json();
  if (!response.ok) return { status: response.status, sent, events: [] as any[] };
  await serverTurnDone(sent.jobId);
  const read = await (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${sent.jobId}?from=0`, { headers: cookie(token) }), { params: Promise.resolve({ id: sent.jobId }) })).json();
  return { status: response.status, sent, events: read.events as any[] };
}
const loopBase = (user: Awaited<ReturnType<typeof person>>["user"], limits: Partial<TurnLimits> = {}) => ({
  price: PRICE, system: [{ type: "text" as const, text: "지침" }], tools: [{ name: "list_projects", description: "프로젝트 목록", input_schema: { type: "object" as const, properties: {} } }],
  history: [], user: "물음", context: { user, dashboardUrl: `${ORIGIN}/` }, limits: { maxToolCalls: 16, maxUsd: 1, maxMs: 180_000, maxTokensPerCall: 8000, ...limits }, onDelta: () => {}, onStatus: () => {}
});
const TOOL = { tools: [{ name: "list_projects", input: {} }] };

describe("상한에 가까워지면 도구를 멈추고 답을 쓴다", () => {
  it("비용 상한: 답 쓸 몫을 남겨 두고, 마지막 호출은 도구 없이 답만 쓴다", async () => {
    const web = await person("비용 상한");
    // 도구만 부르는 호출 하나가 0.04달러. 상한 0.5달러: 예전에는 상한까지 도구만 부르고 답 없이 멈췄다
    const model = scriptedModel([(request) => request.noTools ? { text: "지금 하실 일은 로드셀 바꿔 달기예요.", usage: { input: 0, output: 500 } } : { ...TOOL, usage: { input: 0, output: 4000 } }]);
    const result = await runToolLoop({ ...loopBase(web.user, { maxUsd: 0.5 }), model });
    expect(result.stopped).toBe("budget");
    expect(result.wrapped).toBe(true);
    expect(result.finalText).toBe("지금 하실 일은 로드셀 바꿔 달기예요.");
    // 마지막 호출만 도구를 못 부른다. 그 호출에 서버의 알림이 붙어 간다
    expect(model.calls.at(-1)!.noTools).toBe(true);
    expect(model.calls.slice(0, -1).every((c) => !c.noTools)).toBe(true);
    const last = model.calls.at(-1)!.messages.at(-1)!.content as Array<{ type: string; text?: string }>;
    expect(last.at(-1)!.text).toBe(WRAP_NOTE);
    expect(WRAP_NOTE).toContain("물은 것의 답을 먼저");
    // 답을 쓰고도 상한 안이다
    expect(result.usd).toBeLessThanOrEqual(0.5);
    expect(result.toolCalls.length).toBeLessThan(13);
    expect(result.toolCalls.length).toBeGreaterThan(8);
  });

  it("도구 수 상한과 시간 상한에서도 답을 쓴다", async () => {
    const web = await person("도구 시간");
    const answer = (request: { noTools?: boolean }) => request.noTools ? { text: "여기까지 확인했어요." } : TOOL;
    const byTools = await runToolLoop({ ...loopBase(web.user, { maxToolCalls: 2 }), model: scriptedModel([answer]) });
    expect(byTools).toMatchObject({ stopped: "tools", wrapped: true, finalText: "여기까지 확인했어요." });
    expect(byTools.toolCalls).toHaveLength(2);
    let clock = 0;
    const byTime = await runToolLoop({ ...loopBase(web.user, { maxMs: 1000 }), model: scriptedModel([answer]), now: () => (clock += 600) });
    expect(byTime).toMatchObject({ stopped: "time", wrapped: true, finalText: "여기까지 확인했어요." });
  });

  it("마지막 호출도 답을 못 쓰면 답 없는 턴이다 (finalText가 비어 있다)", async () => {
    const web = await person("빈 답");
    const result = await runToolLoop({ ...loopBase(web.user, { maxToolCalls: 1 }), model: scriptedModel([(request) => request.noTools ? { text: "" } : TOOL]) });
    expect(result.stopped).toBe("tools");
    expect(result.wrapped).toBeUndefined();
    expect(result.finalText).toBe("");
    expect(turnAnswered(result)).toBe(false);
    expect(turnAnswered({ ...result, finalText: "네" })).toBe(true);
    expect(turnAnswered({ ...result, finalText: "네", error: new Error("x") })).toBe(false);
    // 설계 받기 턴은 저장된 것이 있으면 답이 있는 턴이다(끝말은 서버가 쓴다)
    expect(turnAnswered({ ...result, finalText: "" }, true)).toBe(true);
    expect(turnAnswered({ ...result, finalText: "", toolCalls: [{ name: "x", ok: false }] }, true)).toBe(false);
  });
});

describe("답이 없는 턴은 사람에게 받지 않는다", () => {
  it("대장: 상한에서 답을 쓰면 그 답과 금액이 가고, '이어서 할까요?'만 남기지 않는다", async () => {
    vi.stubEnv("WEB_AI_MAX_TOOL_CALLS", "2");
    const web = await person("답 있는 상한");
    const before = (await balanceOf(web.userId)).balanceUsd;
    setWebAiModelFactory(() => scriptedModel([(request) => request.noTools ? { text: "코드는 아직 못 올려요. 지금 하실 일은 로드셀 바꿔 달기예요.", usage: { input: 0, output: 300 } } : { tools: [{ name: "get_project", input: { projectId: web.projectId } }], usage: { input: 0, output: 1000 } }]));
    const { events } = await say(web.token, { projectId: web.projectId, text: "지금 할 일을 하나만 알려 주세요", channel: "main" });
    vi.stubEnv("WEB_AI_MAX_TOOL_CALLS", "");
    const done = events.find((e) => e.type === "done").text as string;
    expect(done).toContain("지금 하실 일은 로드셀 바꿔 달기예요.");
    expect(done).toContain(WRAPPED_NOTE);
    expect(done).not.toContain("이어서 할까요");
    const usage = events.find((e) => e.type === "usage");
    expect(usage.usd).toBeCloseTo(costUsd(PRICE, { input: 0, output: 2300, cacheRead: 0, cacheWrite: 0 }), 6);
    expect((await balanceOf(web.userId)).balanceUsd).toBeCloseTo(before - usage.usd, 6);
  });

  it("대장: 답을 끝내 못 쓰면 0원이고, 그 비용은 운영 화면의 '답 없는 턴'에 남는다", async () => {
    vi.stubEnv("WEB_AI_MAX_TOOL_CALLS", "2");
    const web = await person("답 없는 상한");
    const before = (await balanceOf(web.userId)).balanceUsd;
    const spentBefore = await spendSummary();
    setWebAiModelFactory(() => scriptedModel([(request) => request.noTools ? { text: "", usage: { input: 0, output: 100 } } : { tools: [{ name: "get_project", input: { projectId: web.projectId } }], usage: { input: 0, output: 1000 } }]));
    const { events } = await say(web.token, { projectId: web.projectId, text: "지금 할 일을 하나만 알려 주세요", channel: "main" });
    vi.stubEnv("WEB_AI_MAX_TOOL_CALLS", "");
    expect(events.find((e) => e.type === "usage").usd).toBe(0);
    expect(events.find((e) => e.type === "done").text).toContain(NO_ANSWER_FREE);
    expect((await balanceOf(web.userId)).balanceUsd).toBeCloseTo(before, 6);
    const spent = await spendSummary();
    const cost = costUsd(PRICE, { input: 0, output: 2100, cacheRead: 0, cacheWrite: 0 });
    expect(spent.absorbedToday - spentBefore.absorbedToday).toBeCloseTo(cost, 6);
    expect(spent.today - spentBefore.today).toBeCloseTo(cost, 6);
    expect(spent.alerts.some((a: { kind: string; detail: string }) => a.kind === "no_answer" && a.detail.includes("답 없이 끝난 턴"))).toBe(true);
  });
});

describe("조", () => {
  const joOf = async (web: Awaited<ReturnType<typeof person>>) => (await (await joGet(new NextRequest(`${ORIGIN}/api/projects/${web.projectId}/jo`, { headers: cookie(web.token) }), { params: Promise.resolve({ id: web.projectId }) })).json()) as { jo: JoState; usdKrw: number };
  const ask = async (web: Awaited<ReturnType<typeof person>>, text: string) => {
    const r = await joPost(post(`/api/projects/${web.projectId}/jo`, { action: "ask", text }, cookie(web.token)), { params: Promise.resolve({ id: web.projectId }) });
    const body = await r.json();
    if (body.jobId) await joTurnDone(body.jobId);
    const events = body.jobId ? (await (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${body.jobId}?from=0`, { headers: cookie(web.token) }), { params: Promise.resolve({ id: body.jobId }) })).json()).events as any[] : [];
    return { status: r.status, body, events };
  };

  it("'배운 것 적기'를 먼저 불러도 답이 온다: 조의 상한은 두 번째 호출까지 담는다", async () => {
    const web = await person("조 답");
    // 실제 테스트의 값: 조의 한 호출이 0.028~0.036달러였다. 상한이 0.05달러일 때는 두 번째 호출의 어림이 상한을 넘어 답 없이 끝났다.
    expect(joLimits().maxUsd).toBeGreaterThanOrEqual(0.12);
    const callUse = { input: 0, output: 2800 }; // 0.028달러
    setWebAiModelFactory(() => scriptedModel([{ tools: [{ name: "jo_note_learned", input: { projectId: web.projectId, title: "보정", text: "빈 저울에서 0을 잡고 아는 무게로 비율을 구하는 일이에요." } }], usage: callUse }, { text: "보정은 빈 저울을 0으로 맞추고, 무게를 아는 물건으로 숫자를 그램에 맞추는 일이에요.", usage: callUse }]));
    const before = (await balanceOf(web.userId)).balanceUsd;
    const { events } = await ask(web, "보정이 뭐예요?");
    expect(events.find((e) => e.type === "done").text).toContain("보정은 빈 저울을");
    const state = await joOf(web);
    const answer = state.jo.messages.at(-1)!;
    expect(answer.role).toBe("jo");
    // 답마다 낸 금액이 남는다(화면의 "이번 답 약 N원")
    expect(answer.usd).toBeCloseTo(0.056, 6);
    expect((await balanceOf(web.userId)).balanceUsd).toBeCloseTo(before - 0.056, 6);
    expect(state.usdKrw).toBeGreaterThan(0);
  });

  it("답이 없으면 0원이고, 답 없는 물음은 기록에 남지 않아 다음 물음에 밀린 답이 오지 않는다", async () => {
    const web = await person("조 실패");
    const before = (await balanceOf(web.userId)).balanceUsd;
    setWebAiModelFactory(() => scriptedModel([{ fail: "overloaded" }]));
    const failed = await ask(web, "보정이 뭐예요?");
    expect(failed.events.at(-1)).toMatchObject({ type: "error" });
    expect(failed.events.at(-1).message).toContain(NO_ANSWER_FREE);
    expect((await joOf(web)).jo.messages).toHaveLength(0);
    // 도구만 부르다 끝난 턴(마지막 호출도 빈 답)도 받지 않는다
    setWebAiModelFactory(() => scriptedModel([(request) => request.noTools ? { text: "", usage: { input: 0, output: 100 } } : { tools: [{ name: "code_search", input: { projectId: web.projectId, query: "tare" } }], usage: { input: 0, output: 1000 } }]));
    const empty = await ask(web, "지금까지 뭐가 됐고 뭐가 남았어요?");
    expect(empty.events.find((e) => e.type === "usage").usd).toBe(0);
    expect((await balanceOf(web.userId)).balanceUsd).toBeCloseTo(before, 6);
    expect((await joOf(web)).jo.messages).toHaveLength(0);
    // 다음 물음은 그 물음 하나만 간다
    const model = scriptedModel([{ text: "v1을 적어 두었고 지금은 v2를 만들고 있어요." }]);
    setWebAiModelFactory(() => model);
    await ask(web, "지금까지 한 일이 뭐예요?");
    expect(model.calls[0].messages.filter((m) => m.role === "user")).toHaveLength(1);
    expect(JSON.stringify(model.calls[0].messages)).not.toContain("보정이 뭐예요");
  });

  it("예전 기록에 답 없는 물음이 남아 있어도 지난 대화로 보내지 않는다", () => {
    const m = (role: "user" | "jo", text: string) => ({ id: text, role, text, at: "2026-12-25T00:00:00Z" });
    const state: JoState = { messages: [m("user", "HX711이 뭐예요?"), m("jo", "앰프 칩이에요."), m("user", "보정이 뭐예요?"), m("user", "뭐가 남았어요?")], learned: [] };
    expect(joHistory(state).map((x) => x.text)).toEqual(["HX711이 뭐예요?", "앰프 칩이에요."]);
    expect(dropUnanswered(state).messages.map((x) => x.text)).toEqual(["HX711이 뭐예요?", "앰프 칩이에요."]);
  });
});
