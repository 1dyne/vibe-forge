// 쓴 돈이 어디에 들었는지 나눠 보는 계산. 장부 줄(CreditLine)만 읽는 순수 함수다.
//
// 나누는 법은 pricing.ts의 costUsd와 같다: 토큰 수 × 값표. 그래서 조각을 더하면 그 줄에서 실제로 뺀 금액이 된다.
// 조각을 6자리에서 반올림하며 생기는 차이, 그리고 그 줄을 쓸 때와 지금의 값표가 달라 생기는 차이는
// 숨기지 않고 "기타"에 그대로 둔다. 토큰 기록이 없는 줄은 어림하지 않고 "내역 없음"으로 센다.
//
// 장부 줄에는 값표가 들어 있지 않다. 새 줄에는 모델 이름(model)을 남기고, 예전 줄은 지금 설정된 모델의 값표로 본다(priceOf가 정한다).
// 사전 조사(조수)는 모델이 다를 수 있어 따로 센다: 새 줄에는 조수의 금액과 토큰(research)이 남아 있고,
// 예전 줄은 조수의 토큰이 대장의 토큰에 섞여 있어 대장의 값표로 나뉜다(모델이 같았다면 값이 같다).

import type { CreditLine } from "./credit-core";
import { cacheWrite1hPrice, type CostPrice } from "./pricing";

export type UsageKey = "cacheWrite" | "cacheRead" | "input" | "output" | "web" | "research" | "other";
export const USAGE_KEYS: UsageKey[] = ["cacheWrite", "cacheRead", "input", "output", "web", "research", "other"];
export const USAGE_LABEL: Record<UsageKey, string> = {
  cacheWrite: "지침·도구 새로 읽기",
  cacheRead: "지침·도구 다시 읽기",
  input: "새 입력",
  output: "답 쓰기·생각",
  web: "웹 검색·링크",
  research: "사전 조사",
  other: "기타"
};
export const USAGE_NONE_LABEL = "내역 없음";

export type UsageParts = Record<UsageKey, number>;
export type UsageTurn = {
  at: string; what: string;
  /** 이 턴에서 실제로 뺀 금액(달러, 양수) */
  usd: number;
  /** 조각. 토큰 기록이 없거나 값표를 모르면 null(내역 없음) */
  parts: UsageParts | null;
  /** 가장 큰 조각 */
  biggest: UsageKey | null;
  /** 지침·도구를 새로 읽는 데 든 금액을 5분 캐시와 1시간 캐시로 나눈 것 */
  write5mUsd: number; write1hUsd: number;
  /** 이 턴에 든 공용 캐시 쓰기 가운데 운영자가 낸 몫. usd에 들어 있지 않다 */
  sharedUsd: number;
};
export type UsageReport = {
  /** 웹 안의 AI가 답한 턴 수와 뺀 금액의 합 */
  turns: number; totalUsd: number;
  /** 한 턴 평균(턴이 없으면 0) */
  avgUsd: number;
  /** 조각의 합. parts를 다 더하고 noneUsd를 더하면 totalUsd다 */
  parts: UsageParts;
  /** 내역 없음: 토큰 기록이 없는 턴 수와 그 금액 */
  noneTurns: number; noneUsd: number;
  /** 지침·도구를 새로 읽는 값을 낸 턴 수 */
  writeTurns: number;
  /** 그 가운데 새로 읽기가 가장 큰 조각이었던 턴 수(쉬었다 돌아와 앞부분을 통째로 다시 읽은 턴이 여기 든다) */
  writeBiggestTurns: number;
  write5mUsd: number; write1hUsd: number;
  /** 공용 캐시 쓰기: 모든 사용자에게 같은 앞부분을 새로 쓴 값 가운데 운영자가 낸 금액과 그런 턴 수. 사용자에게서 뺀 금액(totalUsd)에는 들어 있지 않다 */
  sharedUsd: number; sharedTurns: number;
  /** 최근 턴부터 */
  recent: UsageTurn[];
};

const round6 = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;
const zeroParts = (): UsageParts => ({ cacheWrite: 0, cacheRead: 0, input: 0, output: 0, web: 0, research: 0, other: 0 });
const n = (value: unknown) => (typeof value === "number" && Number.isFinite(value) && value > 0 ? value : 0);

/** 장부 한 줄을 조각으로. 턴이 아니면 null */
export function usageOfLine(line: CreditLine, priceOf: (model?: string) => CostPrice | null): UsageTurn | null {
  if (line.kind !== "turn") return null;
  const usd = round6(Math.abs(line.usd));
  const none: UsageTurn = { at: line.at, what: line.what, usd, parts: null, biggest: null, write5mUsd: 0, write1hUsd: 0, sharedUsd: 0 };
  const price = line.tokens ? priceOf(line.model) : null;
  if (!line.tokens || !price) return none;
  // 조수의 몫이 따로 남아 있으면 그만큼을 빼고 대장의 토큰만 대장의 값표로 나눈다.
  const helper = line.research;
  const left = (key: "input" | "output" | "cacheRead" | "cacheWrite" | "cacheWrite1h" | "sharedWrite" | "sharedWrite1h" | "sharedRead" | "webSearches") => Math.max(0, n(line.tokens![key]) - n(helper?.tokens?.[key]));
  const write = left("cacheWrite");
  const write1h = Math.min(left("cacheWrite1h"), write);
  // 공용 앞부분을 새로 쓴 몫: 사용자는 읽는 값만 냈고(다시 읽기에 넣는다), 쓰는 값과의 차이는 운영자가 냈다.
  const shared = Math.min(left("sharedWrite"), write);
  const shared1h = Math.min(left("sharedWrite1h"), shared, write1h);
  // 공용 읽기도 운영자 몫인 턴(sharedRead 칸이 있다): 공용 앞부분은 쓰는 값 전부와 읽는 값이 운영자 몫이라 사용자의 조각에 넣지 않는다.
  const allShared = line.tokens.sharedRead !== undefined;
  const sharedRead = allShared ? Math.min(left("sharedRead"), left("cacheRead")) : 0;
  const keep = allShared ? 0 : price.cacheRead;
  const write5mUsd = round6((write - write1h - (shared - shared1h)) * price.cacheWrite / 1_000_000);
  const write1hUsd = round6((write1h - shared1h) * cacheWrite1hPrice(price) / 1_000_000);
  const sharedUsd = round6(((shared - shared1h) * Math.max(0, price.cacheWrite - keep) + shared1h * Math.max(0, cacheWrite1hPrice(price) - keep) + sharedRead * price.cacheRead) / 1_000_000);
  const parts = zeroParts();
  parts.cacheWrite = round6(write5mUsd + write1hUsd);
  parts.cacheRead = round6((left("cacheRead") - sharedRead + (allShared ? 0 : shared)) * price.cacheRead / 1_000_000);
  parts.input = round6(left("input") * price.input / 1_000_000);
  parts.output = round6(left("output") * price.output / 1_000_000);
  parts.web = round6(left("webSearches") * (price.webSearchPer1k ?? 0) / 1000);
  parts.research = round6(n(helper?.usd));
  parts.other = round6(usd - (parts.cacheWrite + parts.cacheRead + parts.input + parts.output + parts.web + parts.research));
  let biggest: UsageKey = "output";
  for (const key of USAGE_KEYS) if (parts[key] > parts[biggest]) biggest = key;
  return { at: line.at, what: line.what, usd, parts, biggest, write5mUsd, write1hUsd, sharedUsd };
}

/**
 * 장부 줄들을 턴마다, 그리고 합쳐서 나눈다.
 * priceOf: 그 줄을 쓴 모델의 값표(줄에 모델 이름이 없으면 undefined가 온다). 모르면 null을 돌려주고, 그 줄은 내역 없음이 된다.
 */
export function usageReport(lines: CreditLine[], priceOf: (model?: string) => CostPrice | null, recentCount = 20): UsageReport {
  const turns = lines.map((line) => usageOfLine(line, priceOf)).filter((turn): turn is UsageTurn => turn !== null);
  const parts = zeroParts();
  let totalUsd = 0, noneUsd = 0, noneTurns = 0, writeTurns = 0, writeBiggestTurns = 0, write5mUsd = 0, write1hUsd = 0, sharedUsd = 0, sharedTurns = 0;
  for (const turn of turns) {
    totalUsd += turn.usd;
    if (!turn.parts) { noneTurns += 1; noneUsd += turn.usd; continue; }
    for (const key of USAGE_KEYS) parts[key] += turn.parts[key];
    if (turn.parts.cacheWrite > 0) writeTurns += 1;
    if (turn.biggest === "cacheWrite") writeBiggestTurns += 1;
    write5mUsd += turn.write5mUsd;
    write1hUsd += turn.write1hUsd;
    sharedUsd += turn.sharedUsd;
    if (turn.sharedUsd > 0) sharedTurns += 1;
  }
  totalUsd = round6(totalUsd);
  noneUsd = round6(noneUsd);
  for (const key of USAGE_KEYS) parts[key] = round6(parts[key]);
  // 합을 반올림하며 생긴 차이도 기타에 둔다: 조각의 합 + 내역 없음 = 뺀 금액의 합
  const named = USAGE_KEYS.filter((key) => key !== "other").reduce((sum, key) => sum + parts[key], 0);
  parts.other = round6(totalUsd - noneUsd - named);
  return {
    turns: turns.length, totalUsd, avgUsd: turns.length ? round6(totalUsd / turns.length) : 0, parts, noneTurns, noneUsd,
    writeTurns, writeBiggestTurns, write5mUsd: round6(write5mUsd), write1hUsd: round6(write1hUsd), sharedUsd: round6(sharedUsd), sharedTurns,
    recent: turns.slice(-recentCount).reverse()
  };
}
