import { createHmac } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, usingPostgres } from "./row-store";

// 시작 한도를 이미 받은 사람의 표시. 탈퇴하면 계정 기록은 모두 지우고, 여기에는
// 구글 식별자와 이메일의 열쇠 달린 해시(HMAC-SHA256)만 남긴다. 해시에서 원래 값을
// 되찾을 수 없고, 이름·이메일·기록은 남지 않는다. 같은 사람이 다시 가입하면
// 시작 한도와 그달의 무료 제공분을 다시 주지 않는 데에만 쓴다(처리방침에 적는다).
//
// 열쇠는 START_GRANT_SALT, 없으면 VAULT_MASTER_KEY, 그것도 없으면 SESSION_SECRET에서 만든다.
// 열쇠를 바꾸면 예전 표시는 더 맞지 않는다(그때는 다시 받을 수 있게 될 뿐이다).

const key = () => `dalgeurak-start-grant:${process.env.START_GRANT_SALT || process.env.VAULT_MASTER_KEY || process.env.SESSION_SECRET || ""}`;
const hash = (kind: string, value: string) => createHmac("sha256", key()).update(`${kind}:${value}`).digest("hex");

/** 같은 받은편지함으로 가는 지메일 변형(점, +꼬리표, googlemail)은 한 사람으로 본다 */
export function canonicalEmail(email: string): string {
  const [local = "", domain = ""] = email.trim().toLowerCase().split("@");
  if (domain === "gmail.com" || domain === "googlemail.com") return `${local.split("+")[0].replace(/\./g, "")}@gmail.com`;
  return `${local.split("+")[0]}@${domain}`;
}

/** 이 계정을 가리키는 해시들(구글 식별자, 이메일). 링크 계정처럼 둘 다 없으면 빈 목록 */
export function grantKeys(user: { googleSub?: string; email?: string }): string[] {
  return [...(user.googleSub ? [hash("google", user.googleSub)] : []), ...(user.email ? [hash("email", canonicalEmail(user.email))] : [])];
}

const fileOf = (usersFile: string) => usersFile.replace(/\.json$/, "") + ".start-granted.json";
const rowId = (item: string) => `start-granted:${item}`;

async function readFileList(file: string): Promise<string[]> {
  try {
    const parsed = JSON.parse(await readFile(/* turbopackIgnore: true */ file, "utf8")) as unknown;
    return Array.isArray(parsed) ? parsed.filter((item): item is string => typeof item === "string") : [];
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw error;
  }
}

/** 탈퇴할 때: 이 해시들을 "이미 받음"으로 적는다 */
export async function rememberGranted(keys: string[], usersFile: string): Promise<void> {
  if (!keys.length) return;
  if (usingPostgres()) {
    const pool = await db();
    for (const item of keys) await pool.query("INSERT INTO forge_meta (id, data) VALUES ($1, $2) ON CONFLICT (id) DO NOTHING", [rowId(item), JSON.stringify({ at: new Date().toISOString().slice(0, 7) })]);
    return;
  }
  const file = fileOf(usersFile);
  const list = await readFileList(file);
  const next = [...new Set([...list, ...keys])];
  if (next.length === list.length) return;
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(next), { encoding: "utf8", mode: 0o600 });
  await rename(temporary, file);
}

/** 가입할 때: 이 해시 가운데 하나라도 "이미 받음"인가 */
export async function wasGranted(keys: string[], usersFile: string): Promise<boolean> {
  if (!keys.length) return false;
  if (usingPostgres()) {
    const { rowCount } = await (await db()).query("SELECT 1 FROM forge_meta WHERE id = ANY($1::text[]) LIMIT 1", [keys.map(rowId)]);
    return Boolean(rowCount);
  }
  const list = new Set(await readFileList(fileOf(usersFile)));
  return keys.some((item) => list.has(item));
}
