import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { keepWarmStatus, resetKeepWarm, touchKeepWarm, warmIntervalMinutes, warmOnce, warmWindowHours } from "../apps/web/lib/web-ai/keep-warm";
import { costUsd, priceFor } from "../apps/web/lib/web-ai/pricing";
import { resetSpendMemory, spendSummary } from "../apps/web/lib/web-ai/spend-guard";

// 공용 캐시 데워 두기: 가짜 시계와 가짜 호출로 본다(유료 호출 없음).
const price = priceFor("claude-opus-5-5")!;
const PREFIX = 100_000;
const read = { input: 3, output: 0, cacheRead: PREFIX, cacheWrite: 0 };

let folder = "";
let now = 0;
let timers: Array<{ at: number; run: () => Promise<unknown>; off: boolean }> = [];
const clock = {
  now: () => now,
  after: (ms: number, run: () => Promise<unknown>) => { const t = { at: now + ms, run, off: false }; timers.push(t); return { cancel: () => { t.off = true; } }; }
};
/** 시계를 돌린다: 그 사이에 닿는 타이머를 차례로 부르고, 데우는 호출이 끝나기를 기다린다 */
async function advance(minutes: number) {
  const end = now + minutes * 60_000;
  for (;;) {
    const next = timers.filter((t) => !t.off && t.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!next) break;
    next.off = true; now = next.at; await next.run();
  }
  now = end;
}

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-warm-"));
  vi.stubEnv("FORGE_TEST_SPEND_FILE", path.join(folder, "spend.json"));
});
afterAll(async () => { resetKeepWarm(); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { now = Date.parse("2026-11-10T01:00:00Z"); timers = []; resetKeepWarm(clock); resetSpendMemory(); vi.stubEnv("WEB_AI_KEEP_WARM_HOURS", ""); vi.stubEnv("WEB_AI_KEEP_WARM_MINUTES", ""); vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", ""); });

describe("공용 캐시 데워 두기", () => {
  it("간격과 창의 기본값: 데우는 돈이 새로 쓰는 값의 절반을 넘지 않는 시간", () => {
    expect(warmIntervalMinutes("1h")).toBe(50);
    expect(warmIntervalMinutes("5m")).toBe(4);
    // 읽기 0.2, 1시간 쓰기 8, 50분 간격: 0.5 × 7.8 ÷ (0.2 × 1.2) = 16.25시간
    expect(warmWindowHours(price, "1h")).toBeCloseTo(16.25, 6);
    // 5분 캐시: 0.5 × 4.8 ÷ (0.2 × 15) = 0.8시간
    expect(warmWindowHours(price, "5m")).toBeCloseTo(0.8, 6);
    // 읽기가 입력의 0.1배인 값표는 창이 짧다
    expect(warmWindowHours(priceFor("claude-haiku-5-5")!, "1h")).toBeCloseTo(0.5 * 0.19 / (0.01 * 1.2), 6);
    vi.stubEnv("WEB_AI_KEEP_WARM_HOURS", "3");
    expect(warmWindowHours(price, "1h")).toBe(3);
    vi.stubEnv("WEB_AI_KEEP_WARM_MINUTES", "500");
    expect(warmIntervalMinutes("1h")).toBe(58);
  });

  it("턴이 없는 동안 50분마다 앞부분만 읽고, 창이 지나면 그만둔다. 값은 운영자 장부의 공용 캐시 쓰기에 적힌다", async () => {
    vi.stubEnv("WEB_AI_KEEP_WARM_HOURS", "3");
    let pings = 0;
    touchKeepWarm({ key: "m|1h", price, ttl: "1h", ping: async () => { pings += 1; return read; } });
    await advance(49);
    expect(pings).toBe(0);
    await advance(2);
    expect(pings).toBe(1);
    // 3시간 창: 50, 100, 150분에 데우고, 200분은 창 밖이라 세우지 않는다
    await advance(24 * 60);
    expect(pings).toBe(3);
    expect(keepWarmStatus()).toMatchObject({ active: false, pings: 3 });
    const each = costUsd(price, read);
    expect(each).toBeCloseTo((PREFIX * 0.2 + 3 * 4) / 1e6, 9);
    const day = (await spendSummary(new Date(now))).days.find((d) => d.day === "2026-11-10")!;
    expect(day.usd).toBeCloseTo(3 * each, 6);
    expect(day.sharedUsd).toBeCloseTo(3 * each, 6);
    expect(day.turns).toBe(0);
    // 세 번 데운 값(읽기)은 한 번 새로 쓰는 값보다 훨씬 작다
    expect(3 * each).toBeLessThan(PREFIX * 8 / 1e6 / 10);
  });

  it("실제 턴이 오면 거기서부터 간격을 다시 센다", async () => {
    vi.stubEnv("WEB_AI_KEEP_WARM_HOURS", "3");
    let pings = 0;
    const setup = { key: "m|1h", price, ttl: "1h" as const, ping: async () => { pings += 1; return read; } };
    touchKeepWarm(setup);
    await advance(40);
    touchKeepWarm(setup);
    await advance(40);
    expect(pings).toBe(0);
    await advance(11);
    expect(pings).toBe(1);
  });

  it("끄기(창 0), 상한에 닿았을 때, 실패했을 때는 보내지 않고 멈춘다", async () => {
    let pings = 0;
    const setup = { key: "m|1h", price, ttl: "1h" as const, ping: async () => { pings += 1; return read; } };
    vi.stubEnv("WEB_AI_KEEP_WARM_HOURS", "0");
    touchKeepWarm(setup);
    expect(keepWarmStatus().active).toBe(false);
    await advance(600);
    expect(pings).toBe(0);

    vi.stubEnv("WEB_AI_KEEP_WARM_HOURS", "3");
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", "0");
    now = Date.parse("2026-11-12T01:00:00Z");
    touchKeepWarm(setup);
    await advance(600);
    expect(pings).toBe(0);
    expect(await warmOnce()).toBe(false);

    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", "");
    let tried = 0;
    touchKeepWarm({ ...setup, ping: async () => { tried += 1; throw new Error("overloaded"); } });
    await advance(600);
    expect(tried).toBe(1);
    expect(keepWarmStatus().active).toBe(false);
    expect((await spendSummary(new Date(now))).alerts[0]).toMatchObject({ kind: "model_error" });
  });
});
