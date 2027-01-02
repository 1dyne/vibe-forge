// 대장이 할 일을 남기고 답을 끝냈는가("다음 차례에 하우징 계획을 고칠게요", "이어서 해 주세요라고 보내면").
// 그 말을 눌러서 이어 갈 단추가 없으면 사람은 무엇을 해야 하는지 모른다. 화면은 이럴 때 '이어서 하기'를 마지막 답 아래에 둔다.

export const CONTINUE_TEXT = "이어서 해 주세요. 남겨 둔 일을 지금 끝내 주세요.";

const WILL = "(?:할게요|할께요|하겠습니다|하겠어요|[가-힣]+(?:을|를)?게요|드릴게요|[가-힣]*겠(?:어요|습니다)|(?:할|고칠|마칠|이어 갈|이어갈)\\s*예정이에요)";
const LATER = new RegExp(`(?:다음\\s*(?:차례|턴|답|번)|이어서|이어지는\\s*답)(?:에서|에는|에|에선)?[^.!?\\n]{0,60}${WILL}`);
const ASKED = /["“'‘]이어서 (?:해|진행해) 주세요["”'’]/;
/** 물음으로 끝난 답은 사람이 답할 차례라 세지 않는다 */
export function leavesWork(text: string): boolean {
  const tail = text.trim().slice(-600);
  if (/[?？]\s*$/.test(tail)) return false;
  return ASKED.test(tail) || LATER.test(tail);
}
