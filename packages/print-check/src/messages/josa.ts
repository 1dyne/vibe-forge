// Korean particles (조사) that depend on whether the last syllable has a final consonant.
// Names come from the input, so the particle has to be picked at runtime.

const DIGIT_BATCHIM: Record<string, boolean> = { "0": true, "1": true, "2": false, "3": true, "4": false, "5": false, "6": true, "7": true, "8": true, "9": false };
const DIGIT_RIEUL: Record<string, boolean> = { "1": true, "7": true, "8": true };

/** [has final consonant, final consonant is ㄹ] for the word's last pronounced character */
function ending(word: string): [boolean, boolean] {
  let w = word.trim();
  // ignore a trailing parenthetical: "핀(2.4mm)" → "핀"
  while (/\)$/.test(w) && w.includes("(")) w = w.slice(0, w.lastIndexOf("(")).trim();
  const c = w.slice(-1);
  if (!c) return [false, false];
  const code = c.charCodeAt(0);
  if (code >= 0xac00 && code <= 0xd7a3) {
    const jong = (code - 0xac00) % 28;
    return [jong !== 0, jong === 8];
  }
  if (c in DIGIT_BATCHIM) return [DIGIT_BATCHIM[c]!, !!DIGIT_RIEUL[c]];
  if (/[lmnrLMNR]/.test(c)) return [true, /[lL]/.test(c)];
  return [false, false];
}

export type JosaPair = "이가" | "은는" | "을를" | "과와" | "으로로" | "이에요예요";

/** word + particle, e.g. j("벽", "이가") = "벽이", j("핀", "을를") = "핀을" */
export function j(word: string, pair: JosaPair): string {
  const [b, rieul] = ending(word);
  switch (pair) {
    case "이가": return word + (b ? "이" : "가");
    case "은는": return word + (b ? "은" : "는");
    case "을를": return word + (b ? "을" : "를");
    case "과와": return word + (b ? "과" : "와");
    case "으로로": return word + (b && !rieul ? "으로" : "로");
    case "이에요예요": return word + (b ? "이에요" : "예요");
  }
}
