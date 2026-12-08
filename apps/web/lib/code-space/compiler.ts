import { compileLimits, probeSandbox, resetSandboxProbe, runSandboxed, type CompileRunner, type Isolation, type RunRequest, type RunResult, type SandboxStatus } from "../../../../services/compile-worker/src/sandbox";

// 웹 서버가 펌웨어 컴파일을 어디에 맡기는지 정하는 자리. CODE_COMPILE로 고른다:
//
//   remote  컴파일만 하는 별도 서비스(services/compile-worker)에 맡긴다. 그 컨테이너에는 달그락의 비밀값이 없다.
//           웹 서버는 자기 컨테이너에서 컴파일러를 절대 실행하지 않는다. 운영(여러 사람이 쓰는 서버)에서 쓰는 길.
//           CODE_COMPILE_URL(사설 주소), CODE_COMPILE_TOKEN(워커와 나누는 호출용 토큰)이 필요하다.
//   auto    (기본) 이 컨테이너에 툴체인과 가둘 방법이 있으면 여기서 컴파일한다. 개발·혼자 쓰는 서버용.
//   off     서버 컴파일을 끈다.
//
// 가둬서 돌리는 로직(이름공간·사용자 바꾸기·환경 변수 비움·상한)은 워커와 함께 쓴다: services/compile-worker/src/sandbox.ts
// 자세한 조사와 Railway에서의 사정은 docs/CODE-WORKSPACE.md.

export { compileLimits, sandboxCommand, toolchainDir } from "../../../../services/compile-worker/src/sandbox";
export type { CompileRunner, Isolation, RunRequest, RunResult };

export type CompileMode = "remote" | "auto" | "off";
export function compileMode(): CompileMode { const raw = (process.env.CODE_COMPILE ?? "auto").trim().toLowerCase(); return raw === "off" ? "off" : raw === "remote" ? "remote" : "auto"; }

export type CompilerStatus = SandboxStatus & {
  /** 어디서 컴파일하는가 */
  mode: CompileMode | "test";
};

// ─── 가짜 컴파일러 자리 (테스트) ────────────────────────────────────

const runnerKey = Symbol.for("dalgeurak.compileRunner");
export function setCompileRunner(runner: CompileRunner | null) { (globalThis as Record<symbol, unknown>)[runnerKey] = runner; resetSandboxProbe(); remoteCache = null; }
const injected = () => (globalThis as Record<symbol, unknown>)[runnerKey] as CompileRunner | null | undefined;

// ─── 컴파일 서버(remote) ────────────────────────────────────────────

export const BUSY_TEXT = "지금은 컴파일 서버가 바빠요. 여러 사람이 함께 쓰는 자리라 앞선 컴파일이 많으면 잠시 받지 않아요. 1분쯤 뒤에 다시 해 주세요. 이번 것은 컴파일 횟수에 넣지 않았어요.";
export const DOWN_TEXT = "지금은 컴파일 서버가 꺼져 있어요.";

type RemoteConfig = { url: string; token: string } | { problem: string };
function remoteConfig(): RemoteConfig {
  const raw = (process.env.CODE_COMPILE_URL ?? "").trim().replace(/\/+$/, "");
  const token = (process.env.CODE_COMPILE_TOKEN ?? "").trim();
  if (!raw) return { problem: "CODE_COMPILE_URL이 비어 있어요." };
  if (!token) return { problem: "CODE_COMPILE_TOKEN이 비어 있어요." };
  let url: URL;
  try { url = new URL(raw); } catch { return { problem: "CODE_COMPILE_URL이 주소 모양이 아니에요." }; }
  if (url.protocol !== "http:" && url.protocol !== "https:") return { problem: "CODE_COMPILE_URL은 http:// 또는 https:// 로 시작해야 해요." };
  return { url: raw, token };
}

const remoteTimeoutMs = () => { const raw = Number(process.env.CODE_COMPILE_REMOTE_TIMEOUT_SECONDS); return (Number.isFinite(raw) && raw > 0 ? Math.floor(raw) : 290) * 1000; };

/** 워커의 /health가 돌려주는 것(토큰이 맞을 때) */
type WorkerHealth = { ok?: boolean; available?: boolean; reason?: string | null; isolation?: string | null; network?: string | null; cores?: string[]; libraries?: string[]; cli?: string | null; detail?: string[]; active?: number; queued?: number; concurrency?: number; queueMax?: number; cachedCores?: number };

let remoteCache: { at: number; status: CompilerStatus } | null = null;
const strings = (value: unknown, max: number) => (Array.isArray(value) ? value.filter((v): v is string => typeof v === "string").slice(0, max).map((v) => v.slice(0, 200)) : []);

async function probeRemote(force: boolean): Promise<CompilerStatus> {
  if (!force && remoteCache && Date.now() - remoteCache.at < 15_000) return remoteCache.status;
  const detail: string[] = ["컴파일하는 곳: 컴파일 서버(CODE_COMPILE=remote). 이 웹 서버에서는 컴파일러를 실행하지 않아요."];
  const off = (reason: string): CompilerStatus => ({ mode: "remote", available: false, reason, isolation: null, network: null, cores: [], libraries: [], cli: null, detail });
  const save = (status: CompilerStatus) => { remoteCache = { at: Date.now(), status }; return status; };
  const config = remoteConfig();
  if ("problem" in config) { detail.push(`컴파일 서버 설정: ${config.problem}`); return save(off("지금은 컴파일 서버를 쓸 수 없어요.")); }
  const host = new URL(config.url).hostname;
  detail.push(`컴파일 서버 주소: ${host}${/\.railway\.internal$|^localhost$|^127\.0\.0\.1$|^\[?::1\]?$/.test(host) ? " (사설 망)" : " (사설 망 주소가 아니에요. 공개 주소로 부르면 토큰과 코드가 바깥 길을 지나요)"}`);
  let health: WorkerHealth;
  try {
    const response = await fetch(`${config.url}/health`, { headers: { authorization: `Bearer ${config.token}` }, signal: AbortSignal.timeout(4_000), cache: "no-store" });
    if (response.status === 401) { detail.push("컴파일 서버 상태: 토큰이 맞지 않아요(401). 두 서비스의 토큰 변수가 같은 값인지 봐 주세요."); return save(off("지금은 컴파일 서버를 쓸 수 없어요.")); }
    if (!response.ok) { detail.push(`컴파일 서버 상태: 답이 이상해요(${response.status}).`); return save(off(DOWN_TEXT)); }
    health = (await response.json()) as WorkerHealth;
  } catch (error) {
    detail.push(`컴파일 서버 상태: 닿지 않아요(${error instanceof Error ? error.name : "오류"}). 서비스가 떠 있는지, 주소와 포트가 맞는지 봐 주세요.`);
    return save(off(DOWN_TEXT));
  }
  if (typeof health.available !== "boolean") { detail.push("컴파일 서버 상태: 토큰이 없을 때의 짧은 답만 왔어요. 토큰 변수를 봐 주세요."); return save(off("지금은 컴파일 서버를 쓸 수 없어요.")); }
  const isolation = health.isolation === "namespace" || health.isolation === "uid" || health.isolation === "none" ? health.isolation : null;
  const network = health.network === "blocked" || health.network === "open" ? health.network : null;
  detail.push(
    `컴파일 서버 상태: 켜져 있음 · ${health.available ? "컴파일할 수 있음" : `컴파일할 수 없음(${String(health.reason ?? "이유 모름").slice(0, 200)})`}`,
    `컴파일 서버가 가두는 수준: ${isolation ?? "없음"} · 컴파일 중 네트워크: ${network === "blocked" ? "막힘" : network === "open" ? "막지 못함" : "모름"}`,
    `지금 도는 컴파일 ${Number(health.active ?? 0)}개(동시 상한 ${Number(health.concurrency ?? 0)}) · 줄 선 것 ${Number(health.queued ?? 0)}개(상한 ${Number(health.queueMax ?? 0)})`,
    ...strings(health.detail, 12).map((line) => `컴파일 서버: ${line}`)
  );
  const cores = strings(health.cores, 40), libraries = strings(health.libraries, 200);
  if (!health.available || !isolation) return save({ ...off(typeof health.reason === "string" && health.reason ? `컴파일 서버가 지금은 컴파일하지 못해요. ${health.reason.slice(0, 200)}` : DOWN_TEXT), cores, libraries });
  return save({ mode: "remote", available: true, reason: null, isolation, network, cores, libraries, cli: typeof health.cli === "string" ? health.cli : null, detail });
}

type WorkerCompile = { ok?: boolean; log?: string; timedOut?: boolean; isolation?: string; files?: Array<{ name?: string; base64?: string }>; error?: string; message?: string };

/** 컴파일 서버에 맡긴다. 서버가 바쁘면(503) 'busy', 닿지 않거나 답이 이상하면 'down'으로 돌려준다 */
const remoteRunner: CompileRunner = async (request) => {
  const config = remoteConfig();
  const down = (log: string): RunResult => { remoteCache = null; return { ok: false, log, files: [], isolation: "none", unavailable: "down" }; };
  if ("problem" in config) return down(DOWN_TEXT);
  request.onStatus?.("컴파일 서버에 맡겼어요. 앞선 컴파일이 있으면 차례를 기다려요.");
  let response: Response;
  try {
    response = await fetch(`${config.url}/compile`, {
      method: "POST", cache: "no-store", signal: AbortSignal.timeout(remoteTimeoutMs()),
      headers: { authorization: `Bearer ${config.token}`, "content-type": "application/json" },
      body: JSON.stringify({ fqbn: request.fqbn, sketchName: request.sketchName, files: request.files })
    });
  } catch { return down(DOWN_TEXT); }
  const body = (await response.json().catch(() => null)) as WorkerCompile | null;
  if (response.status === 503) {
    if (body?.error === "busy") return { ok: false, log: BUSY_TEXT, files: [], isolation: "none", unavailable: "busy" };
    return down(DOWN_TEXT);
  }
  if (response.status === 400 || response.status === 413 || response.status === 422) return { ok: false, log: `error: ${String(body?.message ?? "컴파일 서버가 이 묶음을 받지 않았어요.").slice(0, 400)}`, files: [], isolation: "none" };
  if (!response.ok || !body || typeof body.ok !== "boolean") return down(DOWN_TEXT);
  const isolation: Isolation = body.isolation === "namespace" || body.isolation === "uid" ? body.isolation : "none";
  const files = (Array.isArray(body.files) ? body.files : []).filter((f): f is { name: string; base64: string } => typeof f?.name === "string" && typeof f?.base64 === "string").slice(0, 20).map((f) => ({ name: f.name, data: new Uint8Array(Buffer.from(f.base64, "base64")) }));
  return { ok: body.ok && files.length > 0, log: String(body.log ?? "").slice(0, compileLimits().logChars), files, timedOut: body.timedOut === true, isolation };
};

// ─── 무엇이 되는지 ──────────────────────────────────────────────────

export async function probeCompiler(force = false): Promise<CompilerStatus> {
  if (injected()) return { mode: "test", available: true, reason: null, isolation: "test", network: null, cores: ["test"], libraries: [], cli: "test", detail: ["가짜 컴파일러(테스트)"] };
  const mode = compileMode();
  if (mode === "off") return { mode, available: false, reason: "운영자가 서버 컴파일을 꺼 두었어요.", isolation: null, network: null, cores: [], libraries: [], cli: null, detail: ["CODE_COMPILE=off"] };
  // remote면 여기서 끝난다: 이 컨테이너의 arduino-cli·unshare·setpriv를 시험 삼아서도 실행하지 않는다
  if (mode === "remote") return probeRemote(force);
  return { mode, ...(await probeSandbox(force)) };
}

export function compileRunner(): CompileRunner {
  const fake = injected();
  if (fake) return fake;
  const mode = compileMode();
  if (mode === "remote") return remoteRunner;
  if (mode === "off") return async () => ({ ok: false, log: "운영자가 서버 컴파일을 꺼 두었어요.", files: [], isolation: "none", unavailable: "down" });
  return (request: RunRequest) => runSandboxed(request);
}
