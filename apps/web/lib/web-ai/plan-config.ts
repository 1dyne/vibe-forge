// 요금의 숫자는 전부 이 파일에 있다. 운영자는 환경 변수로 덮는다.
//
// 네 가지 길:
// - 무료: 매달 한 번 무료 제공분(WEB_AI_FREE_MONTHLY_USD). 0이면 시작 한도만 있고 달마다 주는 것은 없다(예전과 같다).
// - 월정액: 아래 tiers. 매달 제공분을 잔액에 넣는다. 값은 원, 제공분은 달러(장부가 달러다).
// - 충전: 아래 topups. 낸 만큼 잔액에 더한다.
// - 내 AI: 값이 없다(커넥터·연결 앱. 달그락이 내는 돈이 없다).
//
// 아래 기본값은 전부 자리만 잡아 둔 숫자다. 실제 사용 비용을 잰 뒤 운영자가 정한다(STATUS.md D8).

import { usdKrwRate } from "./pricing";
export type PlanTier = { id: string; name: string; /** 한 달 값(원, 부가세 포함) */ priceKrw: number; /** 한 달에 잔액에 넣는 제공분(달러) */ allowanceUsd: number };
export type TopupOption = { id: string; /** 내는 돈(원, 부가세 포함) */ priceKrw: number; /** 잔액에 더하는 금액(달러) */ creditUsd: number };
export type PlanConfig = {
  /** 무료 요금제가 달마다 주는 금액(달러). 0이면 주지 않는다 */
  freeMonthlyUsd: number;
  /** 지난달 제공분이 남으면 다음 달로 넘기는가. 기본은 넘기지 않는다(시작 한도·충전·운영자가 더한 것은 언제나 남는다) */
  rollover: boolean;
  tiers: PlanTier[];
  topups: TopupOption[];
  /** 화면에 원으로 보일 때 쓰는 어림 환율 */
  usdKrw: number;
};

export const FREE_TIER = "free";

const DEFAULT_TIERS: PlanTier[] = [
  { id: "light", name: "가볍게", priceKrw: 4900, allowanceUsd: 3 },
  { id: "steady", name: "꾸준히", priceKrw: 9900, allowanceUsd: 6.5 },
  { id: "full", name: "넉넉히", priceKrw: 19900, allowanceUsd: 13.5 }
];
const DEFAULT_TOPUPS: TopupOption[] = [
  { id: "t5", priceKrw: 5000, creditUsd: 3.2 },
  { id: "t10", priceKrw: 10000, creditUsd: 6.5 },
  { id: "t30", priceKrw: 30000, creditUsd: 20 }
];

const num = (name: string, fallback: number) => { const raw = process.env[name]; const value = raw === undefined || raw.trim() === "" ? fallback : Number(raw); return Number.isFinite(value) && value >= 0 ? value : fallback; };
const money = (value: unknown) => typeof value === "number" && Number.isFinite(value) && value > 0;
const ID = /^[a-z0-9][a-z0-9-]{0,23}$/;

/** 환경 변수의 JSON 목록. 모양이 틀리면 기본값을 쓴다(틀린 값으로 요금이 바뀌지 않게) */
function list<T extends { id: string }>(name: string, fallback: T[], ok: (item: Record<string, unknown>) => boolean): T[] {
  const raw = process.env[name];
  if (!raw || !raw.trim()) return fallback;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length > 6) return fallback;
    const items = parsed as Array<Record<string, unknown>>;
    if (!items.every((item) => item && typeof item.id === "string" && ID.test(item.id) && item.id !== FREE_TIER && ok(item))) return fallback;
    if (new Set(items.map((item) => item.id)).size !== items.length) return fallback;
    return items as unknown as T[];
  } catch { return fallback; }
}

export function planConfig(): PlanConfig {
  return {
    freeMonthlyUsd: num("WEB_AI_FREE_MONTHLY_USD", 0),
    rollover: process.env.WEB_AI_ALLOWANCE_ROLLOVER === "1",
    // WEB_AI_PLAN_TIERS='[{"id":"light","name":"가볍게","priceKrw":4900,"allowanceUsd":3}]'
    tiers: list<PlanTier>("WEB_AI_PLAN_TIERS", DEFAULT_TIERS, (t) => typeof t.name === "string" && t.name.length > 0 && t.name.length <= 12 && money(t.priceKrw) && money(t.allowanceUsd)),
    // WEB_AI_TOPUPS='[{"id":"t5","priceKrw":5000,"creditUsd":3.2}]'
    topups: list<TopupOption>("WEB_AI_TOPUPS", DEFAULT_TOPUPS, (t) => money(t.priceKrw) && money(t.creditUsd)),
    // 환율은 한 곳에서 읽는다(lib/web-ai/pricing.ts). 요금 화면, 입력칸의 잔액, AI 연결 화면이 같은 값을 쓴다
    usdKrw: usdKrwRate()
  };
}

export const tierOf = (config: PlanConfig, id: string): PlanTier | null => config.tiers.find((tier) => tier.id === id) ?? null;
/** 그 요금제가 한 달에 주는 금액(달러). 모르는 요금제는 무료로 본다 */
export const allowanceOf = (config: PlanConfig, id: string) => tierOf(config, id)?.allowanceUsd ?? config.freeMonthlyUsd;
export const tierName = (config: PlanConfig, id: string) => tierOf(config, id)?.name ?? "무료";
