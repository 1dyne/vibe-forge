import type Anthropic from "@anthropic-ai/sdk";

/**
 * 마지막 사용자 메시지의 마지막 블록에만 캐시 표시를 단 사본 (원본은 그대로 둔다).
 * 모델이 낸 블록(assistant)에는 표시를 달지 않는다: 그 블록들은 받은 그대로 돌려보내야 한다.
 */
export function withCacheMark(messages: Anthropic.MessageParam[]): Anthropic.MessageParam[] {
  const at = messages.findLastIndex((message) => message.role === "user");
  if (at < 0) return messages;
  const last = messages[at];
  const blocks: Anthropic.ContentBlockParam[] = typeof last.content === "string" ? [{ type: "text", text: last.content }] : [...last.content];
  if (!blocks.length) return messages;
  const tail = blocks[blocks.length - 1] as Anthropic.ContentBlockParam & { cache_control?: Anthropic.CacheControlEphemeral };
  blocks[blocks.length - 1] = { ...tail, cache_control: { type: "ephemeral" } } as Anthropic.ContentBlockParam;
  return [...messages.slice(0, at), { ...last, content: blocks }, ...messages.slice(at + 1)];
}
