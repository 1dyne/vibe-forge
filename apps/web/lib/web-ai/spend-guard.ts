import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, usingPostgres } from "../row-store";

// 운영자가 감수하는 웹 안의 AI 전체 지출의 상한과, 계정당 속도 제한.
//
// - 하루 상한(WEB_AI_SPEND_CAP_DAY_USD, 기본 20달러)과 한 달 상한(WEB_AI_SPEND_CAP_MONTH_USD, 기본 500달러:
//   가입 상한 500명 × 시작 한도 1달러). 턴을 시작하기 전에 "이 턴이 쓸 수 있는 최대"를 잡아 두고(예약),
//   끝나면 실제 비용으로 바꾼다. 예약까지 더해 상한을 넘으면 새 턴을 막고 운영자가 볼 기록을 남긴다.
// - 계정당: 한 번에 한 턴, 10분에 WEB_AI_TURNS_PER_10MIN턴(기본 12).
//
// 쓴 금액은 파일(.data/web-ai-spend.json)이나, FORGE_STORE=postgres면 forge_meta의 한 행에 둔다.
// 예약은 장부에도 적는다(holds). 턴이 도는 중에 서버가 다시 켜져도 예약이 남아 있어서,
// 그 턴이 그때까지 쓴 금액(모델을 부를 때마다 적어 둔 값)을 나중에 장부와 그 사람의 잔액에서 뺄 수 있다(takeOrphans, lib/web-ai/recover.ts).
// "한 번에 한 턴"과 10분 창은 메모리에만 있다(서버 한 대 구조, helper-relay와 같다).

export type SpendAlert = { at: string; kind: "day_cap" | "month_cap" | "price_unknown" | "model_error"; detail: string };
/** 진행 중인 턴의 예약. usd는 이 턴이 쓸 수 있는 최대, spentUsd는 지금까지 실제로 쓴 금액, until이 지나면 끊긴 턴으로 본다 */
export type SpendHold = { userId: string; usd: number; spentUsd: number; at: string; until: string; what?: string; model?: string; projectId?: string | null };
type Ledger = { version: 1; days: Record<string, number>; months: Record<string, number>; turns: Record<string, number>; alerts: SpendAlert[]; holds?: Record<string, SpendHold> };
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
const HOLD_GRACE_MS = 60_000;
const DEFAULT_TURN_MS = 15 * 60_000;
export type HoldInfo = { /** 이 턴의 시간 상한. 이 시간의 1.5배 + 1분이 지나도 끝나지 않으면 끊긴 턴으로 본다 */ maxMs?: number; what?: string; model?: string; projectId?: string | null };
const alert = (ledger: Ledger, entry: Omit<SpendAlert, "at">) => { ledger.alerts = [...ledger.alerts, { at: new Date().toISOString(), ...entry }].slice(-MAX_ALERTS); };

export class SpendDenied extends Error {
  constructor(public code: "spend_cap" | "rate_limited" | "busy", message: string) { super(message); }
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
    const overDay = day + held + maxUsd > limit.dayUsd;
    const overMonth = month + held + maxUsd > limit.monthUsd;
    if (overDay || overMonth) {
      alert(ledger, { kind: overMonth ? "month_cap" : "day_cap", detail: `오늘 $${round(day)} · 이번 달 $${round(month)} · 진행 중 $${round(held)} · 이번 턴 최대 $${round(maxUsd)} (상한: 하루 $${limit.dayUsd}, 한 달 $${limit.monthUsd})` });
      await write(ledger);
      throw new SpendDenied("spend_cap", overMonth
        ? "이번 달에 웹 안의 AI가 쓸 수 있는 전체 분량이 다 찼어요. 다음 달 1일에 다시 열려요."
        : "오늘 웹 안의 AI가 쓸 수 있는 전체 분량이 다 찼어요. 내일 다시 열려요.");
    }
    const ticket = `${userId}|${now.getTime()}|${Math.random().toString(36).slice(2, 8)}`;
    // 돈이 걸린 예약은 장부에 적어 둔다(서버가 다시 켜져도 남는다)
    if (maxUsd > 0) {
      ledger.holds = { ...(ledger.holds ?? {}), [ticket]: { userId, usd: round(maxUsd), spentUsd: 0, at: now.toISOString(), until: new Date(now.getTime() + (info.maxMs ?? DEFAULT_TURN_MS) * 1.5 + HOLD_GRACE_MS).toISOString(), ...(info.what ? { what: info.what } : {}), ...(info.model ? { model: info.model } : {}), ...(info.projectId ? { projectId: info.projectId } : {}) } };
      await write(ledger);
    }
    memory.reserved.set(ticket, maxUsd);
    memory.active.add(userId);
    memory.recent.set(userId, [...window, now.getTime()]);
    return ticket;
  });
}

/** 턴이 도는 중에 지금까지 쓴 금액을 예약에 적어 둔다(모델을 부를 때마다). 서버가 꺼져도 이 값은 남는다 */
export function noteSpent(ticket: string, spentUsd: number): Promise<void> {
  return serialized(async () => {
    if (!memory.reserved.has(ticket) || !(spentUsd > 0)) return;
    const ledger = await read();
    const hold = ledger.holds?.[ticket];
    if (!hold || hold.spentUsd >= spentUsd) return;
    hold.spentUsd = round(spentUsd);
    await write(ledger);
  });
}

function addSpend(ledger: Ledger, usd: number, now: Date) {
  ledger.days[dayKey(now)] = round((ledger.days[dayKey(now)] ?? 0) + usd);
  ledger.months[monthKey(now)] = round((ledger.months[monthKey(now)] ?? 0) + usd);
  ledger.turns[dayKey(now)] = (ledger.turns[dayKey(now)] ?? 0) + 1;
  // 날짜별 기록은 90일만 남긴다
  for (const key of Object.keys(ledger.days).sort().slice(0, -90)) { delete ledger.days[key]; delete ledger.turns[key]; }
}

export function settle(ticket: string, actualUsd: number, now = new Date()): Promise<void> {
  return serialized(async () => {
    if (!memory.reserved.has(ticket)) return;
    const held = memory.reserved.get(ticket) ?? 0;
    memory.reserved.delete(ticket);
    memory.active.delete(ticket.split("|")[0]);
    if (!(actualUsd > 0) && !(held > 0)) return;
    const ledger = await read();
    if (ledger.holds?.[ticket]) delete ledger.holds[ticket];
    if (actualUsd > 0) addSpend(ledger, actualUsd, now);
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
      if (hold.spentUsd > 0) addSpend(ledger, hold.spentUsd, now);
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
  return { today: round(ledger.days[dayKey(now)] ?? 0), month: round(ledger.months[monthKey(now)] ?? 0), turnsToday: ledger.turns[dayKey(now)] ?? 0, reserved: round(heldTotal(ledger)), activeTurns: memory.active.size, caps: caps(), alerts: ledger.alerts.slice(-20).reverse(), days: Object.entries(ledger.days).sort().slice(-14).map(([day, usd]) => ({ day, usd, turns: ledger.turns[day] ?? 0 })) };
}

export function resetSpendMemory() { memory.reserved.clear(); memory.active.clear(); memory.recent.clear(); }
