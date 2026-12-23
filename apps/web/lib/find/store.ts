import { randomBytes } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import pg from "pg";
import type { FireCard, Rarity } from "./card";

// 도깨비불 결과 · 대기열 · 이벤트 저장소.
// DATABASE_URL_WEB 또는 DATABASE_URL이 있으면 Postgres(Railway), 없으면 .data/find.json (로컬·테스트).

export type FireRecord = {
  id: string;
  idea: string;
  sentence: string;
  picked: string[];
  labels: string[];
  peak: number;
  color: string;
  reactKind: string;
  name: string;
  matches: Array<{ id: string; match: number }>;
  comboKey: string;
  card: FireCard | null;
  /** 공개 닉네임 (욕설 필터를 거친 값, 없으면 "이름 없는 도깨비") */
  nickname: string;
  /** 이 불이 사는 대장간 */
  forgeId?: string | null;
  createdAt: string;
};

export type WaitlistRecord = {
  id: string;
  email: string;
  fireId: string | null;
  idea: string | null;
  sentence: string | null;
  picked: string[];
  peakFire: number | null;
  fireColor: string | null;
  referralCode: string;
  referredBy: string | null;
  consentedAt: string;
  marketingConsent: boolean;
  couponSentAt: string | null;
  /** 메일 그만 받기를 누른 때. 그 뒤로는 어떤 안내 메일도 보내지 않는다 */
  unsubscribedAt?: string | null;
  createdAt: string;
};

export type EventRecord = { name: string; session: string | null; props: Record<string, unknown>; createdAt: string };

export type Standing = { code: string; position: number; total: number; referrals: number; fuel: number; alreadyJoined: boolean; fireName: string | null };

// 친구 1명(메밀묵 한 그릇)마다 앞당기는 칸 수
export const REFERRAL_BOOST = Number(process.env.FIND_REFERRAL_BOOST ?? 3);

export function newId(bytes = 6) {
  return randomBytes(bytes).toString("base64url").replace(/[-_]/g, "x");
}
function newCode(taken: Set<string>) {
  for (;;) {
    const code = randomBytes(6).toString("base64url").replace(/[^A-Za-z0-9]/g, "").slice(0, 6).toUpperCase();
    if (code.length === 6 && !taken.has(code)) return code;
  }
}

// 내 대장간이 받은 장작 1개마다 앞당기는 칸 수 (메밀묵 추천과 함께 적용)
export const FUEL_BOOST = Number(process.env.FIND_FUEL_BOOST ?? 1);

function rank(entries: Array<{ id: string; referralCode: string; referredBy: string | null; fireId?: string | null }>, id: string, fuelByFire: Map<string, number> = new Map()) {
  const referrals = new Map<string, number>();
  for (const e of entries) if (e.referredBy) referrals.set(e.referredBy, (referrals.get(e.referredBy) ?? 0) + 1);
  const ordered = entries
    .map((e, index) => ({ e, index, key: index - REFERRAL_BOOST * (referrals.get(e.referralCode) ?? 0) - FUEL_BOOST * (e.fireId ? fuelByFire.get(e.fireId) ?? 0 : 0) }))
    .sort((a, b) => a.key - b.key || a.index - b.index);
  const me = entries.find((e) => e.id === id)!;
  return { position: ordered.findIndex((r) => r.e.id === id) + 1, referrals: referrals.get(me.referralCode) ?? 0 };
}

interface Backend {
  saveFire(fire: FireRecord): Promise<void>;
  /** 지금까지 쌓인 도깨비불 중 같은 조합 수와 화력이 더 센 불의 수 (등급 계산용) */
  rarity(comboKey: string, peak: number): Promise<Rarity>;
  getFire(id: string): Promise<FireRecord | null>;
  join(input: Omit<WaitlistRecord, "id" | "referralCode" | "couponSentAt" | "unsubscribedAt" | "createdAt" | "consentedAt">): Promise<{ record: WaitlistRecord; alreadyJoined: boolean }>;
  allWaitlist(): Promise<WaitlistRecord[]>;
  markCoupon(id: string, sent: boolean): Promise<void>;
  /** 대기 신청 한 건과 그 사람이 만든 도깨비불을 지운다(삭제 요청·테스트 정리). */
  removeEntry(id: string): Promise<boolean>;
  /** 메일 그만 받기: 명단에는 남기고 메일만 끊는다. 다시 신청하면 풀린다. */
  unsubscribe(id: string): Promise<boolean>;
  clearEvents(): Promise<number>;
  event(e: EventRecord): Promise<void>;
  eventCounts(): Promise<Record<string, number>>;
}

// ── JSON 파일 ────────────────────────────────────────────
export type FileData = { version: 1; fires: FireRecord[]; waitlist: WaitlistRecord[]; events: EventRecord[]; forges?: unknown[]; mails?: unknown[]; notices?: unknown[]; meta?: Record<string, string>; social?: Record<string, unknown[]> };
let queue: Promise<unknown> = Promise.resolve();
export function serial<T>(op: () => Promise<T>): Promise<T> {
  const next = queue.then(op, op);
  queue = next.then(() => undefined, () => undefined);
  return next;
}
function dataFile() {
  if (process.env.FIND_TEST_DATA_FILE && process.env.NODE_ENV === "test") return process.env.FIND_TEST_DATA_FILE;
  const cwd = process.cwd();
  const workspace = path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd;
  return path.join(workspace, ".data", "find.json");
}
export async function readData(): Promise<FileData> {
  try {
    return JSON.parse(await readFile(/* turbopackIgnore: true */ dataFile(), "utf8")) as FileData;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, fires: [], waitlist: [], events: [] };
    throw error;
  }
}
export async function writeData(data: FileData) {
  const file = dataFile();
  await mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.${process.pid}.tmp`;
  await writeFile(tmp, JSON.stringify(data), "utf8");
  await rename(tmp, file);
}

const fileBackend: Backend = {
  saveFire: (fire) => serial(async () => { const d = await readData(); d.fires.push(fire); await writeData(d); }),
  getFire: (id) => serial(async () => (await readData()).fires.find((f) => f.id === id) ?? null),
  rarity: (key, peak) => serial(async () => {
    const fires = (await readData()).fires;
    return { total: fires.length, sameCombo: fires.filter((f) => f.comboKey === key).length, higherPeak: fires.filter((f) => f.peak > peak).length };
  }),
  join: (input) => serial(async () => {
    const d = await readData();
    const existing = d.waitlist.find((w) => w.email === input.email);
    if (existing) {
      // 다시 신청하면 새로 한 동의를 반영한다: 그만 받기가 풀리고, 새 소식은 동의했을 때만 켜진다
      if (existing.unsubscribedAt || (input.marketingConsent && !existing.marketingConsent)) {
        if (existing.unsubscribedAt) existing.consentedAt = new Date().toISOString();
        existing.marketingConsent = input.marketingConsent; existing.unsubscribedAt = null;
        await writeData(d);
      }
      return { record: existing, alreadyJoined: true };
    }
    const codes = new Set(d.waitlist.map((w) => w.referralCode));
    const now = new Date().toISOString();
    const record: WaitlistRecord = { ...input, id: newId(8), referralCode: newCode(codes), referredBy: input.referredBy && codes.has(input.referredBy) ? input.referredBy : null, consentedAt: now, couponSentAt: null, createdAt: now };
    d.waitlist.push(record);
    await writeData(d);
    return { record, alreadyJoined: false };
  }),
  allWaitlist: () => serial(async () => (await readData()).waitlist),
  markCoupon: (id, sent) => serial(async () => { const d = await readData(); const w = d.waitlist.find((x) => x.id === id); if (w) w.couponSentAt = sent ? new Date().toISOString() : null; await writeData(d); }),
  removeEntry: (id) => serial(async () => {
    const d = await readData();
    const w = d.waitlist.find((x) => x.id === id);
    if (!w) return false;
    d.waitlist = d.waitlist.filter((x) => x.id !== id);
    if (w.fireId) d.fires = d.fires.filter((f) => f.id !== w.fireId);
    await writeData(d);
    return true;
  }),
  unsubscribe: (id) => serial(async () => {
    const d = await readData();
    const w = d.waitlist.find((x) => x.id === id);
    if (!w) return false;
    w.unsubscribedAt = new Date().toISOString(); w.marketingConsent = false;
    await writeData(d);
    return true;
  }),
  clearEvents: () => serial(async () => { const d = await readData(); const n = d.events.length; d.events = []; await writeData(d); return n; }),
  event: (e) => serial(async () => { const d = await readData(); d.events.push(e); if (d.events.length > 50000) d.events.splice(0, d.events.length - 50000); await writeData(d); }),
  eventCounts: () => serial(async () => { const counts: Record<string, number> = {}; for (const e of (await readData()).events) counts[e.name] = (counts[e.name] ?? 0) + 1; return counts; })
};

// ── Postgres ────────────────────────────────────────────
export const FIND_SCHEMA = `
CREATE TABLE IF NOT EXISTS find_fires (
  id text PRIMARY KEY, idea text NOT NULL, sentence text NOT NULL, picked jsonb NOT NULL, labels jsonb NOT NULL,
  peak integer NOT NULL, color text NOT NULL, react_kind text NOT NULL, name text NOT NULL, matches jsonb NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE IF NOT EXISTS find_waitlist (
  seq bigserial UNIQUE, id text PRIMARY KEY, email text NOT NULL UNIQUE, fire_id text REFERENCES find_fires(id) ON DELETE SET NULL,
  idea text, sentence text, picked jsonb NOT NULL DEFAULT '[]', peak_fire integer, fire_color text,
  referral_code text NOT NULL UNIQUE, referred_by text, consented_at timestamptz NOT NULL, marketing_consent boolean NOT NULL DEFAULT false,
  coupon_sent_at timestamptz, created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE find_waitlist ADD COLUMN IF NOT EXISTS unsubscribed_at timestamptz;
CREATE TABLE IF NOT EXISTS find_events (
  id bigserial PRIMARY KEY, name text NOT NULL, session text, props jsonb NOT NULL DEFAULT '{}', created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS find_events_name ON find_events(name);
ALTER TABLE find_fires ADD COLUMN IF NOT EXISTS combo_key text;
ALTER TABLE find_fires ADD COLUMN IF NOT EXISTS card jsonb;
ALTER TABLE find_fires ADD COLUMN IF NOT EXISTS nickname text;
ALTER TABLE find_fires ADD COLUMN IF NOT EXISTS forge_id text;
CREATE INDEX IF NOT EXISTS find_fires_forge ON find_fires(forge_id);
CREATE TABLE IF NOT EXISTS find_forges (
  id text PRIMARY KEY, owner_hash text NOT NULL UNIQUE, nickname text NOT NULL, theme text NOT NULL, alley_seq integer NOT NULL, plot_no integer NOT NULL,
  visibility text NOT NULL DEFAULT 'public', created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (theme, alley_seq, plot_no)
);
ALTER TABLE find_forges ADD COLUMN IF NOT EXISTS last_seen timestamptz;
ALTER TABLE find_forges ADD COLUMN IF NOT EXISTS decor jsonb NOT NULL DEFAULT '{}';
CREATE TABLE IF NOT EXISTS find_mail (
  id text PRIMARY KEY, forge_id text, kind text NOT NULL, body text NOT NULL, context jsonb NOT NULL DEFAULT '{}', status text NOT NULL DEFAULT 'new', reply text,
  reply_seen boolean NOT NULL DEFAULT false, notion_page_id text, notion_synced boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS find_mail_forge ON find_mail(forge_id);
CREATE TABLE IF NOT EXISTS find_notices (id bigserial PRIMARY KEY, title text NOT NULL, body text NOT NULL, kind text NOT NULL DEFAULT 'update', published_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS find_meta (key text PRIMARY KEY, value text NOT NULL);
CREATE TABLE IF NOT EXISTS find_fuel (from_forge text NOT NULL, to_forge text NOT NULL, day date NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (from_forge, to_forge, day));
CREATE INDEX IF NOT EXISTS find_fuel_to ON find_fuel(to_forge);
CREATE TABLE IF NOT EXISTS find_want (from_forge text NOT NULL, to_forge text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (from_forge, to_forge));
CREATE TABLE IF NOT EXISTS find_note (id bigserial PRIMARY KEY, from_forge text NOT NULL, to_forge text NOT NULL, phrase text NOT NULL, day date NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), UNIQUE (from_forge, to_forge, day));
CREATE INDEX IF NOT EXISTS find_note_to ON find_note(to_forge);
CREATE TABLE IF NOT EXISTS find_neighbor (follower text NOT NULL, followee text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (follower, followee));
CREATE TABLE IF NOT EXISTS find_dex (owner_forge text NOT NULL, fire_id text NOT NULL, first_seen_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (owner_forge, fire_id));
CREATE TABLE IF NOT EXISTS find_visit (id bigserial PRIMARY KEY, visitor_forge text, host_forge text NOT NULL, at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS find_visit_host ON find_visit(host_forge, at);
CREATE TABLE IF NOT EXISTS find_plan (id bigserial PRIMARY KEY, title text NOT NULL, description text NOT NULL DEFAULT '', status text NOT NULL DEFAULT 'voting', created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS find_plan_vote (plan_id bigint NOT NULL, forge_id text NOT NULL, fuel integer NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (plan_id, forge_id));
CREATE TABLE IF NOT EXISTS find_memo (id text PRIMARY KEY, forge_id text NOT NULL, fire_id text NOT NULL, body text NOT NULL, url text, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS find_memo_forge ON find_memo(forge_id, fire_id);
CREATE TABLE IF NOT EXISTS find_question (forge_id text NOT NULL, day text NOT NULL, fire_id text NOT NULL, chip_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (forge_id, day));
CREATE TABLE IF NOT EXISTS find_giwa (forge_id text PRIMARY KEY, wish text NOT NULL, hidden boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE IF NOT EXISTS find_lantern (id text PRIMARY KEY, forge_id text NOT NULL, fire_id text, target text NOT NULL, wish text NOT NULL, hide_target boolean NOT NULL DEFAULT false, private boolean NOT NULL DEFAULT false, share_card boolean NOT NULL DEFAULT false, group_key text NOT NULL, status text NOT NULL DEFAULT 'lit', created_at timestamptz NOT NULL DEFAULT now(), done_at timestamptz);
CREATE INDEX IF NOT EXISTS find_lantern_group ON find_lantern(group_key);
CREATE INDEX IF NOT EXISTS find_lantern_forge ON find_lantern(forge_id);
CREATE TABLE IF NOT EXISTS find_lantern_maker (lantern_id text NOT NULL, forge_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (lantern_id, forge_id));
CREATE TABLE IF NOT EXISTS find_lantern_cheer (lantern_id text NOT NULL, forge_id text NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (lantern_id, forge_id));
CREATE TABLE IF NOT EXISTS find_report (id bigserial PRIMARY KEY, forge_id text NOT NULL, reporter text, reason text NOT NULL, resolved boolean NOT NULL DEFAULT false, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS find_fires_combo ON find_fires(combo_key);
`;

let pool: pg.Pool | null = null;
let ready: Promise<void> | null = null;
export function databaseUrl() {
  return process.env.DATABASE_URL_WEB?.trim() || process.env.DATABASE_URL?.trim() || "";
}
export async function db() {
  pool ??= new pg.Pool({ connectionString: databaseUrl(), max: 5, ssl: /sslmode=require/.test(databaseUrl()) ? { rejectUnauthorized: false } : undefined });
  ready ??= pool.query(FIND_SCHEMA).then(() => undefined).catch((error) => { ready = null; throw error; });
  await ready;
  return pool;
}

export const rowToFire = (r: Record<string, unknown>): FireRecord => ({ id: r.id as string, idea: r.idea as string, sentence: r.sentence as string, picked: r.picked as string[], labels: r.labels as string[], peak: r.peak as number, color: r.color as string, reactKind: r.react_kind as string, name: r.name as string, matches: r.matches as FireRecord["matches"], comboKey: (r.combo_key as string) ?? "", card: (r.card as FireCard) ?? null, nickname: (r.nickname as string) ?? "이름 없는 도깨비", forgeId: (r.forge_id as string) ?? null, createdAt: new Date(r.created_at as string).toISOString() });
const rowToWait = (r: Record<string, unknown>): WaitlistRecord => ({ id: r.id as string, email: r.email as string, fireId: (r.fire_id as string) ?? null, idea: (r.idea as string) ?? null, sentence: (r.sentence as string) ?? null, picked: (r.picked as string[]) ?? [], peakFire: (r.peak_fire as number) ?? null, fireColor: (r.fire_color as string) ?? null, referralCode: r.referral_code as string, referredBy: (r.referred_by as string) ?? null, consentedAt: new Date(r.consented_at as string).toISOString(), marketingConsent: Boolean(r.marketing_consent), unsubscribedAt: r.unsubscribed_at ? new Date(r.unsubscribed_at as string).toISOString() : null, couponSentAt: r.coupon_sent_at ? new Date(r.coupon_sent_at as string).toISOString() : null, createdAt: new Date(r.created_at as string).toISOString() });

const pgBackend: Backend = {
  async saveFire(f) {
    await (await db()).query("INSERT INTO find_fires (id, idea, sentence, picked, labels, peak, color, react_kind, name, matches, combo_key, card, nickname, forge_id, created_at) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)", [f.id, f.idea, f.sentence, JSON.stringify(f.picked), JSON.stringify(f.labels), f.peak, f.color, f.reactKind, f.name, JSON.stringify(f.matches), f.comboKey, f.card ? JSON.stringify(f.card) : null, f.nickname, f.forgeId ?? null, f.createdAt]);
  },
  async rarity(key, peak) {
    const { rows } = await (await db()).query("SELECT count(*)::int AS total, count(*) FILTER (WHERE combo_key = $1)::int AS same, count(*) FILTER (WHERE peak > $2)::int AS higher FROM find_fires", [key, peak]);
    return { total: rows[0].total, sameCombo: rows[0].same, higherPeak: rows[0].higher };
  },
  async getFire(id) {
    const { rows } = await (await db()).query("SELECT * FROM find_fires WHERE id = $1", [id]);
    return rows[0] ? rowToFire(rows[0]) : null;
  },
  async join(input) {
    const client = await (await db()).connect();
    try {
      await client.query("BEGIN");
      await client.query("SELECT pg_advisory_xact_lock(hashtext('find_waitlist'))");
      const existing = await client.query("SELECT * FROM find_waitlist WHERE email = $1", [input.email]);
      if (existing.rows[0]) {
        const updated = await client.query("UPDATE find_waitlist SET consented_at = CASE WHEN unsubscribed_at IS NULL THEN consented_at ELSE now() END, marketing_consent = $2, unsubscribed_at = NULL WHERE email = $1 AND (unsubscribed_at IS NOT NULL OR ($2 AND NOT marketing_consent)) RETURNING *", [input.email, input.marketingConsent]);
        await client.query("COMMIT");
        return { record: rowToWait(updated.rows[0] ?? existing.rows[0]), alreadyJoined: true };
      }
      const taken = new Set((await client.query("SELECT referral_code FROM find_waitlist")).rows.map((r) => r.referral_code as string));
      const referredBy = input.referredBy && taken.has(input.referredBy) ? input.referredBy : null;
      const { rows } = await client.query(
        "INSERT INTO find_waitlist (id, email, fire_id, idea, sentence, picked, peak_fire, fire_color, referral_code, referred_by, consented_at, marketing_consent) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,now(),$11) RETURNING *",
        [newId(8), input.email, input.fireId, input.idea, input.sentence, JSON.stringify(input.picked), input.peakFire, input.fireColor, newCode(taken), referredBy, input.marketingConsent]
      );
      await client.query("COMMIT");
      return { record: rowToWait(rows[0]), alreadyJoined: false };
    } catch (error) {
      await client.query("ROLLBACK").catch(() => undefined);
      throw error;
    } finally {
      client.release();
    }
  },
  async allWaitlist() {
    return (await (await db()).query("SELECT * FROM find_waitlist ORDER BY seq")).rows.map(rowToWait);
  },
  async markCoupon(id, sent) {
    await (await db()).query("UPDATE find_waitlist SET coupon_sent_at = $2 WHERE id = $1", [id, sent ? new Date() : null]);
  },
  async removeEntry(id) {
    const pool = await db();
    const { rows } = await pool.query("DELETE FROM find_waitlist WHERE id = $1 RETURNING fire_id", [id]);
    if (!rows[0]) return false;
    if (rows[0].fire_id) await pool.query("DELETE FROM find_fires WHERE id = $1", [rows[0].fire_id]);
    return true;
  },
  async unsubscribe(id) {
    return ((await (await db()).query("UPDATE find_waitlist SET unsubscribed_at = now(), marketing_consent = false WHERE id = $1", [id])).rowCount ?? 0) > 0;
  },
  async clearEvents() {
    return (await (await db()).query("DELETE FROM find_events")).rowCount ?? 0;
  },
  async event(e) {
    await (await db()).query("INSERT INTO find_events (name, session, props, created_at) VALUES ($1,$2,$3,$4)", [e.name, e.session, JSON.stringify(e.props), e.createdAt]);
  },
  async eventCounts() {
    const { rows } = await (await db()).query("SELECT name, count(*)::int AS n FROM find_events GROUP BY name");
    return Object.fromEntries(rows.map((r) => [r.name, r.n]));
  }
};

export function backend(): Backend {
  return databaseUrl() ? pgBackend : fileBackend;
}
export function storageKind(): "postgres" | "file" {
  return databaseUrl() ? "postgres" : "file";
}

export const saveFire = (fire: FireRecord) => backend().saveFire(fire);
export const fireRarity = (comboKey: string, peak: number) => backend().rarity(comboKey, peak);
export const getFire = (id: string) => (/^[A-Za-z0-9]{4,16}$/.test(id) ? backend().getFire(id) : Promise.resolve(null));
export const recordEvent = (e: EventRecord) => backend().event(e);
export const eventCounts = () => backend().eventCounts();
/** 운영 화면용: 최근 이벤트 몇 개 (이름으로) — 실제 폰 성능(world_fps) 확인 */
export async function recentEvents(name: string, limit = 40): Promise<EventRecord[]> {
  if (storageKind() === "postgres") return (await (await db()).query("SELECT name, session, props, created_at FROM find_events WHERE name = $1 ORDER BY created_at DESC LIMIT $2", [name, limit])).rows.map((r) => ({ name: r.name, session: r.session, props: r.props ?? {}, createdAt: new Date(r.created_at).toISOString() }));
  return serial(async () => (await readData()).events.filter((e) => e.name === name).slice(-limit).reverse());
}
/** 운영 화면용: 두 입구(설명 먼저 / 온보딩 먼저)의 단계별 세션 수 */
export async function entryFunnel() {
  const { FUNNEL_EVENT_NAMES, entryFunnelFrom, fromRows } = await import("./entry-funnel");
  if (storageKind() === "postgres") {
    const pool = await db();
    const { rows } = await pool.query("SELECT name, props->>'entry' AS entry, count(DISTINCT session)::int AS sessions FROM find_events WHERE name = ANY($1) GROUP BY 1, 2", [FUNNEL_EVENT_NAMES]);
    const apps = await pool.query("SELECT props->>'app' AS app, count(DISTINCT session)::int AS sessions FROM find_events WHERE name = 'join_inapp' GROUP BY 1");
    return fromRows(rows, apps.rows);
  }
  return serial(async () => entryFunnelFrom((await readData()).events));
}
export const allWaitlist = () => backend().allWaitlist();
export const markCoupon = (id: string, sent: boolean) => backend().markCoupon(id, sent);
export const removeEntry = (id: string) => backend().removeEntry(id);
export const unsubscribe = (id: string) => backend().unsubscribe(id);
export const clearEvents = () => backend().clearEvents();

export async function joinWaitlist(input: Parameters<Backend["join"]>[0]): Promise<Standing> {
  const b = backend();
  const { record, alreadyJoined } = await b.join({ ...input, email: input.email.trim().toLowerCase() });
  const all = await b.allWaitlist();
  const { fuelByFire } = await import("./village-store");
  const fuel = await fuelByFire(all.map((e) => e.fireId).filter((x): x is string => Boolean(x)));
  const { position, referrals } = rank(all, record.id, fuel);
  const fire = record.fireId ? await b.getFire(record.fireId) : null;
  return { code: record.referralCode, position, total: all.length, referrals, fuel: record.fireId ? fuel.get(record.fireId) ?? 0 : 0, alreadyJoined, fireName: fire?.name ?? null };
}

export async function endPool() {
  await pool?.end();
  pool = null;
  ready = null;
}
