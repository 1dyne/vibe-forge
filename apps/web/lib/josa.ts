// 조사 고르기. 화면과 달그락의 말에서 "v2을", "모터을"처럼 받침에 안 맞는 조사가 나오지 않게 한다. 계산만 한다.

/** 받침 유무에 따라 을/를, 이/가, 과/와, 은/는을 고른다 */
export function josa(word: string, pair: "을를" | "이가" | "과와" | "은는"): string {
  const last = word.trim().replace(/[)\]"'’”]+$/, "").slice(-1);
  const code = last.charCodeAt(0);
  let final: boolean;
  if (code >= 0xac00 && code <= 0xd7a3) final = (code - 0xac00) % 28 !== 0;
  else if (/[0-9]/.test(last)) final = /[013678]/.test(last);
  else final = /[lmnrLMNR]/.test(last);
  return word + (final ? pair[0] : pair[1]);
}

/** 버전 이름에 조사를 붙인다: v1을 · v2를 · v3으로 · v2로 */
export function ver(n: number, pair: "을를" | "이가" | "은는" | "으로"): string {
  if (pair === "으로") return `v${n}${/[036]$/.test(String(n)) ? "으로" : "로"}`;
  return josa(`v${n}`, pair);
}
