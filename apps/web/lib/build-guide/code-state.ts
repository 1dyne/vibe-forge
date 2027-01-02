import { lastFlash, notesOf } from "../firmware-notes";
import type { LocalProject } from "../project-types";
import { deviceOf } from "./devices";

// 보드에 올린 코드의 상태. 단계 목록, '만드는 것' 표, '올릴 장치' 고르기가 모두 이 하나를 읽는다: 같은 보드가 곳마다 다르게 보이지 않는다.

/** todo 아직 안 올림 · check 올렸는데 됐는지 아직 답하지 않음 · again 그 뒤로 코드가 새로 나옴 · done 올림 */
export type CodeState = "todo" | "check" | "again" | "done";
export const CODE_TEXT: Record<CodeState, string> = { todo: "올리기 전", check: "확인 전", again: "다시 올리기", done: "올림" };

/** 지금 올릴 코드의 버전: 코드 자리에 적힌 것, 없으면 코드 설명에 적힌 것 */
export const madeVersion = (project: Pick<LocalProject, "codeSpace" | "firmware">, unitId?: string): string | null =>
  (unitId ? project.codeSpace?.units?.[unitId]?.version : project.codeSpace?.firmware?.version) ?? notesOf(project, unitId)?.version ?? null;

/** stepDone: 사람이 그 단계를 끝냈다(다른 길로 올린 기록 없이도) */
export function codeStateOf(project: Pick<LocalProject, "codeSpace" | "firmware">, stepId: string, stepDone: boolean): CodeState {
  const { unitId, instance } = deviceOf(stepId), last = lastFlash(project, unitId, instance), made = madeVersion(project, unitId);
  if (!last) return stepDone ? "done" : "todo";
  if (last.version && made && last.version !== made) return "again";
  return stepDone ? "done" : "check";
}
