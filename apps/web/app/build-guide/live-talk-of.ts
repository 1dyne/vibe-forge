import type { TurnProgress } from "../../lib/turn-progress";
import type { LiveTalk } from "./step-talk";

/** 대화 입력칸이 흘려 주는, 지금 돌고 있는 답 */
export type TurnNow = { user: string; text: string; step?: string; waiting?: string | null; progress?: TurnProgress };
/** 지금 도는 도구. 도구는 눈 깜짝할 새 끝나고 그 결과를 읽는 데 오래 걸리므로, 답을 쓰기 전까지는 방금 한 일을 지금 하는 일로 본다 */
function stepNow(progress?: TurnProgress): string {
  const steps = progress?.steps ?? [], last = steps.at(-1);
  return steps.filter((x) => x.state === "run").at(-1)?.label ?? (last?.state === "ok" && progress!.phase !== "write" ? last.label : "");
}
/** 그 답을 단계 안에 그릴 모양으로. 하는 일은 실제로 온 진행에서만 읽는다 */
export const liveTalkOf = (id: string, now: TurnNow): LiveTalk => ({
  id, text: now.text, steps: now.progress?.steps ?? [],
  step: stepNow(now.progress),
  hold: now.waiting ? "app" : now.step === "허락을 기다리는 중" ? "web" : null
});
