import { CAL_CONTRACT } from "../device/calibrate";
import type { TurnLimits } from "../web-ai/loop";

// 웹 안의 AI의 '코딩 턴' 상한. 코드를 고치는 턴은 읽기·고치기·컴파일·다시 고치기를 여러 번 돌아야 해서
// 보통 턴(도구 16번, 0.5달러, 180초)으로는 모자란다. 운영자가 따로 정할 수 있게 환경 변수 자리를 나눈다.
//   WEB_AI_CODING_MAX_TOOL_CALLS (기본 40) · WEB_AI_CODING_MAX_USD (기본 1) · WEB_AI_CODING_MAX_SECONDS (기본 420)
// 코딩 턴인지는 lib/code-space/service.ts의 isCodingTurn이 정한다.

const num = (name: string, fallback: number) => { const raw = process.env[name]; const value = raw === undefined || raw.trim() === "" ? fallback : Number(raw); return Number.isFinite(value) && value > 0 ? value : fallback; };

export function codingLimits(base: TurnLimits): TurnLimits {
  return {
    ...base,
    maxToolCalls: num("WEB_AI_CODING_MAX_TOOL_CALLS", 40),
    maxUsd: num("WEB_AI_CODING_MAX_USD", 1),
    maxMs: num("WEB_AI_CODING_MAX_SECONDS", 420) * 1000
  };
}

/** 코딩 턴에만 덧붙이는 지침(턴마다 바뀌는 뒤쪽 블록에 들어가 캐시를 깨지 않는다). 자세한 규칙은 안내문의 "달그락 안에서 코드 쓰기"에 있다 */
export function codingNote(): string {
  const limits = codingLimits({ maxToolCalls: 0, maxUsd: 0, maxMs: 0, maxTokensPerCall: 0 });
  return [
    "# 코딩 턴 (이 프로젝트에는 코드 작업 공간이 있고, 사람이 코드 화면을 보고 있거나 소프트웨어 방에 있다)",
    "- 작게 고친다: code_search나 code_read(줄 범위)로 고칠 곳을 먼저 읽고, code_edit로 그 부분만 바꾼다. 긴 파일을 code_write로 통째로 다시 쓰지 않는다. 코드를 답에 길게 붙이지 않는다(사람은 코드 화면에서 바뀐 줄을 본다).",
    "- 펌웨어를 고쳤으면 code_compile로 컴파일 결과를 보고 고친다. 오류가 돌아오면 그 파일·줄을 읽고 고쳐 다시 컴파일한다. 같은 오류를 세 번 고쳐도 안 되면 멈추고 막힌 곳을 그대로 말한다. 컴파일 횟수 제한에 걸리면 돌아온 이유를 그대로 전한다.",
    `- ${CAL_CONTRACT}`,
    "- 한 일은 log_dev_progress로 남긴다(한 일, 다음 할 일, 막힌 점). 사람이 하드웨어에서 확인할 것은 hardwareRequests에 적는다.",
    "- 하드웨어 확인이 필요하면 사람에게 무엇을 볼지 구체적으로 말한다: 무엇을 누르거나 꽂고, 어느 LED가 어떻게 되고, 시리얼 창에 어떤 줄이 나오면 되는지. 컴파일이 됐다는 것만으로 동작한다고 말하지 않는다.",
    "- 서버 프로그램(파이썬·Node 등)은 달그락 서버에서 실행하지 않는다. 파일로 쓰고, 내려받아 돌리는 순서를 code_list의 runGuide대로 안내한다. 실행해 보지 않은 것을 돌아간다고 말하지 않는다.",
    `- 이 턴은 도구를 ${limits.maxToolCalls}번까지 쓸 수 있다. 읽기와 찾기를 아껴 쓰고, 다 못 끝낼 것 같으면 끝내기 전에 어디까지 했고 무엇이 남았는지 log_dev_progress와 답에 남긴다.`
  ].join("\n");
}
