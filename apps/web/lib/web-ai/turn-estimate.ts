import { turnLimits } from "./loop";
import { cachedTurnStats, type TurnKind, type TurnSample } from "./spend-guard";
import { codingLimits } from "../code-space/coding-turn";

/**
 * 누르기 전에 보이는 어림: 무거운 턴 하나에 보통 드는 금액의 범위(달러, 사용자 몫)와 보통 걸리는 시간.
 *
 * 실제로 잰 값에서 나온다: 끝까지 간 턴마다 종류·금액·걸린 시간을 운영자 장부에 남기고(spend-guard.ts settle의 sample),
 * 표본이 MIN_SAMPLES개 이상이면 그 가운데(25%~75% 자리)를 범위로, 가운데 값의 시간을 "보통 N분"으로 보인다.
 * 표본이 모자라면 아래 기본값을 쓴다(가짜 모델로 잰 값: scripts/replay-new-project.mts).
 * 범위의 위쪽은 서버가 그 턴에 허락하는 가장 큰 금액(턴 상한)을 넘지 않는다.
 *
 * analysis = 첫 질문에 답한 뒤 분석을 만드는 턴, design = 설계 받기·이어서 설계, code = 코드 만들기, turn = 보통의 답 한 번.
 */
export type { TurnKind } from "./spend-guard";
export const MIN_SAMPLES = 3;
/** 표본이 없을 때의 범위(달러)와 시간(초). scripts/replay-new-project.mts의 '후' 값에서 잡았다 */
export const DEFAULT_ESTIMATE: Record<TurnKind, { minUsd: number; maxUsd: number; sec: number }> = {
  analysis: { minUsd: 0.35, maxUsd: 0.6, sec: 100 },
  design: { minUsd: 0.9, maxUsd: 1.4, sec: 200 },
  code: { minUsd: 0.4, maxUsd: 0.7, sec: 140 },
  turn: { minUsd: 0.03, maxUsd: 0.12, sec: 40 }
};

const at = (sorted: number[], q: number) => sorted[Math.min(sorted.length - 1, Math.max(0, Math.round((sorted.length - 1) * q)))];
/** "보통 3~4분" 같은 한 줄. 1분이 안 되면 "보통 1분 안" */
export function waitLine(sec: number): string {
  if (sec < 50) return "보통 1분 안";
  const low = Math.max(1, Math.floor(sec / 60)), high = Math.max(low + 1, Math.ceil(sec * 1.15 / 60));
  return `보통 ${low}~${high}분`;
}

/**
 * 수정안을 승인한 뒤 대장이 새 코드를 쓰는 턴의 어림(달러). 승인 카드에 "예상 약 N원"으로 보인다.
 * 보통 값은 WEB_AI_APPROVE_TYPICAL_USD(기본 0.8: 2026-12 사용자 테스트의 실제 값 0.815), 코딩 턴의 상한을 넘지 않는다.
 */
export function approveEstimate(): { usd: number; minUsd: number } {
  const cap = codingLimits(turnLimits(false)).maxUsd;
  const raw = Number(process.env.WEB_AI_APPROVE_TYPICAL_USD);
  const usd = Math.min(cap, Number.isFinite(raw) && raw > 0 ? raw : 0.8);
  return { usd, minUsd: turnEstimate("turn").minUsd };
}

export function turnEstimate(kind: TurnKind, samples: TurnSample[] = cachedTurnStats()[kind] ?? []): { minUsd: number; maxUsd: number; wait: string; /** 보통 걸리는 시간(초) */ sec: number; /** 잰 표본에서 나왔는가(아니면 기본값) */ measured: boolean; samples: number } {
  const cap = turnLimits(kind === "design").maxUsd;
  const round = (usd: number) => Math.round(usd * 1000) / 1000;
  const recent = samples.slice(-20);
  if (recent.length >= MIN_SAMPLES) {
    const usd = recent.map((s) => s.usd).sort((a, b) => a - b), sec = recent.map((s) => s.sec).sort((a, b) => a - b);
    const low = at(usd, 0.25), high = Math.max(at(usd, 0.75), low);
    return { minUsd: round(Math.min(low, cap)), maxUsd: round(Math.min(high, cap)), wait: waitLine(at(sec, 0.5)), sec: at(sec, 0.5), measured: true, samples: recent.length };
  }
  const base = DEFAULT_ESTIMATE[kind];
  return { minUsd: round(Math.min(base.minUsd, cap)), maxUsd: round(Math.min(base.maxUsd, cap)), wait: waitLine(base.sec), sec: base.sec, measured: false, samples: recent.length };
}
