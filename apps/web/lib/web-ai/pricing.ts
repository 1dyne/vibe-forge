// 웹 안의 AI가 쓴 돈을 실제 토큰 수로 계산한다.
//
// 모델 이름은 코드에 박지 않고 환경 변수(ANTHROPIC_MODEL_*)로 받는다. 그래서 값표도
// "모델 이름에 들어 있는 낱말"로 찾고, 못 찾으면 환경 변수로 받은 값만 쓴다.
// 값을 모르는 모델로는 유료 호출을 하지 않는다: 얼마를 뺄지 모르면 잔액을 지킬 수 없다.
//
// 값표 출처: Anthropic 공개 요금(2026-11 기준, 1M 토큰당 달러). 캐시 쓰기는 5분 캐시의 값.
// 바뀌면 WEB_AI_PRICE_* 환경 변수로 덮는다.
//
// 1시간 캐시 쓰기(cache_control의 ttl "1h")는 기본 입력 값의 2배다(5분 캐시는 1.25배).
// 출처: Anthropic 프롬프트 캐싱 문서의 요금표와 배수 설명(2026-12-08 확인). 값표에는 따로 적지 않고 입력 × 2로 계산하며,
// WEB_AI_PRICE_CACHE_WRITE_1H_PER_M으로 덮을 수 있다.
// 응답의 usage.cache_creation이 5분 쓰기와 1시간 쓰기를 나눠 주면 그대로 계산하고, 나눠 주지 않았는데
// 요청이 1시간 캐시를 썼으면 캐시 쓰기 전부를 비싼 쪽(1시간)으로 센다(model.ts의 useOf).
//
// 웹 검색은 토큰과 따로 건당 값을 낸다: 1,000번에 10달러(Anthropic 요금 페이지, 2026-12-07 확인).
// 실패한 검색은 값을 내지 않고, 응답의 usage.server_tool_use.web_search_requests가 값을 낸 횟수다.
// 링크 읽기(web_fetch)는 건당 값이 없고, 읽어 온 글이 입력 토큰으로 잡힌다(usage의 토큰 수에 이미 들어 있다).

export type Price = { input: number; output: number; cacheRead: number; cacheWrite: number; /** 1시간 캐시 쓰기의 값. 없으면 입력 × 2 */ cacheWrite1h?: number; source: string; /** 웹 검색 1,000번의 값(달러). 모르면 null이고, 그러면 검색 도구를 켜지 않는다 */ webSearchPer1k?: number | null };
/** webSearches: 값을 낸 웹 검색 횟수, webFetches: 읽은 링크 수(값은 토큰에 들어 있다) */
/** cacheWrite: 캐시에 쓴 토큰 전부(5분 + 1시간). cacheWrite1h: 그 가운데 1시간 캐시로 쓴 몫(없으면 0) */
/** sharedWrite: 캐시 쓰기 가운데 모든 사용자에게 같은 앞부분(도구 목록 + 바뀌지 않는 지침)을 쓴 몫. sharedWrite1h: 그 가운데 1시간 캐시로 쓴 몫. 이 몫의 쓰기 값은 운영자가 낸다(아래 sharedUsd) */
/** sharedRead: 캐시 읽기 가운데 공용 앞부분을 읽은 몫. 이 칸이 있으면(0이어도) 그 턴은 공용 앞부분을 운영자가 전부 낸 턴이다(WEB_AI_SHARED_READS=operator): 읽는 값도, 새로 쓰는 값 전부도 운영자 몫 */
export type TokenUse = { input: number; output: number; cacheRead: number; cacheWrite: number; cacheWrite1h?: number; sharedWrite?: number; sharedWrite1h?: number; sharedRead?: number; webSearches?: number; webFetches?: number };

/**
 * 공용 앞부분(모든 사용자에게 같은 도구 목록 + 바뀌지 않는 지침)을 호출마다 다시 읽는 값을 누가 내는가.
 * operator(기본): 운영자가 낸다. 사용자는 자기 대화·도구 결과·답에 든 값만 낸다. user: 예전처럼 사용자가 읽는 값을 낸다.
 */
export type SharedReads = "operator" | "user";
export const sharedReadsMode = (): SharedReads => (process.env.WEB_AI_SHARED_READS ?? "").trim().toLowerCase() === "user" ? "user" : "operator";
export type CostPrice = Pick<Price, "input" | "output" | "cacheRead" | "cacheWrite" | "cacheWrite1h" | "webSearchPer1k">;

/** 1시간 캐시 쓰기의 배수(기본 입력 값 대비). Anthropic 프롬프트 캐싱 문서의 값 */
export const CACHE_WRITE_1H_MULTIPLIER = 2;
/** 이 값표에서 1시간 캐시 쓰기 1M 토큰의 값 */
export const cacheWrite1hPrice = (price: Pick<Price, "input" | "cacheWrite1h">) => price.cacheWrite1h ?? price.input * CACHE_WRITE_1H_MULTIPLIER;

const WEB_SEARCH_PER_1K = 10;
/** 웹 검색 1,000번의 값. WEB_AI_PRICE_WEB_SEARCH_PER_1K로 덮는다. 값을 넣었는데 숫자가 아니면 모르는 것으로 본다(null) */
export function webSearchPricePer1k(): number | null {
  const raw = process.env.WEB_AI_PRICE_WEB_SEARCH_PER_1K;
  if (raw === undefined || raw.trim() === "") return WEB_SEARCH_PER_1K;
  return envNumber("WEB_AI_PRICE_WEB_SEARCH_PER_1K");
}

const TABLE: Array<{ match: RegExp; price: Omit<Price, "source"> }> = [
  { match: /haiku-5-5/, price: { input: 0.10, output: 0.50, cacheRead: 0.01, cacheWrite: 0.125 } },
  { match: /sonnet-5-5/, price: { input: 2, output: 10, cacheRead: 0.10, cacheWrite: 2.5 } },
  { match: /sonnet-5(?!-5)/, price: { input: 2, output: 10, cacheRead: 0.20, cacheWrite: 2.5 } },
  { match: /opus-5-5/, price: { input: 4, output: 20, cacheRead: 0.20, cacheWrite: 5 } },
  { match: /opus-5(?!-5)/, price: { input: 5, output: 25, cacheRead: 0.50, cacheWrite: 6.25 } },
  { match: /sonnet-4-6/, price: { input: 3, output: 15, cacheRead: 0.30, cacheWrite: 3.75 } },
  { match: /haiku-4-5/, price: { input: 1, output: 5, cacheRead: 0.10, cacheWrite: 1.25 } }
];

const envNumber = (name: string): number | null => {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") return null;
  const value = Number(raw);
  return Number.isFinite(value) && value >= 0 ? value : null;
};

/** 이 모델의 1M 토큰당 값. 모르면 null (그 모델로는 유료 호출을 하지 않는다) */
export function priceFor(model: string): Price | null {
  const input = envNumber("WEB_AI_PRICE_INPUT_PER_M");
  const output = envNumber("WEB_AI_PRICE_OUTPUT_PER_M");
  if (input !== null && output !== null) {
    return { input, output, cacheRead: envNumber("WEB_AI_PRICE_CACHE_READ_PER_M") ?? input * 0.1, cacheWrite: envNumber("WEB_AI_PRICE_CACHE_WRITE_PER_M") ?? input * 1.25, cacheWrite1h: envNumber("WEB_AI_PRICE_CACHE_WRITE_1H_PER_M") ?? input * CACHE_WRITE_1H_MULTIPLIER, source: "env", webSearchPer1k: webSearchPricePer1k() };
  }
  const row = TABLE.find((item) => item.match.test(model));
  return row ? { ...row.price, cacheWrite1h: envNumber("WEB_AI_PRICE_CACHE_WRITE_1H_PER_M") ?? row.price.input * CACHE_WRITE_1H_MULTIPLIER, source: "table", webSearchPer1k: webSearchPricePer1k() } : null;
}

export function costUsd(price: CostPrice, use: TokenUse): number {
  // 1시간 캐시로 쓴 몫은 그 값으로, 나머지 캐시 쓰기는 5분 캐시의 값으로 센다.
  const write1h = Math.min(Math.max(0, use.cacheWrite1h ?? 0), use.cacheWrite);
  const usd = (use.input * price.input + use.output * price.output + use.cacheRead * price.cacheRead + (use.cacheWrite - write1h) * price.cacheWrite + write1h * cacheWrite1hPrice(price)) / 1_000_000
    + (use.webSearches ?? 0) * (price.webSearchPer1k ?? 0) / 1000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

/**
 * 공용 캐시 쓰기: 모든 사용자에게 같은 앞부분을 캐시에 새로 쓰는 값 가운데 운영자가 내는 몫.
 * 그 앞부분을 누가 먼저 썼는지는 우연이라, 사용자는 언제나 "캐시에서 읽은 값"만 낸다.
 * 운영자 몫 = 공용 앞부분 토큰 × (쓰기 값 − 읽기 값). 사용자 몫(userUsd) = 전체 − 운영자 몫.
 */
export function sharedUsd(price: CostPrice, use: TokenUse): number {
  const shared = Math.min(Math.max(0, use.sharedWrite ?? 0), use.cacheWrite);
  const shared1h = Math.min(Math.max(0, use.sharedWrite1h ?? 0), shared, Math.max(0, use.cacheWrite1h ?? 0));
  // 공용 읽기도 운영자 몫인 턴(sharedRead 칸이 있다): 새로 쓴 값 전부와 읽은 값이 운영자 몫이다. 아니면 쓰는 값과 읽는 값의 차이만.
  const all = use.sharedRead !== undefined;
  const keep = all ? 0 : price.cacheRead;
  const read = all ? Math.min(Math.max(0, use.sharedRead ?? 0), use.cacheRead) * price.cacheRead : 0;
  const usd = ((shared - shared1h) * Math.max(0, price.cacheWrite - keep) + shared1h * Math.max(0, cacheWrite1hPrice(price) - keep) + read) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}
/** 사용자의 잔액에서 빼는 금액: 실제 비용에서 공용 캐시 쓰기의 운영자 몫을 뺀 것 */
export const userUsd = (price: CostPrice, use: TokenUse): number => Math.max(0, Math.round((costUsd(price, use) - sharedUsd(price, use)) * 1_000_000) / 1_000_000);

export const addUse = (a: TokenUse, b: TokenUse): TokenUse => {
  const sum: TokenUse = { input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite };
  const searches = (a.webSearches ?? 0) + (b.webSearches ?? 0);
  const fetches = (a.webFetches ?? 0) + (b.webFetches ?? 0);
  const write1h = (a.cacheWrite1h ?? 0) + (b.cacheWrite1h ?? 0);
  // 1시간 캐시를 쓰지 않은 턴, 웹을 쓰지 않은 턴의 기록은 예전 모양 그대로 둔다
  if (write1h) sum.cacheWrite1h = write1h;
  const shared = (a.sharedWrite ?? 0) + (b.sharedWrite ?? 0);
  const shared1h = (a.sharedWrite1h ?? 0) + (b.sharedWrite1h ?? 0);
  if (shared) sum.sharedWrite = shared;
  if (shared1h) sum.sharedWrite1h = shared1h;
  if (a.sharedRead !== undefined || b.sharedRead !== undefined) sum.sharedRead = (a.sharedRead ?? 0) + (b.sharedRead ?? 0);
  if (searches) sum.webSearches = searches;
  if (fetches) sum.webFetches = fetches;
  return sum;
};
/** 장부 한 줄의 토큰을 사람이 읽는 글로. 캐시가 일하는지(읽기가 크고 쓰기가 작은지) 볼 때 쓴다 */
export function tokensText(use: TokenUse | undefined | null): string {
  if (!use) return "";
  const n = (value: number) => value.toLocaleString("ko-KR");
  const write1h = use.cacheWrite1h ?? 0;
  const shared = use.sharedWrite ?? 0;
  return [`입력 ${n(use.input)}`, `출력 ${n(use.output)}`, `캐시 읽기 ${n(use.cacheRead)}`, `캐시 쓰기 ${n(use.cacheWrite)}${write1h ? ` (그 가운데 1시간 캐시 ${n(write1h)})` : ""}`, ...(shared ? [`공용 캐시 쓰기 ${n(shared)} (달그락 몫)`] : []), ...(use.sharedRead ? [`공용 캐시 읽기 ${n(use.sharedRead)} (달그락 몫)`] : [])].join(" · ");
}
export const noUse = (): TokenUse => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

/** 화면에 보일 원 단위 어림. 환율은 USD_KRW(기본 1,400원, 어림값) */
export const usdKrwRate = () => { const rate = envNumber("USD_KRW"); return rate && rate > 0 ? rate : 1400; };
export const usdToKrw = (usd: number) => Math.round(usd * usdKrwRate());
export const krwText = (usd: number) => {
  const krw = usdToKrw(usd);
  return krw < 10 && usd > 0 ? "10원 미만" : `약 ${krw.toLocaleString("ko-KR")}원`;
};
