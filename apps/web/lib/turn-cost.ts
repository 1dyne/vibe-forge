// 무거운 턴(분석, 설계 받기, 이어서 설계, 코드 만들기, 빌드 시작)을 누르기 전에 보이는 한 줄: 예상 비용의 범위와 지금 잔액.
// 순수 계산만 둔다. 값은 /api/helper/status의 webAi.estimate에서 온다(lib/web-ai/status.ts).

export type TurnCostKind = "analysis" | "design" | "code" | "turn";
export type TurnEstimate = { minKrw: number; maxKrw: number; minUsd: number; wait: string };
export type CostStatus = { path?: string | null; webAi?: { balanceUsd: number; balanceKrw: number; /** 사전 조사 한 번의 값(원). 조사 카드에 보인다 */ researchKrw?: number; estimate?: Partial<Record<TurnCostKind, TurnEstimate>> } | null };

const won = (krw: number) => `${Math.max(0, Math.round(krw)).toLocaleString("ko-KR")}원`;

/**
 * 버튼 위의 한 줄. 웹 안의 AI가 답하는 사람에게만 있다(내 AI로 답하면 달그락 잔액이 들지 않는다 → null).
 * short: 잔액이 최소 비용에 못 미쳐 시작할 수 없다. 버튼은 눌리지 않고, 이 줄이 까닭을 말한다.
 */
export function turnCostLine(status: CostStatus | null, kind: TurnCostKind): { line: string; short: boolean } | null {
  const e = status?.path === "server" ? status.webAi?.estimate?.[kind] : null;
  if (!e || !status?.webAi) return null;
  const short = status.webAi.balanceUsd < e.minUsd;
  if (short) return { line: `잔액 부족 · 최소 약 ${won(e.minKrw)} 필요 (잔액 약 ${won(status.webAi.balanceKrw)})`, short };
  return { line: `예상 약 ${won(e.minKrw)}~${won(e.maxKrw)} · 잔액 약 ${won(status.webAi.balanceKrw)} · ${e.wait}`, short };
}
