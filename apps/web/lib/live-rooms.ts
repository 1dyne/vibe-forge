import type { AgentId, LocalProject } from "./project-types";

// 어느 달그락이 '지금 실제로' 일하고 있는가.
//
// 작업 카드의 차례가 달그락(turn=agent)이라는 것은 "그 달그락이 맡은 일이 있다"는 뜻일 뿐이다.
// 빌드 시작을 누르면 카드 열 장이 한꺼번에 달그락 차례로 생기는데, 그때 실제로 답을 쓰고 있는
// 달그락은 많아야 하나다. 화면이 맡은 일만으로 망치질을 그리면 모두가 일하는 것처럼 보인다.
//
// 그래서 '일하는 중'은 아래 셋 중 하나가 있을 때만이다.
//   1) 이 화면에서 지금 답이 흘러나오고 있는 대장간 (local)
//   2) 서버가 알고 있는, 맡아서 답하고 있는 턴 (active: 연결 앱·웹 안의 AI·자동 진행)
//   3) 연결한 AI가 report_progress로 방금(2분 안) 남긴 진행 표시에 끝나지 않은 단계가 있을 때 (대장)

export type ActiveTurn = { projectId: string | null; channel: string };
export const LIVE_STATUS_MS = 120_000;

const roomOf = (channel: string): AgentId | null =>
  channel === "main" ? "chief" : (["hwlead", "hw", "sw", "me", "id"] as string[]).includes(channel) ? (channel as AgentId) : null;

export function liveRooms(project: Pick<LocalProject, "id" | "liveStatus"> | null, opts: { active?: ActiveTurn[]; local?: AgentId | null; now?: number } = {}): AgentId[] {
  if (!project) return [];
  const out = new Set<AgentId>();
  if (opts.local) out.add(opts.local);
  for (const turn of opts.active ?? []) {
    if (turn.projectId !== project.id) continue;
    const room = roomOf(turn.channel);
    if (room) out.add(room);
  }
  const live = project.liveStatus;
  if (live && (opts.now ?? Date.now()) - new Date(live.updatedAt).getTime() < LIVE_STATUS_MS && live.plan.some((item) => item.status !== "done")) out.add("chief");
  return [...out];
}
