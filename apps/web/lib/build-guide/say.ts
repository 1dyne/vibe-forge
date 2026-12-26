// 짧은 말 두 조각("화면이 깜깜해요" + "선을 봐요")을 자연스러운 해요체 한 문장으로 잇는다. 계산만 한다.

const batchim = (c: string) => { const k = c.charCodeAt(0) - 0xac00; return k >= 0 && k < 11172 ? k % 28 : 0; };
/** 준말의 끝 글자에서 '-면' 앞에 오는 꼴: 헷갈려요 → 헷갈리, 켜져요 → 켜지 */
const OPEN: Record<string, string> = { 려: "리", 져: "지", 여: "이", 쳐: "치", 겨: "기", 펴: "펴", 켜: "켜", 와: "오", 봐: "보", 춰: "추", 줘: "주", 꿔: "꾸", 워: "우", 둬: "두", 커: "크", 꺼: "끄", 써: "쓰", 떠: "뜨", 돼: "되", 해: "하", 달라: "다르", 몰라: "모르", 빨라: "빠르", 눌러: "누르", 흘러: "흐르", 아파: "아프", 나빠: "나쁘", 바빠: "바쁘" };
/** "화면이 깜깜해요" → "화면이 깜깜하면". 바꿀 수 없으면 null */
export function whenIt(text: string): string | null {
  const t = text.trim().replace(/[.。!]+$/, "");
  if (/(이에요|예요)$/.test(t)) return t.replace(/이에요$/, "이면").replace(/예요$/, "면");
  if (!/요$/.test(t)) return null;
  const s = t.slice(0, -1), last = s.slice(-1), prev = s.slice(-2, -1);
  for (const n of [2, 1]) { const to = OPEN[s.slice(-n)]; if (to) return `${s.slice(0, -n)}${to}면`; }
  if ((last === "아" || last === "어") && /[가-힣]/.test(prev)) {
    const b = batchim(prev); if (!b) return `${s.slice(0, -1)}면`;
    // ㄹ 받침 뒤에는 '으'가 없다: 흔들어요 → 흔들면
    return `${s.slice(0, -1)}${b === 8 ? "면" : "으면"}`;
  }
  return /[가-힣]/.test(last) && !batchim(last) ? `${s}면` : null;
}
/** 문제가 될 때의 모습과 살펴볼 것을 한 문장으로: "화면이 깜깜하면 모듈 글자와 선을 하나씩 맞춰 봐요." */
export function troubleLine(symptom: string, check: string): string {
  const end = (t: string) => (t && !/[.!?]$/.test(t) ? `${t}.` : t), a = symptom.trim().replace(/[.。]+$/, ""), b = check.trim();
  if (!b) return end(a);
  const when = whenIt(a);
  return when ? end(`${when} ${b}`) : `${end(a)} ${end(b)}`;
}

const TRY: Array<[RegExp, string]> = [[/다가오면$/, "다가가 봐요"], [/(누르|눌르)면$/, "눌러 봐요"], [/만지면$/, "만져 봐요"], [/쓰다듬으면$/, "쓰다듬어 봐요"], [/흔들면$/, "흔들어 봐요"], [/두드리면$/, "두드려 봐요"], [/기울이면$/, "기울여 봐요"], [/올리면$/, "올려 봐요"], [/돌리면$/, "돌려 봐요"], [/들면$/, "들어 봐요"], [/대면$/, "대 봐요"], [/놓으면$/, "놓아 봐요"], [/하면$/, "해 봐요"]];
/** 설계의 동작 한 문장("다가오면 손을 흔들어요")을 해 볼 일과 나와야 할 반응으로. 사람이 할 일이 없으면 지켜본다 */
export function tryLine(behavior: string): string {
  const t = behavior.trim().replace(/[.。]+$/, ""), cut = /^(.+?면),? (.+)$/.exec(t), hit = cut && TRY.find(([re]) => re.test(cut[1]));
  const good = (x: string) => { const w = whenIt(x); return w ? `${w} 잘된 거예요.` : `${x}.`; };
  return hit ? `${cut![1].replace(hit[0], hit[1])}. ${good(cut![2])}` : `가만히 두고 봐요. ${good(t)}`;
}
