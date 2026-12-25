import { nearlySame } from "./known";
import type { AgentId, LocalProject } from "./project-types";

// 쪽지: 작업 중에 나온 딴 이야기를 적어 두는 작은 기록.
//
// 납땜하다가 "뚜껑 색을 바꾸고 싶다"는 말이 나오면, 하던 일을 멈추고 그 이야기로 넘어가지 않는다.
// 대장이 한 줄로 답하고 쪽지에 적어 둔 뒤, 다음 멈추는 자리(지금 카드가 끝났을 때)에 다시 꺼낸다.
// 조와의 채팅에서 사람이 설계나 코드를 바꿔 달라고 하면, 조는 바꾸지 못하므로 대장에게 가는 쪽지를 남긴다.
// 분야 꼬리표가 있어 분야별로 걸러 볼 수 있다. 이 파일은 계산만 한다(id와 시각은 부르는 쪽이 준다).

export type MemoKind = "idea" | "design" | "question" | "change";
/** 분야. all은 전체(대장) */
export type MemoField = "ee" | "me" | "sw" | "id" | "all";
export type Memo = {
  id: string; kind: MemoKind; field: MemoField;
  text: string;
  /** 누가 적었나: 사람이 화면에서 / 조가 채팅에서 넘김 / 달그락이 대화에서 받아 적음 */
  from: "person" | "jo" | AgentId;
  /** 대장이 그 자리에서 한 줄로 한 답 */
  reply?: string;
  status: "open" | "done" | "dropped";
  /** 닫으며 남긴 말(무엇으로 정했는지) */
  note?: string;
  at: string; closedAt?: string;
};

export const MEMO_MAX = 80;
export const MEMO_TEXT_MAX = 200;
export const MEMO_REPLY_MAX = 120;
export const MEMO_KIND: Record<MemoKind, string> = { idea: "아이디어", design: "디자인", question: "질문", change: "바꿀 것" };
export const MEMO_FIELD: Record<MemoField, string> = { ee: "회로", me: "기구", sw: "코드", id: "디자인", all: "전체" };
export const MEMO_STATUS: Record<Memo["status"], string> = { open: "열림", done: "반영", dropped: "안 함" };
/** 분야 꼬리표가 가리키는 달그락의 방 */
export const MEMO_ROOM: Record<MemoField, AgentId> = { ee: "hw", me: "me", sw: "sw", id: "id", all: "chief" };

export class MemoError extends Error {}
export const memosOf = (project: Pick<LocalProject, "memos">): Memo[] => project.memos ?? [];
const clip = (text: string, max: number) => { const t = text.replace(/\s+/g, " ").trim(); return t.length > max ? `${t.slice(0, max - 1)}…` : t; };

/** 글에서 분야를 어림한다(꼬리표를 주지 않았을 때) */
export function guessField(text: string): MemoField {
  if (/(코드|펌웨어|앱|화면|프로그램|버그|업로드|시리얼)/.test(text)) return "sw";
  if (/(회로|배선|핀|전원|배터리|센서|led|모터|납땜|저항)/i.test(text)) return "ee";
  if (/(케이스|하우징|뚜껑|출력|프린트|구멍|치수|두께|나사|몸통)/.test(text)) return "me";
  if (/(색|모양|디자인|느낌|마감|캐릭터|표정|생김새)/.test(text)) return "id";
  return "all";
}

export type MemoInput = { kind: MemoKind; field?: MemoField; text: string; from: Memo["from"]; reply?: string };
/** 쪽지를 더한다. 열려 있는 거의 같은 쪽지가 있으면 새로 만들지 않고 그 쪽지를 돌려준다 */
export function addMemo(list: Memo[], input: MemoInput, id: string, at: string): { list: Memo[]; memo: Memo; added: boolean } {
  const text = clip(input.text, MEMO_TEXT_MAX);
  if (!text) throw new MemoError("쪽지에 적을 말이 비어 있어요.");
  const twin = list.find((m) => m.status === "open" && nearlySame(m.text, text));
  if (twin) return { list, memo: twin, added: false };
  const memo: Memo = { id, kind: input.kind, field: input.field ?? (input.kind === "design" ? "id" : guessField(text)), text, from: input.from, ...(input.reply?.trim() ? { reply: clip(input.reply, MEMO_REPLY_MAX) } : {}), status: "open", at };
  const open = list.filter((m) => m.status === "open");
  // 닫힌 것부터 덜어 낸다. 열린 쪽지는 버리지 않는다
  const closed = list.filter((m) => m.status !== "open").slice(-(Math.max(0, MEMO_MAX - open.length - 1)));
  return { list: [...closed, ...open, memo].sort((a, b) => a.at.localeCompare(b.at)), memo, added: true };
}

/** 쪽지를 닫는다: 반영했거나(done) 하지 않기로 했다(dropped). 다시 여는 것도 된다(open) */
export function closeMemo(list: Memo[], id: string, change: { status: Memo["status"]; note?: string }, at: string): Memo[] {
  if (!list.some((m) => m.id === id)) throw new MemoError("쪽지를 찾을 수 없어요. list_memos에서 id를 확인해 주세요.");
  return list.map((m) => {
    if (m.id !== id) return m;
    const next: Memo = { ...m, status: change.status, ...(change.note?.trim() ? { note: clip(change.note, MEMO_REPLY_MAX) } : {}) };
    if (change.status === "open") delete next.closedAt; else next.closedAt = at;
    return next;
  });
}

export function listMemos(list: Memo[], filter: { field?: MemoField; status?: Memo["status"] | "all"; kind?: MemoKind } = {}): Memo[] {
  const status = filter.status ?? "open";
  return list.filter((m) => (status === "all" || m.status === status) && (!filter.field || m.field === filter.field) && (!filter.kind || m.kind === filter.kind));
}

/** get_project에 넣는 요약: 열린 쪽지 수(분야별)와 최근 것 */
export function memoBrief(project: Pick<LocalProject, "memos">) {
  const open = listMemos(memosOf(project));
  const byField: Partial<Record<MemoField, number>> = {};
  for (const m of open) byField[m.field] = (byField[m.field] ?? 0) + 1;
  return { open: open.length, byField, latest: open.slice(-5).map((m) => ({ id: m.id, kind: m.kind, field: m.field, text: m.text, from: m.from })) };
}

/** 한 줄 글 */
export const memoLine = (m: Memo) => `[${MEMO_FIELD[m.field]} · ${MEMO_KIND[m.kind]}] ${m.text}${m.status !== "open" ? ` (${MEMO_STATUS[m.status]}${m.note ? `: ${m.note}` : ""})` : ""}`;
