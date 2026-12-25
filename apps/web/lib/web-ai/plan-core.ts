// 요금제의 계산부. 잔액 장부(credit-core.ts) 위에 얹는 얇은 층이고, 계정 기록을 직접 바꾸는 순수 함수만 둔다.
// 저장(직렬화된 쓰기)은 plan.ts와 credit.ts가 맡는다. users.ts가 이 파일의 타입을 가져다 쓰므로 여기서는 users.ts를 가져오지 않는다.
//
// 장부는 그대로다: 잔액이 얼마인지는 credit이 말하고, 요금제는 "달마다 무엇을 넣는지"와 "이번 달 얼마 썼는지"만 안다.
// - 달은 한국 시간으로 센다(매달 1일 0시에 바뀐다).
// - 이번 달 제공분은 한 달에 한 번만 들어간다(allowance.month가 표시다). 같은 달에 몇 번을 불러도 한 번이다.
// - 지난달 제공분이 남았으면 그만큼만 사라진다. 시작 한도, 충전, 운영자가 더한 것은 사라지지 않는다.
// - 가입한 달에는 시작 한도가 그달의 무료 제공분을 대신한다(두 번 주지 않는다).

import { creditOf, planLine, type AiCredit, type CreditLine } from "./credit-core";
import { FREE_TIER, allowanceOf, tierName, tierOf, type PlanConfig } from "./plan-config";

export type PlanBy = "operator" | "payment" | "user" | "system";
export type PlanChange = { at: string; from: string; to: string; by: PlanBy; /** now: 바로 바뀜, next: 다음 달 1일부터 */ when: "now" | "next"; note?: string };
export type PlanState = {
  /** "free" 또는 plan-config.ts의 월정액 id */
  tier: string;
  since?: string;
  /** 이 요금제의 마지막 달("2027-01", 그달까지 포함). 없으면 바꿀 때까지 이어진다 */
  until?: string;
  /** 다음 달 1일부터 바뀔 요금제(해지·낮추기) */
  next?: string;
  nextMonths?: number;
  /** 이번 달 제공분: 넣은 금액과 그 가운데 아직 안 쓴 금액 */
  allowance?: { month: string; grantedUsd: number; leftUsd: number };
  /** 이번 달 웹 안의 AI에 쓴 금액 */
  meter?: { month: string; usd: number };
  /** 프로젝트마다 지금까지 쓴 금액(프로젝트 id → 달러). 이름은 두지 않는다 */
  projects?: Record<string, number>;
  /** 사람이 스스로 정한 한도(원). 한 달, 그리고 프로젝트 하나 */
  limit?: { monthKrw?: number; projectKrw?: number };
  /** 열리면 쓰고 싶다고 표시한 것(월정액·충전의 id) */
  wish?: string[];
  /** 이미 반영한 결제 번호(같은 결제를 두 번 넣지 않는다) */
  paid?: string[];
  history?: PlanChange[];
};
type Rec = { credit?: AiCredit; plan?: PlanState };

const KST_MS = 9 * 3_600_000;
const MAX_HISTORY = 30;
const MAX_PROJECTS = 200;
const round = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;

/** 한국 시간의 달: "2026-12" */
export const monthKeyKst = (now = new Date()) => new Date(now.getTime() + KST_MS).toISOString().slice(0, 7);
export const addMonths = (month: string, count: number) => { const [y, m] = month.split("-").map(Number); return new Date(Date.UTC(y, m - 1 + count, 1)).toISOString().slice(0, 7); };
/** 다음 달 1일 0시(한국 시간) */
export const nextResetAt = (now = new Date()) => new Date(`${addMonths(monthKeyKst(now), 1)}-01T00:00:00+09:00`);

export const planOf = (record: Rec): PlanState => record.plan ?? { tier: FREE_TIER };

/** 이번 달 웹 안의 AI에 쓴 금액. 요금제 기록이 아직 없는 예전 계정은 남아 있는 장부 줄에서 센다 */
export function monthSpent(record: Rec, month: string): number {
  const meter = record.plan?.meter;
  if (meter) return meter.month === month ? meter.usd : 0;
  return round(creditOf(record).lines.reduce((sum, line) => line.kind === "turn" && monthKeyKst(new Date(line.at)) === month ? sum - line.usd : sum, 0));
}
export const projectSpent = (record: Rec, projectId: string | null) => (projectId ? record.plan?.projects?.[projectId] ?? 0 : 0);

const note = (plan: PlanState, change: Omit<PlanChange, "at">, now: Date) => { plan.history = [...(plan.history ?? []), { at: now.toISOString(), ...change }].slice(-MAX_HISTORY); };

/** 이번 달 것을 아직 넣지 않았는가 */
export const needsRoll = (record: Rec, now = new Date()) => record.plan?.allowance?.month !== monthKeyKst(now);

/**
 * 달이 바뀌었으면 한 번: 예약된 요금제 바뀜을 적용하고, 지난달 제공분의 남은 몫을 지우고, 이번 달 제공분을 넣는다.
 * 같은 달에 다시 부르면 아무것도 하지 않는다. 넣고 뺀 장부 줄을 돌려준다.
 */
export function rollMonth(record: Rec, now: Date, config: PlanConfig): CreditLine[] {
  const month = monthKeyKst(now);
  if (!needsRoll(record, now)) return [];
  const at = now.toISOString();
  const plan: PlanState = { ...planOf(record) };
  const lines: CreditLine[] = [];
  // 이번 달에 이미 쓴 것(예전 계정은 장부 줄에서 센다)을 먼저 잡아 둔다
  plan.meter = { month, usd: monthSpent(record, month) };

  // 1. 요금제 바뀜
  if (plan.next !== undefined) {
    const to = plan.next !== FREE_TIER && !tierOf(config, plan.next) ? FREE_TIER : plan.next;
    note(plan, { from: plan.tier, to, by: "system", when: "now", note: "예약한 대로 바뀜" }, now);
    plan.tier = to; plan.since = at;
    if (to !== FREE_TIER && plan.nextMonths) plan.until = addMonths(month, plan.nextMonths - 1); else delete plan.until;
    delete plan.next; delete plan.nextMonths;
  } else if (plan.tier !== FREE_TIER && (!tierOf(config, plan.tier) || (plan.until && plan.until < month))) {
    note(plan, { from: plan.tier, to: FREE_TIER, by: "system", when: "now", note: tierOf(config, plan.tier) ? "기간 끝" : "없어진 요금제" }, now);
    plan.tier = FREE_TIER; plan.since = at; delete plan.until;
  }

  // 2. 지난달 제공분 가운데 남은 몫은 사라진다(넘기기로 설정했으면 그대로 둔다)
  const leftover = plan.allowance?.leftUsd ?? 0;
  if (!config.rollover && leftover > 0) {
    const gone = Math.min(leftover, creditOf(record).balanceUsd);
    if (gone > 0) lines.push(planLine(record, "expire", gone, "지난달 제공분 소멸", at));
  }

  // 3. 이번 달 제공분. 가입한 달의 무료 제공분은 시작 한도가 대신한다
  const started = creditOf(record).startGrantedAt;
  const startedThisMonth = !!started && monthKeyKst(new Date(started)) === month;
  const amount = plan.tier === FREE_TIER && startedThisMonth ? 0 : allowanceOf(config, plan.tier);
  if (amount > 0) lines.push(planLine(record, "grant", amount, `${tierName(config, plan.tier)} · ${Number(month.slice(5))}월 제공분`, at));
  plan.allowance = { month, grantedUsd: amount, leftUsd: round(amount + (config.rollover ? leftover : 0)) };
  record.plan = plan;
  return lines;
}

/** 턴이 끝나고 돈을 뺀 뒤: 이번 달·프로젝트에 쓴 금액을 올리고, 이번 달 제공분의 남은 몫을 줄인다. usedBefore는 이 턴을 빼기 전의 monthSpent */
export function noteSpend(record: Rec, usedBefore: number, usd: number, projectId: string | null, now: Date) {
  if (!(usd > 0)) return;
  const month = monthKeyKst(now);
  const plan: PlanState = { ...planOf(record) };
  plan.meter = { month, usd: round(usedBefore + usd) };
  if (plan.allowance?.month === month) plan.allowance = { ...plan.allowance, leftUsd: round(Math.max(0, plan.allowance.leftUsd - usd)) };
  if (projectId) {
    const projects = { ...(plan.projects ?? {}) };
    const before = projects[projectId] ?? 0;
    delete projects[projectId];
    projects[projectId] = round(before + usd);
    // 가장 오래 안 쓴 프로젝트부터 덜어 낸다
    for (const key of Object.keys(projects).slice(0, -MAX_PROJECTS)) delete projects[key];
    plan.projects = projects;
  }
  record.plan = plan;
}

/** 스스로 정한 한도까지 남은 금액(달러). 한도가 없으면 null. hit: 더 빠듯한 쪽 */
export function limitRoom(record: Rec, projectId: string | null, now: Date, usdKrw: number): { leftUsd: number | null; hit: "month" | "project" | null } {
  const limit = planOf(record).limit ?? {};
  let leftUsd: number | null = null;
  let hit: "month" | "project" | null = null;
  if (limit.monthKrw != null) { leftUsd = limit.monthKrw / usdKrw - monthSpent(record, monthKeyKst(now)); hit = "month"; }
  if (limit.projectKrw != null && projectId) {
    const left = limit.projectKrw / usdKrw - projectSpent(record, projectId);
    if (leftUsd === null || left < leftUsd) { leftUsd = left; hit = "project"; }
  }
  return { leftUsd: leftUsd === null ? null : round(Math.max(0, leftUsd)), hit };
}

/**
 * 요금제를 바꾼다. 올리기(무료 → 월정액, 더 큰 월정액)는 바로 바뀌고 이번 달에 이미 받은 것과의 차이만 더 넣는다.
 * 낮추기와 해지는 다음 달 1일부터다(이번 달 것은 그대로 쓴다). months: 몇 달 동안(없으면 바꿀 때까지).
 */
export function setTier(record: Rec, tier: string, by: PlanBy, now: Date, config: PlanConfig, options: { months?: number; note?: string; /** 같은 요금제를 이어 낼 때: 남은 기간 뒤에 붙인다(결제 갱신) */ extend?: boolean } = {}): { when: "now" | "next" | "same"; line: CreditLine | null } {
  if (tier !== FREE_TIER && !tierOf(config, tier)) throw new Error("없는 요금제예요.");
  rollMonth(record, now, config);
  const plan: PlanState = { ...planOf(record) };
  const month = monthKeyKst(now);
  const from = plan.tier;
  const startMonth = options.extend && tier === from && plan.until && plan.until >= month ? addMonths(plan.until, 1) : month;
  const until = options.months ? addMonths(startMonth, options.months - 1) : undefined;
  let result: { when: "now" | "next" | "same"; line: CreditLine | null };
  if (tier === from) {
    const cancelled = plan.next !== undefined;
    delete plan.next; delete plan.nextMonths;
    if (tier !== FREE_TIER && (until || by === "operator")) { if (until) plan.until = until; else delete plan.until; }
    note(plan, { from, to: tier, by, when: "now", note: options.note ?? (cancelled ? "바꾸기 취소" : "기간 다시 정함") }, now);
    result = { when: "same", line: null };
  } else if (tier !== FREE_TIER && (from === FREE_TIER || allowanceOf(config, tier) >= allowanceOf(config, from))) {
    const granted = plan.allowance?.grantedUsd ?? 0;
    const more = round(Math.max(0, allowanceOf(config, tier) - granted));
    record.plan = plan;
    const line = more > 0 ? planLine(record, "grant", more, `${tierName(config, tier)} · ${Number(month.slice(5))}월 제공분${granted > 0 ? "(차액)" : ""}`, now.toISOString()) : null;
    plan.allowance = { month, grantedUsd: round(granted + more), leftUsd: round((plan.allowance?.leftUsd ?? 0) + more) };
    plan.tier = tier; plan.since = now.toISOString();
    if (until) plan.until = until; else delete plan.until;
    delete plan.next; delete plan.nextMonths;
    note(plan, { from, to: tier, by, when: "now", ...(options.note ? { note: options.note } : {}) }, now);
    result = { when: "now", line };
  } else {
    plan.next = tier;
    if (options.months) plan.nextMonths = options.months; else delete plan.nextMonths;
    note(plan, { from, to: tier, by, when: "next", ...(options.note ? { note: options.note } : {}) }, now);
    result = { when: "next", line: null };
  }
  record.plan = plan;
  return result;
}

export function setLimit(record: Rec, limit: { monthKrw: number | null; projectKrw: number | null }) {
  const next: NonNullable<PlanState["limit"]> = {};
  if (limit.monthKrw != null) next.monthKrw = Math.round(limit.monthKrw);
  if (limit.projectKrw != null) next.projectKrw = Math.round(limit.projectKrw);
  const plan: PlanState = { ...planOf(record) };
  if (Object.keys(next).length) plan.limit = next; else delete plan.limit;
  record.plan = plan;
}

export function toggleWish(record: Rec, id: string) {
  const plan: PlanState = { ...planOf(record) };
  const wish = plan.wish ?? [];
  plan.wish = wish.includes(id) ? wish.filter((item) => item !== id) : [...wish, id].slice(-10);
  record.plan = plan;
}

/** 결제 번호를 처음 보는 것이면 적어 두고 true. 이미 반영한 번호면 false */
export function takePaymentRef(record: Rec, ref: string): boolean {
  const plan: PlanState = { ...planOf(record) };
  if (plan.paid?.includes(ref)) return false;
  plan.paid = [...(plan.paid ?? []), ref].slice(-50);
  record.plan = plan;
  return true;
}
