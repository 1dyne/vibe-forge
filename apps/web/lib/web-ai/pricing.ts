// 웹 안의 AI가 쓴 돈을 실제 토큰 수로 계산한다.
//
// 모델 이름은 코드에 박지 않고 환경 변수(ANTHROPIC_MODEL_*)로 받는다. 그래서 값표도
// "모델 이름에 들어 있는 낱말"로 찾고, 못 찾으면 환경 변수로 받은 값만 쓴다.
// 값을 모르는 모델로는 유료 호출을 하지 않는다: 얼마를 뺄지 모르면 잔액을 지킬 수 없다.
//
// 값표 출처: Anthropic 공개 요금(2026-11 기준, 1M 토큰당 달러). 캐시 쓰기는 5분 캐시의 값.
// 바뀌면 WEB_AI_PRICE_* 환경 변수로 덮는다.

export type Price = { input: number; output: number; cacheRead: number; cacheWrite: number; source: string };
export type TokenUse = { input: number; output: number; cacheRead: number; cacheWrite: number };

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
    return { input, output, cacheRead: envNumber("WEB_AI_PRICE_CACHE_READ_PER_M") ?? input * 0.1, cacheWrite: envNumber("WEB_AI_PRICE_CACHE_WRITE_PER_M") ?? input * 1.25, source: "env" };
  }
  const row = TABLE.find((item) => item.match.test(model));
  return row ? { ...row.price, source: "table" } : null;
}

export function costUsd(price: Pick<Price, "input" | "output" | "cacheRead" | "cacheWrite">, use: TokenUse): number {
  const usd = (use.input * price.input + use.output * price.output + use.cacheRead * price.cacheRead + use.cacheWrite * price.cacheWrite) / 1_000_000;
  return Math.round(usd * 1_000_000) / 1_000_000;
}

export const addUse = (a: TokenUse, b: TokenUse): TokenUse => ({ input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite });
export const noUse = (): TokenUse => ({ input: 0, output: 0, cacheRead: 0, cacheWrite: 0 });

/** 화면에 보일 원 단위 어림. 환율은 USD_KRW(기본 1,400원, 어림값) */
export const usdToKrw = (usd: number) => Math.round(usd * (envNumber("USD_KRW") ?? 1400));
export const krwText = (usd: number) => {
  const krw = usdToKrw(usd);
  return krw < 10 && usd > 0 ? "10원 미만" : `약 ${krw.toLocaleString("ko-KR")}원`;
};
