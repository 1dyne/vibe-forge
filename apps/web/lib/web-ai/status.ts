import { accountById } from "../users";
import { creditOf, startCreditUsd } from "./credit-core";
import { ensureMonth } from "./plan";
import { pathFor, prefersWeb, webAiAllowed, webFirst } from "./path";
import { usdKrwRate, usdToKrw } from "./pricing";
import { researchEstimateUsd } from "./research";
import { approveEstimate, turnEstimate, type TurnKind } from "./turn-estimate";
import { loadTurnStats } from "./spend-guard";

/** 누르기 전에 보이는 어림 한 벌(원). 100원 단위로 올린다 */
const estimateKrw = (kind: TurnKind) => { const e = turnEstimate(kind); const up = (usd: number) => Math.ceil(usdToKrw(usd) / 100) * 100; return { minKrw: up(e.minUsd), maxKrw: up(e.maxUsd), minUsd: e.startUsd, startKrw: up(e.startUsd), wait: e.wait, ...(e.split ? { split: true } : {}) }; };

/** 화면에 보일 웹 안의 AI 상태. 잔액은 달러와 원 단위 어림을 함께 준다 */
export async function webAiStatus(userId: string, helperOnline: boolean) {
  const account = await accountById(userId);
  if (!account) return { path: "own" as const, webAi: null };
  // 운영자가 나중에 웹 안의 AI를 켜 준 예전 계정도 시작 한도를 한 번 받는다. 달이 바뀌었으면 이번 달 제공분도 여기서 들어간다.
  // 어림은 잰 표본의 가운데 값에서 나온다. 장부에서 한 번 읽어 둔다(실패해도 기본값으로 보인다).
  await loadTurnStats().catch(() => {});
  const credit = prefersWeb(account) ? await ensureMonth(userId) : creditOf(account);
  return {
    path: pathFor(account, helperOnline),
    webAi: {
      allowed: webAiAllowed(account),
      chosen: prefersWeb(account),
      // 연결 앱이 켜져 있어도 달그락 AI가 답하기로 골랐는가("내 AI로 돌아가기"를 보일 때)
      first: webFirst(account),
      balanceUsd: credit.balanceUsd,
      balanceKrw: usdToKrw(credit.balanceUsd),
      usdKrw: usdKrwRate(),
      spentUsd: credit.spentUsd,
      startUsd: startCreditUsd(),
      started: !!credit.startGrantedAt,
      mock: process.env.APP_MODE !== "live",
      // 무거운 턴을 누르기 전에 보이는 어림: 분석(analysis), 설계 받기·이어서 설계(design), 코드 만들기(code), 그 밖의 답 한 번(turn)
      // 사전 조사 한 번의 값(상한). 사람이 '조사하기'를 누르기 전에 보인다
      researchKrw: Math.ceil(usdToKrw(researchEstimateUsd()) / 100) * 100,
      estimate: { analysis: estimateKrw("analysis"), design: estimateKrw("design"), resume: estimateKrw("resume"), code: estimateKrw("code"), turn: estimateKrw("turn") },
      // 수정안을 승인하면 이어지는 '새 코드 쓰기' 턴의 어림(승인 카드에 보인다)
      approve: { krw: Math.ceil(usdToKrw(approveEstimate().usd) / 100) * 100, minUsd: approveEstimate().minUsd }
    }
  };
}
