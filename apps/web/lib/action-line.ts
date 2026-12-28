// 화면의 단추가 대신 보낸 말("설계를 만들어 주세요", "조립 가이드를 만들어 주세요")은 사람이 쓴 말이 아니다.
// 대화에는 내 말풍선이 아니라 '무엇을 눌렀는지' 한 줄로 보인다. 순수 계산만 둔다(그리는 쪽은 app/project-workspace.tsx).

type Said = { role: "user" | "assistant"; text: string; button?: boolean; auto?: boolean; attachments?: unknown[] };

/** 표시(button)가 생기기 전에 저장된 말도 알아본다: 단추가 보내는 정해진 문장의 첫머리 */
const KNOWN_HEADS = ["설계를 만들어 주세요.", "설계를 이어서 만들어 주세요.", "조립 가이드를 만들어 주세요", "내 조립 설명서를 만들어 주세요.", "설계에서 고칠 곳을 고쳐 주세요.", "뽑을 조각을 다시 맞춰 주세요."];
/** 정해진 문장 → 눌린 단추의 이름 */
const PRESSED: Array<[string, string]> = [["설계를 만들어 주세요.", "설계 받기"], ["설계를 이어서 만들어 주세요.", "이어서 설계"], ["조립 가이드를 만들어 주세요", "조립 가이드 받기"], ["내 조립 설명서를 만들어 주세요.", "조립 설명서 받기"], ["설계에서 고칠 곳을 고쳐 주세요.", "고칠 곳 고치기"], ["뽑을 조각을 다시 맞춰 주세요.", "모양 다시 맞추기"]];
const MAX = 44;

/** 이 말이 단추가 보낸 것이면 대화에 적을 한 줄. 사람이 쓴 말이면 null */
export function actionLine(message: Said): string | null {
  if (message.role !== "user" || message.auto || message.attachments?.length) return null;
  const head = message.text.split("\n\n— 달그락이 붙인 맥락 —")[0].split("\n")[0].trim();
  if (!message.button && !KNOWN_HEADS.some((k) => message.text.startsWith(k))) return null;
  // 만들기 단계의 물음 칸에 사람이 직접 쓴 말이다: 누른 것 한 줄로 줄이지 않고 내 말풍선으로 보인다
  if (/\n물음 id: \S+/.test(message.text)) return null;
  // 대신 보낸 문장이 아니라 사람이 누른 단추의 이름을 적는다("설계를 이어서 만들어 주세요"는 사람이 한 말처럼 읽힌다)
  const pressed = PRESSED.find(([start]) => message.text.startsWith(start));
  if (pressed) return pressed[1];
  // 물음 여러 개에 칩으로 답한 것("물음: 답" 줄이 여럿): 첫 답만 적으면 나머지 답이 사라진 것처럼 보인다. 고른 답을 모두 적는다.
  const answers = message.text.split("\n\n")[0].split("\n").map((l) => l.trim()).filter(Boolean);
  if (answers.length > 1 && answers.every((l) => /[:：]\s*\S/.test(l))) {
    const all = answers.map((l) => l.slice(l.search(/[:：]/) + 1).trim()).join(" · ");
    return all.length > 120 ? `${all.slice(0, 119)}…` : all;
  }
  const line = head.replace(/[.。]\s*$/, "").replace(/\s*모르는 건 묻지 말고.*$/, "");
  return line.length > MAX ? `${line.slice(0, MAX - 1)}…` : line;
}
