import { accountById } from "../users";
import { creditOf, startCreditUsd } from "./credit-core";
import { ensureMonth } from "./plan";
import { pathFor, prefersWeb, webAiAllowed } from "./path";
import { usdKrwRate, usdToKrw } from "./pricing";

/** 화면에 보일 웹 안의 AI 상태. 잔액은 달러와 원 단위 어림을 함께 준다 */
export async function webAiStatus(userId: string, helperOnline: boolean) {
  const account = await accountById(userId);
  if (!account) return { path: "own" as const, webAi: null };
  // 운영자가 나중에 웹 안의 AI를 켜 준 예전 계정도 시작 한도를 한 번 받는다. 달이 바뀌었으면 이번 달 제공분도 여기서 들어간다.
  const credit = prefersWeb(account) ? await ensureMonth(userId) : creditOf(account);
  return {
    path: pathFor(account, helperOnline),
    webAi: {
      allowed: webAiAllowed(account),
      chosen: prefersWeb(account),
      balanceUsd: credit.balanceUsd,
      balanceKrw: usdToKrw(credit.balanceUsd),
      usdKrw: usdKrwRate(),
      spentUsd: credit.spentUsd,
      startUsd: startCreditUsd(),
      started: !!credit.startGrantedAt,
      mock: process.env.APP_MODE !== "live"
    }
  };
}
