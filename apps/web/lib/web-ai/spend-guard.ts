import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, usingPostgres } from "../row-store";

// 운영자가 감수하는 웹 안의 AI 전체 지출의 상한과, 계정당 속도 제한.
//
// - 하루 상한(WEB_AI_SPEND_CAP_DAY_USD, 기본 20달러)과 한 달 상한(WEB_AI_SPEND_CAP_MONTH_USD, 기본 500달러:
//   가입 상한 500명 × 시작 한도 1달러). 턴을 시작하기 전에 "이 턴이 쓸 수 있는 최대"를 잡아 두고(예약),
//   끝나면 실제 비용으로 바꾼다. 예약까지 더해 상한을 넘으면 새 턴을 막고 운영자가 볼 기록을 남긴다.
// - 계정당: 한 번에 한 턴, 10분에 WEB_AI_TURNS_PER_10MIN턴(기본 12).
// - 동시에 도는 턴 수에는 정해진 숫자가 없다. 전체 상한에 남은 금액이 정한다.
//   새 턴을 받을지는 "오늘 쓴 금액 + 돌고 있는 턴들이 보통 쓰는 금액(expectUsd) + 이 턴이 보통 쓰는 금액"으로 본다.
//   예전에는 턴마다 낼 수 있는 가장 큰 금액(설계 받기는 3~5달러)을 통째로 잡아 견줘서, 상한이 20달러이고 그날 쓴 금액이 있으면
//   설계 받기 두 건만 돌아도 세 번째 사람이 줄을 섰다. 가장 큰 금액은 장부(holds.usd)에 그대로 남고, 혼자서도 상한을 넘는 턴은 전처럼 막는다.
//
// 쓴 금액은 파일(.data/web-ai-spend.json)이나, FORGE_STORE=postgres면 forge_meta의 한 행에 둔다.
// 예약은 장부에도 적는다(holds). 턴이 도는 중에 서버가 다시 켜져도 예약이 남아 있어서,
// 그 턴이 그때까지 쓴 금액(모델을 부를 때마다 적어 둔 값)을 나중에 장부와 그 사람의 잔액에서 뺄 수 있다(takeOrphans, lib/web-ai/recover.ts).
// "한 번에 한 턴"과 10분 창은 메모리에만 있다(서버 한 대 구조, helper-relay와 같다).
//
// 공용 캐시 쓰기: 모든 사용자에게 같은 앞부분(도구 목록 + 바뀌지 않는 지침)을 캐시에 새로 쓰는 값은 사용자가 아니라 운영자가 낸다(pricing.ts sharedUsd).
// 이 장부의 하루·한 달 지출은 사용자 몫과 운영자 몫을 합친 실제 금액이고, 그 가운데 운영자 몫은 shared·sharedMonths에 따로 적는다(캐시를 데워 두는 호출도 여기 든다).

/** 턴 종류: analysis = 첫 질문에 답한 뒤 분석을 만드는 턴, design = 설계 받기, code = 코드 만들기·고치기, turn = 그 밖의 답 한 번 */
/** resume = 끊긴 설계를 이어서 하는 턴. 처음 설계와 값·시간이 달라 따로 잰다 */
export type TurnKind = "analysis" | "design" | "resume" | "code" | "turn";
export type TurnSample = { usd: number; sharedUsd: number; sec: number; at: string; /** design: 이 설계를 끝내기까지 누른 횟수(1이면 한 번에 끝남) */ parts?: number };
export type TurnStats = Partial<Record<TurnKind, TurnSample[]>>;
/** 종류마다 남겨 두는 표본 수 */
export const TURN_STATS_KEEP = 30;
const statsKey = Symbol.for("dalgeurak.webAiTurnStats");
/** 마지막으로 읽은 표본(메모리). 어림은 동기 함수라 여기서 읽는다. loadTurnStats가 채운다 */
export const cachedTurnStats = (): TurnStats => ((globalThis as Record<symbol, unknown>)[statsKey] as TurnStats | undefined) ?? {};
const keepStats = (stats: TurnStats | undefined) => { (globalThis as Record<symbol, unknown>)[statsKey] = stats ?? {}; };
/** 장부에서 표본을 읽어 메모리에 둔다 */
export async function loadTurnStats(): Promise<TurnStats> { const ledger = await serialized(read); keepStats(ledger.stats); return ledger.stats ?? {}; }
export type SpendAlert = { at: string; kind: "day_cap" | "month_cap" | "price_unknown" | "model_error" | "no_answer"; detail: string };
/** 진행 중인 턴의 예약. usd는 이 턴이 쓸 수 있는 최대, spentUsd는 지금까지 실제로 쓴 금액, until이 지나면 끊긴 턴으로 본다 */
export type SpendHold = { userId: string; usd: number; spentUsd: number; /** 그때까지 든 공용 캐시 쓰기의 운영자 몫(사용자의 잔액에서 빼지 않는다) */ sharedUsd?: number; /** usd 가운데 공용 캐시 쓰기 몫으로 잡아 둔 금액 */ sharedMaxUsd?: number; /** 이 턴이 보통 쓰는 금액(잰 값의 위쪽). 다른 턴을 받을지 볼 때 usd 대신 이 값을 쓴다 */ expectUsd?: number; /** 이 턴이 보통 걸리는 시간(초). 기다리는 사람에게 "약 N분"을 말할 때 쓴다 */ expectSec?: number; at: string; until: string; what?: string; model?: string; projectId?: string | null };
type Ledger = { version: 1; days: Record<string, number>; months: Record<string, number>; turns: Record<string, number>; alerts: SpendAlert[]; holds?: Record<string, SpendHold>; /** 날짜·달마다의 공용 캐시 쓰기(운영자 몫). days·months에 이미 들어 있는 금액이다 */ shared?: Record<string, number>; sharedMonths?: Record<string, number>; /** 날짜·달마다, 답 없이 끝나 사람에게 받지 않은 금액(운영자 몫). days·months에 이미 들어 있다 */ absorbed?: Record<string, number>; absorbedMonths?: Record<string, number> ; /** 턴 종류마다 최근에 잰 값. 누르기 전에 보이는 어림이 이 값의 가운데를 쓴다 */ stats?: TurnStats };
const ROW_ID = "web-ai-spend";
const MAX_ALERTS = 100;

const globalKey = Symbol.for("dalgeurak.webAiSpend");
type Memory = { reserved: Map<string, number>; active: Set<string>; recent: Map<string, number[]>; queue: Promise<unknown> };
const memory: Memory = ((globalThis as Record<symbol, unknown>)[globalKey] as Memory | undefined) ?? { reserved: new Map(), active: new Set(), recent: new Map(), queue: Promise.resolve() };
(globalThis as Record<symbol, unknown>)[globalKey] = memory;

const num = (name: string, fallback: number) => { const raw = process.env[name]; const value = raw === undefined || raw.trim() === "" ? fallback : Number(raw); return (Number.isFinite(value) || value === Infinity) && value >= 0 ? value : fallback; };
// QA_SPEND_CAP_USD: QA 테스트 환경 전용 상한. 있으면 하루·월 상한을 이 값 아래로 묶는다.
const qaCap = () => num("QA_SPEND_CAP_USD", Infinity);
export const caps = () => ({ dayUsd: Math.min(num("WEB_AI_SPEND_CAP_DAY_USD", 20), qaCap()), monthUsd: Math.min(num("WEB_AI_SPEND_CAP_MONTH_USD", 500), qaCap()), turnsPer10Min: num("WEB_AI_TURNS_PER_10MIN", 12) });
const dayKey = (now = new Date()) => now.toISOString().slice(0, 10);
const monthKey = (now = new Date()) => now.toISOString().slice(0, 7);
const round = (usd: number) => Math.round(usd * 1_000_000) / 1_000_000;

function file() {
  if (process.env.FORGE_TEST_SPEND_FILE && process.env.NODE_ENV === "test") return process.env.FORGE_TEST_SPEND_FILE;
  const cwd = process.cwd();
  const workspace = path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd;
  return path.join(workspace, ".data", "web-ai-spend.json");
}
const empty = (): Ledger => ({ version: 1, days: {}, months: {}, turns: {}, alerts: [] });

async function read(): Promise<Ledger> {
  if (usingPostgres()) {
    const { rows } = await (await db()).query("SELECT data FROM forge_meta WHERE id = $1", [ROW_ID]);
    return rows[0]?.data ? { ...empty(), ...(rows[0].data as Ledger) } : empty();
  }
  try { return { ...empty(), ...(JSON.parse(await readFile(/* turbopackIgnore: true */ file(), "utf8")) as Ledger) }; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return empty(); throw error; }
}

async function write(ledger: Ledger) {
  if (usingPostgres()) {
    await (await db()).query("INSERT INTO forge_meta (id, data, updated_at) VALUES ($1, $2, now()) ON CONFLICT (id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [ROW_ID, JSON.stringify(ledger)]);
    return;
  }
  const target = file();
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(ledger, null, 2), "utf8");
  await rename(temporary, target);
}

function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = memory.queue.then(operation, operation);
  memory.queue = next.then(() => undefined, () => undefined);
  return next;
}

const heldTotal = (ledger: Ledger) => Object.values(ledger.holds ?? {}).reduce((a, hold) => a + hold.usd, 0);
/** 돌고 있는 턴들이 보통 쓸 금액의 합(이미 그보다 더 썼으면 쓴 금액) */
const heldExpected = (ledger: Ledger) => Object.values(ledger.holds ?? {}).reduce((a, hold) => a + Math.min(hold.usd, Math.max(hold.expectUsd ?? hold.usd, hold.spentUsd)), 0);
/** 자리가 날 때까지의 어림(초): 돌고 있는 턴 가운데 가장 먼저 끝날 것의 남은 시간 */
function freeInSec(ledger: Ledger, now: Date): number {
  const left = Object.values(ledger.holds ?? {}).map((hold) => Date.parse(hold.at) / 1000 + (hold.expectSec ?? 120) - now.getTime() / 1000);
  return Math.round(Math.max(20, left.length ? Math.min(...left) : 20));
}
const HOLD_GRACE_MS = 60_000;
const DEFAULT_TURN_MS = 15 * 60_000;
export type HoldInfo = { /** 이 턴의 시간 상한. 이 시간의 1.5배 + 1분이 지나도 끝나지 않으면 끊긴 턴으로 본다 */ maxMs?: number; what?: string; model?: string; projectId?: string | null; /** maxUsd 가운데 공용 캐시 쓰기(운영자 몫)로 잡아 둔 금액 */ sharedMaxUsd?: number; /** 이 턴이 보통 쓰는 금액과 걸리는 시간(턴 종류의 잰 값). 없으면 maxUsd로 견준다 */ expectUsd?: number; expectSec?: number };
const alert = (ledger: Ledger, entry: Omit<SpendAlert, "at">) => { ledger.alerts = [...ledger.alerts, { at: new Date().toISOString(), ...entry }].slice(-MAX_ALERTS); };

export class SpendDenied extends Error {
  constructor(public code: "spend_cap" | "spend_wait" | "rate_limited" | "busy", message: string, /** spend_wait: 지금 돌고 있는 턴 수 */ public ahead = 0, /** spend_wait: 자리가 날 때까지의 어림(초) */ public waitSec = 0) { super(message); }
}

/**
 * 턴을 시작해도 되는지 보고, 된다면 maxUsd만큼 잡아 둔다. 끝나면 꼭 settle(ticket, 실제 비용)을 부른다.
 * 막히면 SpendDenied. 전체 상한에 닿으면 운영자가 볼 기록을 남긴다.
 */
export function reserve(userId: string, maxUsd: number, now = new Date(), info: HoldInfo = {}): Promise<string> {
  return serialized(async () => {
    if (memory.active.has(userId)) throw new SpendDenied("busy", "앞서 보낸 말에 답하는 중이에요. 답이 끝나면 다시 보내 주세요.");
    const limit = caps();
    const window = (memory.recent.get(userId) ?? []).filter((t) => now.getTime() - t < 10 * 60_000);
    if (window.length >= limit.turnsPer10Min) {
      memory.recent.set(userId, window);
      throw new SpendDenied("rate_limited", "짧은 시간에 말을 많이 보냈어요. 몇 분 쉬었다가 다시 보내 주세요.");
    }
    const ledger = await read();
    const day = ledger.days[dayKey(now)] ?? 0;
    const month = ledger.months[monthKey(now)] ?? 0;
    const held = heldTotal(ledger);
    // 혼자서도 상한을 넘는 턴은 막는다(가장 큰 금액으로 본다).
    const overDay = day + maxUsd > limit.dayUsd;
    const overMonth = month + maxUsd > limit.monthUsd;
    // 돌고 있는 다른 턴들 때문에만 넘는 경우: 상한을 다 쓴 것이 아니라 잠깐 자리가 없는 것이다. 보통 쓰는 금액끼리 견준다.
    // 그 턴들이 끝나면 자리가 난다. 운영자 기록에 남기지 않고, 사람에게는 앞에 몇 턴이 있는지와 언제쯤 되는지를 알린다.
    const expected = heldExpected(ledger) + Math.min(maxUsd, info.expectUsd ?? maxUsd);
    if (!overDay && !overMonth && (day + expected > limit.dayUsd || month + expected > limit.monthUsd)) {
      const ahead = Object.keys(ledger.holds ?? {}).length;
      const waitSec = freeInSec(ledger, now);
      throw new SpendDenied("spend_wait", `지금 다른 사람의 답을 만들고 있어 자리가 없어요(앞에 ${ahead}건). 약 ${Math.max(1, Math.ceil(waitSec / 60))}분 뒤에 다시 돼요.`, ahead, waitSec);
    }
    if (overDay || overMonth) {
      alert(ledger, { kind: overMonth ? "month_cap" : "day_cap", detail: `오늘 $${round(day)} · 이번 달 $${round(month)} · 진행 중 $${round(held)} · 이번 턴 최대 $${round(maxUsd)} (상한: 하루 $${limit.dayUsd}, 한 달 $${limit.monthUsd})` });
      await write(ledger);
      throw new SpendDenied("spend_cap", overMonth
        ? "이번 달에 웹 안의 AI가 쓸 수 있는 전체 분량이 다 찼어요. 다음 달 1일에 다시 열려요."
        : "오늘 달그락 AI가 쓸 수 있는 전체 분량이 다 찼어요. 내일 오전 9시에 다시 열려요.");
    }
    const ticket = `${userId}|${now.getTime()}|${Math.random().toString(36).slice(2, 8)}`;
    // 돈이 걸린 예약은 장부에 적어 둔다(서버가 다시 켜져도 남는다)
    if (maxUsd > 0) {
      ledger.holds = { ...(ledger.holds ?? {}), [ticket]: { userId, usd: round(maxUsd), spentUsd: 0, at: now.toISOString(), until: new Date(now.getTime() + (info.maxMs ?? DEFAULT_TURN_MS) * 1.5 + HOLD_GRACE_MS).toISOString(), ...(info.sharedMaxUsd ? { sharedMaxUsd: round(info.sharedMaxUsd) } : {}), ...(info.expectUsd ? { expectUsd: round(Math.min(maxUsd, info.expectUsd)) } : {}), ...(info.expectSec ? { expectSec: Math.round(info.expectSec) } : {}), ...(info.what ? { what: info.what } : {}), ...(info.model ? { model: info.model } : {}), ...(info.projectId ? { projectId: info.projectId } : {}) } };
      await write(ledger);
    }
    memory.reserved.set(ticket, maxUsd);
    memory.active.add(userId);
    memory.recent.set(userId, [...window, now.getTime()]);
    return ticket;
  });
}

/** 턴이 도는 중에 지금까지 쓴 금액을 예약에 적어 둔다(모델을 부를 때마다). 서버가 꺼져도 이 값은 남는다 */
export function noteSpent(ticket: string, spentUsd: number, sharedUsd = 0): Promise<void> {
  return serialized(async () => {
    if (!memory.reserved.has(ticket) || !(spentUsd > 0 || sharedUsd > 0)) return;
    const ledger = await read();
    const hold = ledger.holds?.[ticket];
    if (!hold || (hold.spentUsd >= spentUsd && (hold.sharedUsd ?? 0) >= sharedUsd)) return;
    hold.spentUsd = round(Math.max(hold.spentUsd, spentUsd));
    if (sharedUsd > 0) hold.sharedUsd = round(Math.max(hold.sharedUsd ?? 0, sharedUsd));
    await write(ledger);
  });
}

/** usd: 사용자 몫. sharedUsd: 공용 캐시 쓰기의 운영자 몫. 하루·한 달 지출에는 둘을 합친 실제 금액이 들어간다 */
function addSpend(ledger: Ledger, usd: number, now: Date, sharedUsd = 0, turn = true, absorbedUsd = 0) {
  const total = usd + Math.max(0, sharedUsd) + Math.max(0, absorbedUsd);
  // 답 없이 끝난 턴의 비용: 사람에게 받지 않고 운영자가 낸다. 하루·한 달 지출에 들어가고 따로도 센다.
  if (absorbedUsd > 0) {
    ledger.absorbed = { ...(ledger.absorbed ?? {}), [dayKey(now)]: round((ledger.absorbed?.[dayKey(now)] ?? 0) + absorbedUsd) };
    ledger.absorbedMonths = { ...(ledger.absorbedMonths ?? {}), [monthKey(now)]: round((ledger.absorbedMonths?.[monthKey(now)] ?? 0) + absorbedUsd) };
  }
  ledger.days[dayKey(now)] = round((ledger.days[dayKey(now)] ?? 0) + total);
  ledger.months[monthKey(now)] = round((ledger.months[monthKey(now)] ?? 0) + total);
  if (turn) ledger.turns[dayKey(now)] = (ledger.turns[dayKey(now)] ?? 0) + 1;
  if (sharedUsd > 0) {
    ledger.shared = { ...(ledger.shared ?? {}), [dayKey(now)]: round((ledger.shared?.[dayKey(now)] ?? 0) + sharedUsd) };
    ledger.sharedMonths = { ...(ledger.sharedMonths ?? {}), [monthKey(now)]: round((ledger.sharedMonths?.[monthKey(now)] ?? 0) + sharedUsd) };
  }
  // 날짜별 기록은 90일만 남긴다
  for (const key of Object.keys(ledger.days).sort().slice(0, -90)) { delete ledger.days[key]; delete ledger.turns[key]; if (ledger.shared) delete ledger.shared[key]; }
}

/**
 * 턴 없이 든 운영자 비용(공용 캐시를 데워 두는 호출)을 장부에 적는다. 하루·한 달 지출과 공용 캐시 쓰기에 들어가고 턴 수는 늘지 않는다.
 * 상한에 닿아 있으면 적지 않고 false를 돌려준다(부르는 쪽이 호출을 하지 않는다): ask가 true면 묻기만 한다.
 */
export function recordShared(usd: number, now = new Date(), ask = false): Promise<boolean> {
  return serialized(async () => {
    const ledger = await read();
    const limit = caps();
    const held = heldTotal(ledger);
    // 묻기만 할 때는 이미 상한에 닿아 있는지를 본다(같으면 닿은 것)
    const over = (spent: number, cap: number) => ask && !(usd > 0) ? spent + held >= cap : spent + held + usd > cap;
    if (over(ledger.days[dayKey(now)] ?? 0, limit.dayUsd) || over(ledger.months[monthKey(now)] ?? 0, limit.monthUsd)) return false;
    if (ask || !(usd > 0)) return true;
    addSpend(ledger, 0, now, usd, false);
    await write(ledger);
    return true;
  });
}

/** actualUsd: 사용자의 잔액에서 뺀 금액. sharedUsd: 이 턴에 든 공용 캐시 쓰기의 운영자 몫 */
export function settle(ticket: string, actualUsd: number, now = new Date(), sharedUsd = 0, /** 답 없이 끝나 사람에게 받지 않은 금액(운영자 몫) */ absorbedUsd = 0, /** 끝까지 간 턴이면 그 종류와 걸린 시간: 어림의 표본으로 남긴다 */ sample?: { kind: TurnKind; sec: number; /** design: 여러 번 눌러 끝낸 설계의 전체 금액·시간·누른 횟수. 있으면 design 표본은 이 값으로 남고, 이 턴만의 값은 resume 표본으로 남는다 */ whole?: { usd: number; sec: number; parts: number } }): Promise<void> {
  return serialized(async () => {
    if (!memory.reserved.has(ticket)) return;
    const held = memory.reserved.get(ticket) ?? 0;
    memory.reserved.delete(ticket);
    memory.active.delete(ticket.split("|")[0]);
    if (!(actualUsd > 0) && !(held > 0) && !(absorbedUsd > 0)) return;
    const ledger = await read();
    if (ledger.holds?.[ticket]) delete ledger.holds[ticket];
    if (actualUsd > 0 || sharedUsd > 0 || absorbedUsd > 0) addSpend(ledger, Math.max(0, actualUsd), now, sharedUsd, true, absorbedUsd);
    if (sample && actualUsd > 0 && sample.sec > 0) {
      const one = { usd: round(actualUsd), sharedUsd: round(Math.max(0, sharedUsd)), sec: Math.round(sample.sec), at: now.toISOString() };
      const push = (kind: TurnKind, item: TurnSample) => { ledger.stats = { ...(ledger.stats ?? {}), [kind]: [...(ledger.stats?.[kind] ?? []), item].slice(-TURN_STATS_KEEP) }; };
      const whole = sample.kind === "design" ? sample.whole : undefined;
      if (whole && whole.parts > 1) { push("resume", one); push("design", { ...one, usd: round(whole.usd), sec: Math.round(whole.sec), parts: whole.parts }); }
      else push(sample.kind, sample.kind === "design" ? { ...one, parts: 1 } : one);
      keepStats(ledger.stats);
    }
    await write(ledger);
  });
}

/**
 * 끝나지 못하고 남은 예약(턴이 도는 중에 서버가 다시 켜졌다)을 장부에서 꺼낸다.
 * 이 프로세스가 돌리고 있는 턴은 건드리지 않고, 시간이 다 지난 것만 꺼낸다(다른 서버가 돌리는 턴일 수 있으므로).
 * 그때까지 쓴 금액은 전체 지출에 더하고, 호출한 쪽이 그 사람의 잔액에서 뺀다(lib/web-ai/recover.ts).
 */
export function takeOrphans(now = new Date()): Promise<Array<SpendHold & { ticket: string }>> {
  return serialized(async () => {
    const ledger = await read();
    const gone = Object.entries(ledger.holds ?? {}).filter(([ticket, hold]) => !memory.reserved.has(ticket) && now.getTime() > Date.parse(hold.until));
    if (!gone.length) return [];
    for (const [ticket, hold] of gone) {
      delete ledger.holds![ticket];
      if (hold.spentUsd > 0 || (hold.sharedUsd ?? 0) > 0) addSpend(ledger, hold.spentUsd, now, hold.sharedUsd ?? 0);
    }
    await write(ledger);
    return gone.map(([ticket, hold]) => ({ ticket, ...hold }));
  });
}

export function recordAlert(kind: SpendAlert["kind"], detail: string): Promise<void> {
  return serialized(async () => { const ledger = await read(); alert(ledger, { kind, detail: detail.slice(0, 300) }); await write(ledger); });
}

/** 운영자 화면용 */
export async function spendSummary(now = new Date()) {
  const ledger = await serialized(read);
  return { today: round(ledger.days[dayKey(now)] ?? 0), month: round(ledger.months[monthKey(now)] ?? 0),
    /** 그 가운데 공용 캐시 쓰기(운영자 몫): 오늘과 이번 달 */
    sharedToday: round(ledger.shared?.[dayKey(now)] ?? 0), sharedMonth: round(ledger.sharedMonths?.[monthKey(now)] ?? 0), /** 답 없이 끝나 사람에게 받지 않은 금액(운영자 몫): 오늘과 이번 달 */ absorbedToday: round(ledger.absorbed?.[dayKey(now)] ?? 0), absorbedMonth: round(ledger.absorbedMonths?.[monthKey(now)] ?? 0), turnsToday: ledger.turns[dayKey(now)] ?? 0, reserved: round(heldTotal(ledger)), /** 잡아 둔 금액 가운데 공용 캐시 쓰기 몫 */ reservedShared: round(Object.values(ledger.holds ?? {}).reduce((a, hold) => a + (hold.sharedMaxUsd ?? 0), 0)), activeTurns: memory.active.size, stats: ledger.stats ?? {}, caps: caps(), alerts: ledger.alerts.slice(-20).reverse(), days: Object.entries(ledger.days).sort().slice(-14).map(([day, usd]) => ({ day, usd, turns: ledger.turns[day] ?? 0, sharedUsd: ledger.shared?.[day] ?? 0 })) };
}

export function resetSpendMemory() { keepStats({}); memory.reserved.clear(); memory.active.clear(); memory.recent.clear(); }
