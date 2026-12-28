import { isJoRecord } from "../jo";
import type { ChatMessage } from "../project-types";
import { CONTEXT_MARK } from "./stuck";

// 만들기 단계에서 물은 것과 그 답. 대화는 하나이고(채팅에도 그대로 남는다), 여기서는 그 단계의 것만 골라 단계 안에 보인다.
// 납땜하던 사람이 답을 찾으러 채팅을 뒤지지 않게 한다. 저장하는 것은 없다.

export type StepTalk = { id: string; stepId: string; question: string; at: string; answer: string | null; /** 막혔어요로 보낸 것 */ stuck: boolean };

/** 답이 이만큼 안 오면 기다리는 것으로 치지 않는다(그사이 멈춘 답) */
export const TALK_WAIT_MS = 20 * 60_000;

/** 단계에서 보낸 말들. 오래된 것부터 */
export function stepTalks(messages: ChatMessage[] | undefined): StepTalk[] {
  // 뒤에서 도는 일이 남긴 말은 답이 아니다
  const own = (messages ?? []).filter((m) => (m.channel ?? "main") === "main" && !m.auto && !isJoRecord(m) && !("behind" in m && m.behind));
  return own.flatMap((m, i): StepTalk[] => {
    if (m.role !== "user") return [];
    const [said, context] = m.text.split(CONTEXT_MARK); if (!context) return [];
    const id = /(?:물음|막힘) id: (\S+)/.exec(context)?.[1], stepId = /^단계 .*\[([^\]]+)\]$/m.exec(context)?.[1]; if (!id || !stepId) return [];
    const next = own.findIndex((x, k) => k > i && x.role === "user"), answer = own.slice(i + 1, next < 0 ? undefined : next).filter((x) => x.role === "assistant" && x.text.trim()).map((x) => x.text.trim()).join("\n\n");
    return [{ id, stepId, question: said.replace(/\n\(사진을 함께 보냈어요\)/, "").replace(/^막혔어요: /, "").replace(/\n내 말: /, " · ").trim(), at: m.createdAt, answer: answer || null, stuck: /막힘 id: /.test(context) }];
  });
}
/** 지금 단계에 보일 것: 이 단계에서 물은 것과, 물어 놓고 다음 단계로 넘어온 마지막 물음 */
export function talksFor(all: StepTalk[], stepId: string, carried: string | null = null, now = Date.now()): StepTalk[] {
  const last = all.at(-1);
  return all.filter((t) => t.stepId === stepId || t.id === carried || (t === last && !t.answer && now - Date.parse(t.at) < TALK_WAIT_MS));
}
/** 흘러오는 답이 이 물음의 것인가 */
export const isTalkOf = (talk: { id: string }, said: string) => new RegExp(`(?:물음|막힘) id: ${talk.id}(?:\\s|$)`).test(said);
