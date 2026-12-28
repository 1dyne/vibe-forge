import { randomUUID } from "node:crypto";
import { openAsks } from "./crew-rooms";
import { sayToRoom, type HelperImage } from "./helper-relay";
import { mutateProject } from "./local-project-store";
import type { AgentId, LocalProject } from "./project-types";

// 하위 달그락의 채팅에서 사람이 직접 하는 말.
//
// 대장에게 하는 말과 섞이지 않게 그 방의 기록으로만 남긴다(direct). 그 달그락이 일하는 중이면 하던 일에 끼워 넣고,
// 쉬고 있으면 그 말로 새 턴을 연다. 어느 쪽인지는 lib/helper-relay.ts의 sayToRoom이 정한다.

export const CREW_ROOMS = ["hwlead", "hw", "sw", "me", "id"] as const;
export type CrewRoomId = (typeof CREW_ROOMS)[number];

/** AI에게 건넬 글: 사람의 말 + 그 달그락이 물어 둔 것 */
export function crewText(project: LocalProject, agent: AgentId, text: string): string {
  const asks = openAsks(project, agent).slice(0, 4);
  return `${text || "(사진)"}${asks.length ? `\n\n(네가 사용자에게 물어 둔 것이다. 이 말이 그 답이면 update_work_card로 반영한다.\n${asks.map((a) => `- 「${a.title}」(cardId: ${a.id}) ${a.ask}`).join("\n")})` : ""}`;
}

export async function sayToCrew(input: { userId: string; project: LocalProject; agent: CrewRoomId; text: string; images: HelperImage[]; thumbs?: Array<{ name: string; dataUrl: string }> }) {
  const id = randomUUID();
  // 먼저 건넨다. 연결 앱이 꺼져 있으면 여기서 멈추고 기록도 남기지 않는다(쓰던 글은 화면에 그대로 있다)
  const sent = sayToRoom({ userId: input.userId, projectId: input.project.id, channel: input.agent, id, said: input.text, text: crewText(input.project, input.agent, input.text), images: input.images });
  const project = await mutateProject(input.project.id, (p) => { p.messages.push({ id, role: "user", channel: input.agent, text: input.text || "사진", createdAt: new Date().toISOString(), auto: true, direct: true, behind: sent.jobId, ...(input.thumbs?.length ? { attachments: input.thumbs } : {}) }); });
  return { ...sent, id, project };
}
