import { mkdir, readFile, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, usingPostgres } from "../row-store";

// 달그락 마을의 저장소. 글·댓글·연등·프로필·자리·노트·신고를 '종류(kind) + id + JSON' 한 표에 둔다.
//
// 마을의 글은 남에게 보이라고 올리는 것이라 그 사람의 금고 열쇠로 봉인하지 않는다(봉인하면 남이 읽을 수 없다).
// 대장장이 노트만은 나만 보는 기록이라, 내용을 금고 열쇠로 봉인한 채로 이 표에 넣는다(lib/village/notes.ts).
// 베타 규모(가입 500명)에서는 종류별로 읽어 메모리에서 거른다. 글이 수만 건이 되면 색인·쪽 나누기를 DB로 옮긴다.
// 저장 자리는 다른 기록과 같다: 기본은 .data/village.json, FORGE_STORE=postgres면 DB.
// 계정을 지우면 그 사람이 남긴 것을 모두 지운다(local-project-store.ts의 deleteOwnerData → removeOwnerDocs).

export type Kind = "profile" | "post" | "comment" | "wish" | "seat" | "note" | "report";
export type Doc = { id: string; ownerId: string; createdAt: string };

const TABLE = `CREATE TABLE IF NOT EXISTS village_docs (kind text NOT NULL, id text NOT NULL, owner_id text NOT NULL, data jsonb NOT NULL, created_at timestamptz NOT NULL DEFAULT now(), PRIMARY KEY (kind, id));
CREATE INDEX IF NOT EXISTS village_docs_owner ON village_docs (owner_id);
CREATE INDEX IF NOT EXISTS village_docs_recent ON village_docs (kind, created_at DESC);
CREATE TABLE IF NOT EXISTS village_images (id text PRIMARY KEY, owner_id text NOT NULL, mime text NOT NULL, body bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS village_images_owner ON village_images (owner_id);`;
let ready: Promise<void> | null = null;
async function pool() {
  const p = await db();
  ready ??= p.query(TABLE).then(() => undefined).catch((error) => { ready = null; throw error; });
  await ready;
  return p;
}
export function forgetVillageSchema() { ready = null; }

function root() {
  if (process.env.NODE_ENV === "test" && process.env.FORGE_TEST_DATA_FILE) return path.dirname(process.env.FORGE_TEST_DATA_FILE);
  const cwd = process.cwd();
  const workspace = path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd;
  return path.join(workspace, ".data");
}
const file = () => path.join(root(), "village.json");
const SAFE = /^[0-9a-f-]{8,40}$/i;
const imageFile = (id: string) => { if (!SAFE.test(id)) throw new Error("잘못된 그림 자리예요."); return path.join(root(), "village-images", `${id}.bin`); };

type FileShape = { version: 1; docs: Record<string, Record<string, unknown>> };
let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = queue.then(operation, operation);
  queue = next.then(() => undefined, () => undefined);
  return next;
}
async function readAll(): Promise<FileShape> {
  try { return JSON.parse(await readFile(/* turbopackIgnore: true */ file(), "utf8")) as FileShape; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, docs: {} }; throw error; }
}
async function writeAll(all: FileShape) {
  const target = file();
  await mkdir(path.dirname(target), { recursive: true });
  const temporary = `${target}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(all), { encoding: "utf8", mode: 0o600 });
  await rename(temporary, target);
}

/** 한 종류를 새것부터. ownerId를 주면 그 사람 것만 */
export async function listDocs<T extends Doc>(kind: Kind, ownerId?: string): Promise<T[]> {
  if (usingPostgres()) {
    const p = await pool();
    const { rows } = ownerId
      ? await p.query("SELECT data FROM village_docs WHERE kind = $1 AND owner_id = $2 ORDER BY created_at DESC", [kind, ownerId])
      : await p.query("SELECT data FROM village_docs WHERE kind = $1 ORDER BY created_at DESC", [kind]);
    return rows.map((r) => r.data as T);
  }
  await queue;
  const all = Object.values((await readAll()).docs[kind] ?? {}) as T[];
  return (ownerId ? all.filter((d) => d.ownerId === ownerId) : all).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
}

export async function getDoc<T extends Doc>(kind: Kind, id: string): Promise<T | null> {
  if (usingPostgres()) {
    const { rows } = await (await pool()).query("SELECT data FROM village_docs WHERE kind = $1 AND id = $2", [kind, id]);
    return (rows[0]?.data as T) ?? null;
  }
  await queue;
  return ((await readAll()).docs[kind]?.[id] as T) ?? null;
}

export async function putDoc<T extends Doc>(kind: Kind, doc: T): Promise<T> {
  if (usingPostgres()) {
    await (await pool()).query(
      "INSERT INTO village_docs (kind, id, owner_id, data, created_at) VALUES ($1, $2, $3, $4::jsonb, $5::timestamptz) ON CONFLICT (kind, id) DO UPDATE SET data = EXCLUDED.data, owner_id = EXCLUDED.owner_id",
      [kind, doc.id, doc.ownerId, JSON.stringify(doc), doc.createdAt]);
    return doc;
  }
  return serialized(async () => { const all = await readAll(); (all.docs[kind] ??= {})[doc.id] = doc; await writeAll(all); return doc; });
}

/**
 * 읽고 고쳐 쓰기를 한 번에 한다(좋아요·신고처럼 둘이 동시에 누를 수 있는 것). edit이 false를 돌려주면 쓰지 않는다.
 * 없는 글이면 null.
 */
export async function changeDoc<T extends Doc>(kind: Kind, id: string, edit: (doc: T) => void | false): Promise<T | null> {
  if (usingPostgres()) {
    const client = await (await pool()).connect();
    try {
      await client.query("BEGIN");
      const { rows } = await client.query("SELECT data FROM village_docs WHERE kind = $1 AND id = $2 FOR UPDATE", [kind, id]);
      const doc = rows[0]?.data as T | undefined;
      if (!doc) { await client.query("ROLLBACK"); return null; }
      if (edit(doc) !== false) await client.query("UPDATE village_docs SET data = $3::jsonb WHERE kind = $1 AND id = $2", [kind, id, JSON.stringify(doc)]);
      await client.query("COMMIT");
      return doc;
    } catch (error) { await client.query("ROLLBACK").catch(() => {}); throw error; }
    finally { client.release(); }
  }
  return serialized(async () => {
    const all = await readAll();
    const doc = all.docs[kind]?.[id] as T | undefined;
    if (!doc) return null;
    if (edit(doc) !== false) await writeAll(all);
    return doc;
  });
}

export async function removeDoc(kind: Kind, id: string): Promise<boolean> {
  if (usingPostgres()) return ((await (await pool()).query("DELETE FROM village_docs WHERE kind = $1 AND id = $2", [kind, id])).rowCount ?? 0) > 0;
  return serialized(async () => {
    const all = await readAll();
    if (!all.docs[kind]?.[id]) return false;
    delete all.docs[kind][id];
    await writeAll(all);
    return true;
  });
}

/** 계정을 지울 때: 그 사람이 남긴 모든 것과 올린 그림 */
export async function removeOwnerDocs(ownerId: string): Promise<void> {
  if (usingPostgres()) {
    const p = await pool();
    await p.query("DELETE FROM village_docs WHERE owner_id = $1", [ownerId]);
    await p.query("DELETE FROM village_images WHERE owner_id = $1", [ownerId]);
    return;
  }
  await serialized(async () => {
    const all = await readAll();
    const images: string[] = [];
    for (const kind of Object.keys(all.docs)) for (const [id, doc] of Object.entries(all.docs[kind])) {
      if ((doc as Doc).ownerId !== ownerId) continue;
      if (kind === "post") images.push(...(((doc as { images?: string[] }).images) ?? []));
      delete all.docs[kind][id];
    }
    await writeAll(all);
    for (const id of images) if (SAFE.test(id)) await rm(imageFile(id), { force: true });
  });
}

// ── 그림 ─────────────────────────────────────────────────────────────
// 글에 붙는 사진. 화면이 올리기 전에 줄여서(긴 변 1600px, WebP) 보내므로 위치 정보 같은 사진 속 부가 정보는 남지 않는다.
// 서버는 크기와 파일 머리(WebP·JPEG·PNG)만 확인한다. 누구나 볼 수 있는 그림이라 잠그지 않는다.

export async function putImage(id: string, ownerId: string, mime: string, bytes: Uint8Array): Promise<void> {
  if (usingPostgres()) { await (await pool()).query("INSERT INTO village_images (id, owner_id, mime, body) VALUES ($1, $2, $3, $4)", [id, ownerId, mime, Buffer.from(bytes)]); return; }
  const target = imageFile(id);
  await mkdir(path.dirname(target), { recursive: true });
  await writeFile(target, Buffer.concat([Buffer.from(`${mime}\n${ownerId}\n`, "utf8"), Buffer.from(bytes)]), { mode: 0o600 });
}
export async function getImage(id: string): Promise<{ mime: string; ownerId: string; body: Buffer } | null> {
  if (!SAFE.test(id)) return null;
  if (usingPostgres()) {
    const { rows } = await (await pool()).query("SELECT mime, owner_id, body FROM village_images WHERE id = $1", [id]);
    return rows[0] ? { mime: rows[0].mime, ownerId: rows[0].owner_id, body: rows[0].body } : null;
  }
  const raw = await readFile(/* turbopackIgnore: true */ imageFile(id)).catch(() => null);
  if (!raw) return null;
  const a = raw.indexOf(10); const b = raw.indexOf(10, a + 1);
  return { mime: raw.subarray(0, a).toString("utf8"), ownerId: raw.subarray(a + 1, b).toString("utf8"), body: raw.subarray(b + 1) };
}
export async function removeImage(id: string): Promise<void> {
  if (!SAFE.test(id)) return;
  if (usingPostgres()) { await (await pool()).query("DELETE FROM village_images WHERE id = $1", [id]); return; }
  await rm(imageFile(id), { force: true });
}
