import { gateState } from "./analysis";
import { boardOf, viewBoard } from "./board";
import { partsList } from "./parts-list";
import { purchaseBook } from "./orders";
import type { AgentId, LocalProject } from "./project-types";
import { openTasks } from "./project-types";
import { pendingProposals } from "./revision";
import { workflowFor } from "./workflow";

// 사람이 지금 할 일을 한 줄로 모은다.
//
// 사람에게 넘어온 일은 여러 자리에 흩어져 있었다: 작업 카드의 '내 차례'(대장간마다), 대장 방에만
// 보이는 승인 단추(빌드 시작·회로·목업), 작업대 아래쪽의 수정안, '작업목록' 파일 안의 확인할 일,
// 부품목록의 살 것, '기다리는 것'의 도착 확인. 어느 방에 있느냐에 따라 보이는 것이 달라서
// "내가 뭘 해야 하지?"에 한 번에 답하는 자리가 없었다. 여기서 한 목록으로 만든다.
// 새 사실을 만들지 않는다: 이미 저장된 상태에서 세기만 한다.

export type TodoGo =
  /** 그 달그락의 대장간(대화)으로 간다 */
  | { kind: "room"; room: AgentId }
  /** 작업대에서 그 파일을 연다 */
  | { kind: "item"; itemId: string }
  /** 작업대 첫 화면의 그 자리 */
  | { kind: "panel"; section: "revision" | "waiting" };

export type MyTodo = { id: string; kind: "card" | "approve" | "proposal" | "buy" | "arrival" | "task"; title: string; detail: string; go: TodoGo; /** 그 일을 넘긴 달그락 */ from?: AgentId; /** 그 일의 작업 카드 (화면이 답하는 칸을 바로 붙인다) */ cardId?: string };

export function myTodos(project: LocalProject, now = Date.now()): MyTodo[] {
  const out: MyTodo[] = [];
  const workflow = workflowFor(project);
  const board = viewBoard(boardOf(project), now);

  // 1) 승인: 사람만 누를 수 있고, 누르기 전에는 다음 일이 열리지 않는다
  if (gateState(project) === "need_person") out.push({ id: "approve:build", kind: "approve", title: "아이디어 분석을 보고 빌드 시작 누르기", detail: "누르기 전에는 달그락들이 설계를 시작하지 않아요.", go: { kind: "room", room: "chief" }, from: "chief" });
  else if (workflow.phase === "circuit" && project.build) out.push({ id: "approve:circuit", kind: "approve", title: "회로 확인하고 승인하기", detail: "승인하면 부품이 확정되고 3D 목업으로 넘어가요.", go: { kind: "room", room: "chief" }, from: "chief" });
  else if (workflow.phase === "mockup") out.push({ id: "approve:mockup", kind: "approve", title: "3D 목업 확인하고 승인하기", detail: "승인하면 달그락들에게 작업을 나눠요.", go: { kind: "room", room: "chief" }, from: "chief" });

  // 2) 달그락이 사람에게 넘긴 작업 카드 (묻는 것·재 달라는 것·고르라는 것)
  for (const card of board.cards.filter((c) => c.active && c.turn === "person")) out.push({ id: `card:${card.id}`, kind: "card", title: card.title, detail: card.ask ?? "확인이 필요해요", go: card.id === "parts-order" ? { kind: "item", itemId: "document:bom" } : { kind: "room", room: card.owner }, from: card.owner, cardId: card.id });

  // 3) 승인을 기다리는 수정안
  for (const p of pendingProposals(project)) out.push({ id: `proposal:${p.id}`, kind: "proposal", title: `수정안: ${p.title}`, detail: p.reason, go: { kind: "panel", section: "revision" }, from: p.by });

  // 4) 확인할 일 (재기·사양 확인·펌웨어 돌려 보기)
  const tasks = openTasks(project.tasks ?? []);
  if (tasks.length) out.push({ id: "tasks", kind: "task", title: tasks.length === 1 ? tasks[0].title : `확인할 일 ${tasks.length}개`, detail: tasks.length === 1 ? tasks[0].plain : tasks.slice(0, 3).map((t) => t.title).join(" · "), go: { kind: "item", itemId: "document:tasks" } });

  // 5) 살 부품과 도착 확인
  // '부품 사기' 카드가 내 차례면 그 카드가 이미 같은 말을 한다(lib/schedule.ts). 두 번 적지 않는다
  const parts = partsList(project);
  const book = purchaseBook(project, now);
  const cardSays = board.cards.some((c) => c.id === "parts-order" && c.turn === "person");
  const buyable = cardSays ? [] : book.items.filter((i) => i.state === "buy" && (!i.when || i.when.verdict === "ready")).map((i) => ({ name: i.name, buy: i.left }));
  // 회로 전의 목록은 바뀔 수 있어서 '사세요'라고 하지 않고 볼 곳만 가리킨다. 회로가 있으면 '지금 사도 돼요'인 줄만 센다(lib/sourcing.ts)
  const names = buyable.slice(0, 3).map((r) => `${r.name} ${r.buy}개`).join(" · ") + (buyable.length > 3 ? ` 외 ${buyable.length - 3}종` : "");
  if (buyable.length) out.push({ id: "buy", kind: "buy", title: parts.stage === "plan" ? `살 부품 보기 ${buyable.length}종` : `부품 사기 ${buyable.length}종`, detail: parts.stage === "plan" ? `${names} · 회로 전이라 바뀔 수 있어요` : names, go: { kind: "item", itemId: "document:bom" } });
  const lateOrders = book.orders.filter((o) => o.state === "late");
  if (lateOrders.length) out.push({ id: "arrival:orders", kind: "arrival", title: `도착했는지 알려 주기 ${lateOrders.length}건`, detail: lateOrders.map((o) => `${o.shop} (예정일 ${o.daysLate}일 지남)`).join(" · "), go: { kind: "item", itemId: "document:bom" } });
  const late = board.overdue.filter((o) => o.kind === "delivery");
  if (late.length) out.push({ id: "arrival", kind: "arrival", title: `도착했는지 알려 주기 ${late.length}건`, detail: late.map((o) => `${o.label} (예정일 ${o.daysLate}일 지남)`).join(" · "), go: { kind: "panel", section: "waiting" } });

  return out;
}
