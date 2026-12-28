"use client";
import { useCallback, useSyncExternalStore } from "react";
import type { LocalProject } from "../lib/project-types";
import { boardCatalogId, boardFlashFor, FLASH_WAIT, runningFor } from "../lib/firmware-shared";
import { fillSlots, findSlots, type SecretValues } from "../lib/device/secret-slots";
import { lastFlash, notesOf, type FlashRecord } from "../lib/firmware-notes";
import { flasher, pickPort, releasePort, serialApi, sha256Hex, type WebSerialPort } from "../lib/esp-flasher";
import { followCompile, type CompiledImage } from "../lib/compile-follow";
import { rawError, uploadTrouble, type UploadTrouble } from "../lib/upload-trouble";
import { checkBoot, type BootPort, type BootVerdict } from "../lib/boot-check";
import { boardWho, otherBoard } from "../lib/board-identity";
import { firmwareRows } from "../lib/firmware-devices";
import { unitsOf } from "../lib/units";

// 올리기 한 번의 진행. 화면 조각이 아니라 이 파일이 들고 있다.
// 카드 안에 두었더니 올린 기록이 저장되는 순간 카드가 다른 단계로 바뀌며 진행과 결과가 함께 사라졌다.
// 이제 만들기의 카드와 '펌웨어' 자리가 같은 진행을 보고, 화면을 옮겨도 이어진다.

export type Device = { unitId?: string; instance?: string; label?: string };
export type RunPhase = "idle" | "port" | "same" | "making" | "sending" | "checking" | "done" | "failed";
export type Run = {
  phase: RunPhase; line: string; percent: number; /** 컴파일을 시작한 때 */ since: number | null;
  /** 컴파일이 된 것: 언제, 버전 */ made: { at: string; version: string | null } | null;
  trouble: UploadTrouble | null; /** 어디서 멈췄나 */ at: "compile" | "flash" | null;
  /** 보드가 찍은 줄(메모리에만) */ lines: string[]; verdict: BootVerdict | null; note: string;
  /** 고른 보드가 다른 장치다 */ other: string | null; /** 무엇으로 알았나: 보드가 스스로 말했다(board), 방금 그 포트에 올렸다(port) */ by: "board" | "port" | null; /** 코드가 번호를 읽지 않는다 */ unnumbered: boolean;
};
const IDLE: Run = { phase: "idle", line: "", percent: 0, since: null, made: null, trouble: null, at: null, lines: [], verdict: null, note: "", other: null, by: null, unnumbered: false };

const runs = new Map<string, Run>(), watchers = new Set<() => void>();
const ports = new Map<string, WebSerialPort>(), usedBy = new WeakMap<object, { key: string; label: string }>();
/** 만들어 둔 파일은 마지막 것 하나만 든다(하나가 1MB를 넘는다). 올리기만 실패했으면 다시 만들지 않는다 */
let made: { key: string; of: string; images: CompiledImage[]; version: string | null; at: string; numbered: boolean | null } | null = null;
/** 보드는 한 번에 하나만 올린다 */
let active: string | null = null;

export const runKey = (projectId: string, d?: Device): string => `${projectId}|${d?.unitId ?? ""}#${d?.instance ?? ""}`;
const get = (key: string) => runs.get(key) ?? IDLE;
/** 지금 진행 */
export const runOf = (projectId: string, d?: Device): Run => get(runKey(projectId, d));
const set = (key: string, change: Partial<Run>) => { runs.set(key, { ...get(key), ...change }); for (const w of watchers) w(); };
const subscribe = (w: () => void) => { watchers.add(w); return () => { watchers.delete(w); }; };
export const working = (r: Pick<Run, "phase">) => ["port", "making", "sending", "checking"].includes(r.phase);

type Job = { project: LocalProject; device?: Device; secrets?: SecretValues; onProject: (p: LocalProject) => void; /** 다른 장치로 보여도 이 보드에 올린다고 사람이 골랐다 */ sure?: boolean };

const knownPorts = async (): Promise<WebSerialPort[] | null> => { try { return await (serialApi() as unknown as { getPorts?: () => Promise<WebSerialPort[]> } | null)?.getPorts?.() ?? null; } catch { return null; } };
/**
 * 이 장치의 포트. 장치가 여럿이면 앞서 허락한 보드를 말없이 쓰지 않는다:
 * 수신기가 꽂힌 채로 포드의 '올리기'를 누르면 수신기에 포드 코드가 올라간다. 이 장치에 쓴 적이 있는 포트만 다시 쓴다.
 */
async function portFor(key: string, many: boolean): Promise<WebSerialPort | null> {
  const known = await knownPorts(), mine = ports.get(key);
  if (mine && (!known || known.includes(mine))) return mine;
  ports.delete(key);
  return pickPort({ ask: many });
}

export async function saveFlash(job: Job, body: Record<string, unknown>): Promise<{ project: LocalProject | null; error: string | null }> {
  const { project, device, onProject } = job, own = device?.unitId ? { unitId: device.unitId, ...(device.instance ? { instance: device.instance } : {}) } : {};
  const r = await fetch(`/api/projects/${project.id}/firmware`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body.action === "check" ? body : { action: "flash", ...own, ...body }) }).catch(() => null);
  const j = await r?.json().catch(() => null) ?? null;
  if (r?.ok && j?.project) { onProject(j.project); return { project: j.project, error: null }; }
  return { project: null, error: j?.error ?? "기록하지 못했어요. 다시 눌러 주세요." };
}

/** 올리기 전에 꽂힌 보드가 무엇인지 듣는다. 새 보드는 말이 없으니 오래 기다리지 않는다 */
async function whoIs(project: LocalProject, port: WebSerialPort, baud: number) {
  const lines: string[] = [];
  const v = await checkBoot(port as BootPort, { version: null, baud, ports: async () => (await knownPorts() ?? []) as BootPort[], onLine: (l) => { lines.push(l); }, stop: () => !!boardWho(project, lines), timing: { total: 3_500, settle: 3_500 } }).catch(() => null);
  return { who: boardWho(project, lines), port: v?.port as WebSerialPort | null | undefined };
}

/** 보드의 답을 듣는다. 올린 바로 뒤와 '다시 확인'이 같은 일을 한다 */
async function listen(job: Job, key: string, port: WebSerialPort, record: FlashRecord | null, version: string | null) {
  const { project, device } = job, unit = unitsOf(project.build?.blueprint).find((u) => u.id === device?.unitId), notes = notesOf(project, device?.unitId), board = boardFlashFor(boardCatalogId(project, device?.unitId));
  set(key, { phase: "checking", line: "보드의 답을 기다리는 중", lines: [], verdict: null });
  await releasePort(port);
  const v = await checkBoot(port as BootPort, {
    notes, version, instance: device?.instance, instances: unit?.instances.map((i) => i.id), baud: notes?.baud ?? board?.baud ?? 115200,
    ports: async () => (await knownPorts() ?? []) as BootPort[], onLine: (l) => set(key, { lines: [...get(key).lines, l].slice(-60) })
  }).catch((): BootVerdict & { port: BootPort | null } => ({ state: "port", line: null, version: null, port: null }));
  if (v.port) { ports.set(key, v.port as WebSerialPort); usedBy.set(v.port, { key, label: device?.label ?? "" }); } else ports.delete(key);
  set(key, { phase: "done", line: "", verdict: v });
  // 기록은 뒤에서 남긴다: 결과가 보이는데도 다음 보드를 못 올리게 붙잡지 않는다
  if (record) void saveFlash(job, { action: "check", recordId: record.id, state: v.state, version: v.version, ...(v.note ? { note: v.note.slice(0, 300) } : {}) });
}

/** 고르기 → 컴파일 → 올리기 → 켜짐 확인. 사람이 누른 그 자리에서 부른다(포트 고르는 창은 그때만 열린다) */
export async function startUpload(job: Job): Promise<void> {
  const { project, device, secrets = {} } = job, key = runKey(project.id, device), unitId = device?.unitId;
  if (active) { if (active !== key) set(key, { phase: "failed", at: null, line: "다른 보드에 올리는 중이에요. 끝난 뒤에 눌러 주세요.", trouble: null }); return; }
  active = key;
  const board = boardFlashFor(boardCatalogId(project, unitId)), many = firmwareRows(project).length > 1;
  const fail = (at: Run["at"], line: string, trouble: UploadTrouble | null = null) => set(key, { phase: "failed", at, line, trouble, since: null });
  try {
    set(key, { ...IDLE, phase: "port", line: "보드 선택" });
    const port = await portFor(key, many).catch(() => null);
    if (!port) return fail(null, `보드가 안 잡혔어요. USB 데이터 케이블로 ${device?.label ? `'${device.label}'의 ` : ""}보드를 꽂고, 뜨는 창에서 보드를 골라요.`);
    let use = port;
    // 쓰기 전에(컴파일을 기다리기 전에) 지금 이 보드가 무엇인지 본다. 보드가 말하지 않으면 방금 그 포트에 무엇을 올렸는지로 묻는다
    if (many && !job.sure) {
      set(key, { line: "꽂힌 보드 보는 중" });
      const who = await whoIs(project, port, board?.baud ?? notesOf(project, unitId)?.baud ?? 115200), before = usedBy.get(port);
      if (who.port) use = who.port;
      const other = who.who ? otherBoard(who.who, { unitId, instance: device?.instance }) : before && before.key !== key ? before.label || "다른 장치" : null;
      if (other) { ports.set(key, use); return set(key, { phase: "same", line: "", other, by: who.who ? "board" : "port" }); }
    }
    return await write(use);
  } finally { if (active === key) active = null; }

  async function write(port: WebSerialPort) {
    ports.set(key, port); usedBy.set(port, { key, label: device?.label ?? "" });
    const of = JSON.stringify([project.codeSpace?.updatedAt ?? null, project.workspaceFiles?.at(-1)?.createdAt, project.build?.blueprint.units?.find((u) => u.id === unitId)?.instances]);
    if (made?.key !== key || made.of !== of) {
      made = null;
      set(key, { phase: "making", line: "컴파일 중", since: Date.now() });
      const r = await fetch("/api/helper/compile", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project.id, ...(unitId ? { unitId } : {}), ...(device?.instance ? { instance: device.instance } : {}) }) }).catch(() => null);
      const j = await r?.json().catch(() => null);
      if (!r?.ok || !j?.jobId) return fail("compile", j?.code === "offline" || j?.code === "unavailable" ? `${FLASH_WAIT.title}. ${FLASH_WAIT.reason}` : j?.error ?? "컴파일 실패. 다시 눌러 주세요.");
      const done = await followCompile(j.jobId, (line) => set(key, { line }));
      if (!done.ok) return fail("compile", done.error);
      made = { key, of, images: done.images, version: done.version ?? j.version ?? null, at: new Date().toISOString(), numbered: j.numbered ?? null };
    }
    const { images, version } = made;
    set(key, { phase: "sending", line: "올리는 중", since: null, made: { at: made.at, version }, unnumbered: made.numbered === false });
    try {
      // 와이파이 값은 여기서, 올리는 사본에만 써 넣는다
      const slotted = images.some((b) => findSlots(b.data).length > 0), typed = Object.values(secrets).some((v) => v?.trim());
      const parts = slotted && typed ? await Promise.all(images.map(async (b) => findSlots(b.data).length ? { ...b, data: (await fillSlots(b.data, secrets)).image } : b)) : images;
      const note = typed && !slotted ? "이 코드는 와이파이 값을 받지 않아요. 대장에게 말해 주세요." : slotted && !typed ? "와이파이 값 없이 올렸어요." : "";
      await flasher()(port, parts, { expectChip: board?.chip, progress: (x) => set(key, { percent: Math.round(((x.part - 1) * 100 + x.percent) / x.parts) }), log: () => {} });
      const app = images.find((b) => b.offset >= 0x10000) ?? images.at(-1)!;
      set(key, { percent: 100, note });
      const saved = await saveFlash(job, { method: "web", ok: true, version, sha256: await sha256Hex(app.data), confirm: true });
      if (saved.error) set(key, { note: [note, saved.error].filter(Boolean).join(" ") });
      await listen(job, key, port, saved.project && lastFlash(saved.project, unitId, device?.instance), version);
    } catch (error) {
      // 다시 꽂으면 포트가 새것으로 잡힐 수 있어 다음에는 다시 찾는다. 만든 파일은 그대로 두고 올리기만 다시 한다
      ports.delete(key);
      const t = uploadTrouble(error, board);
      fail("flash", t.title, t);
      await saveFlash(job, { method: "web", ok: false, version, trouble: t.kind, note: rawError(error) });
    }
  }
}

/** 다시 확인: 올리지 않고 보드의 답만 다시 듣는다 */
export async function recheckBoot(job: Job): Promise<void> {
  const key = runKey(job.project.id, job.device);
  if (active) return;
  active = key;
  try {
    const port = await portFor(key, firmwareRows(job.project).length > 1).catch(() => null), record = lastFlash(job.project, job.device?.unitId, job.device?.instance);
    if (!port) { set(key, { phase: "done", line: "", verdict: { state: "port", line: null, version: null } }); return; }
    ports.set(key, port);
    // 켜 보기만 하는 것이라 앞에 올린 다른 장치의 보드면 답의 버전·번호가 말해 준다
    await listen(job, key, port, record?.check ? record : null, record?.version ?? null);
  } finally { if (active === key) active = null; }
}
export const forgetPort = (projectId: string, d?: Device) => { ports.delete(runKey(projectId, d)); };
export const resetRun = (projectId: string, d?: Device) => { const key = runKey(projectId, d); if (!working(get(key))) set(key, IDLE); };

export function useRun(projectId: string, device?: Device): Run {
  const key = runKey(projectId, device);
  // 서버에는 진행이 없어 늘 처음 상태다. 화면과 같은 함수를 써도 어긋나지 않는다
  const now = useCallback(() => get(key), [key]);
  return useSyncExternalStore(subscribe, now, now);
}
/** 만드는 데 몇 분이 걸린다: 얼마나 됐는지를 함께 말한다 */
export const runLine = (r: Run): string => r.phase === "making" && r.since !== null ? runningFor(Math.round((Date.now() - r.since) / 1000), r.line) : `${r.line}${r.phase === "sending" && r.percent > 0 ? ` ${r.percent}%` : ""}`;
