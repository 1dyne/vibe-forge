import type { ChatMessage } from "./project-types";

// 조: 대장 달그락의 조수인 까치. 사람은 대장과 이야기하고, 조는 옆에서 받아 적는다.
// 조가 맡는 것: (1) 사전 조사(research_brief의 조수), (2) '설계 정리' 문서, (3) 사람이 입력칸에 쓴 말이 아닌 기록
// — 체크리스트·단추로 넣은 값, 도구가 저장하며 남긴 요약. 이런 기록은 대화에 말풍선으로 끼어들지 않고
// 조의 한 줄로 접힌다(펼치면 내용이 보인다). 모델에게 보내는 기록에는 그대로 들어간다(대화의 맥락이므로).
// 화면(브라우저)과 테스트가 같이 읽는다.

type Msg = Pick<ChatMessage, "id" | "role" | "text" | "createdAt" | "shared" | "auto" | "by" | "agent">;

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

export type ChatRow<M extends Msg> = { kind: "message"; message: M } | { kind: "records"; id: string; records: M[] };

/** 대화의 줄: 이어진 기록은 한 묶음으로 접는다 */
export function chatRows<M extends Msg>(messages: M[]): ChatRow<M>[] {
  const rows: ChatRow<M>[] = [];
  for (const m of messages) {
    if (!isJoRecord(m)) { rows.push({ kind: "message", message: m }); continue; }
    const last = rows[rows.length - 1];
    if (last?.kind === "records") last.records.push(m);
    else rows.push({ kind: "records", id: `jo:${m.id}`, records: [m] });
  }
  return rows;
}

/** 묶음의 한 줄 요약 */
export function recordsLine(records: Array<Pick<Msg, "text">>): string {
  const first = recordTitle(records[0]?.text ?? "");
  return records.length > 1 ? `${first} 외 ${records.length - 1}건` : first;
}
