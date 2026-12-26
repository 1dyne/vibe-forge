// 공용 앞부분(모든 사람에게 같은 도구·지침)을 읽고 쓰는 값은 달그락이 낸다(WEB_AI_SHARED_READS=operator, 기본).
import { afterEach, describe, expect, it } from "vitest";
import { addUse, costUsd, sharedReadsMode, sharedUsd, userUsd, type TokenUse } from "../apps/web/lib/web-ai/pricing";
import { runToolLoop } from "../apps/web/lib/web-ai/loop";
import { scriptedModel } from "../apps/web/lib/web-ai/model";
import { turnEstimate, waitLine, DEFAULT_ESTIMATE } from "../apps/web/lib/web-ai/turn-estimate";

const PRICE = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5, cacheWrite1h: 8 } as never;
afterEach(() => { delete process.env.WEB_AI_SHARED_READS; });

describe("공용 앞부분의 값", () => {
  it("설정: 기본은 operator, user로 두면 예전처럼 읽는 값을 사용자가 낸다", () => {
    expect(sharedReadsMode()).toBe("operator");
    process.env.WEB_AI_SHARED_READS = "user";
    expect(sharedReadsMode()).toBe("user");
  });

  it("나눔: sharedRead가 있는 사용량은 공용 앞부분을 읽은 값과 쓴 값 전부가 운영자 몫이다", () => {
    const warm: TokenUse = { input: 0, output: 1000, cacheRead: 123_000, cacheWrite: 2000, sharedRead: 118_000 };
    const all = costUsd(PRICE, warm);
    // 사용자: 내 대화 5천 토큰을 읽은 값 + 새로 쓴 2천 + 출력
    expect(userUsd(PRICE, warm)).toBeCloseTo((5000 * 0.2 + 2000 * 5 + 1000 * 20) / 1e6, 9);
    expect(sharedUsd(PRICE, warm)).toBeCloseTo(118_000 * 0.2 / 1e6, 9);
    expect(userUsd(PRICE, warm) + sharedUsd(PRICE, warm)).toBeCloseTo(all, 9);
    // 식은 캐시를 다시 쓴 호출: 쓰는 값 전부가 운영자 몫(읽는 값만큼도 사용자에게 받지 않는다)
    const cold: TokenUse = { input: 0, output: 1000, cacheRead: 0, cacheWrite: 120_000, cacheWrite1h: 118_000, sharedWrite: 118_000, sharedWrite1h: 118_000, sharedRead: 0 };
    expect(sharedUsd(PRICE, cold)).toBeCloseTo(118_000 * 8 / 1e6, 9);
    expect(userUsd(PRICE, cold)).toBeCloseTo((2000 * 5 + 1000 * 20) / 1e6, 9);
    // 더하기: 한쪽에만 있어도 합쳐진다
    expect(addUse(warm, cold).sharedRead).toBe(118_000);
  });

  it("도구 고리: 호출마다 앞부분을 다시 읽어도 사용자 몫에는 들어가지 않는다. user 설정이면 들어간다", async () => {
    const steps = () => scriptedModel([
      { tools: [{ name: "list_projects", input: {} }], usage: { input: 0, output: 500, cacheRead: 0, cacheWrite: 120_000, cacheWrite1h: 118_000 } },
      { tools: [{ name: "list_projects", input: {} }], usage: { input: 0, output: 500, cacheRead: 120_000, cacheWrite: 1000 } },
      { text: "끝났어요.", usage: { input: 0, output: 500, cacheRead: 121_000, cacheWrite: 1000 } }
    ]);
    const run = (mode?: "operator" | "user") => runToolLoop({
      model: steps(), price: PRICE, system: [{ type: "text", text: "가".repeat(236_000), cache_control: { type: "ephemeral", ttl: "1h" } }], tools: [], history: [], user: "안녕하세요", context: { user: { id: "u", name: "시험" } as never, dashboardUrl: "http://localhost/" },
      limits: { maxToolCalls: 8, maxUsd: 5, maxMs: 60_000, maxTokensPerCall: 4000 }, ...(mode ? { sharedReads: mode } : {}), onDelta: () => {}, onStatus: () => {}
    });
    const free = await run();
    // 사용자: 내 대화 몫(2천 쓰기, 2천·3천 읽기, 1천 쓰기 두 번)과 출력만
    const mine = (2000 * 5 + 500 * 20 + 2000 * 0.2 + 1000 * 5 + 500 * 20 + 3000 * 0.2 + 1000 * 5 + 500 * 20) / 1e6;
    expect(free.usd).toBeCloseTo(mine, 6);
    expect(free.sharedUsd).toBeCloseTo((118_000 * 8 + 2 * 118_000 * 0.2) / 1e6, 6);
    const paid = await run("user");
    expect(paid.usd).toBeCloseTo(mine + 3 * 118_000 * 0.2 / 1e6, 6);
    expect(paid.usd + paid.sharedUsd).toBeCloseTo(free.usd + free.sharedUsd, 6);
  });
});

describe("누르기 전의 어림", () => {
  const sample = (usd: number, sec: number) => ({ usd, sharedUsd: 0, sec, at: "2026-12-01T00:00:00Z" });
  it("표본이 모자라면 기본값, 세 개부터는 잰 값에서: 설계는 큰 물건까지 덮고(위쪽 90%), 다른 턴은 가운데(25~75%)", () => {
    expect(turnEstimate("design", [])).toMatchObject({ minUsd: DEFAULT_ESTIMATE.design.minUsd, measured: false, wait: "보통 8~10분" });
    const got = turnEstimate("design", [sample(0.5, 150), sample(0.7, 200), sample(0.8, 230), sample(0.9, 260), sample(2.4, 500)]);
    // 큰 설계(두 번에 나눈 것 포함)의 값이 보인 범위를 넘지 않는다
    expect(got).toMatchObject({ minUsd: 0.7, maxUsd: 2.4, measured: true, samples: 5, wait: "보통 3~5분" });
    // 다른 턴은 범위가 좁다: 가장 비싼 한 번이 위쪽을 끌어올리지 않는다
    expect(turnEstimate("turn", [sample(0.05, 15), sample(0.07, 20), sample(0.08, 23), sample(0.09, 26), sample(0.24, 50)])).toMatchObject({ minUsd: 0.07, maxUsd: 0.09 });
  });
  it("시간 한 줄", () => { expect(waitLine(30)).toBe("보통 1분 안"); expect(waitLine(90)).toBe("보통 1~2분"); expect(waitLine(200)).toBe("보통 3~4분"); });
});
