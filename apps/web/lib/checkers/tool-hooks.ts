import type { LocalProject } from "../project-types";
import { ToolError } from "../tool-kit";
import { blockingReasons, designChecks, designChecksText } from "./index";
import { eulReul } from "./geometry";

// 도구(mcp-tools.ts)에 끼워 넣는 두 줄짜리 고리. 로직은 여기와 checkers/*에 둔다.

type Which = Array<"wiring" | "print" | "tolerance">;

/**
 * 저장하기 전에 부른다: 저장될 모습(candidate)에 출처가 있는 규칙의 blocked가 있으면 거절한다.
 * 출처를 확인하지 못한 규칙의 blocked는 severity.ts에서 이미 "확인 필요"로 낮춰져 여기 오지 않는다.
 */
export function guardDesign(candidate: LocalProject, which: Which, what: string): void {
  const reasons = blockingReasons(designChecks(candidate), which);
  if (reasons.length) throw new ToolError(`${eulReul(what)} 저장하지 못했어요. 설계 검사에서 막힌 것이 있어요:\n${reasons.slice(0, 6).map((r) => `- ${r}`).join("\n")}`);
}

/** 저장한 뒤 도구 응답 글에 붙일 요약과 고치는 방법 */
export function designNote(project: LocalProject, which: Which): string {
  return designChecksText(designChecks(project), which);
}
