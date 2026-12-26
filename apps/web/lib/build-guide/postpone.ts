import { firmwareOf } from "../firmware-notes";
import type { LocalProject } from "../project-types";
import type { GuideStep, StepStatus } from "./types";

// 코드 올리기를 나중으로 미룬 상태. 계산만 한다.
// 미룬 것은 끝난 것이 아니다: '코드 올리기'는 남고, 코드가 있어야 하는 단계도 "코드 올린 뒤에"로 남는다.
// 코드와 상관없는 단계(몸체 만들기)는 그대로 이어서 한다. 그것까지 다 하면 다시 코드 올리기로 돌아온다.

type P = Pick<LocalProject, "buildGuide" | "firmware">;
/** 보드에 코드를 올린 기록이 있는가 */
export const codeUploaded = (project: Pick<LocalProject, "firmware">): boolean => firmwareOf(project as LocalProject).flashes.some((f) => f.ok);
/** 코드 올리기를 미뤄 두었는가 */
export const codePostponed = (project: P): boolean => project.buildGuide?.state.results.flash?.status === "skipped" && !codeUploaded(project);
/** 이 단계가 끝났는가 */
export function stepFinished(step: Pick<GuideStep, "id" | "needsCode">, status: StepStatus | undefined, postponed: boolean): boolean {
  if (postponed && step.id === "flash") return false;
  return status === "done" || status === "skipped";
}
