import { randomUUID } from "node:crypto";
import type { ApprovalKind } from "./helper-activity";

// 연결 앱이 사람에게 묻는 일(코딩 권한, 명령 실행, 보드 올리기, 도구 내려받기)을 화면의 단추로 받는 자리.
// 비개발자는 연결 앱의 검은 창을 보지 않으므로, 화면만 보고도 허락할 수 있어야 한다.
//
//   - 물음은 연결 앱만 올리고(연결 앱의 증표), 답은 로그인한 본인만 누른다(브라우저의 로그인). 서로의 자리를 대신할 수 없다.
//   - 물음 하나에 답은 한 번이다. 답은 그 물음에만 통한다.
//   - 메모리에만 있다. 명령 원문을 저장하지 않는다.
//   - 연결 앱이 기다리기를 멈추면(꺼짐, 창에서 먼저 답함) 물음도 사라진다.

export type AskAnswer = "once" | "always" | "no";
export type HelperAsk = { id: string; kind: ApprovalKind; label: string; detail: string; always: boolean; projectId: string | null; projectName: string; at: number };
type Kept = HelperAsk & { userId: string; answer: AskAnswer | null; seenAt: number; wakers: Set<() => void> };

/** 연결 앱은 25초마다 다시 기다린다. 이만큼 소식이 없으면 연결 앱이 꺼진 것으로 보고 거둔다 */
export const ASK_ALIVE_MS = 60_000;
export const ASK_WAIT_MS = 25_000;
const MAX_PER_USER = 10;

const key = Symbol.for("dalgeurak.helperAsks");
type State = { asks: Map<string, Kept>; watchers: Map<string, Set<() => void>> };
const state: State = ((globalThis as Record<symbol, unknown>)[key] as State | undefined) ?? { asks: new Map(), watchers: new Map() };
(globalThis as Record<symbol, unknown>)[key] = state;

const wakeUser = (userId: string) => { for (const wake of [...(state.watchers.get(userId) ?? [])]) wake(); };
function drop(ask: Kept) { state.asks.delete(ask.id); for (const wake of [...ask.wakers]) wake(); wakeUser(ask.userId); }
function sweep(now = Date.now()) { for (const ask of [...state.asks.values()]) if (now - ask.seenAt > ASK_ALIVE_MS) drop(ask); }
const mine = (userId: string) => { sweep(); return [...state.asks.values()].filter((a) => a.userId === userId); };

function nap(set: Set<() => void>, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const done = () => { clearTimeout(timer); set.delete(done); resolve(); };
    const timer = setTimeout(done, ms);
    set.add(done);
  });
}

export function openAsk(userId: string, input: Omit<HelperAsk, "id" | "at">, now = Date.now()): HelperAsk {
  const old = mine(userId);
  while (old.length >= MAX_PER_USER) drop(old.shift()!);
  const ask: Kept = { ...input, id: randomUUID(), at: now, userId, answer: null, seenAt: now, wakers: new Set() };
  state.asks.set(ask.id, ask);
  wakeUser(userId);
  return ask;
}

/** 연결 앱이 답을 기다린다. 물음이 없으면 undefined, 아직 답이 없으면 null. 답은 한 번 건네고 지운다 */
export async function waitAsk(userId: string, id: string, waitMs = ASK_WAIT_MS): Promise<AskAnswer | null | undefined> {
  sweep();
  const ask = state.asks.get(id);
  if (!ask || ask.userId !== userId) return undefined;
  ask.seenAt = Date.now();
  if (!ask.answer && waitMs > 0) await nap(ask.wakers, waitMs);
  if (!ask.answer) { if (state.asks.get(id) !== ask) return undefined; ask.seenAt = Date.now(); return null; }
  state.asks.delete(id);
  return ask.answer;
}

export function closeAsk(userId: string, id: string): void { const ask = state.asks.get(id); if (ask?.userId === userId) drop(ask); }

/** 사람이 화면에서 답한다. 이미 답했거나 사라진 물음이면 false */
export function answerAsk(userId: string, id: string, answer: AskAnswer): boolean {
  sweep();
  const ask = state.asks.get(id);
  if (!ask || ask.userId !== userId || ask.answer || (answer === "always" && !ask.always)) return false;
  ask.answer = answer;
  for (const wake of [...ask.wakers]) wake();
  wakeUser(userId);
  return true;
}

/** 화면에 띄울 물음. known(지금 화면에 있는 번호들)과 같으면 바뀔 때까지 기다린다 */
export async function listAsks(userId: string, known: string | null, waitMs = 20_000): Promise<HelperAsk[]> {
  const open = () => mine(userId).filter((a) => !a.answer).map(({ id, kind, label, detail, always, projectId, projectName, at }) => ({ id, kind, label, detail, always, projectId, projectName, at }));
  const now = open();
  if (known === null || waitMs <= 0 || now.map((a) => a.id).join(",") !== known) return now;
  const set = state.watchers.get(userId) ?? new Set();
  state.watchers.set(userId, set);
  await nap(set, waitMs);
  if (!set.size && state.watchers.get(userId) === set) state.watchers.delete(userId);
  return open();
}

export function resetHelperAsks() { state.asks.clear(); state.watchers.clear(); }
