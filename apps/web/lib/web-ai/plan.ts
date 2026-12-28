import { helperStatus } from "../helper-relay";
import { accountById, changeAccount, type ForgeUser, type PublicUser } from "../users";
import { creditOf, grantStartCredit, type AiCredit } from "./credit-core";
import { pathFor, prefersWeb, webAiAllowed } from "./path";
import { FREE_TIER, planConfig, tierName, tierOf, type PlanConfig } from "./plan-config";
import { limitRoom, monthKeyKst, monthSpent, needsRoll, nextResetAt, planOf, rollMonth, setLimit, setTier, toggleWish, type PlanBy } from "./plan-core";
import { paymentReady } from "./payment";
import { turnEstimate } from "./turn-estimate";

// 요금제를 계정 기록에 쓰고 읽는 곳. 계산은 plan-core.ts, 숫자는 plan-config.ts, 결제가 붙을 자리는 payment.ts.

export class PlanError extends Error {}
type Account = Pick<ForgeUser, "credit" | "plan" | "webAi" | "aiPath" | "webFirst">;
const EMPTY: AiCredit = { balanceUsd: 0, spentUsd: 0, lines: [] };

/** 시작 한도와 이번 달 제공분이 들어가 있게 한다(둘 다 한 번씩만 들어간다). 바꿀 것이 없으면 쓰지 않는다 */
async function current(userId: string, now: Date, config: PlanConfig): Promise<ForgeUser | PublicUser | null> {
  const account = await accountById(userId);
  if (!account) return null;
  if (account.credit?.startGrantedAt && !needsRoll(account, now)) return account;
  return changeAccount(userId, (record) => { grantStartCredit(record); rollMonth(record, now, config); });
}

/**
 * 턴을 시작하기 전에 보는 것: 남은 잔액과, 스스로 정한 한도까지 남은 금액.
 * 달이 바뀐 뒤 첫 턴이면 여기서 이번 달 제공분이 들어간다.
 */
export async function turnBudget(userId: string, projectId: string | null, now = new Date()) {
  const config = planConfig();
  const account = await current(userId, now, config);
  if (!account) return { credit: EMPTY, room: { leftUsd: null, hit: null } as ReturnType<typeof limitRoom> };
  return { credit: creditOf(account), room: limitRoom(account, projectId, now, config.usdKrw) };
}

/** 웹 안의 AI를 쓰는 계정이면 이번 달 제공분을 넣어 둔다(화면이 잔액을 보여 주기 전에). 내 AI만 쓰는 계정은 건드리지 않는다 */
export async function ensureMonth(userId: string, now = new Date()): Promise<AiCredit> {
  const account = await accountById(userId);
  if (!account) return EMPTY;
  if (!prefersWeb(account)) return creditOf(account);
  return creditOf((await current(userId, now, planConfig())) ?? account);
}

/** 한도로 정할 수 있는 가장 큰 금액(원): 이번 달에 이미 쓴 것 + 남은 잔액. 100원 단위로 올린다 */
const limitMaxKrw = (account: Account, now: Date, config: PlanConfig) => Math.ceil((monthSpent(account, monthKeyKst(now)) + creditOf(account).balanceUsd) * config.usdKrw / 100) * 100;
export const LIMIT_STEP_KRW = 100;

/** 사람이 스스로 정하는 한도. null이면 그 한도를 없앤다 */
export async function saveLimit(userId: string, input: { monthKrw: number | null; projectKrw: number | null }, now = new Date()) {
  const config = planConfig();
  await changeAccount(userId, (record) => {
    const had = planOf(record).limit ?? {};
    const max = Math.max(limitMaxKrw(record, now, config), had.monthKrw ?? 0);
    const won = (value: number) => `${value.toLocaleString("ko-KR")}원`;
    if (input.monthKrw != null && (input.monthKrw < LIMIT_STEP_KRW || input.monthKrw > max)) throw new PlanError(max < LIMIT_STEP_KRW ? "잔액이 없어서 한도를 정할 수 없어요." : `월 한도는 ${won(LIMIT_STEP_KRW)}부터 ${won(max)}까지 정할 수 있어요.`);
    const projectMax = Math.max(input.monthKrw ?? max, had.projectKrw ?? 0);
    if (input.projectKrw != null && (input.projectKrw < LIMIT_STEP_KRW || input.projectKrw > projectMax)) throw new PlanError(`프로젝트 한도는 ${won(LIMIT_STEP_KRW)}부터 ${won(projectMax)}까지 정할 수 있어요.`);
    setLimit(record, input);
  });
}

/** 요금제를 바꾼다(운영자가 정해 주기, 사람이 해지하기, 결제 확인). 바뀐 때(now·next·same)를 돌려준다 */
export async function assignPlan(userId: string, tier: string, by: PlanBy, options: { months?: number; note?: string; extend?: boolean } = {}, now = new Date()) {
  const config = planConfig();
  if (tier !== FREE_TIER && !tierOf(config, tier)) throw new PlanError("없는 요금제예요.");
  let when: "now" | "next" | "same" = "same";
  await changeAccount(userId, (record) => { grantStartCredit(record); when = setTier(record, tier, by, now, config, options).when; });
  return { when: when as "now" | "next" | "same" };
}

/** 사람이 직접 할 수 있는 요금제 바꿈은 둘뿐이다: 해지(다음 달부터 무료)와 해지 취소. 월정액으로 올리기는 결제를 거친다 */
export async function cancelPlan(userId: string, undo: boolean, now = new Date()) {
  const account = await accountById(userId);
  if (!account) throw new PlanError("계정을 찾을 수 없어요.");
  const plan = planOf(account);
  if (plan.tier === FREE_TIER) throw new PlanError("지금은 무료로 쓰고 있어요.");
  return assignPlan(userId, undo ? plan.tier : FREE_TIER, "user", {}, now);
}

export async function wish(userId: string, id: string) {
  const config = planConfig();
  if (!tierOf(config, id) && !config.topups.some((item) => item.id === id)) throw new PlanError("없는 항목이에요.");
  await changeAccount(userId, (record) => { toggleWish(record, id); });
}

/** 운영자 화면의 한 줄: 요금제, 이번 달에 쓴 금액, 스스로 정한 한도 */
export function planSummary(account: Account, now = new Date(), config = planConfig()) {
  const plan = planOf(account);
  return {
    tier: plan.tier, name: tierName(config, plan.tier), until: plan.until ?? null, next: plan.next ?? null,
    monthUsd: monthSpent(account, monthKeyKst(now)),
    limit: plan.limit ?? null, wish: plan.wish ?? []
  };
}

/** 내 계정 → 요금 화면에 보일 것. 금액은 달러(장부)와 원(어림)을 함께 준다 */
export async function planView(userId: string, now = new Date()) {
  const config = planConfig();
  const before = await accountById(userId);
  if (!before) return null;
  // 웹 안의 AI를 쓰는 계정만 이번 달 것을 넣는다. 내 AI만 쓰는 계정의 장부는 보기만 해서는 바뀌지 않는다
  const account = (prefersWeb(before) ? await current(userId, now, config) : before) ?? before;
  const plan = planOf(account);
  const credit = creditOf(account);
  const usedUsd = monthSpent(account, monthKeyKst(now));
  const krw = (usd: number) => Math.round(usd * config.usdKrw);
  const reset = new Date(nextResetAt(now).getTime() + 9 * 3_600_000);
  const ready = paymentReady();
  const wished = plan.wish ?? [];
  const helper = pathFor(account, helperStatus(userId, now.getTime()).online) === "helper";
  return {
    allowed: webAiAllowed(account),
    path: prefersWeb(account) ? "web" as const : "own" as const,
    mock: process.env.APP_MODE !== "live",
    usdKrw: config.usdKrw,
    paymentReady: ready,
    plan: { tier: plan.tier, name: tierName(config, plan.tier), until: plan.until ?? null, next: plan.next ?? null, nextName: plan.next ? tierName(config, plan.next) : null },
    balance: { usd: credit.balanceUsd, krw: krw(credit.balanceUsd) },
    // 잔액이 답 한 번(turn)이나 설계 받기(design)를 시작하기에 모자란가. 요금 화면이 '지금 할 수 있는 것'을 보인다
    // 연결 앱이 답하면 그 사람의 AI 요금제로 하니 잔액이 모자라도 막히지 않는다
    low: { turn: !helper && credit.balanceUsd < turnEstimate("turn").startUsd, design: !helper && credit.balanceUsd < turnEstimate("design").startUsd, designMinKrw: Math.ceil(krw(turnEstimate("design").startUsd) / 100) * 100 },
    month: { usedUsd, usedKrw: krw(usedUsd), resetMonth: reset.getUTCMonth() + 1, resetDay: reset.getUTCDate() },
    limit: { monthKrw: plan.limit?.monthKrw ?? null, projectKrw: plan.limit?.projectKrw ?? null, maxKrw: Math.max(limitMaxKrw(account, now, config), plan.limit?.monthKrw ?? 0), stepKrw: LIMIT_STEP_KRW },
    free: { monthlyUsd: config.freeMonthlyUsd, monthlyKrw: krw(config.freeMonthlyUsd) },
    tiers: config.tiers.map((tier) => ({ id: tier.id, name: tier.name, priceKrw: tier.priceKrw, allowanceUsd: tier.allowanceUsd, allowanceKrw: krw(tier.allowanceUsd), current: plan.tier === tier.id, wished: wished.includes(tier.id) })),
    topups: config.topups.map((item) => ({ id: item.id, priceKrw: item.priceKrw, creditUsd: item.creditUsd, creditKrw: krw(item.creditUsd), wished: wished.includes(item.id) }))
  };
}
export type PlanView = NonNullable<Awaited<ReturnType<typeof planView>>>;
