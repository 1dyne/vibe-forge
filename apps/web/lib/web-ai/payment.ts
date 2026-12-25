import { changeAccount } from "../users";
import { addCredit } from "./credit";
import { grantStartCredit } from "./credit-core";
import { planConfig, tierOf } from "./plan-config";
import { setTier, takePaymentRef } from "./plan-core";

// ─────────────────────────────────────────────────────────────────────────────
// 결제가 붙을 자리. 지금은 결제 대행사(PG)가 연결돼 있지 않다.
//
// 붙일 때 할 일은 둘이다.
// 1. paymentReady()가 true를 돌려주게 한다(그러면 화면의 "곧 열려요"가 결제 단추로 바뀔 자리가 열린다).
// 2. PG의 결제 확인 통지를 받는 경로를 만들고, PG에 다시 물어 금액과 상태를 확인한 뒤 confirmPayment를 부른다.
//
// confirmPayment 밖에서는 결제로 잔액이나 요금제를 바꾸지 않는다. 화면에는 가짜 결제 단계가 없다.
// ─────────────────────────────────────────────────────────────────────────────

/** 결제를 받을 수 있는가. PG가 붙기 전에는 언제나 false */
export function paymentReady(): boolean {
  return false;
}

export type PaidItem = { kind: "plan"; tier: string; months?: number } | { kind: "topup"; id: string };
export class PaymentError extends Error {}

/**
 * 확인된 결제 하나를 계정에 반영한다. 같은 결제 번호(paymentId)는 한 번만 반영한다.
 * - 충전: 잔액에 더한다(addCredit, by "payment").
 * - 월정액: 요금제를 바꾸거나 기간을 잇고, 이번 달 제공분을 넣는다.
 * 낸 금액(paidKrw)이 plan-config.ts의 값과 다르면 반영하지 않고 오류를 낸다.
 */
export async function confirmPayment(input: { userId: string; paymentId: string; paidKrw: number; item: PaidItem }, now = new Date()): Promise<{ applied: boolean }> {
  const config = planConfig();
  const ref = input.paymentId.trim().slice(0, 120);
  if (!ref) throw new PaymentError("결제 번호가 없어요.");
  if (input.item.kind === "topup") {
    const itemId = input.item.id;
    const option = config.topups.find((item) => item.id === itemId);
    if (!option) throw new PaymentError("없는 충전 금액이에요.");
    if (input.paidKrw !== option.priceKrw) throw new PaymentError("낸 금액이 충전 금액과 달라요.");
    const line = await addCredit(input.userId, option.creditUsd, `충전 ${option.priceKrw.toLocaleString("ko-KR")}원`, "payment", ref);
    return { applied: line.usd > 0 };
  }
  const tier = tierOf(config, input.item.tier);
  const months = input.item.months ?? 1;
  if (!tier) throw new PaymentError("없는 요금제예요.");
  if (!Number.isInteger(months) || months < 1 || months > 12) throw new PaymentError("기간을 확인해 주세요.");
  if (input.paidKrw !== tier.priceKrw * months) throw new PaymentError("낸 금액이 요금제 값과 달라요.");
  let applied = false;
  await changeAccount(input.userId, (record) => {
    if (!takePaymentRef(record, ref)) return;
    grantStartCredit(record);
    setTier(record, tier.id, "payment", now, config, { months, extend: true, note: "결제" });
    applied = true;
  });
  return { applied };
}
