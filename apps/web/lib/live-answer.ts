import type { ChatMessage } from "./project-types";

const flat = (text: string) => text.replace(/\s+/g, " ").trim();
/** 흐르던 답이 이미 대화에 적혔는가. 서버는 답을 먼저 적고 나서 끝났다고 알리므로, 그 사이에 기록을 새로 읽으면 둘 다 보인다 */
export function answerWritten(messages: Pick<ChatMessage, "id" | "role" | "text" | "auto" | "behind">[], live: { text: string; askId?: string | null }): boolean {
  const said = flat(live.text);
  const at = live.askId ? messages.findIndex((m) => m.id === live.askId) : -1;
  if (!said || at < 0) return false;
  // 답을 반만 받은 때에 첫머리가 같은 다른 글(다시 받기 전의 답 등)을 그 답으로 보지 않는다: 거의 다 흘러온 답만 견준다
  return messages.slice(at + 1).some((m) => { if (m.role !== "assistant" || m.auto || m.behind) return false; const kept = flat(m.text); return said.length >= kept.length * 0.9 && (said.startsWith(kept) || kept.startsWith(said)); });
}
