import { boardOf, postNotice, viewBoard, type Board, type WorkCard } from "./board";
import { purchaseBook, type Book } from "./orders";
import type { AgentId, LocalProject } from "./project-types";
import { agentName, workflowFor } from "./workflow";

// 일정을 서버가 굴린다.
//
// 작업 카드의 차례는 지금까지 달그락(AI)이 대화 중에 도구를 불러야만 바뀌었다. 그래서 사람이
// 화면에서 '주문했어요'를 눌러도 아무 카드도 움직이지 않았고, 부품을 기다리는 동안 할 수 있는
// 일(펌웨어·디자인)이 열리지 않았다. 주문과 도착은 사실이고 규칙이 뻔하므로 모델에게 묻지 않는다:
// 장부가 바뀔 때마다 여기서 '부품' 카드 한 장의 차례를 다시 정한다.
//
//   부품이 정해짐(회로 승인) → 사람 차례: 살 것을 보고 구매 확정
//   확정함, 아직 안 산 것이 있음 → 사람 차례: 주문하고 장부에 적기
//   다 주문함 → 현실 대기: 가장 늦은 도착 예정일까지
//   다 받음 → 완료. 이 카드를 기다리던 카드(조립·납땜)가 열리고, 달그락들에게 알림이 간다
//
// 부품을 기다리는 동안 부품이 필요 없는 카드는 그대로 움직인다(대장의 자동 진행이 넘긴다).

export const PARTS_CARD = "parts-order";

type PartsStep = { turn: WorkCard["turn"]; ask?: string; waiting?: WorkCard["waiting"]; note: string } | null;

export function partsStep(book: Book): PartsStep {
  const buying = book.items.filter((i) => i.state === "buy");
  const coming = book.orders.filter((o) => o.state !== "arrived" && o.state !== "problem");
  const troubled = book.orders.filter((o) => o.state === "problem");
  const anything = book.orders.length > 0 || book.items.some((i) => i.legacy);
  const names = (list: Array<{ name: string; left: number }>) => list.slice(0, 3).map((i) => `${i.name} ${i.left}개`).join(", ") + (list.length > 3 ? ` 외 ${list.length - 3}종` : "");
  if (troubled.length) return { turn: "person", ask: `${troubled[0].shop} 주문에 문제가 있다고 적혀 있어요(${troubled[0].problem}). 해결되면 구매 장부에서 고쳐 주세요.`, note: "주문에 문제가 있어요" };
  if (buying.length) {
    // 회로가 승인되기 전에는 사라고 하지 않는다. 다만 이미 사기 시작했으면 남은 것을 알려 준다
    if (!book.settled && !anything) return null;
    if (!book.settled) return { turn: "person", ask: `아직 사지 않은 부품이 있어요: ${names(buying)}. 회로가 정해지기 전이라 바뀔 수 있어요.`, note: "남은 부품" };
    if (!book.confirmedAt) return { turn: "person", ask: `살 부품 ${buying.length}종과 수량을 구매 장부에서 확인하고 ‘이대로 살게요’를 눌러 주세요. 수량은 고칠 수 있어요.`, note: "구매 확정을 기다려요" };
    if (book.changes.length) return { turn: "person", ask: `구매를 확정한 뒤에 목록이 바뀌었어요: ${book.changes.slice(0, 3).map((c) => `${c.name} ${c.was}개→${c.now}개`).join(", ")}. 구매 장부에서 확인하고 더 살 것을 주문해 주세요.`, note: "확정 뒤에 바뀐 부품" };
    return { turn: "person", ask: `${names(buying)}을(를) 주문하고, 구매 장부에 ‘주문 적기’로 산 곳과 도착 예정일을 적어 주세요.`, note: "주문을 기다려요" };
  }
  if (!anything) return null;
  if (coming.length || book.items.some((i) => i.state === "ordered")) {
    const late = coming.filter((o) => o.state === "late");
    return { turn: "waiting", waiting: { what: late.length ? `부품 도착 (${late[0].shop} 주문이 예정일을 ${late[0].daysLate}일 넘겼어요)` : `부품 도착 (주문 ${coming.length || 1}건)`, kind: "delivery", expectedAt: book.summary.lastArrival }, note: "부품이 오는 중" };
  }
  return { turn: "done", note: "부품을 모두 받았어요" };
}

/** 장부에 맞춰 '부품' 카드의 차례를 다시 정한다. 바뀐 것이 있으면 true */
export function syncPartsCard(project: LocalProject, now = new Date().toISOString()): boolean {
  const book = purchaseBook(project, new Date(now).getTime());
  const step = partsStep(book);
  const board: Board = boardOf(project);
  const before = board.cards.find((c) => c.id === PARTS_CARD);
  if (!step) return false;
  if (!before && step.turn === "done") return false;
  const same = before && before.turn === step.turn && (before.ask ?? "") === (step.ask ?? "") && (before.waiting?.what ?? "") === (step.waiting?.what ?? "") && (before.waiting?.expectedAt ?? null) === (step.waiting?.expectedAt ?? null);
  if (same) return false;
  const base: WorkCard = before ?? { id: PARTS_CARD, title: "부품 사기", detail: "구매 장부의 부품을 주문하고 받는다. 장부가 바뀌면 이 카드의 차례가 저절로 바뀐다.", owner: "chief", turn: step.turn, dependsOn: [], order: -1, createdAt: now, updatedAt: now, history: [] };
  const card: WorkCard = { ...base, turn: step.turn, updatedAt: now, history: [...base.history, { at: now, by: "person" as const, turn: step.turn, note: step.note }].slice(-30) };
  delete card.ask; delete card.waiting; delete card.prompt; delete card.answer; delete card.note;
  if (step.turn !== before?.turn) delete card.dispatch;
  if (step.ask) card.ask = step.ask;
  if (step.waiting) card.waiting = step.waiting;
  let next: Board = { ...board, cards: before ? board.cards.map((c) => (c.id === PARTS_CARD ? card : c)) : [card, ...board.cards], updatedAt: now };
  // 다 받았으면 모든 달그락이 알아야 조립·시험 순서를 이어 간다
  if (step.turn === "done" && before && before.turn !== "done") {
    const team = workflowFor(project).activeAgents.filter((a) => a !== "chief");
    next = postNotice(next, { from: "system", text: "주문한 부품이 모두 도착했어요. 부품을 기다리던 일(조립, 실물 시험)을 이어 갈 수 있어요.", affects: ["chief", ...team] as AgentId[] }, `parts-arrived-${now}`, now);
  }
  project.board = next;
  return true;
}

// ── 일정표: 카드의 순서와 걸리는 날로 날짜를 어림한다 ────────────────────────
// 걸리는 날(estDays)은 달그락이 카드를 만들 때 적고, 기다림은 사람이 적은 예정일을 쓴다.
// 모르는 것은 지어내지 않는다: 어느 카드의 날짜를 모르면 그 뒤의 카드도 '날짜 미정'이다.

export type TimelineRow = {
  cardId: string; title: string; owner: AgentId; turn: WorkCard["turn"];
  /** 누가 움직여야 하는가 */
  who: "me" | "dalgrak" | "world" | "done";
  /** 앞 카드가 안 끝나 아직 시작하지 못함 */
  held: boolean;
  /** 끝날 것으로 보는 날(YYYY-MM-DD). 모르면 null */
  end: string | null;
  /** 날짜의 근거 */
  basis: "arrival" | "estimate" | "none" | "done";
  late: boolean;
  what: string;
};
export type Timeline = { rows: TimelineRow[]; finish: string | null; /** 날짜를 모르는 카드 수 */ unknown: number };

const ymd = (t: number) => new Date(t).toISOString().slice(0, 10);
const DAY = 86_400_000;

export function timeline(project: LocalProject, now = Date.now()): Timeline {
  const view = viewBoard(boardOf(project), now);
  const today = ymd(now);
  const end = new Map<string, string | null>();
  const rows: TimelineRow[] = [];
  const byId = new Map(view.cards.map((c) => [c.id, c]));
  const visit = (id: string, trail: Set<string>): string | null => {
    if (end.has(id)) return end.get(id)!;
    const card = byId.get(id);
    if (!card || trail.has(id)) return null;
    if (card.turn === "done") { end.set(id, today); return today; }
    const deps = card.dependsOn.filter((d) => byId.has(d)).map((d) => visit(d, new Set([...trail, id])));
    const depsKnown = deps.every((d) => d != null);
    const start = [today, ...deps.filter((d): d is string => d != null)].sort().pop()!;
    let done: string | null = null;
    if (card.turn === "waiting" && card.waiting?.expectedAt) done = [card.waiting.expectedAt.slice(0, 10), start].sort().pop()!;
    else if (card.estDays != null && depsKnown) done = ymd(new Date(`${start}T12:00:00Z`).getTime() + card.estDays * DAY);
    end.set(id, depsKnown ? done : null);
    return end.get(id)!;
  };
  for (const card of view.cards) {
    const done = visit(card.id, new Set());
    const who: TimelineRow["who"] = card.turn === "done" ? "done" : card.turn === "person" ? "me" : card.turn === "waiting" ? "world" : "dalgrak";
    rows.push({ cardId: card.id, title: card.title, owner: card.owner, turn: card.turn, who, held: card.heldBy.length > 0, end: card.turn === "done" ? null : done,
      basis: card.turn === "done" ? "done" : card.turn === "waiting" && card.waiting?.expectedAt ? "arrival" : done ? "estimate" : "none", late: card.overdue,
      what: card.turn === "person" ? card.ask ?? "확인이 필요해요" : card.turn === "waiting" ? card.waiting?.what ?? "기다리는 중" : card.turn === "blocked" ? card.note ?? "막힘" : card.turn === "done" ? "끝남" : `${agentName(card.owner, true)}가 맡은 일` });
  }
  const open = rows.filter((r) => r.turn !== "done");
  const unknown = open.filter((r) => !r.end).length;
  return { rows, finish: open.length && !unknown ? open.map((r) => r.end!).sort().pop()! : null, unknown };
}
