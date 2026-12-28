import type { AgentId, LocalProject } from "./project-types";

// 어느 달그락이 '지금 실제로' 일하고 있는가.
//
// 작업 카드의 차례가 달그락(turn=agent)이라는 것은 "그 달그락이 맡은 일이 있다"는 뜻일 뿐이다.
// 설계 받기를 누르면 카드 열 장이 한꺼번에 달그락 차례로 생기는데, 그때 실제로 답을 쓰고 있는
// 달그락은 많아야 하나다. 화면이 맡은 일만으로 망치질을 그리면 모두가 일하는 것처럼 보인다.
//
// 그래서 '일하는 중'은 아래 셋 중 하나가 있을 때만이다.
//   1) 이 화면에서 지금 답이 흘러나오고 있는 대장간 (local)
//   2) 서버가 알고 있는, 맡아서 답하고 있는 턴 (active: 연결 앱·웹 안의 AI·자동 진행)
//   3) 연결한 AI가 report_progress로 방금(2분 안) 남긴 진행 표시에 끝나지 않은 단계가 있을 때 (대장).
//      단, 그 뒤에 대장의 답이 이미 기록됐으면 그 턴은 끝난 것이다: 남은 단계가 있어도 사람의 답을 기다리는 중이다.

export type ActiveTurn = { projectId: string | null; channel: string };
export const LIVE_STATUS_MS = 120_000;

const roomOf = (channel: string): AgentId | null =>
  channel === "main" ? "chief" : (["hwlead", "hw", "sw", "me", "id"] as string[]).includes(channel) ? (channel as AgentId) : null;

/** 진행 표시(liveStatus)가 '지금 일하는 중'을 뜻하는가. 진행 단계 카드와 대장간 그림이 같은 답을 쓴다 */
export function liveStatusWorking(project: Pick<LocalProject, "liveStatus"> & { messages?: LocalProject["messages"] }, now = Date.now(), windowMs = LIVE_STATUS_MS): boolean {
  const live = project.liveStatus;
  if (!live || !live.plan.some((item) => item.status !== "done")) return false;
  const at = new Date(live.updatedAt).getTime();
  if (now - at >= windowMs) return false;
  return !(project.messages ?? []).some((m) => m.role === "assistant" && (m.channel ?? "main") === "main" && new Date(m.createdAt).getTime() > at);
}

export function liveRooms(project: (Pick<LocalProject, "id" | "liveStatus"> & { messages?: LocalProject["messages"] }) | null, opts: { active?: ActiveTurn[]; local?: AgentId | null; now?: number } = {}): AgentId[] {
  if (!project) return [];
  const out = new Set<AgentId>();
  if (opts.local) out.add(opts.local);
  for (const turn of opts.active ?? []) {
    if (turn.projectId !== project.id) continue;
    const room = roomOf(turn.channel);
    if (room) out.add(room);
  }
  if (liveStatusWorking(project, opts.now ?? Date.now())) out.add("chief");
  return [...out];
}

/** 연결 앱이 뒤에서 하는 일. id로 그 말을 이어 받아 볼 수 있다(/api/helper/jobs/<id>) */
export type BehindTurn = { id: string; projectId: string | null; room: string; title: string | null; cardId?: string | null; doing?: string | null; since: number | null };
const PART: Record<string, string> = { hw: "HW", hwlead: "HW", sw: "SW", me: "ME", id: "ID", chief: "대장" };
/** 뒤에서 하는 일의 이름. 짧은 명사로: 펌웨어 · 앱 · HW */
export const behindName = (turn: Pick<BehindTurn, "room" | "title">): string =>
  /펌웨어|스케치|firmware/i.test(turn.title ?? "") ? "펌웨어" : turn.room === "sw" && /앱|화면/.test(turn.title ?? "") ? "앱" : PART[turn.room] ?? "달그락";
/** 화면의 작은 한 줄: "펌웨어 작업 중 · 앱 대기". 하는 일이 없으면 null */
export function behindLabel(turns: BehindTurn[], projectId: string | null | undefined): string | null {
  const mine = turns.filter((t) => projectId && t.projectId === projectId);
  if (!mine.length) return null;
  const names = (list: BehindTurn[]) => [...new Set(list.map(behindName))].join("·");
  const now = mine.filter((t) => t.since != null), wait = mine.filter((t) => t.since == null);
  return [now.length ? `${names(now)} 작업 중` : "", wait.length ? `${names(wait)} 대기` : ""].filter(Boolean).join(" · ");
}
