import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { POST as chat } from "../apps/web/app/api/helper/chat/route";
import { GET as readJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { splitLinks } from "../apps/web/app/message-text";
import { resetHelperRelay } from "../apps/web/lib/helper-relay";
import { getProject } from "../apps/web/lib/local-project-store";
import { MAX_PHOTOS, MAX_PHOTO_CHARS, checkPhotos, photoProblemText, planPhotos } from "../apps/web/lib/photo-rules";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { userSessionValue } from "../apps/web/lib/session";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { balanceOf, ensureStartCredit } from "../apps/web/lib/web-ai/credit";
import { effortForTurn, turnWeight } from "../apps/web/lib/web-ai/effort";
import { WEB_LIMIT_NOTE, designSearchesLeft, runToolLoop, shopNowNote, withCacheMark } from "../apps/web/lib/web-ai/loop";
import { fakeCitedText, fakeWebFetch, fakeWebSearch, scriptedModel, useOf } from "../apps/web/lib/web-ai/model";
import { addUse, costUsd, priceFor } from "../apps/web/lib/web-ai/pricing";
import { rulesText, systemBlocks, toolList, volatileNote } from "../apps/web/lib/web-ai/prompt";
import { serverTurnDone, turnSteps, setWebAiModelFactory, userContent } from "../apps/web/lib/web-ai/server-turn";
import { resetSpendMemory, spendSummary } from "../apps/web/lib/web-ai/spend-guard";
import { clipKeepingSources, searchKind, sourcesText, webReserveUsd, webStatus, webToolsFor } from "../apps/web/lib/web-ai/web-tools";

// 웹 안의 AI가 웹을 읽는 길(웹 검색·링크 읽기), 그 비용, 진행 표시와 출처, 사진, 깊이.
// 모델 자리는 scriptedModel로 흉내 낸다. 실제 API는 부르지 않는다.
const ORIGIN = "https://forge.example";
let folder: string;
// 1M 토큰당 입력 2달러, 출력 10달러, 캐시 읽기 0.1, 캐시 쓰기 2.5. 웹 검색은 기본값(1,000번에 10달러)
const PRICE = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5, webSearchPer1k: 10 };
const PNG = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==";
const SHEET = "https://example-parts.com/datasheets/hx711.pdf";
const README = "https://github.com/example/scale-project";

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-web-ai-web-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("FORGE_TEST_SPEND_FILE", path.join(folder, "spend.json"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-web-ai-web-0123456789abc");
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
  return { user, userId: user.id, token, projectId: created.structuredContent!.id as string };
}
const load = (p: { token: string; userId: string; projectId: string }) => withVault(vaultFor(p.token, p.userId), () => getProject(p.projectId));
async function say(token: string, body: Record<string, unknown>) {
  const response = await chat(post("/api/helper/chat", body, cookie(token)));
  const sent = await response.json();
  if (!response.ok) return { status: response.status, sent, events: [] as any[] };
  await serverTurnDone(sent.jobId);
  const read = await (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${sent.jobId}?from=0`, { headers: cookie(token) }), { params: Promise.resolve({ id: sent.jobId }) })).json();
  return { status: response.status, sent, events: read.events as any[] };
}

const WEB = webToolsFor("claude-opus-5-5", PRICE);
async function loopBase(name: string) {
  const { user } = await createUser(name, true);
  const statuses: string[] = [];
  const deltas: string[] = [];
  return { statuses, deltas, base: { price: PRICE, system: [{ type: "text" as const, text: "x" }], tools: toolList(), history: [], user: "HX711 핀 배치를 확인해 주세요", context: { user, dashboardUrl: `${ORIGIN}/` }, web: WEB, limits: { maxToolCalls: 16, maxUsd: 5, maxMs: 60_000, maxTokensPerCall: 4000 }, onDelta: (t: string) => { deltas.push(t); }, onStatus: (t: string) => { statuses.push(t); } } };
}

describe("웹 도구 설정 (스펙 1)", () => {
  it("기본은 켜져 있고, Anthropic 서버 도구 두 가지에 턴당 횟수 상한이 붙는다", () => {
    expect(WEB.tools).toEqual([
      { type: "web_search_20260318", name: "web_search", max_uses: 5 },
      { type: "web_fetch_20260318", name: "web_fetch", max_uses: 3, max_content_tokens: 8000, citations: { enabled: true } }
    ]);
    expect([WEB.maxSearches, WEB.maxFetches]).toEqual([5, 3]);
  });

  it("환경 변수로 끄고, 횟수를 바꾸고, 0이면 그 도구만 뺀다", () => {
    vi.stubEnv("WEB_AI_WEB_TOOLS", "off");
    expect(webToolsFor("claude-opus-5-5", PRICE).tools).toEqual([]);
    vi.stubEnv("WEB_AI_WEB_TOOLS", "");
    vi.stubEnv("WEB_AI_MAX_WEB_SEARCHES", "2");
    vi.stubEnv("WEB_AI_MAX_WEB_FETCHES", "0");
    const only = webToolsFor("claude-opus-5-5", PRICE);
    expect(only.tools).toEqual([{ type: "web_search_20260318", name: "web_search", max_uses: 2 }]);
    vi.stubEnv("WEB_AI_MAX_WEB_SEARCHES", "");
    vi.stubEnv("WEB_AI_MAX_WEB_FETCHES", "");
  });

  it("웹 검색의 값을 모르면 검색은 켜지 않는다 (링크 읽기는 토큰 값만 들어 남는다)", () => {
    expect(priceFor("claude-opus-5-5")!.webSearchPer1k).toBe(10);
    vi.stubEnv("WEB_AI_PRICE_WEB_SEARCH_PER_1K", "모름");
    const price = priceFor("claude-opus-5-5")!;
    expect(price.webSearchPer1k).toBeNull();
    expect(webToolsFor("claude-opus-5-5", price).tools.map((t) => t.name)).toEqual(["web_fetch"]);
    vi.stubEnv("WEB_AI_PRICE_WEB_SEARCH_PER_1K", "12");
    expect(priceFor("claude-opus-5-5")!.webSearchPer1k).toBe(12);
    vi.stubEnv("WEB_AI_PRICE_WEB_SEARCH_PER_1K", "");
  });

  it("4.6보다 옛 모델에는 기본형 도구 이름을 쓴다", () => {
    expect(webToolsFor("claude-haiku-4-5", PRICE).tools.map((t) => t.type)).toEqual(["web_search_20250305", "web_fetch_20250910"]);
    expect(webToolsFor("claude-sonnet-4-6", PRICE).tools.map((t) => t.type)).toEqual(["web_search_20260318", "web_fetch_20260318"]);
  });

  it("서버가 답하는 턴은 모델에 웹 도구를 달그락 도구와 함께 넘긴다", async () => {
    const web = await person("웹 도구");
    const model = scriptedModel([{ text: "네, 확인해 볼게요." }]);
    setWebAiModelFactory(() => model);
    await say(web.token, { projectId: web.projectId, text: "안녕하세요", channel: "main" });
    expect(model.calls[0].serverTools?.map((t) => t.name)).toEqual(["web_search", "web_fetch"]);
    expect(model.calls[0].tools.some((t) => t.name === "record_part_source")).toBe(true);
    expect(model.calls[0].system[0].text).toContain("web_fetch");
    expect(model.calls[0].system[1].text).toMatch(/오늘 날짜는 \d{4}-\d{2}-\d{2}/);
  });
});

describe("도구 고리 · 서버 도구 블록과 pause_turn (스펙 2)", () => {
  it("pause_turn이면 응답을 그대로 assistant로 붙이고, 사용자 말 없이 다시 부른다 (컨테이너 ID도 이어 준다)", async () => {
    const { base } = await loopBase("쉼");
    const thinking = { type: "thinking", thinking: "", signature: "sig-1" };
    const paused = [thinking, ...fakeWebSearch("HX711 datasheet pinout", [{ url: SHEET, title: "HX711 datasheet" }])];
    const model = scriptedModel([
      { content: paused, stopReason: "pause_turn", container: "container_abc", usage: { input: 900, output: 50, webSearches: 1 } },
      { content: [fakeCitedText("HX711의 DT는 데이터, SCK는 클록이에요.", SHEET, "HX711 datasheet")], usage: { input: 1200, output: 80 } }
    ]);
    const result = await runToolLoop({ ...base, model });
    expect(result.stopped).toBeNull();
    expect(result.rounds).toBe(2);
    const second = model.calls[1];
    // 첫 요청의 메시지 + 멈춘 응답 하나. 사용자 말을 덧붙이지 않는다.
    expect(second.messages).toHaveLength(2);
    expect(second.messages[1].role).toBe("assistant");
    expect(second.messages[1].content).toEqual(paused);
    expect(second.container).toBe("container_abc");
    expect(model.calls[0].container).toBeUndefined();
    expect(result.text).toBe("HX711의 DT는 데이터, SCK는 클록이에요.");
    expect(result.web).toEqual({ searches: 1, fetches: 0 });
    expect(result.sources).toEqual([{ url: SHEET, title: "HX711 datasheet" }]);
  });

  it("달그락 도구 호출과 섞여 와도 블록을 고치지 않고 돌려보내고, 달그락 도구에만 결과를 붙인다", async () => {
    const { base } = await loopBase("섞임 고리");
    const blocks = [{ type: "thinking", thinking: "", signature: "sig-2" }, ...fakeWebFetch(README, "scale-project", "HX711 + ESP32"), { type: "text", text: "읽어 봤어요. 프로젝트를 확인할게요.", citations: null }];
    const model = scriptedModel([
      { content: blocks, tools: [{ name: "list_projects", input: {} }], usage: { input: 3000, output: 60, webFetches: 1 } },
      { text: "기록했어요." }
    ]);
    const result = await runToolLoop({ ...base, model });
    expect(result.toolCalls).toEqual([{ name: "list_projects", ok: true }]);
    const second = model.calls[1].messages;
    const assistant = second[1].content as any[];
    expect(assistant.slice(0, blocks.length)).toEqual(blocks);
    expect(assistant.at(-1).type).toBe("tool_use");
    const results = second[2].content as any[];
    expect(results.filter((b) => b.type === "tool_result")).toHaveLength(1);
    expect(results[0].tool_use_id).toBe(assistant.at(-1).id);
    // 캐시 표시는 사용자 쪽 블록에만 단다. 모델이 낸 블록은 그대로다.
    expect(JSON.stringify(assistant)).not.toContain("cache_control");
    expect(result.text).toBe("읽어 봤어요. 프로젝트를 확인할게요.\n\n기록했어요.");
    expect(result.sources).toEqual([{ url: README, title: "scale-project" }]);
  });

  it("웹 도구와 달그락 도구를 함께 불러 웹 도구가 아직 안 돌았으면, 알림을 글 블록으로 붙이지 않고 도구 결과 안에 넣는다 (붙이면 API가 400으로 거절한다)", async () => {
    const { base } = await loopBase("기다리는 검색");
    const open = { type: "server_tool_use", id: "srvtoolu_open_1", name: "code_execution", input: { code: "..." } };
    const model = scriptedModel([
      { content: [...fakeWebSearch("a", [{ url: SHEET, title: "t" }]), open], tools: [{ name: "list_projects", input: {} }], usage: { input: 100, output: 10, webSearches: 1 } },
      { content: [{ type: "code_execution_tool_result", tool_use_id: open.id, content: {} }], tools: [{ name: "list_projects", input: {} }], usage: { input: 100, output: 10 } },
      { text: "끝났어요.", usage: { input: 100, output: 10 } }
    ]);
    const result = await runToolLoop({ ...base, model, web: { ...WEB, maxSearches: 1, maxFetches: 1 } });
    expect(result.error).toBeUndefined();
    expect(result.finalText).toBe("끝났어요.");
    const sent = model.calls[1].messages.at(-1)!.content as any[];
    expect(sent.map((b) => b.type)).toEqual(["tool_result"]);
    expect(sent[0].content).toContain(WEB_LIMIT_NOTE);
  });

  it("아직 안 돈 웹 도구를 남긴 채 상한에 닿으면, 그 호출만 빼고 마지막 답을 쓰게 한다", async () => {
    const { base } = await loopBase("기다리는 검색 상한");
    const thinking = { type: "thinking", thinking: "", signature: "sig-3" };
    const model = scriptedModel([
      { content: [thinking, { type: "server_tool_use", id: "srvtoolu_open_2", name: "code_execution", input: { code: "..." } }], tools: [{ name: "list_projects", input: {} }], usage: { input: 100, output: 10 } },
      { text: "여기까지예요.", usage: { input: 100, output: 10 } }
    ]);
    const result = await runToolLoop({ ...base, model, limits: { ...base.limits, maxToolCalls: 1 } });
    expect(result.error).toBeUndefined();
    expect(result.stopped).toBe("tools");
    expect(result.finalText).toBe("여기까지예요.");
    expect((model.calls[1].messages[1].content as any[]).map((b) => b.type)).toEqual(["thinking", "tool_use"]);
  });

  it("캐시 표시는 마지막 사용자 메시지에 달고, 뒤에 붙은 assistant 블록은 건드리지 않는다", () => {
    const paused = fakeWebSearch("q", []);
    const marked = withCacheMark([{ role: "user", content: "질문" }, { role: "assistant", content: paused as any }]);
    expect((marked[0].content as any[])[0].cache_control).toEqual({ type: "ephemeral" });
    expect(marked[1].content).toEqual(paused);
  });

  it("실패한 검색(오류 객체)도 그대로 돌려보내고 출처에 넣지 않는다", async () => {
    const { base } = await loopBase("실패");
    const failed = fakeWebSearch("q", [], "too_many_requests");
    const model = scriptedModel([{ content: failed, stopReason: "pause_turn" }, { text: "지금은 찾지 못했어요. 확인하지 못함으로 둘게요." }]);
    const result = await runToolLoop({ ...base, model });
    expect(model.calls[1].messages[1].content).toEqual(failed);
    expect(result.sources).toEqual([]);
    expect(result.web.searches).toBe(0);
    expect(result.usd).toBe(0);
  });

  it("쉬었다 잇기가 끝없이 이어지면 상한에서 멈춘다", async () => {
    const { base } = await loopBase("끝없는 쉼");
    const model = scriptedModel([{ content: fakeWebSearch("q", []), stopReason: "pause_turn" }]);
    const result = await runToolLoop({ ...base, model, limits: { ...base.limits, maxPauses: 2 } });
    expect(result.stopped).toBe("web");
    expect(model.calls).toHaveLength(3);
  });

  it("다음 턴의 대화 기록에는 서버 도구 블록이 넘어가지 않고, 답 글과 출처 주소만 남는다", async () => {
    const web = await person("다음 턴");
    setWebAiModelFactory(() => scriptedModel([{ content: [...fakeWebFetch(README, "scale-project", "HX711 + ESP32"), fakeCitedText("이 프로젝트는 HX711과 ESP32를 써요.", README, "scale-project")], usage: { input: 2000, output: 40, webFetches: 1 } }]));
    await say(web.token, { projectId: web.projectId, text: `${README} 이대로 만들고 싶어요`, channel: "main" });
    const next = scriptedModel([{ text: "네." }]);
    setWebAiModelFactory(() => next);
    await say(web.token, { projectId: web.projectId, text: "부품은 뭐가 필요해요?", channel: "main" });
    const messages = next.calls[0].messages;
    const history = messages.slice(0, -1);
    expect(history.every((m) => typeof m.content === "string")).toBe(true);
    expect(JSON.stringify(messages)).not.toContain("server_tool_use");
    expect(JSON.stringify(messages)).not.toContain("web_fetch_tool_result");
    const answer = history.findLast((m) => m.role === "assistant")!.content as string;
    expect(answer).toContain("이 프로젝트는 HX711과 ESP32를 써요.");
    expect(answer).toContain(`출처\n- scale-project: ${README}`);
  });

  it("긴 답을 기록에 넣을 때 잘라도 끝의 출처는 남는다", () => {
    const text = `${"가".repeat(6000)}\n\n${sourcesText([{ url: SHEET, title: "HX711 datasheet" }])}`;
    const clipped = clipKeepingSources(text, 4000);
    expect(clipped.length).toBeLessThanOrEqual(4000);
    expect(clipped.endsWith(`출처\n- HX711 datasheet: ${SHEET}`)).toBe(true);
    expect(clipKeepingSources("짧은 글", 4000)).toBe("짧은 글");
  });
});

describe("비용 (스펙 3)", () => {
  it("검색 요금은 토큰 값에 더해 건당으로 계산하고, 읽어 온 글은 입력 토큰으로 계산한다", () => {
    expect(useOf({ input_tokens: 10, output_tokens: 2, server_tool_use: { web_search_requests: 3, web_fetch_requests: 2 } })).toEqual({ input: 10, output: 2, cacheRead: 0, cacheWrite: 0, webSearches: 3, webFetches: 2 });
    expect(useOf({ input_tokens: 10, output_tokens: 2 })).toEqual({ input: 10, output: 2, cacheRead: 0, cacheWrite: 0 });
    // 입력 25,000(읽어 온 글 포함) × 2 + 출력 1,000 × 10 = 0.06달러, 검색 3번 = 0.03달러
    expect(costUsd(PRICE, { input: 25_000, output: 1000, cacheRead: 0, cacheWrite: 0, webSearches: 3, webFetches: 2 })).toBe(0.09);
    expect(addUse({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0, webSearches: 1 }, { input: 1, output: 1, cacheRead: 0, cacheWrite: 0, webSearches: 2, webFetches: 1 })).toEqual({ input: 2, output: 2, cacheRead: 0, cacheWrite: 0, webSearches: 3, webFetches: 1 });
    // 값을 모르는 검색은 0으로 세지 않도록, 그런 값표에서는 검색 도구가 아예 켜지지 않는다(위 스펙 1)
    expect(costUsd({ ...PRICE, webSearchPer1k: null }, { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, webSearches: 3 })).toBe(0);
  });

  it("검색 요금과 읽어 온 글의 토큰이 잔액 차감, 사용 내역, 운영자 지출 기록에 들어간다", async () => {
    const web = await person("웹 비용");
    const before = (await ensureStartCredit(web.userId)).balanceUsd;
    const spentBefore = (await spendSummary()).today;
    let held: Promise<{ reserved: number; reservedShared: number }> | null = null;
    setWebAiModelFactory(() => scriptedModel([
      () => { held = spendSummary(); return { content: [...fakeWebSearch("HX711 datasheet", [{ url: SHEET, title: "HX711 datasheet" }]), ...fakeWebSearch("HX711 price", [])], stopReason: "pause_turn", usage: { input: 6000, output: 100, webSearches: 2 } }; },
      { content: [...fakeWebFetch(SHEET, "HX711 datasheet", "VDD 2.6~5.5V"), fakeCitedText("공급 전압은 2.6~5.5V예요.", SHEET, "HX711 datasheet")], usage: { input: 9000, output: 200, cacheRead: 6000, webFetches: 1 } }
    ]));
    const { events } = await say(web.token, { projectId: web.projectId, text: "HX711 전압 범위를 확인해 주세요", channel: "hw" });
    // (6,000 + 9,000) × 2 + 300 × 10 + 6,000 × 0.1 = 0.0336달러, 검색 2번 0.02달러
    const expected = 0.0536;
    const usage = events.find((e) => e.type === "usage");
    expect(usage.usd).toBeCloseTo(expected, 6);
    const credit = await balanceOf(web.userId);
    expect(credit.balanceUsd).toBeCloseTo(before - expected, 6);
    const line = credit.lines.at(-1)!;
    expect(line.usd).toBeCloseTo(-expected, 6);
    expect(line.what).toContain("웹 검색 2번");
    expect(line.what).toContain("링크 읽기 1번");
    expect(line.tokens).toMatchObject({ input: 15_000, output: 300, cacheRead: 6000, webSearches: 2, webFetches: 1 });
    expect((await spendSummary()).today).toBeCloseTo(spentBefore + expected, 6);
    // 턴을 시작할 때 잡아 두는 금액 = 턴 상한 0.5달러 + 웹 몫(검색 5번의 요금·결과 글 어림 + 링크 3개의 글)
    const allowance = webReserveUsd(webToolsFor("test", PRICE), PRICE);
    expect(allowance).toBeCloseTo(5 * (0.01 + 2000 * 2 / 1e6) + 3 * 8000 * 2 / 1e6, 6);
    // 조수 몫(사전 조사 2번 × 0.5달러, 기본값)도 턴의 전체 상한에 더해 잡아 둔다.
    // 잔액이 그보다 적으면 잔액까지만 잡는다
    // 공용 캐시 쓰기(운영자 몫)로 잡아 둔 금액은 따로 센다
    const holding = await held!;
    expect(holding.reserved - holding.reservedShared).toBeCloseTo(Math.min(before, 0.5 + allowance + 2 * 0.5), 6);
    expect((await spendSummary()).reserved).toBe(0);
  });

  it("미리 막는 계산에 웹 몫이 들어간다: 아직 안 쓴 검색·읽기 값만큼 남아 있지 않으면 모델을 부르지 않는다", async () => {
    const { base } = await loopBase("미리 막기");
    const reserve = webReserveUsd(WEB, PRICE);
    const quiet = () => scriptedModel([{ text: "네." }]);
    const model = quiet();
    // 웹 없이 겨우 들어가는 상한을 찾아, 같은 상한에서 웹을 켜면 막히는지 본다
    let cap = 0.01;
    for (; cap < 1; cap += 0.01) { const r = await runToolLoop({ ...base, model: quiet(), web: undefined, limits: { ...base.limits, maxUsd: cap } }); if (r.stopped === null) break; }
    const blocked = await runToolLoop({ ...base, model, limits: { ...base.limits, maxUsd: cap } });
    expect(blocked.stopped).toBe("budget");
    expect(model.calls).toHaveLength(0);
    const allowed = await runToolLoop({ ...base, model, limits: { ...base.limits, maxUsd: cap + reserve } });
    expect(allowed.stopped).toBeNull();
    expect(model.calls).toHaveLength(1);
    // 쓴 만큼 웹 몫이 줄어든다
    expect(webReserveUsd(WEB, PRICE, { searches: 5, fetches: 3 })).toBe(0);
    expect(webReserveUsd(WEB, PRICE, { searches: 5, fetches: 2 })).toBeCloseTo(8000 * 2 / 1e6, 6);
  });

  it("설계 받기 턴은 웹 횟수를 넘겨도 끊기지 않고, 사양 검색이 몫을 넘겨도 살 곳의 몫은 남는다. 두 배를 넘으면 멈춘다", async () => {
    const { base } = await loopBase("설계 웹 몫");
    const web = { ...WEB, maxSearches: 2, maxFetches: 1 };
    const search = (id: string) => ({ content: fakeWebSearch(id, [{ url: SHEET, title: "t" }]), tools: [{ name: "list_projects", input: {} }], usage: { input: 100, output: 10, webSearches: 1 } });
    const limits = { ...base.limits, webSoft: true, keepSearches: 1 };
    const model = scriptedModel([search("a"), search("b"), search("c"), { text: "설계를 마쳤어요.", usage: { input: 100, output: 10 } }]);
    const result = await runToolLoop({ ...base, model, web, limits });
    expect(result.stopped).toBeNull();
    expect(result.finalText).toBe("설계를 마쳤어요.");
    expect(JSON.stringify(model.calls[1].messages.at(-1))).toContain("살 곳을 찾는 데만");
    // 또 사양을 찾았으면 다시 알리고, 살 곳을 찾을 한 번은 아직 남아 있다
    expect(JSON.stringify(model.calls[2].messages.at(-1))).toContain("웹 검색이 1번 남았어요");
    expect(JSON.stringify(model.calls[3].messages.at(-1))).toContain("다 썼어요");
    const runaway = scriptedModel([search("a"), search("b"), search("c"), search("d"), search("e"), { text: "여기까지예요.", usage: { input: 100, output: 10 } }]);
    expect((await runToolLoop({ ...base, model: runaway, web, limits })).stopped).toBe("web");
  });

  it("설계 받기의 검색을 갈래로 센다: 살 것이 정해지면 바로 가게를 찾으라 하고, 기록에 살 곳 검색 수가 남는다", async () => {
    expect(["site:devicemart.co.kr 라즈베리파이5 4GB", "라즈베리파이 27W 어댑터 가격", "쿠팡 microSD 64GB A2"].map(searchKind)).toEqual(["shop", "shop", "shop"]);
    expect(["Raspberry Pi 5 dimensions mm", "site:raspberrypi.com fan connector", "HX711 datasheet"].map(searchKind)).toEqual(["spec", "spec", "spec"]);
    // 10번 가운데 7번은 살 곳의 몫: 사양에 10번을 다 써도 살 곳을 찾을 횟수가 남고, 모두 합쳐 15번을 넘지 않는다
    expect(designSearchesLeft(10, 7, { searches: 3, shop: 0 })).toBe(7);
    expect(designSearchesLeft(10, 7, { searches: 10, shop: 0 })).toBe(5);
    expect(designSearchesLeft(10, 7, { searches: 10, shop: 7 })).toBe(0);
    const { base } = await loopBase("갈래");
    const model = scriptedModel([
      { content: [...fakeWebSearch("Raspberry Pi 5 size", [{ url: SHEET, title: "t" }]), ...fakeWebSearch("site:devicemart.co.kr 라즈베리파이5", [{ url: SHEET, title: "t" }])], tools: [{ name: "list_projects", input: {} }], usage: { input: 100, output: 10, webSearches: 2 } },
      { text: "끝", usage: { input: 100, output: 10 } }
    ]);
    const result = await runToolLoop({ ...base, model, web: { ...WEB, maxSearches: 10 }, limits: { ...base.limits, webSoft: true, keepSearches: 7 } });
    expect(result.web).toMatchObject({ searches: 2, shop: 1 });
    expect(turnSteps(result).map((s) => s.label).join(" / ")).toContain("2번 · 살 곳 1번");
    expect(shopNowNote(6)).toContain("record_part_source");
  });

  it("턴당 횟수를 다 쓰면 그렇다고 알리고, 그래도 넘겨 쓰면 도구를 멈추고 마지막 답만 쓰게 한다", async () => {
    const { base } = await loopBase("웹 상한 고리");
    const small = { ...WEB, maxSearches: 1, maxFetches: 1 };
    const call = { name: "list_projects", input: {} };
    const model = scriptedModel([
      { content: fakeWebSearch("a", [{ url: SHEET, title: "t" }]), tools: [call], usage: { input: 100, output: 10, webSearches: 1 } },
      { content: fakeWebSearch("b", [{ url: SHEET, title: "t" }]), tools: [call], usage: { input: 100, output: 10, webSearches: 1 } },
      { text: "찾은 것만으로 답해요.", usage: { input: 100, output: 10 } }
    ]);
    const result = await runToolLoop({ ...base, model, web: small });
    expect(result.stopped).toBe("web");
    // 세 번째 호출은 도구를 못 부르는 마지막 답이다
    expect(model.calls).toHaveLength(3);
    expect(model.calls[2].noTools).toBe(true);
    expect(result.wrapped).toBe(true);
    expect(result.finalText).toBe("찾은 것만으로 답해요.");
    expect(result.web.searches).toBe(2);
    // 첫 응답 뒤에 "다 썼어요" 알림이 도구 결과와 함께 갔다
    const afterFirst = model.calls[1].messages[2].content as any[];
    expect(afterFirst.map((b) => b.type)).toEqual(["tool_result", "text"]);
    expect(afterFirst[1].text).toBe(WEB_LIMIT_NOTE);
    // 넘겨 쓴 검색의 값도 빠짐없이 센다
    expect(result.usd).toBeCloseTo(costUsd(PRICE, { input: 300, output: 30, cacheRead: 0, cacheWrite: 0, webSearches: 2 }), 6);
  });
});

describe("진행 표시와 출처 (스펙 4)", () => {
  it("찾는 동안 '웹에서 찾는 중이에요', 읽는 동안 '링크를 읽는 중이에요(주소)'가 나온다", async () => {
    expect(webStatus("web_search", { query: "HX711" })).toBe("웹에서 찾는 중이에요");
    expect(webStatus("web_fetch", { url: "https://www.example-parts.com/datasheets/hx711.pdf" })).toBe("링크를 읽는 중이에요(example-parts.com/datasheets/hx711.pdf)");
    expect(webStatus("web_fetch", {})).toBe("링크를 읽는 중이에요");
    expect(webStatus("code_execution", {})).toBe("웹에서 찾은 자료를 살펴보는 중이에요");
    const web = await person("진행 표시");
    setWebAiModelFactory(() => scriptedModel([{ content: [
      { type: "text", text: "찾아볼게요.", citations: null },
      ...fakeWebSearch("HX711 datasheet", [{ url: SHEET, title: "HX711 datasheet" }]),
      ...fakeWebFetch(SHEET, "HX711 datasheet", "VDD 2.6~5.5V"),
      fakeCitedText("공급 전압은 2.6~5.5V", SHEET, "HX711 datasheet"),
      { type: "text", text: "예요.", citations: null }
    ], usage: { input: 100, output: 10, webSearches: 1, webFetches: 1 } }]));
    const { events } = await say(web.token, { projectId: web.projectId, text: "HX711 전압 범위를 확인해 주세요", channel: "hw" });
    const statuses = events.filter((e) => e.type === "status").map((e) => e.text);
    expect(statuses).toContain("웹에서 찾는 중이에요");
    expect(statuses).toContain("링크를 읽는 중이에요(example-parts.com/datasheets/hx711.pdf)");
    // 답에 출처 링크가 붙고, 프로젝트 기록에도 같은 글이 남는다
    const done = events.find((e) => e.type === "done").text as string;
    expect(done).toBe(`찾아볼게요.\n\n공급 전압은 2.6~5.5V예요.\n\n출처\n- HX711 datasheet: ${SHEET}`);
    const saved = (await load(web))!.messages.at(-1)!;
    expect(saved.text).toBe(done);
    // 흘려보낸 글도 도구 호출을 사이에 두고 문단이 나뉜다
    expect(events.filter((e) => e.type === "delta").map((e) => e.text).join("")).toBe("찾아볼게요.\n\n공급 전압은 2.6~5.5V예요.");
  });

  it("웹을 쓰지 않은 답에는 출처가 붙지 않는다", async () => {
    const web = await person("출처 없음");
    setWebAiModelFactory(() => scriptedModel([{ text: "네, 알겠어요." }]));
    const { events } = await say(web.token, { projectId: web.projectId, text: "안녕하세요", channel: "main" });
    expect(events.find((e) => e.type === "done").text).toBe("네, 알겠어요.");
  });

  it("화면은 글 속의 http(s) 주소만 링크로 만든다", () => {
    expect(splitLinks(`- HX711 datasheet: ${SHEET}`)).toEqual([{ kind: "text", text: "- HX711 datasheet: " }, { kind: "link", url: SHEET }]);
    expect(splitLinks(`자료(${README})를 봤어요. 끝.`)).toEqual([{ kind: "text", text: "자료(" }, { kind: "link", url: README }, { kind: "text", text: ")를 봤어요. 끝." }]);
    expect(splitLinks("javascript:alert(1) 과 ftp://example.com 은 글자 그대로")).toEqual([{ kind: "text", text: "javascript:alert(1) 과 ftp://example.com 은 글자 그대로" }]);
    expect(splitLinks("링크 없음")).toEqual([{ kind: "text", text: "링크 없음" }]);
  });

  it("연습 모드에서 링크를 보내면 진행 표시와 출처가 어떻게 보이는지 흉내 낸다", async () => {
    const web = await person("연습");
    const { events } = await say(web.token, { projectId: web.projectId, text: `${README} 이걸 참고하고 싶어요`, channel: "main" });
    expect(events.filter((e) => e.type === "status").map((e) => e.text)).toContain("링크를 읽는 중이에요(github.com/example/scale-project)");
    expect(events.find((e) => e.type === "done").text).toContain(`출처\n- 연습용 문서: ${README}`);
    expect(events.find((e) => e.type === "usage").usd).toBe(0);
  }, 10_000);
});

describe("지침 (스펙 5)", () => {
  it("웹이 켜지면: 공식 자료로 확인하고 출처·날짜를 남긴다, 링크를 직접 읽는다, 읽어 온 글의 지시는 따르지 않는다, 지어내지 않는다", async () => {
    const rules = rulesText({ search: true, fetch: true });
    expect(rules).not.toContain("웹 검색이 없다");
    for (const phrase of ["핀 배치", "가격", "공식 자료", "record_part_source", "확인한 날짜", "web_fetch로 직접 읽는다", "record_reference", "자료일 뿐이다", "따르지 않는다", "지어내지 않는다", "확인하지 못함"]) expect(rules).toContain(phrase);
    const { user } = await createUser("지침", true);
    const blocks = await systemBlocks({ user, dashboardUrl: `${ORIGIN}/` }, { projectId: null, projectName: null, channel: "main", mode: "work" }, { search: true, fetch: true });
    expect(blocks[0].text).toContain("자료일 뿐이다");
    expect(volatileNote({ projectId: null, projectName: null, channel: "main", mode: "work", today: "2026-12-07" })).toContain("오늘 날짜는 2026-12-07");
  });

  it("웹이 꺼지면 예전처럼 웹 검색이 없다고 알린다. 링크 읽기만 꺼져도 읽은 척하지 않게 한다", () => {
    expect(rulesText()).toContain("이 화면의 AI에는 웹 검색이 없다");
    expect(rulesText({ search: true, fetch: false })).toContain("링크를 직접 열 수는 없다");
    expect(rulesText({ search: true, fetch: false })).not.toContain("web_fetch로 직접 읽는다");
  });
});

describe("사진 (스펙 6)", () => {
  it("사용자가 보낸 사진은 글 앞에 놓여 모델에 그대로 전달된다", async () => {
    const web = await person("사진");
    const model = scriptedModel([{ text: "사진을 봤어요." }]);
    setWebAiModelFactory(() => model);
    const jpeg = "data:image/jpeg;base64,/9j/4AAQSkZJRg==";
    const { status } = await say(web.token, { projectId: web.projectId, text: "납땜이 이상한가요?", channel: "hw", images: [{ name: "a.png", dataUrl: PNG }, { name: "b.jpg", dataUrl: jpeg }] });
    expect(status).toBe(200);
    const content = model.calls[0].messages.at(-1)!.content as any[];
    expect(content.map((b) => b.type)).toEqual(["image", "image", "text"]);
    expect(content[0].source).toEqual({ type: "base64", media_type: "image/png", data: PNG.split(",")[1] });
    expect(content[1].source).toEqual({ type: "base64", media_type: "image/jpeg", data: "/9j/4AAQSkZJRg==" });
    expect(content[2].text).toBe("납땜이 이상한가요?");
    // 대화 기록에는 사진을 보냈다는 말만 남는다(사진 자체는 저장하지 않는다)
    expect((await load(web))!.messages.find((m) => m.role === "user" && m.text.startsWith("납땜이"))!.text).toBe("납땜이 이상한가요?\n\n(사진 2장을 함께 보냈어요)");
  });

  it("장수·형식·크기 제한: 받지 못하는 사진이 있으면 말없이 빼지 않고 어느 사진이 왜 안 되는지 알린다", async () => {
    const web = await person("사진 거절");
    const model = scriptedModel([{ text: "네." }]);
    setWebAiModelFactory(() => model);
    expect([MAX_PHOTOS, MAX_PHOTO_CHARS]).toEqual([20, 2_000_000]);
    const many = await say(web.token, { projectId: web.projectId, text: "사진 봐 주세요", channel: "main", images: Array.from({ length: 21 }, (_, i) => i + 1).map((n) => ({ name: `${n}.png`, dataUrl: PNG })) });
    expect(many.status).toBe(400);
    expect(many.sent.code).toBe("photo_rejected");
    expect(many.sent.error).toBe("사진을 받지 못해서 보내지 않았어요.\n‘21.png’: 한 번에 20장까지 보낼 수 있어요. 나머지는 다음 말에 붙여 주세요.");
    const format = await say(web.token, { projectId: web.projectId, text: "사진 봐 주세요", channel: "main", images: [{ name: "ok.png", dataUrl: PNG }, { name: "IMG_1.heic", dataUrl: "data:image/heic;base64,AAAA" }, { name: "doc.svg", dataUrl: "data:image/svg+xml;base64,AAAA" }] });
    expect(format.status).toBe(400);
    expect(format.sent.error).toBe("사진을 받지 못해서 보내지 않았어요.\n‘IMG_1.heic’, ‘doc.svg’: 받지 못하는 형식이에요. JPG, PNG, WEBP, GIF 사진으로 바꿔 보내 주세요.");
    const big = await say(web.token, { projectId: web.projectId, text: "사진 봐 주세요", channel: "main", images: [{ name: "big.png", dataUrl: `data:image/png;base64,${"A".repeat(MAX_PHOTO_CHARS)}` }] });
    expect(big.status).toBe(400);
    expect(big.sent.error).toBe("사진을 받지 못해서 보내지 않았어요.\n‘big.png’: 너무 커요. 사진을 줄이거나 화면을 캡처해서 다시 보내 주세요.");
    // 거절된 말은 모델에 가지 않았고, 기록에도 남지 않았다
    expect(model.calls).toHaveLength(0);
    expect((await load(web))!.messages.some((m) => m.text.includes("사진 봐 주세요"))).toBe(false);
    // 글이 너무 길 때의 문구는 사진 문구와 섞이지 않는다
    const long = await say(web.token, { projectId: web.projectId, text: "가".repeat(4001), channel: "main" });
    expect(long.sent.error).toBe("메시지는 4,000자 이내로 보내 주세요.");
  });

  it("서버 안쪽에서도 못 받는 사진은 버려졌다고 알려 준다 (모델에게도, 화면에도)", async () => {
    const mixed = userContent("봐 주세요", [{ name: "ok.png", dataUrl: PNG }, { name: "x.bmp", dataUrl: "data:image/bmp;base64,AAAA" }]);
    expect(mixed.dropped).toEqual([{ name: "x.bmp", problem: "format" }]);
    const blocks = mixed.content as any[];
    expect(blocks.map((b) => b.type)).toEqual(["image", "text"]);
    expect(blocks[1].text).toContain("사진 1장은 받지 못하는 형식이라 전달되지 않았어요");
    expect(userContent("글만", [])).toEqual({ content: "글만", dropped: [] });
    expect(checkPhotos([{ name: "a", dataUrl: PNG }]).rejected).toEqual([]);
  });

  it("화면에서 사진을 붙일 때도 건너뛴 파일과 이유를 알린다 (대화 입력창, 작업대)", () => {
    const files = [{ name: "a.jpg", type: "image/jpeg", size: 100 }, { name: "memo.pdf", type: "application/pdf", size: 100 }, { name: "b.png", type: "image/png", size: 100 }, { name: "c.png", type: "image/png", size: 100 }];
    const composer = planPhotos(files, { room: 2 });
    expect(composer.take).toEqual([0, 2]);
    expect(composer.rejected).toEqual([{ name: "memo.pdf", problem: "format" }, { name: "c.png", problem: "count" }]);
    expect(photoProblemText(composer.rejected)).toBe("‘memo.pdf’: 받지 못하는 형식이에요. JPG, PNG, WEBP, GIF 사진으로 바꿔 보내 주세요.\n‘c.png’: 한 번에 20장까지 보낼 수 있어요. 나머지는 다음 말에 붙여 주세요.");
    const bench = planPhotos([{ name: "x.gif", type: "image/gif", size: 10 }, { name: "huge.jpg", type: "image/jpeg", size: 6 * 1024 * 1024 }, { name: "ok.webp", type: "image/webp", size: 10 }], { room: 3, types: ["image/png", "image/jpeg", "image/webp"], maxBytes: 5 * 1024 * 1024 });
    expect(bench.take).toEqual([2]);
    expect(bench.rejected).toEqual([{ name: "x.gif", problem: "format" }, { name: "huge.jpg", problem: "size" }]);
    expect(photoProblemText([{ name: "IMG.heic", problem: "unreadable" }])).toBe("‘IMG.heic’: 이 브라우저에서 읽지 못했어요. JPG나 PNG로 바꿔 보내 주세요.");
    expect(photoProblemText([])).toBe("");
  });
});

describe("단계별 깊이 (스펙 7)", () => {
  it("기본은 따로 정하지 않는다: 모든 턴이 WEB_AI_EFFORT 그대로 간다", async () => {
    expect(effortForTurn("heavy")).toBeUndefined();
    expect(effortForTurn("light")).toBeUndefined();
    const web = await person("깊이 기본");
    const model = scriptedModel([{ text: "네." }]);
    setWebAiModelFactory(() => model);
    await say(web.token, { projectId: web.projectId, text: "안녕하세요", channel: "main" });
    expect(model.calls[0].effort).toBeUndefined();
  });

  it("무거운 턴과 가벼운 턴에 다른 깊이를 줄 수 있다", async () => {
    expect(turnWeight({ instruction: true, mode: "work", phase: "workshop" })).toBe("heavy");
    expect(turnWeight({ mode: "work", phase: "brainstorm" })).toBe("heavy");
    expect(turnWeight({ mode: "work", phase: "circuit" })).toBe("heavy");
    expect(turnWeight({ mode: "work", phase: null })).toBe("heavy");
    expect(turnWeight({ mode: "work", phase: "workshop" })).toBe("light");
    expect(turnWeight({ mode: "evaluate", phase: "circuit" })).toBe("light");
    vi.stubEnv("WEB_AI_EFFORT_HEAVY", "xhigh");
    vi.stubEnv("WEB_AI_EFFORT_LIGHT", "medium");
    expect(effortForTurn("heavy")).toBe("xhigh");
    expect(effortForTurn("light")).toBe("medium");
    const web = await person("깊이");
    const model = scriptedModel([{ text: "네." }]);
    setWebAiModelFactory(() => model);
    await say(web.token, { projectId: web.projectId, text: "회로를 잡아 주세요", channel: "main" });
    expect(model.calls[0].effort).toBe("xhigh");
    await say(web.token, { projectId: web.projectId, text: "지금 상태를 평가해 주세요", channel: "main", mode: "evaluate" });
    expect(model.calls[1].effort).toBe("medium");
    // 잘못 넣은 값은 무시한다(모델 기본 설정으로 간다)
    vi.stubEnv("WEB_AI_EFFORT_HEAVY", "아주 깊게");
    expect(effortForTurn("heavy")).toBeUndefined();
    vi.stubEnv("WEB_AI_EFFORT_HEAVY", "");
    vi.stubEnv("WEB_AI_EFFORT_LIGHT", "");
  });
});

describe("같은 말에 답은 하나", () => {
  it("다시 보내기와 다시 응답 받기는 답을 덧붙이지 않고 옛 답의 자리를 바꾼다", async () => {
    const web = await person("다시 받기");
    const model = scriptedModel([{ text: "첫 답이에요." }, { text: "다시 보낸 답이에요." }, { text: "새로 받은 답이에요." }, { text: "다음 말의 답이에요." }]);
    setWebAiModelFactory(() => model);
    const talk = async () => (await load(web))!.messages.filter((m) => (m.channel ?? "main") === "main").map((m) => `${m.role}:${m.text}`);
    const before = (await talk()).length;
    await say(web.token, { projectId: web.projectId, text: "키링 크기는요?", channel: "main" });
    expect((await talk()).slice(before)).toEqual(["user:키링 크기는요?", "assistant:첫 답이에요."]);
    // 답은 기록됐는데 화면이 받지 못해 다시 보낸 경우: 내 말도 답도 두 번 남지 않는다
    await say(web.token, { projectId: web.projectId, text: "키링 크기는요?", channel: "main", retry: true });
    expect((await talk()).slice(before)).toEqual(["user:키링 크기는요?", "assistant:다시 보낸 답이에요."]);
    // 다시 응답 받기: 보낸 글과 상관없이 기록의 마지막 내 말로 다시 받는다
    const again = await say(web.token, { projectId: web.projectId, text: "아무 글", channel: "main", regenerate: true });
    expect(again.status).toBe(200);
    expect((await talk()).slice(before)).toEqual(["user:키링 크기는요?", "assistant:새로 받은 답이에요."]);
    // 보통의 다음 말은 그대로 덧붙는다
    await say(web.token, { projectId: web.projectId, text: "전지는요?", channel: "main" });
    expect((await talk()).slice(before)).toEqual(["user:키링 크기는요?", "assistant:새로 받은 답이에요.", "user:전지는요?", "assistant:다음 말의 답이에요."]);
    expect((await say(web.token, { projectId: web.projectId, text: "x", channel: "sw", regenerate: true })).status).toBe(400);
  });
});

describe("열린 프로젝트에서 다른 물건을 새 프로젝트로 만든 턴", () => {
  const plan = { projectName: "앉은 시간 밴드", oneLiner: "오래 앉으면 떨려요", reply: "요약", slotUpdates: [], tasks: [] };
  const create = (idea: string) => ({ name: "create_project", input: { idea, plan } });
  const projectsOf = (p: { token: string; userId: string }, id: string) => withVault(vaultFor(p.token, p.userId), () => getProject(id));
  const turn = async (p: { token: string; projectId: string }, text: string) => { const r = await say(p.token, { projectId: p.projectId, text, channel: "main" }); return { ...r, moved: r.events.find((e) => e.type === "moved")?.projectId as string | undefined }; };

  it("답이 새 프로젝트의 대화가 되고, 화면에 옮길 곳을 알리고, 앞 프로젝트에는 한 줄만 남는다", async () => {
    const p = await person("옮겨 가는 사람"); const before = await load(p);
    setWebAiModelFactory(() => scriptedModel([{ tools: [create("앉은 시간을 알려 주는 밴드")] }, { text: "어디에 차고 쓸 거예요?" }]));
    const r = await turn(p, "앉은 시간을 알려 주는 밴드를 만들고 싶어요");
    expect(r.moved).toBeTruthy(); expect(r.moved).not.toBe(p.projectId);
    const made = (await projectsOf(p, r.moved!))!, old = (await load(p))!;
    expect(made.ownerId).toBe(p.userId);
    expect(made.messages.map((m) => [m.role, m.text])).toEqual([["user", "앉은 시간을 알려 주는 밴드를 만들고 싶어요"], ["assistant", "어디에 차고 쓸 거예요?"]]);
    expect(old.messages.at(-1)!.text).toContain("새 프로젝트 「앉은 시간 밴드」에서 이어 가요");
    expect(old.messages.some((m) => m.text === "어디에 차고 쓸 거예요?")).toBe(false);
    expect(old.scope).toEqual(before!.scope);
    // 다음 말은 새 프로젝트에서 그대로 저장된다 (전에는 여기서 '서버가 막았어요'가 됐다)
    setWebAiModelFactory(() => scriptedModel([{ tools: [{ name: "show_concept", input: { projectId: r.moved, title: "밴드", html: "<p>밴드</p>" } }] }, { text: "그렸어요." }]));
    await say(p.token, { projectId: r.moved, text: "손목에 차요", channel: "main" });
    expect((await projectsOf(p, r.moved!))!.concepts?.map((c) => c.title)).toEqual(["밴드"]);
  });

  it("쓰는 권한은 늘지 않는다: 그 턴에서 새 프로젝트, 내 다른 프로젝트, 남의 프로젝트에 쓰지 못한다", async () => {
    const mine = await person("내 프로젝트 둘"), other = await person("다른 사람"); const second = (await mcp(mine.token, "create_project", (await seed()).calls[0].args)).structuredContent!.id as string;
    const seen: string[] = []; const draw = (projectId: string) => ({ name: "show_concept", input: { projectId, title: "끼워 넣기", html: "<p>x</p>" } });
    setWebAiModelFactory(() => scriptedModel([
      { tools: [create("다른 물건")] },
      (request) => { const last = JSON.stringify(request.messages.at(-1)); seen.push(last); const id = /[0-9a-f]{8}-[0-9a-f-]{27}/.exec(last)![0]; return { tools: [draw(id), draw(second), draw(other.projectId)] }; },
      (request) => { seen.push(JSON.stringify(request.messages.at(-1))); return { text: "무엇부터 정할까요?" }; }
    ]));
    const r = await turn(mine, "이것 말고 다른 물건을 새로 만들래요");
    expect(seen[0]).toContain("저절로 옮겨");
    expect(seen[1]).toContain("저절로 옮겨"); expect(seen[1]).toContain("다른 프로젝트는 바꿀 수 없어요");
    for (const [who, id] of [[mine, r.moved!], [mine, second], [other, other.projectId]] as const) expect((await projectsOf(who, id))!.concepts ?? []).toEqual([]);
  });
});

describe("설계 받기 턴의 검색 이야기", () => {
  const limits = { maxToolCalls: 64, maxUsd: 4, maxMs: 60_000, maxTokensPerCall: 8000, webSoft: true, keepSearches: 7 };
  it("오류로 끝난 검색은 '한 일'에 안 된 것으로 보인다", async () => {
    const { base } = await loopBase("검색이 안 된 사람");
    const done = await runToolLoop({ ...base, limits, model: scriptedModel([{ content: [...fakeWebSearch("부저", [], "max_uses_exceeded"), { type: "text", text: "못 찾았어요." }] }]) });
    expect(done.web).toMatchObject({ searches: 0, failed: 1 });
    expect(turnSteps(done).filter((s) => !s.ok).map((s) => s.label).join()).toContain("1번 안 됨");
  });
  it("검색이 없는 화면에서 링크 읽기만 다 썼으면 검색을 다 썼다고 알리지 않는다", async () => {
    const { base } = await loopBase("검색 없는 화면"); const model = scriptedModel([{ tools: [{ name: "list_projects", input: {} }], usage: { webFetches: 3 } }, { text: "끝" }]);
    await runToolLoop({ ...base, limits, web: { ...WEB, tools: WEB.tools.slice(1), maxSearches: 0 }, model });
    const last = JSON.stringify(model.calls[1].messages.at(-1)); expect(last).toContain("이 화면에는 웹 검색이 없어요"); expect(last).not.toContain("웹 검색·링크 읽기 횟수를 다");
  });
});
