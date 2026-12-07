import { randomUUID } from "node:crypto";
import type { DataContract } from "../project-types";
import { getActiveUser } from "../users";
import { open, seal, type Vault } from "../vault";
import { newDeviceToken, openWith, operatorKey, publicKeyOf, sealTo, seedFromToken, tokenHash, TOKEN_PREFIX } from "./crypto";
import { checkLines, INGEST_LIMITS, type DataLine, type IngestResult } from "./data";
import { contractLabel, eventLabel, KIND_INFO, NOTICE_KINDS, type ContractCopy, type DeviceNotice, type NoticeKind } from "./notify";
import { advanceRead, dataAfter, deviceById, deviceByTokenHash, devicesOfOwner, eventHead, eventsAfter, insertDevice, OPERATOR_OWNER, patchDevice, pushData, clearEvents, type DeviceRow } from "./store";

// 기기 등록과 기기 열쇠가 할 수 있는 일.
//
// 기기 열쇠의 범위는 이 파일이 내보내는 것이 전부다: 그 기기의 알림 읽기·읽음 처리, 묶인 프로젝트로
// 데이터 보내기. 프로젝트를 읽거나 고치는 함수, 대화·계정 정보를 주는 함수는 여기에 없고,
// 기기 요청에는 사람의 데이터 키(vault)가 없어서 다른 저장소를 불러도 봉인된 기록이 열리지 않는다.

export const DEVICE_SCOPES = ["notifications:read", "data:write"] as const;
export const READ_LIMITS = { defaultItems: 5, maxItems: 20, defaultBytes: 2048, maxBytes: 8192 } as const;

/** 화면과 AI 도구에 보여도 되는 모습. 열쇠·해시·키는 없다 */
export type PublicDevice = { id: string; name: string; projectId: string | null; kinds: Record<NoticeKind, boolean>; createdAt: string; lastSeenAt: string | null; revokedAt: string | null; hasContract: boolean };

export function kindsFor(ownerId: string): NoticeKind[] {
  return NOTICE_KINDS.filter((kind) => !KIND_INFO[kind].operatorOnly || ownerId === OPERATOR_OWNER);
}
export function publicDevice(device: DeviceRow): PublicDevice {
  return {
    id: device.id, name: device.name, projectId: device.projectId, createdAt: device.createdAt, lastSeenAt: device.lastSeenAt, revokedAt: device.revokedAt, hasContract: !!device.contract,
    kinds: Object.fromEntries(kindsFor(device.ownerId).map((kind) => [kind, !device.mutedKinds.includes(kind)])) as Record<NoticeKind, boolean>
  };
}

const seedLabel = (id: string, ownerId: string) => `device-seed:${id}:${ownerId}`;
const copyOf = (contract: DataContract | null | undefined): ContractCopy | null => (contract ? { format: contract.format, messages: contract.messages, updatedAt: contract.updatedAt } : null);

/** 주인이 화면에서 쓰는 키: 참여자는 데이터 키, 운영자는 SESSION_SECRET에서 만든 키 */
export type Owner = { ownerId: string; key: Buffer };
export function ownerOf(viewer: { kind: "operator" } | { kind: "user"; vault: Vault }): Owner | null {
  if (viewer.kind === "user") return { ownerId: viewer.vault.ownerId, key: viewer.vault.key };
  const key = operatorKey();
  return key ? { ownerId: OPERATOR_OWNER, key } : null;
}

/** 기기를 만든다. 열쇠(token)는 이 결과에서만 볼 수 있고 서버에는 해시만 남는다 */
export async function createDevice(owner: Owner, input: { name: string; projectId: string | null; mutedKinds?: NoticeKind[]; contract?: DataContract | null }): Promise<{ device: PublicDevice; token: string }> {
  const id = randomUUID();
  const token = newDeviceToken();
  const seed = seedFromToken(token, id);
  const publicKey = publicKeyOf(seed);
  const copy = input.projectId ? copyOf(input.contract) : null;
  const row: DeviceRow = {
    id, ownerId: owner.ownerId, projectId: input.projectId, name: input.name, tokenHash: tokenHash(token), publicKey,
    ownerSeed: seal(seed.toString("base64url"), owner.key, seedLabel(id, owner.ownerId)),
    mutedKinds: (input.mutedKinds ?? []).filter((kind) => kindsFor(owner.ownerId).includes(kind)),
    contract: copy ? sealTo(publicKey, copy, contractLabel(id)) : null, contractAt: copy?.updatedAt ?? null,
    createdAt: new Date().toISOString(), lastSeenAt: null, revokedAt: null, readSeq: 0
  };
  await insertDevice(row);
  return { device: publicDevice(row), token };
}

export async function listDevices(ownerId: string): Promise<PublicDevice[]> {
  return (await devicesOfOwner(ownerId)).map(publicDevice);
}

async function owned(id: string, ownerId: string): Promise<DeviceRow | null> {
  const device = await deviceById(id);
  return device && device.ownerId === ownerId ? device : null;
}

export async function updateDevice(id: string, ownerId: string, change: { name?: string; kinds?: Partial<Record<NoticeKind, boolean>> }): Promise<PublicDevice | null> {
  const device = await owned(id, ownerId);
  if (!device) return null;
  const muted = new Set(device.mutedKinds);
  for (const [kind, on] of Object.entries(change.kinds ?? {})) { if (!kindsFor(ownerId).includes(kind as NoticeKind)) continue; if (on) muted.delete(kind); else muted.add(kind); }
  const next = await patchDevice(id, { ...(change.name ? { name: change.name } : {}), mutedKinds: [...muted] });
  return next ? publicDevice(next) : null;
}

/** 끊기: 열쇠 해시를 지워 그 열쇠로는 다시 못 들어오게 하고, 쌓여 있던 알림도 지운다. 되돌릴 수 없다 */
export async function revokeDevice(id: string, ownerId: string): Promise<PublicDevice | null> {
  const device = await owned(id, ownerId);
  if (!device) return null;
  const next = await patchDevice(id, { tokenHash: null, revokedAt: device.revokedAt ?? new Date().toISOString(), contract: null, contractAt: null });
  await clearEvents(id);
  return next ? publicDevice(next) : null;
}

/** 링크(열쇠)를 바꿀 때: 씨앗 사본을 새 키로 다시 잠근다 */
export async function rekeyOwnerDevices(from: Vault, to: Vault): Promise<void> {
  for (const device of await devicesOfOwner(from.ownerId)) {
    const seed = open<string>(device.ownerSeed, from.key, seedLabel(device.id, device.ownerId));
    if (seed) await patchDevice(device.id, { ownerSeed: seal(seed, to.key, seedLabel(device.id, device.ownerId)) });
  }
}

// ── 기기 쪽 ─────────────────────────────────────────────────────────

export type DeviceSession = { device: DeviceRow; seed: Buffer };

/** Authorization: Bearer dgk_… 로 온 기기를 확인한다. 끊긴 기기·모르는 열쇠는 null */
export async function authDevice(authorization: string | null): Promise<DeviceSession | null> {
  const token = (authorization ?? "").match(/^Bearer\s+(\S+)$/i)?.[1];
  if (!token || !token.startsWith(TOKEN_PREFIX) || token.length > 80) return null;
  const device = await deviceByTokenHash(tokenHash(token));
  if (!device) return null;
  // 주인의 계정이 멈췄거나 지워졌으면 기기도 들어오지 못한다
  if (device.ownerId !== OPERATOR_OWNER && !(await getActiveUser(device.ownerId))) return null;
  return { device, seed: seedFromToken(token, device.id) };
}

/** 마지막 접속 시각. 1분에 한 번만 쓴다(묻는 요청마다 쓰지 않게) */
export async function touchDevice(device: DeviceRow, now = Date.now()): Promise<void> {
  if (device.lastSeenAt && now - new Date(device.lastSeenAt).getTime() < 60_000) return;
  await patchDevice(device.id, { lastSeenAt: new Date(now).toISOString() });
}

export type WireNotice = DeviceNotice & { seq: number };
export type NoticePage = { items: WireNotice[]; next: number; last: number; unread: number; more: boolean };

/**
 * after 뒤의 알림을 읽는다. after를 안 주면 읽음 처리한 자리 뒤부터.
 * 작은 기기의 메모리에 맞게 건수(limit)와 본문 크기(maxBytes)로 자른다. 잘렸으면 more=true이고 next부터 다시 물으면 된다.
 */
export async function readNotices(session: DeviceSession, options: { after?: number; limit?: number; maxBytes?: number } = {}): Promise<NoticePage> {
  const { device, seed } = session;
  const after = options.after ?? device.readSeq;
  const limit = Math.max(1, Math.min(READ_LIMITS.maxItems, options.limit ?? READ_LIMITS.defaultItems));
  const maxBytes = Math.max(256, Math.min(READ_LIMITS.maxBytes, options.maxBytes ?? READ_LIMITS.defaultBytes));
  const rows = await eventsAfter(device.id, after, limit + 1);
  const head = await eventHead(device.id, device.readSeq);
  const items: WireNotice[] = [];
  let next = after, bytes = 80, more = rows.length > limit;
  for (const row of rows.slice(0, limit)) {
    const notice = openWith<DeviceNotice>(seed, row.body, eventLabel(device.id));
    if (notice) {
      const item = { seq: row.seq, ...notice };
      const size = Buffer.byteLength(JSON.stringify(item)) + 1;
      if (items.length && bytes + size > maxBytes) { more = true; break; }
      bytes += size;
      items.push(item);
    }
    next = row.seq;
  }
  return { items, next, last: head.last, unread: head.unread, more };
}

export async function markRead(session: DeviceSession, upTo: number): Promise<number> {
  return advanceRead(session.device.id, upTo);
}

export type IngestOutcome = { status: "ok"; result: IngestResult; seq: number | null } | { status: "no_project" | "no_contract" };
const dataLabel = (deviceId: string) => `data:${deviceId}`;

/** 기기가 보낸 줄을 약속으로 검사하고 맞는 줄(과 표시용으로 틀린 줄 몇 개)을 잠가서 쌓는다 */
export async function ingest(session: DeviceSession, lines: string[]): Promise<IngestOutcome> {
  const { device, seed } = session;
  if (!device.projectId) return { status: "no_project" };
  const contract = device.contract ? openWith<ContractCopy>(seed, device.contract, contractLabel(device.id)) : null;
  if (!contract) return { status: "no_contract" };
  const result = checkLines(contract, lines.slice(0, INGEST_LIMITS.linesPerPost));
  if (!result.lines.length) return { status: "ok", result, seq: null };
  const seq = await pushData({ deviceId: device.id, projectId: device.projectId, ownerId: device.ownerId, n: result.lines.length, body: sealTo(device.publicKey, result.lines, dataLabel(device.id)) });
  return { status: "ok", result, seq };
}

// ── 주인 쪽: 화면에서 값 보기 ───────────────────────────────────────

export type DataBatch = { seq: number; deviceId: string; at: string; lines: DataLine[] };

/** 프로젝트의 기기들이 보낸 값을 연다. after가 음수면 가장 최근 limit묶음 */
export async function readData(owner: Owner, projectId: string, after: number, limit: number): Promise<{ batches: DataBatch[]; next: number }> {
  const rows = await dataAfter(projectId, owner.ownerId, after, limit);
  const seeds = new Map<string, Buffer | null>();
  const devices = rows.length ? await devicesOfOwner(owner.ownerId) : [];
  const batches: DataBatch[] = [];
  for (const row of rows) {
    if (!seeds.has(row.deviceId)) {
      const device = devices.find((d) => d.id === row.deviceId);
      const raw = device ? open<string>(device.ownerSeed, owner.key, seedLabel(device.id, device.ownerId)) : null;
      seeds.set(row.deviceId, raw ? Buffer.from(raw, "base64url") : null);
    }
    const seed = seeds.get(row.deviceId);
    const lines = seed ? openWith<DataLine[]>(seed, row.body, dataLabel(row.deviceId)) : null;
    if (lines) batches.push({ seq: row.seq, deviceId: row.deviceId, at: row.at, lines });
  }
  return { batches, next: rows.length ? rows[rows.length - 1].seq : Math.max(after, 0) };
}
