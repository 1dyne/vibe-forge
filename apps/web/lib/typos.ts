// 달그락(AI)이 쓴 설계 글에서 되풀이되는 잘못 쓴 낱말. 저장할 때와 보여 줄 때 바로잡는다(이미 저장된 글도 고쳐 보인다). 계산만 한다.
const TYPOS: Array<[RegExp, string]> = [[/납딘|납땝|납떔|납댐/g, "납땜"], [/꼽(아|았|으|는|고|기|습|혀|힌|힙)/g, "꽂$1"], [/꽃아(요|서|야|\s)/g, "꽂아$1"], [/브래드보드/g, "브레드보드"]];
export const fixTypos = (text: string): string => TYPOS.reduce((t, [re, to]) => t.replace(re, to), text);
/** 글이 든 객체 전체. 주소(http…)는 그대로 둔다 */
export function fixTyposDeep<T>(value: T): T {
  if (typeof value === "string") return (/^https?:/.test(value) ? value : fixTypos(value)) as T;
  if (Array.isArray(value)) return value.map(fixTyposDeep) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, fixTyposDeep(v)])) as T;
  return value;
}
