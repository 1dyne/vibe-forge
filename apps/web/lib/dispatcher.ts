import { randomUUID } from "node:crypto";
import { AUTO_DAILY_LIMIT, boardOf, markDispatched, nextDispatch, viewBoard, type Dispatch, type DispatchOptions } from "./board";
import { cardKind } from "./card-owner";
import { autoImplied, cardRanker } from "./card-rank";
import { backgroundResting, enqueueJob, hasActiveJob, helperLanes, helperSeen, helperStatus, turnsInFlight } from "./helper-relay";
import { listProjects, mutateProject } from "./local-project-store";
import { POWER_CARD, powerOrder } from "./power-switch";
import { SPEC_CARD, holdApp, holdWhy, specOrder, swOrder } from "./sw-brief";
import type { AgentId, ChatChannel, LocalProject } from "./project-types";
import { accountById } from "./users";
import { pathFor } from "./web-ai/path";
import { withHardwareLead, workflowFor } from "./workflow";

// 대장의 자동 진행. 연결 앱에 자리가 있으면 다음 일을 담당 달그락에게 넘긴다.
//
// - 한 번에 하나만 하는 옛 연결 앱: 한가할 때 하나씩만 넘긴다. 사람이 "자동 진행"을 켠 프로젝트만.
// - 여러 일을 함께 하는 연결 앱(lanes): 사람이 대장과 이야기하는 동안에도 뒤에서 둘까지 함께 한다.
//   만들기 단계에서는 켜지 않았어도 대장이 부른 카드와 지금 조립에 필요한 펌웨어를 시작한다(lib/card-rank.ts).
//   사람이 껐으면 하지 않는다. 같은 방에 두 가지를 함께 시키지 않는다. HW가 펌웨어를 쓰는 동안 SW는 앱을 만든다.
//   두 방이 같은 코드(둘 다 펌웨어, 둘 다 앱)를 만질 카드만 앞의 것이 끝난 뒤에 넘긴다.
//
// 부르는 곳: 연결 앱이 한 턴을 끝냈을 때, 사람이 카드에 답했을 때, 자동 진행을 켰을 때, 대장이 카드를 맡겼을 때,
// 수정안이 승인됐을 때, 연결 앱이 할 일을 물으러 왔을 때. 호출하는 쪽이 그 사람의
// 기록을 열 수 있는 상태(withVault)여야 한다.
//
// 자동 진행은 연결 앱(내 AI)으로만 한다. 웹 안의 AI로는 넘기지 않는다(사람이 누르지 않은 일로 잔액이 줄지 않게).
// 그래서 사람이 달그락 AI를 고른 동안과, 그 컴퓨터의 AI 로그인이 끝난 동안에는 쉰다. 내 AI로 돌아오거나 다시 로그인하면 이어진다.
type Sent = { projectId: string; room: string };
const lockKey = Symbol.for("dalgeurak.dispatcher.locks");
const locks: Map<string, Promise<unknown>> = ((globalThis as Record<symbol, unknown>)[lockKey] ??= new Map()) as Map<string, Promise<unknown>>;

/** 한 사람의 일은 차례로 넘긴다: 인사와 턴의 끝이 겹쳐도 같은 자리에 두 가지가 들어가지 않게 */
export async function dispatchForUser(userId: string): Promise<Sent | null> {
  const before = locks.get(userId) ?? Promise.resolve();
  const mine = before.catch(() => {}).then(() => dispatchNow(userId));
  const settled = mine.catch(() => {});
  locks.set(userId, settled);
  try { return await mine; } finally { if (locks.get(userId) === settled) locks.delete(userId); }
}

/** 이 사람의 일을 연결 앱으로 넘길 수 있는가 */
export async function helperReady(userId: string): Promise<boolean> {
  if (!helperStatus(userId).online || helperSeen(userId).state === "login") return false;
  const account = await accountById(userId);
  return !account || pathFor(account, true) === "helper";
}

/** 이 프로젝트에서 지금 일을 더 시키면 안 되는 방 */
function busyRooms(userId: string, projectId: string): AgentId[] {
  return [...new Set(turnsInFlight(userId).filter((t) => t.projectId === projectId).map((t) => (t.channel === "main" ? "chief" : t.channel) as AgentId))];
}
/** 지금 하고 있는 카드와 같은 코드를 만질 카드인가. 무엇을 만지는지 분명할 때만 기다리게 한다 */
function sameCode(userId: string, project: LocalProject): (card: { id: string; title: string; detail: string }) => boolean {
  const inHand = new Set(turnsInFlight(userId).filter((t) => t.projectId === project.id && t.background).map((t) => t.cardId));
  const kinds = new Set(boardOf(project).cards.filter((c) => inHand.has(c.id)).map((c) => cardKind(project, c)));
  return (card) => { const kind = cardKind(project, { title: card.title, detail: card.detail }); return (kind === "board" || kind === "app") && kinds.has(kind); };
}
function optionsFor(userId: string, project: LocalProject, lanes: number): DispatchOptions {
  // 앱 카드는 사람이 맡기는 법을 고르고 명세서를 확인할 때까지 기다린다 (lib/sw-brief.ts)
  const app = holdApp(project);
  if (!lanes) return { hold: app };
  const same = sameCode(userId, project);
  return { implied: autoImplied(project, lanes), rank: cardRanker(project), skip: busyRooms(userId, project.id), hold: (card) => app(card) || same(card) };
}

/** 전원 끄는 법을 고른 카드에는 설계에서 바꿀 것을(lib/power-switch.ts), 앱 카드에는 사용자의 요청과 명세서의 차례를(lib/sw-brief.ts) 서버가 적어 넘긴다 */
const orderText = (project: LocalProject, d: Dispatch): string => (d.cardId === POWER_CARD ? `${d.text}${powerOrder(project)}` : d.cardId === SPEC_CARD ? specOrder(project) || d.text : `${d.text}${swOrder(project, d.cardId)}`);

async function dispatchNow(userId: string): Promise<Sent | null> {
  const lanes = helperLanes(userId);
  if (!lanes && hasActiveJob(userId)) return null;
  if (!await helperReady(userId)) return null;
  if (lanes && backgroundResting(userId)) return null;
  const behind = () => turnsInFlight(userId).filter((t) => t.background && !t.talk).length;
  let first: Sent | null = null;
  const now = new Date().toISOString();
  for (const listed of await listProjects(userId)) {
    let project: LocalProject = listed;
    while (!lanes || behind() < lanes) {
      const next = nextDispatch(boardOf(project), withHardwareLead(workflowFor(project).activeAgents), now, optionsFor(userId, project, lanes));
      if (!next) break;
      const channel: ChatChannel = next.room === "chief" ? "main" : next.room;
      const card = boardOf(project).cards.find((c) => c.id === next.cardId);
      const orderId = randomUUID();
      const changed = await mutateProject(project.id, (p) => {
        // 그 사이 다른 요청이 먼저 넘겼을 수 있으니 저장 직전에 다시 고른다.
        const opts = optionsFor(userId, p, lanes);
        const again = nextDispatch(boardOf(p), withHardwareLead(workflowFor(p).activeAgents), now, opts);
        if (!again || again.room !== next.room || again.cardId !== next.cardId) throw new SkipDispatch();
        p.board = markDispatched(boardOf(p), again, now, !!opts.implied);
        p.messages.push({ id: orderId, role: "user", channel, text: orderText(p, again), createdAt: now, auto: true, cardTitle: boardOf(p).cards.find((c) => c.id === again.cardId)?.title, ...(lanes ? { behind: orderId } : {}) });
      }).catch((error) => { if (!(error instanceof SkipDispatch)) throw error; return null; });
      if (!lanes && hasActiveJob(userId)) return null;
      if (lanes && !changed) break;
      try { enqueueJob({ userId, projectId: project.id, channel, text: orderText(changed ?? project, next), ...(lanes ? { background: true, ...(card ? { card: { id: card.id, title: card.title } } : {}) } : {}) }); } catch { return first; }
      first ??= { projectId: project.id, room: next.room };
      if (!lanes) return first;
      project = changed!;
    }
    if (lanes && behind() >= lanes) break;
  }
  return first;
}
class SkipDispatch extends Error {}

export const ROOM_NAME: Record<string, string> = { chief: "대장 달그락", hwlead: "하드웨어 달그락", hw: "HW 달그락", sw: "SW 달그락", me: "ME 달그락", id: "ID 달그락" };
const minutes = (since: number) => Math.max(0, Math.round((Date.now() - since) / 60_000));

/** 지금 뒤에서 맡아 일하는 달그락들: 누가 무엇을 언제부터 */
export function teamNow(userId: string, projectId: string): Array<{ room: string; name: string; card: string | null; cardId: string | null; doing: string | null; state: "working" | "queued"; minutes: number }> {
  return turnsInFlight(userId).filter((t) => t.background && t.projectId === projectId).map((t) => ({ room: t.channel === "main" ? "chief" : t.channel, name: ROOM_NAME[t.channel === "main" ? "chief" : t.channel] ?? t.channel, card: t.talk ? `사용자와 이야기: ${t.title}` : t.title, cardId: t.cardId, doing: t.doing, state: t.claimed ? "working" as const : "queued" as const, minutes: minutes(t.since) }));
}

/**
 * 대장이 카드의 담당을 불렀을 때 바로 돌려줄 말: 맡겼는지, 줄을 섰는지, 시작하지 못하면 왜인지.
 * 부른 달그락의 일이 끝나기를 기다리지 않는다. null이면 이 사람의 길에서는 뒤에서 일을 시킬 수 없다.
 */
export async function callReport(userId: string, project: LocalProject, cardId: string): Promise<string> {
  const view = viewBoard(boardOf(project)), card = view.cards.find((c) => c.id === cardId);
  if (!card) return "카드를 찾지 못했어요.";
  const who = ROOM_NAME[card.owner] ?? card.owner, auto = boardOf(project).auto ?? {};
  const running = teamNow(userId, project.id).find((t) => t.cardId === cardId);
  if (running) return `${who}이 「${card.title}」을 맡았어요(${running.state === "working" ? "작업 중" : "곧 시작"}). 뒤에서 하니 기다리지 말고 사람과 이야기를 이어 가세요.`;
  const no = (why: string) => `「${card.title}」은 아직 시작하지 않았어요: ${why}`;
  if (card.turn !== "agent") return no("달그락 차례가 아니에요.");
  const wait = holdWhy(project, card);
  if (wait) return no(wait);
  if (!helperLanes(userId) || !await helperReady(userId)) return no("뒤에서 함께 일할 수 있는 연결 앱이 없어요. 급한 것만 이 턴에서 직접 하세요.");
  if (auto.on === false) return no("사람이 '결과' 화면의 '자동 진행'을 꺼 두었어요. 켜 달라고 하거나, 급한 것만 이 턴에서 직접 하세요.");
  if (workflowFor(project).phase !== "workshop" && !auto.on) return no("빌드를 시작한 뒤에 맡길 수 있어요.");
  if (card.heldBy.length) return no(`먼저 끝나야 하는 카드가 있어요(${card.heldBy.join(", ")}). 끝나면 이어서 시작해요.`);
  if (auto.day === new Date().toISOString().slice(0, 10) && (auto.count ?? 0) >= AUTO_DAILY_LIMIT) return no("오늘 맡길 수 있는 횟수를 다 썼어요.");
  if (backgroundResting(userId)) return no("방금 맡긴 일이 실패해서 잠시 쉬고 있어요. 10분 안에 다시 시작해요.");
  const busy = teamNow(userId, project.id);
  return `「${card.title}」은 줄을 섰어요${busy.length ? `: ${busy.map((t) => `${t.name} 「${t.card ?? "맡은 일"}」`).join(", ")} 다음에 저절로 시작해요` : ". 자리가 나면 저절로 시작해요"}. 기다리지 말고 사람과 이야기를 이어 가세요.`;
}
