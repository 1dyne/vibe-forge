import Anthropic from "@anthropic-ai/sdk";
import type { TokenUse } from "./pricing";
import type { ServerToolDef } from "./web-tools";

// 모델 자리. 실제로는 Anthropic Messages API를 흘려 받고(stream), 테스트와 APP_MODE=mock에서는
// 정해진 응답(도구 호출 포함)을 내는 가짜를 세운다. 고리(loop.ts)는 이 모양만 안다.

export type Effort = "low" | "medium" | "high" | "xhigh" | "max";
export type ModelRequest = {
  system: Anthropic.TextBlockParam[]; tools: Anthropic.Tool[]; messages: Anthropic.MessageParam[]; maxTokens: number; signal?: AbortSignal;
  /** Anthropic 서버 도구(웹 검색, 링크 읽기). 달그락 도구 앞에 붙여 보낸다 */
  serverTools?: ServerToolDef[];
  /** 앞선 응답이 준 컨테이너 ID. 서버 도구가 멈췄다 이어 갈 때 같은 컨테이너에서 잇게 한다 */
  container?: string;
  /** 이 턴의 깊이. 없으면 모델을 만들 때 읽은 WEB_AI_EFFORT */
  effort?: Effort;
  /** 서버 쪽 맥락 덜어 내기(context editing, 베타). 있으면 베타 길(client.beta.messages)로 보낸다. context-trim.ts의 serverClearConfig */
  contextManagement?: ContextManagement;
  /** 도구를 부르지 못하게 하고 글로만 답하게 한다(상한에 닿아 마지막 답을 쓰는 호출. loop.ts wrapUp). 도구 목록은 그대로 보낸다 */
  noTools?: boolean;
};
/** Anthropic context editing의 요청 모양(문서의 clear_tool_uses_20250919 설정 그대로) */
export type ContextManagement = { edits: Array<{ type: "clear_tool_uses_20250919"; trigger?: { type: "input_tokens"; value: number }; keep?: { type: "tool_uses"; value: number }; clear_at_least?: { type: "input_tokens"; value: number }; exclude_tools?: string[] }> };
export const CONTEXT_MANAGEMENT_BETA = "context-management-2025-06-27";
export type ModelReply = { content: Anthropic.ContentBlock[]; stopReason: string | null; usage: TokenUse; container?: string | null; /** 서버가 이번 요청에서 덜어 낸 것(context editing을 켰을 때만) */ cleared?: { toolUses: number; inputTokens: number } | null };
/** 응답이 끝나기 전에 알 수 있는 일: 서버 도구를 부르기로 한 순간(입력이 다 온 때). 진행 표시에 쓴다 */
export type ModelEvent = { type: "server_tool"; name: string; input: unknown };
export type WebAiModel = { id: string; call(request: ModelRequest, onText: (delta: string) => void, onEvent?: (event: ModelEvent) => void): Promise<ModelReply> };

type RawUsage = Partial<Omit<Anthropic.Usage, "cache_creation">> & {
  server_tool_use?: { web_search_requests?: number | null; web_fetch_requests?: number | null } | null;
  cache_creation?: { ephemeral_5m_input_tokens?: number | null; ephemeral_1h_input_tokens?: number | null } | null;
};
/**
 * 응답의 usage를 우리 장부 모양으로 바꾼다.
 * 캐시 쓰기: usage.cache_creation이 5분·1시간 몫을 나눠 주면 그대로 쓴다(둘의 합이 cache_creation_input_tokens).
 * 나눠 주지 않았는데 요청이 1시간 캐시를 썼으면(sent1h) 캐시 쓰기 전부를 1시간 몫으로 센다(비싼 쪽, 덜 받지 않게).
 */
export const useOf = (usage: RawUsage | undefined, sent1h = false): TokenUse => {
  const searches = usage?.server_tool_use?.web_search_requests ?? 0;
  const fetches = usage?.server_tool_use?.web_fetch_requests ?? 0;
  const split = usage?.cache_creation;
  const hasSplit = !!split && (typeof split.ephemeral_5m_input_tokens === "number" || typeof split.ephemeral_1h_input_tokens === "number");
  const splitSum = (split?.ephemeral_5m_input_tokens ?? 0) + (split?.ephemeral_1h_input_tokens ?? 0);
  const cacheWrite = Math.max(usage?.cache_creation_input_tokens ?? 0, hasSplit ? splitSum : 0);
  const write1h = hasSplit ? (split?.ephemeral_1h_input_tokens ?? 0) : sent1h ? cacheWrite : 0;
  return {
    input: usage?.input_tokens ?? 0,
    output: usage?.output_tokens ?? 0,
    cacheRead: usage?.cache_read_input_tokens ?? 0,
    cacheWrite,
    ...(write1h ? { cacheWrite1h: write1h } : {}),
    ...(searches ? { webSearches: searches } : {}),
    ...(fetches ? { webFetches: fetches } : {})
  };
};

/** 이 요청이 1시간 캐시 표시(ttl "1h")를 달았는지 */
export function sends1hCache(request: Pick<ModelRequest, "system" | "tools">): boolean {
  const has = (block: unknown) => (block as { cache_control?: { ttl?: string } | null }).cache_control?.ttl === "1h";
  return request.system.some(has) || request.tools.some(has);
}

const EFFORTS = new Set(["low", "medium", "high", "xhigh", "max"]);
export const effortOf = (raw: string | undefined | null): Effort | undefined => { const value = raw?.trim().toLowerCase(); return value && EFFORTS.has(value) ? value as Effort : undefined; };

/**
 * Anthropic Messages API. 모델 이름은 환경 변수로만 받는다.
 * thinking은 보내지 않는다(최신 모델은 기본이 적응형이고, 예전 모델은 끈 상태가 기본).
 * 깊이는 요청이 정하면 그것을, 아니면 WEB_AI_EFFORT(비우면 모델 기본)를 쓴다.
 *
 * 서버 도구(web_search_20260318 등)와 그 결과 블록은 지금 쓰는 SDK(0.69)의 타입에 없어 몸통을 그대로 넘긴다.
 * SDK는 모르는 블록도 받은 그대로 모아 주고, 우리는 그것을 고치지 않고 다음 요청에 돌려보낸다.
 */
export function anthropicModel(modelId: string, apiKey = process.env.ANTHROPIC_API_KEY): WebAiModel {
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not configured");
  if (!modelId) throw new Error("web AI model ID is not configured");
  const client = new Anthropic({ apiKey, maxRetries: 2 });
  const fallbackEffort = process.env.WEB_AI_EFFORT?.trim();
  return {
    id: modelId,
    async call(request, onText, onEvent) {
      const effort = request.effort ?? fallbackEffort;
      const body = {
        model: modelId,
        max_tokens: request.maxTokens,
        system: request.system,
        tools: [...(request.serverTools ?? []), ...request.tools],
        messages: request.messages,
        ...(request.container ? { container: request.container } : {}),
        ...(request.noTools ? { tool_choice: { type: "none" } } : {}),
        ...(effort ? { output_config: { effort } } : {}),
        ...(request.contextManagement ? { context_management: request.contextManagement, betas: [CONTEXT_MANAGEMENT_BETA] } : {})
      } as unknown as Anthropic.MessageStreamParams;
      // 서버 쪽 덜어 내기는 베타라 베타 길로 보낸다(문서: client.beta.messages + betas). 그 밖에는 지금까지와 같은 길.
      const stream = request.contextManagement
        ? (client.beta.messages.stream(body as unknown as Parameters<typeof client.beta.messages.stream>[0], { signal: request.signal }) as unknown as ReturnType<typeof client.messages.stream>)
        : client.messages.stream(body, { signal: request.signal });
      stream.on("text", (delta) => onText(delta));
      // 블록 하나가 다 오면(content_block_stop) 알린다. 서버 도구 호출은 이때 입력(검색어·주소)이 다 차 있고, 실행은 그 뒤에 돈다.
      stream.on("contentBlock", (block) => { if (block.type === "server_tool_use") onEvent?.({ type: "server_tool", name: block.name, input: block.input }); });
      const message = await stream.finalMessage();
      const container = (message as unknown as { container?: { id?: string } | null }).container?.id ?? null;
      const edits = (message as unknown as { context_management?: { applied_edits?: Array<{ type?: string; cleared_tool_uses?: number; cleared_input_tokens?: number }> } | null }).context_management?.applied_edits ?? [];
      const toolEdits = edits.filter((edit) => edit.type === "clear_tool_uses_20250919");
      const cleared = toolEdits.length ? { toolUses: toolEdits.reduce((sum, edit) => sum + (edit.cleared_tool_uses ?? 0), 0), inputTokens: toolEdits.reduce((sum, edit) => sum + (edit.cleared_input_tokens ?? 0), 0) } : null;
      return { content: message.content, stopReason: message.stop_reason, usage: useOf(message.usage as RawUsage, sends1hCache(request)), container, cleared };
    }
  };
}

/**
 * 앞부분(도구 + 캐시 표시가 달린 지침)만 읽는 호출. 답은 쓰지 않는다(max_tokens 0: 출력 값이 없다).
 * 캐시는 읽기만 해도 수명이 다시 시작되므로, 턴이 없는 동안 이 호출로 공용 캐시를 데워 둔다(keep-warm.ts).
 * 실제 턴과 같은 도구 목록(서버 도구 포함)·같은 지침·같은 깊이로 보내야 같은 캐시를 읽는다.
 * max_tokens 0을 받지 않는 곳이면(400) 한 토큰만 쓰게 해서 다시 보낸다.
 */
export async function warmPrefix(modelId: string, request: Pick<ModelRequest, "system" | "tools" | "serverTools" | "effort">, apiKey = process.env.ANTHROPIC_API_KEY): Promise<TokenUse> {
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not configured");
  const client = new Anthropic({ apiKey, maxRetries: 1 });
  const effort = request.effort ?? process.env.WEB_AI_EFFORT?.trim();
  const body = (maxTokens: number) => ({
    model: modelId, max_tokens: maxTokens,
    system: request.system.filter((block) => block.cache_control),
    tools: [...(request.serverTools ?? []), ...request.tools],
    messages: [{ role: "user", content: "." }],
    ...(effort ? { output_config: { effort } } : {})
  }) as unknown as Anthropic.MessageCreateParamsNonStreaming;
  let message: Anthropic.Message;
  try { message = await client.messages.create(body(0)); }
  catch (error) { if (!(error instanceof Anthropic.BadRequestError)) throw error; message = await client.messages.create(body(1)); }
  return useOf(message.usage as RawUsage, sends1hCache(request));
}

/**
 * 정해진 차례대로 답하는 가짜 모델. 차례마다 글과 도구 호출을 줄 수 있다.
 * content를 주면 그 블록들을 그대로 낸다(서버 도구 호출·결과, 인용 달린 글, 생각 블록을 흉내 낼 때).
 */
export type ScriptReply = { text?: string; tools?: Array<{ name: string; input: unknown }>; content?: unknown[]; usage?: Partial<TokenUse>; cleared?: { toolUses: number; inputTokens: number }; stopReason?: string; fail?: string; container?: string; /** 서버 도구를 부른 뒤 잠깐 기다린다(화면에서 진행 표시를 볼 수 있게) */ waitMs?: number };
export type ScriptStep = ScriptReply | ((request: ModelRequest) => ScriptReply);

let fakeSeq = 0;
/** 가짜 웹 검색 한 번: 호출 블록과 결과 블록. error를 주면 실패한 검색(결과가 목록이 아니라 오류 객체) */
export function fakeWebSearch(query: string, results: Array<{ url: string; title: string }>, error?: string): unknown[] {
  const id = `srvtoolu_fake_${++fakeSeq}`;
  return [
    { type: "server_tool_use", id, name: "web_search", input: { query } },
    { type: "web_search_tool_result", tool_use_id: id, content: error ? { type: "web_search_tool_result_error", error_code: error } : results.map((r) => ({ type: "web_search_result", url: r.url, title: r.title, encrypted_content: "ZmFrZQ==", page_age: null })) }
  ];
}
/**
 * 실제 API의 규칙: 결과가 없는 서버 도구 호출 뒤의 사용자 말에는 tool_result만 올 수 있다. 어기면 400.
 * (문서: Server tools → Mixing server tools and client tools in one turn)
 */
function checkOpenServerCalls(messages: ModelRequest["messages"]): void {
  type Loose = { type: string; id?: string; name?: string; tool_use_id?: string };
  const blocksOf = (message: ModelRequest["messages"][number]) => (typeof message.content === "string" ? [{ type: "text" }] : message.content) as unknown as Loose[];
  const answered = new Set(messages.flatMap(blocksOf).map((block) => block.tool_use_id));
  messages.forEach((message, at) => {
    const open = message.role === "assistant" ? blocksOf(message).find((block) => block.type === "server_tool_use" && !answered.has(block.id)) : undefined;
    if (open && messages.slice(at + 1).some((next) => next.role === "user" && blocksOf(next).some((block) => block.type !== "tool_result"))) throw new Error(`400 messages.${at}: \`${open.name}\` tool use with id \`${open.id}\` was found without a corresponding \`${open.name}_tool_result\` block`);
  });
}
/** 가짜 링크 읽기 한 번 */
export function fakeWebFetch(url: string, title: string, text: string, error?: string): unknown[] {
  const id = `srvtoolu_fake_${++fakeSeq}`;
  return [
    { type: "server_tool_use", id, name: "web_fetch", input: { url } },
    { type: "web_fetch_tool_result", tool_use_id: id, content: error ? { type: "web_fetch_tool_result_error", error_code: error } : { type: "web_fetch_result", url, retrieved_at: "2026-12-07T00:00:00Z", content: { type: "document", title, source: { type: "text", media_type: "text/plain", data: text }, citations: { enabled: true } } } }
  ];
}
/** 인용이 달린 글 블록 */
export const fakeCitedText = (text: string, url: string, title: string): unknown => ({ type: "text", text, citations: [{ type: "web_search_result_location", url, title, cited_text: text.slice(0, 40), encrypted_index: "ZmFrZQ==" }] });

export function scriptedModel(steps: ScriptStep[], id = "scripted"): WebAiModel & { calls: ModelRequest[] } {
  const calls: ModelRequest[] = [];
  let index = 0;
  let toolSeq = 0;
  return {
    id,
    calls,
    async call(request, onText, onEvent) {
      calls.push({ ...request, messages: structuredClone(request.messages) });
      checkOpenServerCalls(request.messages);
      const raw = steps[Math.min(index++, steps.length - 1)];
      let step = typeof raw === "function" ? raw(request) : raw;
      if (step.fail) throw new Error(step.fail);
      // 도구를 못 부르는 호출(상한에 닿아 마지막 답을 쓰는 호출)에서는 실제 모델처럼 글로만 답한다.
      // 정해진 응답이 도구만 부르는 것이면 한 줄 답으로 바꾼다. 함수로 준 응답은 요청을 보고 스스로 정했으므로 도구만 뗀다.
      if (request.noTools && step.tools?.length) step = { ...step, tools: [], ...(typeof raw === "function" || step.text ? {} : { text: "여기까지 한 것을 정리했어요." }) };
      // 연습 모드에서 진행 표시(생각하는 중 → 도구 → 답을 쓰는 중)를 눈으로 볼 수 있게, 응답마다 잠깐 기다릴 수 있다. 기본은 기다리지 않는다.
      const pause = Number(process.env.WEB_AI_MOCK_STEP_MS) || 0;
      if (pause > 0 && id === "mock") await new Promise((resolve) => setTimeout(resolve, Math.min(pause, 5000)));
      const content: Anthropic.ContentBlock[] = [];
      const say = (text: string) => { for (const piece of text.match(/[\s\S]{1,40}/g) ?? []) onText(piece); };
      for (const item of step.content ?? []) {
        const block = structuredClone(item) as { type?: string; text?: string; name?: string; input?: unknown };
        if (block.type === "text" && block.text) say(block.text);
        if (block.type === "server_tool_use") { onEvent?.({ type: "server_tool", name: block.name ?? "", input: block.input }); if (step.waitMs) await new Promise((resolve) => setTimeout(resolve, step.waitMs)); }
        content.push(block as Anthropic.ContentBlock);
      }
      if (step.text) {
        say(step.text);
        content.push({ type: "text", text: step.text, citations: null } as Anthropic.TextBlock);
      }
      for (const tool of step.tools ?? []) content.push({ type: "tool_use", id: `toolu_fake_${++toolSeq}`, name: tool.name, input: tool.input } as Anthropic.ToolUseBlock);
      const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ...step.usage };
      return { content, stopReason: step.stopReason ?? (step.tools?.length ? "tool_use" : "end_turn"), usage, container: step.container ?? null, ...(step.cleared ? { cleared: step.cleared } : {}) };
    }
  };
}
