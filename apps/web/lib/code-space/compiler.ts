import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { chown, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// 서버에서 펌웨어를 컴파일하는 자리. 사용자의 코드를 arduino-cli(와 그 안의 gcc)에 넘기므로,
// 그 과정이 서버의 비밀값·다른 사람의 파일·네트워크에 닿지 못하게 가둬서 돌린다.
//
// 가두는 수준은 셋이고, 서버가 켜질 때가 아니라 처음 쓸 때 실제로 되는지 시험해서 고른다(probeCompiler):
//
//   namespace  리눅스 이름공간(unshare). 네트워크 없음(빈 net 이름공간), 다른 프로세스 안 보임(pid),
//              파일은 새 뿌리(pivot_root)에 /usr·툴체인(읽기 전용)·그 일의 폴더만 있고 옛 뿌리는 떼어 낸다.
//              앱 폴더·데이터 폴더·/proc의 서버 환경 변수는 보이지 않는다. 들어간 뒤에는 권한(capability)을 모두 버린다.
//              컨테이너가 사용자 이름공간을 허용해야 쓸 수 있다.
//   uid        이름공간을 못 쓸 때. 권한 없는 사용자(nobody)로 바꾸고 새 권한을 못 얻게 한 뒤 돌린다.
//              환경 변수는 비우고, 서버(root)만 읽을 수 있는 파일은 못 읽는다. 그러나 네트워크는 막지 못하고,
//              누구나 읽을 수 있는 파일(앱 코드 등)은 읽을 수 있다. 서버가 root로 돌 때만 된다.
//   none       가두지 않음. 개발용. CODE_COMPILE_ISOLATION=none을 직접 넣었을 때만 쓴다.
//
// 어느 수준에서도 똑같이 하는 것: 환경 변수를 비운다(env -i), 시간·메모리·파일 크기 상한(prlimit, 시간 초과 시 죽임),
// 출력 글 크기 상한, 일마다 새 폴더(끝나면 지움), 툴체인은 미리 설치된 것만(일하는 중에 내려받지 않는다).
//
// 자세한 조사와 Railway에서의 사정은 docs/CODE-WORKSPACE.md.

export type Isolation = "namespace" | "uid" | "none";
export type RunRequest = { fqbn: string; sketchName: string; files: Array<{ name: string; content: string }>; onStatus?: (text: string) => void };
export type RunResult = { ok: boolean; log: string; files: Array<{ name: string; data: Uint8Array }>; timedOut?: boolean; isolation: Isolation | "test" };
export type CompileRunner = (request: RunRequest) => Promise<RunResult>;

const int = (name: string, fallback: number) => { const raw = process.env[name]; const value = raw === undefined || raw.trim() === "" ? fallback : Number(raw); return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback; };

export const compileLimits = () => ({
  timeoutMs: int("CODE_COMPILE_TIMEOUT_SECONDS", 180) * 1000,
  memoryBytes: int("CODE_COMPILE_MEMORY_MB", 4096) * 1024 * 1024,
  /** 컴파일러가 만드는 파일 하나의 크기 상한 */
  fileBytes: int("CODE_COMPILE_FILE_MB", 64) * 1024 * 1024,
  logChars: int("CODE_COMPILE_LOG_CHARS", 200_000),
  perHour: int("CODE_COMPILE_PER_HOUR", 12),
  perDay: int("CODE_COMPILE_PER_DAY", 60),
  /** 서버 전체에서 동시에 도는 컴파일 수 */
  concurrency: int("CODE_COMPILE_CONCURRENCY", 1)
});

export const toolchainDir = () => (process.env.CODE_COMPILE_TOOLCHAIN_DIR?.trim() || "/opt/dalgrak-toolchain");
const workRoot = () => (process.env.CODE_COMPILE_WORK_DIR?.trim() || path.join(os.tmpdir(), "dalgrak-build"));
const NOBODY = 65534;

// ─── 가짜 컴파일러 자리 (테스트) ────────────────────────────────────

const runnerKey = Symbol.for("dalgeurak.compileRunner");
export function setCompileRunner(runner: CompileRunner | null) { (globalThis as Record<symbol, unknown>)[runnerKey] = runner; probeCache = null; }
const injected = () => (globalThis as Record<symbol, unknown>)[runnerKey] as CompileRunner | null | undefined;

// ─── 무엇이 되는지 시험 ─────────────────────────────────────────────

export type CompilerStatus = {
  available: boolean;
  /** 쓸 수 없는 이유(사람에게 보일 글) */
  reason: string | null;
  isolation: Isolation | "test" | null;
  /** 설치된 코어(예: esp32:esp32, arduino:avr) */
  cores: string[];
  libraries: string[];
  cli: string | null;
  /** 운영자가 볼 자세한 사정 */
  detail: string[];
};

let probeCache: { at: number; status: CompilerStatus } | null = null;

function exec(command: string, args: string[], opts: { timeoutMs?: number; env?: Record<string, string> } = {}): Promise<{ code: number | null; out: string }> {
  return new Promise((resolve) => {
    let out = "";
    let made: ChildProcessByStdio<null, Readable, Readable>;
    try { made = spawn(command, args, { env: (opts.env ?? { PATH: process.env.PATH ?? "/usr/bin:/bin" }) as NodeJS.ProcessEnv, stdio: ["ignore", "pipe", "pipe"] }); }
    catch { resolve({ code: null, out: "" }); return; }
    const child = made;
    const timer = setTimeout(() => child.kill("SIGKILL"), opts.timeoutMs ?? 10_000);
    child.stdout.on("data", (d: Buffer) => { if (out.length < 20_000) out += d.toString(); });
    child.stderr.on("data", (d: Buffer) => { if (out.length < 20_000) out += d.toString(); });
    child.on("error", () => { clearTimeout(timer); resolve({ code: null, out }); });
    child.on("close", (code) => { clearTimeout(timer); resolve({ code, out }); });
  });
}

async function listDirs(dir: string): Promise<string[]> { try { return (await readdir(dir, { withFileTypes: true })).filter((e) => e.isDirectory()).map((e) => e.name); } catch { return []; } }

export async function probeCompiler(force = false): Promise<CompilerStatus> {
  if (injected()) return { available: true, reason: null, isolation: "test", cores: ["test"], libraries: [], cli: "test", detail: ["가짜 컴파일러(테스트)"] };
  if (!force && probeCache && Date.now() - probeCache.at < 5 * 60_000) return probeCache.status;
  const detail: string[] = [];
  const off = (reason: string): CompilerStatus => ({ available: false, reason, isolation: null, cores: [], libraries: [], cli: null, detail });
  const save = (status: CompilerStatus) => { probeCache = { at: Date.now(), status }; return status; };
  if ((process.env.CODE_COMPILE ?? "auto").trim() === "off") { detail.push("CODE_COMPILE=off"); return save(off("운영자가 서버 컴파일을 꺼 두었어요.")); }
  const tool = toolchainDir();
  const cli = path.join(tool, "bin", "arduino-cli");
  const version = await exec(cli, ["version"], { env: { PATH: "/usr/bin:/bin", HOME: os.tmpdir() } });
  if (version.code !== 0) { detail.push(`${cli}를 실행하지 못했어요.`); return save(off("이 서버에는 펌웨어를 만드는 도구(툴체인)가 설치돼 있지 않아요.")); }
  detail.push(version.out.trim().split("\n")[0].slice(0, 120));
  const cores: string[] = [];
  for (const vendor of await listDirs(path.join(tool, "data", "packages"))) for (const arch of await listDirs(path.join(tool, "data", "packages", vendor, "hardware"))) cores.push(`${vendor}:${arch}`);
  if (!cores.length) { detail.push("설치된 코어가 없어요."); return save(off("이 서버에는 보드 지원 파일(코어)이 설치돼 있지 않아요.")); }
  const libraries = await listDirs(path.join(tool, "user", "libraries"));
  const wanted = (process.env.CODE_COMPILE_ISOLATION ?? "auto").trim() as Isolation | "auto";
  const namespaceOk = (await exec("unshare", ["--user", "--map-root-user", "--net", "--pid", "--fork", "--mount", "--ipc", "--uts", "sh", "-c", "mount -t tmpfs tmpfs /tmp && mkdir /tmp/o && cd /tmp && pivot_root . o"])).code === 0;
  const uidOk = process.getuid?.() === 0 && (await exec("setpriv", [`--reuid=${NOBODY}`, `--regid=${NOBODY}`, "--clear-groups", "--no-new-privs", "true"])).code === 0;
  detail.push(`이름공간(unshare): ${namespaceOk ? "됨" : "안 됨"}`, `권한 없는 사용자로 바꾸기(setpriv): ${uidOk ? "됨" : "안 됨"}`);
  let isolation: Isolation | null = null;
  if (wanted === "none") isolation = "none";
  else if (wanted === "namespace") isolation = namespaceOk ? "namespace" : null;
  else if (wanted === "uid") isolation = uidOk ? "uid" : null;
  else isolation = namespaceOk ? "namespace" : uidOk ? "uid" : null;
  if (!isolation) { detail.push(`가두는 수단을 쓸 수 없어요(CODE_COMPILE_ISOLATION=${wanted}).`); return save({ ...off("이 서버에서는 컴파일을 안전하게 가둬서 돌릴 수 없어 꺼 두었어요."), cores, libraries, cli }); }
  return save({ available: true, reason: null, isolation, cores, libraries, cli, detail });
}

// ─── 가둬서 돌리기 ──────────────────────────────────────────────────

// 새 뿌리를 만들고 그 안으로 들어가는 스크립트(이름공간 안에서 돈다). 인자: 새 뿌리, 툴체인, 일 폴더, 그리고 돌릴 명령
const BOX_SCRIPT = `set -e
R="$1"; TOOL="$2"; WORK="$3"; shift 3
mount --make-rprivate / 2>/dev/null || true
mount -t tmpfs -o size=8m,mode=755 tmpfs "$R"
for d in usr bin sbin lib lib32 lib64 libx32; do
  if [ -L "/$d" ]; then ln -s "$(readlink "/$d")" "$R/$d"
  elif [ -d "/$d" ]; then mkdir -p "$R/$d"; mount --rbind "/$d" "$R/$d"; mount -o remount,bind,ro "$R/$d" 2>/dev/null || true
  fi
done
mkdir -p "$R/tool" "$R/work" "$R/proc" "$R/dev" "$R/tmp" "$R/etc"
mount --rbind "$TOOL" "$R/tool"; mount -o remount,bind,ro "$R/tool" 2>/dev/null || true
mount --bind "$WORK" "$R/work"
mount -t proc proc "$R/proc"
for n in null zero urandom; do : > "$R/dev/$n"; mount --bind "/dev/$n" "$R/dev/$n"; done
mount -t tmpfs -o size=64m tmpfs "$R/tmp"
cd "$R"; mkdir -p .old; pivot_root . .old; cd /; umount -l /.old; rmdir /.old 2>/dev/null || true
mount -o remount,ro / 2>/dev/null || true
exec setpriv --no-new-privs --bounding-set=-all --inh-caps=-all "$@"`;

/** 가두는 수준에 맞는 명령 줄. 테스트가 모양을 확인할 수 있게 따로 둔다 */
export function sandboxCommand(isolation: Isolation, dirs: { tool: string; job: string }, fqbn: string, sketchName: string): { command: string; args: string[]; env: Record<string, string> } {
  const limits = compileLimits();
  const inside = isolation === "namespace";
  const tool = inside ? "/tool" : dirs.tool;
  const work = inside ? "/work" : path.join(dirs.job, "work");
  const cleanEnv = [
    "PATH=/usr/local/bin:/usr/bin:/bin", `HOME=${work}/home`, `TMPDIR=${inside ? "/tmp" : `${work}/tmp`}`, "LANG=C.UTF-8",
    `ARDUINO_DIRECTORIES_DATA=${tool}/data`, `ARDUINO_DIRECTORIES_USER=${tool}/user`, `ARDUINO_DIRECTORIES_DOWNLOADS=${work}/dl`,
    `ARDUINO_BUILD_CACHE_PATH=${work}/cache`, "ARDUINO_UPDATER_ENABLE_NOTIFICATION=false", "ARDUINO_NETWORK_PROXY=http://127.0.0.1:9"
  ];
  const run = [
    "prlimit", `--as=${limits.memoryBytes}`, `--fsize=${limits.fileBytes}`, `--cpu=${Math.ceil(limits.timeoutMs / 1000) * 4}`, "--core=0", "--",
    `${tool}/bin/arduino-cli`, "compile", "--fqbn", fqbn, "--build-path", `${work}/out`, "--no-color", "--warnings", "default", `${work}/sketch/${sketchName}`
  ];
  // 서버의 환경 변수는 하나도 넘기지 않는다. 바깥 명령(unshare·setpriv)에도 PATH만 준다.
  const env = { PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" };
  if (isolation === "namespace") return { command: "unshare", args: ["--user", "--map-root-user", "--net", "--pid", "--fork", "--mount", "--ipc", "--uts", "--kill-child", "sh", "-c", BOX_SCRIPT, "box", path.join(dirs.job, "root"), dirs.tool, path.join(dirs.job, "work"), "/usr/bin/env", "-i", ...cleanEnv, ...run], env };
  if (isolation === "uid") return { command: "setpriv", args: [`--reuid=${NOBODY}`, `--regid=${NOBODY}`, "--clear-groups", "--no-new-privs", "--bounding-set=-all", "--inh-caps=-all", "env", "-i", ...cleanEnv, ...run], env };
  return { command: "env", args: ["-i", ...cleanEnv, ...run], env };
}

const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}$/;
const OUTPUT = /\.(bin|hex|uf2)$/i;

async function realRunner(request: RunRequest): Promise<RunResult> {
  const status = await probeCompiler();
  if (!status.available || !status.isolation || status.isolation === "test") return { ok: false, log: status.reason ?? "컴파일러를 쓸 수 없어요.", files: [], isolation: "none" };
  const isolation = status.isolation;
  const limits = compileLimits();
  if (!SAFE_NAME.test(request.sketchName) || request.files.some((f) => f.name.split("/").some((part) => !SAFE_NAME.test(part)))) return { ok: false, log: "파일 이름에 쓸 수 없는 글자가 있어요.", files: [], isolation };
  if (!/^[A-Za-z0-9_]+:[A-Za-z0-9_]+:[A-Za-z0-9_]+(:[A-Za-z0-9_=,.-]+)?$/.test(request.fqbn)) return { ok: false, log: "보드 이름이 올바르지 않아요.", files: [], isolation };
  await mkdir(workRoot(), { recursive: true, mode: 0o711 });
  const job = await mkdtemp(path.join(workRoot(), "job-"));
  try {
    const work = path.join(job, "work");
    const sketchDir = path.join(work, "sketch", request.sketchName);
    for (const dir of [path.join(job, "root"), sketchDir, path.join(work, "home"), path.join(work, "out"), path.join(work, "cache"), path.join(work, "dl"), path.join(work, "tmp")]) await mkdir(dir, { recursive: true });
    for (const file of request.files) {
      const target = path.join(sketchDir, file.name);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, file.content, "utf8");
    }
    if (isolation === "uid") {
      // 권한 없는 사용자가 자기 일 폴더에만 쓸 수 있게 한다. 다른 일의 폴더는 0700이라 들어가지 못한다.
      const walk = async (dir: string) => { await chown(dir, NOBODY, NOBODY); for (const entry of await readdir(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) await walk(full); else await chown(full, NOBODY, NOBODY); } };
      await walk(job);
    }
    const { command, args, env } = sandboxCommand(isolation, { tool: toolchainDir(), job }, request.fqbn, request.sketchName);
    request.onStatus?.("코드를 보드가 알아듣는 형태로 바꾸고 있어요.");
    let log = "";
    let timedOut = false;
    const code = await new Promise<number | null>((resolve) => {
      const child: ChildProcessByStdio<null, Readable, Readable> = spawn(command, args, { env: env as NodeJS.ProcessEnv, cwd: job, stdio: ["ignore", "pipe", "pipe"], detached: true });
      const kill = () => { try { process.kill(-child.pid!, "SIGKILL"); } catch { child.kill("SIGKILL"); } };
      const timer = setTimeout(() => { timedOut = true; kill(); }, limits.timeoutMs);
      const take = (d: Buffer) => { if (log.length < limits.logChars) log += d.toString("utf8"); };
      child.stdout.on("data", take);
      child.stderr.on("data", take);
      child.on("error", (error) => { clearTimeout(timer); log += `\n${error.message}`; resolve(null); });
      child.on("close", (exit) => { clearTimeout(timer); resolve(exit); });
    });
    // 가둔 안의 경로를 사람이 보는 이름으로 바꾼다
    log = log.split(`${isolation === "namespace" ? "/work" : work}/sketch/${request.sketchName}/`).join("").split(job).join("").slice(0, limits.logChars);
    if (timedOut) return { ok: false, log: `${log}\n시간 상한(${Math.round(limits.timeoutMs / 1000)}초)을 넘어 멈췄어요.`, files: [], timedOut: true, isolation };
    if (code !== 0) return { ok: false, log, files: [], isolation };
    const out = path.join(work, "out");
    const files: RunResult["files"] = [];
    let total = 0;
    for (const name of (await readdir(out)).filter((n) => OUTPUT.test(n)).sort()) {
      const full = path.join(out, name);
      const info = await stat(full);
      if (!info.isFile() || info.size > 8 * 1024 * 1024 || name.includes(".merged.") || name.includes("with_bootloader")) continue;
      total += info.size;
      if (total > 24 * 1024 * 1024) break;
      files.push({ name, data: new Uint8Array(await readFile(full)) });
    }
    return { ok: files.length > 0, log: files.length ? log : `${log}\n결과 파일을 찾지 못했어요.`, files, isolation };
  } finally {
    await rm(job, { recursive: true, force: true }).catch(() => {});
  }
}

export function compileRunner(): CompileRunner { return injected() ?? realRunner; }
