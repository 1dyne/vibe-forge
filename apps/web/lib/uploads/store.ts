import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";
import { mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, usingPostgres } from "../row-store";

// 올린 파일의 내용을 두는 곳. 프로젝트 기록과 같은 수준으로 지킨다:
//   - 파일마다 무작위 열쇠로 잠근다(AES-256-GCM). 그 열쇠는 프로젝트 기록 안(ShapeUpload.key)에 있고,
//     프로젝트 기록은 그 사람의 금고 열쇠로 봉인된다. 그래서 서버 디스크·DB·백업만으로는 내용을 열 수 없다.
//     링크를 바꿔 금고 열쇠가 바뀌어도 프로젝트 기록만 다시 봉인되면 되고, 여기 내용은 그대로 둔다.
//   - 누가 볼 수 있는지는 부르는 쪽(라우트·도구)이 프로젝트 소유자 검사로 정한다. 이 파일은 열쇠가 맞는지만 본다.
//   - 프로젝트나 계정을 지우면 함께 지운다(local-project-store.ts가 부른다).
// 저장 자리는 프로젝트 기록과 같다: 기본은 .data 아래 파일, FORGE_STORE=postgres면 DB.

const TABLE = `CREATE TABLE IF NOT EXISTS forge_uploads (id text PRIMARY KEY, project_id text NOT NULL, owner_id text, body bytea NOT NULL, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS forge_uploads_project ON forge_uploads (project_id);
CREATE INDEX IF NOT EXISTS forge_uploads_owner ON forge_uploads (owner_id);`;
let ready: Promise<void> | null = null;
async function pool() {
  const p = await db();
  ready ??= p.query(TABLE).then(() => undefined).catch((error) => { ready = null; throw error; });
  await ready;
  return p;
}

function root() {
  if (process.env.FORGE_TEST_DATA_FILE && process.env.NODE_ENV === "test") return path.join(path.dirname(process.env.FORGE_TEST_DATA_FILE), "uploads");
  const cwd = process.cwd();
  const workspace = path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd;
  return path.join(workspace, ".data", "uploads");
}
const SAFE = /^[0-9a-f-]{8,40}$/i;
const fileOf = (projectId: string, id: string) => {
  if (!SAFE.test(projectId) || !SAFE.test(id)) throw new Error("잘못된 파일 자리예요.");
  return path.join(root(), projectId, `${id}.bin`);
};

export const newKey = () => randomBytes(32).toString("base64url");

function lock(bytes: Uint8Array, key: string, label: string): Buffer {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", Buffer.from(key, "base64url"), iv);
  cipher.setAAD(Buffer.from(label, "utf8"));
  const body = Buffer.concat([cipher.update(bytes), cipher.final()]);
  return Buffer.concat([iv, cipher.getAuthTag(), body]);
}
function unlock(sealed: Buffer, key: string, label: string): Buffer | null {
  try {
    const decipher = createDecipheriv("aes-256-gcm", Buffer.from(key, "base64url"), sealed.subarray(0, 12));
    decipher.setAAD(Buffer.from(label, "utf8"));
    decipher.setAuthTag(sealed.subarray(12, 28));
    return Buffer.concat([decipher.update(sealed.subarray(28)), decipher.final()]);
  } catch { return null; }
}
const label = (projectId: string, id: string) => `upload:${projectId}:${id}`;

export async function putUpload(input: { projectId: string; ownerId: string | null; id: string; key: string; bytes: Uint8Array }): Promise<void> {
  const sealed = lock(input.bytes, input.key, label(input.projectId, input.id));
  if (usingPostgres()) {
    await (await pool()).query("INSERT INTO forge_uploads (id, project_id, owner_id, body) VALUES ($1, $2, $3, $4) ON CONFLICT (id) DO UPDATE SET body = EXCLUDED.body", [input.id, input.projectId, input.ownerId, sealed]);
    return;
  }
  const file = fileOf(input.projectId, input.id);
  await mkdir(path.dirname(file), { recursive: true });
  await writeFile(file, sealed, { mode: 0o600 });
}

/** 내용을 연다. 없거나 열쇠가 맞지 않으면 null */
export async function getUpload(projectId: string, id: string, key: string): Promise<Buffer | null> {
  let sealed: Buffer | null = null;
  if (usingPostgres()) {
    const { rows } = await (await pool()).query("SELECT body FROM forge_uploads WHERE id = $1 AND project_id = $2", [id, projectId]);
    sealed = rows[0]?.body ?? null;
  } else {
    sealed = await readFile(/* turbopackIgnore: true */ fileOf(projectId, id)).catch(() => null);
  }
  return sealed ? unlock(sealed, key, label(projectId, id)) : null;
}

export async function removeUpload(projectId: string, id: string): Promise<void> {
  if (usingPostgres()) { await (await pool()).query("DELETE FROM forge_uploads WHERE id = $1 AND project_id = $2", [id, projectId]); return; }
  await rm(fileOf(projectId, id), { force: true });
}

/** 프로젝트를 지울 때 그 프로젝트의 파일을 모두 지운다 */
export async function removeProjectUploads(projectId: string): Promise<void> {
  if (!SAFE.test(projectId)) return;
  if (usingPostgres()) { await (await pool()).query("DELETE FROM forge_uploads WHERE project_id = $1", [projectId]); return; }
  await rm(path.join(root(), projectId), { recursive: true, force: true });
}

/** 계정을 지울 때 그 사람의 파일을 모두 지운다. 파일 저장소에서는 프로젝트 id 목록으로 지운다 */
export async function removeOwnerUploads(ownerId: string, projectIds: string[]): Promise<void> {
  if (usingPostgres()) { await (await pool()).query("DELETE FROM forge_uploads WHERE owner_id = $1 OR project_id = ANY($2)", [ownerId, projectIds]); return; }
  for (const id of projectIds) await removeProjectUploads(id);
}
