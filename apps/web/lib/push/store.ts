import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, usingPostgres } from "../row-store";
import type { Subscription } from "./webpush";

// 푸시 구독의 저장소. 브라우저 하나가 구독 하나다(휴대폰과 컴퓨터가 따로).
// 구독 주소와 열쇠는 그 브라우저로 알림을 보낼 수 있는 값일 뿐, 프로젝트 내용이 아니다. 그래서 금고에 넣지 않는다
// (금고는 그 사람이 로그인해 있을 때만 열리는데, 알림은 연결 앱이 일하는 동안에도 가야 한다).
// 저장 자리는 다른 기록과 같다: 기본은 .data/push.json, FORGE_STORE=postgres면 DB. 계정을 지우면 함께 지운다.

export type PushRow = { id: string; ownerId: string; subscription: Subscription; createdAt: string; label: string };
const MAX_PER_OWNER = 8;

const TABLE = `CREATE TABLE IF NOT EXISTS forge_push (id text PRIMARY KEY, owner_id text NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS forge_push_owner ON forge_push (owner_id);`;
let ready: Promise<void> | null = null;
async function pool() {
  const p = await db();
  ready ??= p.query(TABLE).then(() => undefined).catch((error) => { ready = null; throw error; });
  await ready;
  return p;
}
function file() {
  if (process.env.NODE_ENV === "test") {
    if (process.env.FORGE_TEST_PUSH_FILE) return process.env.FORGE_TEST_PUSH_FILE;
    if (process.env.FORGE_TEST_DATA_FILE) return path.join(path.dirname(process.env.FORGE_TEST_DATA_FILE), "push.json");
  }
  const cwd = process.cwd();
  const workspace = path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd;
  return path.join(workspace, ".data", "push.json");
}
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = queue.then(operation, operation);
  queue = next.then(() => undefined, () => undefined);
  return next;
}
async function readAll(): Promise<PushRow[]> {
  try { return (JSON.parse(await readFile(/* turbopackIgnore: true */ file(), "utf8")) as { rows: PushRow[] }).rows; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return []; throw error; }
}
async function writeAll(rows: PushRow[]) {
  const target = file();
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify({ version: 1, rows }), { encoding: "utf8", mode: 0o600 });
  await rename(temporary, target);
}

export const subscriptionId = (endpoint: string) => createHash("sha256").update(endpoint).digest("base64url");

export async function listSubscriptions(ownerId: string): Promise<PushRow[]> {
  if (usingPostgres()) return (await (await pool()).query("SELECT data FROM forge_push WHERE owner_id = $1 ORDER BY created_at", [ownerId])).rows.map((r: { data: PushRow }) => r.data);
  return (await readAll()).filter((r) => r.ownerId === ownerId);
}

export async function saveSubscription(ownerId: string, subscription: Subscription, label: string): Promise<void> {
  const row: PushRow = { id: subscriptionId(subscription.endpoint), ownerId, subscription, createdAt: new Date().toISOString(), label: label.slice(0, 80) };
  if (usingPostgres()) {
    const p = await pool();
    await p.query("INSERT INTO forge_push (id, owner_id, data) VALUES ($1, $2, $3) ON CONFLICT (id) DO UPDATE SET owner_id = $2, data = $3", [row.id, ownerId, JSON.stringify(row)]);
    // 기기를 여러 번 바꾼 사람의 옛 구독이 끝없이 쌓이지 않게 한다
    await p.query("DELETE FROM forge_push WHERE owner_id = $1 AND id NOT IN (SELECT id FROM forge_push WHERE owner_id = $1 ORDER BY created_at DESC LIMIT $2)", [ownerId, MAX_PER_OWNER]);
    return;
  }
  await serialized(async () => {
    const rest = (await readAll()).filter((r) => r.id !== row.id);
    const mine = [...rest.filter((r) => r.ownerId === ownerId), row].slice(-MAX_PER_OWNER);
    await writeAll([...rest.filter((r) => r.ownerId !== ownerId), ...mine]);
  });
}

export async function removeSubscription(id: string, ownerId?: string): Promise<void> {
  if (usingPostgres()) { await (await pool()).query(ownerId ? "DELETE FROM forge_push WHERE id = $1 AND owner_id = $2" : "DELETE FROM forge_push WHERE id = $1", ownerId ? [id, ownerId] : [id]); return; }
  await serialized(async () => writeAll((await readAll()).filter((r) => !(r.id === id && (!ownerId || r.ownerId === ownerId)))));
}

export async function removeOwnerSubscriptions(ownerId: string): Promise<void> {
  if (usingPostgres()) { await (await pool()).query("DELETE FROM forge_push WHERE owner_id = $1", [ownerId]); return; }
  await serialized(async () => writeAll((await readAll()).filter((r) => r.ownerId !== ownerId)));
}
