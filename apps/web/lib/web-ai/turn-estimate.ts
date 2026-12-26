import { turnLimits } from "./loop";
import { cachedTurnStats, type TurnKind, type TurnSample } from "./spend-guard";
import { codingLimits } from "../code-space/coding-turn";

/**
 * 누르기 전에 보이는 어림: 무거운 턴 하나에 보통 드는 금액의 범위(달러, 사용자 몫)와 보통 걸리는 시간.
 *
 * 실제로 잰 값에서 나온다: 끝까지 간 턴마다 종류·금액·걸린 시간을 운영자 장부에 남기고(spend-guard.ts settle의 sample),
 * 표본이 MIN_SAMPLES개 이상이면 그 가운데(25%~75% 자리. 설계는 큰 물건이 넘치지 않게 90% 자리까지)를 범위로, 가운데 값의 시간을 "보통 N분"으로 보인다.
 * 표본이 모자라면 아래 기본값을 쓴다(가짜 모델로 잰 값: scripts/replay-new-project.mts).
 * 범위의 위쪽은 서버가 그 턴에 허락하는 가장 큰 금액(턴 상한)을 넘지 않는다.
 *
 * 시간에는 자리를 기다린 시간도 들어간다(사람이 누른 때부터 답이 올 때까지).
 * 상한에서 끊긴 설계 턴의 값은 프로젝트에 쌓아 두었다가(designRun.spentUsd) 설계가 끝나면 전체를 design 표본 하나로 남긴다: 그 값도 사람이 낸 값이다.
 * analysis = 첫 질문에 답한 뒤 분석을 만드는 턴, design = 설계 한 번 전체, resume = 이어서 설계 한 번, code = 코드 만들기, turn = 보통의 답 한 번.
 */
export type { TurnKind } from "./spend-guard";
export const MIN_SAMPLES = 3;
/** 표본이 없을 때의 범위(달러)와 시간(초). scripts/replay-new-project.mts의 '후' 값에서 잡았다 */
export const DEFAULT_ESTIMATE: Record<TurnKind, { minUsd: number; maxUsd: number; sec: number }> = {
  analysis: { minUsd: 0.35, maxUsd: 0.6, sec: 100 },
  // 설계 한 번 전체(끊겨서 '이어서 설계'로 나눠 한 것까지 합친 값). 바깥 테스터의 실제 값(2026-12): 약 1.3~1.9달러(두 번에 걸친 것 포함), 6분~8분 40초
  // 전체로 잰 값(2026-12): 2,012 · 2,300 · 2,611 · 2,749 · 4,826원(책상 로봇, 두 번에 나눠 약 13분)
  design: { minUsd: 1.45, maxUsd: 3.5, sec: 480 },
  // 이어서 설계 한 번(남은 조각만). 자기 어림을 따로 보인다
  // 잰 값(2026-12): 1,721 · 2,566원, 약 6분
  resume: { minUsd: 1.2, maxUsd: 1.9, sec: 360 },
  // 실제로 잰 값(2026-12, 바깥 테스터): 577원과 1,207원, 2분 20초~3분 20초
  code: { minUsd: 0.38, maxUsd: 0.95, sec: 170 },
  turn: { minUsd: 0.03, maxUsd: 0.12, sec: 40 }
};

/**
 * 시작할 수 있는 가장 적은 잔액(달러). 보이는 범위의 아래쪽보다 낮게 둔다:
 * 처음 받는 한도(기본 1달러)로도 설계를 시작할 수 있어야 하고, 모자라면 턴이 된 데까지 저장하고 멈춘다(이어서 설계).
 */
const START_FLOOR: Partial<Record<TurnKind, number>> = { design: 0.9, resume: 0.3 };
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
  return { usd, minUsd: turnEstimate("turn").startUsd };
}

/** 설계 한 번을 몇 번까지 나눠 누를 수 있다고 보는가(전체 어림의 위쪽 한계 = 턴 상한 × 이 값) */
const DESIGN_PARTS_MAX = 3;
export function turnEstimate(kind: TurnKind, samples: TurnSample[] = cachedTurnStats()[kind] ?? []): { minUsd: number; maxUsd: number; wait: string; /** 보통 걸리는 시간(초) */ sec: number; /** 이 턴을 시작하는 데 필요한 가장 적은 잔액 */ startUsd: number; /** 잰 표본에서 나왔는가(아니면 기본값) */ measured: boolean; samples: number; /** design: 한 번에 끝나지 않고 '이어서 설계'로 나뉠 수 있다(잰 설계의 넷 가운데 하나 이상이 나뉘었거나, 보통 값이 턴 상한을 넘는다) */ split?: boolean } {
  const turnCap = turnLimits(kind === "design" || kind === "resume").maxUsd;
  // 설계 전체는 여러 턴에 걸칠 수 있어 턴 하나의 상한으로 자르지 않는다
  const cap = kind === "design" ? turnCap * DESIGN_PARTS_MAX : turnCap;
  // 시작하는 데 필요한 금액은 턴 하나의 것이다(전체가 아니다)
  const start = (low: number) => round(Math.min(low, turnCap, START_FLOOR[kind] ?? Infinity));
  const round = (usd: number) => Math.round(usd * 1000) / 1000;
  const recent = samples.slice(-20);
  if (recent.length >= MIN_SAMPLES) {
    const usd = recent.map((s) => s.usd).sort((a, b) => a - b), sec = recent.map((s) => s.sec).sort((a, b) => a - b);
    const low = at(usd, 0.25), high = Math.max(at(usd, kind === "design" || kind === "resume" ? 0.9 : 0.75), low);
    const split = kind === "design" ? recent.filter((x) => (x.parts ?? 1) > 1).length * 4 >= recent.length || high > turnCap : undefined;
    return { startUsd: start(low), minUsd: round(Math.min(low, cap)), maxUsd: round(Math.min(high, cap)), wait: waitLine(at(sec, 0.5)), sec: at(sec, 0.5), measured: true, samples: recent.length, ...(split != null ? { split } : {}) };
  }
  const base = DEFAULT_ESTIMATE[kind];
  // 잰 값이 없을 때: 바깥 사람의 설계가 두 번으로 나뉘었으므로 나뉠 수 있다고 말한다
  return { startUsd: start(base.minUsd), minUsd: round(Math.min(base.minUsd, cap)), maxUsd: round(Math.min(base.maxUsd, cap)), wait: waitLine(base.sec), sec: base.sec, measured: false, samples: recent.length, ...(kind === "design" ? { split: true } : {}) };
}
