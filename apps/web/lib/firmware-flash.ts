import { createHash, randomUUID } from "node:crypto";
import type { LocalProject } from "./project-types";

// 펌웨어를 "컴파일 → 브라우저에서 올리기"로 잇는 서버 쪽.
//
// 컴파일은 두 곳 가운데 하나가 한다:
//   - 코드 작업 공간의 코드이거나 연결 앱이 없으면 서버가 한다(lib/code-space/compile.ts의 startFlashCompile → 컴파일 워커).
//   - 그 밖에는 켜져 있는 연결 앱이 arduino-cli로 한다. 이 파일의 우체통이 화면의 "컴파일해 주세요"를 건네고,
//     연결 앱이 만든 바이너리를 그 사람의 브라우저로만 넘긴다. 연결 앱의 도구가 멈추면 서버가 이어받는다(handToServer).
// 그래서 화면은 누가 컴파일했든 같은 주소(/api/helper/compile/<id>, /binary)로 진행·오류·바이너리를 받는다.
//
// 바이너리는 메모리에만 잠깐 있다. 크기 제한이 있고, 브라우저가 한 번 받아 가면 지우고,
// 받아 가지 않아도 몇 분 뒤 지운다. 프로젝트 기록에는 저장하지 않는다(지문 sha256과
// 크기만 올린 기록에 남는다).

export * from "./firmware-shared";
import type { BoardFlash, ChipFamily } from "./firmware-shared";
import { hasUnits, unitById } from "./units";
import { stripSketchSecrets } from "./device/secret-slots";
import { isLead } from "./helper-relay";

// ─── 펌웨어 소스 ────────────────────────────────────────────────────

export type SketchFile = { name: string; content: string };
export type Sketch = { sketchName: string; files: SketchFile[]; version: string | null; source: "workspace" | "build"; /** 값을 가리고 보낸 비밀 파일 이름 */ masked?: string[] };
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
export function sketchFor(project: Pick<LocalProject, "workspaceFiles" | "build">, unitId?: string | null): Sketch | null {
  // 장치가 여럿이면 그 장치의 폴더(units/<id>/)에 있는 파일만 본다. 다른 장치의 코드가 섞이면 안 된다
  const multi = hasUnits(project.build?.blueprint);
  const unit = multi ? unitById(project.build?.blueprint, unitId) : null;
  if (multi && !unit) return null;
  const dir = unit ? `units/${unit.id}/` : null;
  const latest = new Map<string, SketchFile & { at: string }>();
  for (const f of project.workspaceFiles ?? []) {
    if (dir && !f.filename.startsWith(dir)) continue;
    const name = f.filename.split("/").pop() ?? f.filename;
    if (!SKETCH_EXT.test(name)) continue;
    const before = latest.get(name);
    if (!before || before.at <= f.createdAt) latest.set(name, { name, content: f.content, at: f.createdAt });
  }
  let files = [...latest.values()];
  let source: Sketch["source"] = "workspace";
  const inos = files.filter((f) => /\.ino$/i.test(f.name)).sort((a, b) => b.at.localeCompare(a.at));
  if (!inos.length) {
    const mine = (project.build?.artifacts ?? []).filter((a) => a.kind === "firmware" && (!unit || a.unitId === unit.id));
    const art = mine.find((a) => /\.ino$/i.test(a.filename));
    if (!art) return null;
    // 같은 장치 여러 대의 번호 파일(unit_config.h)처럼 서버가 함께 만든 헤더도 넣는다. 작업 파일에 같은 이름이 있으면 그쪽이 이긴다
    const base = (n: string) => n.split("/").pop() ?? n;
    files = [{ name: base(art.filename), content: art.content, at: art.createdAt }, ...mine.filter((a) => /\.h$/i.test(a.filename) && !latest.has(base(a.filename))).map((a) => ({ name: base(a.filename), content: a.content, at: a.createdAt }))];
    source = "build";
  } else {
    // .ino가 여럿이면 arduino-cli가 한 스케치로 이어 붙인다. 가장 새 것 하나만 남긴다.
    files = files.filter((f) => !/\.ino$/i.test(f.name) || f === inos[0]);
    // 서버가 만든 그 장치의 헤더(unit_config.h)가 작업 파일에 없으면 함께 넣는다
    if (unit) for (const a of project.build?.artifacts ?? []) { const n = a.filename.split("/").pop() ?? a.filename; if (a.kind === "firmware" && a.unitId === unit.id && /\.h$/i.test(n) && !files.some((f) => f.name === n)) files.push({ name: n, content: a.content, at: a.createdAt }); }
  }
  const main = files.find((f) => /\.ino$/i.test(f.name))!;
  const sketchName = main.name.replace(/\.ino$/i, "").replace(/[^A-Za-z0-9_]/g, "_").replace(/^(?=[0-9])/, "s") || "firmware";
  const out = files.map((f) => ({ name: f === main ? `${sketchName}.ino` : f.name, content: f.content }));
  // 비밀 값은 컴파일하는 곳으로 보내지 않는다: dalgrak_secrets.h의 빈자리만 넣고, secrets.h의 값은 가린다(lib/device/secret-slots.ts)
  const masked = stripSketchSecrets(out);
  if (out.reduce((n, f) => n + Buffer.byteLength(f.content), 0) > MAX_SKETCH_BYTES) return null;
  return { sketchName, files: out, version: detectVersion(main.content), source, masked };
}

// ─── 컴파일 오류를 쉬운 말로 ────────────────────────────────────────

export type CompileProblem = { file: string | null; line: number | null; raw: string; plain: string; next: string };

/** 소스의 줄을 짚은 오류. 이것이 있어야 "코드에 고칠 곳"이라고 말한다: 줄 없는 error:는 도구가 멈춘 글일 때가 많다 */
const SOURCE_ERROR = /\.(?:ino|h|hpp|c|cc|cpp|S):\d+(?::\d+)?:.*error:/i;
const LINK_ERROR = /undefined reference|multiple definition|Sketch too big|exceeds available space|overflowed/i;
const TOOL_ERROR = /Invalid argument|cannot create temporary|cannot open output file|opening (?:output|dependency) file|CreateProcess|No space left|Permission denied|Access is denied|cannot find the path|컴파일러를 돌리지 못했어요/i;
/**
 * 코드가 아니라 컴파일 도구가 멈춘 글인가. 연결 앱(윈도의 한글 경로, 덜 깔린 보드 파일, 허락 없음)의 실패를
 * "코드에 고칠 곳이 있어요"로 적으면 AI가 멀쩡한 코드를 고치고 사람은 다른 프로그램을 깐다.
 * strict = 연결 앱의 글: 코드의 오류라는 증거가 없으면 도구 쪽으로 본다
 */
export function toolFault(log: string, strict = false): boolean {
  if (/코드 문제가 아니에요/.test(log)) return true;
  const lines = log.split(/\r?\n/);
  if (lines.some((l) => (SOURCE_ERROR.test(l) || LINK_ERROR.test(l)) && !TOOL_ERROR.test(l))) return false;
  return strict || lines.some((l) => TOOL_ERROR.test(l));
}
/** 도구가 멈춘 까닭 한 줄. 연결 앱이 적은 "error: …"가 있으면 그 말 */
const toolReason = (log: string) => log.match(/^error: (.*[가-힣].*)$/m)?.[1]?.slice(0, 300) ?? "컴파일 도구가 멈췄어요. 코드 문제가 아니에요.";

const RULES: Array<{ re: RegExp; plain: (m: RegExpMatchArray) => string; next: (m: RegExpMatchArray) => string }> = [
  { re: /fatal error: ([^:\s]+): No such file or directory/, plain: (m) => `펌웨어가 쓰는 라이브러리 ‘${m[1]}’가 컴퓨터에 없어요.`, next: (m) => `달그락에게 “${m[1]} 라이브러리가 없대요”라고 알려 주세요. 라이브러리 이름을 알려 드리거나 코드를 바꿔 드려요.` },
  { re: /'([^']+)' was not declared in this scope/, plain: (m) => `코드에서 ‘${m[1]}’라는 이름을 찾지 못했어요. 글자가 틀렸거나 라이브러리가 빠졌을 때 나요.`, next: () => "이 오류를 그대로 달그락에게 보내 주세요. 코드를 고쳐 드려요." },
  { re: /expected '([^']+)' before/, plain: (m) => `코드의 문장 부호가 빠졌어요(‘${m[1]}’가 있어야 해요).`, next: () => "이 오류를 그대로 달그락에게 보내 주세요." },
  { re: /multiple definition of [`']([^'`]+)'/, plain: (m) => `‘${m[1]}’가 두 번 만들어져 있어요. 같은 파일이 두 개 들어간 경우가 많아요.`, next: () => "달그락에게 펌웨어 파일을 하나로 정리해 달라고 말해 주세요." },
  { re: /Sketch too big|text section exceeds available space|region `[^`]+' overflowed/, plain: () => "펌웨어가 보드 저장 공간보다 커요.", next: () => "달그락에게 “펌웨어가 너무 크대요”라고 알려 주세요. 파티션 설정이나 코드를 줄여 드려요." },
  { re: /Platform '([^']+)' not found|platform not installed/i, plain: (m) => `보드 지원 파일(${m[1] ?? "코어"})이 아직 설치되지 않았어요.`, next: () => "연결 앱이 설치를 다시 시도하도록 ‘다시 컴파일’을 눌러 주세요." },
  { re: /undefined reference to [`']([^'`]+)'/, plain: (m) => `‘${m[1]}’를 부르는데, 그것을 만든 코드를 찾지 못했어요. 함수 이름만 적고 내용을 안 썼거나 라이브러리 파일이 빠졌을 때 나요.`, next: () => "이 오류를 그대로 달그락에게 보내 주세요. 코드를 고쳐 드려요." },
  { re: /does not name a type/, plain: () => "코드가 모르는 종류(타입)를 썼어요. 라이브러리가 빠졌거나 순서가 틀렸을 때 나요.", next: () => "이 오류를 그대로 달그락에게 보내 주세요." },
  { re: SOURCE_ERROR, plain: () => "코드에 고칠 곳이 있어요.", next: () => "이 오류를 그대로 달그락에게 보내 주세요. 코드를 고쳐 드려요." }
];

/** arduino-cli 출력에서 오류 줄을 골라 쉬운 말로 바꾼다. 같은 뜻은 한 번만 */
export function explainCompileLog(log: string): CompileProblem[] {
  const out: CompileProblem[] = [];
  const seen = new Set<string>();
  for (const raw of log.split(/\r?\n/)) {
    if (!/error|not found|too big|overflowed|undefined reference/i.test(raw) || /^\s*(warning|note):/i.test(raw) || /exit status/i.test(raw)) continue;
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
// 마지막 소식(상태 글) 뒤로 이만큼 조용하면 멈춘 것으로 본다. 처음 한 번은 연결 앱이 보드 지원 파일을
// 설치하느라 10~30분이 걸리므로, 만든 때가 아니라 마지막 소식을 기준으로 재고 전체 상한을 따로 둔다.
const JOB_TTL_MS = 10 * 60_000;
const JOB_HARD_TTL_MS = 60 * 60_000;
const RESULT_TTL_MS = 5 * 60_000;
const CLAIM_TIMEOUT_MS = 60_000;
export const COMPILE_POLL_MS = 20_000;

export type CompileRequest = { fqbn: string; core: string; coreUrl: string | null; coreVersion?: string | null; chip: ChipFamily; layout: BoardFlash["layout"]; sketchName: string; files: SketchFile[] };
export type FlashImage = { name: string; offset: number; data: Uint8Array };
export type ImageMeta = { name: string; offset: number; size: number; sha256: string };
export type CompileEvent = { type: "status"; text: string };
export type CompileResult = { ok: boolean; problems: CompileProblem[]; log: string; images: ImageMeta[]; version: string | null; finishedAt: string; /** 코드가 아니라 도구가 멈췄다. 이 결과는 "코드 오류"로 기록하지 않는다 */ fault?: "tool" };
export type CompileJob = {
  id: string; userId: string; projectId: string; request: CompileRequest; version: string | null;
  /** 장치를 따로 적은 설계에서 컴파일하는 장치 */
  unitId: string | null;
  /** 누가 컴파일하나. server면 연결 앱에게는 보이지 않는다 */
  by: "server" | "helper";
  createdAt: number; claimedAt: number | null; finishedAt: number | null; lastEventAt?: number;
  events: CompileEvent[]; result: CompileResult | null;
  /** 브라우저가 받아 가기 전까지만 있다 */
  binary: FlashImage[] | null;
  watchers: Set<() => void>;
  /** 연결 앱의 도구가 멈췄을 때 서버가 이어받는 길. 없으면 실패로 끝난다 */
  rescue?: (job: CompileJob) => void;
};

type CompileState = { queues: Map<string, CompileJob[]>; jobs: Map<string, CompileJob>; pollers: Map<string, Set<() => void>>; /** 화면이 보드를 열려고 하는 사람: 이때까지 연결 앱은 포트를 놓고 있는다 */ port?: Map<string, number>; /** 연결 앱의 컴파일 도구가 멈춘 사람과 그때. 그동안은 서버가 먼저 한다 */ broken?: Map<string, number> };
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
    if (!job.finishedAt && (now - (job.lastEventAt ?? job.createdAt) > JOB_TTL_MS || now - job.createdAt > JOB_HARD_TTL_MS)) { finishWith(job, failure("컴파일이 너무 오래 걸려 멈췄어요. 연결 앱이 보드 지원 파일을 처음 설치하는 중이었다면, 연결 앱 창에서 설치가 끝난 것을 확인한 뒤 다시 눌러 주세요.")); }
  }
}

const failure = (text: string): Omit<CompileResult, "finishedAt"> => ({ ok: false, problems: [{ file: null, line: null, raw: "", plain: text, next: "연결 앱이 켜져 있는지 보고 다시 눌러 주세요." }], log: "", images: [], version: null, fault: "tool" });
function finishWith(job: CompileJob, result: Omit<CompileResult, "finishedAt">, binary: FlashImage[] | null = null) {
  job.finishedAt = Date.now();
  job.result = { ...result, finishedAt: new Date(job.finishedAt).toISOString() };
  job.binary = binary;
  wake(job);
}

const activeJob = (userId: string) => { sweepCompile(); return [...cstate.jobs.values()].find((j) => j.userId === userId && !j.finishedAt) ?? null; };
const sameSource = (a: CompileRequest, b: CompileRequest) => JSON.stringify([a.fqbn, a.sketchName, a.files]) === JSON.stringify([b.fqbn, b.sketchName, b.files]);

/** 이 프로젝트에서 지금 도는 컴파일. 화면과 AI가 "컴파일 중 · 2분째"를 같은 값으로 말한다 */
export type CompileRunning = { jobId: string; unitId: string | null; board: string; by: "server" | "helper"; since: string; seconds: number; status: string | null };
export function compileRunning(projectId: string, now = Date.now()): CompileRunning | null {
  sweepCompile(now);
  const job = [...cstate.jobs.values()].find((j) => j.projectId === projectId && !j.finishedAt);
  return job ? { jobId: job.id, unitId: job.unitId, board: job.request.fqbn, by: job.by, since: new Date(job.createdAt).toISOString(), seconds: Math.max(0, Math.round((now - job.createdAt) / 1000)), status: job.events.at(-1)?.text ?? null } : null;
}

/** 같은 장치의 같은 코드를 이미 컴파일하는 중이면 그 일. 화면이 새로 만들지 않고 이어서 본다 */
export function joinableCompile(input: { userId: string; projectId: string; unitId?: string | null; request: CompileRequest }): CompileJob | null {
  const job = activeJob(input.userId);
  return job && job.projectId === input.projectId && job.unitId === (input.unitId ?? null) && sameSource(job.request, input.request) ? job : null;
}

/**
 * 컴파일 일을 만든다. 서버가 할 일(by: "server")은 줄에 세우지도, 기다리는 연결 앱을 깨우지도 않는다:
 * 예전에는 줄에 넣은 순간 기다리던 연결 앱이 먼저 가져가서, 서버와 사용자 컴퓨터가 같은 코드를 함께 컴파일했다.
 */
export function enqueueCompile(input: { userId: string; projectId: string; request: CompileRequest; version: string | null; unitId?: string | null; by?: "server" | "helper"; rescue?: CompileJob["rescue"] }): CompileJob {
  if (activeJob(input.userId)) throw new CompileError("busy", "앞서 누른 컴파일이 아직 진행 중이에요. 끝나면 다시 눌러 주세요.");
  const by = input.by ?? "helper", now = Date.now();
  const job: CompileJob = { id: randomUUID(), userId: input.userId, projectId: input.projectId, unitId: input.unitId ?? null, by, request: input.request, version: input.version, createdAt: now, claimedAt: by === "server" ? now : null, finishedAt: null, events: [], result: null, binary: null, watchers: new Set(), ...(by === "helper" && input.rescue ? { rescue: input.rescue } : {}) };
  cstate.jobs.set(job.id, job);
  if (by === "server") return job;
  const q = cstate.queues.get(input.userId) ?? [];
  q.push(job);
  cstate.queues.set(input.userId, q);
  for (const w of [...(cstate.pollers.get(input.userId) ?? [])]) w();
  return job;
}

/**
 * 연결 앱이 컴파일 일을 가져간다. 없으면 waitMs까지 기다렸다 null.
 * deviceId를 알리는 연결 앱은 맡은 컴퓨터(가장 최근에 켠 것)일 때만 가져간다: 보드는 그 컴퓨터에 꽂혀 있다.
 */
export async function claimCompile(userId: string, waitMs = COMPILE_POLL_MS, deviceId: string | null = null): Promise<CompileJob | null> {
  const take = () => {
    if (deviceId && !isLead(userId, deviceId)) return null;
    const q = cstate.queues.get(userId) ?? [];
    while (q.length) { const j = q.shift()!; if (j.finishedAt || j.by === "server") continue; j.claimedAt = Date.now(); return j; }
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
  job.lastEventAt = Date.now();
  wake(job);
  return job;
}

/** 컴파일을 해 보지도 못하고 끝낼 때(서버가 바쁘거나 꺼짐). 코드의 잘못이 아니므로 이유와 다음 할 일을 그대로 보여 준다 */
export function failCompile(id: string, userId: string, plain: string, next: string, log = ""): CompileJob {
  const job = compileJobFor(id, userId);
  if (job.finishedAt) return job;
  finishWith(job, { ok: false, fault: "tool", problems: [{ file: null, line: null, raw: "", plain: plain.slice(0, 400), next: next.slice(0, 300) }], log: log.slice(-MAX_LOG_CHARS), images: [], version: job.version });
  return job;
}

const BROKEN_MS = 24 * 60 * 60_000;
/** 이 사람의 연결 앱은 최근에 도구가 멈췄다. 같은 실패를 되풀이하지 않게 서버가 먼저 한다 */
export const helperToolsBroken = (userId: string, now = Date.now()) => now - (cstate.broken?.get(userId) ?? -Infinity) < BROKEN_MS;

/** 연결 앱이 못 한 일을 서버가 이어받는다. 화면은 같은 주소에서 그대로 기다린다 */
function handToServer(job: CompileJob, why: string): boolean {
  const rescue = job.rescue; if (!rescue || job.finishedAt || job.by === "server") return false;
  job.by = "server"; job.claimedAt = Date.now(); job.rescue = undefined;
  pushCompileStatus(job.id, job.userId, why);
  rescue(job);
  return true;
}

export type IncomingImage = { name: string; offset: number; base64: string };
const IMAGE_NAME = /^[A-Za-z0-9_.-]{1,80}\.(bin|hex|uf2)$/;

/** 연결 앱이 올린 결과를 검사해 받는다. 크기·개수·주소가 틀리면 받지 않고 실패로 끝낸다 */
export function finishCompile(id: string, userId: string, input: { ok: boolean; log: string; images: IncomingImage[] }): CompileJob {
  const job = compileJobFor(id, userId);
  if (job.finishedAt) return job;
  const log = input.log.slice(-MAX_LOG_CHARS);
  if (!input.ok) {
    // 아는 모양의 오류 줄이 하나도 없어도 빈손으로 끝내지 않는다: 화면이 무엇을 할지 한 줄은 보여 줘야 한다
    const byHelper = job.by === "helper";
    if (toolFault(log, byHelper)) {
      if (byHelper) { (cstate.broken ??= new Map()).set(userId, Date.now()); if (handToServer(job, "이 컴퓨터의 컴파일 도구가 멈춰서 서버가 이어서 만들어요.")) return job; }
      finishWith(job, { ok: false, fault: "tool", problems: [{ file: null, line: null, raw: "", plain: toolReason(log), next: "코드는 고치지 않아도 돼요. 잠시 뒤 다시 눌러 주세요. 또 그러면 ‘원래 오류 글 보기’의 글을 달그락에게 보내 주세요." }], log, images: [], version: job.version });
      return job;
    }
    const problems = explainCompileLog(log);
    finishWith(job, { ok: false, problems: problems.length ? problems : [{ file: null, line: null, raw: "", plain: "펌웨어를 만들지 못했는데, 이유를 쉬운 말로 바꾸지 못했어요.", next: "‘원래 오류 글 보기’를 열어 그 글을 달그락에게 그대로 보내 주세요." }], log, images: [], version: job.version });
    return job;
  }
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
  if (job.by === "helper") cstate.broken?.delete(userId);
  finishWith(job, { ok: true, problems: [], log, images, version: job.version }, binary);
  return job;
}

export async function readCompile(id: string, userId: string, from: number, waitMs = 15_000): Promise<{ events: CompileEvent[]; next: number; result: CompileResult | null; binaryReady: boolean }> {
  const job = compileJobFor(id, userId);
  if (!job.finishedAt && !job.claimedAt && Date.now() - job.createdAt > CLAIM_TIMEOUT_MS && !handToServer(job, "연결 앱이 대답하지 않아서 서버가 만들어요.")) finishWith(job, failure("컴퓨터의 달그락 연결 앱이 컴파일을 가져가지 않아요. 연결 앱이 켜져 있는지, 최신 버전인지 확인해 주세요."));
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

/** 화면이 보드를 쓰는 동안 연결 앱이 포트를 비켜 주는 시간 */
export const PORT_YIELD_MS = 90_000;
/** 화면이 보드를 열려고 한다: 기다리던 연결 앱을 깨워 바로 알린다 */
export function wantPort(userId: string, now = Date.now()) {
  (cstate.port ??= new Map()).set(userId, now + PORT_YIELD_MS);
  for (const w of [...(cstate.pollers.get(userId) ?? [])]) w();
}
/** 연결 앱이 포트를 비켜야 하면 남은 시간(밀리초), 아니면 0 */
export const portWanted = (userId: string, now = Date.now()) => Math.max(0, (cstate.port?.get(userId) ?? 0) - now);

export function resetCompileRelay() { cstate.port?.clear(); cstate.queues.clear(); cstate.jobs.clear(); cstate.pollers.clear(); }

/** 연결 앱에게 넘기는 일의 모양 */
export function compileJobPayload(job: CompileJob) {
  return { id: job.id, projectId: job.projectId, ...job.request };
}
