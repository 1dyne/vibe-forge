import { createHash, randomUUID } from "node:crypto";
import type { LocalProject } from "./project-types";
import { findCard } from "./parts/catalog";

// 펌웨어를 "컴파일 → 브라우저에서 올리기"로 잇는 서버 쪽.
//
// 컴파일은 사용자 컴퓨터의 연결 앱이 arduino-cli로 한다. 서버는 AI 비용도 컴파일 비용도
// 지지 않는다. 서버가 하는 일은 연결 앱 우체통과 같다: 화면의 "컴파일해 주세요"를 연결
// 앱에게 건네고, 연결 앱이 만든 바이너리를 그 사람의 브라우저로만 넘긴다.
//
// 바이너리는 메모리에만 잠깐 있다. 크기 제한이 있고, 브라우저가 한 번 받아 가면 지우고,
// 받아 가지 않아도 몇 분 뒤 지운다. 프로젝트 기록에는 저장하지 않는다(지문 sha256과
// 크기만 올린 기록에 남는다).

// ─── 보드 ─────────────────────────────────────────────────────────

export type ChipFamily = "esp32" | "esp32s3" | "esp32c3" | "avr" | "rp2040";
/** 보드 하나에 대해 알아야 할 것. 값은 arduino-esp32 boards.txt 기준이며 실물 확인 목록에 있다 */
export type BoardFlash = {
  catalogId: string;
  boardName: string;
  /** arduino-cli의 보드 이름(FQBN). 메뉴 옵션까지 포함 */
  fqbn: string;
  /** arduino-cli core install 이름과 보드 매니저 주소 */
  core: string;
  coreUrl: string | null;
  chip: ChipFamily;
  /** 브라우저(esptool-js)로 올릴 수 있는 보드인가 */
  browserFlash: boolean;
  /** ESP32 계열의 플래시 배치. 연결 앱이 결과 파일에 주소를 붙일 때 쓴다 */
  layout: { bootloader: number; partitions: number; bootApp0: number; app: number } | null;
  /** 어느 구멍에 꽂는지, 한 줄 */
  usbPlug: string;
  /** 업로드가 안 붙을 때 누르는 버튼. 없으면 null */
  bootButton: { name: string; how: string } | null;
  /** 시리얼 창의 기본 속도 */
  baud: number;
  /** 시리얼에 아무것도 안 나올 때 이 보드에서 먼저 볼 것 */
  silentHint: string;
};

const ESP32_URL = "https://espressif.github.io/arduino-esp32/package_esp32_index.json";
const LAYOUT_ESP32 = { bootloader: 0x1000, partitions: 0x8000, bootApp0: 0xe000, app: 0x10000 };
const LAYOUT_S3 = { bootloader: 0x0, partitions: 0x8000, bootApp0: 0xe000, app: 0x10000 };

export const BOARD_FLASH: Record<string, BoardFlash> = {
  "esp32-devkit-v1": { catalogId: "esp32-devkit-v1", boardName: "ESP32 DevKit V1", fqbn: "esp32:esp32:esp32", core: "esp32:esp32", coreUrl: ESP32_URL, chip: "esp32", browserFlash: true, layout: LAYOUT_ESP32, usbPlug: "보드 한쪽 끝의 USB 구멍(마이크로 USB) 하나에 꽂아요.", bootButton: { name: "BOOT", how: "‘연결 중…’에서 멈추면 USB 구멍 옆의 BOOT 버튼을 누른 채로 기다리다가, 진행 막대가 움직이면 손을 떼요." }, baud: 115200, silentHint: "올린 뒤 EN(리셋) 버튼을 한 번 짧게 눌러 보세요. 처음부터 다시 시작하면서 줄이 찍혀요." },
  "xiao-esp32s3-sense": { catalogId: "xiao-esp32s3-sense", boardName: "Seeed XIAO ESP32S3", fqbn: "esp32:esp32:XIAO_ESP32S3:CDCOnBoot=cdc", core: "esp32:esp32", coreUrl: ESP32_URL, chip: "esp32s3", browserFlash: true, layout: LAYOUT_S3, usbPlug: "보드의 USB-C 구멍에 꽂아요. 구멍은 하나뿐이에요.", bootButton: { name: "B(BOOT)", how: "보드의 B 버튼을 누른 채로 USB를 꽂고, 꽂은 뒤 손을 떼요. 그다음 다시 ‘올리기’를 눌러요." }, baud: 115200, silentHint: "올린 뒤 R(리셋) 버튼을 한 번 짧게 눌러 보세요." },
  "m5stack-atoms3-lite": { catalogId: "m5stack-atoms3-lite", boardName: "M5Stack ATOMS3 Lite", fqbn: "esp32:esp32:m5stack_atoms3:CDCOnBoot=cdc,PartitionScheme=default_8MB", core: "esp32:esp32", coreUrl: ESP32_URL, chip: "esp32s3", browserFlash: true, layout: LAYOUT_S3, usbPlug: "작은 정육면체 아래쪽의 USB-C 구멍에 꽂아요.", bootButton: { name: "옆면 리셋", how: "옆면 버튼을 LED가 초록색이 될 때까지 2초쯤 꾹 눌렀다 떼요. 그다음 다시 ‘올리기’를 눌러요. 다 올리고 나면 같은 버튼을 짧게 한 번 눌러요." }, baud: 115200, silentHint: "다 올린 뒤 옆면 버튼을 짧게 한 번 눌러야 새 펌웨어로 시작해요." },
  "arduino-uno-r3": { catalogId: "arduino-uno-r3", boardName: "Arduino UNO R3", fqbn: "arduino:avr:uno", core: "arduino:avr", coreUrl: null, chip: "avr", browserFlash: false, layout: null, usbPlug: "보드 모서리의 네모난 USB-B 구멍에 꽂아요(프린터 케이블 모양).", bootButton: null, baud: 9600, silentHint: "시리얼 창의 속도가 펌웨어의 Serial.begin 숫자와 같은지 보세요." },
  "arduino-nano": { catalogId: "arduino-nano", boardName: "Arduino Nano", fqbn: "arduino:avr:nano:cpu=atmega328", core: "arduino:avr", coreUrl: null, chip: "avr", browserFlash: false, layout: null, usbPlug: "보드 끝의 USB 구멍(미니 또는 USB-C)에 꽂아요.", bootButton: null, baud: 9600, silentHint: "시리얼 창의 속도가 펌웨어의 Serial.begin 숫자와 같은지 보세요." },
  "raspberry-pi-pico": { catalogId: "raspberry-pi-pico", boardName: "Raspberry Pi Pico", fqbn: "rp2040:rp2040:rpipico", core: "rp2040:rp2040", coreUrl: "https://github.com/earlephilhower/arduino-pico/releases/download/global/package_rp2040_index.json", chip: "rp2040", browserFlash: false, layout: null, usbPlug: "보드 끝의 마이크로 USB 구멍에 꽂아요.", bootButton: { name: "BOOTSEL", how: "BOOTSEL 버튼을 누른 채로 USB를 꽂고, 꽂은 뒤 손을 떼요." }, baud: 115200, silentHint: "올린 뒤 USB를 뺐다가 다시 꽂아 보세요." }
};

/** 프로젝트 회로에서 보드 부품의 카드 id */
export function boardCatalogId(project: Pick<LocalProject, "build">): string | undefined {
  return (project.build?.blueprint.components ?? []).find((c) => findCard(c.catalogId)?.type === "board")?.catalogId;
}
export function boardFlashFor(catalogId: string | undefined): BoardFlash | null {
  return catalogId ? BOARD_FLASH[catalogId] ?? null : null;
}

// ─── 어느 길로 갈지 ────────────────────────────────────────────────

export type FlashEnv = {
  /** navigator.serial이 있는가 (크롬·엣지 PC) */
  webSerial: boolean;
  /** 휴대폰·태블릿인가 */
  mobile: boolean;
  /** 이 사람의 연결 앱이 켜져 있는가 */
  helperOnline: boolean;
  /** 이 프로젝트의 보드 */
  board: BoardFlash | null;
  /** 컴파일할 Arduino 펌웨어(.ino)가 있는가 */
  hasSketch: boolean;
};
export type FlashPath = { path: "web" | "ide"; title: string; reasons: string[]; fix: string | null };

/**
 * 화면이 스스로 고르는 길. web = 이 화면에서 컴파일·올리기·시리얼까지, ide = Arduino IDE를 따라 하는 길.
 * 막히는 이유를 모두 모아 사람이 알아들을 말로 돌려준다. 가장 먼저 풀 것 하나는 fix에 둔다.
 */
export function decideFlashPath(env: FlashEnv): FlashPath {
  const reasons: string[] = [];
  let fix: string | null = null;
  const add = (reason: string, how: string | null) => { reasons.push(reason); if (!fix && how) fix = how; };
  if (env.mobile) add("휴대폰이나 태블릿에서는 보드에 펌웨어를 올릴 수 없어요.", "보드를 꽂을 컴퓨터(윈도·맥)에서 이 화면을 열어 주세요.");
  else if (!env.webSerial) add("이 브라우저는 USB로 보드와 이야기하는 기능(Web Serial)이 없어요. 사파리·파이어폭스가 그래요.", "크롬이나 엣지로 이 화면을 열면 여기서 바로 올릴 수 있어요.");
  if (!env.board) add("이 프로젝트의 보드를 아직 몰라요.", "회로에 보드를 넣으면 알맞은 길을 알려 드려요.");
  else if (!env.board.browserFlash) add(`${env.board.boardName}는 아직 브라우저에서 올리기를 지원하지 않아요. 지금은 ESP32 계열 보드만 돼요.`, null);
  if (!env.hasSketch) add("올릴 Arduino 펌웨어(.ino)가 아직 없어요.", "달그락에게 펌웨어를 만들어 달라고 말해 주세요.");
  if (!env.helperOnline) add("컴퓨터의 달그락 연결 앱이 꺼져 있어요. 컴파일은 연결 앱이 해요.", "연결 앱을 켜면 이 화면이 알아서 바뀌어요.");
  if (!reasons.length) return { path: "web", title: "이 화면에서 바로 올릴 수 있어요", reasons: [], fix: null };
  return { path: "ide", title: "지금은 Arduino IDE로 올리는 길을 안내할게요", reasons, fix };
}

// ─── 펌웨어 소스 ────────────────────────────────────────────────────

export type SketchFile = { name: string; content: string };
export type Sketch = { sketchName: string; files: SketchFile[]; version: string | null; source: "workspace" | "build" };
const SKETCH_EXT = /\.(ino|h|hpp|c|cpp)$/i;
export const MAX_SKETCH_BYTES = 400_000;

/** 소스에 적힌 펌웨어 버전. #define FW_VERSION "0.2.4" 또는 const char* FIRMWARE_VERSION = "…" */
export function detectVersion(source: string): string | null {
  const m = source.match(/(?:#define\s+(?:FW_|FIRMWARE_)?VERSION\s+|(?:FW_|FIRMWARE_)VERSION\s*(?:\[\])?\s*=\s*)"([^"\n]{1,32})"/);
  return m ? m[1] : null;
}

/**
 * 컴파일할 파일 묶음. 작업 파일(달그락이 쓴 것)의 가장 새 .ino를 중심으로, 같은 이름이 여럿이면
 * 가장 새 것만 쓴다. 작업 파일에 .ino가 없으면 회로 제출 때 만든 시작 코드를 쓴다.
 */
export function sketchFor(project: Pick<LocalProject, "workspaceFiles" | "build">): Sketch | null {
  const latest = new Map<string, SketchFile & { at: string }>();
  for (const f of project.workspaceFiles ?? []) {
    const name = f.filename.split("/").pop() ?? f.filename;
    if (!SKETCH_EXT.test(name)) continue;
    const before = latest.get(name);
    if (!before || before.at <= f.createdAt) latest.set(name, { name, content: f.content, at: f.createdAt });
  }
  let files = [...latest.values()];
  let source: Sketch["source"] = "workspace";
  const inos = files.filter((f) => /\.ino$/i.test(f.name)).sort((a, b) => b.at.localeCompare(a.at));
  if (!inos.length) {
    const art = (project.build?.artifacts ?? []).find((a) => a.kind === "firmware" && /\.ino$/i.test(a.filename));
    if (!art) return null;
    files = [{ name: art.filename, content: art.content, at: art.createdAt }];
    source = "build";
  } else {
    // .ino가 여럿이면 arduino-cli가 한 스케치로 이어 붙인다. 가장 새 것 하나만 남긴다.
    files = files.filter((f) => !/\.ino$/i.test(f.name) || f === inos[0]);
  }
  const main = files.find((f) => /\.ino$/i.test(f.name))!;
  const sketchName = main.name.replace(/\.ino$/i, "").replace(/[^A-Za-z0-9_]/g, "_").replace(/^(?=[0-9])/, "s") || "firmware";
  const out = files.map((f) => ({ name: f === main ? `${sketchName}.ino` : f.name, content: f.content }));
  if (out.reduce((n, f) => n + Buffer.byteLength(f.content), 0) > MAX_SKETCH_BYTES) return null;
  return { sketchName, files: out, version: detectVersion(main.content), source };
}

// ─── 시리얼 기대 줄 대조 ────────────────────────────────────────────

export type SerialMatch = { expected: string; seen: boolean; line: string | null; index: number | null };

const norm = (s: string) => s.replace(/\s+/g, " ").trim().toLowerCase();
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
/**
 * 기대 줄 하나를 정규식으로. <무엇>·*·…·... 는 아무 글자, 기대 줄 안의 숫자는 아무 숫자로 본다
 * (센서 값은 매번 다르니까). 대소문자와 공백 수는 따지지 않는다.
 */
export function expectPattern(expected: string): RegExp {
  const parts = norm(expected).split(/(<[^>]*>|\*|…|\.\.\.|-?\d+(?:\.\d+)?)/);
  const body = parts.map((p, i) => i % 2 === 1 ? (/^-?\d/.test(p) ? "-?\\d+(?:\\.\\d+)?" : ".*?") : escape(p)).join("");
  return new RegExp(body);
}

/**
 * 받은 줄들에서 기대 줄마다 처음 맞는 줄을 찾는다. 맞았다고 통과가 되지는 않는다:
 * 화면은 "이 줄이 나왔어요"까지만 보여 주고, 판단은 사람이 버튼으로 한다.
 */
export function matchSerial(expected: string[], lines: string[]): SerialMatch[] {
  const normalized = lines.map(norm);
  return expected.map((e) => {
    const plain = norm(e);
    const re = expectPattern(e);
    const index = normalized.findIndex((line) => line.includes(plain) || re.test(line));
    return { expected: e, seen: index >= 0, line: index >= 0 ? lines[index] : null, index: index >= 0 ? index : null };
  });
}

/** 테스트 결과로 보낼 근거 글. 사람이 보낼지 고른다 */
export function serialEvidence(matches: SerialMatch[], lines: string[], limit = 12): string {
  const head = matches.map((m) => `${m.seen ? "✓" : "✗"} 기대 “${m.expected}”${m.line ? ` → 받은 줄 “${m.line.slice(0, 120)}”` : " → 아직 안 나옴"}`).join("\n");
  const tail = lines.slice(-limit).map((l) => l.slice(0, 160)).join("\n");
  return `${head}\n\n[시리얼 창 마지막 ${Math.min(limit, lines.length)}줄]\n${tail}`.slice(0, 1000);
}

// ─── 컴파일 오류를 쉬운 말로 ────────────────────────────────────────

export type CompileProblem = { file: string | null; line: number | null; raw: string; plain: string; next: string };

const RULES: Array<{ re: RegExp; plain: (m: RegExpMatchArray) => string; next: (m: RegExpMatchArray) => string }> = [
  { re: /fatal error: ([^:\s]+): No such file or directory/, plain: (m) => `펌웨어가 쓰는 라이브러리 ‘${m[1]}’가 컴퓨터에 없어요.`, next: (m) => `달그락에게 “${m[1]} 라이브러리가 없대요”라고 알려 주세요. 라이브러리 이름을 알려 드리거나 코드를 바꿔 드려요.` },
  { re: /'([^']+)' was not declared in this scope/, plain: (m) => `코드에서 ‘${m[1]}’라는 이름을 찾지 못했어요. 글자가 틀렸거나 라이브러리가 빠졌을 때 나요.`, next: () => "이 오류를 그대로 달그락에게 보내 주세요. 코드를 고쳐 드려요." },
  { re: /expected '([^']+)' before/, plain: (m) => `코드의 문장 부호가 빠졌어요(‘${m[1]}’가 있어야 해요).`, next: () => "이 오류를 그대로 달그락에게 보내 주세요." },
  { re: /multiple definition of [`']([^'`]+)'/, plain: (m) => `‘${m[1]}’가 두 번 만들어져 있어요. 같은 파일이 두 개 들어간 경우가 많아요.`, next: () => "달그락에게 펌웨어 파일을 하나로 정리해 달라고 말해 주세요." },
  { re: /Sketch too big|text section exceeds available space|region `[^`]+' overflowed/, plain: () => "펌웨어가 보드 저장 공간보다 커요.", next: () => "달그락에게 “펌웨어가 너무 크대요”라고 알려 주세요. 파티션 설정이나 코드를 줄여 드려요." },
  { re: /Platform '([^']+)' not found|platform not installed/i, plain: (m) => `보드 지원 파일(${m[1] ?? "코어"})이 아직 설치되지 않았어요.`, next: () => "연결 앱이 설치를 다시 시도하도록 ‘다시 컴파일’을 눌러 주세요." },
  { re: /does not name a type/, plain: () => "코드가 모르는 종류(타입)를 썼어요. 라이브러리가 빠졌거나 순서가 틀렸을 때 나요.", next: () => "이 오류를 그대로 달그락에게 보내 주세요." },
  { re: /error:/, plain: () => "코드에 고칠 곳이 있어요.", next: () => "이 오류를 그대로 달그락에게 보내 주세요. 코드를 고쳐 드려요." }
];

/** arduino-cli 출력에서 오류 줄을 골라 쉬운 말로 바꾼다. 같은 뜻은 한 번만 */
export function explainCompileLog(log: string): CompileProblem[] {
  const out: CompileProblem[] = [];
  const seen = new Set<string>();
  for (const raw of log.split(/\r?\n/)) {
    if (!/error|not found|too big|overflowed/i.test(raw) || /^\s*(warning|note):/i.test(raw) || /exit status/i.test(raw)) continue;
    const rule = RULES.find((r) => r.re.test(raw));
    if (!rule) continue;
    const m = raw.match(rule.re)!;
    const loc = raw.match(/([^\s/\\:]+\.(?:ino|h|hpp|c|cpp)):(\d+)(?::\d+)?:/);
    const plain = rule.plain(m);
    if (seen.has(plain)) continue;
    seen.add(plain);
    out.push({ file: loc?.[1] ?? null, line: loc ? Number(loc[2]) : null, raw: raw.trim().slice(0, 300), plain, next: rule.next(m) });
    if (out.length >= 6) break;
  }
  return out;
}

// ─── 컴파일 우체통 ──────────────────────────────────────────────────

export const MAX_IMAGE_BYTES = 4 * 1024 * 1024;
export const MAX_TOTAL_BYTES = 6 * 1024 * 1024;
export const MAX_IMAGES = 5;
export const MAX_LOG_CHARS = 20_000;
const JOB_TTL_MS = 10 * 60_000;
const RESULT_TTL_MS = 5 * 60_000;
const CLAIM_TIMEOUT_MS = 60_000;
export const COMPILE_POLL_MS = 20_000;

export type CompileRequest = { fqbn: string; core: string; coreUrl: string | null; chip: ChipFamily; layout: BoardFlash["layout"]; sketchName: string; files: SketchFile[] };
export type FlashImage = { name: string; offset: number; data: Uint8Array };
export type ImageMeta = { name: string; offset: number; size: number; sha256: string };
export type CompileEvent = { type: "status"; text: string };
export type CompileResult = { ok: boolean; problems: CompileProblem[]; log: string; images: ImageMeta[]; version: string | null; finishedAt: string };
export type CompileJob = {
  id: string; userId: string; projectId: string; request: CompileRequest; version: string | null;
  createdAt: number; claimedAt: number | null; finishedAt: number | null;
  events: CompileEvent[]; result: CompileResult | null;
  /** 브라우저가 받아 가기 전까지만 있다 */
  binary: FlashImage[] | null;
  watchers: Set<() => void>;
};

type CompileState = { queues: Map<string, CompileJob[]>; jobs: Map<string, CompileJob>; pollers: Map<string, Set<() => void>> };
const key = Symbol.for("dalgeurak.compileRelay");
const cstate: CompileState = ((globalThis as Record<symbol, unknown>)[key] as CompileState | undefined) ?? { queues: new Map(), jobs: new Map(), pollers: new Map() };
(globalThis as Record<symbol, unknown>)[key] = cstate;

export class CompileError extends Error {
  constructor(public code: "busy" | "not_found" | "too_large" | "invalid" | "gone", message: string) { super(message); }
}

function wake(job: CompileJob) { for (const w of job.watchers) w(); job.watchers.clear(); }

export function sweepCompile(now = Date.now()) {
  for (const [id, job] of cstate.jobs) {
    if (job.finishedAt && now - job.finishedAt > RESULT_TTL_MS) { job.binary = null; cstate.jobs.delete(id); continue; }
    if (!job.finishedAt && now - job.createdAt > JOB_TTL_MS) { finishWith(job, failure("컴파일이 너무 오래 걸려 멈췄어요. 다시 눌러 주세요.")); }
  }
}

const failure = (text: string): Omit<CompileResult, "finishedAt"> => ({ ok: false, problems: [{ file: null, line: null, raw: "", plain: text, next: "연결 앱이 켜져 있는지 보고 다시 눌러 주세요." }], log: "", images: [], version: null });
function finishWith(job: CompileJob, result: Omit<CompileResult, "finishedAt">, binary: FlashImage[] | null = null) {
  job.finishedAt = Date.now();
  job.result = { ...result, finishedAt: new Date(job.finishedAt).toISOString() };
  job.binary = binary;
  wake(job);
}

export function enqueueCompile(input: { userId: string; projectId: string; request: CompileRequest; version: string | null }): CompileJob {
  sweepCompile();
  const active = [...cstate.jobs.values()].filter((j) => j.userId === input.userId && !j.finishedAt);
  if (active.length) throw new CompileError("busy", "앞서 누른 컴파일이 아직 진행 중이에요. 끝나면 다시 눌러 주세요.");
  const job: CompileJob = { id: randomUUID(), userId: input.userId, projectId: input.projectId, request: input.request, version: input.version, createdAt: Date.now(), claimedAt: null, finishedAt: null, events: [], result: null, binary: null, watchers: new Set() };
  cstate.jobs.set(job.id, job);
  const q = cstate.queues.get(input.userId) ?? [];
  q.push(job);
  cstate.queues.set(input.userId, q);
  for (const w of cstate.pollers.get(input.userId) ?? []) w();
  return job;
}

/** 연결 앱이 컴파일 일을 가져간다. 없으면 waitMs까지 기다렸다 null */
export async function claimCompile(userId: string, waitMs = COMPILE_POLL_MS): Promise<CompileJob | null> {
  const take = () => {
    const q = cstate.queues.get(userId) ?? [];
    while (q.length) { const j = q.shift()!; if (j.finishedAt) continue; j.claimedAt = Date.now(); return j; }
    return null;
  };
  const ready = take();
  if (ready || waitMs <= 0) return ready;
  return new Promise((resolve) => {
    const set = cstate.pollers.get(userId) ?? new Set();
    cstate.pollers.set(userId, set);
    const done = () => { clearTimeout(t); set.delete(done); resolve(take()); };
    const t = setTimeout(done, waitMs);
    set.add(done);
  });
}

export function compileJobFor(id: string, userId: string): CompileJob {
  const job = cstate.jobs.get(id);
  if (!job || job.userId !== userId) throw new CompileError("not_found", "컴파일 요청을 찾을 수 없어요. 다시 눌러 주세요.");
  return job;
}

export function pushCompileStatus(id: string, userId: string, text: string) {
  const job = compileJobFor(id, userId);
  if (job.finishedAt || job.events.length >= 200) return job;
  job.events.push({ type: "status", text: text.slice(0, 200) });
  wake(job);
  return job;
}

export type IncomingImage = { name: string; offset: number; base64: string };
const IMAGE_NAME = /^[A-Za-z0-9_.-]{1,80}\.(bin|hex|uf2)$/;

/** 연결 앱이 올린 결과를 검사해 받는다. 크기·개수·주소가 틀리면 받지 않고 실패로 끝낸다 */
export function finishCompile(id: string, userId: string, input: { ok: boolean; log: string; images: IncomingImage[] }): CompileJob {
  const job = compileJobFor(id, userId);
  if (job.finishedAt) return job;
  const log = input.log.slice(-MAX_LOG_CHARS);
  if (!input.ok) { finishWith(job, { ok: false, problems: explainCompileLog(log), log, images: [], version: job.version }); return job; }
  if (!input.images.length || input.images.length > MAX_IMAGES) throw new CompileError("invalid", `결과 파일은 1~${MAX_IMAGES}개여야 해요.`);
  const binary: FlashImage[] = [];
  let total = 0;
  for (const img of input.images) {
    if (!IMAGE_NAME.test(img.name)) throw new CompileError("invalid", "결과 파일 이름이 이상해요.");
    if (!Number.isInteger(img.offset) || img.offset < 0 || img.offset > 0x1000000) throw new CompileError("invalid", "결과 파일 주소가 이상해요.");
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(img.base64)) throw new CompileError("invalid", "결과 파일이 base64가 아니에요.");
    if (img.base64.length * 0.75 > MAX_IMAGE_BYTES + 4) throw new CompileError("too_large", `결과 파일 하나가 ${MAX_IMAGE_BYTES / 1024 / 1024}MB를 넘어요.`);
    const data = new Uint8Array(Buffer.from(img.base64, "base64"));
    total += data.byteLength;
    if (data.byteLength > MAX_IMAGE_BYTES || total > MAX_TOTAL_BYTES) throw new CompileError("too_large", `결과 파일이 모두 합쳐 ${MAX_TOTAL_BYTES / 1024 / 1024}MB를 넘어요.`);
    binary.push({ name: img.name, offset: img.offset, data });
  }
  const offsets = binary.map((b) => b.offset).sort((a, b) => a - b);
  if (new Set(offsets).size !== offsets.length) throw new CompileError("invalid", "결과 파일 주소가 겹쳐요.");
  const images = binary.map((b) => ({ name: b.name, offset: b.offset, size: b.data.byteLength, sha256: createHash("sha256").update(b.data).digest("hex") }));
  finishWith(job, { ok: true, problems: [], log, images, version: job.version }, binary);
  return job;
}

export async function readCompile(id: string, userId: string, from: number, waitMs = 15_000): Promise<{ events: CompileEvent[]; next: number; result: CompileResult | null; binaryReady: boolean }> {
  const job = compileJobFor(id, userId);
  if (!job.finishedAt && !job.claimedAt && Date.now() - job.createdAt > CLAIM_TIMEOUT_MS) finishWith(job, failure("컴퓨터의 달그락 연결 앱이 컴파일을 가져가지 않아요. 연결 앱이 켜져 있는지, 최신 버전인지 확인해 주세요."));
  const snap = () => ({ events: job.events.slice(from), next: job.events.length, result: job.result, binaryReady: !!job.binary });
  if (job.events.length > from || job.finishedAt || waitMs <= 0) return snap();
  return new Promise((resolve) => {
    const done = () => { clearTimeout(t); job.watchers.delete(done); resolve(snap()); };
    const t = setTimeout(done, waitMs);
    job.watchers.add(done);
  });
}

/** 브라우저가 바이너리를 받아 간다. 한 번 주면 서버에서 지운다 */
export function takeBinary(id: string, userId: string): FlashImage[] {
  const job = compileJobFor(id, userId);
  if (!job.binary) throw new CompileError("gone", "바이너리는 한 번만 받을 수 있고 몇 분 뒤 지워져요. 다시 컴파일해 주세요.");
  const out = job.binary;
  job.binary = null;
  return out;
}

export function resetCompileRelay() { cstate.queues.clear(); cstate.jobs.clear(); cstate.pollers.clear(); }

/** 연결 앱에게 넘기는 일의 모양 */
export function compileJobPayload(job: CompileJob) {
  return { id: job.id, projectId: job.projectId, ...job.request };
}
