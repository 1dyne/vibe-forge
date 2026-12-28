import type { LocalProject } from "../project-types";
import { designChecks, designChecksText } from "./index";

// 도구(mcp-tools.ts)에 끼워 넣는 고리. 검사 결과로 저장을 막지 않는다: 먼저 저장하고, 꼭 고칠 것은 응답 글과 화면의 고칠 곳(lib/design-fixes.ts)에 남긴다. 만들기로 넘어가는 문은 사람이 누르는 승인(workflow)이 지킨다.
// 로직은 여기와 checkers/*에 둔다.

type Which = Array<"wiring" | "print" | "tolerance">;

/** 저장한 뒤 도구 응답 글에 붙일 요약과 고치는 방법 */
export function designNote(project: LocalProject, which: Which): string {
  return designChecksText(designChecks(project), which);
}
