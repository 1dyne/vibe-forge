import { cacheWrite1hPrice, costUsd, type CostPrice, type TokenUse } from "./pricing";
import type { CacheTtl } from "./prompt";
import { recordAlert, recordShared } from "./spend-guard";

// 공용 앞부분(도구 목록 + 바뀌지 않는 지침)의 캐시를 싸게 데워 둔다.
//
// 캐시는 읽기만 해도 수명이 값 없이 다시 시작된다. 그래서 턴이 없는 동안 수명이 끝나기 조금 전에
// "앞부분만 읽고 답은 쓰지 않는"(max_tokens 0) 호출을 한 번 보내면, 읽는 값(입력의 0.05~0.1배)만 내고
// 다음 사람이 앞부분을 새로 쓰는 값(입력의 1.25배 또는 2배)을 내지 않게 된다.
// 새 설비는 쓰지 않는다: 서버 프로세스 안의 타이머 하나다(서버 한 대 구조). 서버가 다시 켜지면 타이머는 사라지고,
// 다음 실제 턴이 앞부분을 다시 쓰면서 타이머도 다시 선다.
//
// - 실제 턴이 끝날 때마다 touchKeepWarm을 부른다. 그때부터 간격(1시간 캐시는 50분, 5분 캐시는 4분)마다 데운다.
// - 마지막 실제 턴 뒤 정해진 시간(창)이 지나면 그만둔다. 아무도 쓰지 않는 밤·주말에 계속 돈을 쓰지 않는다.
//   창의 기본값은 "데우는 데 쓰는 돈이, 식었을 때 새로 쓰는 값의 절반을 넘지 않는" 시간이다(최대 24시간).
// - 데우는 값은 운영자 몫이다. 운영자 장부의 공용 캐시 쓰기에 적고(spend-guard.ts recordShared), 전체 상한에 닿아 있으면 보내지 않는다.

export type WarmSetup = {
  /** 같은 앞부분이면 같은 열쇠(모델 이름 + 수명). 열쇠가 바뀌면 앞의 타이머는 버린다 */
  key: string;
  price: CostPrice;
  ttl: CacheTtl;
  /** 앞부분만 읽는 호출. 사용량을 돌려준다 */
  ping: () => Promise<TokenUse>;
};
type Timer = { cancel(): void };
type Clock = { now(): number; after(ms: number, run: () => Promise<unknown>): Timer };
const realClock: Clock = {
  now: () => Date.now(),
  after: (ms, run) => { const id = setTimeout(() => { void run(); }, ms); id.unref?.(); return { cancel: () => clearTimeout(id) }; }
};

const num = (name: string): number | null => { const raw = process.env[name]; if (raw === undefined || raw.trim() === "") return null; const value = Number(raw); return Number.isFinite(value) && value >= 0 ? value : null; };

/** 데우는 간격(분). 수명이 끝나기 전에 닿게 넉넉히 앞당긴다. WEB_AI_KEEP_WARM_MINUTES로 덮는다 */
export function warmIntervalMinutes(ttl: CacheTtl): number {
  const max = ttl === "1h" ? 58 : 4.5;
  const value = num("WEB_AI_KEEP_WARM_MINUTES");
  return value && value >= 1 ? Math.min(value, max) : ttl === "1h" ? 50 : 4;
}

/**
 * 마지막 실제 턴 뒤 얼마나 오래 데워 둘지(시간). WEB_AI_KEEP_WARM_HOURS로 덮는다(0이면 데우지 않는다).
 * 기본값: 그동안 데우는 데 드는 돈이, 식었을 때 앞부분을 새로 쓰며 더 내는 값(쓰기 − 읽기)의 절반이 되는 시간. 24시간을 넘기지 않는다.
 * 예) 읽기 0.05배·1시간 쓰기 2배·50분 간격이면 16.25시간, 읽기 0.1배면 약 7.9시간, 5분 캐시(쓰기 1.25배·4분 간격·읽기 0.05배)면 0.8시간.
 */
export function warmWindowHours(price: CostPrice, ttl: CacheTtl): number {
  const set = num("WEB_AI_KEEP_WARM_HOURS");
  if (set !== null) return Math.min(set, 24 * 7);
  if (!(price.cacheRead > 0)) return 24;
  const write = ttl === "1h" ? cacheWrite1hPrice(price) : price.cacheWrite;
  const perHour = price.cacheRead * 60 / warmIntervalMinutes(ttl);
  return Math.min(24, Math.max(0, 0.5 * (write - price.cacheRead) / perHour));
}

const stateKey = Symbol.for("dalgeurak.webAiKeepWarm");
type State = { setup: WarmSetup | null; lastTurnAt: number; timer: Timer | null; clock: Clock; pings: number; busy: boolean };
const state: State = ((globalThis as Record<symbol, unknown>)[stateKey] as State | undefined) ?? { setup: null, lastTurnAt: 0, timer: null, clock: realClock, pings: 0, busy: false };
(globalThis as Record<symbol, unknown>)[stateKey] = state;

function schedule() {
  state.timer?.cancel();
  state.timer = null;
  const setup = state.setup;
  if (!setup) return;
  const windowMs = warmWindowHours(setup.price, setup.ttl) * 3_600_000;
  const intervalMs = warmIntervalMinutes(setup.ttl) * 60_000;
  // 다음에 데울 때가 창 밖이면 타이머를 세우지 않는다
  if (state.clock.now() + intervalMs - state.lastTurnAt > windowMs) return;
  state.timer = state.clock.after(intervalMs, () => warmOnce());
}

/** 타이머가 부른다(테스트에서도 직접 부를 수 있다). 데웠으면 true */
export async function warmOnce(): Promise<boolean> {
  const setup = state.setup;
  if (!setup || state.busy) return false;
  state.busy = true;
  try {
    // 전체 상한에 닿아 있으면 보내지 않는다(다음 실제 턴이 올 때까지 쉰다)
    if (!(await recordShared(0, new Date(state.clock.now()), true))) { state.timer = null; return false; }
    const use = await setup.ping();
    state.pings += 1;
    await recordShared(costUsd(setup.price, use), new Date(state.clock.now()));
    if (state.setup === setup) schedule();
    return true;
  } catch (error) {
    // 실패하면 그만둔다. 다음 실제 턴이 다시 세운다
    state.timer = null;
    void recordAlert("model_error", `공용 캐시를 데워 두는 호출이 실패했어요: ${error instanceof Error ? error.message : String(error)}`).catch(() => {});
    return false;
  } finally {
    state.busy = false;
  }
}

/** 실제 턴이 끝났다: 앞부분은 방금 읽혔으니(수명이 다시 시작됐다) 여기서부터 간격을 다시 센다 */
export function touchKeepWarm(setup: WarmSetup) {
  state.setup = setup;
  state.lastTurnAt = state.clock.now();
  schedule();
}

/** 테스트용: 시계를 바꾸고 상태를 비운다 */
export function resetKeepWarm(clock: Clock = realClock) {
  state.timer?.cancel();
  Object.assign(state, { setup: null, lastTurnAt: 0, timer: null, clock, pings: 0, busy: false });
}
export const keepWarmStatus = () => ({ active: !!state.timer, pings: state.pings, key: state.setup?.key ?? null });
