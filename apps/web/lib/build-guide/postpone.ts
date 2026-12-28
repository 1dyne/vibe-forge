import { firmwareOf } from "../firmware-notes";
import { flashAnswered, flashedAt, flashHeld, isFlashId } from "./devices";
import type { LocalProject } from "../project-types";
import type { GuideStep, StepStatus } from "./types";

// 코드 올리기를 나중으로 미룬 상태. 계산만 한다.
// 미룬 것은 끝난 것이 아니다: '코드 올리기'는 남고, 코드가 있어야 하는 단계도 "코드 올린 뒤에"로 남는다.
// 코드와 상관없는 단계(몸체 만들기)는 그대로 이어서 한다. 그것까지 다 하면 다시 코드 올리기로 돌아온다.

type P = Pick<LocalProject, "buildGuide" | "firmware">;
/** 보드에 코드를 올린 기록이 있는가 */
export const codeUploaded = (project: Pick<LocalProject, "firmware">): boolean => firmwareOf(project as LocalProject).flashes.some((f) => f.ok);
/** 코드 올리기를 미뤄 두었는가 */
export const codePostponed = (project: P): boolean => Object.entries(project.buildGuide?.state.results ?? {}).some(([id, r]) => isFlashId(id) && r.status === "skipped" && !flashedAt(project, id));
/** 이 단계가 끝났는가. 장치가 여럿이면 미룬 것은 그 장치의 코드만이다: 이미 올린 장치의 올리기는 끝난 것이다 */
export function stepFinished(step: Pick<GuideStep, "id" | "needsCode">, status: StepStatus | undefined, postponed: boolean, project?: Pick<LocalProject, "firmware">): boolean {
  if (postponed && isFlashId(step.id) && status !== "done" && !(project && flashedAt(project, step.id))) return false;
  // 화면에서 올린 것은 사람이 결과를 보고 '됐어요'나 '다음'을 눌러야 끝난다. 미뤄 둔 단계도 마찬가지다
  if (project && isFlashId(step.id) && status !== "done") return flashAnswered(project, step.id) || (status === "skipped" && !flashHeld(project, step.id));
  return status === "done" || status === "skipped";
}

/** 코드를 미루기 전에 되묻는 말. 닫는 몸이 없는 것(밴드·패드로 붙이는 것)에는 '닫는다'고 말하지 않는다 */
export function postponeAsk(steps: Array<Pick<GuideStep, "kind" | "title" | "action" | "lines">>): string | null {
  const body = steps.filter((s) => s.kind === "housing" || s.kind === "close");
  if (!body.length) return null;
  if (body.some((s) => s.kind === "close" || /닫기|닫아요/.test(`${s.title} ${s.action}`))) return "지금 미루면 회로가 되는지 못 본 채 몸을 닫게 돼요. 안 되면 다시 열어야 해요.";
  const on = body.map((s) => /(밴드|옷|모자|가방|끈)에?/.exec(`${s.title} ${s.action} ${(s.lines ?? []).join(" ")}`)?.[1]).find(Boolean);
  return on ? `지금 미루면 되는지를 ${on}에 붙인 뒤에야 확인하게 돼요. 안 되면 다시 떼어야 해요.` : "지금 미루면 되는지를 몸체에 넣은 뒤에야 확인하게 돼요. 안 되면 다시 꺼내야 해요.";
}
