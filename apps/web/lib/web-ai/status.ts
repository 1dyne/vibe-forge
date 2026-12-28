import { accountById } from "../users";
import { MIN_BALANCE_USD, creditOf, startCreditUsd } from "./credit-core";
import { ensureStartCredit } from "./credit";
import { pathFor, prefersWeb, webAiAllowed } from "./path";
import { usdToKrw } from "./pricing";

/** 화면에 보일 웹 안의 AI 상태. 잔액은 달러와 원 단위 어림을 함께 준다 */
export async function webAiStatus(userId: string, helperOnline: boolean) {
  const account = await accountById(userId);
  if (!account) return { path: "own" as const, webAi: null };
  // 운영자가 나중에 웹 안의 AI를 켜 준 예전 계정도 시작 한도를 한 번 받는다
  const credit = prefersWeb(account) && !account.credit?.startGrantedAt ? await ensureStartCredit(userId) : creditOf(account);
  return {
    path: pathFor(account, helperOnline),
    webAi: {
      allowed: webAiAllowed(account),
      chosen: prefersWeb(account),
      balanceUsd: credit.balanceUsd,
      /** 잔액이 모자라 지금 보내면 거절된다. 화면은 보내기 전에 미리 알린다 */
      exhausted: credit.balanceUsd < MIN_BALANCE_USD(),
      balanceKrw: usdToKrw(credit.balanceUsd),
      spentUsd: credit.spentUsd,
      startUsd: startCreditUsd(),
      started: !!credit.startGrantedAt,
      mock: process.env.APP_MODE !== "live"
    }
  };
}
