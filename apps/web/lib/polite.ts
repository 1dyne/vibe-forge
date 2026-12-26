// 만들기 화면의 글은 해요체 하나로 보인다. 달그락이 쓴 조립 가이드에 "둡니다", "꽂는다"가 섞이면 한 화면에 말투가 둘이 된다. 계산만 한다.

const VOWELS = ["ㅏ", "ㅐ", "ㅑ", "ㅒ", "ㅓ", "ㅔ", "ㅕ", "ㅖ", "ㅗ", "ㅘ", "ㅙ", "ㅚ", "ㅛ", "ㅜ", "ㅝ", "ㅞ", "ㅟ", "ㅠ", "ㅡ", "ㅢ", "ㅣ"];
const BIEUP = 17, NIEUN = 4, RIEUL = 8, SIOT = 19;
const split = (c: string) => { const n = c.charCodeAt(0) - 0xac00; return n < 0 || n > 11171 ? null : { lead: Math.floor(n / 588), vowel: Math.floor((n % 588) / 28), tail: n % 28 }; };
const join = (lead: number, vowel: number, tail = 0) => String.fromCharCode(0xac00 + lead * 588 + vowel * 28 + tail);

/** 규칙으로 나오지 않는 말: ㄹ이 빠진 말(만듭니다), 르로 끝나는 말, ㅅ·ㅂ이 바뀌는 말 */
const SPECIAL: Array<[RegExp, string]> = [
  [/만(?:듭니|든)다$/, "만들어요"], [/엽니다$|연다$/, "열어요"], [/겁니다$|건다$/, "걸어요"], [/답니다$|단다$/, "달아요"], [/풉니다$|푼다$/, "풀어요"], [/밉니다$|민다$/, "밀어요"], [/듭니다$|든다$/, "들어요"], [/돕니다$|돈다$/, "돌아요"], [/웁니다$/, "울려요"],
  [/누(?:릅니|른)다$/, "눌러요"], [/고(?:릅니|른)다$/, "골라요"], [/자(?:릅니|른)다$/, "잘라요"], [/바(?:릅니|른)다$/, "발라요"], [/흐(?:릅니|른)다$/, "흘러요"], [/다(?:릅니)다$/, "달라요"],
  [/잇(?:습니|는)다$/, "이어요"], [/뜨겁습니다$/, "뜨거워요"], [/가볍습니다$/, "가벼워요"], [/무겁습니다$/, "무거워요"], [/쉽습니다$/, "쉬워요"], [/어렵습니다$/, "어려워요"],
  [/(붙|줄|높|벌|조|기울|보|들|움직|돌|올|내|맞|끼|죽|녹)입니다$/, "$1여요"]
];
function ending(word: string): string {
  for (const [re, to] of SPECIAL) if (re.test(word)) return word.replace(re, to);
  // 이름 + 입니다
  if (/[가-힣A-Za-z0-9)]입니다$/.test(word)) { const noun = word.slice(0, -3), s = split(noun.slice(-1)); return noun + (s && !s.tail ? "예요" : "이에요"); }
  const long = /^(.*)([가-힣])(?:습니다|는다)$/.exec(word);
  if (long) { const s = split(long[2])!; if (!s.tail) return word; return `${long[1]}${long[2]}${[0, 2, 8].includes(s.vowel) && s.tail !== SIOT + 1 ? "아요" : "어요"}`; }
  const short = /^(.*)([가-힣])니다$/.exec(word) ?? /^(.*)([가-힣])다$/.exec(word);
  if (!short) return word;
  const s = split(short[2])!, bieup = /니다$/.test(word);
  if (s.tail !== (bieup ? BIEUP : NIEUN)) return word;
  const v = VOWELS[s.vowel], put = (to: string) => `${short[1]}${join(s.lead, VOWELS.indexOf(to))}요`;
  if (short[2] === (bieup ? "합" : "한")) return `${short[1]}해요`;
  if (v === "ㅗ") return put("ㅘ");
  if (v === "ㅜ") return put("ㅝ");
  if (v === "ㅡ") return put("ㅓ");
  if (v === "ㅣ") return put("ㅕ");
  if (v === "ㅚ") return put("ㅙ");
  if (v === "ㅟ") return `${short[1]}${join(s.lead, s.vowel)}어요`;
  return `${short[1]}${join(s.lead, s.vowel)}요`;
}
/** 문장 끝의 "-습니다"·"-는다"를 해요체로 바꾼다. 문장 가운데와 따옴표 안의 글은 그대로 둔다 */
export const polite = (text: string): string => text.replace(/([가-힣A-Za-z0-9()]*다)(?=[.!?]?(?:\s|$))/g, (w: string, _g: string, at: number) => {
  const rest = text.slice(at + w.length);
  // "보다 높게", "다 됐어요"처럼 문장의 끝이 아닌 '다'는 건드리지 않는다
  return /^[.!?]/.test(rest) || /^ \([^)]*\)\s*$/.test(rest) || !rest.trim() || /니다$/.test(w) ? ending(w) : w;
});

/** 낱말을 다른 이름으로 바꾸면서 뒤의 조사도 새 이름에 맞춘다: "유닛을" → "진동 모터를" */
export function rename(text: string, from: RegExp, to: string): string {
  const last = to.replace(/[)\]"']+$/, "").slice(-1), s = split(last);
  const tail = s ? s.tail > 0 : /[0-9]/.test(last) ? /[013678]/.test(last) : /[lmnrLMNR]/.test(last), rieul = s ? s.tail === RIEUL : /[178]/.test(last);
  const PAIR: Record<string, [string, string]> = { 을: ["을", "를"], 를: ["을", "를"], 이: ["이", "가"], 가: ["이", "가"], 은: ["은", "는"], 는: ["은", "는"], 과: ["과", "와"], 와: ["과", "와"] };
  const re = new RegExp(`(?:${from.source})(으로|로|[을를이가은는과와](?![가-힣]))?`, from.flags.includes("g") ? from.flags : `${from.flags}g`);
  return text.replace(re, (...m: unknown[]) => { const j = m[m.findIndex((x) => typeof x === "number") - 1] as string | undefined; return to + (!j ? "" : j === "로" || j === "으로" ? (tail && !rieul ? "으로" : "로") : PAIR[j][tail ? 0 : 1]); });
}
