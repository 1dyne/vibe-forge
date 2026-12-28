import { createCipheriv, createDecipheriv, createHash, hkdfSync, randomBytes, randomUUID } from "node:crypto";
import { regionOutputs } from "../housing";
import { annotateProject, mutateProject } from "../local-project-store";
import type { LocalProject } from "../project-types";
import { analyzeUpload, formatOf, UPLOAD_LIMITS } from "./analyze";
import { convertFormatOf, convertToStl } from "./convert";
import { handName, plainNotes, refuseProgram, refuseSecret } from "./hand-rules";
import { analyzeHollow } from "./hollow";
import { deleteUpload, linkUpload, processOf } from "./service";
import { getUpload, newKey, putUpload, removeUpload } from "./store";
import { hollowedBytes, hollowedIds, UploadError, type PendingFile, type ShapeUpload, type UploadFinding } from "./types";

// AI가 만든 파일을 넘기는 길 (put_project_file). 사람이 올린 외형 파일과 같은 저장소(store.ts)·같은 목록(project.uploads)에 둔다.
//   - 받아서 저장하고, 검사는 그 결과에 돌린다. 읽지 못하거나 닫히지 않은 메시도 저장하고 무엇이 문제인지 붙인다.
//   - STL·3MF·GLB·OBJ·STEP은 사람이 올린 파일과 같은 길(analyzeUpload)로 읽고, 나머지는 보관만 한다(format "file").
//   - 거절하는 것: 실행 파일, 비밀 열쇠, 크기·개수 상한. 프로젝트 주인인지는 부르는 쪽(도구)이 먼저 본다.
// 큰 파일은 셋 가운데 하나로 온다: 한 번에, 여러 조각으로(parts), 한 번 쓰는 주소로(address, app/api/helper/files).

export const HAND_LIMITS = {
  /** 한 번의 호출에 담을 수 있는 글자 수 (글이든 base64든) */
  callChars: 12_000_000,
  maxParts: 500,
  /** 받는 중인 파일의 수와, 기다려 주는 시간 */
  pending: 6,
  partsMs: 24 * 60 * 60_000,
  addressMs: 15 * 60_000
};
const MB = (n: number) => `${Math.floor(n / 1_000_000)}MB`;

function tooBig(size: number) {
  const max = UPLOAD_LIMITS.handFileBytes();
  if (size > max) throw new UploadError(`파일 하나는 ${MB(max)}까지예요 (지금 ${(size / 1_000_000).toFixed(1)}MB). 삼각형 수를 줄이거나 나눠 주세요.`, 413);
}
const heldBytes = (list: ShapeUpload[]) => list.reduce((s, u) => s + u.bytes + hollowedBytes(u.hollowed), 0);
function room(list: ShapeUpload[], adding: number[]) {
  if (list.length + adding.length > UPLOAD_LIMITS.perProject()) throw new UploadError(`파일은 프로젝트마다 ${UPLOAD_LIMITS.perProject()}개까지예요. 네가 올린 파일 가운데 안 쓰는 것은 remove로 지우고, 사람이 올린 것은 사람에게 물어봐 주세요.`, 409);
  if (heldBytes(list) + adding.reduce((s, n) => s + n, 0) > UPLOAD_LIMITS.projectBytes()) throw new UploadError(`이 프로젝트의 파일 합계가 ${MB(UPLOAD_LIMITS.projectBytes())}를 넘어요. 안 쓰는 파일을 지운 뒤 다시 보내 주세요.`, 413);
}

type Read = { name: string; bytes: Uint8Array; fields: Pick<ShapeUpload, "format" | "measure" | "findings" | "skipped"> & Partial<Pick<ShapeUpload, "note" | "hollow" | "convertedFrom">>; keepOriginal: boolean };
/** 읽고 잰다. 메시로 읽지 못하면 거절하지 않고, 보관만 하는 파일로 두면서 이유를 붙인다 */
export function readHandFile(project: LocalProject, name: string, bytes: Uint8Array): Read {
  const plain = (extra: UploadFinding[] = []): Read => { const { note, findings } = plainNotes(name, bytes); return { name, bytes, fields: { format: "file", measure: null, findings: [...extra, ...findings], skipped: [], note: extra.length ? "검사하지 못했어요. 보관과 내려받기만 해요." : note }, keepOriginal: false }; };
  const from = convertFormatOf(name);
  if (!from && !formatOf(name)) return plain();
  try {
    if (bytes.length > UPLOAD_LIMITS.fileBytes()) throw new UploadError(`${MB(UPLOAD_LIMITS.fileBytes())}가 넘어서 읽지 않았어요. 삼각형 수를 줄이면 검사하고 3D로 보여 줘요.`);
    const made = from ? convertToStl(name, bytes, UPLOAD_LIMITS.triangles()) : { name, bytes };
    if (made.bytes.length > UPLOAD_LIMITS.fileBytes()) throw new UploadError(`STL로 바꾸면 ${MB(UPLOAD_LIMITS.fileBytes())}가 넘어서 읽지 않았어요.`);
    const a = analyzeUpload(made.name, made.bytes, processOf(project));
    return { name: made.name, bytes: made.bytes, keepOriginal: !!from, fields: {
      format: a.format, measure: a.measure, findings: a.findings, skipped: a.skipped, ...(a.note ? { note: a.note } : {}),
      ...(a.mesh && a.measure ? { hollow: analyzeHollow(a.mesh, a.measure.volumeMm3 != null) } : {}), ...(from ? { convertedFrom: from } : {})
    } };
  } catch (error) {
    if (!(error instanceof UploadError)) throw error;
    // 읽는 코드의 영어 설명은 근거로만 남긴다 (사람에게는 우리말만)
    const raw = / \(([^()가-힣]+)\)$/.exec(error.message);
    return plain([{ ruleId: "mesh-unread", severity: "warning", message: `3D로 읽지 못했어요. ${raw ? error.message.slice(0, raw.index) : error.message}`, evidence: raw?.[1] ?? name, fix: "대화에서 파일을 고쳐 달라고 말해 주세요." }]);
  }
}

/** 같은 이름이 있으면 body-2.stl처럼 번호를 붙인다 */
function freeName(name: string, list: ShapeUpload[]): string {
  const taken = new Set(list.map((u) => u.name.toLowerCase()));
  if (!taken.has(name.toLowerCase())) return name;
  const dot = name.lastIndexOf(".");
  for (let n = 2; ; n++) { const next = `${name.slice(0, dot)}-${n}${name.slice(dot)}`; if (!taken.has(next.toLowerCase())) return next; }
}

export type HandInput = { filename: string; what?: string; replace?: boolean; regionId?: string | null; originFileId?: string | null };
export type HandResult = { project: LocalProject; upload: ShapeUpload; notes: string[]; same?: boolean };

/** 다 온 파일을 검사하고 저장한다 */
export async function saveHandFile(project: LocalProject, input: HandInput, bytes: Uint8Array): Promise<HandResult> {
  const asked = handName(input.filename);
  if (!bytes.length) throw new UploadError("빈 파일이에요.");
  tooBig(bytes.length); refuseProgram(bytes); refuseSecret(bytes);
  const read = readHandFile(project, asked, bytes);
  const list = project.uploads ?? [], notes: string[] = [];
  const sha256 = createHash("sha256").update(read.bytes).digest("hex");
  const twin = list.find((u) => u.name === read.name && u.sha256 === sha256);
  if (twin) { const linked = await link(project, twin.id, input, notes); return { project: linked, upload: linked.uploads!.find((u) => u.id === twin.id)!, notes: ["같은 이름의 같은 파일이 이미 있어서 그대로 뒀어요.", ...notes], same: true }; }
  const old = input.replace ? list.find((u) => u.name === read.name && u.by === "ai") : undefined;
  if (input.replace && !old && list.some((u) => u.name === read.name)) notes.push("같은 이름의 파일은 사람이 올린 것이라 바꾸지 않고, 새 파일로 저장했어요.");
  const dropped = old ? [old.id, ...(old.originalId ? [old.originalId] : [])] : [];
  const rest = list.filter((u) => !dropped.includes(u.id));
  room(rest, [read.bytes.length, ...(read.keepOriginal ? [bytes.length] : [])]);
  const now = new Date().toISOString(), what = input.what?.trim();
  const make = (name: string, body: Uint8Array, fields: Read["fields"], reuse?: ShapeUpload): ShapeUpload => ({
    id: reuse?.id ?? randomUUID(), name, bytes: body.length, sha256: createHash("sha256").update(body).digest("hex"), key: reuse?.key ?? newKey(), uploadedAt: now, by: "ai", ...fields,
    ...(what ? { what } : reuse?.what ? { what: reuse.what } : {}), ...(reuse ? { version: (reuse.version ?? 1) + 1 } : {}),
    ...(reuse?.regionId ? { regionId: reuse.regionId } : {}), ...(reuse?.originFileId ? { originFileId: reuse.originFileId } : {})
  });
  const upload = make(freeName(read.name, rest), read.bytes, read.fields, old);
  // GLB·OBJ는 STL로 바꾸면 색·재질이 빠진다. 만든 파일을 잃지 않게 원래 파일도 그대로 둔다
  const original = read.keepOriginal ? make(freeName(asked, [...rest, upload]), bytes, { format: "file", measure: null, findings: [], skipped: [], note: `${upload.name}으로 바꿔 검사했어요. 이것은 바꾸기 전의 원래 파일이에요.` }) : null;
  if (original) upload.originalId = original.id;
  const before = old ? await getUpload(project.id, old.id, old.key) : null;
  const put = (u: ShapeUpload, body: Uint8Array) => putUpload({ projectId: project.id, ownerId: project.ownerId ?? null, id: u.id, key: u.key, bytes: body });
  await put(upload, read.bytes);
  let updated: LocalProject;
  try {
    if (original) await put(original, bytes);
    updated = await mutateProject(project.id, (p) => {
      const kept = (p.uploads ?? []).filter((u) => !dropped.includes(u.id));
      room(kept, [upload.bytes, ...(original ? [original.bytes] : [])]); // 그 사이에 다른 파일이 들어왔을 수 있다
      p.uploads = [...kept, upload, ...(original ? [original] : [])];
      if (old) refreshSketches(p, upload);
      if (p.housing) p.housing = { ...p.housing, regions: p.housing.regions.map((r) => ({ ...r, outputs: regionOutputs(r, p) })) };
    });
  } catch (error) {
    if (old && before) await put(old, before).catch(() => {}); else await removeUpload(project.id, upload.id).catch(() => {});
    if (original) await removeUpload(project.id, original.id).catch(() => {});
    throw error;
  }
  for (const id of [...dropped.slice(1), ...hollowedIds(old?.hollowed)]) await removeUpload(project.id, id).catch(() => {});
  if (old?.hollowed) notes.push("전에 속을 비워 만든 파일은 옛 모양이라 지웠어요. 필요하면 사람이 다시 '속 비우기'를 눌러야 해요.");
  if (!old && upload.name !== read.name) notes.push(`같은 이름이 있어서 '${upload.name}'으로 저장했어요. 바꿔 넣으려면 replace: true로 보내 주세요.`);
  if (original) notes.push(`3D로 보여 주려고 STL로 바꿨고, 원래 파일 '${original.name}'도 그대로 뒀어요.`);
  updated = await link(updated, upload.id, input, notes);
  return { project: updated, upload: updated.uploads!.find((u) => u.id === upload.id)!, notes };
}

/** 부위에 잇는 데 실패해도 파일은 이미 저장돼 있다. 이유만 알린다 */
async function link(project: LocalProject, uploadId: string, input: HandInput, notes: string[]): Promise<LocalProject> {
  if (input.regionId === undefined && input.originFileId === undefined) return project;
  try { const next = await mutateProject(project.id, (p) => { linkUpload(p, uploadId, input.regionId, input.originFileId); }); if (input.regionId) notes.push(`하우징 부위 '${next.housing?.regions.find((r) => r.id === input.regionId)?.name ?? input.regionId}'의 제작 파일로 이었어요.`); return next; }
  catch (error) { if (!(error instanceof UploadError)) throw error; notes.push(`파일은 저장했지만 잇지 못했어요: ${error.message}`); return project; }
}

/** 바꿔 넣은 메시가 스케치에 서 있으면 바닥 가운데와 크기를 새 파일에 맞춘다 */
function refreshSketches(p: LocalProject, u: ShapeUpload) {
  const m = u.measure;
  if (!m) return;
  for (const c of p.concepts ?? []) for (const a of c.assets ?? []) if (a.upload?.id === u.id) {
    a.upload.origin = [(m.bboxMin[0] + m.bboxMax[0]) / 2, (m.bboxMin[1] + m.bboxMax[1]) / 2, m.bboxMin[2]];
    a.sizeMm = m.sizeMm.map((v) => Math.round(v * a.upload!.scale)) as [number, number, number];
  }
}

/** AI는 자기가 올린 파일만 지운다 */
export async function removeHandFile(project: LocalProject, ref: string): Promise<{ project: LocalProject; name: string }> {
  const found = (project.uploads ?? []).find((u) => u.id === ref || u.name === ref);
  if (!found) throw new UploadError("그 파일을 찾을 수 없어요. list_shape_uploads로 id를 확인해 주세요.", 404);
  if (found.by !== "ai") throw new UploadError("사람이 올린 파일은 네가 지울 수 없어요. 사람이 화면에서 지워요.", 403);
  return { project: await deleteUpload(project.id, found.id), name: found.name };
}

// ── 여러 조각으로 ─────────────────────────────────────────────────────

const pendingBlobs = (f: PendingFile) => f.kind === "address" ? [f.id] : Object.values(f.parts ?? {}).map((x) => x.id);
/** 때가 지난 것과 준 id를 지운다 */
async function clearPending(project: LocalProject, done?: string): Promise<LocalProject> {
  const gone = (project.filesPending ?? []).filter((f) => f.id === done || Date.parse(f.expiresAt) < Date.now());
  if (!gone.length) return project;
  const ids = new Set(gone.map((f) => f.id));
  const next = await annotateProject(project.id, (p) => { p.filesPending = (p.filesPending ?? []).filter((f) => !ids.has(f.id)); if (!p.filesPending.length) delete p.filesPending; });
  for (const id of gone.flatMap(pendingBlobs)) await removeUpload(project.id, id).catch(() => {});
  return next ?? project;
}
const busy = () => new UploadError(`받는 중인 파일이 ${HAND_LIMITS.pending}개예요. 하나를 끝까지 보낸 뒤 다시 해 주세요.`, 409);

export function decode(encoding: "text" | "base64", raw: string): Uint8Array {
  if (encoding === "text") return new TextEncoder().encode(raw);
  const body = raw.replace(/^data:[^,]*,/, "").replace(/\s+/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]*={0,2}$/.test(body) || body.replace(/=+$/, "").length % 4 === 1) throw new UploadError("base64로 읽히지 않아요. 글자가 빠졌거나 잘렸어요. 다시 보내 주세요.");
  return new Uint8Array(Buffer.from(body, "base64"));
}

export type PartInput = { filename: string; encoding: "text" | "base64"; content: string; n: number; of: number };
/** 조각 하나를 받는다. 다 모였으면 파일 바이트를 돌려준다 (저장은 saveHandFile) */
export async function takePart(start: LocalProject, input: PartInput): Promise<{ project: LocalProject; bytes: Uint8Array | null; missing: number[]; pendingId: string }> {
  const name = handName(input.filename);
  if (input.n > input.of) throw new UploadError("part의 n은 of보다 클 수 없어요.");
  let project = await clearPending(start);
  const had = (project.filesPending ?? []).find((f) => f.kind === "parts" && f.name === name);
  // 조각 수나 보내는 방법이 달라졌으면 처음부터 다시 받는다
  if (had && (had.of !== input.of || had.encoding !== input.encoding)) project = await clearPending(project, had.id);
  const now = (project.filesPending ?? []).find((f) => f.kind === "parts" && f.name === name);
  if (!now && (project.filesPending ?? []).length >= HAND_LIMITS.pending) throw busy();
  const key = now?.key ?? newKey(), pendingId = now?.id ?? randomUUID(), blob = randomUUID();
  const others = Object.entries(now?.parts ?? {}).filter(([n]) => Number(n) !== input.n).reduce((s, [, x]) => s + x.chars, 0);
  const ratio = input.encoding === "base64" ? 0.75 : 1;
  tooBig(Math.floor((others + input.content.length) * ratio) - 2);
  // JSON으로 감싸 두면 글자 가운데에서 잘린 조각도 이어 붙였을 때 원래대로 돌아온다
  await putUpload({ projectId: project.id, ownerId: project.ownerId ?? null, id: blob, key, bytes: new TextEncoder().encode(JSON.stringify(input.content)) });
  let replaced: string | undefined;
  const next = await annotateProject(project.id, (p) => {
    let f = (p.filesPending ??= []).find((x) => x.id === pendingId);
    if (!f) p.filesPending.push(f = { id: pendingId, name, key, kind: "parts", of: input.of, encoding: input.encoding, parts: {}, expiresAt: "" });
    replaced = f.parts![input.n]?.id;
    f.parts![input.n] = { id: blob, chars: input.content.length };
    f.expiresAt = new Date(Date.now() + HAND_LIMITS.partsMs).toISOString();
  });
  if (replaced) await removeUpload(project.id, replaced).catch(() => {});
  if (!next) throw new UploadError("프로젝트를 찾을 수 없어요.", 404);
  const f = next.filesPending!.find((x) => x.id === pendingId)!;
  const missing = Array.from({ length: input.of }, (_, i) => i + 1).filter((n) => !f.parts![n]);
  if (missing.length) return { project: next, bytes: null, missing, pendingId };
  const chunks: string[] = [];
  for (let n = 1; n <= input.of; n++) {
    const body = await getUpload(project.id, f.parts![n].id, key);
    if (!body) throw new UploadError(`${n}번째 조각을 열지 못했어요. 그 조각을 다시 보내 주세요.`, 410);
    chunks.push(JSON.parse(body.toString("utf8")) as string);
  }
  return { project: next, bytes: decode(input.encoding, chunks.join("")), missing, pendingId };
}
export const finishPending = clearPending;

// ── 한 번 쓰는 주소로 ───────────────────────────────────────────────
// 셸을 쓰는 AI(커넥터·연결 앱)는 파일을 글자로 옮겨 적지 않고 curl로 바로 보낸다.
// 표(token)에는 어느 자리에 어떤 열쇠로 잠가 둘지만 봉해 넣는다. 받는 쪽(app/api/helper/files)은 프로젝트 기록을 열지 못하고,
// 빈 자리표시가 남아 있는 동안 딱 한 번만 채운다. 검사와 저장은 AI가 sent로 다시 부를 때 주인 확인을 거친 도구가 한다.

type Ticket = { p: string; o: string | null; i: string; k: string; e: number };
const ticketKey = () => { const secret = process.env.SESSION_SECRET; return secret ? Buffer.from(hkdfSync("sha256", secret, "dalgeurak-file-ticket", "v1", 32)) : null; };
function sealTicket(t: Ticket): string | null {
  const key = ticketKey(); if (!key) return null;
  const iv = randomBytes(12), c = createCipheriv("aes-256-gcm", key, iv);
  const body = Buffer.concat([c.update(JSON.stringify(t), "utf8"), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString("base64url");
}
function openTicket(token: string): Ticket | null {
  const key = ticketKey(); if (!key || !/^[A-Za-z0-9_-]{60,1000}$/.test(token)) return null;
  try { const raw = Buffer.from(token, "base64url"), d = createDecipheriv("aes-256-gcm", key, raw.subarray(0, 12)); d.setAuthTag(raw.subarray(12, 28)); return JSON.parse(Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString("utf8")) as Ticket; } catch { return null; }
}

export async function openAddress(start: LocalProject, filename: string): Promise<{ id: string; token: string; expiresAt: string }> {
  const name = handName(filename), project = await clearPending(start);
  if ((project.filesPending ?? []).length >= HAND_LIMITS.pending) throw busy();
  room(project.uploads ?? [], [1]);
  const id = randomUUID(), key = newKey(), end = Date.now() + HAND_LIMITS.addressMs, expiresAt = new Date(end).toISOString();
  const token = sealTicket({ p: project.id, o: project.ownerId ?? null, i: id, k: key, e: end });
  if (!token) throw new UploadError("이 서버에서는 주소로 받을 수 없어요. base64로 보내 주세요.", 503);
  await putUpload({ projectId: project.id, ownerId: project.ownerId ?? null, id, key, bytes: new Uint8Array(0) });
  await annotateProject(project.id, (p) => { (p.filesPending ??= []).push({ id, name, key, kind: "address", expiresAt }); });
  return { id, token, expiresAt };
}

export const ticketOwner = (token: string) => { const t = openTicket(token); return t && t.e > Date.now() ? { who: t.o ?? t.p } : null; };
/** 주소로 온 바이트를 빈 자리에 넣는다. 자리가 없거나(끝났거나 지워짐) 이미 찼으면 거절한다 */
export async function fillAddress(token: string, bytes: Uint8Array): Promise<string> {
  const t = openTicket(token);
  if (!t || t.e <= Date.now()) throw new UploadError("주소의 때가 지났어요. 다시 받아 주세요.", 401);
  if (!bytes.length) throw new UploadError("빈 파일이에요.");
  tooBig(bytes.length); refuseProgram(bytes);
  const held = await getUpload(t.p, t.i, t.k);
  if (!held) throw new UploadError("이 주소는 이미 끝났어요. 다시 받아 주세요.", 410);
  if (held.length) throw new UploadError("이 주소로는 파일을 이미 받았어요.", 409);
  await putUpload({ projectId: t.p, ownerId: t.o, id: t.i, key: t.k, bytes });
  return t.i;
}
export async function takeAddress(start: LocalProject, id: string): Promise<{ project: LocalProject; name: string; bytes: Uint8Array }> {
  const project = await clearPending(start);
  const f = (project.filesPending ?? []).find((x) => x.id === id && x.kind === "address");
  if (!f) throw new UploadError("그 주소를 찾을 수 없어요. 때가 지났거나 이미 저장했어요. address: true로 다시 받아 주세요.", 404);
  const bytes = await getUpload(project.id, f.id, f.key);
  if (!bytes?.length) throw new UploadError("아직 파일이 오지 않았어요. 알려 준 명령으로 파일을 보낸 뒤 다시 불러 주세요.", 409);
  return { project, name: f.name, bytes };
}
