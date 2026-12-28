import { spawn, type ChildProcessByStdio } from "node:child_process";
import type { Readable } from "node:stream";
import { chmod, chown, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";

// 사용자의 펌웨어 코드를 arduino-cli(와 그 안의 gcc)에 넘겨 컴파일하는 자리.
// 그 과정이 비밀값·다른 사람의 파일·네트워크에 닿지 못하게 가둬서 돌린다.
//
// 이 파일은 두 곳이 함께 쓴다:
//   - 컴파일 워커(services/compile-worker/src/server.ts): 비밀값이 없는 별도 컨테이너. 운영에서 쓰는 길
//   - 웹 서버(apps/web/lib/code-space/compiler.ts): 같은 컨테이너에서 컴파일하는 예전 길(개발·혼자 쓰는 서버)
// 그래서 node 내장 모듈만 쓰고, 다른 파일을 불러오지 않는다(워커는 이 폴더만으로 이미지를 만든다).
//
// 가두는 수준은 셋이고, 처음 쓸 때 실제로 되는지 시험해서 고른다(probeSandbox):
//
//   namespace  리눅스 이름공간(unshare). 네트워크 없음(빈 net 이름공간), 다른 프로세스 안 보임(pid),
//              파일은 새 뿌리(pivot_root)에 /usr·툴체인(읽기 전용)·그 일의 폴더만 있고 옛 뿌리는 떼어 낸다.
//              서버의 폴더·/proc의 서버 환경 변수는 보이지 않는다. 들어간 뒤에는 권한(capability)을 모두 버린다.
//              컨테이너가 사용자 이름공간을 허용해야 쓸 수 있다.
//   uid        이름공간을 못 쓸 때. 서버와 다른 권한 없는 사용자로 바꾸고 새 권한을 못 얻게 한 뒤 돌린다.
//              컴파일 전용 계정(dalgrak-job1, 2 …)이 있으면 동시에 도는 일마다 다른 계정을 쓴다:
//              일 폴더는 그 계정만 들어갈 수 있고, 서버의 /proc 환경 변수(호출 토큰)도 읽지 못한다.
//              전용 계정이 없으면 nobody 하나를 쓴다(예전 웹 서버 길). 네트워크는 막지 못한다.
//              서버가 root면 setpriv로, 아니면 sudo(전용 계정으로만 바꿀 수 있게 묶어 둔 규칙)로 바꾼다.
//   none       가두지 않음. 개발용. CODE_COMPILE_ISOLATION=none을 직접 넣었을 때만 쓴다.
//
// 어느 수준에서도 똑같이 하는 것: 환경 변수를 비운다(env -i), 시간·메모리·파일 크기 상한(prlimit, 시간 초과 시 죽임),
// 출력 글 크기 상한, 일마다 새 폴더(끝나면 지움), 툴체인·라이브러리는 미리 설치된 것만(일하는 중에 내려받지 않는다).
// 사용자 사이에 나누는 캐시는 이미지에 미리 만들어 둔 코어(core.a)뿐이고 읽기 전용이다.

export type Isolation = "namespace" | "uid" | "none";
export type RunRequest = { fqbn: string; sketchName: string; files: Array<{ name: string; content: string }>; onStatus?: (text: string) => void; /** 동시에 도는 일의 자리 번호(0부터). uid 수준에서 일마다 다른 계정을 고르는 데 쓴다 */ slot?: number; /** 이 일이 띄울 컴파일러 수. 비우면 환경의 값(CODE_COMPILE_JOBS) */ jobs?: number };
export type RunResult = {
  ok: boolean; log: string; files: Array<{ name: string; data: Uint8Array }>; timedOut?: boolean; isolation: Isolation | "test";
  /** 컴파일을 해 보지도 못했을 때(컴파일 서버가 바쁘거나 꺼짐). 코드의 잘못이 아니다 */
  unavailable?: "busy" | "down";
  /** 이 일에서 코어를 새로 컴파일했다(미리 만들어 둔 코어를 못 썼다). 느린 까닭을 기록에서 가려내는 데 쓴다 */
  coreBuilt?: boolean;
};
export type CompileRunner = (request: RunRequest) => Promise<RunResult>;

const int = (name: string, fallback: number, min = 1) => { const raw = process.env[name]; const value = raw === undefined || raw.trim() === "" ? fallback : Number(raw); return Number.isFinite(value) && value >= min ? Math.floor(value) : fallback; };

export const compileLimits = () => ({
  timeoutMs: int("CODE_COMPILE_TIMEOUT_SECONDS", 240) * 1000,
  memoryBytes: int("CODE_COMPILE_MEMORY_MB", 4096) * 1024 * 1024,
  /** 컴파일러가 만드는 파일 하나의 크기 상한 */
  fileBytes: int("CODE_COMPILE_FILE_MB", 64) * 1024 * 1024,
  logChars: int("CODE_COMPILE_LOG_CHARS", 200_000),
  perHour: int("CODE_COMPILE_PER_HOUR", 12),
  perDay: int("CODE_COMPILE_PER_DAY", 60),
  /** 서버 전체에서 동시에 도는 컴파일 수(웹 서버가 직접 컴파일할 때) */
  concurrency: int("CODE_COMPILE_CONCURRENCY", 1),
  /** 컴파일 하나가 한꺼번에 띄우는 컴파일러 수. 0이면 CPU 수만큼(arduino-cli의 기본) */
  jobs: int("CODE_COMPILE_JOBS", 0, 0)
});

export const toolchainDir = () => (process.env.CODE_COMPILE_TOOLCHAIN_DIR?.trim() || "/opt/dalgrak-toolchain");
const workRoot = () => (process.env.CODE_COMPILE_WORK_DIR?.trim() || path.join(os.tmpdir(), "dalgrak-build"));
const NOBODY = 65534;

/** 컴파일 전용 계정. 이미지에 dalgrak-job1, dalgrak-job2 … 로 만들어 둔다(없으면 빈 목록) */
export type JobUser = { name: string; uid: number; gid: number };
export async function jobUsers(passwdFile = "/etc/passwd"): Promise<JobUser[]> {
  let text = "";
  try { text = await readFile(passwdFile, "utf8"); } catch { return []; }
  const users: Array<JobUser & { n: number }> = [];
  for (const line of text.split("\n")) { const m = line.match(/^(dalgrak-job(\d+)):[^:]*:(\d+):(\d+):/); if (m && Number(m[3]) > 0) users.push({ name: m[1], n: Number(m[2]), uid: Number(m[3]), gid: Number(m[4]) }); }
  return users.sort((a, b) => a.n - b.n).map(({ name, uid, gid }) => ({ name, uid, gid }));
}

export type SandboxStatus = {
  available: boolean;
  /** 쓸 수 없는 이유(사람에게 보일 글) */
  reason: string | null;
  isolation: Isolation | "test" | null;
  /** 컴파일하는 동안 네트워크를 막는가. namespace에서만 막는다 */
  network: "blocked" | "open" | null;
  /** 설치된 코어(예: esp32:esp32, arduino:avr) */
  cores: string[];
  libraries: string[];
  cli: string | null;
  /** 운영자가 볼 자세한 사정 */
  detail: string[];
  /** uid 수준에서 다른 사용자로 바꾸는 방법과 쓸 수 있는 전용 계정 수(0이면 nobody 하나) */
  become?: "setpriv" | "sudo" | null;
  jobUsers?: number;
  /** 미리 만들어 둔 코어 캐시의 수(읽기 전용) */
  cachedCores?: number;
};

let probeCache: { at: number; status: SandboxStatus; users: JobUser[] } | null = null;
export function resetSandboxProbe() { probeCache = null; }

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

const OUTER_ENV = { PATH: "/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin" };

/** 무엇이 되는지 시험한다: 툴체인, 코어, 가두는 수준. 5분 동안 기억한다 */
export async function probeSandbox(force = false): Promise<SandboxStatus> {
  if (!force && probeCache && Date.now() - probeCache.at < 5 * 60_000) return probeCache.status;
  const detail: string[] = [];
  const off = (reason: string): SandboxStatus => ({ available: false, reason, isolation: null, network: null, cores: [], libraries: [], cli: null, detail });
  const save = (status: SandboxStatus, users: JobUser[] = []) => { probeCache = { at: Date.now(), status, users }; return status; };
  const tool = toolchainDir();
  const cli = path.join(tool, "bin", "arduino-cli");
  const version = await exec(cli, ["version"], { env: { PATH: "/usr/bin:/bin", HOME: os.tmpdir() } });
  if (version.code !== 0) { detail.push(`${cli}를 실행하지 못했어요.`); return save(off("이 서버에는 펌웨어를 만드는 도구(툴체인)가 설치돼 있지 않아요.")); }
  detail.push(version.out.trim().split("\n")[0].slice(0, 120));
  const cores: string[] = [];
  for (const vendor of await listDirs(path.join(tool, "data", "packages"))) for (const arch of await listDirs(path.join(tool, "data", "packages", vendor, "hardware"))) cores.push(`${vendor}:${arch}`);
  if (!cores.length) { detail.push("설치된 코어가 없어요."); return save(off("이 서버에는 보드 지원 파일(코어)이 설치돼 있지 않아요.")); }
  const libraries = (await listDirs(path.join(tool, "user", "libraries"))).sort();
  const cachedCores = (await listDirs(path.join(tool, "cache", "cores"))).length;
  const wanted = (process.env.CODE_COMPILE_ISOLATION ?? "auto").trim() as Isolation | "auto";
  const namespaceOk = (await exec("unshare", ["--user", "--map-root-user", "--net", "--pid", "--fork", "--mount", "--ipc", "--uts", "sh", "-c", "mount -t tmpfs tmpfs /tmp && mkdir /tmp/o && cd /tmp && pivot_root . o"], { env: OUTER_ENV })).code === 0;
  // 다른 사용자로 바꾸기: root면 setpriv, 아니면 전용 계정으로 가는 sudo 규칙이 있어야 한다
  const root = process.getuid?.() === 0;
  let users = await jobUsers();
  let become: "setpriv" | "sudo" | null = null;
  if (root) {
    const to = users[0] ?? { uid: NOBODY, gid: NOBODY };
    if ((await exec("setpriv", [`--reuid=${to.uid}`, `--regid=${to.gid}`, "--clear-groups", "--no-new-privs", "true"], { env: OUTER_ENV })).code === 0) become = "setpriv";
  } else {
    // 일 폴더를 그 계정의 모둠(group)에 넘겨야 하므로, 서버가 그 모둠에 들어 있는 계정만 쓴다
    const mine = new Set(process.getgroups?.() ?? []);
    users = users.filter((u) => mine.has(u.gid));
    if (users.length && (await exec("sudo", ["-n", "-u", users[0].name, "--", "setpriv", "--no-new-privs", "true"], { env: OUTER_ENV })).code === 0) become = "sudo";
    else users = [];
  }
  const uidOk = become !== null;
  detail.push(`이름공간(unshare): ${namespaceOk ? "됨" : "안 됨"}`, `권한 없는 사용자로 바꾸기(${root ? "setpriv" : "sudo"}): ${uidOk ? "됨" : "안 됨"}${uidOk ? ` · 컴파일 전용 계정 ${users.length}개${users.length ? "" : "(없어서 nobody 하나를 써요)"}` : ""}`, `미리 만들어 둔 코어 ${cachedCores}개 · 미리 설치한 라이브러리 ${libraries.length}개`);
  let isolation: Isolation | null = null;
  if (wanted === "none") isolation = "none";
  else if (wanted === "namespace") isolation = namespaceOk ? "namespace" : null;
  else if (wanted === "uid") isolation = uidOk ? "uid" : null;
  else isolation = namespaceOk ? "namespace" : uidOk ? "uid" : null;
  if (!isolation) { detail.push(`가두는 수단을 쓸 수 없어요(CODE_COMPILE_ISOLATION=${wanted}).`); return save({ ...off("이 서버에서는 컴파일을 안전하게 가둬서 돌릴 수 없어 꺼 두었어요."), cores, libraries, cli }); }
  const network = isolation === "namespace" ? "blocked" : "open";
  detail.push(`컴파일 중 네트워크: ${network === "blocked" ? "막힘(빈 네트워크 이름공간)" : "막지 못함"}`);
  return save({ available: true, reason: null, isolation, network, cores, libraries, cli, detail, become: isolation === "uid" ? become : null, jobUsers: isolation === "uid" ? users.length : 0, cachedCores }, users);
}

// ─── 가둬서 돌리기 ──────────────────────────────────────────────────

// 새 뿌리를 만들고 그 안으로 들어가는 스크립트(이름공간 안에서 돈다). 인자: 새 뿌리, 툴체인, 일 폴더, 그리고 돌릴 명령.
// 툴체인은 바깥과 같은 경로에 읽기 전용으로 붙인다: arduino-cli가 미리 만든 코어를 찾는 열쇠에 경로가 들어가서,
// 경로가 달라지면 미리 만들어 둔 코어를 못 쓰고 매번 다시 만든다.
const BOX_SCRIPT = `set -e
R="$1"; TOOL="$2"; WORK="$3"; shift 3
mount --make-rprivate / 2>/dev/null || true
mount -t tmpfs -o size=8m,mode=755 tmpfs "$R"
for d in usr bin sbin lib lib32 lib64 libx32; do
  if [ -L "/$d" ]; then ln -s "$(readlink "/$d")" "$R/$d"
  elif [ -d "/$d" ]; then mkdir -p "$R/$d"; mount --rbind "/$d" "$R/$d"; mount -o remount,bind,ro "$R/$d" 2>/dev/null || true
  fi
done
mkdir -p "$R/work" "$R/proc" "$R/dev" "$R/tmp" "$R/etc"
mount -t tmpfs -o size=64m tmpfs "$R/tmp"
mkdir -p "$R$TOOL"
mount --rbind "$TOOL" "$R$TOOL"; mount -o remount,bind,ro "$R$TOOL" 2>/dev/null || true
mount --bind "$WORK" "$R/work"
mount -t proc proc "$R/proc"
for n in null zero urandom; do : > "$R/dev/$n"; mount --bind "/dev/$n" "$R/dev/$n"; done
cd "$R"; mkdir -p .old; pivot_root . .old; cd /; umount -l /.old; rmdir /.old 2>/dev/null || true
mount -o remount,ro / 2>/dev/null || true
exec setpriv --no-new-privs --bounding-set=-all --inh-caps=-all "$@"`;

/** 다른 사용자로 바꿔 명령을 돌리는 앞머리. root면 setpriv, 아니면 sudo(전용 계정으로만) */
function becomeArgs(user: JobUser | null, become: "setpriv" | "sudo"): { command: string; args: string[] } {
  if (become === "sudo" && user) return { command: "sudo", args: ["-n", "-u", user.name, "--", "setpriv", "--no-new-privs"] };
  const uid = user?.uid ?? NOBODY, gid = user?.gid ?? NOBODY;
  return { command: "setpriv", args: [`--reuid=${uid}`, `--regid=${gid}`, "--clear-groups", "--no-new-privs", "--bounding-set=-all", "--inh-caps=-all"] };
}

/** 가두는 수준에 맞는 명령 줄. 테스트가 모양을 확인할 수 있게 따로 둔다 */
export function sandboxCommand(isolation: Isolation, dirs: { tool: string; job: string }, fqbn: string, sketchName: string, as: { user?: JobUser | null; become?: "setpriv" | "sudo"; jobs?: number } = {}): { command: string; args: string[]; env: Record<string, string> } {
  const limits = compileLimits();
  const jobs = as.jobs ?? limits.jobs;
  const inside = isolation === "namespace";
  const tool = dirs.tool;
  const work = inside ? "/work" : path.join(dirs.job, "work");
  const cleanEnv = [
    "PATH=/usr/local/bin:/usr/bin:/bin", `HOME=${work}/home`, `TMPDIR=${inside ? "/tmp" : `${work}/tmp`}`, "LANG=C.UTF-8",
    `ARDUINO_DIRECTORIES_DATA=${tool}/data`, `ARDUINO_DIRECTORIES_USER=${tool}/user`, `ARDUINO_DIRECTORIES_DOWNLOADS=${work}/dl`,
    // 만드는 중간 파일은 그 일의 폴더에만 쓴다. 미리 만들어 둔 코어는 툴체인 폴더에서 읽기만 한다
    `ARDUINO_BUILD_CACHE_PATH=${work}/cache`, `ARDUINO_BUILD_CACHE_EXTRA_PATHS=${tool}/cache`,
    "ARDUINO_UPDATER_ENABLE_NOTIFICATION=false", "ARDUINO_NETWORK_PROXY=http://127.0.0.1:9"
  ];
  const run = [
    "prlimit", `--as=${limits.memoryBytes}`, `--fsize=${limits.fileBytes}`, `--cpu=${Math.ceil(limits.timeoutMs / 1000) * 4}`, "--core=0", "--",
    `${tool}/bin/arduino-cli`, "compile", "--fqbn", fqbn, ...(jobs > 0 ? ["--jobs", String(jobs)] : []), "--no-color", "--warnings", "default", `${work}/sketch/${sketchName}`
  ];
  // 서버의 환경 변수는 하나도 넘기지 않는다. 바깥 명령(unshare·setpriv·sudo)에도 PATH만 준다.
  const env = { ...OUTER_ENV };
  if (isolation === "namespace") return { command: "unshare", args: ["--user", "--map-root-user", "--net", "--pid", "--fork", "--mount", "--ipc", "--uts", "--kill-child", "sh", "-c", BOX_SCRIPT, "box", path.join(dirs.job, "root"), dirs.tool, path.join(dirs.job, "work"), "/usr/bin/env", "-i", ...cleanEnv, ...run], env };
  if (isolation === "uid") {
    const { command, args } = becomeArgs(as.user ?? null, as.become ?? "setpriv");
    // sudo로 바꿨을 때는 서버가 나중에 지울 수 있게 모둠에도 쓰기를 준다(다른 사람에게는 아무것도 주지 않는다)
    const umask = as.become === "sudo" ? ["sh", "-c", 'umask 007; exec "$@"', "sh"] : [];
    return { command, args: [...args, ...umask, "env", "-i", ...cleanEnv, ...run], env };
  }
  return { command: "env", args: ["-i", ...cleanEnv, ...run], env };
}

export const SAFE_NAME = /^[A-Za-z0-9_][A-Za-z0-9_.-]{0,80}$/;
export const FQBN = /^[A-Za-z0-9_]+:[A-Za-z0-9_]+:[A-Za-z0-9_]+(:[A-Za-z0-9_=,.-]+)?$/;
const OUTPUT = /\.(bin|hex|uf2)$/i;

/** 컴파일할 묶음이 받을 수 있는 모양인지. 문제가 있으면 사람에게 보일 글 */
export function requestProblem(request: { fqbn: unknown; sketchName: unknown; files: unknown }): string | null {
  if (typeof request.fqbn !== "string" || !FQBN.test(request.fqbn)) return "보드 이름이 올바르지 않아요.";
  if (typeof request.sketchName !== "string" || !SAFE_NAME.test(request.sketchName)) return "파일 이름에 쓸 수 없는 글자가 있어요.";
  if (!Array.isArray(request.files) || !request.files.length) return "컴파일할 파일이 없어요.";
  for (const file of request.files as Array<{ name?: unknown; content?: unknown }>) {
    if (!file || typeof file.name !== "string" || typeof file.content !== "string") return "파일 묶음의 모양이 올바르지 않아요.";
    if (file.name.split("/").some((part) => !SAFE_NAME.test(part) || part === "." || part === "..")) return "파일 이름에 쓸 수 없는 글자가 있어요.";
  }
  return null;
}

/** 컴파일러 글에서 "파일:줄:칸: error: 글"을 뽑는다 */
export function compilerErrorLines(log: string, max = 20): Array<{ file: string; line: number; column: number | null; message: string }> {
  const out: Array<{ file: string; line: number; column: number | null; message: string }> = [];
  for (const raw of log.split(/\r?\n/)) {
    const m = raw.match(/(?:^|[\s/])([A-Za-z0-9_./-]+\.(?:ino|h|hpp|c|cc|cpp|S)):(\d+)(?::(\d+))?:\s*(?:fatal\s+)?error:\s*(.+)$/);
    if (!m) continue;
    out.push({ file: m[1], line: Number(m[2]), column: m[3] ? Number(m[3]) : null, message: m[4].trim().slice(0, 300) });
    if (out.length >= max) break;
  }
  return out;
}

async function walk(dir: string, each: (full: string, isDir: boolean) => Promise<void>) {
  await each(dir, true);
  for (const entry of await readdir(dir, { withFileTypes: true })) { const full = path.join(dir, entry.name); if (entry.isDirectory()) await walk(full, each); else await each(full, false); }
}

/** 가둬서 컴파일한다. 일마다 새 폴더를 만들고, 끝나면(성공·실패·시간 초과 모두) 지운다 */
export async function runSandboxed(request: RunRequest): Promise<RunResult> {
  const status = await probeSandbox();
  if (!status.available || !status.isolation || status.isolation === "test") return { ok: false, log: status.reason ?? "컴파일러를 쓸 수 없어요.", files: [], isolation: "none" };
  const isolation = status.isolation;
  const limits = compileLimits();
  const problem = requestProblem(request);
  if (problem) return { ok: false, log: problem, files: [], isolation };
  const users = probeCache?.users ?? [];
  const user = isolation === "uid" && users.length ? users[(request.slot ?? 0) % users.length] : null;
  const become = status.become ?? "setpriv";
  await mkdir(workRoot(), { recursive: true, mode: 0o711 });
  const job = await mkdtemp(path.join(workRoot(), "job-"));
  /** 그 일의 계정으로 짧은 명령을 돌린다(남은 프로세스 죽이기, 그 계정이 만든 파일 지우기) */
  const asJob = (args: string[]) => { const b = becomeArgs(user, become); return exec(b.command, [...b.args, ...args], { env: OUTER_ENV, timeoutMs: 20_000 }); };
  try {
    const work = path.join(job, "work");
    const sketchDir = path.join(work, "sketch", request.sketchName);
    for (const dir of [path.join(job, "root"), sketchDir, path.join(work, "home"), path.join(work, "cache"), path.join(work, "dl"), path.join(work, "tmp")]) await mkdir(dir, { recursive: true });
    for (const file of request.files) {
      const target = path.join(sketchDir, file.name);
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, file.content, "utf8");
    }
    if (isolation === "uid") {
      if (become === "sudo" && user) {
        // 서버가 root가 아니면 주인을 바꿀 수 없다. 대신 그 계정의 모둠에 넘기고 다른 사람은 막는다(서버는 그 모둠에 들어 있다).
        const me = process.getuid!();
        await walk(job, async (full, isDir) => { await chown(full, me, user.gid); await chmod(full, isDir ? 0o2770 : 0o660); });
      } else {
        // 권한 없는 사용자가 자기 일 폴더에만 쓸 수 있게 한다. 다른 일의 폴더는 0700이라 들어가지 못한다.
        const uid = user?.uid ?? NOBODY, gid = user?.gid ?? NOBODY;
        await walk(job, async (full) => { await chown(full, uid, gid); });
      }
    }
    const { command, args, env } = sandboxCommand(isolation, { tool: toolchainDir(), job }, request.fqbn, request.sketchName, { user, become, jobs: request.jobs });
    request.onStatus?.("코드를 보드가 알아듣는 형태로 바꾸고 있어요.");
    let log = "";
    let timedOut = false;
    const code = await new Promise<number | null>((resolve) => {
      const child: ChildProcessByStdio<null, Readable, Readable> = spawn(command, args, { env: env as NodeJS.ProcessEnv, cwd: job, stdio: ["ignore", "pipe", "pipe"], detached: true });
      const kill = () => { try { process.kill(-child.pid!, "SIGKILL"); } catch { child.kill("SIGKILL"); } if (user) void asJob(["sh", "-c", "kill -KILL -1"]); };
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
    // 새로 만든 코어는 그 일의 캐시에 남는다. 미리 만들어 둔 것을 썼으면 비어 있다
    const coreBuilt = (await listDirs(path.join(work, "cache", "cores")).catch(() => [])).length > 0;
    if (code !== 0) return { ok: false, log, files: [], isolation, coreBuilt };
    // 결과는 그 일의 캐시 폴더(cache/sketches/<지문>/)에 생긴다
    const built = path.join(work, "cache", "sketches");
    const files: RunResult["files"] = [];
    let total = 0;
    for (const dir of await listDirs(built)) {
      const out = path.join(built, dir);
      for (const name of (await readdir(out)).filter((n) => OUTPUT.test(n)).sort()) {
        const full = path.join(out, name);
        const info = await stat(full);
        if (!info.isFile() || info.size > 8 * 1024 * 1024 || name.includes(".merged.") || name.includes("with_bootloader")) continue;
        total += info.size;
        if (total > 24 * 1024 * 1024) break;
        files.push({ name, data: new Uint8Array(await readFile(full)) });
      }
    }
    return { ok: files.length > 0, log: files.length ? log : `${log}\n결과 파일을 찾지 못했어요.`, files, isolation, coreBuilt };
  } finally {
    if (user) {
      // 그 계정으로 남은 프로세스를 모두 죽이고(다음 일의 파일을 엿보지 못하게), 그 계정이 만든 파일을 지운다
      await asJob(["sh", "-c", "kill -KILL -1"]).catch(() => {});
      if (become === "sudo") await asJob(["rm", "-rf", path.join(job, "work")]).catch(() => {});
    }
    await rm(job, { recursive: true, force: true }).catch(() => {});
  }
}
