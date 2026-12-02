import type Anthropic from "@anthropic-ai/sdk";
import { callTool } from "../mcp-tools";
import type { ToolContext } from "../tool-kit";
import type { ModelRequest, WebAiModel } from "./model";
import { addUse, costUsd, noUse, type Price, type TokenUse } from "./pricing";

// 서버에서 도는 도구 사용 고리. 모델이 도구를 부르면 커넥터와 똑같이 callTool로 실행하고,
// 결과(거절 포함)를 그대로 돌려줘 모델이 스스로 고치게 한다. 연결 앱(src/agent.mjs runTurn)과 같은 일을
// 사용자 컴퓨터 대신 서버가 한다.
//
// 한 턴의 상한 세 가지(도구 호출 수, 비용, 시간) 중 하나에 닿으면 모델을 더 부르지 않고
// "여기까지 했어요, 이어서 할까요?"로 사람에게 넘긴다.

export type TurnLimits = { maxToolCalls: number; maxUsd: number; maxMs: number; maxTokensPerCall: number };
export type StopReason = "tools" | "budget" | "time" | "refusal" | "max_tokens";
export type TurnResult = { text: string; stopped: StopReason | null; toolCalls: Array<{ name: string; ok: boolean; error?: string }>; use: TokenUse; usd: number; rounds: number; /** 모델 호출이 실패했으면 그 오류. 그 전까지 쓴 비용은 use·usd에 남는다 */ error?: unknown };

const num = (name: string, fallback: number) => { const raw = process.env[name]; const value = raw === undefined || raw.trim() === "" ? fallback : Number(raw); return Number.isFinite(value) && value > 0 ? value : fallback; };
export function turnLimits(instruction = false): TurnLimits {
  return {
    maxToolCalls: num(instruction ? "WEB_AI_INSTRUCTION_MAX_TOOL_CALLS" : "WEB_AI_MAX_TOOL_CALLS", instruction ? 32 : 16),
    maxUsd: num(instruction ? "WEB_AI_INSTRUCTION_MAX_USD" : "WEB_AI_MAX_TURN_USD", instruction ? 2 : 0.5),
    maxMs: num(instruction ? "WEB_AI_INSTRUCTION_MAX_SECONDS" : "WEB_AI_MAX_TURN_SECONDS", instruction ? 480 : 180) * 1000,
    maxTokensPerCall: num("WEB_AI_MAX_OUTPUT_TOKENS", 8000)
  };
}

const MAX_RESULT_CHARS = 60_000;
/** 도구 결과의 데이터 부분은 들여쓰기 없이 보낸다(같은 내용, 토큰은 덜 든다) */
export function toolResultText(result: Awaited<ReturnType<typeof callTool>>): string {
  let text = result.content.map((part) => part.text).join("\n");
  if (result.structuredContent) {
    const pretty = JSON.stringify(result.structuredContent, null, 2);
    if (text.includes(pretty)) text = text.replace(pretty, JSON.stringify(result.structuredContent));
  }
  // WEB_AI_TOOL_RESULT_MAX_CHARS: 성공한 도구 결과를 이만큼만 돌려준다(비용 줄이기 선택지, 기본은 줄이지 않음).
  // 거절은 언제나 다 돌려준다(고치려면 이유를 다 읽어야 한다). 줄이면 모델이 프로젝트 요약을 덜 보고, 필요하면 get_project를 다시 부른다.
  const cap = result.isError ? MAX_RESULT_CHARS : Math.min(MAX_RESULT_CHARS, Number(process.env.WEB_AI_TOOL_RESULT_MAX_CHARS) || MAX_RESULT_CHARS);
  const body = text.length > cap ? `${text.slice(0, cap)}\n…(길어서 줄였어요. 전체는 get_project로 볼 수 있어요)` : text;
  return `${result.isError ? "[거절됨] " : ""}${body}`;
}

const approxTokens = (value: unknown) => Math.ceil(JSON.stringify(value ?? "").length / 2);

export const STOP_TEXT: Record<StopReason, string> = {
  tools: "한 번에 할 수 있는 만큼 도구를 썼어요.",
  budget: "이번 답에 쓸 수 있는 비용만큼 썼어요.",
  time: "이번 답에 쓸 수 있는 시간을 다 썼어요.",
  refusal: "이 요청은 이어서 답하기 어려워요. 다르게 말해 주시면 다시 해 볼게요.",
  max_tokens: "답이 길어져 중간에 멈췄어요."
};

export async function runToolLoop(input: {
  model: WebAiModel;
  price: Pick<Price, "input" | "output" | "cacheRead" | "cacheWrite">;
  system: Anthropic.TextBlockParam[];
  tools: Anthropic.Tool[];
  history: Anthropic.MessageParam[];
  user: Anthropic.MessageParam["content"];
  context: ToolContext;
  limits: TurnLimits;
  onDelta: (text: string) => void;
  onStatus: (text: string) => void;
  signal?: AbortSignal;
  now?: () => number;
}): Promise<TurnResult> {
  const now = input.now ?? Date.now;
  const started = now();
  const titles = new Map(input.tools.map((tool) => [tool.name, (tool.description ?? tool.name).split(". ")[0]]));
  const messages: Anthropic.MessageParam[] = [...input.history, { role: "user", content: input.user }];
  const toolCalls: TurnResult["toolCalls"] = [];
  let use = noUse();
  let usd = 0;
  let full = "";
  let rounds = 0;
  let stopped: StopReason | null = null;
  let lastInput = approxTokens(input.system) + approxTokens(input.tools) + approxTokens(messages);
  let pending = 0;

  const finish = (reason: StopReason | null): TurnResult => {
    stopped = reason;
    return { text: full, stopped, toolCalls, use, usd, rounds };
  };

  for (;;) {
    if (now() - started > input.limits.maxMs) return finish("time");
    // 다음 호출의 어림: 앞서 읽은 것은 캐시로, 새로 붙은 것은 캐시 쓰기로, 출력은 상한의 절반을 쓴다고 본다.
    // 첫 호출은 캐시가 비어 있다고 보고 전부 캐시 쓰기로 센다. 어림이 남은 몫을 넘으면 부르지 않는다.
    const expectedOutput = Math.ceil(input.limits.maxTokensPerCall / 2);
    const projected = rounds === 0
      ? costUsd(input.price, { input: 0, output: expectedOutput, cacheRead: 0, cacheWrite: lastInput })
      : costUsd(input.price, { input: 0, output: expectedOutput, cacheRead: lastInput, cacheWrite: pending });
    if (usd + projected > input.limits.maxUsd) return finish("budget");

    // 마지막 메시지에 캐시 표시를 달아, 같은 턴의 다음 호출이 앞부분을 캐시에서 읽게 한다.
    const request: ModelRequest = { system: input.system, tools: input.tools, messages: withCacheMark(messages), maxTokens: input.limits.maxTokensPerCall, signal: input.signal };
    let streamed = "";
    let reply: Awaited<ReturnType<WebAiModel["call"]>>;
    try {
      reply = await input.model.call(request, (delta) => { if (!streamed && full) input.onDelta("\n\n"); streamed += delta; input.onDelta(delta); });
    } catch (error) {
      if (streamed) full += (full ? "\n\n" : "") + streamed;
      return { ...finish(null), error };
    }
    rounds += 1;
    use = addUse(use, reply.usage);
    usd = costUsd(input.price, use);
    lastInput = reply.usage.input + reply.usage.cacheRead + reply.usage.cacheWrite + reply.usage.output;
    const text = reply.content.filter((block): block is Anthropic.TextBlock => block.type === "text").map((block) => block.text).join("");
    if (text) full += (full ? "\n\n" : "") + text;
    if (reply.stopReason === "refusal") return finish("refusal");
    const calls = reply.content.filter((block): block is Anthropic.ToolUseBlock => block.type === "tool_use");
    if (!calls.length || reply.stopReason !== "tool_use") return finish(reply.stopReason === "max_tokens" ? "max_tokens" : null);

    messages.push({ role: "assistant", content: reply.content as Anthropic.ContentBlockParam[] });
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of calls) {
      // 상한을 넘는 호출은 실행하지 않고, 그렇다고 모델에게 알린다(다음 호출은 하지 않는다).
      if (toolCalls.length >= input.limits.maxToolCalls) { results.push({ type: "tool_result", tool_use_id: call.id, content: "이번 턴의 도구 호출 상한에 닿아 실행하지 않았어요.", is_error: true }); continue; }
      input.onStatus(titles.get(call.name) ?? call.name);
      const result = await callTool(call.name, call.input, input.context);
      const text = toolResultText(result);
      toolCalls.push({ name: call.name, ok: !result.isError, ...(result.isError ? { error: text.slice(0, 400) } : {}) });
      results.push({ type: "tool_result", tool_use_id: call.id, content: text, ...(result.isError ? { is_error: true } : {}) });
    }
    messages.push({ role: "user", content: results });
    pending = approxTokens(reply.content) + approxTokens(results);
    if (toolCalls.length >= input.limits.maxToolCalls) return finish("tools");
  }
}

/** 마지막 메시지의 마지막 블록에만 캐시 표시를 단 사본 (원본은 그대로 둔다) */
function withCacheMark(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  if (!messages.length) return messages;
  const last = messages[messages.length - 1];
  const blocks: Anthropic.ContentBlockParam[] = typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...last.content];
  if (!blocks.length) return messages;
  const tail = blocks[blocks.length - 1] as Anthropic.ContentBlockParam & { cache_control?: Anthropic.CacheControlEphemeral };
  blocks[blocks.length - 1] = { ...tail, cache_control: { type: "ephemeral" } } as Anthropic.ContentBlockParam;
  return [...messages.slice(0, -1), { ...last, content: blocks }];
}
