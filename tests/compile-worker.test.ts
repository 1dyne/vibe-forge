import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, readFile, readdir, rm, writeFile } from "node:fs/promises";
import type { AddressInfo } from "node:net";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { compileRemaining, resetCompileCounters } from "../apps/web/lib/code-space/compile";
import { compileMode, compileRunner, probeCompiler, setCompileRunner } from "../apps/web/lib/code-space/compiler";
import { resetCompileRelay } from "../apps/web/lib/firmware-flash";
import { BOARD_FLASH } from "../apps/web/lib/firmware-shared";
import { resetHelperRelay } from "../apps/web/lib/helper-relay";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { GUIDE_SECTION } from "../apps/web/lib/tools/code-tools";
import { jobUsers, resetSandboxProbe, sandboxCommand, type RunRequest, type RunResult, type SandboxStatus } from "../services/compile-worker/src/sandbox";
import { configFromEnv, createWorker, tokenMatches, type WorkerConfig } from "../services/compile-worker/src/server";
import { ORIGIN, approveCircuit, personWithCircuit } from "./code-kit";

// 컴파일 워커(services/compile-worker)와, 웹 서버가 워커에 맡기는 길(CODE_COMPILE=remote).
// 워커 서버는 진짜로 띄우고(127.0.0.1의 빈 포트), 컴파일러 자리만 가짜로 바꾼다. 가둬서 돌리는 부분은
// 가짜 arduino-cli(쉘 스크립트)를 넣은 툴체인 폴더로 진짜 runSandboxed를 태운다.
// 진짜 arduino-cli로 도는 확인은 맨 아래(툴체인이 있을 때만).

const TOKEN = "worker-token-0123456789abcdef0123456789abcdef";
const WORKER_DIR = path.join(__dirname, "..", "services", "compile-worker");
let folder: string;
const closers: Array<() => Promise<void>> = [];

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-worker-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-compile-worker-0123456789abcdef");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
});
afterAll(async () => { setCompileRunner(null); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); resetCompileRelay(); resetCompileCounters(); setCompileRunner(null); });
afterEach(async () => {
  for (const close of closers.splice(0)) await close();
  for (const name of ["CODE_COMPILE", "CODE_COMPILE_URL", "CODE_COMPILE_TOKEN", "CODE_COMPILE_TOOLCHAIN_DIR", "CODE_COMPILE_WORK_DIR", "CODE_COMPILE_ISOLATION", "CODE_COMPILE_TIMEOUT_SECONDS", "CODE_COMPILE_LOG_CHARS", "CODE_COMPILE_JOBS", "COMPILE_WORKER_TOKEN", "DALGRAK_FAKE_SECRET"]) vi.stubEnv(name, "");
  setCompileRunner(null);
});

const text = (r: { content: Array<{ text: string }> }) => r.content[0].text;
const STATUS: SandboxStatus = { available: true, reason: null, isolation: "namespace", network: "blocked", cores: ["esp32:esp32", "arduino:avr"], libraries: ["Servo"], cli: "/opt/dalgrak-toolchain/bin/arduino-cli", detail: ["arduino-cli 가짜", "이름공간(unshare): 됨"], cachedCores: 5, jobUsers: 0 };
const BLINK = { fqbn: "arduino:avr:uno", sketchName: "blink", files: [{ name: "blink.ino", content: "void setup(){}\nvoid loop(){}\n" }] };
const okRun = (request: RunRequest): RunResult => ({ ok: true, log: "Sketch uses 924 bytes", isolation: "namespace", files: [{ name: `${request.sketchName}.ino.hex`, data: new Uint8Array([1, 2, 3]) }] });

/** 워커를 127.0.0.1의 빈 포트에 띄운다 */
async function startWorker(over: Partial<WorkerConfig> = {}) {
  const seen: RunRequest[] = [];
  const config: WorkerConfig = { token: TOKEN, concurrency: 2, queueMax: 8, queueWaitMs: 5_000, maxBodyBytes: 200_000, maxSourceBytes: 100_000, maxFiles: 20, probe: async () => STATUS, runner: async (request) => { seen.push(request); return okRun(request); }, ...over };
  const worker = createWorker(config);
  await new Promise<void>((resolve) => worker.server.listen(0, "127.0.0.1", resolve));
  closers.push(() => new Promise<void>((resolve) => { worker.server.closeAllConnections(); worker.server.close(() => resolve()); }));
  const url = `http://127.0.0.1:${(worker.server.address() as AddressInfo).port}`;
  const call = (route: string, init: { method?: string; token?: string | null; body?: unknown; raw?: string } = {}) => fetch(`${url}${route}`, { method: init.method ?? (init.body !== undefined || init.raw !== undefined ? "POST" : "GET"), headers: { ...(init.token === null ? {} : { authorization: `Bearer ${init.token ?? TOKEN}` }), "content-type": "application/json" }, body: init.raw ?? (init.body !== undefined ? JSON.stringify(init.body) : undefined) });
  return { url, call, seen, stats: worker.stats };
}

/** 풀어 줄 때까지 끝나지 않는 컴파일러 */
function gate() {
  const releases: Array<() => void> = [];
  const slots: number[] = [];
  const runner = (request: RunRequest) => new Promise<RunResult>((resolve) => { slots.push(request.slot ?? -1); releases.push(() => resolve(okRun(request))); });
  return { runner, releases, slots };
}
const until = async (check: () => boolean) => { for (let i = 0; i < 200 && !check(); i += 1) await new Promise((r) => setTimeout(r, 10)); expect(check()).toBe(true); };

describe("컴파일 워커 · 토큰", () => {
  it("토큰이 없거나 틀리면 401이고 컴파일러는 돌지 않는다. 맞으면 컴파일한다", async () => {
    const w = await startWorker();
    const none = await w.call("/compile", { token: null, body: BLINK });
    expect(none.status).toBe(401);
    expect(none.headers.get("www-authenticate")).toBe("Bearer");
    expect((await w.call("/compile", { token: `${TOKEN}x`, body: BLINK })).status).toBe(401);
    expect((await w.call("/compile", { token: TOKEN.slice(0, -1), body: BLINK })).status).toBe(401);
    expect((await w.call("/compile", { token: "", body: BLINK })).status).toBe(401);
    expect(w.seen).toHaveLength(0);
    expect(w.stats().unauthorized).toBe(4);
    const ok = await w.call("/compile", { body: BLINK });
    expect(ok.status).toBe(200);
    expect(await ok.json()).toMatchObject({ ok: true, isolation: "namespace", network: "blocked", errors: [], timedOut: false, files: [{ name: "blink.ino.hex", base64: "AQID" }] });
    expect(w.seen).toHaveLength(1);
  });

  it("토큰은 걸린 시간으로 짐작하지 못하게 비교하고, 빈 토큰과는 무엇도 맞지 않는다", () => {
    expect(tokenMatches(TOKEN, TOKEN)).toBe(true);
    expect(tokenMatches(`${TOKEN}0`, TOKEN)).toBe(false);
    expect(tokenMatches("", TOKEN)).toBe(false);
    expect(tokenMatches("", "")).toBe(false);
    expect(tokenMatches("x", "")).toBe(false);
  });

  it("/health: 토큰이 없으면 살아 있다는 것만, 토큰이 있으면 가두는 수준·네트워크·코어·줄 상태를 알려 준다", async () => {
    const w = await startWorker({ concurrency: 2, queueMax: 8 });
    const bare = await (await w.call("/health", { token: null })).json();
    expect(bare).toEqual({ ok: true, service: "dalgrak-compile-worker" });
    expect(await (await w.call("/health", { token: "wrong" })).json()).toEqual({ ok: true, service: "dalgrak-compile-worker" });
    const full = await (await w.call("/health")).json();
    expect(full).toMatchObject({ ok: true, available: true, isolation: "namespace", network: "blocked", cores: ["esp32:esp32", "arduino:avr"], libraries: ["Servo"], cachedCores: 5, active: 0, queued: 0, concurrency: 2, queueMax: 8 });
    expect(full.limits).toMatchObject({ timeoutSeconds: 180, memoryMb: 4096, fileMb: 64, logChars: 200_000 });
    // 토큰 자체나 환경 변수는 어디에도 실리지 않는다
    expect(JSON.stringify(full)).not.toContain(TOKEN);
    // 네트워크를 못 막는 수준이면 그 사실을 그대로 알린다
    const open = await startWorker({ probe: async () => ({ ...STATUS, isolation: "uid", network: "open", jobUsers: 4 }) });
    expect(await (await open.call("/health")).json()).toMatchObject({ isolation: "uid", network: "open", jobUsers: 4 });
    expect((await w.call("/nope")).status).toBe(404);
    expect((await w.call("/compile", { method: "GET" })).status).toBe(405);
  });

  it("알파에 맞춘 기본값: 한 번에 둘, 줄 여덟, 줄에서 90초. 토큰이 짧으면 띄우지 않는다(main)", async () => {
    expect(configFromEnv()).toMatchObject({ token: "", concurrency: 2, queueMax: 8, queueWaitMs: 90_000, maxSourceBytes: 600 * 1024 });
    vi.stubEnv("COMPILE_WORKER_TOKEN", `  ${TOKEN}  `);
    expect(configFromEnv().token).toBe(TOKEN);
    const source = await readFile(path.join(WORKER_DIR, "src", "server.ts"), "utf8");
    expect(source).toContain("config.token.length < 32");
    expect(source).toContain('|| "::"');
  });
});

describe("컴파일 워커 · 줄 세우기", () => {
  it("한 번에 정해진 수만 컴파일하고, 나머지는 줄 세우고, 줄이 가득 차면 503과 Retry-After를 준다", async () => {
    const g = gate();
    const w = await startWorker({ concurrency: 2, queueMax: 1, runner: g.runner });
    const a = w.call("/compile", { body: BLINK });
    const b = w.call("/compile", { body: BLINK });
    await until(() => g.releases.length === 2);
    const c = w.call("/compile", { body: BLINK });
    await until(() => w.stats().queued === 1);
    expect(w.stats()).toMatchObject({ active: 2, queued: 1 });
    expect(await (await w.call("/health")).json()).toMatchObject({ active: 2, queued: 1 });
    // 줄이 가득 찼다: 네 번째는 바로 거절
    const d = await w.call("/compile", { body: BLINK });
    expect(d.status).toBe(503);
    expect(Number(d.headers.get("retry-after"))).toBeGreaterThanOrEqual(15);
    expect(await d.json()).toMatchObject({ error: "busy" });
    expect(g.releases).toHaveLength(2);
    // 하나가 끝나면 줄 선 것이 그 자리에서 돈다
    g.releases[0]();
    expect((await a).status).toBe(200);
    await until(() => g.releases.length === 3);
    expect(w.stats()).toMatchObject({ active: 2, queued: 0 });
    g.releases[1](); g.releases[2]();
    expect((await b).status).toBe(200);
    expect((await c).status).toBe(200);
    expect(w.stats()).toMatchObject({ active: 0, queued: 0, done: 3, busy: 1 });
    // 동시에 도는 일은 자리 번호가 다르다(uid 수준에서 일마다 다른 계정을 쓰는 데 쓴다). 끝난 자리는 다시 쓴다
    expect(g.slots.slice(0, 2).sort()).toEqual([0, 1]);
    expect(g.slots[2]).toBe(g.slots[0]);
  });

  it("줄에서 너무 오래 기다리면 503으로 돌려보내고, 그 일은 돌지 않는다", async () => {
    const g = gate();
    const w = await startWorker({ concurrency: 1, queueMax: 4, queueWaitMs: 60, runner: g.runner });
    const first = w.call("/compile", { body: BLINK });
    await until(() => g.releases.length === 1);
    const late = await w.call("/compile", { body: BLINK });
    expect(late.status).toBe(503);
    expect(await late.json()).toMatchObject({ error: "busy" });
    expect(w.stats().queued).toBe(0);
    g.releases[0]();
    expect((await first).status).toBe(200);
    expect(g.releases).toHaveLength(1);
  });

  it("uid 수준에서는 컴파일 전용 계정 수만큼만 동시에 돌린다", async () => {
    const g = gate();
    const w = await startWorker({ concurrency: 4, queueMax: 4, runner: g.runner, probe: async () => ({ ...STATUS, isolation: "uid", network: "open", jobUsers: 1 }) });
    const a = w.call("/compile", { body: BLINK });
    const b = w.call("/compile", { body: BLINK });
    await until(() => w.stats().queued === 1);
    expect(g.releases).toHaveLength(1);
    expect(await (await w.call("/health")).json()).toMatchObject({ concurrency: 1 });
    g.releases[0]();
    await until(() => g.releases.length === 2);
    g.releases[1]();
    expect((await a).status).toBe(200);
    expect((await b).status).toBe(200);
  });
});

describe("컴파일 워커 · 컴파일러 수", () => {
  it("혼자 돌면 CPU를 더 쓰고, 함께 돌면 정한 수로 돌아간다. 운영자가 정한 값은 지킨다", async () => {
    const jobs: Array<number | undefined> = [];
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const w = await startWorker({ soloJobs: 4, concurrency: 2, runner: async (r) => { jobs.push(r.jobs); await gate; return { ok: true, log: "", files: [], isolation: "test" as const }; } });
    const body = { fqbn: "arduino:avr:uno", sketchName: "blink", files: [{ name: "blink.ino", content: "void setup(){}" }] };
    const first = w.call("/compile", { body });
    await vi.waitFor(() => expect(jobs).toHaveLength(1));
    const second = w.call("/compile", { body });
    await vi.waitFor(() => expect(jobs).toHaveLength(2));
    release();
    await Promise.all([first, second]);
    expect(jobs).toEqual([4, undefined]);
    vi.stubEnv("CODE_COMPILE_JOBS", "3");
    expect(configFromEnv().soloJobs).toBeUndefined();
    vi.stubEnv("CODE_COMPILE_JOBS", "");
    expect(sandboxCommand("namespace", { tool: "/t", job: "/j" }, "arduino:avr:uno", "blink", { jobs: 4 }).args.join(" ")).toContain("--jobs 4");
  });
});

describe("컴파일 워커 · 상한과 오류 모양", () => {
  it("받을 수 없는 묶음은 컴파일러에 넘기지 않는다: 큰 글, 큰 소스, 이상한 이름, 없는 코어", async () => {
    const w = await startWorker({ maxBodyBytes: 4_000, maxSourceBytes: 1_000, maxFiles: 2 });
    const big = await w.call("/compile", { body: { ...BLINK, files: [{ name: "blink.ino", content: "x".repeat(5_000) }] } });
    expect(big.status).toBe(413);
    expect(await big.json()).toMatchObject({ error: "too_large" });
    expect((await w.call("/compile", { body: { ...BLINK, files: [{ name: "blink.ino", content: "x".repeat(1_500) }] } })).status).toBe(413);
    expect((await w.call("/compile", { body: { ...BLINK, files: [{ name: "a.h", content: "" }, { name: "b.h", content: "" }, { name: "blink.ino", content: "" }] } })).status).toBe(413);
    for (const bad of [
      { ...BLINK, files: [{ name: "../../etc/passwd", content: "x" }] },
      { ...BLINK, files: [{ name: "/abs.h", content: "x" }] },
      { ...BLINK, files: [{ name: "src/../../up.h", content: "x" }] },
      { ...BLINK, files: [{ name: "a b.h", content: "x" }] },
      { ...BLINK, files: [] },
      { ...BLINK, files: [{ name: "blink.ino", content: 5 }] },
      { ...BLINK, sketchName: "../x" },
      { ...BLINK, fqbn: "arduino:avr:uno --build-property x=y" },
      { ...BLINK, fqbn: "avr" },
      { sketchName: "blink" }
    ]) {
      const r = await w.call("/compile", { body: bad });
      expect(r.status, JSON.stringify(bad)).toBe(400);
      expect((await r.json()).message.length).toBeGreaterThan(3);
    }
    expect((await w.call("/compile", { raw: "{not json" })).status).toBe(400);
    const noCore = await w.call("/compile", { body: { ...BLINK, fqbn: "rp2040:rp2040:rpipico" } });
    expect(noCore.status).toBe(422);
    expect((await noCore.json()).message).toContain("rp2040:rp2040");
    expect(w.seen).toHaveLength(0);
    // 가둘 수 없는 서버는 컴파일을 받지 않는다
    const off = await startWorker({ probe: async () => ({ ...STATUS, available: false, isolation: null, network: null, reason: "이 서버에서는 컴파일을 안전하게 가둬서 돌릴 수 없어 꺼 두었어요." }) });
    const refused = await off.call("/compile", { body: BLINK });
    expect(refused.status).toBe(503);
    expect(await refused.json()).toMatchObject({ error: "unavailable" });
    expect(off.seen).toHaveLength(0);
  });

  it("컴파일 오류는 파일·줄·칸과 함께 돌아오고, 로그는 상한에서 잘린다", async () => {
    vi.stubEnv("CODE_COMPILE_LOG_CHARS", "300");
    const log = `blink.ino: In function 'void loop()':\nblink.ino:2:3: error: 'BROKEN' was not declared in this scope\nsrc/filter.cpp:7: fatal error: nope.h: No such file or directory\n${"warning: 긴 글 ".repeat(200)}`;
    const w = await startWorker({ runner: async () => ({ ok: false, log, files: [{ name: "x.hex", data: new Uint8Array(3) }], isolation: "namespace" }) });
    const r = await (await w.call("/compile", { body: BLINK })).json();
    expect(r).toMatchObject({ ok: false, files: [], logTruncated: true });
    expect(r.log.length).toBe(300);
    expect(r.errors).toEqual([
      { file: "blink.ino", line: 2, column: 3, message: "'BROKEN' was not declared in this scope" },
      { file: "src/filter.cpp", line: 7, column: null, message: "nope.h: No such file or directory" }
    ]);
    // 컴파일러가 던져도 서버는 답하고, 자리를 돌려준다
    const thrown = await startWorker({ concurrency: 1, runner: async () => { throw new Error("spawn failed"); } });
    expect(await (await thrown.call("/compile", { body: BLINK })).json()).toMatchObject({ ok: false });
    expect(thrown.stats()).toMatchObject({ active: 0, failed: 1 });
    // 시간 초과는 따로 표시된다
    const slow = await startWorker({ runner: async () => ({ ok: false, log: "시간 상한(180초)을 넘어 멈췄어요.", files: [], timedOut: true, isolation: "namespace" }) });
    expect(await (await slow.call("/compile", { body: BLINK })).json()).toMatchObject({ ok: false, timedOut: true });
  });
});

/** 가짜 arduino-cli가 든 툴체인 폴더. 받은 환경 변수와 폴더를 그대로 적어 내고, 소스의 표시에 따라 실패·멈춤·성공한다 */
async function fakeToolchain(name: string, marker?: string) {
  const tool = path.join(folder, name);
  await mkdir(path.join(tool, "bin"), { recursive: true });
  await mkdir(path.join(tool, "data", "packages", "arduino", "hardware", "avr"), { recursive: true });
  await mkdir(path.join(tool, "user", "libraries", "Servo"), { recursive: true });
  await mkdir(path.join(tool, "cache", "cores", "arduino_avr_uno_x"), { recursive: true });
  const script = `#!/bin/sh
${marker ? `echo ran >> "${marker}"` : ""}
if [ "$1" = version ]; then echo "arduino-cli 가짜 0.0"; exit 0; fi
echo "ENV-START"; env; echo "ENV-END"
sketch=""; for a in "$@"; do sketch="$a"; done
name="$(basename "$sketch")"
echo "ARGS $*"
if grep -q SLEEP "$sketch/$name.ino"; then sleep 30; fi
if grep -q BROKEN "$sketch/$name.ino"; then echo "$sketch/$name.ino:2:3: error: 'BROKEN' was not declared in this scope"; exit 1; fi
mkdir -p "$ARDUINO_BUILD_CACHE_PATH/sketches/ABC"
printf 'hex' > "$ARDUINO_BUILD_CACHE_PATH/sketches/ABC/$name.ino.hex"
printf 'big' > "$ARDUINO_BUILD_CACHE_PATH/sketches/ABC/$name.ino.with_bootloader.hex"
echo "Sketch uses 3 bytes"
`;
  await writeFile(path.join(tool, "bin", "arduino-cli"), script);
  await chmod(path.join(tool, "bin", "arduino-cli"), 0o755);
  return tool;
}

describe("컴파일 워커 · 가둬서 돌리기와 임시 폴더", () => {
  it("일마다 새 폴더를 쓰고 끝나면 지운다(성공·오류·시간 초과 모두). 서버의 환경 변수는 컴파일러에 가지 않는다", async () => {
    const tool = await fakeToolchain("tool-a");
    const work = path.join(folder, "work-a");
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", tool);
    vi.stubEnv("CODE_COMPILE_WORK_DIR", work);
    vi.stubEnv("CODE_COMPILE_ISOLATION", "none");
    vi.stubEnv("CODE_COMPILE_JOBS", "2");
    vi.stubEnv("COMPILE_WORKER_TOKEN", TOKEN);
    vi.stubEnv("DALGRAK_FAKE_SECRET", "must-not-reach-the-compiler");
    resetSandboxProbe();
    // 컴파일러와 상태 시험을 바꿔 끼우지 않는다: 진짜 runSandboxed가 가짜 arduino-cli를 돌린다
    const w = await startWorker({ runner: undefined, probe: undefined, maxSourceBytes: 100_000 });
    const health = await (await w.call("/health")).json();
    expect(health).toMatchObject({ available: true, isolation: "none", network: "open", cores: ["arduino:avr"], libraries: ["Servo"], cachedCores: 1 });
    const done = await (await w.call("/compile", { body: { ...BLINK, files: [...BLINK.files, { name: "src/util.h", content: "#pragma once\n" }] } })).json();
    expect(done, done.log).toMatchObject({ ok: true, isolation: "none", files: [{ name: "blink.ino.hex", base64: Buffer.from("hex").toString("base64") }] });
    // 컴파일러가 본 환경: 토큰도, 서버의 다른 값도 없다. 툴체인과 그 일의 폴더만 가리킨다
    const env = done.log.slice(done.log.indexOf("ENV-START"), done.log.indexOf("ENV-END"));
    expect(env).not.toContain(TOKEN);
    expect(env).not.toContain("must-not-reach-the-compiler");
    expect(env).not.toContain("COMPILE_WORKER_TOKEN");
    expect(env).not.toContain("SESSION_SECRET");
    expect(env).toContain(`ARDUINO_DIRECTORIES_DATA=${tool}/data`);
    expect(env).toContain(`ARDUINO_BUILD_CACHE_EXTRA_PATHS=${tool}/cache`);
    expect(env).toContain("ARDUINO_NETWORK_PROXY=http://127.0.0.1:9");
    expect(done.log).toMatch(/ARGS compile --fqbn arduino:avr:uno --jobs 2 /);
    // 일 폴더의 경로는 로그에 남지 않는다
    expect(done.log).not.toContain("job-");
    expect(done.log).not.toContain("work-a");
    expect(await readdir(work)).toEqual([]);
    // 오류: 파일·줄과 함께, 폴더는 지워진다
    const broken = await (await w.call("/compile", { body: { ...BLINK, files: [{ name: "blink.ino", content: "void loop(){\n  BROKEN();\n}\n" }] } })).json();
    expect(broken).toMatchObject({ ok: false, files: [], errors: [{ file: "blink.ino", line: 2, column: 3, message: "'BROKEN' was not declared in this scope" }] });
    expect(await readdir(work)).toEqual([]);
    // 시간 초과: 죽이고, 폴더는 지워진다
    vi.stubEnv("CODE_COMPILE_TIMEOUT_SECONDS", "1");
    const started = Date.now();
    const slow = await (await w.call("/compile", { body: { ...BLINK, files: [{ name: "blink.ino", content: "// SLEEP\n" }] } })).json();
    expect(slow).toMatchObject({ ok: false, timedOut: true, files: [] });
    expect(slow.log).toContain("시간 상한(1초)을 넘어 멈췄어요");
    expect(Date.now() - started).toBeLessThan(10_000);
    expect(await readdir(work)).toEqual([]);
    // 서버는 누구의 무슨 코드인지 적지 않는다(보드·시간·결과만)
    const source = await readFile(path.join(WORKER_DIR, "src", "server.ts"), "utf8");
    expect(source.match(/console\.log\(JSON\.stringify\(\{[^\n]*event: "compile"[^\n]*/)![0]).not.toMatch(/content|sketchName|log:/);
  }, 30_000);

  it("가두는 명령의 모양: 전용 계정이 있으면 일마다 그 계정으로, root가 아니면 sudo로 바꾼다. 캐시는 그 일의 폴더와 읽기 전용 코어뿐", async () => {
    const dirs = { tool: "/opt/dalgrak-toolchain", job: "/var/lib/dalgrak-build/job-x" };
    const job2 = { name: "dalgrak-job2", uid: 10012, gid: 10012 };
    const root = sandboxCommand("uid", dirs, "arduino:avr:uno", "blink", { user: job2, become: "setpriv" });
    expect(root.command).toBe("setpriv");
    expect(root.args).toEqual(expect.arrayContaining(["--reuid=10012", "--regid=10012", "--clear-groups", "--no-new-privs", "--bounding-set=-all"]));
    const sudo = sandboxCommand("uid", dirs, "arduino:avr:uno", "blink", { user: job2, become: "sudo" });
    expect(sudo.command).toBe("sudo");
    expect(sudo.args.slice(0, 6)).toEqual(["-n", "-u", "dalgrak-job2", "--", "setpriv", "--no-new-privs"]);
    expect(Object.keys(sudo.env)).toEqual(["PATH"]);
    for (const made of [root, sudo]) {
      const all = made.args.join(" ");
      expect(all).toContain("env -i ");
      expect(all).toContain("ARDUINO_BUILD_CACHE_PATH=/var/lib/dalgrak-build/job-x/work/cache");
      expect(all).toContain("ARDUINO_BUILD_CACHE_EXTRA_PATHS=/opt/dalgrak-toolchain/cache");
      expect(all).toContain("HOME=/var/lib/dalgrak-build/job-x/work/home");
      expect(all).not.toContain("--build-path");
    }
    // 전용 계정 목록은 /etc/passwd의 dalgrak-job<번호>에서 읽는다(root와 같은 번호는 버린다)
    const passwd = path.join(folder, "passwd");
    await writeFile(passwd, "root:x:0:0:root:/root:/bin/bash\ndalgrak:x:10001:10001::/home/dalgrak:/usr/sbin/nologin\ndalgrak-job2:x:10012:10012::/:/usr/sbin/nologin\ndalgrak-job1:x:10011:10011::/:/usr/sbin/nologin\ndalgrak-job9:x:0:0::/:/bin/sh\nnobody:x:65534:65534::/:/usr/sbin/nologin\n");
    expect(await jobUsers(passwd)).toEqual([{ name: "dalgrak-job1", uid: 10011, gid: 10011 }, { name: "dalgrak-job2", uid: 10012, gid: 10012 }]);
    expect(await jobUsers(path.join(folder, "no-passwd"))).toEqual([]);
  });
});

describe("컴파일 워커 · 이미지에 넣는 것", () => {
  it("워커 폴더에는 달그락의 비밀값 이름이 없고, 이미지는 권한 없는 사용자로 뜬다", async () => {
    const dockerfile = await readFile(path.join(WORKER_DIR, "Dockerfile"), "utf8");
    expect(dockerfile).toMatch(/^USER dalgrak$/m);
    expect(dockerfile).toContain("dalgrak ALL=(dalgrak-job1,dalgrak-job2,dalgrak-job3,dalgrak-job4) NOPASSWD: ALL");
    expect(dockerfile).not.toMatch(/ALL=\(ALL|ALL=\(root/);
    // 이 폴더만으로 이미지를 만든다: 저장소의 다른 곳을 복사하지 않는다
    expect(dockerfile.match(/^COPY .*/gm)).toEqual(["COPY install-toolchain.sh libraries.txt boards.txt ./", "COPY package.json ./", "COPY src ./src"]);
    for (const file of ["Dockerfile", "install-toolchain.sh", "package.json", "src/server.ts", "src/sandbox.ts"]) {
      const body = await readFile(path.join(WORKER_DIR, file), "utf8");
      expect(body, file).not.toMatch(/ANTHROPIC|DATABASE_URL|SESSION_SECRET|VAULT_MASTER_KEY|APP_PASSWORD|GOOGLE_CLIENT/);
    }
    // 워커 소스는 node 내장 모듈과 서로만 불러온다(설치할 의존성이 없다)
    for (const file of ["src/server.ts", "src/sandbox.ts"]) {
      const body = await readFile(path.join(WORKER_DIR, file), "utf8");
      for (const m of body.matchAll(/from "([^"]+)"/g)) expect(m[1], file).toMatch(/^(node:|\.\/sandbox\.ts$)/);
    }
    expect(JSON.parse(await readFile(path.join(WORKER_DIR, "package.json"), "utf8")).dependencies).toBeUndefined();
  });

  it("코어를 미리 만들어 둘 보드 목록은 달그락의 보드 표와 같다", async () => {
    const lines = (await readFile(path.join(WORKER_DIR, "boards.txt"), "utf8")).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    expect(lines.sort()).toEqual(Object.values(BOARD_FLASH).map((b) => b.fqbn).sort());
  });

  it("라이브러리는 허용 목록에 적힌 이름과 버전만 미리 설치하고, 컴파일 중에는 내려받지 않는다", async () => {
    const lines = (await readFile(path.join(WORKER_DIR, "libraries.txt"), "utf8")).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
    expect(lines.length).toBeGreaterThan(10);
    for (const line of lines) expect(line).toMatch(/^[A-Za-z0-9][A-Za-z0-9 _.-]*@\d+\.\d+(\.\d+)?$/);
    expect(new Set(lines.map((l) => l.split("@")[0])).size).toBe(lines.length);
    expect(lines.map((l) => l.split("@")[0])).toEqual(expect.arrayContaining(["Servo", "ESP32Servo", "HX711", "Adafruit NeoPixel"]));
    const install = await readFile(path.join(WORKER_DIR, "install-toolchain.sh"), "utf8");
    expect(install).toContain('lib install --no-deps "$lib"');
    // 컴파일 명령에는 내려받는 길이 없다: 색인 갱신·설치 명령이 없고, 프록시는 닿지 않는 곳을 가리킨다
    const made = sandboxCommand("namespace", { tool: "/opt/dalgrak-toolchain", job: "/j" }, "arduino:avr:uno", "blink");
    expect(made.args.join(" ")).not.toMatch(/lib install|core install|update-index/);
    expect(made.args).toContain("--net");
    expect(GUIDE_SECTION).toContain("서버에 설치된 라이브러리만 쓸 수 있다");
  });
});

// ─── 웹 서버가 워커에 맡기는 길 ─────────────────────────────────────

const ESP_FILES = (name: string) => [{ name: `${name}.ino.bootloader.bin`, data: new Uint8Array(1500).fill(1) }, { name: `${name}.ino.partitions.bin`, data: new Uint8Array(300).fill(2) }, { name: "boot_app0.bin", data: new Uint8Array(200).fill(4) }, { name: `${name}.ino.bin`, data: new Uint8Array(30_000).fill(3) }];
/** 소스에 BROKEN이 있으면 그 줄을 오류로, 아니면 ESP32의 네 조각을 내는 워커 */
const espWorker = (over: Partial<WorkerConfig> = {}) => startWorker({
  maxBodyBytes: 1_500_000, maxSourceBytes: 600_000, maxFiles: 200,
  ...over,
});
const espRunner = (seen: RunRequest[]) => async (request: RunRequest): Promise<RunResult> => {
  seen.push(request);
  const ino = request.files.find((f) => f.name === `${request.sketchName}.ino`)!;
  const line = ino.content.split("\n").findIndex((l) => l.includes("BROKEN")) + 1;
  if (line) return { ok: false, log: `/work/sketch/${request.sketchName}/${request.sketchName}.ino:${line}:3: error: 'BROKEN' was not declared in this scope\nexit status 1`, files: [], isolation: "namespace" };
  return { ok: true, log: "Sketch uses 301234 bytes (9%)", isolation: "namespace", files: ESP_FILES(request.sketchName) };
};
function useRemote(url: string, token = TOKEN) { vi.stubEnv("CODE_COMPILE", "remote"); vi.stubEnv("CODE_COMPILE_URL", url); vi.stubEnv("CODE_COMPILE_TOKEN", token); setCompileRunner(null); }

describe("웹 서버 · CODE_COMPILE=remote", () => {
  it("워커에 맡겨 컴파일하고, 결과는 예전과 같은 모양으로 올리기로 넘어간다. 웹 서버는 자기 컨테이너의 컴파일러를 실행하지 않는다", async () => {
    const seen: RunRequest[] = [];
    const w = await espWorker({ runner: espRunner(seen) });
    // 이 컨테이너에 툴체인이 있어도 건드리지 않는다: 가짜 arduino-cli는 불리면 표시 파일을 남긴다
    const marker = path.join(folder, "local-compiler-ran");
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", await fakeToolchain("tool-local", marker));
    vi.stubEnv("CODE_COMPILE_ISOLATION", "none");
    useRemote(w.url);
    expect(compileMode()).toBe("remote");
    const status = await probeCompiler(true);
    expect(status).toMatchObject({ mode: "remote", available: true, isolation: "namespace", network: "blocked", cores: ["esp32:esp32", "arduino:avr"] });
    const a = await personWithCircuit("워커로컴파일");
    const r = await a.tool("code_compile");
    expect(r.isError, text(r)).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ compiled: true, ok: true, board: "M5Stack ATOMS3 Lite", by: "server", problems: [], remaining: { hour: 11, day: 59 } });
    expect(r.structuredContent!.images.map((i: { name: string; size: number }) => [i.name, i.size])).toEqual([["bootloader.bin", 1500], ["partitions.bin", 300], ["boot_app0.bin", 200], ["app.bin", 30_000]]);
    // 워커에 간 것: 보드 이름과 펌웨어 폴더의 소스뿐(누구의 것인지, 프로젝트가 무엇인지는 가지 않는다)
    expect(seen).toHaveLength(1);
    expect(seen[0].fqbn).toBe("esp32:esp32:m5stack_atoms3:CDCOnBoot=cdc,PartitionScheme=default_8MB");
    expect(seen[0].files.map((f) => f.name).sort()).toEqual(["dalgeurak_firmware.ino", "dalgrak_pins.h"]);
    expect(Object.keys(seen[0]).sort()).toEqual(["files", "fqbn", "sketchName", "slot"]);
    expect((await a.tool("get_project")).structuredContent!.code.lastCompile).toMatchObject({ ok: true, by: "ai", size: 30_000 });
    // 오류도 작업 공간의 파일·줄로 돌아온다
    const ino = (await a.tool("code_list")).structuredContent!.firmware.main as string;
    await a.tool("code_edit", { path: ino, edits: [{ old: "void loop() {", new: "void loop() {\n  BROKEN();" }] });
    const bad = await a.tool("code_compile");
    expect(bad.structuredContent).toMatchObject({ compiled: true, ok: false, remaining: { hour: 10, day: 58 } });
    expect(bad.structuredContent!.problems[0]).toMatchObject({ path: ino, column: 3, message: "'BROKEN' was not declared in this scope", excerpt: "BROKEN();" });
    expect(existsSync(marker)).toBe(false);
    // 컴파일러 자리(compileRunner)도 워커로 가는 것이고, 이 컨테이너의 arduino-cli가 아니다
    const direct = await compileRunner()({ fqbn: "arduino:avr:uno", sketchName: "blink", files: BLINK.files });
    expect(direct).toMatchObject({ ok: true, isolation: "namespace" });
    expect(existsSync(marker)).toBe(false);
  });

  it("계정별 횟수 제한과 핀 어긋남 막음은 웹 서버가 그대로 한다(워커에 가지 않는다)", async () => {
    const seen: RunRequest[] = [];
    const w = await espWorker({ runner: espRunner(seen) });
    useRemote(w.url);
    vi.stubEnv("CODE_COMPILE_PER_HOUR", "2");
    const a = await personWithCircuit("워커횟수");
    expect((await a.tool("code_compile")).structuredContent).toMatchObject({ ok: true, remaining: { hour: 1 } });
    expect((await a.tool("code_compile")).structuredContent).toMatchObject({ ok: true, remaining: { hour: 0 } });
    const limited = await a.tool("code_compile");
    expect(limited.isError).toBe(true);
    expect(text(limited)).toContain("한 시간에 할 수 있는 컴파일 2번을 다 썼어요");
    expect(seen).toHaveLength(2);
    vi.stubEnv("CODE_COMPILE_PER_HOUR", "");
    // 남의 프로젝트는 없는 것으로 보인다
    const other = await personWithCircuit("워커남");
    const stolen = await other.tool("code_compile", { projectId: a.projectId });
    expect(stolen.isError).toBe(true);
    expect(seen).toHaveLength(2);
    // 승인한 회로와 핀이 다르면 워커에 보내지 않는다
    const b = await personWithCircuit("워커핀");
    await b.tool("code_write", { path: "firmware/extra.h", content: "#define LED_PIN 34\n" });
    await approveCircuit(b);
    const pins = await b.tool("code_compile");
    expect(pins.structuredContent).toMatchObject({ compiled: false, mustFix: true });
    expect(seen).toHaveLength(2);
  });

  it("워커가 바쁘면(503) 사람과 AI에게 그대로 알리고, 횟수에 넣지 않고, 연결 앱 길을 안내한다", async () => {
    const g = gate();
    const w = await espWorker({ concurrency: 1, queueMax: 0, runner: g.runner });
    useRemote(w.url);
    const a = await personWithCircuit("워커바쁨");
    // 다른 사람의 컴파일이 자리를 차지하고 있다
    const occupying = w.call("/compile", { body: BLINK });
    await until(() => g.releases.length === 1);
    const r = await a.tool("code_compile");
    expect(r.isError).toBe(true);
    expect(text(r)).toContain("지금은 컴파일 서버가 바빠요");
    // 대장은 사람에게 한 줄과 '다시 시도'를 말한다. Arduino IDE 길을 먼저 내밀지 않는다
    expect(text(r)).toContain("'다시 시도'");
    expect(text(r)).toContain("사람이 먼저 물었을 때만");
    expect(compileRemaining(a.userId)).toEqual({ hour: 12, day: 60 });
    // 자리가 나면 바로 다시 할 수 있다(앞선 일이 걸려 있지 않다)
    g.releases[0]();
    await occupying;
    const again = a.tool("code_compile");
    await until(() => g.releases.length === 2);
    g.releases[1]();
    const done = await again;
    expect(done.isError, text(done)).toBeFalsy();
    expect(done.structuredContent).toMatchObject({ compiled: true, remaining: { hour: 11, day: 59 } });
  });

  it("워커가 꺼져 있거나 토큰이 틀리면 컴파일 서버가 꺼져 있다고 알리고 연결 앱 길을 안내한다. 운영자 줄에는 까닭이 보인다", async () => {
    // 꺼진 워커: 아무도 듣지 않는 포트
    const dead = http.createServer();
    await new Promise<void>((resolve) => dead.listen(0, "127.0.0.1", resolve));
    const port = (dead.address() as AddressInfo).port;
    await new Promise<void>((resolve) => dead.close(() => resolve()));
    useRemote(`http://127.0.0.1:${port}`);
    const down = await probeCompiler(true);
    expect(down).toMatchObject({ mode: "remote", available: false, reason: "지금은 컴파일 서버가 꺼져 있어요." });
    expect(down.detail.join("\n")).toContain("컴파일 서버 상태: 닿지 않아요");
    const a = await personWithCircuit("워커꺼짐");
    const r = await a.tool("code_compile");
    expect(r.isError).toBe(true);
    expect(text(r)).toContain("지금은 컴파일 서버가 꺼져 있어요");
    expect(text(r)).toContain("지금은 코드를 올릴 수 없어요");
    expect(text(r)).toContain("'다시 시도'");
    expect(compileRemaining(a.userId)).toEqual({ hour: 12, day: 60 });
    // 토큰이 틀림
    const w = await espWorker();
    useRemote(w.url, "wrong-token-wrong-token-wrong-token-0000");
    const wrong = await probeCompiler(true);
    expect(wrong.available).toBe(false);
    expect(wrong.detail.join("\n")).toMatch(/토큰/);
    expect(JSON.stringify(wrong)).not.toContain("wrong-token-wrong-token");
    // 주소·토큰 변수가 비어 있음
    vi.stubEnv("CODE_COMPILE_URL", "");
    expect((await probeCompiler(true)).detail.join("\n")).toContain("CODE_COMPILE_URL이 비어 있어요");
    // 켜진 워커: 운영자 줄에 워커의 상태(/health)가 보인다. 토큰은 보이지 않는다
    useRemote(w.url);
    const up = await probeCompiler(true);
    const lines = up.detail.join("\n");
    expect(lines).toContain("컴파일하는 곳: 컴파일 서버(CODE_COMPILE=remote)");
    expect(lines).toContain("컴파일 서버 주소: 127.0.0.1 (사설 망)");
    expect(lines).toContain("컴파일 서버 상태: 켜져 있음 · 컴파일할 수 있음");
    expect(lines).toContain("컴파일 서버가 가두는 수준: namespace · 컴파일 중 네트워크: 막힘");
    expect(lines).toContain("지금 도는 컴파일 0개(동시 상한 2) · 줄 선 것 0개(상한 8)");
    expect(lines).toContain("컴파일 서버: 이름공간(unshare): 됨");
    expect(lines).not.toContain(TOKEN);
    // 컴파일 도중에 워커가 죽으면: 꺼져 있다고 알리고 횟수에 넣지 않는다
    const flaky = http.createServer((request, response) => {
      if (request.url === "/health") { response.writeHead(200, { "content-type": "application/json" }); response.end(JSON.stringify({ ok: true, available: true, isolation: "uid", network: "open", cores: ["esp32:esp32"], libraries: [], detail: [] })); }
      else { request.resume(); request.on("end", () => response.destroy()); }
    });
    await new Promise<void>((resolve) => flaky.listen(0, "127.0.0.1", resolve));
    closers.push(() => new Promise<void>((resolve) => { flaky.closeAllConnections(); flaky.close(() => resolve()); }));
    useRemote(`http://127.0.0.1:${(flaky.address() as AddressInfo).port}`);
    expect((await probeCompiler(true)).detail.join("\n")).toContain("컴파일 중 네트워크: 막지 못함");
    const broken = await a.tool("code_compile");
    expect(broken.isError).toBe(true);
    expect(text(broken)).toContain("지금은 컴파일 서버가 꺼져 있어요");
    expect(text(broken)).toContain("연결 앱");
    expect(compileRemaining(a.userId)).toEqual({ hour: 12, day: 60 });
  });

  it("AI 지침이 컴파일 서버가 바쁘거나 꺼졌을 때 할 일을 말한다", () => {
    expect(GUIDE_SECTION).toContain("컴파일 서버가 바쁘거나 꺼져 있다는 답이 오면");
  });
});

// ─── 진짜 툴체인으로 (있을 때만) ────────────────────────────────────
//   DALGRAK_REAL_TOOLCHAIN=/opt/dalgrak-toolchain npx vitest run tests/compile-worker.test.ts
const REAL = process.env.DALGRAK_REAL_TOOLCHAIN ?? "";
const real = REAL && existsSync(`${REAL}/bin/arduino-cli`) ? describe : describe.skip;

real("컴파일 워커 · 진짜 툴체인으로 컴파일", () => {
  it("AVR 예제가 워커를 거쳐 컴파일되고, 미리 만든 코어를 읽기만 하고, 일 폴더가 남지 않는다", async () => {
    const work = path.join(folder, "work-real");
    // uid 수준에서는 다른 계정이 일 폴더까지 들어갈 수 있어야 한다(임시 폴더는 0700으로 만들어진다)
    await chmod(folder, 0o711);
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", REAL);
    vi.stubEnv("CODE_COMPILE_WORK_DIR", work);
    vi.stubEnv("COMPILE_WORKER_TOKEN", TOKEN);
    if (process.env.DALGRAK_REAL_ISOLATION) vi.stubEnv("CODE_COMPILE_ISOLATION", process.env.DALGRAK_REAL_ISOLATION);
    resetSandboxProbe();
    const w = await startWorker({ runner: undefined, probe: undefined, maxBodyBytes: 1_500_000, maxSourceBytes: 600_000 });
    const health = await (await w.call("/health")).json();
    console.log(JSON.stringify(health));
    expect(health.available).toBe(true);
    expect(["namespace", "uid"]).toContain(health.isolation);
    const before = existsSync(`${REAL}/cache/cores`) ? (await readdir(`${REAL}/cache/cores`)).sort() : [];
    const ino = "#include <Servo.h>\nServo arm;\nvoid setup() { arm.attach(9); Serial.begin(115200); }\nvoid loop() { arm.write(90); delay(500); }\n";
    const started = Date.now();
    const jobs = await Promise.all([0, 1].map(() => w.call("/compile", { body: { fqbn: "arduino:avr:uno", sketchName: "blink", files: [{ name: "blink.ino", content: ino }] } }).then((r) => r.json())));
    console.log(`avr x2 ${Date.now() - started}ms · ${jobs.map((j) => `${j.isolation} ${j.ms}ms ${j.files.map((f: { name: string }) => f.name).join(",")}`).join(" | ")}`);
    for (const job of jobs) {
      expect(job.ok, job.log).toBe(true);
      expect(job.files.map((f: { name: string }) => f.name)).toContain("blink.ino.hex");
    }
    // 오류는 파일·줄로, 서버 폴더 이름은 로그에 없다. 서버의 토큰과 파일은 끌어다 쓰지 못한다
    const leak = await (await w.call("/compile", { body: { fqbn: "arduino:avr:uno", sketchName: "blink", files: [{ name: "blink.ino", content: `const char leak[] = {\n#embed "/proc/${process.pid}/environ"\n};\n#error stop here\n${ino}` }] } })).json();
    expect(leak.ok).toBe(false);
    expect(leak.log).not.toContain(TOKEN);
    expect(leak.log).not.toContain("work-real");
    expect(leak.errors.length).toBeGreaterThan(0);
    expect(leak.errors[0].file).toBe("blink.ino");
    expect(await readdir(work)).toEqual([]);
    expect(existsSync(`${REAL}/cache/cores`) ? (await readdir(`${REAL}/cache/cores`)).sort() : []).toEqual(before);
  }, 600_000);

  it("ESP32 예제가 워커를 거쳐 컴파일되고 올리기에 쓰는 네 조각이 나온다 (esp32 코어가 있을 때만)", async (context) => {
    const work = path.join(folder, "work-real-esp");
    await chmod(folder, 0o711);
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", REAL);
    vi.stubEnv("CODE_COMPILE_WORK_DIR", work);
    vi.stubEnv("CODE_COMPILE_JOBS", "2");
    if (process.env.DALGRAK_REAL_ISOLATION) vi.stubEnv("CODE_COMPILE_ISOLATION", process.env.DALGRAK_REAL_ISOLATION);
    resetSandboxProbe();
    const w = await startWorker({ runner: undefined, probe: undefined, maxBodyBytes: 1_500_000, maxSourceBytes: 600_000 });
    const health = await (await w.call("/health")).json();
    if (!health.cores.includes("esp32:esp32")) return context.skip();
    const ino = "void setup() { Serial.begin(115200); pinMode(2, OUTPUT); }\nvoid loop() { delay(500); Serial.println(millis()); }\n";
    for (const fqbn of ["esp32:esp32:m5stack_atoms3:CDCOnBoot=cdc,PartitionScheme=default_8MB", "esp32:esp32:esp32"]) {
      const job = await (await w.call("/compile", { body: { fqbn, sketchName: "blink", files: [{ name: "blink.ino", content: ino }] } })).json();
      console.log(`esp32 ${fqbn} · ${job.isolation} · ${job.ms}ms · 미리 만든 코어 ${health.cachedCores}개 · ${job.files.map((f: { name: string; base64: string }) => `${f.name} ${Buffer.from(f.base64, "base64").length}`).join(", ")}`);
      expect(job.ok, job.log).toBe(true);
      for (const name of ["blink.ino.bin", "blink.ino.bootloader.bin", "blink.ino.partitions.bin", "boot_app0.bin"]) expect(job.files.map((f: { name: string }) => f.name)).toContain(name);
    }
    expect(await readdir(work)).toEqual([]);
  }, 900_000);
});
