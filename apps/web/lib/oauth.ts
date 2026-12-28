import { createHash, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { timingSafeEqualText } from "./session";
import { open, seal } from "./vault";

// OAuth 2.1 for the MCP connector (authorization code + PKCE, public clients
// registered dynamically). Every secret this file hands out (code, access
// token, refresh token) is stored only as a hash, next to the participant's
// data key sealed with a key derived from that same secret. So a token opens
// that person's records while it is presented, and nothing on the server
// (operator login, SESSION_SECRET, this file) opens them on its own.
export type OAuthClient = { id: string; name: string; redirectUris: string[]; createdAt: string };
type AuthCode = { hash: string; clientId: string; userId: string; redirectUri: string; challenge: string; expiresAt: number; wrapped: string };
export type Grant = {
  id: string; userId: string; clientId: string; clientName: string; createdAt: string; lastUsedAt: string;
  accessHash: string; accessExpiresAt: number; accessWrapped: string;
  refreshHash: string; refreshExpiresAt: number; refreshWrapped: string;
  /**
   * 방금 새것으로 바꾼 옛 갱신 열쇠. 새 열쇠가 한 번이라도 쓰이면 지운다.
   * 갱신 응답이 오는 길에 끊기면(와이파이 끊김, 노트북 잠자기) 앱은 새 열쇠를 받지 못한다. 그때 옛 열쇠로 다시
   * 청할 수 있어야 한다. 전에는 바로 버려서, 응답 하나를 놓친 연결 앱이 로그인이 풀린 채 꺼졌다.
   */
  previous?: { refreshHash: string; refreshWrapped: string };
  /**
   * 새것으로 바꾼 옛 접근 열쇠. 그 열쇠로 시작한 턴이 끝나기 전에만 받는다.
   * 연결 앱은 턴을 시작할 때 AI에게 열쇠를 건넨다. 갱신할 때 옛것을 바로 버리면, 일하던 달그락들이 모두 도중에 끊긴다.
   */
  older?: AccessKey[];
};
type AccessKey = { accessHash: string; accessExpiresAt: number; accessWrapped: string };
export type PublicGrant = Pick<Grant, "id" | "clientName" | "createdAt" | "lastUsedAt">;
type OAuthDatabase = { version: 1; clients: OAuthClient[]; codes: AuthCode[]; grants: Grant[] };

export const ACCESS_TTL_SEC = 60 * 60;
/** 시간이 지났거나 새것으로 바꾼 열쇠도, 일하는 중인 턴에서 오면 시간이 지난 뒤 이만큼까지 받는다 (연결 앱의 코드 작업은 한 턴에 최대 60분) */
const WORKING_GRACE_MS = 90 * 60_000;
const OLDER_MAX = 4;
const REFRESH_TTL_MS = 60 * 86_400_000;
const CODE_TTL_MS = 5 * 60_000;
const MAX_CLIENTS = 5000;

let queue: Promise<unknown> = Promise.resolve();

function dataFile() {
  if (process.env.FORGE_TEST_OAUTH_FILE && process.env.NODE_ENV === "test") return process.env.FORGE_TEST_OAUTH_FILE;
  const cwd = process.cwd();
  const workspace = path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd;
  return path.join(workspace, ".data", "oauth.json");
}

async function readDb(): Promise<OAuthDatabase> {
  try {
    const parsed = JSON.parse(await readFile(/* turbopackIgnore: true */ dataFile(), "utf8")) as OAuthDatabase;
    if (parsed.version !== 1) throw new Error("OAuth 저장 형식을 읽을 수 없습니다.");
    return parsed;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, clients: [], codes: [], grants: [] };
    throw error;
  }
}

async function writeDb(database: OAuthDatabase) {
  const now = Date.now();
  database.codes = database.codes.filter((code) => code.expiresAt > now);
  database.grants = database.grants.filter((grant) => grant.refreshExpiresAt > now);
  const file = dataFile();
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(database, null, 2), { encoding: "utf8", mode: 0o600 });
  await rename(temporary, file);
}

function serialized<T>(operation: (database: OAuthDatabase) => Promise<T>): Promise<T> {
  const next = queue.then(async () => operation(await readDb()));
  queue = next.then(() => undefined, () => undefined);
  return next;
}

const hash = (secret: string) => createHash("sha256").update(secret).digest("hex");
const newSecret = () => randomBytes(32).toString("base64url");
const wrapKey = (secret: string, label: string) => Buffer.from(hkdfSync("sha256", secret, "dalgeurak-oauth-v1", label, 32));
const wrap = (dataKey: Buffer, secret: string, label: string) => seal(dataKey.toString("base64"), wrapKey(secret, label), label);
function unwrap(sealed: string, secret: string, label: string): Buffer | null {
  const value = open<string>(sealed, wrapKey(secret, label), label);
  return value ? Buffer.from(value, "base64") : null;
}

export class OAuthError extends Error {
  constructor(public code: "invalid_request" | "invalid_client" | "invalid_grant" | "unsupported_grant_type" | "invalid_redirect_uri" | "invalid_client_metadata", message: string) { super(message); }
}

// Loopback http is allowed for desktop tools (Claude Code); everything else must be https.
export function acceptableRedirect(uri: string): boolean {
  try {
    const url = new URL(uri);
    if (url.hash) return false;
    if (url.protocol === "https:") return true;
    return url.protocol === "http:" && ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  } catch {
    return false;
  }
}

/** 허용 창에서 따로 경고하지 않는 돌아갈 주소: Claude의 사이트와 내 컴퓨터. 그 밖의 주소는 등록은 되지만 허용 창이 경고를 보인다 */
export function familiarRedirect(uri: string): boolean {
  try {
    const url = new URL(uri);
    const host = url.hostname.toLowerCase();
    if (host === "localhost" || host === "127.0.0.1" || host === "[::1]") return true;
    return url.protocol === "https:" && (host === "claude.ai" || host.endsWith(".claude.ai") || host === "claude.com" || host.endsWith(".claude.com"));
  } catch { return false; }
}

export function registerClient(name: string, redirectUris: string[]): Promise<OAuthClient> {
  if (!redirectUris.length || redirectUris.length > 10 || !redirectUris.every(acceptableRedirect)) return Promise.reject(new OAuthError("invalid_redirect_uri", "redirect_uris must be https (or http on localhost)."));
  return serialized(async (database) => {
    if (database.clients.length >= MAX_CLIENTS) {
      // Drop the oldest clients nobody holds a grant for.
      const used = new Set(database.grants.map((grant) => grant.clientId));
      database.clients = database.clients.filter((client) => used.has(client.id)).slice(-MAX_CLIENTS + 100);
    }
    const client: OAuthClient = { id: randomUUID(), name: name.slice(0, 80) || "이름 없는 앱", redirectUris, createdAt: new Date().toISOString() };
    database.clients.push(client);
    await writeDb(database);
    return client;
  });
}

export async function getClient(id: string): Promise<OAuthClient | null> {
  await queue;
  return (await readDb()).clients.find((client) => client.id === id) ?? null;
}

export function createCode(input: { clientId: string; userId: string; redirectUri: string; challenge: string; dataKey: Buffer }): Promise<string> {
  return serialized(async (database) => {
    const code = newSecret();
    database.codes.push({ hash: hash(code), clientId: input.clientId, userId: input.userId, redirectUri: input.redirectUri, challenge: input.challenge, expiresAt: Date.now() + CODE_TTL_MS, wrapped: wrap(input.dataKey, code, `code:${input.userId}`) });
    await writeDb(database);
    return code;
  });
}

type TokenSet = { access_token: string; token_type: "Bearer"; expires_in: number; refresh_token: string; scope: string };

function issue(grant: Omit<Grant, "accessHash" | "accessExpiresAt" | "accessWrapped" | "refreshHash" | "refreshExpiresAt" | "refreshWrapped">, dataKey: Buffer): { grant: Grant; tokens: TokenSet } {
  const access = newSecret();
  const refresh = newSecret();
  const full: Grant = {
    ...grant,
    accessHash: hash(access), accessExpiresAt: Date.now() + ACCESS_TTL_SEC * 1000, accessWrapped: wrap(dataKey, access, `access:${grant.id}`),
    refreshHash: hash(refresh), refreshExpiresAt: Date.now() + REFRESH_TTL_MS, refreshWrapped: wrap(dataKey, refresh, `refresh:${grant.id}`)
  };
  return { grant: full, tokens: { access_token: access, token_type: "Bearer", expires_in: ACCESS_TTL_SEC, refresh_token: refresh, scope: "mcp" } };
}

const pkceMatches = (verifier: string, challenge: string) => /^[A-Za-z0-9._~-]{43,128}$/.test(verifier) && timingSafeEqualText(createHash("sha256").update(verifier).digest("base64url"), challenge);

export function exchangeCode(input: { code: string; clientId: string; redirectUri: string; verifier: string }): Promise<TokenSet> {
  return serialized(async (database) => {
    const codeHash = hash(input.code);
    const index = database.codes.findIndex((item) => timingSafeEqualText(item.hash, codeHash));
    const found = index >= 0 ? database.codes[index] : null;
    // A code works once, even when the exchange fails.
    if (found) database.codes.splice(index, 1);
    if (!found || found.expiresAt <= Date.now() || found.clientId !== input.clientId || found.redirectUri !== input.redirectUri || !pkceMatches(input.verifier, found.challenge)) {
      await writeDb(database);
      throw new OAuthError("invalid_grant", "authorization code is invalid, expired or already used");
    }
    const dataKey = unwrap(found.wrapped, input.code, `code:${found.userId}`);
    if (!dataKey) { await writeDb(database); throw new OAuthError("invalid_grant", "authorization code could not be opened"); }
    const client = database.clients.find((item) => item.id === found.clientId);
    const now = new Date().toISOString();
    const { grant, tokens } = issue({ id: randomUUID(), userId: found.userId, clientId: found.clientId, clientName: client?.name ?? "앱", createdAt: now, lastUsedAt: now }, dataKey);
    database.grants.push(grant);
    await writeDb(database);
    return tokens;
  });
}

// Rotates the refresh token on every use.
export function refreshGrant(input: { refreshToken: string; clientId: string }): Promise<TokenSet> {
  return serialized(async (database) => {
    const refreshHash = hash(input.refreshToken);
    const current = database.grants.findIndex((item) => timingSafeEqualText(item.refreshHash, refreshHash));
    const index = current >= 0 ? current : database.grants.findIndex((item) => !!item.previous && timingSafeEqualText(item.previous.refreshHash, refreshHash));
    const found = index >= 0 ? database.grants[index] : null;
    if (!found || found.refreshExpiresAt <= Date.now() || found.clientId !== input.clientId) throw new OAuthError("invalid_grant", "refresh token is invalid or expired");
    const used = current >= 0 ? { refreshHash: found.refreshHash, refreshWrapped: found.refreshWrapped } : found.previous!;
    const dataKey = unwrap(used.refreshWrapped, input.refreshToken, `refresh:${found.id}`);
    if (!dataKey) throw new OAuthError("invalid_grant", "refresh token could not be opened");
    const { grant, tokens } = issue({ id: found.id, userId: found.userId, clientId: found.clientId, clientName: found.clientName, createdAt: found.createdAt, lastUsedAt: new Date().toISOString() }, dataKey);
    // 응답을 놓쳐 다시 청한 것이면 그 사이의 열쇠는 아무도 받지 못했으니 남기지 않는다
    const kept = [...(current >= 0 ? [{ accessHash: found.accessHash, accessExpiresAt: found.accessExpiresAt, accessWrapped: found.accessWrapped }] : []), ...(found.older ?? [])].filter((key) => key.accessExpiresAt + WORKING_GRACE_MS > Date.now()).slice(0, OLDER_MAX);
    database.grants[index] = { ...grant, previous: used, ...(kept.length ? { older: kept } : {}) };
    await writeDb(database);
    return tokens;
  });
}

/** working: 이 사람의 끝나지 않은 턴에서 온 요청인가. 그 턴은 시작할 때 받은 열쇠를 끝까지 쓴다 */
export async function authenticateAccess(accessToken: string, working?: (userId: string) => boolean): Promise<{ userId: string; grantId: string; dataKey: Buffer } | null> {
  if (!/^[A-Za-z0-9_-]{30,100}$/.test(accessToken)) return null;
  await queue;
  const accessHash = hash(accessToken), mine = (key: AccessKey) => timingSafeEqualText(key.accessHash, accessHash);
  const grant = (await readDb()).grants.find((item) => mine(item) || item.older?.some(mine));
  if (!grant) return null;
  const latest = mine(grant), key: AccessKey = latest ? grant : grant.older!.find(mine)!, late = Date.now() - key.accessExpiresAt;
  if ((late >= 0 || !latest) && !(late < WORKING_GRACE_MS && working?.(grant.userId))) return null;
  const dataKey = unwrap(key.accessWrapped, accessToken, `access:${grant.id}`);
  if (!dataKey) return null;
  // 새 열쇠가 쓰였다 = 앱이 잘 받았다. 이제 옛 갱신 열쇠는 쓸 수 없게 한다.
  if ((latest && grant.previous) || Date.now() - new Date(grant.lastUsedAt).getTime() > 10 * 60_000) {
    void serialized(async (database) => {
      const current = database.grants.find((item) => item.id === grant.id);
      if (current) { if (timingSafeEqualText(current.accessHash, accessHash)) delete current.previous; current.lastUsedAt = new Date().toISOString(); await writeDb(database); }
    }).catch(() => {});
  }
  return { userId: grant.userId, grantId: grant.id, dataKey };
}

export async function listGrants(userId: string): Promise<PublicGrant[]> {
  await queue;
  return (await readDb()).grants.filter((grant) => grant.userId === userId).map(({ id, clientName, createdAt, lastUsedAt }) => ({ id, clientName, createdAt, lastUsedAt }));
}

/** 연결 앱이 스스로 등록할 때 쓰는 이름(dalgrak-helper의 src/dalgrak.mjs). 화면에 보일 안내를 고르는 데만 쓴다 */
const HELPER_CLIENT = "달그락 연결 앱";
/** 연결 앱이 이 계정에 마지막으로 로그인한 때. 한 번도 없거나 끊었으면 null */
export async function helperLinkedAt(userId: string): Promise<string | null> {
  return (await listGrants(userId)).filter((grant) => grant.clientName === HELPER_CLIENT).map((grant) => grant.createdAt).sort().at(-1) ?? null;
}

/** 연결 앱의 로그인 열쇠가 마지막으로 쓰인 때(10분에 한 번쯤 적힌다). 서버가 다시 켜져 기억이 없을 때 '곧 다시 온다'를 가늠하는 데 쓴다 */
export async function helperUsedAt(userId: string): Promise<string | null> {
  return (await listGrants(userId)).filter((grant) => grant.clientName === HELPER_CLIENT).map((grant) => grant.lastUsedAt).sort().at(-1) ?? null;
}

export function revokeGrant(userId: string, grantId: string): Promise<boolean> {
  return serialized(async (database) => {
    const before = database.grants.length;
    database.grants = database.grants.filter((grant) => !(grant.userId === userId && grant.id === grantId));
    await writeDb(database);
    return database.grants.length < before;
  });
}

// Every connected app of this person stops at once (new link, revoke, erase).
export function revokeUserGrants(userId: string): Promise<void> {
  return serialized(async (database) => {
    database.grants = database.grants.filter((grant) => grant.userId !== userId);
    database.codes = database.codes.filter((code) => code.userId !== userId);
    await writeDb(database);
  });
}
