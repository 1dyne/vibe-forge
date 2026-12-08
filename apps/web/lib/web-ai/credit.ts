import { accountById, changeAccount } from "../users";
import { creditOf, grantStartCredit, spendLine, topupLine, type AiCredit, type CreditLine, type SpendExtra } from "./credit-core";

// 웹 안의 AI 잔액. 쓰는 곳은 셋뿐이다.
// - 턴을 시작하기 전: balanceOf로 남은 잔액을 본다.
// - 턴이 끝난 뒤: chargeTurn으로 실제 토큰으로 계산한 비용을 뺀다.
// - 더할 때: addCredit. 운영자 화면(/admin)이 지금 부르고, 나중에 결제가 붙으면 결제 확인 뒤에
//   이 함수 하나만 부르면 된다(by: "payment", 결제 번호를 what에 적는다).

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

export async function chargeTurn(userId: string, usd: number, what: string, tokens?: CreditLine["tokens"], extra?: SpendExtra): Promise<CreditLine | null> {
  if (!(usd > 0)) return null;
  let line: CreditLine | null = null;
  await changeAccount(userId, (record) => { line = spendLine(record, usd, what, tokens, extra); });
  return line;
}

/** 잔액 더하기. 결제를 붙일 때 부를 한 군데 */
export async function addCredit(userId: string, usd: number, what: string, by: "operator" | "payment"): Promise<CreditLine> {
  if (!Number.isFinite(usd) || usd === 0 || Math.abs(usd) > 1000) throw new Error("더할 금액은 0이 아닌 1,000달러 이하여야 해요.");
  let line: CreditLine | null = null;
  await changeAccount(userId, (record) => { line = topupLine(record, usd, what.slice(0, 120) || "잔액 더하기", by); });
  return line!;
}
