import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type Anthropic from "@anthropic-ai/sdk";
import { callTool } from "../apps/web/lib/mcp-tools";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { TRIMMED_MARK, applyTrim, estimateTokens, isReadOnlyTool, metaOf, planTrim, remainingCallsGuess, serverClearConfig, trimSettings, trimWorthIt, trimmedText, type ResultMeta } from "../apps/web/lib/web-ai/context-trim";
import { runToolLoop } from "../apps/web/lib/web-ai/loop";
import { CONTEXT_MANAGEMENT_BETA, fakeWebSearch, scriptedModel, sends1hCache, useOf, type ModelRequest } from "../apps/web/lib/web-ai/model";
import { addUse, costUsd, priceFor, sharedUsd, tokensText, userUsd } from "../apps/web/lib/web-ai/pricing";
import { cacheTtl, droppedHistoryNote, systemBlocks, toolList, volatileNote } from "../apps/web/lib/web-ai/prompt";
import { HISTORY_MAX_CHARS, HISTORY_MAX_MESSAGES, historyOf } from "../apps/web/lib/web-ai/server-turn";
import { CLIPPED_NOTE, clipKeepingSources } from "../apps/web/lib/web-ai/web-tools";

// 웹 안의 AI의 캐시와 맥락 관리: 요청 모양(캐시 표시 위치·수명·순서), 요금 계산, 오래된 도구 결과 덜어 내기, 지난 대화 알림.
// 모델 자리는 scriptedModel로 흉내 낸다. 실제 API는 부르지 않는다.
const ORIGIN = "https://forge.example";
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-web-ai-cache-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-web-ai-cache-0123456789a");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
const ENV = ["WEB_AI_CACHE_TTL", "WEB_AI_CONTEXT_TRIM", "WEB_AI_CONTEXT_TRIM_TRIGGER_TOKENS", "WEB_AI_CONTEXT_TRIM_KEEP_RECENT", "WEB_AI_CONTEXT_TRIM_CLEAR_AT_LEAST", "WEB_AI_PRICE_INPUT_PER_M", "WEB_AI_PRICE_OUTPUT_PER_M", "WEB_AI_PRICE_CACHE_WRITE_1H_PER_M"];
afterEach(() => { for (const name of ENV) delete process.env[name]; delete process.env.WEB_AI_SHARED_READS; });

type Marked = { cache_control?: { type: string; ttl?: string } };
/** 요청에 달린 캐시 표시를 보내는 순서(도구 → 지침 → 대화)대로 */
const marksOf = (request: Pick<ModelRequest, "tools" | "system" | "messages">) => [
  ...request.tools, ...request.system,
  ...request.messages.flatMap((message) => typeof message.content === "string" ? [] : message.content)
].map((block) => (block as Marked).cache_control).filter((mark): mark is NonNullable<Marked["cache_control"]> => !!mark);

async function person(name: string) {
  const { user, token } = await createUser(name, true);
  const context = { user, dashboardUrl: `${ORIGIN}/` };
  const seed = JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ args: Record<string, unknown> }> };
  const created = await withVault(vaultFor(token, user.id), () => callTool("create_project", seed.calls[0].args, context));
  return { user, token, context, projectId: (created.structuredContent as { id: string }).id };
}

describe("A. 캐시 수명 (요청 모양)", () => {
  it("기본은 앞부분(도구 끝, 바뀌지 않는 지침)에 1시간 캐시, 바뀌는 지침에는 표시가 없다", async () => {
    expect(cacheTtl()).toBe("1h");
    const tools = toolList();
    expect(tools.at(-1)!.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(tools.slice(0, -1).every((tool) => !tool.cache_control)).toBe(true);
    const { context } = await person("수명");
    const system = await systemBlocks(context, { projectId: "p-1", projectName: null, channel: "main", mode: "work" });
    expect(system[0].cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(system[1].cache_control).toBeUndefined();
    expect(sends1hCache({ system, tools })).toBe(true);
  });

  it("WEB_AI_CACHE_TTL=5m 이면 예전과 같은 5분 표시(ttl 없음)로 돌아간다", async () => {
    process.env.WEB_AI_CACHE_TTL = "5m";
    expect(cacheTtl()).toBe("5m");
    const tools = toolList();
    expect(tools.at(-1)!.cache_control).toEqual({ type: "ephemeral" });
    const { context } = await person("끔");
    const system = await systemBlocks(context, { projectId: null, projectName: null, channel: "main", mode: "work" });
    expect(system[0].cache_control).toEqual({ type: "ephemeral" });
    expect(sends1hCache({ system, tools })).toBe(false);
    process.env.WEB_AI_CACHE_TTL = "이상한 값";
    expect(cacheTtl()).toBe("1h");
  });

  it("턴 안의 메시지 표시는 5분 그대로이고, 긴 수명이 짧은 수명보다 앞에 오며, 표시는 4개를 넘지 않는다", async () => {
    const p = await person("순서");
    const model = scriptedModel([{ tools: [{ name: "list_projects", input: {} }] }, { tools: [{ name: "list_projects", input: {} }] }, { text: "끝났어요." }]);
    await runToolLoop({ model, price: { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 }, system: await systemBlocks(p.context, { projectId: p.projectId, projectName: null, channel: "main", mode: "work" }), tools: toolList(), history: [{ role: "user", content: "안녕하세요" }, { role: "assistant", content: "반가워요" }], user: "목록을 보여 주세요", context: p.context, limits: { maxToolCalls: 16, maxUsd: 50, maxMs: 60_000, maxTokensPerCall: 4000 }, onDelta: () => {}, onStatus: () => {} });
    expect(model.calls).toHaveLength(3);
    for (const call of model.calls) {
      const marks = marksOf(call);
      expect(marks).toEqual([{ type: "ephemeral", ttl: "1h" }, { type: "ephemeral", ttl: "1h" }, { type: "ephemeral" }]);
      expect(marks.length).toBeLessThanOrEqual(4);
      // 5분 표시 뒤에 1시간 표시가 오지 않는다
      const first5m = marks.findIndex((mark) => mark.ttl !== "1h");
      expect(marks.slice(first5m).every((mark) => mark.ttl !== "1h")).toBe(true);
      // 메시지의 표시는 마지막 사용자 메시지의 마지막 블록 하나뿐이다
      const last = call.messages.at(-1)!;
      expect(last.role).toBe("user");
      expect(((last.content as unknown[]).at(-1) as Marked).cache_control).toEqual({ type: "ephemeral" });
      // 모델이 낸 블록에는 표시를 달지 않는다
      for (const message of call.messages) if (message.role === "assistant" && Array.isArray(message.content)) expect(message.content.every((block) => !(block as Marked).cache_control)).toBe(true);
    }
  });
});

describe("A. 1시간 캐시 요금", () => {
  it("값표: 1시간 캐시 쓰기는 입력 값의 2배(5분은 1.25배), 변수로 덮을 수 있다", () => {
    expect(priceFor("claude-opus-5-5")).toMatchObject({ input: 4, cacheWrite: 5, cacheWrite1h: 8, cacheRead: 0.2 });
    expect(priceFor("claude-sonnet-5-5")).toMatchObject({ input: 2, cacheWrite: 2.5, cacheWrite1h: 4 });
    expect(priceFor("claude-haiku-4-5")).toMatchObject({ input: 1, cacheWrite: 1.25, cacheWrite1h: 2 });
    process.env.WEB_AI_PRICE_CACHE_WRITE_1H_PER_M = "9";
    expect(priceFor("claude-opus-5-5")!.cacheWrite1h).toBe(9);
    process.env.WEB_AI_PRICE_INPUT_PER_M = "3"; process.env.WEB_AI_PRICE_OUTPUT_PER_M = "15";
    expect(priceFor("처음 보는 모델")).toMatchObject({ input: 3, cacheWrite: 3.75, cacheWrite1h: 9 });
    delete process.env.WEB_AI_PRICE_CACHE_WRITE_1H_PER_M;
    expect(priceFor("처음 보는 모델")!.cacheWrite1h).toBe(6);
  });

  it("1시간으로 쓴 몫은 그 값으로, 나머지는 5분 값으로 계산한다", () => {
    const price = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 };
    // 5분 쓰기 40만, 1시간 쓰기 60만, 읽기 100만
    expect(costUsd(price, { input: 0, output: 0, cacheRead: 1_000_000, cacheWrite: 1_000_000, cacheWrite1h: 600_000 })).toBe(0.2 + 0.4 * 5 + 0.6 * 8);
    // 1시간 몫이 없으면 예전 계산과 같다
    expect(costUsd(price, { input: 1_000_000, output: 1_000_000, cacheRead: 0, cacheWrite: 1_000_000 })).toBe(4 + 20 + 5);
    // 값표에 1시간 값이 없으면 입력 × 2
    expect(costUsd({ input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 }, { input: 0, output: 0, cacheRead: 0, cacheWrite: 1_000_000, cacheWrite1h: 1_000_000 })).toBe(8);
    // 1시간 몫이 전체 쓰기보다 크게 와도 전체를 넘겨 세지 않는다
    expect(costUsd(price, { input: 0, output: 0, cacheRead: 0, cacheWrite: 100_000, cacheWrite1h: 900_000 })).toBe(0.8);
    expect(addUse({ input: 1, output: 1, cacheRead: 1, cacheWrite: 10, cacheWrite1h: 4 }, { input: 1, output: 1, cacheRead: 1, cacheWrite: 5 })).toEqual({ input: 2, output: 2, cacheRead: 2, cacheWrite: 15, cacheWrite1h: 4 });
    expect(addUse({ input: 1, output: 1, cacheRead: 1, cacheWrite: 1 }, { input: 1, output: 1, cacheRead: 1, cacheWrite: 1 })).not.toHaveProperty("cacheWrite1h");
  });

  it("응답이 5분·1시간 쓰기를 나눠 주면 그대로, 못 나누면 1시간을 보낸 요청은 전부 비싼 쪽으로 센다", () => {
    expect(useOf({ input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 1800, cache_creation_input_tokens: 248, cache_creation: { ephemeral_5m_input_tokens: 148, ephemeral_1h_input_tokens: 100 } }, true)).toEqual({ input: 10, output: 5, cacheRead: 1800, cacheWrite: 248, cacheWrite1h: 100 });
    // 나눠 준 값이 0이면 1시간 몫은 없다
    expect(useOf({ cache_creation_input_tokens: 300, cache_creation: { ephemeral_5m_input_tokens: 300, ephemeral_1h_input_tokens: 0 } }, true)).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 300 });
    // 나눔이 없고 요청이 1시간 표시를 달았다: 전부 1시간
    expect(useOf({ cache_creation_input_tokens: 300 }, true)).toMatchObject({ cacheWrite: 300, cacheWrite1h: 300 });
    expect(useOf({ cache_creation_input_tokens: 300, cache_creation: null }, true)).toMatchObject({ cacheWrite: 300, cacheWrite1h: 300 });
    // 나눔이 없고 5분만 보냈다: 예전과 같다
    expect(useOf({ cache_creation_input_tokens: 300 })).toEqual({ input: 0, output: 0, cacheRead: 0, cacheWrite: 300 });
  });

  it("턴을 시작하기 전 어림: 공용 앞부분은 읽는 값으로 센다(쓰는 값은 운영자 몫이라 첫 턴이 막히지 않는다)", async () => {
    // 이 테스트는 공용 읽기를 사용자가 내던 예전 나눔(WEB_AI_SHARED_READS=user)을 본다. 기본(operator)은 tests/web-ai-shared-reads.test.ts
    process.env.WEB_AI_SHARED_READS = "user";
    const p = await person("어림");
    const price = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 };
    const system = (ttl: "1h" | "5m") => systemBlocks(p.context, { projectId: p.projectId, projectName: null, channel: "main", mode: "work" }, undefined, ttl);
    const half = (value: unknown) => Math.ceil(JSON.stringify(value).length / 2);
    const sys1h = await system("1h");
    const prefix = half(toolList("1h")) + half([sys1h[0]]);
    const total = half(sys1h) + half(toolList("1h")) + half([{ role: "user", content: "안녕하세요" }]);
    const output = 2000 * 20 / 1_000_000;
    // 사용자 몫의 어림: 공용 앞부분은 읽는 값, 나머지(이 사람의 대화)는 5분 쓰기 값
    const mine = (prefix * 0.2 + (total - prefix) * 5) / 1_000_000 + output;
    // 예전 어림: 앞부분까지 1시간 쓰기 값으로 셌다
    const old = (prefix * 8 + (total - prefix) * 5) / 1_000_000 + output;
    expect(old).toBeGreaterThan(mine * 5);
    const run = async (ttl: "1h" | "5m", maxUsd: number, sharedPrefix?: boolean) => {
      const model = scriptedModel([{ text: "안녕하세요." }]);
      const result = await runToolLoop({ model, price, system: await system(ttl), tools: toolList(ttl), history: [], user: "안녕하세요", context: p.context, limits: { maxToolCalls: 16, maxUsd, maxMs: 60_000, maxTokensPerCall: 4000 }, ...(sharedPrefix === undefined ? {} : { sharedPrefix }), onDelta: () => {}, onStatus: () => {} });
      return { stopped: result.stopped, calls: model.calls.length };
    };
    // 사용자 몫의 어림보다 조금 큰 상한이면 첫 호출이 나간다(1시간이든, 공용 앞부분이라고 알려 준 5분이든)
    expect(await run("1h", mine * 1.05)).toEqual({ stopped: null, calls: 1 });
    expect(await run("5m", mine * 1.05, true)).toEqual({ stopped: null, calls: 1 });
    // 그보다 작으면 부르지 않는다
    expect(await run("1h", mine * 0.95)).toEqual({ stopped: "budget", calls: 0 });
    // 공용 앞부분이 아닌 5분 캐시(조의 채팅 같은 자기 지침)는 예전처럼 전부 쓰기 값으로 센다
    expect(await run("5m", mine * 1.05)).toEqual({ stopped: "budget", calls: 0 });
  });

  it("공용 캐시 쓰기는 운영자 몫: 사용자에게는 읽는 값만 빼고, 쓰는 값과의 차이는 sharedUsd로 따로 나온다", async () => {
    // 이 테스트는 공용 읽기를 사용자가 내던 예전 나눔(WEB_AI_SHARED_READS=user)을 본다. 기본(operator)은 tests/web-ai-shared-reads.test.ts
    process.env.WEB_AI_SHARED_READS = "user";
    const p = await person("공용");
    const price = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 };
    const system = (ttl: "1h" | "5m") => systemBlocks(p.context, { projectId: p.projectId, projectName: null, channel: "main", mode: "work" }, undefined, ttl);
    const limits = { maxToolCalls: 16, maxUsd: 1, maxMs: 60_000, maxTokensPerCall: 4000 };
    // 식어 있던 첫 턴(실제로 잰 모양): 1시간 쓰기 180,000 + 이 사람의 대화 5분 쓰기 4,800, 출력 1,850
    const cold = { input: 0, output: 1850, cacheRead: 0, cacheWrite: 184_800, cacheWrite1h: 180_000 };
    const spent: Array<[number, number]> = [];
    const first = await runToolLoop({ model: scriptedModel([{ text: "네.", usage: cold }]), price, system: await system("1h"), tools: toolList("1h"), history: [], user: "안녕하세요", context: p.context, limits, onDelta: () => {}, onStatus: () => {}, onSpend: (usd, shared) => spent.push([usd, shared]) });
    expect(first.use).toMatchObject({ cacheWrite: 184_800, cacheWrite1h: 180_000, sharedWrite: 180_000, sharedWrite1h: 180_000 });
    // 운영자 몫 = 180,000 × (8 − 0.2), 사용자 몫 = 180,000 × 0.2 + 4,800 × 5 + 1,850 × 20
    expect(first.sharedUsd).toBeCloseTo(180_000 * 7.8 / 1e6, 6);
    expect(first.usd).toBeCloseTo((180_000 * 0.2 + 4800 * 5 + 1850 * 20) / 1e6, 6);
    expect(first.usd + first.sharedUsd).toBeCloseTo(costUsd(price, cold), 6);
    expect(first.stopped).toBeNull();
    expect(spent).toEqual([[first.usd, first.sharedUsd]]);
    // 데워져 있던 턴: 같은 앞부분을 읽기만 했다. 사용자 몫이 식어 있던 턴과 같고 운영자 몫은 0
    const warm = await runToolLoop({ model: scriptedModel([{ text: "네.", usage: { input: 0, output: 1850, cacheRead: 180_000, cacheWrite: 4800 } }]), price, system: await system("1h"), tools: toolList("1h"), history: [], user: "안녕하세요", context: p.context, limits, onDelta: () => {}, onStatus: () => {} });
    expect(warm.sharedUsd).toBe(0);
    expect(warm.usd).toBeCloseTo(first.usd, 6);
    // 5분 캐시: 첫 호출이 캐시를 하나도 읽지 못했으면 쓴 것을 어림의 비율로 나눠 앞부분 몫을 운영자가 낸다
    const five = await runToolLoop({ model: scriptedModel([{ text: "네.", usage: { input: 0, output: 1850, cacheRead: 0, cacheWrite: 184_800 } }]), price, system: await system("5m"), tools: toolList("5m"), history: [], user: "안녕하세요", context: p.context, limits, sharedPrefix: true, onDelta: () => {}, onStatus: () => {} });
    expect(five.use.sharedWrite).toBeGreaterThan(184_800 * 0.9);
    expect(five.use.sharedWrite1h).toBeUndefined();
    expect(five.sharedUsd).toBeCloseTo(five.use.sharedWrite! * 4.8 / 1e6, 6);
    expect(five.usd + five.sharedUsd).toBeCloseTo(costUsd(price, { input: 0, output: 1850, cacheRead: 0, cacheWrite: 184_800 }), 6);
    // 공용 앞부분이 아닌 요청(자기 지침, 5분 캐시)은 전부 사용자 몫이다
    const own = await runToolLoop({ model: scriptedModel([{ text: "네.", usage: { input: 0, output: 100, cacheRead: 0, cacheWrite: 3000 } }]), price, system: [{ type: "text", text: "조의 지침" }], tools: [], history: [], user: "안녕하세요", context: p.context, limits, onDelta: () => {}, onStatus: () => {} });
    expect(own.sharedUsd).toBe(0);
    expect(own.usd).toBeCloseTo(costUsd(price, { input: 0, output: 100, cacheRead: 0, cacheWrite: 3000 }), 6);
    // 나눠 보기: 조각의 합이 사용자에게서 뺀 금액이고, 운영자 몫은 따로 보인다
    expect(sharedUsd(price, first.use)).toBe(first.sharedUsd);
    expect(userUsd(price, first.use)).toBe(first.usd);
    expect(tokensText(first.use)).toContain("공용 캐시 쓰기 180,000 (달그락 몫)");
  });

  it("장부 표시: 캐시 읽기·쓰기 토큰과 1시간 몫을 글로 보여 준다", () => {
    expect(tokensText({ input: 1200, output: 300, cacheRead: 52000, cacheWrite: 4000, cacheWrite1h: 1000 })).toBe("입력 1,200 · 출력 300 · 캐시 읽기 52,000 · 캐시 쓰기 4,000 (그 가운데 1시간 캐시 1,000)");
    expect(tokensText({ input: 1, output: 2, cacheRead: 3, cacheWrite: 4 })).toBe("입력 1 · 출력 2 · 캐시 읽기 3 · 캐시 쓰기 4");
    expect(tokensText(undefined)).toBe("");
  });
});

// 손으로 만든 대화: 도구 호출(assistant)과 결과(user)를 번갈아 붙인다
const BIG = "프로젝트 요약 ".repeat(400);
type Step = { name: string; input: unknown; text?: string; error?: boolean; data?: unknown; before?: unknown[] };
function talk(steps: Step[]) {
  const messages: Anthropic.MessageParam[] = [{ role: "user", content: "코드를 고쳐 주세요" }];
  const meta = new Map<string, ResultMeta>();
  steps.forEach((step, index) => {
    const id = `toolu_${index + 1}`;
    messages.push({ role: "assistant", content: [...(step.before ?? []), { type: "tool_use", id, name: step.name, input: step.input }] as Anthropic.ContentBlockParam[] });
    messages.push({ role: "user", content: [{ type: "tool_result", tool_use_id: id, content: `${step.error ? "[거절됨] " : ""}${step.text ?? BIG}`, ...(step.error ? { is_error: true } : {}) }] });
    meta.set(id, metaOf(step.name, step.input, { isError: step.error, structuredContent: step.data }));
  });
  return { messages, meta };
}
const resultText = (messages: Anthropic.MessageParam[], index: number) => ((messages[2 + index * 2].content as unknown[])[0] as { content: string }).content;
const GET = { name: "get_project", input: { projectId: "p-1" } };

describe("B. 오래된 도구 결과 덜어 내기 (무엇을 고르는지)", () => {
  it("읽기 전용 도구 목록은 도구 정의의 표시에서 온다", () => {
    for (const name of ["get_project", "code_read", "code_list", "code_search", "find_part_cards"]) expect(isReadOnlyTool(name)).toBe(true);
    for (const name of ["set_build_plan", "code_edit", "code_write", "code_compile", "record_part_source", "web_search", "web_fetch"]) expect(isReadOnlyTool(name)).toBe(false);
  });

  it("같은 도구·같은 입력의 더 새 결과가 있는 옛 결과만 고르고, 안내 한 줄을 남긴다", () => {
    const { messages, meta } = talk([GET, { name: "code_read", input: { projectId: "p-1", path: "main.ino" } }, { name: "set_build_plan", input: { projectId: "p-1" } }, GET, { name: "code_read", input: { path: "main.ino", projectId: "p-1" } }, { name: "code_read", input: { projectId: "p-1", path: "other.ino" } }]);
    const before = structuredClone(messages);
    const plan = planTrim(messages, meta, { mode: "dedupe", keepRecent: 1 });
    // 고르기만 하고 메시지는 바꾸지 않는다
    expect(messages).toEqual(before);
    // 첫 get_project와 첫 code_read(입력의 키 순서가 달라도 같은 대상)만. 쓰는 도구(set_build_plan)와 다른 파일은 아니다
    expect(plan.edits.map((edit) => [edit.toolUseId, edit.why])).toEqual([["toolu_1", "newer"], ["toolu_2", "newer"]]);
    expect(plan.removed).toBe(plan.edits.reduce((sum, edit) => sum + edit.saved, 0));
    expect(plan.removed).toBeGreaterThan(estimateTokens(BIG));
    applyTrim(messages, plan);
    expect(resultText(messages, 0)).toBe(trimmedText("get_project", "newer"));
    expect(resultText(messages, 0)).toContain("필요하면 get_project를 다시 부르세요");
    expect(resultText(messages, 0).startsWith(TRIMMED_MARK)).toBe(true);
    // 그 밖의 메시지는 그대로다: 사람의 말, 모델의 블록, 고르지 않은 결과
    for (const index of [0, 1, 3, 5, 6, 7, 8, 9, 10, 11, 12]) expect(messages[index]).toEqual(before[index]);
    // 한 번 덜어 낸 것은 다시 고르지 않는다(같은 요청이 이어져 캐시가 유지된다)
    expect(planTrim(messages, meta, { mode: "dedupe", keepRecent: 1 }).edits).toEqual([]);
  });

  it("오류 결과는 건드리지 않고, 오류로 끝난 새 호출은 옛 결과를 대신하지 못한다", () => {
    const failedFirst = talk([{ ...GET, error: true }, GET, GET, GET]);
    expect(planTrim(failedFirst.messages, failedFirst.meta, { mode: "readonly", keepRecent: 1 }).edits.map((edit) => edit.toolUseId)).toEqual(["toolu_2", "toolu_3"]);
    const failedLater = talk([GET, { ...GET, error: true }, { name: "code_list", input: {} }]);
    expect(planTrim(failedLater.messages, failedLater.meta, { mode: "dedupe", keepRecent: 1 }).edits).toEqual([]);
    // 고른 뒤에 그 자리가 오류로 바뀌어 있으면 고치지 않는다
    const guarded = talk([GET, GET, GET]);
    const plan = planTrim(guarded.messages, guarded.meta, { mode: "dedupe", keepRecent: 1 });
    (guarded.messages[2].content as Array<{ is_error?: boolean }>)[0].is_error = true;
    applyTrim(guarded.messages, plan);
    expect(resultText(guarded.messages, 0)).toBe(BIG);
  });

  it("가장 최근 N개 결과는 건드리지 않는다", () => {
    const { messages, meta } = talk([GET, GET, GET, GET, GET, GET, GET, GET]);
    expect(planTrim(messages, meta, { mode: "dedupe", keepRecent: 6 }).edits.map((edit) => edit.toolUseId)).toEqual(["toolu_1", "toolu_2"]);
    expect(planTrim(messages, meta, { mode: "dedupe", keepRecent: 8 }).edits).toEqual([]);
    expect(planTrim(messages, meta, { mode: "readonly", keepRecent: 100 }).edits).toEqual([]);
  });

  it("컴파일 로그: 같은 장치의 더 새 성공이 있을 때만 옛 로그를 고른다", () => {
    const compile = (unitId: string, ok: boolean, error = false): Step => ({ name: "code_compile", input: { projectId: "p-1", unitId }, data: { compiled: true, ok }, error });
    const fixed = talk([compile("a", false), compile("b", false), compile("a", true), GET]);
    expect(planTrim(fixed.messages, fixed.meta, { mode: "dedupe", keepRecent: 1 }).edits.map((edit) => [edit.toolUseId, edit.why])).toEqual([["toolu_1", "compiled"]]);
    // 아직 성공하지 못했으면 옛 오류 로그를 그대로 둔다(고치는 데 필요하다)
    const failing = talk([compile("a", false), compile("a", false), GET]);
    expect(planTrim(failing.messages, failing.meta, { mode: "readonly", keepRecent: 1 }).edits).toEqual([]);
    // 거절된 컴파일(횟수 제한 등)은 건드리지 않는다
    const refused = talk([compile("a", false, true), compile("a", true), GET]);
    expect(planTrim(refused.messages, refused.meta, { mode: "dedupe", keepRecent: 1 }).edits).toEqual([]);
  });

  it("웹 검색·링크 읽기 결과, 사람의 말과 사진, 모델의 글은 어떤 방식에서도 건드리지 않는다", () => {
    const search = fakeWebSearch("HX711 datasheet", [{ url: "https://example.com/hx711.pdf", title: "HX711" }]);
    const { messages, meta } = talk([{ ...GET, before: [...search, { type: "text", text: "찾아봤어요." }] }, GET, GET]);
    messages[0] = { role: "user", content: [{ type: "image", source: { type: "base64", media_type: "image/png", data: "AAAA" } }, { type: "text", text: BIG }] };
    const before = structuredClone(messages);
    const plan = planTrim(messages, meta, { mode: "readonly", keepRecent: 1 });
    applyTrim(messages, plan);
    expect(plan.edits.map((edit) => edit.toolUseId)).toEqual(["toolu_1", "toolu_2"]);
    expect(messages[0]).toEqual(before[0]);
    for (const index of [1, 3, 5]) expect(messages[index]).toEqual(before[index]);
    expect((messages[1].content as unknown[]).slice(0, 2)).toEqual(search);
    // 우리가 실행하지 않은 결과 블록(기록이 없는 것)은 후보가 아니다
    const unknown = talk([GET, GET, GET]);
    expect(planTrim(unknown.messages, new Map(), { mode: "readonly", keepRecent: 1 }).edits).toEqual([]);
  });

  it("생각 블록: 고칠 자리 뒤에 생각 블록이 있으면 손대지 않고, 생각 블록은 지우지 않는다", () => {
    const thinking = { type: "thinking", thinking: "", signature: "sig" };
    const late = talk([GET, GET, { ...GET, before: [thinking] }, GET]);
    const before = structuredClone(late.messages);
    const plan = planTrim(late.messages, late.meta, { mode: "readonly", keepRecent: 1 });
    // 첫 두 결과는 생각 블록(세 번째 호출)보다 앞이라 둔다. 세 번째 결과는 그 뒤에 생각 블록이 없어 고를 수 있다
    expect(plan.edits.map((edit) => edit.toolUseId)).toEqual(["toolu_3"]);
    expect(plan.heldByThinking).toBe(2);
    applyTrim(late.messages, plan);
    expect(late.messages.slice(0, 6)).toEqual(before.slice(0, 6));
    expect((late.messages[5].content as unknown[])[0]).toEqual(thinking);
    // 매 호출마다 생각하는 모델(생각이 늘 켜진 모델)에서는 아무것도 고르지 않는다
    const always = talk([GET, GET, GET, GET].map((step) => ({ ...step, before: [{ type: "redacted_thinking", data: "x" }] })));
    const none = planTrim(always.messages, always.meta, { mode: "readonly", keepRecent: 1 });
    expect(none.edits).toEqual([]);
    expect(none.heldByThinking).toBe(3);
  });

  it("끄면(off) 아무것도 고르지 않고, server 방식은 우리 쪽에서 메시지를 고치지 않는다", () => {
    const { messages, meta } = talk([GET, GET, GET, GET]);
    expect(planTrim(messages, meta, { mode: "off", keepRecent: 1 }).edits).toEqual([]);
    expect(planTrim(messages, meta, { mode: "server", keepRecent: 1 }).edits).toEqual([]);
  });
});

describe("B. 문턱과 값어치 계산, 스위치", () => {
  const price = { cacheRead: 0.2, cacheWrite: 5 };
  it("문턱 아래면 하지 않고, 아끼는 값이 다시 쓰는 값보다 클 때만 한다", () => {
    // 덜어 낼 4만 토큰, 다시 쓸 5천 토큰, 남은 호출 10번: 아낌 40000×0.2×10 = 0.08달러, 듦 5000×4.8 = 0.024달러
    const good = { plan: { removed: 40_000, rewrite: 5_000 }, price, triggerTokens: 120_000, remainingCalls: 10 };
    expect(trimWorthIt({ ...good, nextInputTokens: 119_999 })).toMatchObject({ go: false, reason: "below_trigger" });
    const go = trimWorthIt({ ...good, nextInputTokens: 120_000 });
    expect(go).toMatchObject({ go: true, reason: "ok" });
    expect(go.saveUsd).toBeCloseTo(0.08, 9);
    expect(go.costUsd).toBeCloseTo(0.024, 9);
    // 이기긴 하지만 2배에 못 미치면 하지 않는다(어림의 오차 몫): 듦 10000×4.8 = 0.048달러, 2배는 0.096달러 > 0.08달러
    expect(trimWorthIt({ ...good, plan: { removed: 40_000, rewrite: 10_000 }, nextInputTokens: 200_000 })).toMatchObject({ go: false, reason: "not_worth" });
    // 다시 쓸 것이 많으면 하지 않는다: 듦 60000×4.8 = 0.288달러 > 0.08달러
    expect(trimWorthIt({ ...good, plan: { removed: 40_000, rewrite: 60_000 }, nextInputTokens: 200_000 })).toMatchObject({ go: false, reason: "not_worth" });
    // 남은 호출이 없으면 하지 않는다
    expect(trimWorthIt({ ...good, remainingCalls: 0, nextInputTokens: 200_000 })).toMatchObject({ go: false, reason: "not_worth" });
    expect(trimWorthIt({ ...good, plan: { removed: 0, rewrite: 0 }, nextInputTokens: 200_000 })).toMatchObject({ go: false, reason: "nothing" });
    // 남은 호출 어림: 지금까지 돈 호출 수의 절반, 남은 도구 호출 수를 넘지 않게
    expect(remainingCallsGuess(12, 20, 40)).toBe(6);
    expect(remainingCallsGuess(13, 20, 40)).toBe(7);
    expect(remainingCallsGuess(30, 35, 40)).toBe(5);
    expect(remainingCallsGuess(0, 0, 40)).toBe(1);
    expect(remainingCallsGuess(9, 40, 40)).toBe(0);
  });

  it("기본값과 환경 변수", () => {
    expect(trimSettings()).toEqual({ mode: "dedupe", triggerTokens: 120_000, keepRecent: 6, clearAtLeast: 30_000 });
    expect(serverClearConfig(trimSettings())).toBeUndefined();
    Object.assign(process.env, { WEB_AI_CONTEXT_TRIM: "off", WEB_AI_CONTEXT_TRIM_TRIGGER_TOKENS: "80000", WEB_AI_CONTEXT_TRIM_KEEP_RECENT: "3" });
    expect(trimSettings()).toMatchObject({ mode: "off", triggerTokens: 80_000, keepRecent: 3 });
    process.env.WEB_AI_CONTEXT_TRIM = "readonly";
    expect(trimSettings().mode).toBe("readonly");
    process.env.WEB_AI_CONTEXT_TRIM = "모르는 값";
    expect(trimSettings().mode).toBe("dedupe");
    Object.assign(process.env, { WEB_AI_CONTEXT_TRIM: "server", WEB_AI_CONTEXT_TRIM_CLEAR_AT_LEAST: "50000", WEB_AI_CONTEXT_TRIM_KEEP_RECENT: "0", WEB_AI_CONTEXT_TRIM_TRIGGER_TOKENS: "글자" });
    // 잘못된 값은 기본값으로
    expect(trimSettings()).toEqual({ mode: "server", triggerTokens: 120_000, keepRecent: 6, clearAtLeast: 50_000 });
    expect(serverClearConfig(trimSettings())).toEqual({ edits: [{ type: "clear_tool_uses_20250919", trigger: { type: "input_tokens", value: 120_000 }, keep: { type: "tool_uses", value: 6 }, clear_at_least: { type: "input_tokens", value: 50_000 }, exclude_tools: ["web_search", "web_fetch"] }] });
    expect(CONTEXT_MANAGEMENT_BETA).toBe("context-management-2025-06-27");
  });
});

describe("B. 고리 안에서", () => {
  // 캐시 읽기와 쓰기의 값 차이를 작게 둬, 작은 대화에서도 값어치 계산이 통과하게 한다
  const price = { input: 2, output: 10, cacheRead: 1, cacheWrite: 1.01 };
  const settings = { mode: "dedupe" as const, triggerTokens: 1, keepRecent: 1, clearAtLeast: 0 };
  async function run(name: string, options: { trim?: typeof settings | { mode: "off" | "server"; triggerTokens: number; keepRecent: number; clearAtLeast: number }; thinking?: boolean; price?: typeof price; cleared?: boolean } = {}) {
    const p = await person(name);
    const call = { name: "get_project", input: { projectId: p.projectId } };
    const step = (index: number) => ({ ...(options.thinking ? { content: [{ type: "thinking", thinking: "", signature: `sig-${index}` }] } : {}), tools: [call], usage: { input: 100, output: 20, cacheRead: 5000 * index, cacheWrite: 5000 }, ...(options.cleared && index === 3 ? { cleared: { toolUses: 2, inputTokens: 9000 } } : {}) });
    const model = scriptedModel([step(0), step(1), step(2), step(3), { text: "다 봤어요." }]);
    const result = await withVault(vaultFor(p.token, p.user.id), () => runToolLoop({ model, price: options.price ?? price, system: [{ type: "text", text: "x" }], tools: toolList(), history: [], user: "프로젝트를 봐 주세요", context: p.context, limits: { maxToolCalls: 16, maxUsd: 50, maxMs: 60_000, maxTokensPerCall: 4000 }, ...(options.trim ? { trim: options.trim } : { trim: settings }), onDelta: () => {}, onStatus: () => {} }));
    const results = (request: ModelRequest) => request.messages.filter((m) => m.role === "user" && Array.isArray(m.content)).flatMap((m) => m.content as Array<{ type: string; content?: string; cache_control?: unknown }>).filter((b) => b.type === "tool_result").map((b) => b.content ?? "");
    return { model, result, results };
  }

  it("더 새 결과가 생긴 옛 결과를 한 번 덜어 내고, 그 뒤 요청들은 같은 앞부분을 그대로 보낸다", async () => {
    const { model, result, results } = await run("덜어 내기");
    expect(result.toolCalls).toHaveLength(4);
    expect(model.calls).toHaveLength(5);
    const marker = trimmedText("get_project", "newer");
    // 결과가 하나뿐일 때는 덜어 낼 것이 없다. 둘이 된 뒤의 요청부터 옛 결과가 안내로 바뀐다
    expect(results(model.calls[1])).toHaveLength(1);
    expect(results(model.calls[1])[0]).not.toContain(TRIMMED_MARK);
    expect(results(model.calls[2]).map((text) => text === marker)).toEqual([true, false]);
    expect(results(model.calls[4]).map((text) => text === marker)).toEqual([true, true, true, false]);
    // 가장 새 결과는 원문 그대로다
    expect(results(model.calls[4]).at(-1)!.length).toBeGreaterThan(1000);
    // 한 번 고친 메시지는 다시 바뀌지 않는다: 앞선 요청의 앞부분이 다음 요청에 그대로 들어 있다(캐시 표시만 빼고 견준다)
    const plain = (request: ModelRequest) => JSON.parse(JSON.stringify(request.messages, (key, value) => key === "cache_control" ? undefined : value)) as unknown[];
    const third = plain(model.calls[3]);
    expect(plain(model.calls[4]).slice(0, 3)).toEqual(third.slice(0, 3));
    expect(result.trimmed).toMatchObject({ by: "client", results: 3 });
    expect(result.trimmed!.times).toBeGreaterThanOrEqual(1);
  });

  it("끄면(off) 요청이 예전과 똑같고, 값어치가 없으면(캐시를 다시 쓰는 값이 더 크면) 하지 않는다", async () => {
    const off = await run("끔", { trim: { ...settings, mode: "off" } });
    expect(off.results(off.model.calls[4]).some((text) => text.includes(TRIMMED_MARK))).toBe(false);
    expect(off.result.trimmed).toBeUndefined();
    expect(off.model.calls.every((call) => call.contextManagement === undefined)).toBe(true);
    // 실제 값표에 가까운 값(읽기 0.2, 쓰기 5)과 작은 대화: 다시 쓰는 값이 더 커서 하지 않는다
    const notWorth = await run("값어치 없음", { price: { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 } });
    expect(notWorth.results(notWorth.model.calls[4]).some((text) => text.includes(TRIMMED_MARK))).toBe(false);
    expect(notWorth.result.trimmed).toBeUndefined();
    // 문턱 아래면 살펴보지도 않는다
    const below = await run("문턱 아래", { trim: { ...settings, triggerTokens: 10_000_000 } });
    expect(below.result.trimmed).toBeUndefined();
  });

  it("모델이 생각 블록을 내면 우리 쪽에서는 덜어 내지 않고, 블록을 받은 그대로 돌려보낸다", async () => {
    const { model, result, results } = await run("생각", { thinking: true });
    expect(results(model.calls[4]).some((text) => text.includes(TRIMMED_MARK))).toBe(false);
    expect(result.trimmed).toBeUndefined();
    const assistants = model.calls[4].messages.filter((m) => m.role === "assistant");
    expect(assistants.map((m) => (m.content as Array<{ type: string; signature?: string }>)[0])).toEqual([0, 1, 2, 3].map((index) => ({ type: "thinking", thinking: "", signature: `sig-${index}` })));
  });

  it("server 방식: 요청에 context editing 설정을 붙이고, 메시지는 우리 쪽에서 고치지 않는다", async () => {
    const trim = { mode: "server" as const, triggerTokens: 120_000, keepRecent: 6, clearAtLeast: 30_000 };
    const { model, result, results } = await run("서버", { trim, thinking: true, cleared: true });
    for (const call of model.calls) expect(call.contextManagement).toEqual(serverClearConfig(trim));
    expect(results(model.calls[4]).some((text) => text.includes(TRIMMED_MARK))).toBe(false);
    // 서버가 덜어 냈다고 알려 준 값을 그대로 남긴다
    expect(result.trimmed).toEqual({ times: 1, results: 2, tokens: 9000, by: "server" });
  });
});

describe("C. 지난 대화", () => {
  const messages = (count: number, firstRole: "user" | "assistant" = "user") => Array.from({ length: count }, (_, index) => ({ id: `m${index}`, role: (index % 2 === 0) === (firstRole === "user") ? "user" as const : "assistant" as const, channel: "main" as const, text: `말 ${index}`, createdAt: "2026-12-08T00:00:00Z" }));

  it("24개 안쪽이면 다 보내고, 빠진 것이 없다고 센다", () => {
    const history = historyOf({ messages: messages(10) }, "main", "새 말");
    expect(history.dropped).toBe(0);
    expect(history.messages).toHaveLength(10);
    expect(volatileNote({ projectId: "p", projectName: null, channel: "main", mode: "work" })).not.toContain("보내지 않았다");
  });

  it("더 길면 최근 24개만 보내고, 빠진 수를 지침의 바뀌는 부분에 알린다", async () => {
    const history = historyOf({ messages: messages(40) }, "main", "새 말");
    expect(history.messages).toHaveLength(HISTORY_MAX_MESSAGES);
    expect(history.dropped).toBe(16);
    expect(history.messages[0]).toEqual({ role: "user", content: "말 16" });
    const note = volatileNote({ projectId: "p", projectName: null, channel: "main", mode: "work", droppedHistory: history.dropped });
    expect(note).toContain(droppedHistoryNote(16));
    expect(note).toContain("앞선 대화 16개는");
    expect(note).toContain("get_project");
    // 바뀌는 부분에만 들어간다(캐시되는 앞부분은 그대로다)
    const { context } = await person("지난 대화");
    const plain = await systemBlocks(context, { projectId: "p", projectName: null, channel: "main", mode: "work" });
    const told = await systemBlocks(context, { projectId: "p", projectName: null, channel: "main", mode: "work", droppedHistory: 16 });
    expect(told[0]).toEqual(plain[0]);
    expect(told[1].text).toContain("앞선 대화 16개는");
  });

  it("자른 자리가 답으로 시작하면 그 답의 질문까지 넣어, 질문 없는 답이 맨 앞에 남지 않는다", () => {
    // 41개(사람 말로 시작): 뒤에서 24번째는 답이다
    const history = historyOf({ messages: messages(41) }, "main", "새 말");
    expect(history.messages[0]).toEqual({ role: "user", content: "말 16" });
    expect(history.messages[1]).toEqual({ role: "assistant", content: "말 17" });
    expect(history.messages).toHaveLength(HISTORY_MAX_MESSAGES + 1);
    expect(history.dropped).toBe(16);
    expect(history.messages.some((m) => m.content === "(지금까지의 대화예요)")).toBe(false);
    // 다른 방의 말은 세지 않는다
    const mixed = [...messages(30), ...messages(30).map((m) => ({ ...m, channel: "sw" as const }))];
    expect(historyOf({ messages: mixed }, "sw", "새 말").dropped).toBe(6);
  });

  it("길어서 줄인 메시지에는 줄였다고 적고, 출처 줄은 반쪽 나지 않는다", () => {
    const long = "가".repeat(HISTORY_MAX_CHARS + 500);
    const clipped = clipKeepingSources(long, HISTORY_MAX_CHARS);
    expect(clipped.length).toBeLessThanOrEqual(HISTORY_MAX_CHARS);
    expect(clipped.endsWith(CLIPPED_NOTE)).toBe(true);
    expect(clipKeepingSources("짧은 글", HISTORY_MAX_CHARS)).toBe("짧은 글");
    const urls = Array.from({ length: 60 }, (_, index) => `- 자료 ${index}: https://example.com/${"a".repeat(40)}/${index}`);
    const withSources = `${long}\n\n출처\n${urls.join("\n")}`;
    const kept = clipKeepingSources(withSources, HISTORY_MAX_CHARS);
    expect(kept.length).toBeLessThanOrEqual(HISTORY_MAX_CHARS);
    expect(kept).toContain(`${CLIPPED_NOTE}\n\n출처\n- 자료 0: `);
    // 남은 출처 줄은 모두 원문의 온전한 줄이다
    const lines = kept.slice(kept.indexOf("\n\n출처\n") + 5).split("\n");
    expect(lines.length).toBeGreaterThan(5);
    for (const line of lines) expect(urls).toContain(line);
    const history = historyOf({ messages: [{ id: "a", role: "user", channel: "main", text: "질문", createdAt: "" }, { id: "b", role: "assistant", channel: "main", text: withSources, createdAt: "" }] as never }, "main", "새 말");
    expect(history.messages[1].content).toBe(kept);
  });
});
