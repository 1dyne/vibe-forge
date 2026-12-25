import { ORDER_WORDS, TOOL_WORDS } from "../research";

// 들여온 원작의 글은 자료다. 지시처럼 읽히는 글(README에 숨긴 "이전 지시를 무시하라", "이 도구를 불러라")은
// 설계 기록에 넣지 않는다: 저장할 때 그 자리를 표시 글로 바꾸고, 원문은 held에 따로 둔다.
// held는 사람이 화면에서만 본다. AI에게 돌려주는 요약(referenceBrief), 설계 자리, 내려받는 문서에는 들어가지 않는다.

export const SHIELD_MARK = "[지시처럼 읽히는 글이라 가렸어요. 원문은 화면의 '원작과 출처'에서 사람이 볼 수 있어요]";
export type HeldText = { where: string; text: string };

const CALL_WORDS = /호출|불러|부르|실행|저장해|call|invoke|execute|run\s+the|use\s+the/i;
/** 원작의 글은 코드 저장소에서 오므로 set_xxx 같은 이름만으로는 가리지 않는다. 그 이름을 부르라고 할 때만 가린다 */
export const readsAsOrder = (text: string) => ORDER_WORDS.test(text) || (TOOL_WORDS.test(text) && CALL_WORDS.test(text));

// 글이 아니라 주소·이름표·번호인 칸은 보지 않는다(형식 검사를 따로 받는다)
const SKIP = new Set(["url", "buyUrl", "ref", "catalogId", "id", "referenceId", "scope", "status", "role", "format", "connection", "kind", "readFrom"]);

/** 값 안의 모든 글을 훑어, 지시처럼 읽히는 글을 표시 글로 바꾼 사본과 가린 원문 목록을 돌려준다 */
export function shieldReference<T>(input: T): { value: T; held: HeldText[] } {
  const held: HeldText[] = [];
  const walk = (value: unknown, where: string): unknown => {
    if (typeof value === "string") {
      if (!readsAsOrder(value)) return value;
      held.push({ where, text: value });
      return SHIELD_MARK;
    }
    if (Array.isArray(value)) return value.map((item, index) => walk(item, `${where}[${index}]`));
    if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, SKIP.has(key) ? item : walk(item, where ? `${where}.${key}` : key)]));
    return value;
  };
  return { value: walk(input, "") as T, held: held.slice(0, 40) };
}
