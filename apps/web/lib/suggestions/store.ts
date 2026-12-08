import { createCipheriv, createDecipheriv, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, usingPostgres } from "../row-store";
import { SUGGESTION_LIMITS, type Suggestion, type SuggestionAudience, type SuggestionKind, type SuggestionStatus } from "./types";

// 건의의 저장소.
//
// 프로젝트 기록과 달리 건의는 운영자가 읽으라고 보내는 글이다. 그래서 그 사람의 금고 열쇠로 봉인하지 않는다
// (봉인하면 운영자가 읽을 수 없다). 대신 글(제목·내용·맥락·답글)은 서버 비밀값(SESSION_SECRET)에서 만든 키로 잠가 둔다.
// 볼륨·DB·백업 파일만으로는 글이 열리지 않고, 서버 비밀값을 가진 운영자만 연다.
// 누가·언제·종류·주제·상태는 묶어서 세어야 하므로 잠그지 않는다.
// 계정을 지우면 그 사람의 건의도 함께 지운다(local-project-store.ts의 deleteOwnerData).
// 저장 자리는 다른 기록과 같다: 기본은 .data/suggestions.json, FORGE_STORE=postgres면 DB.

type Secret = { title: string; body: string; context: Record<string, string>; reply: string | null };
type Row = Omit<Suggestion, keyof Secret> & { sealed: string | null; plain: Secret | null };
type FileShape = { version: 1; rows: Row[] };

const TABLE = `CREATE TABLE IF NOT EXISTS forge_suggestions (id text PRIMARY KEY, owner_id text NOT NULL, topic text NOT NULL DEFAULT '', data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS forge_suggestions_owner ON forge_suggestions (owner_id);
CREATE UNIQUE INDEX IF NOT EXISTS forge_suggestions_once ON forge_suggestions (owner_id, topic) WHERE topic <> '';`;
let ready: Promise<void> | null = null;
async function pool() {
  const p = await db();
  ready ??= p.query(TABLE).then(() => undefined).catch((error) => { ready = null; throw error; });
  await ready;
  return p;
}
export function forgetSuggestionSchema() { ready = null; }

function file() {
  if (process.env.NODE_ENV === "test") {
    if (process.env.FORGE_TEST_SUGGESTIONS_FILE) return process.env.FORGE_TEST_SUGGESTIONS_FILE;
    if (process.env.FORGE_TEST_DATA_FILE) return path.join(path.dirname(process.env.FORGE_TEST_DATA_FILE), "suggestions.json");
  }
  const cwd = process.cwd();
  const workspace = path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd;
  return path.join(workspace, ".data", "suggestions.json");
}
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = queue.then(operation, operation);
  queue = next.then(() => undefined, () => undefined);
  return next;
}
async function readAll(): Promise<FileShape> {
  try { return JSON.parse(await readFile(/* turbopackIgnore: true */ file(), "utf8")) as FileShape; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, rows: [] }; throw error; }
}
async function writeAll(all: FileShape) {
  const target = file();
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(all), { encoding: "utf8", mode: 0o600 });
  await rename(temporary, target);
}

const key = (): Buffer | null => {
  const secret = process.env.SESSION_SECRET;
  return secret ? Buffer.from(hkdfSync("sha256", secret, "dalgeurak-suggestions-v1", "suggestions", 32)) : null;
};
function seal(secret: Secret, id: string): Pick<Row, "sealed" | "plain"> {
  const k = key();
  // 서버 비밀값이 없는 자리(로컬 개발)에서는 잠그지 못한다. 운영에서는 운영자 로그인에 꼭 필요한 값이라 늘 있다
  if (!k) return { sealed: null, plain: secret };
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", k, iv);
  cipher.setAAD(Buffer.from(`suggestion:${id}`, "utf8"));
  const body = Buffer.concat([cipher.update(JSON.stringify(secret), "utf8"), cipher.final()]);
  return { sealed: Buffer.concat([iv, cipher.getAuthTag(), body]).toString("base64url"), plain: null };
}
const UNREADABLE: Secret = { title: "(열지 못한 건의)", body: "서버 비밀값이 바뀌어 이 글을 열지 못했어요.", context: {}, reply: null };
function open(row: Row): Suggestion {
  const { sealed, plain, ...rest } = row;
  let secret: Secret = plain ?? UNREADABLE;
  const k = key();
  if (sealed && k) {
    try {
      const raw = Buffer.from(sealed, "base64url");
      const decipher = createDecipheriv("aes-256-gcm", k, raw.subarray(0, 12));
      decipher.setAAD(Buffer.from(`suggestion:${row.id}`, "utf8"));
      decipher.setAuthTag(raw.subarray(12, 28));
      secret = JSON.parse(Buffer.concat([decipher.update(raw.subarray(28)), decipher.final()]).toString("utf8")) as Secret;
    } catch { secret = UNREADABLE; }
  }
  return { ...rest, ...secret };
}
const close = (s: Suggestion): Row => {
  const { title, body, context, reply, ...rest } = s;
  return { ...rest, ...seal({ title, body, context, reply }, s.id) };
};

async function rowsOf(ownerId?: string): Promise<Row[]> {
  if (usingPostgres()) {
    const p = await pool();
    const { rows } = ownerId ? await p.query("SELECT data FROM forge_suggestions WHERE owner_id = $1", [ownerId]) : await p.query("SELECT data FROM forge_suggestions");
    return rows.map((r) => r.data as Row);
  }
  await queue;
  const all = (await readAll()).rows;
  return ownerId ? all.filter((r) => r.ownerId === ownerId) : all;
}
const newest = (a: Suggestion, b: Suggestion) => b.createdAt.localeCompare(a.createdAt);

export class SuggestionLimitError extends Error {}

export type NewSuggestion = { ownerId: string; kind: SuggestionKind; topic: string; title: string; body: string; context: Record<string, string>; audience: SuggestionAudience };

/**
 * 건의를 만든다. 주제가 있고 그 사람이 같은 주제로 이미 건의했으면 새로 만들지 않고 있던 것을 돌려준다(existing: true).
 * 한 사람이 쌓아 둘 수 있는 수를 넘으면 SuggestionLimitError.
 */
export async function createSuggestion(input: NewSuggestion): Promise<{ suggestion: Suggestion; existing: boolean }> {
  const now = new Date().toISOString();
  const fresh: Suggestion = { id: randomUUID(), ownerId: input.ownerId, createdAt: now, updatedAt: now, kind: input.kind, topic: input.topic, title: input.title, body: input.body, context: input.context, status: "open", reply: null, repliedAt: null, audience: input.audience };
  const full = `건의는 한 사람당 ${SUGGESTION_LIMITS.perOwner}개까지 보관해요. 지난 건의를 지운 뒤 다시 보내 주세요.`;
  if (usingPostgres()) {
    const p = await pool();
    const mine = (await rowsOf(input.ownerId)).map(open);
    const same = input.topic ? mine.find((s) => s.topic === input.topic) : undefined;
    if (same) return { suggestion: same, existing: true };
    if (mine.length >= SUGGESTION_LIMITS.perOwner) throw new SuggestionLimitError(full);
    // 같은 순간에 두 번 눌러도 주제마다 하나만 남는다(고유 색인)
    const done = await p.query("INSERT INTO forge_suggestions (id, owner_id, topic, data, created_at) VALUES ($1, $2, $3, $4::jsonb, $5::timestamptz) ON CONFLICT DO NOTHING", [fresh.id, fresh.ownerId, fresh.topic, JSON.stringify(close(fresh)), now]);
    if (!done.rowCount) { const again = (await rowsOf(input.ownerId)).map(open).find((s) => s.topic === input.topic); if (again) return { suggestion: again, existing: true }; }
    return { suggestion: fresh, existing: false };
  }
  return serialized(async () => {
    const all = await readAll();
    const mine = all.rows.filter((r) => r.ownerId === input.ownerId);
    const same = input.topic ? mine.find((r) => r.topic === input.topic) : undefined;
    if (same) return { suggestion: open(same), existing: true };
    if (mine.length >= SUGGESTION_LIMITS.perOwner) throw new SuggestionLimitError(full);
    all.rows.push(close(fresh));
    await writeAll(all);
    return { suggestion: fresh, existing: false };
  });
}

export async function listOwnerSuggestions(ownerId: string): Promise<Suggestion[]> {
  return (await rowsOf(ownerId)).map(open).sort(newest);
}
/** 운영자만 부른다(라우트가 운영자 로그인을 먼저 확인한다) */
export async function listAllSuggestions(): Promise<Suggestion[]> {
  return (await rowsOf()).map(open).sort(newest);
}

async function change(id: string, edit: (s: Suggestion) => void, ownerId?: string): Promise<Suggestion | null> {
  const apply = (row: Row | undefined) => {
    if (!row || (ownerId && row.ownerId !== ownerId)) return null;
    const s = open(row);
    edit(s);
    s.updatedAt = new Date().toISOString();
    return s;
  };
  if (usingPostgres()) {
    const p = await pool();
    const { rows } = await p.query("SELECT data FROM forge_suggestions WHERE id = $1", [id]);
    const s = apply(rows[0]?.data as Row | undefined);
    if (s) await p.query("UPDATE forge_suggestions SET data = $2::jsonb WHERE id = $1", [id, JSON.stringify(close(s))]);
    return s;
  }
  return serialized(async () => {
    const all = await readAll();
    const index = all.rows.findIndex((r) => r.id === id);
    const s = apply(all.rows[index]);
    if (s) { all.rows[index] = close(s); await writeAll(all); }
    return s;
  });
}

/** 운영자가 상태를 바꾸거나 답글을 단다. reply가 빈 글이면 답글을 지운다 */
export function updateSuggestion(id: string, patch: { status?: SuggestionStatus; reply?: string }): Promise<Suggestion | null> {
  return change(id, (s) => {
    if (patch.status) s.status = patch.status;
    if (patch.reply !== undefined) { s.reply = patch.reply.trim() || null; s.repliedAt = s.reply ? new Date().toISOString() : null; }
  });
}

/** 본인이 자기 건의를 지운다(거둔다). 지웠으면 true */
export async function deleteSuggestion(id: string, ownerId: string): Promise<boolean> {
  if (usingPostgres()) return ((await (await pool()).query("DELETE FROM forge_suggestions WHERE id = $1 AND owner_id = $2", [id, ownerId])).rowCount ?? 0) > 0;
  return serialized(async () => {
    const all = await readAll();
    const kept = all.rows.filter((r) => !(r.id === id && r.ownerId === ownerId));
    if (kept.length === all.rows.length) return false;
    await writeAll({ ...all, rows: kept });
    return true;
  });
}

/** 탈퇴: 그 사람의 건의를 모두 지운다. 사람이 쓴 글이라 익명으로 남기지 않는다 */
export async function deleteOwnerSuggestions(ownerId: string): Promise<number> {
  if (usingPostgres()) return (await (await pool()).query("DELETE FROM forge_suggestions WHERE owner_id = $1", [ownerId])).rowCount ?? 0;
  return serialized(async () => {
    const all = await readAll();
    const kept = all.rows.filter((r) => r.ownerId !== ownerId);
    const removed = all.rows.length - kept.length;
    if (removed) await writeAll({ ...all, rows: kept });
    return removed;
  });
}
