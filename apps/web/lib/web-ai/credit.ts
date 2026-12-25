import { accountById, changeAccount } from "../users";
import { creditOf, grantStartCredit, spendLine, topupLine, type AiCredit, type CreditLine, type SpendExtra } from "./credit-core";
import { monthKeyKst, monthSpent, noteSpend, takePaymentRef } from "./plan-core";

// 웹 안의 AI 잔액. 쓰는 곳은 셋뿐이다.
// - 턴을 시작하기 전: balanceOf로 남은 잔액을 본다.
// - 턴이 끝난 뒤: chargeTurn으로 실제 토큰으로 계산한 비용을 뺀다.
// - 더할 때: addCredit. 운영자 화면(/admin)이 지금 부르고, 결제가 붙으면 결제 확인(payment.ts의 confirmPayment)이
//   이 함수를 부른다(by: "payment", 결제 번호를 ref에 넣으면 같은 결제가 두 번 들어가지 않는다).
// 요금제의 달마다 제공분은 plan.ts가 넣는다(같은 장부, 줄의 kind가 grant·expire).

export type { AiCredit, CreditLine };

export async function balanceOf(userId: string): Promise<AiCredit> {
  const account = await accountById(userId);
  return account ? creditOf(account) : { balanceUsd: 0, spentUsd: 0, lines: [] };
}

/** 가입 전에 만들어진 계정에 웹 안의 AI를 켤 때도 시작 한도는 한 번만 들어간다 */
export async function ensureStartCredit(userId: string): Promise<AiCredit> {
  const account = await accountById(userId);
  if (!account) return { balanceUsd: 0, spentUsd: 0, lines: [] };
  if (account.credit?.startGrantedAt) return creditOf(account);
  const after = await changeAccount(userId, (record) => { grantStartCredit(record); });
  return creditOf(after);
}

/** 턴이 쓴 돈을 뺀다. 같은 쓰기 안에서 이번 달·프로젝트에 쓴 금액(요금제의 계량)도 올린다 */
export async function chargeTurn(userId: string, usd: number, what: string, tokens?: CreditLine["tokens"], extra?: SpendExtra & { projectId?: string | null }, now = new Date()): Promise<CreditLine | null> {
  if (!(usd > 0)) return null;
  let line: CreditLine | null = null;
  await changeAccount(userId, (record) => {
    const usedBefore = monthSpent(record, monthKeyKst(now));
    line = spendLine(record, usd, what, tokens, extra);
    noteSpend(record, usedBefore, usd, extra?.projectId ?? null, now);
  });
  return line;
}

/** 잔액 더하기. 결제를 붙일 때 부를 한 군데 */
export async function addCredit(userId: string, usd: number, what: string, by: "operator" | "payment", ref?: string): Promise<CreditLine> {
  if (!Number.isFinite(usd) || usd === 0 || Math.abs(usd) > 1000) throw new Error("더할 금액은 0이 아닌 1,000달러 이하여야 해요.");
  let line: CreditLine | null = null;
  await changeAccount(userId, (record) => {
    // 같은 결제 번호는 한 번만 넣는다. 이미 넣었으면 금액 0인 줄을 돌려준다(장부에는 남기지 않는다)
    if (ref && !takePaymentRef(record, ref)) { line = { at: new Date().toISOString(), kind: "topup", what: "이미 반영한 결제", usd: 0, balanceUsd: creditOf(record).balanceUsd, by, ref }; return; }
    line = topupLine(record, usd, what.slice(0, 120) || "잔액 더하기", by, ref);
  });
  return line!;
}
