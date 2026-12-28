import type { LocalProject } from "../project-types";

/** 코딩 턴인가: 코드 작업 공간이 있고, 소프트웨어 방이거나 최근 30분 안에 코드 화면을 열었거나 코드를 고쳤을 때. 화면의 어림(lib/turn-cost.ts)도 이것을 본다 */
export function isCodingTurn(project: Pick<LocalProject, "codeSpace"> | null | undefined, channel: string, now = Date.now()): boolean {
  const meta = project?.codeSpace;
  if (!meta) return false;
  if (channel === "sw") return true;
  const recent = Math.max(Date.parse(meta.openedAt ?? "") || 0, Date.parse(meta.updatedAt) || 0);
  return now - recent < 30 * 60_000;
}
