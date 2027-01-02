// 이 턴의 웹 검색이 실제로 어땠는지: 몇 번 했고, 몇 번 안 됐고, 횟수를 다 썼는지.
// 대장이 검색을 한 번도 하지 않고 "검색이 막혀서/한도에 걸려서 못 찾았어요"라고 말한 일이 있었다. 사람은 까닭을 잘못 알고 기다린다.
// 대장에게는 사실을 알려 주고(searchFactNote), 그래도 다르게 말하면 그 까닭만 사실로 바꾼다(trueSearchWords). 다른 말은 건드리지 않는다.

export type SearchFacts = {
  /** 이 턴에 검색 도구가 있었는가 */ on: boolean;
  /** 결과를 받은 검색 */ done: number;
  /** 불렀지만 오류로 끝난 검색 */ failed: number;
  /** 횟수를 다 썼다 */ spent: boolean;
};

/** 답 한 덩어리에서 오류로 끝난 검색의 수. 실패한 검색은 값을 내지 않아 사용량(searches)에는 잡히지 않는다 */
export function failedSearches(content: readonly unknown[]): string[] {
  return (content as Array<{ type?: string; content?: { type?: string; error_code?: string } }>).flatMap((b) => b.type === "web_search_tool_result" && b.content?.type === "web_search_tool_result_error" ? [b.content.error_code ?? "unknown"] : []);
}

/** 설계가 끝나 갈 때 대장에게 주는 사실 */
export function searchFactNote(f: SearchFacts, /** 아직 할 수 있는 검색. 없으면(도구를 멈추고 마지막 답만 쓸 때) 더 찾으라고 하지 않는다 */ left?: number): string {
  if (!f.on) return "(달그락 서버 알림: 이 화면에는 웹 검색이 없어요. 막히거나 한도에 걸린 것이 아니에요. 살 곳은 '가게에서 찾기'로 이어진다고 말해요.)";
  const state = f.failed ? `한 것 ${f.done}번, 오류로 안 된 것 ${f.failed}번` : `한 것 ${f.done}번`;
  return `(달그락 서버 알림: 이번 턴의 웹 검색은 ${state}이에요.${f.spent ? " 횟수를 다 썼어요." : left === undefined ? "" : ` 아직 ${left}번 할 수 있어요.`}${left && !f.spent && !f.done && !f.failed ? " 살 곳을 아직 찾지 않았으면 지금 찾아요." : ""} 끝말에서 검색 이야기는 이 사실대로만 해요. 하지 않은 검색을 막혔다거나 한도에 걸렸다고 말하지 않아요.)`;
}

// "웹 검색이 막혀서", "웹 검색 한도에 걸려", "웹 검색 횟수를 다 써서"처럼 못 한 까닭을 대는 마디. 1 = 막혔다는 말
const CLAIM = /(?:이번(?:에는|엔|에)\s*)?웹\s*검색(?:이|은|을|도)?\s*(?:지금\s*|모두\s*)?(?:(막혀\s*있(?:어서|어요|었어요)|막혀서?|막혔어요|막힌\s*(?:탓에|상태라서?))|(?:횟수\s*)?(?:한도|제한|상한)(?:에|가|를)?\s*(?:걸려서?|걸렸어요|닿아서?|닿았어요|차서|다\s*차서|다\s*써서?|때문에|탓에)|횟수(?:를|가)?\s*다\s*(?:써서?|썼어요|쓴\s*탓에))(?![가-힣])/g;
/** 까닭을 사실로 바꾼 글. 그대로 맞는 말이면 손대지 않는다. 지난 턴의 이야기는 이 턴의 사실로 가릴 수 없어 둔다 */
export function trueSearchWords(text: string, f: SearchFacts): string {
  if (f.failed || f.spent) return text;
  return text.replace(CLAIM, (all, blocked: string | undefined, at: number) => {
    if ((!f.on && blocked) || /(?:앞선|지난|아까|전에)[^.!?\n]{0,20}$/.test(text.slice(Math.max(0, at - 30), at))) return all;
    const [end, mid] = !f.on ? ["이 화면에는 웹 검색이 없어요", "이 화면에는 웹 검색이 없어서"] : f.done ? [`이번에는 웹 검색을 ${f.done}번만 했어요`, `이번에는 웹 검색을 ${f.done}번만 해서`] : ["이번에는 웹 검색을 하지 않았어요", "이번에는 웹 검색을 하지 않아서"];
    return /어요$/.test(all) ? end : mid;
  });
}
