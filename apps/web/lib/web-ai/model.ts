import Anthropic from "@anthropic-ai/sdk";
import type { TokenUse } from "./pricing";

// 모델 자리. 실제로는 Anthropic Messages API를 흘려 받고(stream), 테스트와 APP_MODE=mock에서는
// 정해진 응답(도구 호출 포함)을 내는 가짜를 세운다. 고리(loop.ts)는 이 모양만 안다.

export type ModelRequest = { system: Anthropic.TextBlockParam[]; tools: Anthropic.Tool[]; messages: Anthropic.MessageParam[]; maxTokens: number; signal?: AbortSignal };
export type ModelReply = { content: Anthropic.ContentBlock[]; stopReason: string | null; usage: TokenUse };
export type WebAiModel = { id: string; call(request: ModelRequest, onText: (delta: string) => void): Promise<ModelReply> };

export const useOf = (usage: Partial<Anthropic.Usage> | undefined): TokenUse => ({
  input: usage?.input_tokens ?? 0,
  output: usage?.output_tokens ?? 0,
  cacheRead: usage?.cache_read_input_tokens ?? 0,
  cacheWrite: usage?.cache_creation_input_tokens ?? 0
});

/**
 * Anthropic Messages API. 모델 이름은 환경 변수로만 받는다.
 * thinking은 보내지 않는다(최신 모델은 기본이 적응형이고, 예전 모델은 끈 상태가 기본).
 * 깊이는 WEB_AI_EFFORT(low·medium·high, 비우면 모델 기본)로만 고른다.
 */
export function anthropicModel(modelId: string, apiKey = process.env.ANTHROPIC_API_KEY): WebAiModel {
  if (!apiKey) throw new Error("ANTHROPIC_API_KEY is not configured");
  if (!modelId) throw new Error("web AI model ID is not configured");
  const client = new Anthropic({ apiKey, maxRetries: 2 });
  const effort = process.env.WEB_AI_EFFORT?.trim();
  return {
    id: modelId,
    async call(request, onText) {
      const body = {
        model: modelId,
        max_tokens: request.maxTokens,
        system: request.system,
        tools: request.tools,
        messages: request.messages,
        ...(effort ? { output_config: { effort } } : {})
      } as Anthropic.MessageStreamParams;
      const stream = client.messages.stream(body, { signal: request.signal });
      stream.on("text", (delta) => onText(delta));
      const message = await stream.finalMessage();
      return { content: message.content, stopReason: message.stop_reason, usage: useOf(message.usage) };
    }
  };
}

/** 정해진 차례대로 답하는 가짜 모델. 차례마다 글과 도구 호출을 줄 수 있다 */
export type ScriptReply = { text?: string; tools?: Array<{ name: string; input: unknown }>; usage?: Partial<TokenUse>; stopReason?: string; fail?: string };
export type ScriptStep = ScriptReply | ((request: ModelRequest) => ScriptReply);

export function scriptedModel(steps: ScriptStep[], id = "scripted"): WebAiModel & { calls: ModelRequest[] } {
  const calls: ModelRequest[] = [];
  let index = 0;
  let toolSeq = 0;
  return {
    id,
    calls,
    async call(request, onText) {
      calls.push({ ...request, messages: structuredClone(request.messages) });
      const raw = steps[Math.min(index++, steps.length - 1)];
      const step = typeof raw === "function" ? raw(request) : raw;
      if (step.fail) throw new Error(step.fail);
      const content: Anthropic.ContentBlock[] = [];
      if (step.text) {
        for (const piece of step.text.match(/[\s\S]{1,40}/g) ?? []) onText(piece);
        content.push({ type: "text", text: step.text, citations: null } as Anthropic.TextBlock);
      }
      for (const tool of step.tools ?? []) content.push({ type: "tool_use", id: `toolu_fake_${++toolSeq}`, name: tool.name, input: tool.input } as Anthropic.ToolUseBlock);
      const usage = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, ...step.usage };
      return { content, stopReason: step.stopReason ?? (step.tools?.length ? "tool_use" : "end_turn"), usage };
    }
  };
}
