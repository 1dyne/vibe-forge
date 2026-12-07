import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import { db, usingPostgres } from "../row-store";
import { DEVICE_LIMITS } from "./limits";

// 기기·알림·기기가 보낸 값의 저장소.
//
// 프로젝트 저장소(local-project-store)와 따로 둔다. 기기 요청에는 사람의 데이터 키가 없어서
// 봉인된 프로젝트를 열 수 없고, 열 수 있어서도 안 된다. 여기에는 기기 상자(crypto.ts)로 잠근
// 글만 들어간다.
//
// Postgres면 전용 테이블 세 개에 행 단위로 읽고 쓴다(순번은 bigserial). 서버가 여러 대여도
// 같은 테이블을 보므로 알림 순번·읽은 위치·보관 상한이 어긋나지 않는다.
// 파일 모드(로컬·테스트·지금의 운영 기본값)는 .data/devices.json 한 파일이고 서버 한 대를 전제로 한다.

export { DEVICE_LIMITS };

export const OPERATOR_OWNER = "(operator)";

export type DeviceRow = {
  id: string;
  ownerId: string;
  /** 묶인 프로젝트. null이면 계정 기기(그 사람의 모든 프로젝트 알림, 데이터 보내기는 못 함) */
  projectId: string | null;
  name: string;
  /** 끊으면 null. 그 뒤로는 어떤 열쇠로도 찾을 수 없다 */
  tokenHash: string | null;
  publicKey: string;
  /** 주인의 데이터 키로 잠근 씨앗 사본(화면에서 값을 볼 때 쓴다) */
  ownerSeed: string;
  /** 꺼 둔 알림 종류 */
  mutedKinds: string[];
  /** 기기 상자로 잠근 데이터 약속 사본. 기기 요청이 이것으로 줄을 검사한다 */
  contract: string | null;
  contractAt: string | null;
  createdAt: string;
  lastSeenAt: string | null;
  revokedAt: string | null;
  /** 기기가 읽었다고 알린 마지막 알림 순번 */
  readSeq: number;
};
export type EventRow = { seq: number; deviceId: string; at: string; body: string };
export type DataRow = { seq: number; deviceId: string; projectId: string; ownerId: string; at: string; n: number; body: string };

export const DEVICE_SCHEMA = `
CREATE TABLE IF NOT EXISTS forge_devices (id text PRIMARY KEY, owner_id text NOT NULL, project_id text, token_hash text UNIQUE, data jsonb NOT NULL, read_seq bigint NOT NULL DEFAULT 0, last_seen_at timestamptz, revoked_at timestamptz, created_at timestamptz NOT NULL DEFAULT now());
CREATE INDEX IF NOT EXISTS forge_devices_owner ON forge_devices (owner_id);
CREATE TABLE IF NOT EXISTS forge_device_events (seq bigserial PRIMARY KEY, device_id text NOT NULL, at timestamptz NOT NULL DEFAULT now(), body text NOT NULL);
CREATE INDEX IF NOT EXISTS forge_device_events_device ON forge_device_events (device_id, seq);
CREATE TABLE IF NOT EXISTS forge_device_data (seq bigserial PRIMARY KEY, device_id text NOT NULL, project_id text NOT NULL, owner_id text NOT NULL, at timestamptz NOT NULL DEFAULT now(), n integer NOT NULL, bytes integer NOT NULL, body text NOT NULL);
CREATE INDEX IF NOT EXISTS forge_device_data_device ON forge_device_data (device_id, seq);
CREATE INDEX IF NOT EXISTS forge_device_data_project ON forge_device_data (project_id, seq);
`;
export const DEVICE_TABLES = ["forge_devices", "forge_device_events", "forge_device_data"] as const;

type FileShape = { version: 1; seq: number; devices: DeviceRow[]; events: EventRow[]; data: DataRow[] };

export function deviceFile() {
  if (process.env.NODE_ENV === "test") {
    if (process.env.FORGE_TEST_DEVICE_FILE) return process.env.FORGE_TEST_DEVICE_FILE;
    if (process.env.FORGE_TEST_DATA_FILE) return path.join(path.dirname(process.env.FORGE_TEST_DATA_FILE), "devices.json");
  }
  const cwd = process.cwd();
  const workspace = path.basename(cwd) === "web" && path.basename(path.dirname(cwd)) === "apps" ? path.resolve(cwd, "../..") : cwd;
  return path.join(workspace, ".data", "devices.json");
}

let queue: Promise<unknown> = Promise.resolve();
function serialized<T>(operation: () => Promise<T>): Promise<T> {
  const next = queue.then(operation, operation);
  queue = next.then(() => undefined, () => undefined);
  return next;
}
async function readAll(): Promise<FileShape> {
  try {
    return JSON.parse(await readFile(/* turbopackIgnore: true */ deviceFile(), "utf8")) as FileShape;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { version: 1, seq: 0, devices: [], events: [], data: [] };
    throw error;
  }
}
async function writeAll(all: FileShape) {
  const file = deviceFile();
  await mkdir(path.dirname(file), { recursive: true });
  const temporary = `${file}.${process.pid}.tmp`;
  await writeFile(temporary, JSON.stringify(all), { encoding: "utf8", mode: 0o600 });
  await rename(temporary, file);
}
const change = <T>(operation: (all: FileShape) => T): Promise<T> => serialized(async () => { const all = await readAll(); const out = operation(all); await writeAll(all); return out; });
const look = async <T>(operation: (all: FileShape) => T): Promise<T> => { await queue; return operation(await readAll()); };

let schema: Promise<void> | null = null;
async function pool() {
  const p = await db();
  schema ??= p.query(DEVICE_SCHEMA).then(() => undefined).catch((error) => { schema = null; throw error; });
  await schema;
  return p;
}
/** 테스트에서 연결을 닫은 뒤 다시 열 때 */
export function forgetDeviceSchema() { schema = null; }

const iso = (value: unknown): string | null => (value == null ? null : new Date(value as string).toISOString());
type Stored = Pick<DeviceRow, "name" | "publicKey" | "ownerSeed" | "mutedKinds" | "contract" | "contractAt">;
const fromPg = (row: Record<string, unknown>): DeviceRow => ({
  id: row.id as string, ownerId: row.owner_id as string, projectId: (row.project_id as string | null) ?? null, tokenHash: (row.token_hash as string | null) ?? null,
  ...(row.data as Stored), createdAt: iso(row.created_at)!, lastSeenAt: iso(row.last_seen_at), revokedAt: iso(row.revoked_at), readSeq: Number(row.read_seq)
});
const storedOf = (d: DeviceRow): Stored => ({ name: d.name, publicKey: d.publicKey, ownerSeed: d.ownerSeed, mutedKinds: d.mutedKinds, contract: d.contract, contractAt: d.contractAt });
const cutoff = (days: number, now = Date.now()) => new Date(now - days * 86_400_000).toISOString();

export class DeviceLimitError extends Error {}

export async function insertDevice(device: DeviceRow): Promise<void> {
  const full = `기기는 한 사람당 ${DEVICE_LIMITS.devicesPerOwner}개까지 만들 수 있어요. 안 쓰는 기기를 끊은 뒤 다시 만들어 주세요.`;
  if (usingPostgres()) {
    const p = await pool();
    // 세는 것과 넣는 것을 한 문장으로: 서버 두 대가 동시에 만들어도 상한을 넘지 않는다
    const done = await p.query(
      `INSERT INTO forge_devices (id, owner_id, project_id, token_hash, data, created_at)
       SELECT $1::text, $2::text, $3::text, $4::text, $5::jsonb, $6::timestamptz WHERE (SELECT count(*) FROM forge_devices WHERE owner_id = $2 AND revoked_at IS NULL) < $7`,
      [device.id, device.ownerId, device.projectId, device.tokenHash, JSON.stringify(storedOf(device)), device.createdAt, DEVICE_LIMITS.devicesPerOwner]);
    if (!done.rowCount) throw new DeviceLimitError(full);
    return;
  }
  await change((all) => {
    if (all.devices.filter((d) => d.ownerId === device.ownerId && !d.revokedAt).length >= DEVICE_LIMITS.devicesPerOwner) throw new DeviceLimitError(full);
    all.devices.push(device);
  });
}

async function queryDevices(where: string, args: unknown[]): Promise<DeviceRow[]> {
  return (await (await pool()).query(`SELECT * FROM forge_devices WHERE ${where} ORDER BY created_at`, args)).rows.map(fromPg);
}

export async function devicesOfOwner(ownerId: string): Promise<DeviceRow[]> {
  if (usingPostgres()) return queryDevices("owner_id = $1", [ownerId]);
  return look((all) => all.devices.filter((d) => d.ownerId === ownerId));
}
/** 알림을 받을 수 있는(끊기지 않은) 기기 */
export async function activeDevices(ownerId?: string): Promise<DeviceRow[]> {
  if (usingPostgres()) return ownerId === undefined ? queryDevices("revoked_at IS NULL", []) : queryDevices("revoked_at IS NULL AND owner_id = $1", [ownerId]);
  return look((all) => all.devices.filter((d) => !d.revokedAt && (ownerId === undefined || d.ownerId === ownerId)));
}
export async function deviceByTokenHash(hash: string): Promise<DeviceRow | null> {
  if (usingPostgres()) return (await queryDevices("token_hash = $1 AND revoked_at IS NULL", [hash]))[0] ?? null;
  return look((all) => all.devices.find((d) => d.tokenHash === hash && !d.revokedAt) ?? null);
}
export async function deviceById(id: string): Promise<DeviceRow | null> {
  if (usingPostgres()) return (await queryDevices("id = $1", [id]))[0] ?? null;
  return look((all) => all.devices.find((d) => d.id === id) ?? null);
}

export type DevicePatch = Partial<Pick<DeviceRow, "name" | "mutedKinds" | "contract" | "contractAt" | "ownerSeed" | "lastSeenAt" | "revokedAt" | "tokenHash">>;
export async function patchDevice(id: string, patch: DevicePatch): Promise<DeviceRow | null> {
  if (usingPostgres()) {
    const p = await pool();
    const data: Partial<Stored> = {};
    for (const key of ["name", "mutedKinds", "contract", "contractAt", "ownerSeed"] as const) if (patch[key] !== undefined) (data as Record<string, unknown>)[key] = patch[key];
    const { rows } = await p.query(
      `UPDATE forge_devices SET data = data || $2::jsonb,
         last_seen_at = CASE WHEN $3::boolean THEN $4::timestamptz ELSE last_seen_at END,
         revoked_at = CASE WHEN $5::boolean THEN $6::timestamptz ELSE revoked_at END,
         token_hash = CASE WHEN $7::boolean THEN $8 ELSE token_hash END
       WHERE id = $1 RETURNING *`,
      [id, JSON.stringify(data), patch.lastSeenAt !== undefined, patch.lastSeenAt ?? null, patch.revokedAt !== undefined, patch.revokedAt ?? null, patch.tokenHash !== undefined, patch.tokenHash ?? null]);
    return rows[0] ? fromPg(rows[0]) : null;
  }
  return change((all) => {
    const device = all.devices.find((d) => d.id === id);
    if (!device) return null;
    Object.assign(device, Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)));
    return { ...device };
  });
}

/** 읽은 위치는 앞으로만 간다 */
export async function advanceRead(id: string, upTo: number): Promise<number> {
  if (usingPostgres()) {
    const { rows } = await (await pool()).query(
      `UPDATE forge_devices SET read_seq = GREATEST(read_seq, LEAST($2::bigint, COALESCE((SELECT max(seq) FROM forge_device_events WHERE device_id = $1), 0))) WHERE id = $1 RETURNING read_seq`, [id, upTo]);
    return Number(rows[0]?.read_seq ?? 0);
  }
  return change((all) => {
    const device = all.devices.find((d) => d.id === id);
    if (!device) return 0;
    const last = Math.max(0, ...all.events.filter((e) => e.deviceId === id).map((e) => e.seq));
    device.readSeq = Math.max(device.readSeq, Math.min(upTo, last));
    return device.readSeq;
  });
}

/** 알림을 쌓는다. 기기마다 상한과 기간을 넘는 것은 그 자리에서 지운다 */
export async function pushEvents(items: Array<{ deviceId: string; body: string }>, at = new Date().toISOString()): Promise<void> {
  if (!items.length) return;
  const ids = [...new Set(items.map((item) => item.deviceId))];
  if (usingPostgres()) {
    const p = await pool();
    await p.query(`INSERT INTO forge_device_events (device_id, at, body) SELECT * FROM unnest($1::text[], $2::timestamptz[], $3::text[])`, [items.map((i) => i.deviceId), items.map(() => at), items.map((i) => i.body)]);
    await p.query(
      `DELETE FROM forge_device_events e WHERE e.device_id = ANY($1::text[]) AND (e.at < $2 OR e.seq <= (
         SELECT seq FROM forge_device_events k WHERE k.device_id = e.device_id ORDER BY seq DESC OFFSET $3 LIMIT 1))`, [ids, cutoff(DEVICE_LIMITS.eventDays), DEVICE_LIMITS.eventsPerDevice]);
    return;
  }
  await change((all) => {
    for (const item of items) all.events.push({ seq: ++all.seq, deviceId: item.deviceId, at, body: item.body });
    const old = cutoff(DEVICE_LIMITS.eventDays);
    for (const id of ids) {
      const mine = all.events.filter((e) => e.deviceId === id);
      const drop = new Set(mine.slice(0, Math.max(0, mine.length - DEVICE_LIMITS.eventsPerDevice)).map((e) => e.seq));
      all.events = all.events.filter((e) => e.deviceId !== id || (!drop.has(e.seq) && e.at >= old));
    }
  });
}

export async function eventsAfter(deviceId: string, after: number, limit: number): Promise<EventRow[]> {
  if (usingPostgres()) {
    const { rows } = await (await pool()).query(`SELECT seq, device_id, at, body FROM forge_device_events WHERE device_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`, [deviceId, after, limit]);
    return rows.map((r) => ({ seq: Number(r.seq), deviceId: r.device_id, at: iso(r.at)!, body: r.body }));
  }
  return look((all) => all.events.filter((e) => e.deviceId === deviceId && e.seq > after).slice(0, limit));
}
/** 조건부 요청에 쓰는 값: 마지막 알림 순번과 안 읽은 수 */
export async function eventHead(deviceId: string, readSeq: number): Promise<{ last: number; unread: number }> {
  if (usingPostgres()) {
    const { rows } = await (await pool()).query(`SELECT COALESCE(max(seq), 0) AS last, count(*) FILTER (WHERE seq > $2) AS unread FROM forge_device_events WHERE device_id = $1`, [deviceId, readSeq]);
    return { last: Number(rows[0].last), unread: Number(rows[0].unread) };
  }
  return look((all) => { const mine = all.events.filter((e) => e.deviceId === deviceId); return { last: Math.max(0, ...mine.map((e) => e.seq)), unread: mine.filter((e) => e.seq > readSeq).length }; });
}

export async function pushData(row: Omit<DataRow, "seq" | "at">, at = new Date().toISOString()): Promise<number> {
  const bytes = Buffer.byteLength(row.body);
  if (usingPostgres()) {
    const p = await pool();
    const { rows } = await p.query(`INSERT INTO forge_device_data (device_id, project_id, owner_id, at, n, bytes, body) VALUES ($1, $2, $3, $4, $5, $6, $7) RETURNING seq`, [row.deviceId, row.projectId, row.ownerId, at, row.n, bytes, row.body]);
    await p.query(
      `DELETE FROM forge_device_data WHERE device_id = $1 AND (at < $2 OR seq IN (
         SELECT seq FROM (SELECT seq, sum(bytes) OVER (ORDER BY seq DESC) AS total FROM forge_device_data WHERE device_id = $1) t WHERE total > $3))`, [row.deviceId, cutoff(DEVICE_LIMITS.dataDays), DEVICE_LIMITS.dataBytesPerDevice]);
    return Number(rows[0].seq);
  }
  return change((all) => {
    const seq = ++all.seq;
    all.data.push({ ...row, seq, at });
    const old = cutoff(DEVICE_LIMITS.dataDays);
    let total = 0;
    const keep = new Set<number>();
    for (const item of all.data.filter((d) => d.deviceId === row.deviceId).reverse()) {
      total += Buffer.byteLength(item.body);
      if (total <= DEVICE_LIMITS.dataBytesPerDevice && item.at >= old) keep.add(item.seq);
    }
    all.data = all.data.filter((d) => d.deviceId !== row.deviceId || keep.has(d.seq));
    return seq;
  });
}

/** after 뒤의 묶음을 오래된 것부터. after가 음수면 가장 최근 limit개 */
export async function dataAfter(projectId: string, ownerId: string, after: number, limit: number): Promise<DataRow[]> {
  const old = cutoff(DEVICE_LIMITS.dataDays);
  if (usingPostgres()) {
    const sql = after < 0
      ? `SELECT * FROM (SELECT * FROM forge_device_data WHERE project_id = $1 AND owner_id = $2 AND at >= $4 AND seq > $3 ORDER BY seq DESC LIMIT $5) t ORDER BY seq`
      : `SELECT * FROM forge_device_data WHERE project_id = $1 AND owner_id = $2 AND at >= $4 AND seq > $3 ORDER BY seq LIMIT $5`;
    const { rows } = await (await pool()).query(sql, [projectId, ownerId, after, old, limit]);
    return rows.map((r) => ({ seq: Number(r.seq), deviceId: r.device_id, projectId: r.project_id, ownerId: r.owner_id, at: iso(r.at)!, n: r.n, body: r.body }));
  }
  return look((all) => {
    const mine = all.data.filter((d) => d.projectId === projectId && d.ownerId === ownerId && d.at >= old && d.seq > after);
    return after < 0 ? mine.slice(-limit) : mine.slice(0, limit);
  });
}

export async function clearData(projectId: string, ownerId: string): Promise<void> {
  if (usingPostgres()) { await (await pool()).query(`DELETE FROM forge_device_data WHERE project_id = $1 AND owner_id = $2`, [projectId, ownerId]); return; }
  await change((all) => { all.data = all.data.filter((d) => !(d.projectId === projectId && d.ownerId === ownerId)); });
}
export async function clearEvents(deviceId: string): Promise<void> {
  if (usingPostgres()) { await (await pool()).query(`DELETE FROM forge_device_events WHERE device_id = $1`, [deviceId]); return; }
  await change((all) => { all.events = all.events.filter((e) => e.deviceId !== deviceId); });
}

/** 탈퇴: 그 사람의 기기·알림·값을 모두 지운다 */
export async function deleteOwnerDevices(ownerId: string): Promise<number> {
  if (usingPostgres()) {
    const p = await pool();
    await p.query(`DELETE FROM forge_device_events WHERE device_id IN (SELECT id FROM forge_devices WHERE owner_id = $1)`, [ownerId]);
    await p.query(`DELETE FROM forge_device_data WHERE owner_id = $1`, [ownerId]);
    return (await p.query(`DELETE FROM forge_devices WHERE owner_id = $1`, [ownerId])).rowCount ?? 0;
  }
  return change((all) => {
    const gone = new Set(all.devices.filter((d) => d.ownerId === ownerId).map((d) => d.id));
    all.devices = all.devices.filter((d) => !gone.has(d.id));
    all.events = all.events.filter((e) => !gone.has(e.deviceId));
    all.data = all.data.filter((d) => d.ownerId !== ownerId);
    return gone.size;
  });
}
/** 프로젝트 삭제: 그 프로젝트에 묶인 기기와 그 기기의 알림·값을 지운다 */
export async function deleteProjectDevices(projectId: string, ownerId: string): Promise<number> {
  if (usingPostgres()) {
    const p = await pool();
    await p.query(`DELETE FROM forge_device_events WHERE device_id IN (SELECT id FROM forge_devices WHERE project_id = $1 AND owner_id = $2)`, [projectId, ownerId]);
    await p.query(`DELETE FROM forge_device_data WHERE project_id = $1 AND owner_id = $2`, [projectId, ownerId]);
    return (await p.query(`DELETE FROM forge_devices WHERE project_id = $1 AND owner_id = $2`, [projectId, ownerId])).rowCount ?? 0;
  }
  return change((all) => {
    const gone = new Set(all.devices.filter((d) => d.projectId === projectId && d.ownerId === ownerId).map((d) => d.id));
    all.devices = all.devices.filter((d) => !gone.has(d.id));
    all.events = all.events.filter((e) => !gone.has(e.deviceId));
    all.data = all.data.filter((d) => !(d.projectId === projectId && d.ownerId === ownerId));
    return gone.size;
  });
}

/** 저장된 자리에 무엇이 글자 그대로 있는지 보는 테스트용 */
export async function deviceStoreText(): Promise<string> {
  if (usingPostgres()) { const p = await pool(); return (await Promise.all(DEVICE_TABLES.map(async (t) => JSON.stringify((await p.query(`SELECT * FROM ${t}`)).rows)))).join("\n"); }
  return look((all) => JSON.stringify(all));
}
