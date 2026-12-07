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
