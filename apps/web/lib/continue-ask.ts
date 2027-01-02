import { designStalled, primaryFor, type Primary } from "./forge-tabs";
import { isJoRecord } from "./jo";
import type { ChatMessage, LocalProject } from "./project-types";
import { RESUME_LABEL } from "./web-ai/design-text";
import { instructionState } from "./web-ai/instruction";

// 대장이 할 일을 남기고 답을 끝냈는가("다음 차례에 하우징 계획을 고칠게요", "이어서 해 주세요라고 보내면").
// 그 말을 눌러서 이어 갈 단추가 없으면 사람은 무엇을 해야 하는지 모른다. 화면은 이럴 때 '이어서 하기'를 마지막 답 아래에 둔다.

export const CONTINUE_TEXT = "이어서 해 주세요. 남겨 둔 일을 지금 끝내 주세요.";

const WILL = "(?:할게요|할께요|하겠습니다|하겠어요|[가-힣]+(?:을|를)?게요|드릴게요|[가-힣]*겠(?:어요|습니다)|(?:할|고칠|마칠|이어 갈|이어갈)\\s*예정이에요)";
const LATER = new RegExp(`(?:다음\\s*(?:차례|턴|답|번)|이어서|이어지는\\s*답)(?:에서|에는|에|에선)?[^.!?\\n]{0,60}${WILL}`);
/** 단추의 이름을 대고 누르라고 한 말 ("답 아래의 '이어서 하기'를 누르는 거예요"). 이 말이 있으면 단추는 꼭 있어야 한다 */
const NAMED = /["“'‘「*]\s*이어서 하기\s*["”'’」*]|이어서 하기\s*(?:단추|버튼|(?:를|을)\s*(?:누|눌))/g;
const ASKED = /이어서 (?:해|진행해|고쳐) ?(?:주세요|달라고)/;
const NOT_NOW = /^[^.!?\n]{0,20}(?:않아도|안 눌러도|필요(?:는|가)? 없)/;
export const namesContinue = (text: string): boolean => [...text.matchAll(NAMED)].some((m) => !NOT_NOW.test(text.slice(m.index + m[0].length)));
/** 단추의 이름을 대지 않았으면, 물음으로 끝난 답은 사람이 답할 차례라 세지 않는다 */
export function leavesWork(text: string): boolean {
  if (namesContinue(text)) return true;
  const tail = text.trim().slice(-600);
  if (/[?？]\s*$/.test(tail)) return false;
  return ASKED.test(tail) || LATER.test(tail);
}

/** 대화의 마지막 말. 자동으로 적힌 기록(안전 검토를 했어요, 체크리스트)은 대장의 답 뒤에 붙어도 말로 세지 않는다 */
export const lastSaid = (messages: ChatMessage[]): ChatMessage | undefined => messages.filter((m) => !m.auto && !m.behind && !m.spec && !isJoRecord(m)).at(-1);

/** 마지막 답 아래(휴대폰은 상상하기의 모습 아래에도)에 둘 단추. resume = 끊긴 설계를 남은 조각부터, go = 남긴 일을 이어서 */
export type ContinueOffer = { kind: "resume"; label: string } | { kind: "go" };
/**
 * 대장이나 서버가 누르라고 한 단추는 늘 화면에 있어야 한다. shown은 지금 화면에 실제로 보이는 주 버튼이다:
 * 거기에 이미 '이어서 설계'가 있으면 또 두지 않는다. 없으면(회로까지 저장돼 '빌드 시작'이 그 자리에 있을 때, 탭 화면을 접었을 때) 여기에 둔다.
 */
export function continueOffer(project: LocalProject, messages: ChatMessage[], shown: Primary | null): ContinueOffer | null {
  const last = lastSaid(messages), run = project.designRun;
  if (last?.role !== "assistant" || run?.state === "queued" || (run?.state === "running" && !designStalled(project) && instructionState(project).pieces.some((p) => !p.done))) return null;
  const main = primaryFor(project, "imagine"), resumes = main?.act === "resume" && !main.disabled;
  const cut = (run?.state === "cut" || run?.state === "blocked") && project.workflow?.phase !== "workshop" && instructionState(project).pieces.some((p) => !p.done);
  if (resumes || cut) return shown?.act === "resume" && !shown.disabled ? null : { kind: "resume", label: resumes ? main.label : RESUME_LABEL };
  return leavesWork(last.text) ? { kind: "go" } : null;
}
