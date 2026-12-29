import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import path from "node:path";
import { db, usingPostgres } from "../row-store";
import { open, seal, type Vault } from "../vault";

// 사용자가 이어 둔 Cloudflare 계정. 열쇠는 그 사람의 데이터 키로 봉인해 두므로 그 사람의 요청이 도는 동안에만 열린다.
// 화면과 AI에는 계정 이름만 나가고 열쇠는 나가지 않는다. 연결을 끊거나 탈퇴하면 지운다.
export type CloudLink = { token: string; accountId: string; accountName: string; at: string };

const SCHEMA = "CREATE TABLE IF NOT EXISTS forge_web_hosts (owner_id text PRIMARY KEY, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())";
let ready: Promise<void> | null = null;
async function table() { const pool = await db(); ready ??= pool.query(SCHEMA).then(() => undefined).catch((error) => { ready = null; throw error; }); await ready; return pool; }
function fileOf(ownerId: string) {
  const name = `${Buffer.from(ownerId).toString("base64url")}.json`;
  if (process.env.FORGE_TEST_DATA_FILE && process.env.NODE_ENV === "test") return path.join(`${process.env.FORGE_TEST_DATA_FILE}.web-hosts`, name);
  const cwd = process.cwd();
  return path.join(path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd, ".data", "web-hosts", name);
}
const label = (ownerId: string) => `web-host:${ownerId}`;

export async function rawLink(ownerId: string): Promise<string | null> {
  if (usingPostgres()) return ((await (await table()).query("SELECT data FROM forge_web_hosts WHERE owner_id = $1", [ownerId])).rows[0]?.data as string | undefined) ?? null;
  try { return await readFile(/* turbopackIgnore: true */ fileOf(ownerId), "utf8"); } catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}
export async function readLink(owner: Vault): Promise<CloudLink | null> { const raw = await rawLink(owner.ownerId); return raw ? open<CloudLink>(raw, owner.key, label(owner.ownerId)) : null; }
export async function saveLink(owner: Vault, link: CloudLink): Promise<void> {
  const sealed = seal(link, owner.key, label(owner.ownerId));
  if (usingPostgres()) { await (await table()).query("INSERT INTO forge_web_hosts (owner_id, data, updated_at) VALUES ($1, $2, now()) ON CONFLICT (owner_id) DO UPDATE SET data = EXCLUDED.data, updated_at = now()", [owner.ownerId, sealed]); return; }
  const target = fileOf(owner.ownerId), temporary = `${target}.${randomBytes(4).toString("hex")}.tmp`;
  await mkdir(path.dirname(target), { recursive: true, mode: 0o700 }); await writeFile(temporary, sealed, { encoding: "utf8", mode: 0o600 }); await rename(temporary, target);
}
export async function deleteLink(ownerId: string): Promise<void> {
  if (usingPostgres()) { await (await table()).query("DELETE FROM forge_web_hosts WHERE owner_id = $1", [ownerId]); return; }
  await rm(fileOf(ownerId), { force: true });
}
/** 링크(열쇠)를 바꿀 때 새 키로 다시 잠근다 */
export async function rekeyLink(from: Vault, to: Vault): Promise<void> { const link = await readLink(from); if (link) await saveLink(to, link); }
