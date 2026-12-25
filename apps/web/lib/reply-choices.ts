// 대장의 답에 들어 있는 선택지를 찾아낸다. 화면은 이것을 누르는 칩으로 보여 주고, 누르면 그 답을 보낸다.
// 사람이 "1번", "2-나"처럼 번호를 타자로 치지 않게 하려는 것이다. 계산만 한다(브라우저와 테스트가 같이 읽는다).
//
// 선택지로 보는 것: 묻는 줄(물음표로 끝나거나 '골라', '어느', '어떤'이 든 줄) 바로 아래에
// 짧은 목록 줄(-, •, 1., 가., a), ①)이 두 개 넘게 이어질 때. 설명 목록(긴 줄, 묻는 줄이 없는 목록)은 건드리지 않는다.

export const AUTO_CHOICE = "알아서 정해 주세요";
export type ChoiceGroup = { /** 묻는 줄 (표시를 뗀 것) */ question: string; options: string[] };

const OPTION = /^\s*(?:[-•*]|\d{1,2}[.)]|[a-zA-Z][.)]|[가-하][.)]|[①-⑳])\s+(.+)$/;
const ASKS = /[?？]\s*$|골라|어느|어떤 |선택|중에서|중 하나|정해 주세요|알려 주세요/;
const MAX_LABEL = 44;
const clean = (text: string) => text.replace(/\*\*/g, "").replace(/`/g, "").replace(/\s+/g, " ").trim();
/** "5kg까지 — 지금 그대로" 같은 줄에서 칩에 쓸 짧은 이름: 줄표·괄호 설명 앞까지 */
const label = (text: string) => { const t = clean(text); const head = t.split(/\s+[—–-]\s+|:\s+/)[0].replace(/\s*\([^)]*\)\s*$/, "").trim(); return (head.length >= 2 ? head : t).replace(/[.。]$/, ""); };

export function replyChoices(text: string, maxGroups = 3): ChoiceGroup[] {
  const lines = text.split("\n");
  const groups: ChoiceGroup[] = [];
  let i = 0;
  while (i < lines.length && groups.length < maxGroups) {
    if (!OPTION.test(lines[i])) { i++; continue; }
    // 목록 한 덩어리
    const start = i; const options: string[] = [];
    while (i < lines.length && (OPTION.test(lines[i]) || (!lines[i].trim() && OPTION.test(lines[i + 1] ?? "")))) { const m = OPTION.exec(lines[i]); if (m) options.push(m[1]); i++; }
    // 바로 위의 글 줄이 묻는 줄이어야 한다
    let q = start - 1; while (q >= 0 && !lines[q].trim()) q--;
    const question = q >= 0 ? clean(lines[q].replace(/^\s*#+\s*/, "")).replace(/^\d{1,2}[.)]\s*/, "") : "";
    const labels = options.map(label);
    if (options.length < 2 || options.length > 6 || !question || OPTION.test(lines[q]) && !/^\s*\d{1,2}[.)]/.test(lines[q]) || !ASKS.test(question)) continue;
    if (labels.some((l) => l.length > MAX_LABEL || l.length < 1) || new Set(labels).size !== labels.length) continue;
    const auto = labels.find((l) => /알아서|잘 모르겠|모르겠어요|맡길게/.test(l));
    groups.push({ question: question.replace(/[?？]\s*$/, "").slice(0, 60), options: [...labels.filter((l) => l !== auto), auto ?? AUTO_CHOICE] });
  }
  return groups;
}

/** 고른 답을 대장에게 보낼 글로. 묻는 것이 하나면 답만, 여럿이면 무엇에 대한 답인지 함께 */
export function choiceAnswer(groups: ChoiceGroup[], picked: Record<number, string>): string {
  if (groups.length === 1) return picked[0] ?? "";
  return groups.map((g, index) => picked[index] ? `${g.question}: ${picked[index]}` : "").filter(Boolean).join("\n");
}
