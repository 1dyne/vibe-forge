// Korean particles (조사) chosen by whether the word ends in a final consonant (받침).
//
// The ending is read the way a person would say it aloud:
// - Hangul: from the syllable itself.
// - Digits: the Korean reading of the last digit, or of the trailing power of ten
//   (10 십, 100 백, 1000 천, 10000 만). "0.50" ends in 영.
// - Units after a number: mm 밀리미터, cm 센티미터, m 미터, g 그램, kg 킬로그램, % 퍼센트, K 케이, σ 시그마, ° 도.
// - Latin letters: the letter's Korean name (l 엘, m 엠, n 엔, r 알 have 받침; the rest do not).
//   A whole English word is read letter by letter only at its last letter, which is the common convention.
// - Trailing closing marks ( 」』"' ) ] ) and a trailing "(…)" group are skipped.

export type Pair = "을/를" | "이/가" | "은/는" | "과/와" | "으로/로" | "이에요/예요" | "이나/나";

type Ending = { batchim: boolean; rieul: boolean };

const NONE: Ending = { batchim: false, rieul: false };
const PLAIN: Ending = { batchim: true, rieul: false };

/** Unit symbols after a number and how they are read. */
const UNIT_AFTER_NUMBER: Array<[RegExp, Ending]> = [
  [/\d\s*(mm|cm|m|μm|µm)$/i, NONE],  // 밀리미터, 센티미터, 미터
  [/\d\s*k?g$/i, PLAIN],              // 그램, 킬로그램
  [/\d\s*%$/, NONE],                  // 퍼센트
  [/\d\s*σ$/, NONE],                  // 시그마
  [/\d\s*°C?$/, NONE],                // 도, 도씨
  [/\d\s*K$/, NONE]                   // 케이 (kelvin)
];

const LETTER_BATCHIM = new Set(["l", "m", "n", "r"]);
/** 영 일 이 삼 사 오 육 칠 팔 구 */
const DIGIT: Ending[] = [PLAIN, { batchim: true, rieul: true }, NONE, PLAIN, NONE, NONE, PLAIN, { batchim: true, rieul: true }, { batchim: true, rieul: true }, NONE];

function stripTail(word: string): string {
  let w = word.trimEnd();
  for (;;) {
    const before = w;
    w = w.replace(/\s*\([^()]*\)$/, "").trimEnd();   // trailing "(…)"
    w = w.replace(/[」』"'’”\]]+$/, "").trimEnd();       // closing quotes / brackets
    if (w === before) return w;
  }
}

function endingOf(word: string): Ending {
  const w = stripTail(word);
  if (!w) return NONE;
  for (const [re, e] of UNIT_AFTER_NUMBER) if (re.test(w)) return e;
  const ch = w.slice(-1);
  const code = ch.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return { batchim: jong !== 0, rieul: jong === 8 };
  }
  if (/\d/.test(ch)) {
    // An integer with trailing zeros is read by its power of ten: 십 백 천 만 — all with 받침 (no ㄹ).
    const int = /(?:^|[^\d.])(\d*[1-9](0+))$/.exec(w);
    if (int) return PLAIN;
    return DIGIT[Number(ch)]!;
  }
  if (/[a-z]/i.test(ch)) {
    const l = ch.toLowerCase();
    return { batchim: LETTER_BATCHIM.has(l), rieul: l === "l" || l === "r" };
  }
  return NONE;
}

/** The particle alone for a word, e.g. particle("0.00mm 이상", "을/를") → "을". */
export function particle(word: string, pair: Pair): string {
  const e = endingOf(word);
  switch (pair) {
    case "을/를": return e.batchim ? "을" : "를";
    case "이/가": return e.batchim ? "이" : "가";
    case "은/는": return e.batchim ? "은" : "는";
    case "과/와": return e.batchim ? "과" : "와";
    case "으로/로": return e.batchim && !e.rieul ? "으로" : "로";
    case "이에요/예요": return e.batchim ? "이에요" : "예요";
    case "이나/나": return e.batchim ? "이나" : "나";
  }
}

/** Word followed by its particle, e.g. josa("보드", "을/를") → "보드를". */
export function josa(word: string, pair: Pair): string {
  return word + particle(word, pair);
}
