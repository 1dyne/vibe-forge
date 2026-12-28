import { boardOf, viewBoard } from "./board";
import type { BehindTurn } from "./live-rooms";
import type { AgentId, ChatMessage, LocalProject } from "./project-types";

// 프로젝트 아래에 보이는 하위 달그락의 채팅.
//
// 대장이 일을 맡기면 그 달그락(HW·SW·ME·ID)의 채팅이 그 프로젝트 아래에 한 줄로 뜬다. 달그락마다 한 줄이라 카드가 많아도 쌓이지 않는다.
// 일하는 중은 연결 앱이 실제로 받아 간 일이 있을 때만이다. 부르기만 한 일은 '대기'다. 끝난 것은 열어 둔 프로젝트에서만, 하루 동안 흐리게 남는다.

export type CrewState = "working" | "queued" | "done" | "failed";
export type CrewRoom = { agent: AgentId; state: CrewState; /** 지금 하는(또는 마지막에 한) 일 */ title: string; /** 지금 무엇을 하는지, 끝났으면 한 줄 결과 */ line: string | null; jobId: string | null; since: number | null; /** 그 뒤에 더 기다리는 일 수 */ more: number };
export const CREW_STATE: Record<CrewState, string> = { working: "작업 중", queued: "대기", done: "끝남", failed: "멈춤" };
/** 사람이 부르는 이름. 대장도 이 이름으로 말한다 */
export const CREW_NAME: Record<AgentId, string> = { chief: "대장 달그락", hwlead: "하드웨어 달그락", hw: "HW 달그락", sw: "SW 달그락", me: "ME 달그락", id: "ID 달그락" };
const ORDER: AgentId[] = ["hwlead", "hw", "sw", "me", "id", "chief"];
const RANK: Record<CrewState, number> = { working: 0, queued: 1, failed: 2, done: 3 };
/** 끝난 채팅을 목록에 남겨 두는 시간 */
export const SETTLED_MS = 24 * 3600_000;

export function crewRooms(project: LocalProject, behind: BehindTurn[], opts: { selected?: boolean; now?: number } = {}): CrewRoom[] {
  const now = opts.now ?? Date.now(), out = new Map<AgentId, CrewRoom>(), mine = behind.filter((b) => b.projectId === project.id), listed = new Set(mine.map((b) => b.cardId));
  for (const b of [...mine].sort((x, y) => (x.since ?? Infinity) - (y.since ?? Infinity))) {
    const agent = b.room as AgentId, had = out.get(agent);
    if (had) { had.more++; continue; }
    out.set(agent, { agent, state: b.since == null ? "queued" : "working", title: b.title ?? "맡긴 일", line: b.since == null ? null : b.doing ?? null, jobId: b.id, since: b.since, more: 0 });
  }
  // 대장이 불렀지만 앞의 일이 끝나기를 기다리는 카드
  for (const c of boardOf(project).cards) {
    if (!c.called || c.turn !== "agent" || c.owner === "chief" || listed.has(c.id)) continue;
    const had = out.get(c.owner);
    if (had) had.more++; else out.set(c.owner, { agent: c.owner, state: "queued", title: c.title, line: null, jobId: null, since: null, more: 0 });
  }
  if (opts.selected) for (const m of [...project.messages].reverse()) {
    const agent = m.agent ?? null;
    if (!m.behind || !m.outcome || !agent || out.has(agent) || now - Date.parse(m.createdAt) > SETTLED_MS) continue;
    out.set(agent, { agent, state: m.cut ? "failed" : "done", title: m.cardTitle ?? "맡긴 일", line: m.cut ?? m.outcome, jobId: null, since: Date.parse(m.createdAt), more: 0 });
  }
  return [...out.values()].sort((a, b) => RANK[a.state] - RANK[b.state] || ORDER.indexOf(a.agent) - ORDER.indexOf(b.agent));
}

/** 그 달그락이 사람의 답을 기다리는 물음 */
export const openAsks = (project: LocalProject, agent: AgentId) => viewBoard(boardOf(project)).cards.filter((c) => c.owner === agent && c.active && c.turn === "person" && c.ask).map((c) => ({ id: c.id, title: c.title, ask: c.ask! }));

/** 그 달그락의 채팅: 대장이 맡긴 말과 그 달그락이 한 말. 예전 채널에 남은 말도 함께 */
export function crewMessages(project: Pick<LocalProject, "messages">, agent: AgentId, max = 24): ChatMessage[] {
  const orders = new Set(project.messages.filter((m) => m.behind && m.agent === agent).map((m) => m.behind));
  return project.messages.filter((m) => m.text.trim() && (m.behind ? m.agent === agent || (m.role === "user" && (m.channel === agent || orders.has(m.behind))) : agent !== "chief" && m.channel === agent)).slice(-max);
}
