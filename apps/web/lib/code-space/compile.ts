import { createHash } from "node:crypto";
import { CompileError, boardCatalogId, boardFlashFor, unsupportedBoardName, unsupportedBoardText, compileRunning, enqueueCompile, failCompile, finishCompile, joinableCompile, pushCompileStatus, readCompile, sketchFor, type BoardFlash, type CompileJob, type CompileProblem, type ImageMeta } from "../firmware-flash";
import { helperStatus } from "../helper-relay";
import type { LocalProject } from "../project-types";
import { numberFiles } from "../unit-number";
import { instanceIndex, unitById } from "../units";
import { compilerErrorLines } from "../../../../services/compile-worker/src/sandbox";
import { compileLimits, compileRunner, probeCompiler, type CompilerStatus, type RunResult } from "./compiler";
import { compileNote, firmwareMain, pinDefs, pinMismatches, scopesOf, PIN_FIX, type CodeScope } from "./design-link";
import { CodeError } from "./ops";
import { recordCompile, withCodeSpace } from "./service";
import type { CodeActor, CodeSpace } from "./types";
import { MASKED_COMPILE_NOTE, stripSketchSecrets } from "../device/secret-slots";

// 코드 작업 공간의 펌웨어를 컴파일해 "브라우저에서 올리기"로 넘긴다.
//
// 결과(바이너리)는 연결 앱 컴파일과 같은 우체통(lib/firmware-flash.ts)에 둔다. 그래서 화면은 같은 주소
// (/api/helper/compile/<id>, /binary)로 진행과 결과를 받고, 바이너리는 메모리에 잠깐만 있다가 한 번 주면 지워진다.
// 서버에 툴체인이 없고 그 사람의 연결 앱이 켜져 있으면, 같은 일을 연결 앱이 가져가 컴파일한다.
//
// 제한: 계정당 한 번에 하나(우체통의 규칙), 계정당 한 시간·하루 횟수(아래), 서버 전체 동시 실행 수(줄 세우기).
// CODE_COMPILE=remote면 컴파일은 별도 컴파일 서버가 하고(이 서버는 컴파일러를 실행하지 않는다), 줄 세우기도 그쪽이 한다.
// 계정별 횟수·동시 하나·프로젝트 소유 확인·핀 어긋남 막음은 어느 방식에서나 이 서버가 한다.

export type CodeProblem = { path: string | null; line: number | null; column: number | null; message: string; plain: string; next: string; excerpt: string | null };
export type CompileOutcome =
  | { status: "done"; ok: boolean; jobId: string; board: string; version: string | null; problems: CodeProblem[]; logTail: string; images: ImageMeta[]; by: "server" | "helper"; isolation: string | null; remaining: { hour: number; day: number }; /** 값을 가리고 보낸 비밀 파일 이름 */ masked?: string[]; /** 장치를 따로 적은 설계일 때 컴파일한 장치 */ unit: { id: string; name: string } | null }
  | { status: "refused"; code: "no_board" | "no_firmware" | "not_arduino" | "pins" | "rate" | "busy" | "unavailable" | "too_large" | "pick_unit" | "no_unit" | "linux"; reason: string; details?: string[]; /** 고를 수 있는 장치(pick_unit·no_unit일 때) */ units?: Array<{ id: string; name: string; board: string; compilable: boolean }> };

const stateKey = Symbol.for("dalgeurak.codeCompile");
type State = { runs: Map<string, number[]>; active: number; waiters: Array<() => void> };
const state: State = ((globalThis as Record<symbol, unknown>)[stateKey] as State | undefined) ?? { runs: new Map(), active: 0, waiters: [] };
(globalThis as Record<symbol, unknown>)[stateKey] = state;
export function resetCompileCounters() { state.runs.clear(); state.active = 0; state.waiters = []; watched.clear(); }

const HOUR = 60 * 60_000;
function usage(userId: string, now: number) {
  const limits = compileLimits();
  const runs = (state.runs.get(userId) ?? []).filter((t) => now - t < 24 * HOUR);
  state.runs.set(userId, runs);
  const hour = runs.filter((t) => now - t < HOUR).length;
  return { runs, hour, day: runs.length, limits };
}

/** 컴파일 횟수 제한에 걸렸으면 이유를, 아니면 null */
export function rateReason(userId: string, now = Date.now()): string | null {
  const { runs, hour, day, limits } = usage(userId, now);
  if (day >= limits.perDay) { const wait = Math.ceil((runs[0] + 24 * HOUR - now) / HOUR); return `오늘 할 수 있는 컴파일 ${limits.perDay}번을 다 썼어요. 약 ${wait}시간 뒤에 다시 할 수 있어요. 서버의 컴파일 자리를 여러 사람이 나눠 쓰기 때문에 횟수를 정해 두었어요. 급하면 달그락 연결 앱을 켜 두세요. 내 컴퓨터에서 이어서 만들어요.`; }
  if (hour >= limits.perHour) { const oldest = runs.filter((t) => now - t < HOUR)[0]; const wait = Math.max(1, Math.ceil((oldest + HOUR - now) / 60_000)); return `한 시간에 할 수 있는 컴파일 ${limits.perHour}번을 다 썼어요. 약 ${wait}분 뒤에 다시 할 수 있어요. 서버의 컴파일 자리를 여러 사람이 나눠 쓰기 때문에 횟수를 정해 두었어요. 그동안 오류를 한 번에 모아서 고쳐 두면 좋아요.`; }
  return null;
}
export function compileRemaining(userId: string, now = Date.now()) { const { hour, day, limits } = usage(userId, now); return { hour: Math.max(0, limits.perHour - hour), day: Math.max(0, limits.perDay - day) }; }

async function slot<T>(onWait: () => void, work: () => Promise<T>): Promise<T> {
  if (state.active >= compileLimits().concurrency) { onWait(); await new Promise<void>((resolve) => state.waiters.push(resolve)); }
  state.active += 1;
  try { return await work(); }
  finally { state.active -= 1; state.waiters.shift()?.(); }
}

/** 서버에서 컴파일하지 못할 때 알려 줄 다른 길 */
/** 화면에 보이는 '할 일' 한 줄 (서버가 코드를 바꿔 주지 못할 때) */
export const COMPILE_RETRY = "잠시 뒤 '펌웨어'에서 '다시 시도'를 눌러 주세요.";
// 대장에게: 사람에게 무엇을 어떻게 말할지. 브라우저로 올릴 수 있는 보드에 Arduino IDE 길을 권하지 않는다(비개발자는 거기서 멈춘다)
const OTHER_WAYS = `사람에게는 한 줄로만 말해요: "지금은 코드를 올릴 수 없어요. 달그락 서버가 잠시 쉬고 있어요. ${COMPILE_RETRY}" 코드의 잘못이 아니에요. "지금 하실 일은 없어요"로 끝내지 않고, Arduino IDE로 올리는 길이나 연결 앱 설치는 사람이 먼저 물었을 때만 말해요.`;

const SKETCH_EXT = /\.(ino|h|hpp|c|cc|cpp|S)$/i;
export const MAX_FIRMWARE_BYTES = 400_000;

/** 작업 공간에서 컴파일할 파일 묶음: 중심 .ino가 있는 폴더의 소스(와 그 아래 src/)를 한 스케치로 */
export function sketchFromSpace(space: Pick<CodeSpace, "files">, unitDir?: string): { sketchName: string; dir: string; main: string; version: string | null; files: Array<{ name: string; content: string }>; masked: string[] } | null {
  // unitDir을 주면 그 장치 폴더 안의 것만 본다(다른 장치의 코드가 섞이면 안 된다)
  const { main, version } = firmwareMain(space, unitDir);
  if (!main || !/\.ino$/i.test(main)) return null;
  const dir = main.includes("/") ? main.slice(0, main.lastIndexOf("/") + 1) : "";
  const sketchName = main.slice(dir.length).replace(/\.ino$/i, "").replace(/[^A-Za-z0-9_]/g, "_").replace(/^(?=[0-9])/, "s") || "firmware";
  const files: Array<{ name: string; content: string }> = [];
  for (const file of space.files) {
    if (!file.path.startsWith(dir) || !SKETCH_EXT.test(file.path)) continue;
    const rest = file.path.slice(dir.length);
    if (rest.includes("/") && !rest.startsWith("src/")) continue;
    // .ino가 여럿이면 arduino-cli가 이어 붙인다. 중심 파일 하나만 쓴다.
    if (/\.ino$/i.test(rest) && file.path !== main) continue;
    files.push({ name: file.path === main ? `${sketchName}.ino` : rest, content: file.content });
  }
  // 비밀 값은 컴파일하는 곳으로 보내지 않는다(lib/device/secret-slots.ts)
  const masked = stripSketchSecrets(files);
  return { sketchName, dir, main, version, files, masked };
}

/** 같은 장치 여러 대: 고른 한 대의 번호를 넣은 사본. 고르지 않았거나 한 대뿐이면 그대로 (numbered는 null) */
export function numberSketch<S extends { files: Array<{ name: string; content: string }> }>(project: LocalProject, unitId: string | null | undefined, instance: string | null | undefined, sketch: S): S & { numbered: boolean | null } {
  const made = numberFiles(sketch.files, unitId ? unitById(project.build?.blueprint, unitId) : null, instance);
  return { ...sketch, files: made.files, numbered: made.set };
}
/** 화면이 보낸 한 대가 그 장치의 것인가 */
const wrongInstance = (project: LocalProject, unitId: string | null | undefined, instance: string | null | undefined): Refused | null => {
  if (!instance || (unitId && instanceIndex(unitById(project.build?.blueprint, unitId), instance) !== null)) return null;
  return { status: "refused", code: "no_unit", reason: "그 한 대를 설계에서 찾지 못했어요. 화면을 새로 고친 뒤 다시 골라 주세요." };
};

/** 컴파일러 글에서 "파일:줄:칸: error: 글"을 모두 뽑는다 */
export function parseErrors(log: string, sketch: { dir: string; main: string; sketchName: string }, space: Pick<CodeSpace, "files">): Array<{ path: string | null; line: number | null; column: number | null; message: string; excerpt: string | null }> {
  const out: Array<{ path: string | null; line: number | null; column: number | null; message: string; excerpt: string | null }> = [];
  const seen = new Set<string>();
  for (const found of compilerErrorLines(log, 200)) {
    const name = found.file.split("/").pop()!;
    const rest = found.file.includes("src/") ? found.file.slice(found.file.lastIndexOf("src/")) : name;
    const path = name === `${sketch.sketchName}.ino` ? sketch.main : space.files.find((f) => f.path === `${sketch.dir}${rest}`)?.path ?? space.files.find((f) => f.path.endsWith(`/${name}`) || f.path === name)?.path ?? null;
    const line = found.line;
    const key = `${path}:${line}:${found.message}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const source = path ? space.files.find((f) => f.path === path)?.content.split("\n")[line - 1] : undefined;
    out.push({ path, line, column: found.column, message: found.message, excerpt: source !== undefined ? source.trim().slice(0, 160) : null });
    if (out.length >= 20) break;
  }
  return out;
}

function imagesFor(run: RunResult, board: BoardFlash, sketchName: string): Array<{ name: string; offset: number; base64: string }> {
  const by = (suffix: string) => run.files.find((f) => f.name === `${sketchName}.ino${suffix}`);
  const b64 = (data: Uint8Array) => Buffer.from(data).toString("base64");
  if (board.layout) {
    const parts: Array<[ReturnType<typeof by>, number, string]> = [[by(".bootloader.bin"), board.layout.bootloader, "bootloader.bin"], [by(".partitions.bin"), board.layout.partitions, "partitions.bin"], [run.files.find((f) => f.name === "boot_app0.bin"), board.layout.bootApp0, "boot_app0.bin"], [by(".bin"), board.layout.app, "app.bin"]];
    return parts.filter((p): p is [NonNullable<ReturnType<typeof by>>, number, string] => !!p[0]).map(([file, offset, name]) => ({ name, offset, base64: b64(file.data) }));
  }
  const main = by(".uf2") ?? by(".hex") ?? by(".bin") ?? run.files[0];
  return main ? [{ name: `firmware.${main.name.split(".").pop()}`, offset: 0, base64: b64(main.data) }] : [];
}

/** 보드를 못 정했을 때의 말: 회로에 보드가 없는 것과, 있는데 아직 지원하지 않는 보드인 것을 가른다 */
function noBoardText(project: LocalProject, unitId?: string | null): string {
  const name = unsupportedBoardName(project, unitId);
  return name ? unsupportedBoardText(name) : "이 프로젝트의 보드를 아직 몰라요. 회로에 보드(부품 카드에 있는 보드)를 넣으면 컴파일할 수 있어요.";
}

type Refused = Extract<CompileOutcome, { status: "refused" }>;

/** 서버가 이 보드를 컴파일할 수 있는가(보드 지원 파일이 설치돼 있는가) */
export const serverHasCore = (compiler: Pick<CompilerStatus, "available" | "isolation" | "cores">, board: Pick<BoardFlash, "core">) => compiler.available && (compiler.isolation === "test" || compiler.cores.includes(board.core));

/** 서버에서 컴파일하기 전에 보는 것: 그 보드의 지원 파일이 있는지, 이 사람의 횟수가 남았는지 */
function serverRefusal(compiler: CompilerStatus, board: BoardFlash, userId: string, now?: number): Refused | null {
  if (!serverHasCore(compiler, board)) return { status: "refused", code: "unavailable", reason: `${board.boardName}용 보드 지원 파일(${board.core})이 서버에 설치돼 있지 않아요. 지금 서버에서 컴파일할 수 있는 보드 종류: ${compiler.cores.join(", ")}. ${OTHER_WAYS}` };
  const limited = rateReason(userId, now);
  return limited ? { status: "refused", code: "rate", reason: limited } : null;
}

/**
 * 우체통에 넣은 일을 서버가 컴파일해 결과를 우체통에 둔다(화면은 연결 앱이 했을 때와 같은 주소로 받는다).
 * 컴파일을 해 보지도 못했으면(컴파일 서버가 바쁘거나 꺼짐) 횟수에서 빼고 그 이유를 돌려준다.
 */
async function runOnServer(input: { userId: string; job: CompileJob; board: BoardFlash; sketchName: string; files: Array<{ name: string; content: string }>; remote: boolean; now?: number }): Promise<{ isolation: string | null; unavailable?: { code: "busy" | "unavailable"; reason: string } }> {
  const { userId, job, board } = input;
  const counted = input.now ?? Date.now();
  state.runs.set(userId, [...(state.runs.get(userId) ?? []), counted]);
  const call = () => compileRunner()({ fqbn: board.fqbn, sketchName: input.sketchName, files: input.files, onStatus: (text) => { try { pushCompileStatus(job.id, userId, text); } catch { /* 일이 이미 끝났으면 넘어간다 */ } } });
  // 컴파일 서버에 맡길 때는 그쪽이 줄을 세운다. 이 서버에서 직접 할 때만 여기서 줄을 세운다
  const run = await (input.remote ? call() : slot(() => pushCompileStatus(job.id, userId, "앞선 컴파일이 끝나기를 기다리고 있어요."), call))
    .catch((error): RunResult => ({ ok: false, log: `컴파일러를 돌리지 못했어요: ${error instanceof Error ? error.message : "알 수 없는 오류"}`, files: [], isolation: "none" }));
  if (run.unavailable) {
    // 컴파일을 해 보지도 못했다(컴파일 서버가 바쁘거나 꺼짐). 코드의 잘못이 아니니 횟수에서 빼고, 이유와 다른 길을 알려 준다
    const runs = state.runs.get(userId) ?? [];
    const at = runs.lastIndexOf(counted);
    if (at >= 0) { runs.splice(at, 1); state.runs.set(userId, runs); }
    try { failCompile(job.id, userId, run.log, run.unavailable === "busy" ? "1분쯤 뒤에 다시 눌러 주세요." : COMPILE_RETRY); } catch (error) { if (!(error instanceof CompileError)) throw error; }
    return { isolation: run.isolation, unavailable: { code: run.unavailable === "busy" ? "busy" : "unavailable", reason: `${run.log} ${OTHER_WAYS}` } };
  }
  if (run.timedOut) {
    // 시간 상한을 넘겼다. 오류 줄이 없으니 이유를 직접 적는다(횟수에는 넣는다: 서버의 자리를 썼다)
    try { failCompile(job.id, userId, `컴파일이 시간 상한(${Math.round(compileLimits().timeoutMs / 1000)}초)을 넘어 멈췄어요.`, "코드가 아주 크거나 서버가 바쁠 때 그래요. 잠시 뒤 다시 눌러 주세요. 계속 그러면 달그락에게 알려 주세요.", run.log); } catch (error) { if (!(error instanceof CompileError)) throw error; }
    return { isolation: run.isolation };
  }
  const images = run.ok ? imagesFor(run, board, input.sketchName) : [];
  try { finishCompile(job.id, userId, images.length ? { ok: true, log: run.log, images } : { ok: false, log: run.ok ? `${run.log}\nerror: 결과 파일을 찾지 못했어요.` : run.log || "error: 컴파일이 실패했어요.", images: [] }); }
  catch (error) { if (!(error instanceof CompileError)) throw error; finishCompile(job.id, userId, { ok: false, log: `${run.log}\nerror: ${error.message}`, images: [] }); }
  return { isolation: run.isolation };
}

const plainFor = (problems: CompileProblem[], index: number, message: string) => problems[index] ?? problems.find((p) => p.raw.includes(message.slice(0, 40))) ?? null;

const unitChoices = (scopes: CodeScope[]) => scopes.map((s) => ({ id: s.unit.id, name: s.unit.name, board: s.unit.board, compilable: compileNote(s).compilable }));
const choiceLines = (scopes: CodeScope[]) => scopes.map((s) => `${s.unit.id}: ${s.unit.name} · ${s.unit.board}${compileNote(s).compilable ? "" : s.platform === "linux" ? " (리눅스 컴퓨터라 컴파일하지 않아요)" : " (컴파일하지 않고 그대로 복사해 올려요)"}`);

/**
 * 어느 장치를 컴파일할지 정한다. 장치가 둘 이상인데 고르지 않았으면 거절한다:
 * 첫 장치로 알아서 처리하면 다른 보드용 결과를 엉뚱한 보드에 올리게 된다.
 * 장치를 따로 적지 않은 예전 프로젝트는 scope가 하나뿐이고, 회로가 아직 없으면 null이다.
 */
export function pickScope(project: LocalProject, unitId?: string | null): { scope: CodeScope | null } | Extract<CompileOutcome, { status: "refused" }> {
  const scopes = scopesOf(project);
  const multi = scopes.some((s) => s.multi);
  if (!multi) {
    if (unitId) return { status: "refused", code: "no_unit", reason: "이 설계는 장치를 따로 나누지 않아서 장치를 고르지 않아요. unitId 없이 다시 해 주세요." };
    return { scope: scopes[0] ?? null };
  }
  if (!unitId) {
    if (scopes.length === 1) return { scope: scopes[0] };
    return { status: "refused", code: "pick_unit", reason: `이 프로젝트는 코드가 올라가는 장치가 ${scopes.length}가지라, 어느 장치를 컴파일할지 골라야 해요. 장치마다 보드가 달라서 달그락이 알아서 고르지 않아요. 장치 id를 골라 다시 해 주세요.`, details: choiceLines(scopes), units: unitChoices(scopes) };
  }
  const scope = scopes.find((s) => s.unit.id === unitId);
  if (!scope) return { status: "refused", code: "no_unit", reason: `'${unitId}'는 이 설계의 장치가 아니에요. 아래에서 골라 주세요.`, details: choiceLines(scopes), units: unitChoices(scopes) };
  return { scope };
}

/**
 * 컴파일한다. 끝날 때까지 기다렸다가 결과를 돌려준다(화면은 jobId로 진행을 따로 읽을 수 있다).
 * onJob: 일이 만들어지면 바로 알려 준다(화면이 진행을 읽기 시작하게).
 */
export async function compileCodeSpace(input: { userId: string; project: LocalProject; space: CodeSpace; by: CodeActor; /** 장치를 따로 적은 설계에서 컴파일할 장치의 id */ unitId?: string | null; /** 같은 장치 여러 대 가운데 이 한 대. 그 번호를 넣어 컴파일한다 */ instance?: string | null; onJob?: (jobId: string) => void; now?: number }): Promise<CompileOutcome> {
  const { project, space, userId } = input;
  const picked = pickScope(project, input.unitId);
  if ("status" in picked) return picked;
  const scope = picked.scope;
  const unit = scope?.multi ? { id: scope.unit.id, name: scope.unit.name } : null;
  const who = unit ? `${unit.name}의 ` : "";
  const folder = scope?.multi ? scope.dir : "firmware/";
  // 리눅스 컴퓨터(라즈베리 파이 등)는 컴파일 대상이 아니다. 이유와 그 장치의 길을 알려 준다
  if (scope && scope.platform === "linux") return { status: "refused", code: "linux", reason: compileNote(scope).why! };
  if (scope && scope.platform !== "arduino" && (scope.multi || scope.platform !== "micropython")) return { status: "refused", code: "not_arduino", reason: compileNote(scope).why! };
  const board = boardFlashFor(boardCatalogId(project, unit?.id));
  if (!board) return { status: "refused", code: "no_board", reason: unit ? `${unit.name}의 보드(${scope!.unit.board})는 달그락이 컴파일할 줄 아는 보드 목록에 없어요. 회로의 그 보드 부품을 부품 카드에 있는 보드로 맞추면 컴파일할 수 있어요. ` : noBoardText(project) };
  const wrong = wrongInstance(project, unit?.id, input.instance);
  if (wrong) return wrong;
  const found = sketchFromSpace(space, scope?.multi ? scope.dir : undefined), sketch = found && numberSketch(project, unit?.id, input.instance, found);
  if (!sketch) {
    const python = space.files.some((f) => /(^|\/)main\.py$/.test(f.path) && (!scope?.multi || f.path.startsWith(scope.dir)));
    return python
      ? { status: "refused", code: "not_arduino", reason: `${who || "이 "}펌웨어는 파이썬(MicroPython)이라 컴파일하지 않아요. 묶음을 내려받아 보드에 그대로 복사해 올려요.` }
      : { status: "refused", code: "no_firmware", reason: `컴파일할 ${who}Arduino 펌웨어(.ino)가 작업 공간에 없어요. ${folder} 폴더에 .ino 파일을 만들어 주세요.` };
  }
  if (sketch.files.reduce((n, f) => n + Buffer.byteLength(f.content), 0) > MAX_FIRMWARE_BYTES) return { status: "refused", code: "too_large", reason: `${who}펌웨어 소스가 모두 합쳐 ${MAX_FIRMWARE_BYTES / 1000}KB를 넘어요. 쓰지 않는 파일을 ${folder} 밖으로 옮기거나 지워 주세요.` };
  sketch.files = numberFiles(sketch.files, scope?.unit, input.instance).files;
  // 핀 검사는 컴파일하는 그 장치의 코드만 본다(다른 장치의 문제로 이 장치를 막지 않는다. 그 문제는 요약에 따로 뜬다)
  const pins = pinMismatches(pinDefs(space), project, unit?.id);
  if (pins.approved && pins.mismatches.length) return { status: "refused", code: "pins", reason: `${who}코드의 핀 번호가 사람이 승인한 회로와 달라서 컴파일하지 않았어요. 꼭 고쳐야 해요.\n${PIN_FIX}`, details: pins.mismatches.map((m) => m.text) };
  const compiler = await probeCompiler();
  const helperOnline = helperStatus(userId).online;
  if (!compiler.available && !helperOnline) return { status: "refused", code: "unavailable", reason: `${compiler.reason ?? "지금은 서버에서 컴파일할 수 없어요."} ${OTHER_WAYS}` };
  if (compiler.available) {
    const refused = serverRefusal(compiler, board, userId, input.now);
    if (refused) return refused;
  }
  let job;
  try { job = enqueueCompile({ userId, projectId: project.id, unitId: unit?.id, by: compiler.available ? "server" : "helper", version: sketch.version, request: { fqbn: board.fqbn, core: board.core, coreUrl: board.coreUrl, coreVersion: board.coreVersion ?? null, chip: board.chip, layout: board.layout, sketchName: sketch.sketchName, files: sketch.files } }); }
  catch (error) { if (error instanceof CompileError) return { status: "refused", code: "busy", reason: error.message }; throw error; }
  input.onJob?.(job.id);
  if (sketch.masked.length) pushCompileStatus(job.id, userId, MASKED_COMPILE_NOTE(sketch.masked));
  let by: "server" | "helper" = "helper";
  let isolation: string | null = null;
  if (compiler.available) {
    by = "server";
    const ran = await runOnServer({ userId, job, board, sketchName: sketch.sketchName, files: sketch.files, remote: compiler.mode === "remote", now: input.now });
    isolation = ran.isolation;
    if (ran.unavailable) return { status: "refused", code: ran.unavailable.code, reason: ran.unavailable.reason };
  } else {
    pushCompileStatus(job.id, userId, "서버에는 컴파일 도구가 없어서 내 컴퓨터의 연결 앱에게 맡겼어요.");
  }
  // 결과를 기다린다(서버가 했으면 이미 끝나 있다. 연결 앱이면 끝날 때까지)
  const deadline = Date.now() + (by === "server" ? 5_000 : 10 * 60_000);
  let result = (await readCompile(job.id, userId, 0, 0)).result;
  while (!result && Date.now() < deadline) result = (await readCompile(job.id, userId, Number.MAX_SAFE_INTEGER, 15_000)).result;
  if (!result) return { status: "refused", code: "unavailable", reason: "컴파일이 끝나지 않았어요. 연결 앱 창을 확인하고 다시 해 주세요." };
  // 도구가 멈춘 것은 코드의 결과가 아니다: "코드에 고칠 곳"으로 적지 않고, 이유와 원래 글을 그대로 돌려준다
  if (result.fault === "tool") return { status: "refused", code: "unavailable", reason: `${result.problems[0]?.plain ?? "컴파일 도구가 멈췄어요."} 코드를 고치지 마세요. ${OTHER_WAYS}`, ...(result.log ? { details: [`컴파일러의 글: ${result.log.slice(-1200)}`] } : {}) };
  const errors = result.ok ? [] : parseErrors(result.log, sketch, space);
  const problems: CodeProblem[] = errors.length
    ? errors.map((e, i) => { const plain = plainFor(result!.problems, i, e.message); return { ...e, plain: plain?.plain ?? "코드에 고칠 곳이 있어요.", next: plain?.next ?? "이 줄을 고친 뒤 다시 컴파일해 주세요." }; })
    : result.problems.map((p) => ({ path: p.file ? space.files.find((f) => f.path.endsWith(p.file!))?.path ?? p.file : null, line: p.line, column: null, message: p.raw, plain: p.plain, next: p.next, excerpt: null }));
  const app = result.images.find((i) => i.name === "app.bin" || i.name.startsWith("firmware.")) ?? result.images[result.images.length - 1];
  await recordCompile(project.id, project.ownerId ?? null, { at: result.finishedAt, ok: result.ok, board: board.boardName, version: result.version, by: input.by, ...(unit ? { unitId: unit.id } : {}), problems: problems.slice(0, 5).map((p) => ({ file: p.path, line: p.line, plain: p.plain })), ...(app ? { size: app.size, sha256: app.sha256 } : {}) }).catch(() => {});
  return { status: "done", ok: result.ok, jobId: job.id, board: board.boardName, version: result.version, problems, logTail: result.log.slice(-4000), images: result.images, by, isolation, remaining: compileRemaining(userId, input.now), unit, masked: sketch.masked };
}

// ─── AI의 컴파일: 짧게 기다리고, 오래 걸리면 하던 일을 하게 돌려보낸다 ───────

// ESP32는 라이브러리까지 컴파일하면 몇 분이 걸리는데, AI 쪽 연결은 60초면 답을 포기한다. 끝까지 붙들고 있으면
// 컴파일은 성공했는데 AI는 실패로 알고, 다시 부르면 "아직 진행 중"만 들었다. 그래서 40초까지만 기다리고 "컴파일 중"으로 답한다.
// 같은 장치를 다시 부르면 그 일을 이어 기다리고, 그사이에 끝났으면 그 결과를 준다.
export const COMPILE_TOOL_WAIT_MS = () => { const n = Number(process.env.CODE_COMPILE_TOOL_WAIT_MS); return Number.isFinite(n) && n >= 0 && process.env.CODE_COMPILE_TOOL_WAIT_MS ? Math.min(n, 50_000) : 40_000; };
const KEEP_OUTCOME_MS = 30 * 60_000;
export type CompileRunningOutcome = { status: "running"; jobId: string; unit: { id: string; name: string } | null; seconds: number; /** 도는 동안 코드가 바뀌었다: 이 컴파일은 고치기 전의 코드다 */ changed: boolean; /** 다른 장치의 컴파일이 돌고 있어 시작하지 못했다 */ other: boolean };
type Watched = { userId: string; source: string; startedAt: number; jobId: string; unit: { id: string; name: string } | null; outcome: Promise<CompileOutcome>; done: CompileOutcome | null; /** AI가 결과를 받았다 */ told: boolean };
const watchKey = Symbol.for("dalgeurak.codeCompileWatched");
const watched: Map<string, Watched> = ((globalThis as Record<symbol, unknown>)[watchKey] as Map<string, Watched> | undefined) ?? new Map();
(globalThis as Record<symbol, unknown>)[watchKey] = watched;
const sourceOf = (space: Pick<CodeSpace, "files">) => createHash("sha256").update(JSON.stringify(space.files.map((f) => [f.path, f.content]).sort((a, b) => (a[0] < b[0] ? -1 : 1)))).digest("hex");

export async function compileForAgent(input: { userId: string; project: LocalProject; space: CodeSpace; unitId?: string | null; waitMs?: number; now?: number }): Promise<CompileOutcome | CompileRunningOutcome> {
  const { userId, project } = input;
  const picked = pickScope(project, input.unitId);
  if ("status" in picked) return picked;
  const unitId = picked.scope?.multi ? picked.scope.unit.id : null;
  const waitMs = input.waitMs ?? COMPILE_TOOL_WAIT_MS(), called = Date.now();
  for (const [k, w] of watched) if (w.done && Date.now() - w.startedAt > KEEP_OUTCOME_MS) watched.delete(k);
  const key = `${userId}:${project.id}:${unitId ?? ""}`;
  const dir = picked.scope?.multi ? picked.scope.dir : null;
  // 이 장치의 폴더만 본다: 다른 장치의 코드를 고쳤다고 이 장치의 결과를 버리지 않는다
  const source = sourceOf(dir ? { files: input.space.files.filter((f) => f.path.startsWith(dir)) } : input.space);
  let run = watched.get(key);
  // 다시 쓸 것: 아직 도는 일, 또는 끝났는데 AI가 못 들은 결과(코드가 그대로일 때)
  if (run && run.done && (run.told || run.source !== source)) run = undefined;
  if (!run) {
    let jobId = "";
    const started = Date.now();
    const first = await new Promise<{ outcome: Promise<CompileOutcome>; begun: boolean }>((resolve, reject) => {
      const outcome = compileCodeSpace({ userId, project, space: input.space, by: "ai", unitId, now: input.now, onJob: (id) => { jobId = id; resolve({ outcome, begun: true }); } });
      outcome.then(() => resolve({ outcome, begun: false }), reject);
    });
    if (!first.begun) {
      const refused = await first.outcome;
      // 다른 장치나 화면의 컴파일이 돌고 있다: 실패가 아니라 차례를 기다리는 것이다
      const busy = refused.status === "refused" && refused.code === "busy" ? compileRunning(project.id) : null;
      return busy ? { status: "running", jobId: busy.jobId, unit: unitOf(project, busy.unitId), seconds: busy.seconds, changed: false, other: busy.unitId !== unitId } : refused;
    }
    const made: Watched = { userId, source, startedAt: started, jobId, unit: picked.scope?.multi ? { id: picked.scope.unit.id, name: picked.scope.unit.name } : null, outcome: first.outcome, done: null, told: false };
    first.outcome.then((o) => { made.done = o; }, () => { made.done = { status: "refused", code: "unavailable", reason: "컴파일이 중간에 멈췄어요. 다시 해 주세요." }; });
    watched.set(key, made);
    run = made;
  }
  if (!run.done) {
    let timer: ReturnType<typeof setTimeout> | undefined;
    await Promise.race([run.outcome.catch(() => undefined), new Promise((r) => { timer = setTimeout(r, waitMs); })]);
    clearTimeout(timer);
    await Promise.resolve();
  }
  if (!run.done) return { status: "running", jobId: run.jobId, unit: run.unit, seconds: Math.round((Date.now() - run.startedAt) / 1000), changed: run.source !== source, other: false };
  run.told = true;
  // 이어 기다린 일이 고치기 전의 코드였으면, 옛 결과를 새 코드의 결과인 것처럼 주지 않고 지금 코드로 새로 시작한다
  if (run.source !== source) return compileForAgent({ ...input, waitMs: Math.max(0, waitMs - (Date.now() - called)) });
  return run.done;
}
const unitOf = (project: LocalProject, id: string | null) => { const found = id ? scopesOf(project).find((s) => s.unit.id === id) : null; return found ? { id: found.unit.id, name: found.unit.name } : null; };

/** 사람과 AI가 같은 말로 읽는 상태: "컴파일 중 · 2분째" */
export const runningText = (seconds: number) => `컴파일 중 · ${seconds < 60 ? "방금 시작" : `${Math.floor(seconds / 60)}분째`}`;

// ─── 올리기 카드의 "펌웨어 만들기" (연결 앱 없이) ─────────────────────

export type FlashStart = { status: "started"; jobId: string; board: string; version: string | null; files: string[]; /** 여러 대일 때 그 한 대의 번호를 넣었나. false면 코드가 번호를 읽지 않는다 */ numbered: boolean | null } | Refused;

/**
 * 올리기 카드의 "펌웨어 만들기"를 서버에서 컴파일한다. 일을 우체통에 넣으면 바로 jobId를 돌려주고 컴파일은 뒤에서 이어진다.
 * 화면은 연결 앱이 컴파일했을 때와 똑같이 /api/helper/compile/<id>와 /binary로 진행·오류·바이너리를 받는다.
 *
 * 무엇을 컴파일하나: 코드 작업 공간에 그 장치의 .ino가 있으면 그것(사람과 AI가 고치는 최신 코드. 핀 검사와 컴파일 기록도 그대로),
 * 없으면 연결 앱에 건네던 것과 같은 묶음(sketchFor: 작업 파일의 가장 새 .ino, 없으면 회로에서 만든 시작 코드).
 */
export async function startFlashCompile(input: { userId: string; project: LocalProject; unitId?: string | null; instance?: string | null; now?: number }): Promise<FlashStart> {
  const { userId, project } = input;
  const picked = pickScope(project, input.unitId);
  if ("status" in picked) return picked;
  const scope = picked.scope;
  const unitId = scope?.multi ? scope.unit.id : null;
  const wrong = wrongInstance(project, unitId, input.instance);
  if (wrong) return wrong;
  if (scope && scope.platform === "linux") return { status: "refused", code: "linux", reason: compileNote(scope).why! };
  if (scope && scope.platform !== "arduino" && scope.platform !== "micropython") return { status: "refused", code: "not_arduino", reason: compileNote(scope).why! };
  const board = boardFlashFor(boardCatalogId(project, unitId));
  if (!board) return { status: "refused", code: "no_board", reason: noBoardText(project, unitId) };
  const compiler = await probeCompiler();
  if (!compiler.available) return { status: "refused", code: "unavailable", reason: `${compiler.reason ?? "지금은 서버에서 컴파일할 수 없어요."} ${OTHER_WAYS}` };

  // 코드 작업 공간이 있고 거기에 이 장치의 .ino가 있으면 그쪽을 컴파일한다
  let opened: { project: LocalProject; space: CodeSpace } | null = null;
  try { const o = await withCodeSpace(project.id, userId, { create: false }, ({ space }) => structuredClone(space)); opened = { project: o.project, space: o.result }; }
  catch (error) { if (!(error instanceof CodeError)) throw error; }
  const raw = opened ? sketchFromSpace(opened.space, scope?.multi ? scope.dir : undefined) : null, fromSpace = raw && numberSketch(project, unitId, input.instance, raw);
  if (opened && fromSpace) {
    const source = opened;
    // 달그락이 같은 코드를 이미 컴파일하고 있으면 새로 시작하지 않고 그 일을 이어서 본다
    const joined = joinableCompile({ userId, projectId: project.id, unitId, request: { fqbn: board.fqbn, sketchName: fromSpace.sketchName, files: fromSpace.files } as CompileJob["request"] });
    if (joined) return { status: "started", jobId: joined.id, board: board.boardName, version: fromSpace.version, files: fromSpace.files.map((f) => f.name), numbered: fromSpace.numbered };
    return new Promise<FlashStart>((resolve) => {
      const started = (jobId: string) => resolve({ status: "started", jobId, board: board.boardName, version: fromSpace.version, files: fromSpace.files.map((f) => f.name), numbered: fromSpace.numbered });
      compileCodeSpace({ userId, project: source.project, space: source.space, by: "person", unitId, instance: input.instance, onJob: started, now: input.now })
        .then((outcome) => resolve(outcome.status === "refused" ? outcome : { status: "started", jobId: outcome.jobId, board: outcome.board, version: outcome.version, files: fromSpace.files.map((f) => f.name), numbered: fromSpace.numbered }),
          () => resolve({ status: "refused", code: "unavailable", reason: "컴파일을 시작하지 못했어요. 잠시 후 다시 해 주세요." }));
    });
  }

  const plain = sketchFor(project, unitId), sketch = plain && numberSketch(project, unitId, input.instance, plain);
  if (!sketch) return { status: "refused", code: "no_firmware", reason: "올릴 Arduino 펌웨어(.ino)가 아직 없어요. 달그락에게 펌웨어를 만들어 달라고 말해 주세요." };
  const request = { fqbn: board.fqbn, core: board.core, coreUrl: board.coreUrl, coreVersion: board.coreVersion ?? null, chip: board.chip, layout: board.layout, sketchName: sketch.sketchName, files: sketch.files };
  const joined = joinableCompile({ userId, projectId: project.id, unitId, request });
  if (joined) return { status: "started", jobId: joined.id, board: board.boardName, version: sketch.version, files: sketch.files.map((f) => f.name), numbered: sketch.numbered };
  const refused = serverRefusal(compiler, board, userId, input.now);
  if (refused) return refused;
  let job: CompileJob;
  try { job = enqueueCompile({ userId, projectId: project.id, unitId, by: "server", version: sketch.version, request }); }
  catch (error) { if (error instanceof CompileError) return { status: "refused", code: "busy", reason: error.message }; throw error; }
  if (sketch.masked?.length) pushCompileStatus(job.id, userId, MASKED_COMPILE_NOTE(sketch.masked));
  void runOnServer({ userId, job, board, sketchName: sketch.sketchName, files: sketch.files, remote: compiler.mode === "remote", now: input.now })
    .catch(() => { try { failCompile(job.id, userId, "서버에서 컴파일을 돌리지 못했어요.", "잠시 뒤 다시 눌러 주세요."); } catch { /* 일이 이미 끝났거나 지워졌다 */ } });
  return { status: "started", jobId: job.id, board: board.boardName, version: sketch.version, files: sketch.files.map((f) => f.name), numbered: sketch.numbered };
}

/** 연결 앱에 맡기거나 폴더로 내려줄 코드. 서버가 컴파일할 때와 같은 것(코드 작업 공간의 최신, 그 한 대의 번호)이어야 옛 코드가 보드에 올라가지 않는다 */
export async function flashSketch(project: LocalProject, userId: string | null, unitId: string | null, instance?: string | null): Promise<(Pick<NonNullable<ReturnType<typeof sketchFor>>, "sketchName" | "files" | "version" | "masked"> & { numbered: boolean | null }) | null> {
  const picked = pickScope(project, unitId), dir = "scope" in picked && picked.scope?.multi ? picked.scope.dir : undefined;
  try { const o = await withCodeSpace(project.id, userId, { create: false }, ({ space }) => structuredClone(space)); const found = sketchFromSpace(o.result, dir); if (found) return numberSketch(project, unitId, instance, found); }
  catch (error) { if (!(error instanceof CodeError)) throw error; }
  const made = sketchFor(project, unitId);
  return made && numberSketch(project, unitId, instance, made);
}

/** 연결 앱에 맡긴 일을 서버가 이어받을 수 있으면 그 방법, 아니면 undefined */
export function rescuePlan(userId: string, compiler: CompilerStatus, board: BoardFlash): CompileJob["rescue"] {
  if (!serverHasCore(compiler, board)) return undefined;
  return (job) => {
    const refused = serverRefusal(compiler, board, userId);
    if (refused) { failCompile(job.id, userId, refused.reason, COMPILE_RETRY); return; }
    void runOnServer({ userId, job, board, sketchName: job.request.sketchName, files: job.request.files, remote: compiler.mode === "remote" })
      .catch(() => { try { failCompile(job.id, userId, "서버에서 컴파일을 돌리지 못했어요.", COMPILE_RETRY); } catch { /* 일이 이미 끝났다 */ } });
  };
}

/** AI와 화면에 돌려줄 글 */
export function outcomeText(outcome: CompileOutcome | CompileRunningOutcome): string {
  if (outcome.status === "running") return outcome.other
    ? `${outcome.unit ? `${outcome.unit.name}의 ` : "앞선 "}컴파일이 아직 돌고 있어요(${runningText(outcome.seconds)}). 한 번에 하나씩 해서, 이 장치는 그 뒤에 다시 불러 주세요. 오류가 아니에요. 그동안 다른 일을 이어서 하세요.`
    : `${outcome.unit ? `${outcome.unit.name} · ` : ""}${runningText(outcome.seconds)}이에요. 실패가 아니라 서버에서 계속 돌고 있어요(처음에는 2~3분 걸려요). 기다리지 말고 다른 일을 이어서 한 뒤, 같은 입력으로 code_compile을 다시 부르면 이 컴파일을 이어 기다리거나 끝난 결과를 받아요. 사람에게는 "컴파일 중"이라고만 말해요.${outcome.changed ? " 도는 동안 코드가 바뀌었어요. 이 결과는 고치기 전의 코드라, 끝난 뒤 한 번 더 컴파일해 주세요." : ""}`;
  if (outcome.status === "refused") return [outcome.reason, ...(outcome.details ?? []).map((d) => `- ${d}`)].join("\n");
  const left = `남은 컴파일: 이번 시간 ${outcome.remaining.hour}번, 오늘 ${outcome.remaining.day}번.`;
  const masked = outcome.masked?.length ? `\n${MASKED_COMPILE_NOTE(outcome.masked)} 사용자에게 값을 대화에 적어 달라고 하지 마세요.` : "";
  if (outcome.ok) return `컴파일이 됐어요(${outcome.unit ? `${outcome.unit.name} · ` : ""}${outcome.board}${outcome.version ? ` · v${outcome.version}` : ""}). 사람에게는 '펌웨어'의 '올리기'를 눌러 달라고만 말해요('펌웨어'를 따옴표로 쓰면 누르는 단추가 돼요). 컴파일이 됐다는 것은 문법이 맞다는 뜻이고, 보드에서 기대대로 도는지는 사람이 올려서 확인해야 해요.${masked}\n${left}`;
  const lines = outcome.problems.map((p) => `- ${p.path ?? "(파일 모름)"}${p.line ? `:${p.line}` : ""}${p.column ? `:${p.column}` : ""} ${p.message}${p.excerpt ? `\n    > ${p.excerpt}` : ""}`);
  // 짚은 줄이 하나도 없으면 원래 글을 함께 준다. 쉬운 말만으로는 AI가 무엇을 고칠지 모른다
  if (!outcome.problems.some((p) => p.line)) lines.push(`컴파일러의 글:\n${outcome.logTail.slice(-1500)}`);
  return `컴파일 오류가 ${outcome.problems.length}개 있어요(${outcome.unit ? `${outcome.unit.name} · ` : ""}${outcome.board}). 그 줄을 code_read로 읽고 code_edit로 고친 뒤 다시 컴파일해 주세요.\n${lines.join("\n") || outcome.logTail.slice(-1500)}\n${left}`;
}
