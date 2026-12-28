import { z } from "zod";

// "이 펌웨어는 원래 이렇게 동작해요" — 프로젝트마다 에이전트가 남기는 구조 데이터.
//
// 밋업에서 사람은 시리얼 모니터에 찍힌 줄이 정상인지 고장인지 구분하지 못했다. 그래서
// 켜지면 무엇을 하는지, 어떤 줄이 어떤 뜻인지, 무엇이 정상이고 무엇이 고장 신호인지를
// 업로드 화면과 시리얼 창 옆에 그대로 보여 준다. 올린 기록(버전·시각·방법)도 여기에 둔다
// (나중에 v2와 QA가 "기기에 무엇이 올라가 있나"를 여기서 읽는다).

export type SerialLineNote = {
  /** 시리얼에 찍히는 줄의 모양. 숫자 자리는 아무 숫자, <무엇>·* 는 아무 글자로 본다 */
  pattern: string;
  meaning: string;
  kind: "normal" | "warning" | "fault";
  /** 고장 신호일 때 사람이 할 다음 동작 하나 */
  next?: string;
};
export type FirmwareNotes = {
  /** 한두 문장 요약 */
  summary: string;
  /** 펌웨어 버전. 소스의 FW_VERSION과 같게 적는다 */
  version: string | null;
  /** 시리얼 속도. 소스의 Serial.begin 숫자 */
  baud: number | null;
  /** 켜면 순서대로 일어나는 일 (사람 눈에 보이는 것 위주) */
  onBoot: string[];
  /** 시리얼 줄과 그 뜻 */
  serialLines: SerialLineNote[];
  /** 정상이면 보이는 것 */
  normal: string[];
  /** 고장 신호: 보이는 것 → 뜻 → 다음 동작 */
  faults: Array<{ sign: string; meaning: string; next: string }>;
  updatedAt: string;
};
export type FlashRecord = {
  id: string;
  version: string | null;
  at: string;
  board: string;
  /** web = 이 화면에서, ide = 사람이 Arduino IDE 등으로 직접, helper = 연결 앱이 이 컴퓨터에서(사람이 연결 앱 창에서 허락), copy = 파일을 옮겨서(리눅스 장치에 원격 접속으로, 피코의 드라이브로) */
  method: "web" | "ide" | "helper" | "copy";
  /** 사람이 화면에서 눌렀나, 사람이 말해 준 것을 달그락이 적었나 */
  by: "person" | "agent";
  ok: boolean;
  /** 브라우저로 올렸을 때 앱 이미지의 지문 */
  sha256?: string;
  note?: string;
  /** 무엇을 올렸나: 원작 펌웨어(original)인지 달그락이 만든 것(generated)인지. 예전 기록에는 없다 */
  source?: "original" | "generated";
  /** 원작 펌웨어를 올렸을 때 그 커밋·태그 */
  commit?: string;
  /** 어느 장치에 올렸는지(장치가 여럿일 때). lib/units.ts */
  unitId?: string;
  /** 같은 장치 여러 대 가운데 어느 한 대인지 (instances의 id) */
  instance?: string;
  /** 화면이 알아본 실패의 종류(lib/upload-trouble.ts). 다시 열어도 할 일이 그대로 보이게 남긴다 */
  trouble?: string;
  /** 올린 뒤 켜졌는지 확인한 것. 화면이 올린 것에만 있다. 사람이 답하기 전에는 만들기 순서가 넘어가지 않는다 */
  check?: FlashCheck;
};
/** 켜짐 확인: wait는 아직 안 본 것, 나머지는 lib/boot-check.ts의 판정. 보드가 찍은 줄은 적지 않는다(와이파이 이름이 섞일 수 있다) */
export type FlashCheck = { state: "wait" | "seen" | "old" | "other" | "fault" | "download" | "spoke" | "silent" | "port"; at: string; version?: string | null; note?: string; /** 사람의 답 */ answer?: "ok" | "no" };
/**
 * 원작 펌웨어를 그대로 쓰기로 한 설계 ('그대로 만들기', lib/reference-build).
 * 달그락 서버는 원작 코드를 가져오거나 보관하지 않는다. 주소와 커밋, 원작이 적은 빌드 방법만 적는다.
 */
export type OriginalFirmware = {
  repoUrl: string;
  repoPath: string | null;
  buildMethod: string | null;
  settings: Array<{ name: string; value: string | null; note: string }>;
  version: string | null;
  commit: string | null;
  /** 원작 어디에서 읽었는지 */
  source: string | null;
  setAt: string;
};
/** notes는 장치를 따로 적지 않은 설계(보드 하나)의 설명, units는 장치마다의 설명, original은 원작 펌웨어를 그대로 쓰는 설계 */
export type FirmwareState = { notes?: FirmwareNotes; flashes: FlashRecord[]; units?: Record<string, { notes?: FirmwareNotes }>; original?: OriginalFirmware };

export const MAX_FLASH_RECORDS = 30;

export const NotesInput = z.object({
  summary: z.string().trim().min(1).max(300),
  version: z.string().trim().min(1).max(32).nullable().optional(),
  baud: z.number().int().min(300).max(2_000_000).nullable().optional(),
  onBoot: z.array(z.string().trim().min(1).max(160)).min(1).max(10),
  serialLines: z.array(z.object({ pattern: z.string().trim().min(1).max(80), meaning: z.string().trim().min(1).max(200), kind: z.enum(["normal", "warning", "fault"]), next: z.string().trim().min(1).max(200).optional() }).strict()).max(20),
  normal: z.array(z.string().trim().min(1).max(160)).min(1).max(10),
  faults: z.array(z.object({ sign: z.string().trim().min(1).max(160), meaning: z.string().trim().min(1).max(200), next: z.string().trim().min(1).max(200) }).strict()).max(12)
}).strict();

/** 입력을 저장할 모양으로. 고장 신호 줄에 다음 동작이 없으면 거절한다(사람이 멈춰 서게 되니까) */
export function toNotes(input: unknown, now = new Date().toISOString()): FirmwareNotes {
  const n = NotesInput.parse(input) as z.infer<typeof NotesInput> & { onBoot: string[]; normal: string[]; serialLines: SerialLineNote[]; faults: FirmwareNotes["faults"] };
  const missing = n.serialLines.filter((l) => l.kind === "fault" && !l.next).map((l) => l.pattern);
  if (missing.length) throw new NotesError(`고장 신호 줄에는 사람이 할 다음 동작(next)을 적어 주세요: ${missing.join(", ")}`);
  return { summary: n.summary, version: n.version ?? null, baud: n.baud ?? null, onBoot: n.onBoot, serialLines: n.serialLines, normal: n.normal, faults: n.faults, updatedAt: now };
}
export class NotesError extends Error {}

export function firmwareOf(p: { firmware?: FirmwareState }): FirmwareState {
  return p.firmware ?? { flashes: [] };
}

export function addFlash(p: { firmware?: FirmwareState }, record: FlashRecord): FirmwareState {
  const f = firmwareOf(p);
  // 오래된 것부터 버리되 한 대마다 마지막으로 올린 것은 남긴다: 여러 대를 만들면 서른 번이 금방 차서, 버린 한 대가 '안 올림'으로 돌아갔다
  const all = [...f.flashes, record], key = (r: FlashRecord) => `${r.unitId ?? ""}#${r.instance ?? ""}`, last = new Map(all.filter((r) => r.ok).map((r) => [key(r), r.id]));
  const next = { ...f, flashes: all.filter((r, i) => i >= all.length - MAX_FLASH_RECORDS || last.get(key(r)) === r.id) };
  p.firmware = next;
  return next;
}

/** 기기에 지금 올라가 있다고 아는 것: 성공한 마지막 기록. unitId를 주면 그 장치의 것만 본다 */
export function lastFlash(p: { firmware?: FirmwareState }, unitId?: string | null, instance?: string | null): FlashRecord | null {
  return [...firmwareOf(p).flashes].reverse().find((r) => r.ok && (!unitId || r.unitId === unitId) && (!instance || r.instance === instance)) ?? null;
}
/** 올렸는데 사람이 아직 '됐어요'라고 답하지 않은 기록. 화면에서 올린 것만 (예전 기록에는 확인 칸이 없다) */
export const unanswered = (r: FlashRecord | null): boolean => !!r?.check && r.check.answer !== "ok";

/** 장치의 설명. unitId가 없으면 보드 하나짜리 설계의 설명 */
export function notesOf(p: { firmware?: FirmwareState }, unitId?: string | null): FirmwareNotes | undefined {
  const f = firmwareOf(p);
  return unitId ? f.units?.[unitId]?.notes : f.notes;
}

/** 시리얼 줄 하나가 설명서의 어느 줄에 해당하는지 (설명 옆에 "방금 이 줄이 나왔어요" 표시용) */
export function classifyLine(notes: FirmwareNotes | undefined, line: string, pattern: (s: string) => RegExp): SerialLineNote | null {
  if (!notes) return null;
  const l = line.replace(/\s+/g, " ").trim().toLowerCase();
  return notes.serialLines.find((n) => l.includes(n.pattern.toLowerCase()) || pattern(n.pattern).test(l)) ?? null;
}

/** 에이전트가 읽을 짧은 요약 */
export function firmwareBrief(p: { firmware?: FirmwareState }) {
  const f = firmwareOf(p);
  const last = lastFlash(p), latest = f.flashes.at(-1);
  // 가장 최근 올리기가 실패했으면 그 까닭(원래 오류 글). 화면은 사람에게 할 일만 보이고 이 글은 여기에만 남는다
  return { ...(latest && !latest.ok ? { lastFailure: { at: latest.at, unitId: latest.unitId ?? null, note: latest.note ?? null } } : {}), notes: f.notes ?? null, unitNotes: Object.fromEntries(Object.entries(f.units ?? {}).map(([id, u]) => [id, u.notes ?? null])), lastFlash: last, flashCount: f.flashes.length, original: f.original ?? null };
}
