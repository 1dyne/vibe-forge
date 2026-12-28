import { myTodos, type MyTodo } from "../my-todos";
import type { LocalProject } from "../project-types";
import { agentName } from "../workflow";
import { iGa } from "../briefing";
import { listSubscriptions, removeSubscription } from "./store";
import { sendPush, vapidKeys, type SendResult, type Subscription } from "./webpush";

// 달그락이 사람에게 무언가를 넘기면 휴대폰으로 알린다.
//
// 프로젝트가 저장될 때마다(lib/local-project-store 의 mutateProject) '내가 할 일'을 저장 전과 견줘서,
// 새로 생긴 것 가운데 달그락이 넘긴 것만 보낸다: 작업 카드의 내 차례, 승인을 기다리는 수정안, 분석·회로 승인.
// 사람이 화면에서 방금 누른 것 때문에 생긴 할 일(구매 확정 → 주문하기)은 보내지 않는다: 이미 보고 있다.
// 본문은 그 브라우저의 열쇠로 잠겨 가므로 푸시 서비스(구글·애플·모질라)는 내용을 읽지 못한다.

const PUSHABLE = (todo: MyTodo) => (todo.kind === "card" && todo.cardId !== "parts-order") || todo.kind === "proposal" || todo.id === "approve:build" || todo.id === "approve:circuit";

export function pushTodoIds(project: LocalProject): Set<string> {
  try { return new Set(myTodos(project).filter(PUSHABLE).map((t) => t.id)); } catch { return new Set(); }
}

export type PushMessage = { title: string; body: string; url: string; tag: string };
export function messageFor(project: LocalProject, fresh: MyTodo[]): PushMessage {
  const first = fresh[0];
  const room = first.go.kind === "room" ? first.go.room : "chief";
  const who = first.from ? agentName(first.from, true) : "달그락";
  return {
    title: `${iGa(who)} 기다려요 · ${project.name}`.slice(0, 80),
    body: (fresh.length > 1 ? `${first.title} 외 ${fresh.length - 1}건` : `${first.title}: ${first.detail}`).slice(0, 160),
    url: `/?p=${encodeURIComponent(project.id)}&room=${room}`,
    tag: `todo:${project.id}`
  };
}

type Sender = (subscription: Subscription, payload: string, options: { subject: string; topic?: string }) => Promise<SendResult>;
let sender: Sender = sendPush;
/** 테스트에서 실제 전송을 가로챈다 */
export function setPushSender(next: Sender | null) { sender = next ?? sendPush; }

const subject = () => process.env.PUSH_SUBJECT || process.env.APP_BASE_URL || "https://dalgrak.app";

export async function pushTo(ownerId: string, message: PushMessage): Promise<number> {
  if (!vapidKeys()) return 0;
  const rows = await listSubscriptions(ownerId);
  let sent = 0;
  await Promise.all(rows.map(async (row) => {
    const result = await sender(row.subscription, JSON.stringify(message), { subject: subject(), topic: undefined });
    if (result === "sent") sent++;
    else if (result === "gone") await removeSubscription(row.id).catch(() => undefined);
  }));
  return sent;
}

/** 저장 뒤에 부른다. 기다리지 않는다: 알림이 늦거나 실패해도 저장은 끝난 것이다 */
export function notifyNewTodos(project: LocalProject, before: Set<string>): void {
  if (!project.ownerId) return;
  let fresh: MyTodo[];
  try { fresh = myTodos(project).filter(PUSHABLE).filter((t) => !before.has(t.id)); } catch { return; }
  if (!fresh.length) return;
  void pushTo(project.ownerId, messageFor(project, fresh)).catch(() => undefined);
}
