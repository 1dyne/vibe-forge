import { describe, expect, it } from "vitest";
import { spendLine, type AiCredit, type CreditLine } from "../apps/web/lib/web-ai/credit-core";
import { costUsd, userUsd, priceFor, type CostPrice, type TokenUse } from "../apps/web/lib/web-ai/pricing";
import { USAGE_KEYS, usageOfLine, usageReport } from "../apps/web/lib/web-ai/usage-report";

// 쓴 돈을 어디에 썼는지 나누는 계산. 값표는 pricing.ts의 것을 그대로 쓴다.
const opus = priceFor("claude-opus-5-5")!;
const priceOf = (model?: string): CostPrice | null => priceFor(model || "claude-opus-5-5");
let balance = 100;
const turn = (use: TokenUse | undefined, extra: Partial<CreditLine> = {}, price: CostPrice = opus): CreditLine => {
  const usd = extra.usd !== undefined ? Math.abs(extra.usd) : costUsd(price, use!);
  balance -= usd;
  return { at: "2026-12-08T00:00:00.000Z", kind: "turn", what: "웹 안의 AI · 대화 · 도구 0번", balanceUsd: balance, ...(use ? { tokens: use } : {}), ...extra, usd: -usd };
};
const sum = (parts: Record<string, number>) => USAGE_KEYS.reduce((total, key) => total + parts[key], 0);

describe("쓴 돈 나눠 보기", () => {
  it("값표에 opus-5-5의 값이 있다", () => {
    expect(opus).toMatchObject({ input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 });
  });

  it("한 턴의 조각을 더하면 그 턴에서 뺀 금액이 된다", () => {
    const use: TokenUse = { input: 1234, output: 5678, cacheRead: 91_011, cacheWrite: 1213, webSearches: 3, webFetches: 2 };
    const line = turn(use);
    const got = usageOfLine(line, priceOf)!;
    expect(got.usd).toBe(costUsd(opus, use));
    expect(got.parts).toEqual({ cacheWrite: 0.006065, cacheRead: 0.018202, input: 0.004936, output: 0.11356, web: 0.03, research: 0, other: 0 });
    expect(sum(got.parts!)).toBeCloseTo(got.usd, 9);
    expect(got.biggest).toBe("output");
  });

  it("5분 캐시 쓰기와 1시간 캐시 쓰기를 다른 값으로 센다", () => {
    const m5 = usageOfLine(turn({ input: 0, output: 0, cacheRead: 0, cacheWrite: 91_000 }), priceOf)!;
    const h1 = usageOfLine(turn({ input: 0, output: 0, cacheRead: 0, cacheWrite: 91_000, cacheWrite1h: 91_000 }), priceOf)!;
    const mixed = usageOfLine(turn({ input: 0, output: 0, cacheRead: 0, cacheWrite: 93_000, cacheWrite1h: 91_000 }), priceOf)!;
    expect(m5.parts!.cacheWrite).toBe(0.455);
    expect(m5).toMatchObject({ write5mUsd: 0.455, write1hUsd: 0 });
    expect(h1.parts!.cacheWrite).toBe(0.728);
    expect(h1).toMatchObject({ write5mUsd: 0, write1hUsd: 0.728 });
    expect(mixed).toMatchObject({ write5mUsd: 0.01, write1hUsd: 0.728 });
    expect(mixed.parts!.cacheWrite).toBe(0.738);
    for (const got of [m5, h1, mixed]) { expect(got.parts!.other).toBe(0); expect(got.biggest).toBe("cacheWrite"); }
  });

  it("공용 캐시 쓰기: 사용자에게서 뺀 금액은 읽는 값이고, 운영자 몫은 따로 센다", () => {
    const use: TokenUse = { input: 0, output: 1850, cacheRead: 0, cacheWrite: 184_800, cacheWrite1h: 180_000, sharedWrite: 180_000, sharedWrite1h: 180_000 };
    const got = usageOfLine(turn(use, { usd: userUsd(opus, use) }), priceOf)!;
    // 사용자: 앞부분 180,000을 읽는 값(0.2) + 자기 대화 4,800을 5분 쓰기 값(5) + 출력
    expect(got.parts).toEqual({ cacheWrite: 0.024, cacheRead: 0.036, input: 0, output: 0.037, web: 0, research: 0, other: 0 });
    expect(sum(got.parts!)).toBeCloseTo(got.usd, 9);
    expect(got).toMatchObject({ write5mUsd: 0.024, write1hUsd: 0, sharedUsd: 1.404 });
    expect(got.usd + got.sharedUsd).toBeCloseTo(costUsd(opus, use), 6);
    const report = usageReport([turn(use, { usd: userUsd(opus, use) }), turn({ input: 0, output: 1850, cacheRead: 180_000, cacheWrite: 4800 })], priceOf);
    expect(report).toMatchObject({ turns: 2, sharedUsd: 1.404, sharedTurns: 1 });
    // 식어 있던 턴과 데워져 있던 턴에서 사용자가 낸 금액이 같다
    expect(report.recent[0].usd).toBe(report.recent[1].usd);
  });

  it("토큰 기록이 없는 줄은 어림하지 않고 내역 없음으로 센다", () => {
    const report = usageReport([turn(undefined, { usd: 0.5 }), turn({ input: 1000, output: 1000, cacheRead: 0, cacheWrite: 0 })], priceOf);
    expect(report.turns).toBe(2);
    expect(report.noneTurns).toBe(1);
    expect(report.noneUsd).toBe(0.5);
    expect(report.recent[1]).toMatchObject({ parts: null, biggest: null, usd: 0.5 });
    expect(sum(report.parts)).toBeCloseTo(0.024, 9);
    expect(sum(report.parts) + report.noneUsd).toBeCloseTo(report.totalUsd, 9);
  });

  it("값표를 모르는 모델의 줄도 내역 없음이다", () => {
    const report = usageReport([turn({ input: 1000, output: 0, cacheRead: 0, cacheWrite: 0 }, { model: "모르는-모델" })], (model) => priceFor(model ?? ""));
    expect(report).toMatchObject({ turns: 1, noneTurns: 1, noneUsd: 0.004 });
  });

  it("여러 턴의 합: 조각 + 내역 없음 = 뺀 금액의 합, 턴 수와 평균, 새로 읽은 턴 수", () => {
    const lines: CreditLine[] = [
      { at: "2026-12-01T00:00:00.000Z", kind: "start", what: "가입 시작 한도", usd: 1, balanceUsd: 1 },
      turn({ input: 311, output: 2777, cacheRead: 0, cacheWrite: 91_337, cacheWrite1h: 91_001 }),
      turn({ input: 7, output: 913, cacheRead: 182_333, cacheWrite: 1201 }),
      turn({ input: 13, output: 31_999, cacheRead: 273_111, cacheWrite: 0, webSearches: 1 }),
      turn(undefined, { usd: 0.123457 }),
      { at: "2026-12-02T00:00:00.000Z", kind: "topup", what: "운영자가 더함", usd: 5, balanceUsd: 6, by: "operator" }
    ];
    const report = usageReport(lines, priceOf);
    const charged = lines.filter((line) => line.kind === "turn").reduce((total, line) => total - line.usd, 0);
    expect(report.turns).toBe(4);
    expect(report.totalUsd).toBeCloseTo(charged, 9);
    expect(Math.round((sum(report.parts) + report.noneUsd) * 1e6)).toBe(Math.round(report.totalUsd * 1e6));
    expect(report.avgUsd).toBeCloseTo(charged / 4, 6);
    expect(report.writeTurns).toBe(2);
    expect(report.writeBiggestTurns).toBe(1);
    expect(Math.abs(report.parts.other)).toBeLessThan(0.00001);
    // 최근 턴부터
    expect(report.recent[0].parts).toBeNull();
    expect(report.recent).toHaveLength(4);
  });

  it("그때와 값표가 다르면 차이를 기타에 그대로 둔다", () => {
    const use: TokenUse = { input: 0, output: 10_000, cacheRead: 0, cacheWrite: 0 };
    const got = usageOfLine(turn(use, { usd: 0.25 }), priceOf)!;
    expect(got.parts!.output).toBe(0.2);
    expect(got.parts!.other).toBe(0.05);
    expect(sum(got.parts!)).toBeCloseTo(0.25, 9);
  });

  it("사전 조사(조수)의 몫은 따로 세고, 대장의 토큰에서 뺀다", () => {
    const helperPrice = priceFor("claude-haiku-5-5")!;
    const chief: TokenUse = { input: 100, output: 2000, cacheRead: 90_000, cacheWrite: 500 };
    const helper: TokenUse = { input: 40_000, output: 3000, cacheRead: 0, cacheWrite: 0, webSearches: 4 };
    const helperUsd = costUsd(helperPrice, helper);
    const usd = Math.round((costUsd(opus, chief) + helperUsd) * 1e6) / 1e6;
    const merged: TokenUse = { input: 40_100, output: 5000, cacheRead: 90_000, cacheWrite: 500, webSearches: 4 };
    const got = usageOfLine(turn(merged, { usd, model: "claude-opus-5-5", research: { usd: helperUsd, tokens: helper } }), priceOf)!;
    expect(got.parts!.research).toBe(helperUsd);
    expect(got.parts!.output).toBe(0.04);
    expect(got.parts!.web).toBe(0);
    expect(Math.abs(got.parts!.other)).toBeLessThan(0.000002);
    expect(sum(got.parts!)).toBeCloseTo(usd, 9);
  });

  it("예전 줄(모델 이름 없음)은 priceOf가 정한 값표로 본다", () => {
    const seen: Array<string | undefined> = [];
    usageReport([turn({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }), turn({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0 }, { model: "claude-opus-5-5" })], (model) => { seen.push(model); return opus; });
    expect(seen).toEqual([undefined, "claude-opus-5-5"]);
  });

  it("턴을 뺄 때 모델 이름과 조수의 몫을 줄에 남기고, 그 줄을 그대로 나눌 수 있다", () => {
    const record: { credit?: AiCredit } = { credit: { balanceUsd: 5, spentUsd: 0, lines: [] } };
    const helper: TokenUse = { input: 1000, output: 100, cacheRead: 0, cacheWrite: 0 };
    const all: TokenUse = { input: 1500, output: 300, cacheRead: 0, cacheWrite: 91_000, cacheWrite1h: 91_000 };
    const helperUsd = costUsd(opus, helper);
    const line = spendLine(record, costUsd(opus, all), "웹 안의 AI · 대화", all, { model: "claude-opus-5-5", research: { usd: helperUsd, tokens: helper } });
    expect(line).toMatchObject({ model: "claude-opus-5-5", research: { usd: helperUsd } });
    // 예전 방식(모델 이름 없이)으로 쓴 줄은 모양이 그대로다
    expect(spendLine(record, 0.01, "웹 안의 AI · 대화", helper)).not.toHaveProperty("model");
    const report = usageReport(record.credit!.lines, priceOf);
    expect(report.parts.research).toBe(helperUsd);
    expect(report.write1hUsd).toBe(0.728);
    expect(Math.round((sum(report.parts) + report.noneUsd) * 1e6)).toBe(Math.round(report.totalUsd * 1e6));
  });
});
