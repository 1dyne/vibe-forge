import { randomBytes } from "node:crypto";
import { mkdir, readFile, readdir, rename, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, usingPostgres } from "../row-store";
import { open, seal } from "../vault";
import type { CodeSpace } from "./types";

// 코드 작업 공간의 파일 묶음을 두는 곳.
//
// 프로젝트와 따로 둔다(프로젝트 행은 요청마다 통째로 읽고 쓰기 때문). 대신 잠그는 수준은 같다:
// - 묶음마다 무작위 열쇠(32바이트)로 AES-256-GCM 봉인한다. 그 열쇠는 프로젝트 안(codeSpace.key)에만 있고,
//   프로젝트는 계정 열쇠로 봉인돼 있다. 그래서 그 사람의 요청이 도는 동안에만 열 수 있고,
//   운영자·데이터베이스·백업만으로는 열리지 않는다. 링크(계정 열쇠)를 바꿔도 프로젝트만 다시 봉인하면 된다.
// - 행에는 프로젝트 ID와 소유자 ID만 평문으로 둔다(지울 때 찾으려고). 파일 이름·내용·기록은 모두 봉인 안에 있다.
// - 프로젝트를 지우거나 탈퇴하면 local-project-store가 여기의 행도 지운다. 지우기 전에 열쇠가 먼저 사라지므로
//   지우기가 실패해도 남은 행은 열 수 없다.
//
// Postgres(FORGE_STORE=postgres)면 forge_code_spaces 표, 아니면 .data/code-spaces/<프로젝트 ID>.json.

const SCHEMA = "CREATE TABLE IF NOT EXISTS forge_code_spaces (id text PRIMARY KEY, owner_id text, data text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now())";
let ready: Promise<void> | null = null;
async function table() {
  const pool = await db();
  ready ??= pool.query(SCHEMA).then(() => undefined).catch((error) => { ready = null; throw error; });
  await ready;
  return pool;
}

function dir() {
  if (process.env.FORGE_TEST_DATA_FILE && process.env.NODE_ENV === "test") return `${process.env.FORGE_TEST_DATA_FILE}.code-spaces`;
  const cwd = process.cwd();
  const workspace = path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd;
  return path.join(workspace, ".data", "code-spaces");
}
const ID = /^[0-9a-f-]{36}$/i;
const fileOf = (projectId: string) => path.join(dir(), `${projectId}.json`);
const label = (projectId: string) => `code-space:${projectId}`;

type Stored = { ownerId: string | null; sealed: string; updatedAt: string };

export const newSpaceKey = () => randomBytes(32).toString("base64");
const keyOf = (key: string) => { const buffer = Buffer.from(key, "base64"); if (buffer.length !== 32) throw new Error("코드 작업 공간의 열쇠가 올바르지 않아요."); return buffer; };

async function readStored(projectId: string): Promise<Stored | null> {
  if (!ID.test(projectId)) return null;
  if (usingPostgres()) {
    const { rows } = await (await table()).query("SELECT owner_id, data, updated_at FROM forge_code_spaces WHERE id = $1", [projectId]);
    return rows[0] ? { ownerId: rows[0].owner_id as string | null, sealed: rows[0].data as string, updatedAt: new Date(rows[0].updated_at as string).toISOString() } : null;
  }
  try { return JSON.parse(await readFile(/* turbopackIgnore: true */ fileOf(projectId), "utf8")) as Stored; }
  catch (error) { if ((error as NodeJS.ErrnoException).code === "ENOENT") return null; throw error; }
}

/** 파일 묶음을 연다. 없으면 null. 열쇠가 맞지 않으면(다른 프로젝트의 열쇠 등) 던진다 */
export async function loadSpace(projectId: string, key: string): Promise<CodeSpace | null> {
  const stored = await readStored(projectId);
  if (!stored) return null;
  const space = open<CodeSpace>(stored.sealed, keyOf(key), label(projectId));
  if (!space || space.version !== 1) throw new Error("코드 작업 공간을 열지 못했어요.");
  return space;
}

export async function saveSpace(projectId: string, ownerId: string | null, key: string, space: CodeSpace): Promise<void> {
  if (!ID.test(projectId)) throw new Error("프로젝트 ID가 올바르지 않아요.");
  const sealed = seal(space, keyOf(key), label(projectId));
  if (usingPostgres()) {
    await (await table()).query("INSERT INTO forge_code_spaces (id, owner_id, data, updated_at) VALUES ($1, $2, $3, now()) ON CONFLICT (id) DO UPDATE SET owner_id = EXCLUDED.owner_id, data = EXCLUDED.data, updated_at = now()", [projectId, ownerId, sealed]);
    return;
  }
  await mkdir(dir(), { recursive: true, mode: 0o700 });
  const target = fileOf(projectId);
  const temporary = `${target}.${process.pid}.${randomBytes(4).toString("hex")}.tmp`;
  await writeFile(temporary, JSON.stringify({ ownerId, sealed, updatedAt: new Date().toISOString() } satisfies Stored), { encoding: "utf8", mode: 0o600 });
  await rename(temporary, target);
}

export async function deleteSpace(projectId: string): Promise<void> {
  if (!ID.test(projectId)) return;
  if (usingPostgres()) { await (await table()).query("DELETE FROM forge_code_spaces WHERE id = $1", [projectId]); return; }
  await rm(fileOf(projectId), { force: true });
}

/** 그 사람의 코드 작업 공간을 모두 지운다(탈퇴·운영자 삭제). 지운 개수를 돌려준다 */
export async function deleteSpacesOfOwner(ownerId: string): Promise<number> {
  if (usingPostgres()) { const result = await (await table()).query("DELETE FROM forge_code_spaces WHERE owner_id = $1", [ownerId]); return result.rowCount ?? 0; }
  let names: string[];
  try { names = await readdir(dir()); } catch { return 0; }
  let removed = 0;
  for (const name of names.filter((n) => n.endsWith(".json"))) {
    try {
      const stored = JSON.parse(await readFile(path.join(dir(), name), "utf8")) as Stored;
      if (stored.ownerId === ownerId) { await rm(path.join(dir(), name), { force: true }); removed += 1; }
    } catch { /* 읽지 못한 파일은 건너뛴다 */ }
  }
  return removed;
}

/** 테스트용: 저장된 그대로(봉인된 글)를 본다 */
export const rawStored = readStored;
