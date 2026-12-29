import type { ChatMessage } from "./project-types";

// 조: 대장 달그락의 조수인 까치. 사람은 대장과 이야기하고, 조는 옆에서 받아 적는다.
// 조가 맡는 것: (1) 사전 조사(research_brief의 조수), (2) '설계 정리' 문서, (3) 사람이 입력칸에 쓴 말이 아닌 기록
// — 체크리스트·단추로 넣은 값, 도구가 저장하며 남긴 요약. 이런 기록은 대화에 말풍선으로 끼어들지 않고
// 조의 한 줄로 접힌다(펼치면 내용이 보인다). 모델에게 보내는 기록에는 그대로 들어간다(대화의 맥락이므로).
// 화면(브라우저)과 테스트가 같이 읽는다.

type Msg = Pick<ChatMessage, "id" | "role" | "text" | "createdAt" | "shared" | "auto" | "by" | "agent" | "behind" | "direct" | "outcome" | "spec">;

/** 예전 기록: 체크리스트 저장이 사람의 말로 남던 때의 글머리 */
const LEGACY_RECORD = /^(제작 체크리스트\n|제작 프로필을 알려드릴게요\.)/;

/** 조가 받아 적은 기록인가(사람이 입력칸에 쓴 말이나 달그락의 대답이 아닌 것) */
export const isJoRecord = (m: Pick<ChatMessage, "role" | "text" | "shared" | "auto" | "by">): boolean =>
  !m.auto && (m.by === "jo" || !!m.shared || (m.role === "user" && LEGACY_RECORD.test(m.text)));

/** 한 줄에 보일 기록의 이름: 첫 줄에서 꾸밈을 걷어 낸 것 */
export function recordTitle(text: string, max = 34): string {
  const first = (text.split("\n").find((line) => line.trim()) ?? "").replace(/[*_`#>]/g, "").replace(/^\[(.+?)\]\s*/, "$1 · ").trim();
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}

/** of: 이 기록을 남긴 대장의 답(있으면 '바뀐 것 보기' 단추는 그 답 아래에 둔다) */
export type ChatRow<M extends Msg> = { kind: "message"; message: M } | { kind: "records"; id: string; records: M[]; of?: string } | { kind: "behind"; id: string; last: M; items: M[] };

/**
 * 대화의 줄: 이어진 기록은 한 묶음으로 접는다.
 *   - 뒤에서 한 일의 말(behind)은 대화에 하나하나 끼우지 않는다. 끝났을 때 한 줄로 보이고, 펼치면 그동안의 말이 있다.
 *   - 내 말 바로 아래는 대장의 답 자리다. 답하면서 받아 적은 기록이 그 사이에 끼면 답 아래로 내린다(저장된 순서는 그대로 둔다).
 */
export function chatRows<M extends Msg>(messages: M[]): ChatRow<M>[] {
  const rows: ChatRow<M>[] = [];
  for (const m of messages) {
    // 새 명세서를 알리는 말은 접지 않는다: 여는 단추가 거기 있다
    if (m.spec) { rows.push({ kind: "message", message: m }); continue; }
    if (m.behind) { if (m.outcome && !m.direct) rows.push({ kind: "behind", id: `behind:${m.id}`, last: m, items: messages.filter((o) => o.behind === m.behind) }); continue; }
    if (!isJoRecord(m)) { rows.push({ kind: "message", message: m }); continue; }
    const last = rows[rows.length - 1];
    if (last?.kind === "records") last.records.push(m);
    else rows.push({ kind: "records", id: `jo:${m.id}`, records: [m] });
  }
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    if (row.kind !== "message" || row.message.role !== "user") continue;
    let at = i + 1;
    while (at < rows.length && rows[at].kind !== "message") at++;
    const answer = rows[at];
    if (at === i + 1 || answer?.kind !== "message" || answer.message.role !== "assistant" || answer.message.auto) continue;
    const between = rows.slice(i + 1, at).map((b) => (b.kind === "records" ? { ...b, of: answer.message.id } : b));
    rows.splice(i + 1, between.length + 1, answer, ...between);
  }
  return rows;
}

/** 묶음의 한 줄 요약 */
export function recordsLine(records: Array<Pick<Msg, "text">>): string {
  const first = recordTitle(records[0]?.text ?? "");
  return records.length > 1 ? `${first} 외 ${records.length - 1}건` : first;
}
