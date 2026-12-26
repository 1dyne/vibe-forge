// 대장의 답에 들어 있는 선택지를 찾아낸다. 화면은 이것을 누르는 칩으로 보여 주고, 누르면 그 답을 보낸다.
// 사람이 "1번", "2-나"처럼 번호를 타자로 치지 않게 하려는 것이다. 계산만 한다(브라우저와 테스트가 같이 읽는다).
//
// 선택지로 보는 것: 묻는 줄(물음표로 끝나거나 '골라', '어느', '어떤'이 든 줄) 바로 아래에
// 짧은 목록 줄(-, •, 1., 가., a), ①)이 두 개 넘게 이어질 때. 설명 목록(긴 줄, 묻는 줄이 없는 목록)은 건드리지 않는다.

export const AUTO_CHOICE = "알아서 정해 주세요";
export type ChoiceGroup = { /** 묻는 줄 (표시를 뗀 것) */ question: string; options: string[] };

const ITEM = /^(\s*)((?:[-•·*▪◦])|\d{1,2}[.)]|\(\d{1,2}\)|[a-zA-Z][.)]|[가-하][.)]|[①-⑳]|[㉠-㉭])\s*(.+)$/;
const ASKS = /[?？]\s*$|골라|어느|어떤 |선택|중에서|중 하나|정해 주세요|알려 주세요/;
const MAX_LABEL = 44;
const clean = (text: string) => text.replace(/\*\*/g, "").replace(/`/g, "").replace(/\s+/g, " ").trim();
/** "5kg까지 — 지금 그대로" 같은 줄에서 칩에 쓸 짧은 이름: 줄표·괄호 설명 앞까지 */
const label = (text: string) => { const t = clean(text); const head = t.split(/\s+[—–-]\s+|:\s+/)[0].replace(/\s*\([^)]*\)\s*$/, "").trim(); return (head.length >= 2 ? head : t).replace(/[.。]$/, ""); };

type Line = { indent: number; /** 목록 표시의 갈래: 번호(num)·글머리(dot)·없음(글 줄) */ mark: "num" | "dot" | null; text: string; blank: boolean };
function parse(raw: string): Line {
  if (!raw.trim()) return { indent: 0, mark: null, text: "", blank: true };
  // 굵게(**) 표시가 번호 앞에 붙은 줄도 번호 줄로 읽는다 (**1. 묻는 말?**)
  const m = ITEM.exec(raw.replace(/^(\s*)\*\*(?=\S)/, "$1"));
  // "1.5kg"처럼 번호가 아닌 숫자, 글머리 뒤에 빈칸이 없는 "-5도"는 글 줄이다
  if (m && (/\s/.test(raw.replace(/^(\s*)\*\*/, "$1").slice(m[1].length + m[2].length, m[1].length + m[2].length + 1)) || /[①-⑳㉠-㉭]/.test(m[2]))) return { indent: m[1].replace(/\t/g, "  ").length, mark: /^[-•·*▪◦]$/.test(m[2]) ? "dot" : "num", text: m[3], blank: false };
  return { indent: raw.match(/^\s*/)![0].length, mark: null, text: raw.trim(), blank: false };
}
/** 한 줄에 나란히 적은 선택지: "A · B · C", "A / B / C", "(A, B, C 중에서)" */
function inline(text: string): string[] {
  const t = clean(text).replace(/^[([]\s*|\s*[)\]]$/g, "");
  for (const sep of [/\s+[·•|]\s+/, /\s+\/\s+/]) { const parts = t.split(sep).map((x) => x.trim().replace(/^[·•]\s*/, "")).filter(Boolean); if (parts.length >= 2 && parts.length <= 6 && parts.every((x) => x.length <= 24 && !/[?？]$/.test(x))) return parts; }
  return [];
}

/**
 * 선택지 찾기. 묻는 줄은 글 줄이어도, 번호 줄(1. … ?)이어도 된다. 선택지는 그 아래의
 * - 목록 줄(글머리·번호·①·가.·a) 어느 것이든). 묻는 줄이 번호 줄이면 더 들여 쓴 줄이나 다른 갈래(글머리)의 줄
 * - 한 줄에 나란히 적은 것(· / 로 나눈 것). 묻는 줄의 물음표 뒤에 이어 적은 것도 읽는다
 */
export function replyChoices(text: string, maxGroups = 3): ChoiceGroup[] {
  const lines = text.split("\n").map(parse);
  const groups: ChoiceGroup[] = [];
  const push = (questionText: string, options: string[]) => {
    const question = clean(questionText.replace(/^\s*#+\s*/, ""));
    const labels = options.map(label);
    if (options.length < 2 || options.length > 6 || !question || !ASKS.test(question)) return false;
    if (labels.some((l) => l.length > MAX_LABEL || l.length < 1 || /[?？]$/.test(l)) || new Set(labels).size !== labels.length) return false;
    const auto = labels.find((l) => /알아서|잘 모르겠|모르겠어요|맡길게/.test(l));
    groups.push({ question: question.replace(/[?？]\s*$/, "").slice(0, 60), options: [...labels.filter((l) => l !== auto), auto ?? AUTO_CHOICE] });
    return true;
  };
  let i = 0;
  while (i < lines.length && groups.length < maxGroups) {
    const q = lines[i];
    if (q.blank) { i++; continue; }
    // 물음표 뒤에 이어 적은 선택지: "…가지고 계신가요? · 이미 있어요 · 사야 해요"
    const tail = /^(.*?[?？])\s*[·•:(]?\s*(.+)$/.exec(clean(q.text));
    if (tail && inline(tail[2]).length && push(tail[1], inline(tail[2]))) { i++; continue; }
    // 아래로 이어지는 선택지 줄
    let j = i + 1; while (j < lines.length && lines[j].blank) j++;
    const first: Line | undefined = lines[j];
    const isOption = (l: Line | undefined): boolean => !!l && !l.blank && !!l.mark && (q.mark ? l.indent > q.indent || (l.mark !== q.mark && l.indent >= q.indent) : true) && (!first?.mark || (l.mark === first.mark && l.indent === first.indent));
    if (first && isOption(first)) {
      const options: string[] = []; let k = j;
      while (k < lines.length && (isOption(lines[k]) || (lines[k].blank && isOption(lines[k + 1])))) { if (!lines[k].blank) options.push(lines[k].text); k++; }
      if (push(q.text, options)) { i = k; continue; }
    } else if (first && !first.mark && inline(first.text).length && push(q.text, inline(first.text))) { i = j + 1; continue; }
    i++;
  }
  return groups;
}

/** 고른 답을 대장에게 보낼 글로. 묻는 것이 하나면 답만, 여럿이면 무엇에 대한 답인지 함께 */
export function choiceAnswer(groups: ChoiceGroup[], picked: Record<number, string>): string {
  if (groups.length === 1) return picked[0] ?? "";
  return groups.map((g, index) => picked[index] ? `${g.question}: ${picked[index]}` : "").filter(Boolean).join("\n");
}
