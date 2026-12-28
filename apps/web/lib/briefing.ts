import { autoStatus, boardOf, viewBoard } from "./board";
import { myTodos, type MyTodo } from "./my-todos";
import { purchaseBook } from "./orders";
import type { AgentId, LocalProject } from "./project-types";
import { timeline } from "./schedule";
import { agentName, workflowFor } from "./workflow";

// 조의 브리핑: 프로젝트를 가리지 않고 "지금 어디까지 왔고, 내가 할 일이 무엇인가"를 한 장으로.
//
// 조(까치)는 대장 달그락의 조수다. 프로젝트마다 대장간이 따로라서, 여러 개를 굴리는 사람은 하나씩
// 열어 봐야 자기 차례를 알았다. 조가 물어 온다: 내 차례인 일, 오는 중인 부품, 달그락들이 하는 일,
// 끝날 것으로 보는 날. 줄마다 그 일의 대장간(대화)으로 바로 건너가는 길이 붙는다.
// 새 사실을 만들지 않는다: 저장된 작업대·장부·일정에서 세기만 한다. 모델을 부르지 않는다.

export type BriefGo = { projectId: string; room: AgentId | "main"; panel?: "ledger" | "status" };
export type BriefLine = { kind: "me" | "late" | "coming" | "dalgrak" | "idle" | "done"; text: string; detail?: string; go: BriefGo; from?: AgentId };
export type ProjectBrief = {
  id: string; name: string;
  /** 한 줄로: 이 프로젝트가 지금 누구를 기다리는가 */
  state: "me" | "world" | "dalgrak" | "idle" | "done";
  headline: string;
  lines: BriefLine[];
  finish: string | null;
  mine: number;
};
export type Briefing = { greeting: string; projects: ProjectBrief[]; mine: number; arrivals: Array<{ projectId: string; project: string; shop: string; expectedAt: string | null; late: number }> };

/** 받침이 있으면 "이", 없으면 "가" (대장이, 피클이, 뮤즈가) */
export const iGa = (word: string) => { const code = word.charCodeAt(word.length - 1) - 0xac00; return `${word}${code >= 0 && code <= 11171 && code % 28 !== 0 ? "이" : "가"}`; };
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const roomOf = (todo: MyTodo): BriefGo["room"] => todo.go.kind === "room" ? (todo.go.room === "chief" ? "main" : todo.go.room) : "main";

export function projectBrief(project: LocalProject, now = Date.now()): ProjectBrief {
  const iso = new Date(now).toISOString();
  const board = viewBoard(boardOf(project), now);
  const book = purchaseBook(project, now);
  const todos = myTodos(project, now);
  const plan = timeline(project, now);
  const auto = autoStatus(boardOf(project), workflowFor(project).activeAgents, iso);
  const lines: BriefLine[] = [];

  for (const todo of todos.slice(0, 4)) {
    const ledger = todo.kind === "buy" || todo.kind === "arrival" || todo.cardId === "parts-order";
    lines.push({ kind: "me", text: todo.title, detail: todo.detail, go: { projectId: project.id, room: roomOf(todo), ...(ledger ? { panel: "ledger" as const } : todo.go.kind !== "room" ? { panel: "status" as const } : {}) }, ...(todo.from ? { from: todo.from } : {}) });
  }
  if (todos.length > 4) lines.push({ kind: "me", text: `그 밖에 ${todos.length - 4}개 더`, go: { projectId: project.id, room: "main", panel: "status" } });

  for (const order of book.orders.filter((o) => o.state === "late")) lines.push({ kind: "late", text: `${order.shop} 주문이 예정일을 ${order.daysLate}일 넘겼어요`, detail: "도착했으면 구매 장부에서 ‘전부 받았어요’를 눌러 주세요.", go: { projectId: project.id, room: "main", panel: "ledger" } });
  const coming = book.orders.filter((o) => o.state === "coming" || o.state === "partial");
  if (coming.length) lines.push({ kind: "coming", text: `부품이 오는 중 · 주문 ${coming.length}건`, detail: coming.map((o) => `${o.shop}${o.expectedAt ? ` ${md(o.expectedAt)}` : " 날짜 모름"}`).join(" · "), go: { projectId: project.id, room: "main", panel: "ledger" } });
  for (const card of board.cards.filter((c) => c.turn === "waiting" && c.id !== "parts-order")) lines.push({ kind: card.overdue ? "late" : "coming", text: `${card.title}: ${card.waiting?.what ?? "기다리는 중"}`, detail: card.waiting?.expectedAt ? `${md(card.waiting.expectedAt)} 예정${card.overdue ? " · 지났어요" : ""}` : "예정일 모름", go: { projectId: project.id, room: card.owner === "chief" ? "main" : card.owner }, from: card.owner });

  const working = board.cards.filter((c) => c.active && c.turn === "agent");
  if (working.length) lines.push({ kind: "dalgrak", text: auto.on ? `달그락들이 하는 중 · ${working.slice(0, 3).map((c) => c.title).join(", ")}${working.length > 3 ? ` 외 ${working.length - 3}개` : ""}` : `달그락이 할 수 있는 일이 ${working.length}개 있어요 · ${working.slice(0, 2).map((c) => c.title).join(", ")}`,
    detail: auto.on ? auto.text : "‘달그락들에게 맡기기’를 켜면 기다리는 동안 먼저 해 둬요.", go: { projectId: project.id, room: working[0].owner === "chief" ? "main" : working[0].owner, ...(auto.on ? {} : { panel: "status" as const }) }, from: working[0].owner });

  const total = board.progress.total;
  const allDone = total > 0 && board.progress.done === total;
  const state: ProjectBrief["state"] = todos.length ? "me" : lines.some((l) => l.kind === "late" || l.kind === "coming") ? "world" : working.length ? "dalgrak" : allDone ? "done" : "idle";
  const first = todos[0];
  const headline = state === "me" ? `${first.from ? `${iGa(agentName(first.from, true))} ` : ""}나를 기다려요: ${first.title}`
    : state === "world" ? (lines.find((l) => l.kind === "late")?.text ?? lines.find((l) => l.kind === "coming")!.text)
    : state === "dalgrak" ? lines.find((l) => l.kind === "dalgrak")!.text
    : state === "done" ? "작업 카드가 모두 끝났어요"
    : total ? "지금 움직이는 일이 없어요" : "아직 일을 나누기 전이에요";
  if (!lines.length) lines.push({ kind: state === "done" ? "done" : "idle", text: headline, go: { projectId: project.id, room: "main" } });
  return { id: project.id, name: project.name, state, headline, lines, finish: plan.finish, mine: todos.length };
}

const ORDER: Record<ProjectBrief["state"], number> = { me: 0, world: 1, dalgrak: 2, idle: 3, done: 4 };

export function briefing(projects: LocalProject[], now = Date.now()): Briefing {
  const list = projects.map((p) => projectBrief(p, now)).sort((a, b) => ORDER[a.state] - ORDER[b.state]);
  const mine = list.reduce((n, p) => n + p.mine, 0);
  const waitingOnMe = list.filter((p) => p.state === "me").length;
  const arrivals = projects.flatMap((p) => purchaseBook(p, now).orders.filter((o) => o.state !== "arrived" && o.state !== "problem").map((o) => ({ projectId: p.id, project: p.name, shop: o.shop, expectedAt: o.expectedAt ?? null, late: o.daysLate })))
    .sort((a, b) => (a.expectedAt ?? "9999").localeCompare(b.expectedAt ?? "9999"));
  const greeting = !projects.length ? "아직 프로젝트가 없어요. 만들고 싶은 것을 대장에게 말해 보세요."
    : mine ? `프로젝트 ${waitingOnMe}곳에서 나를 기다려요. 할 일은 모두 ${mine}개예요.`
    : arrivals.length ? `지금 내가 할 일은 없어요. 주문 ${arrivals.length}건이 오는 중이에요.`
    : "지금 내가 할 일은 없어요.";
  return { greeting, projects: list, mine, arrivals };
}
