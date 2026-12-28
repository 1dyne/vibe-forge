import { createHash, timingSafeEqual } from "node:crypto";
import http from "node:http";
import { availableParallelism } from "node:os";
import type { IncomingMessage, ServerResponse } from "node:http";
import { compileLimits, compilerErrorLines, probeSandbox, requestProblem, runSandboxed, type RunRequest, type RunResult, type SandboxStatus } from "./sandbox.ts";

// 달그락 컴파일 워커: 펌웨어 컴파일만 하는 작은 HTTP 서버.
//
// 이 컨테이너에는 달그락의 비밀값(API 열쇠, 세션 비밀, DB 주소)이 하나도 없다. 가진 것은 웹 서버와 나누는
// 호출용 토큰 하나뿐이다(COMPILE_WORKER_TOKEN). 그래서 컴파일하는 코드가 가두기를 뚫어도 가져갈 것은
// 같은 시각에 도는 다른 사람의 코드뿐이고, 그것도 일마다 다른 폴더·다른 계정으로 줄인다(sandbox.ts).
//
//   GET  /health   토큰 없이: { ok: true } 만(살아 있는지). 토큰과 함께: 가두는 수준·네트워크·코어·줄 상태
//   POST /compile  토큰 필요. { fqbn, sketchName, files: [{ name, content }] }
//                  → 200 { ok, log, errors, files: [{ name, base64 }], timedOut, isolation, network, ms, waitedMs }
//                  → 401 토큰 틀림 · 400/413/422 받을 수 없는 묶음 · 503 + Retry-After 줄이 가득 참(error: "busy")
//
// 공개 인터넷에 내놓지 않는다. Railway 사설 망(<서비스 이름>.railway.internal)으로만 부른다. docs/OPERATIONS.md

export type WorkerConfig = {
  token: string;
  /** 한 번에 도는 컴파일 수 */
  concurrency: number;
  /** 줄 설 수 있는 수. 넘으면 503 */
  queueMax: number;
  /** 줄에서 기다릴 수 있는 시간. 넘으면 503 */
  queueWaitMs: number;
  /** 받는 글(JSON)의 크기 상한 */
  maxBodyBytes: number;
  /** 소스 전체 크기 상한 */
  maxSourceBytes: number;
  maxFiles: number;
  /** 혼자 돌 때 컴파일 하나가 띄우는 컴파일러 수. 비우면 늘 CODE_COMPILE_JOBS만큼 */
  soloJobs?: number;
  /** 테스트용: 컴파일러와 상태 시험을 바꿔 끼운다 */
  runner?: (request: RunRequest) => Promise<RunResult>;
  probe?: () => Promise<SandboxStatus>;
};

const int = (name: string, fallback: number, min = 1) => { const raw = process.env[name]; const value = raw === undefined || raw.trim() === "" ? fallback : Number(raw); return Number.isFinite(value) && value >= min ? Math.floor(value) : fallback; };

// 알파 테스트(몇 명에서 스무 명 안팎이 함께 씀)에 맞춘 기본값. 이유는 docs/CODE-WORKSPACE.md 5장.
export function configFromEnv(): WorkerConfig {
  return {
    token: (process.env.COMPILE_WORKER_TOKEN ?? "").trim(),
    concurrency: int("COMPILE_WORKER_CONCURRENCY", 2),
    queueMax: int("COMPILE_WORKER_QUEUE", 8, 0),
    queueWaitMs: int("COMPILE_WORKER_QUEUE_WAIT_SECONDS", 90) * 1000,
    maxBodyBytes: int("COMPILE_WORKER_MAX_BODY_KB", 1500) * 1024,
    maxSourceBytes: int("COMPILE_WORKER_MAX_SOURCE_KB", 600) * 1024,
    maxFiles: int("COMPILE_WORKER_MAX_FILES", 200),
    // 코어는 미리 만들어 두지만 라이브러리(WiFi 등)와 스케치는 일마다 새로 컴파일한다. ESP32에서는 그것이 몇 분이라,
    // 함께 도는 일이 없으면 CPU를 넷까지 다 쓴다. 운영자가 CODE_COMPILE_JOBS를 정했으면 그 값을 지킨다
    ...(process.env.CODE_COMPILE_JOBS ? {} : { soloJobs: Math.max(2, Math.min(4, availableParallelism())) })
  };
}

const digest = (text: string) => createHash("sha256").update(text).digest();
/** 토큰을 걸린 시간으로 짐작하지 못하게 비교한다(길이가 달라도 같은 시간) */
export function tokenMatches(given: string, expected: string): boolean { return expected.length > 0 && timingSafeEqual(digest(given), digest(expected)); }

type Waiter = { start: (slot: number) => void; timer: NodeJS.Timeout };

export function createWorker(config: WorkerConfig) {
  const run = config.runner ?? runSandboxed;
  const probe = config.probe ?? (() => probeSandbox());
  const startedAt = Date.now();
  const free: number[] = Array.from({ length: config.concurrency }, (_, i) => i).reverse();
  const queue: Waiter[] = [];
  const counts = { done: 0, failed: 0, busy: 0, unauthorized: 0 };
  let active = 0;

  /** uid 수준에서는 컴파일 전용 계정 수만큼만 동시에 돌린다(계정 하나를 두 일이 함께 쓰지 않게) */
  const slotLimit = (status: SandboxStatus) => (status.isolation === "uid" && (status.jobUsers ?? 0) > 0 ? Math.min(config.concurrency, status.jobUsers!) : config.concurrency);

  function release(slot: number) {
    active -= 1;
    free.push(slot);
    const next = queue.shift();
    if (next) { clearTimeout(next.timer); next.start(take()); }
  }
  function take(): number { active += 1; return free.pop()!; }

  /** 자리를 얻는다. 줄이 가득 찼거나 너무 오래 기다리면 null */
  function acquire(limit: number, onCancel: (cancel: () => void) => void): Promise<number | null> {
    if (active < limit && free.length) return Promise.resolve(take());
    if (queue.length >= config.queueMax) return Promise.resolve(null);
    return new Promise((resolve) => {
      const waiter: Waiter = { start: (slot) => resolve(slot), timer: setTimeout(() => leave(), config.queueWaitMs) };
      const leave = () => { const at = queue.indexOf(waiter); if (at >= 0) { queue.splice(at, 1); clearTimeout(waiter.timer); resolve(null); } };
      queue.push(waiter);
      onCancel(leave);
    });
  }

  const send = (response: ServerResponse, status: number, body: unknown, headers: Record<string, string> = {}) => {
    if (response.writableEnded) return;
    const text = JSON.stringify(body);
    response.writeHead(status, { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "content-length": String(Buffer.byteLength(text)), ...headers });
    response.end(text);
  };

  const authorized = (request: IncomingMessage) => { const header = request.headers.authorization ?? ""; return header.startsWith("Bearer ") && tokenMatches(header.slice(7).trim(), config.token); };

  function readBody(request: IncomingMessage): Promise<string | "too_large" | null> {
    return new Promise((resolve) => {
      const chunks: Buffer[] = [];
      let size = 0;
      let over = false;
      request.on("data", (chunk: Buffer) => { size += chunk.length; if (size > config.maxBodyBytes) over = true; else chunks.push(chunk); });
      request.on("end", () => resolve(over ? "too_large" : Buffer.concat(chunks).toString("utf8")));
      request.on("error", () => resolve(null));
    });
  }

  async function health(request: IncomingMessage, response: ServerResponse) {
    // 토큰이 없으면 살아 있다는 것만 알려 준다(배포 도구의 상태 확인용). 안쪽 사정은 토큰이 있어야 본다
    if (!authorized(request)) return send(response, 200, { ok: true, service: "dalgrak-compile-worker" });
    const status = await probe();
    const limits = compileLimits();
    send(response, 200, {
      ok: true, service: "dalgrak-compile-worker", available: status.available, reason: status.reason, isolation: status.isolation, network: status.network,
      cores: status.cores, libraries: status.libraries, cli: status.cli, cachedCores: status.cachedCores ?? 0, jobUsers: status.jobUsers ?? 0, detail: status.detail,
      active, queued: queue.length, concurrency: slotLimit(status), queueMax: config.queueMax, queueWaitSeconds: Math.round(config.queueWaitMs / 1000),
      limits: { timeoutSeconds: Math.round(limits.timeoutMs / 1000), memoryMb: Math.round(limits.memoryBytes / 1024 / 1024), fileMb: Math.round(limits.fileBytes / 1024 / 1024), logChars: limits.logChars, jobs: limits.jobs, sourceKb: Math.round(config.maxSourceBytes / 1024) },
      counts, uptimeSeconds: Math.round((Date.now() - startedAt) / 1000)
    });
  }

  async function compile(request: IncomingMessage, response: ServerResponse) {
    if (!authorized(request)) { counts.unauthorized += 1; request.resume(); return send(response, 401, { error: "unauthorized", message: "토큰이 맞지 않아요." }, { "www-authenticate": "Bearer" }); }
    const raw = await readBody(request);
    if (raw === "too_large") return send(response, 413, { error: "too_large", message: `한 번에 보낼 수 있는 크기(${Math.round(config.maxBodyBytes / 1024)}KB)를 넘었어요.` });
    let body: { fqbn?: unknown; sketchName?: unknown; files?: unknown } | null = null;
    try { body = raw ? JSON.parse(raw) : null; } catch { body = null; }
    if (!body || typeof body !== "object") return send(response, 400, { error: "bad_request", message: "JSON 모양이 아니에요." });
    const problem = requestProblem({ fqbn: body.fqbn, sketchName: body.sketchName, files: body.files });
    if (problem) return send(response, 400, { error: "bad_request", message: problem });
    const files = (body.files as Array<{ name: string; content: string }>).map(({ name, content }) => ({ name, content }));
    if (files.length > config.maxFiles) return send(response, 413, { error: "too_large", message: `파일이 너무 많아요(상한 ${config.maxFiles}개).` });
    if (files.reduce((n, f) => n + Buffer.byteLength(f.content), 0) > config.maxSourceBytes) return send(response, 413, { error: "too_large", message: `소스가 모두 합쳐 ${Math.round(config.maxSourceBytes / 1024)}KB를 넘어요.` });
    const fqbn = body.fqbn as string, sketchName = body.sketchName as string;
    const status = await probe();
    if (!status.available) return send(response, 503, { error: "unavailable", message: status.reason ?? "지금은 컴파일할 수 없어요." }, { "retry-after": "300" });
    const core = fqbn.split(":").slice(0, 2).join(":");
    if (status.isolation !== "test" && !status.cores.includes(core)) return send(response, 422, { error: "no_core", message: `이 보드의 지원 파일(${core})이 컴파일 서버에 설치돼 있지 않아요. 설치된 것: ${status.cores.join(", ")}` });
    const queuedAt = Date.now();
    let cancel = () => {};
    const gone = () => cancel();
    response.on("close", gone);
    const slot = await acquire(slotLimit(status), (leave) => { cancel = leave; });
    response.off("close", gone);
    if (slot === null) {
      counts.busy += 1;
      // 줄 선 것이 빠지는 데 걸릴 시간을 어림해 알려 준다
      const retry = Math.min(120, Math.max(15, Math.ceil((queue.length + 1) / Math.max(1, config.concurrency)) * 20));
      return send(response, 503, { error: "busy", message: "지금은 컴파일하는 사람이 많아요. 잠시 뒤 다시 해 주세요.", active, queued: queue.length }, { "retry-after": String(retry) });
    }
    const startedAt = Date.now();
    let result: RunResult;
    const alone = active === 1 && !queue.length && config.soloJobs;
    try { result = await run({ fqbn, sketchName, files, slot, ...(alone ? { jobs: config.soloJobs } : {}) }); }
    catch (error) { result = { ok: false, log: `컴파일러를 돌리지 못했어요: ${error instanceof Error ? error.message : "알 수 없는 오류"}`, files: [], isolation: "none" }; }
    finally { release(slot); }
    if (result.ok) counts.done += 1; else counts.failed += 1;
    const limits = compileLimits();
    const log = result.log.slice(0, limits.logChars);
    // 누구의 무슨 코드인지는 남기지 않는다. 보드·걸린 시간·결과만 적는다
    console.log(JSON.stringify({ at: new Date().toISOString(), event: "compile", fqbn, ok: result.ok, timedOut: result.timedOut === true, ms: Date.now() - startedAt, waitedMs: startedAt - queuedAt, files: files.length, jobs: alone ? config.soloJobs : limits.jobs, ...(result.coreBuilt === undefined ? {} : { coreBuilt: result.coreBuilt }), isolation: result.isolation }));
    send(response, 200, {
      ok: result.ok, log, logTruncated: result.log.length >= limits.logChars, errors: result.ok ? [] : compilerErrorLines(log),
      files: result.ok ? result.files.map((f) => ({ name: f.name, base64: Buffer.from(f.data).toString("base64") })) : [],
      timedOut: result.timedOut === true, isolation: result.isolation, network: status.network, ms: Date.now() - startedAt, waitedMs: startedAt - queuedAt
    });
  }

  const server = http.createServer((request, response) => {
    const url = (request.url ?? "/").split("?")[0];
    const handle = async () => {
      if (url === "/health") return request.method === "GET" || request.method === "HEAD" ? health(request, response) : send(response, 405, { error: "method_not_allowed" }, { allow: "GET" });
      if (url === "/compile") return request.method === "POST" ? compile(request, response) : send(response, 405, { error: "method_not_allowed" }, { allow: "POST" });
      request.resume();
      send(response, 404, { error: "not_found" });
    };
    handle().catch(() => send(response, 500, { error: "internal" }));
  });
  // 컴파일이 오래 걸려도 연결을 끊지 않는다(줄 + 컴파일 시간)
  server.requestTimeout = 0;
  server.headersTimeout = 30_000;
  return { server, stats: () => ({ active, queued: queue.length, ...counts }) };
}

// ─── 직접 띄울 때 ───────────────────────────────────────────────────

async function main() {
  const config = configFromEnv();
  if (config.token.length < 32) { console.error("COMPILE_WORKER_TOKEN이 없거나 너무 짧아요(32자 이상의 무작위 글이어야 해요). 띄우지 않아요."); process.exit(1); }
  // 워커는 CPU를 여럿이 나눠 쓴다: 컴파일 하나가 띄우는 컴파일러 수를 정해 둔다(따로 정하지 않았으면 2)
  if (!process.env.CODE_COMPILE_JOBS) process.env.CODE_COMPILE_JOBS = "2";
  const status = await probeSandbox(true);
  console.log(JSON.stringify({ at: new Date().toISOString(), event: "start", available: status.available, reason: status.reason, isolation: status.isolation, network: status.network, cores: status.cores, libraries: status.libraries.length, cachedCores: status.cachedCores ?? 0, jobUsers: status.jobUsers ?? 0, concurrency: config.concurrency, queueMax: config.queueMax, detail: status.detail }));
  const { server } = createWorker(config);
  const port = int("PORT", 8080);
  // Railway 사설 망은 IPv6로 온다. "::"로 들어야 사설 주소와 IPv4 둘 다 받는다
  const host = process.env.COMPILE_WORKER_HOST?.trim() || "::";
  server.listen(port, host, () => console.log(JSON.stringify({ at: new Date().toISOString(), event: "listening", host, port })));
  const stop = () => { server.close(() => process.exit(0)); setTimeout(() => process.exit(0), 5_000).unref(); };
  process.on("SIGTERM", stop);
  process.on("SIGINT", stop);
}

if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) void main();
