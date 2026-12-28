import { pressBuildStart } from "./build-gate";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as register } from "../apps/web/app/api/oauth/register/route";
import { POST as authorize } from "../apps/web/app/api/oauth/authorize/route";
import { POST as token } from "../apps/web/app/api/oauth/token/route";
import { POST as mcp } from "../apps/web/app/api/mcp/route";
import { POST as poll } from "../apps/web/app/api/helper/poll/route";
import { POST as compile } from "../apps/web/app/api/helper/compile/route";
import { POST as next } from "../apps/web/app/api/helper/compile/next/route";
import { GET as readCompile, POST as reportCompile } from "../apps/web/app/api/helper/compile/[id]/route";
import { GET as binary } from "../apps/web/app/api/helper/compile/[id]/binary/route";
import { POST as firmwarePost } from "../apps/web/app/api/projects/[id]/firmware/route";
import { GET as helperStatusGet } from "../apps/web/app/api/helper/status/route";
import { resetCompileCounters } from "../apps/web/lib/code-space/compile";
import { BUSY_TEXT, probeCompiler, setCompileRunner, type RunRequest, type RunResult } from "../apps/web/lib/code-space/compiler";
import { resetHelperRelay } from "../apps/web/lib/helper-relay";
import { resetCompileRelay } from "../apps/web/lib/firmware-flash";
import { userSessionValue } from "../apps/web/lib/session";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { createUser } from "../apps/web/lib/users";

// 화면 → 서버 → 연결 앱(컴파일) → 서버 → 화면(바이너리 한 번) → 올린 기록.
// 연결 앱과 arduino-cli 자리는 테스트가 대신 선다. 실물 보드와 실제 컴파일은 여기서 확인하지 않는다.
const ORIGIN = "https://forge.example";
const CALLBACK = "http://127.0.0.1:1466/callback";
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-firmware-test-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-firmware-routes-0123456789");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); resetCompileRelay(); resetCompileCounters(); });
afterEach(() => { setCompileRunner(null); for (const name of ["CODE_COMPILE", "CODE_COMPILE_PER_HOUR", "CODE_COMPILE_TOOLCHAIN_DIR"]) vi.stubEnv(name, ""); });

const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });
const get = (url: string, headers: Record<string, string>) => new NextRequest(`${ORIGIN}${url}`, { headers });
const cookie = (linkToken: string) => ({ cookie: `dalgeurak_session=${userSessionValue(linkToken)}` });
const bearer = (access: string) => ({ authorization: `Bearer ${access}` });
const params = (id: string) => ({ params: Promise.resolve({ id }) });

async function samPerson(name: string) {
  const { token: linkToken } = await createUser(name, false);
  const client = await (await register(post("/api/oauth/register", { client_name: "달그락 도우미", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }))).json();
  const verifier = randomBytes(32).toString("base64url");
  const allowed = await (await authorize(post("/api/oauth/authorize", { client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }, cookie(linkToken)))).json();
  const code = new URL(allowed.redirect).searchParams.get("code")!;
  const tokens = await (await token(new NextRequest(`${ORIGIN}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code, redirect_uri: CALLBACK, code_verifier: verifier }).toString() }))).json();
  const access = tokens.access_token as string;
  let n = 0;
  const tool = async (tname: string, args: Record<string, unknown>) => (await (await mcp(post("/api/mcp", { jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name: tname, arguments: args } }, bearer(access)))).json()).result;
  // 사만다 저울 시드(ATOMS3 Lite = ESP32-S3)를 그대로 넣는다
  const seed = JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, unknown> }> };
  let projectId = "";
  for (const call of seed.calls) {
    const result = await tool(call.tool, JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", projectId)));
    expect(result.isError, `${call.tool}: ${result.content?.[0]?.text}`).toBeFalsy();
    if (call.tool === "create_project") projectId = result.structuredContent.id;
    // 사람이 아이디어 정리를 보고 '설계 받기'를 누른다 (그 전에는 설계 도구가 거절된다)
    if (call.tool === "set_project_scope") expect((await pressBuildStart(linkToken, projectId)).status).toBe(200);
  }
  return { linkToken, access, projectId, tool };
}

describe("펌웨어 컴파일 경로", () => {
  it("연결 앱이 꺼져 있으면 컴파일을 맡길 수 없다", async () => {
    const a = await samPerson("가");
    const r = await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)));
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe("offline");
  });

  it("화면 → 연결 앱 → 화면으로 바이너리가 한 번만 가고, 올린 기록이 버전과 함께 남는다", async () => {
    const a = await samPerson("나");
    await poll(post("/api/helper/poll", { wait: false }, bearer(a.access))); // 연결 앱이 켜졌다
    const sent = await (await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)))).json();
    expect(sent).toMatchObject({ board: "M5Stack ATOMS3 Lite", by: "helper" });
    expect(sent.files.some((f: string) => f.endsWith(".ino"))).toBe(true);

    const { job } = await (await next(post("/api/helper/compile/next", { wait: false }, bearer(a.access)))).json();
    expect(job).toMatchObject({ id: sent.jobId, fqbn: expect.stringContaining("m5stack_atoms3"), chip: "esp32s3", layout: { bootloader: 0, app: 0x10000 } });
    expect(job.files[0].content.length).toBeGreaterThan(10);

    await reportCompile(post(`/api/helper/compile/${job.id}`, { status: ["보드 지원 파일을 설치하고 있어요"] }, bearer(a.access)), params(job.id));
    const mid = await (await readCompile(get(`/api/helper/compile/${job.id}?from=0&wait=0`, cookie(a.linkToken)), params(job.id))).json();
    expect(mid.events).toEqual([{ type: "status", text: "보드 지원 파일을 설치하고 있어요" }]);

    const app = Buffer.from("fake-app-image").toString("base64");
    const ok = await reportCompile(post(`/api/helper/compile/${job.id}`, { result: { ok: true, log: "Sketch uses 300000 bytes", images: [{ name: "sam.ino.bootloader.bin", offset: 0, base64: Buffer.from("boot").toString("base64") }, { name: "sam.ino.bin", offset: 0x10000, base64: app }] } }, bearer(a.access)), params(job.id));
    expect(ok.status).toBe(200);
    const done = await (await readCompile(get(`/api/helper/compile/${job.id}?from=1&wait=0`, cookie(a.linkToken)), params(job.id))).json();
    expect(done).toMatchObject({ binaryReady: true, result: { ok: true } });

    // 남은 받지 못하고, 본인은 한 번만 받는다
    const other = await samPerson("다");
    expect((await binary(get(`/api/helper/compile/${job.id}/binary`, cookie(other.linkToken)), params(job.id))).status).toBe(404);
    const bin = await (await binary(get(`/api/helper/compile/${job.id}/binary`, cookie(a.linkToken)), params(job.id))).json();
    expect(bin.images.map((i: { offset: number }) => i.offset)).toEqual([0, 0x10000]);
    expect(Buffer.from(bin.images[1].base64, "base64").toString()).toBe("fake-app-image");
    expect((await binary(get(`/api/helper/compile/${job.id}/binary`, cookie(a.linkToken)), params(job.id))).status).toBe(410);

    // 올린 기록 (화면이 보낸다)
    const sha = done.result.images[1].sha256;
    const rec = await (await firmwarePost(post(`/api/projects/${a.projectId}/firmware`, { action: "flash", method: "web", ok: true, version: "0.2.4", sha256: sha }, cookie(a.linkToken)), params(a.projectId))).json();
    expect(rec.project.firmware.flashes.at(-1)).toMatchObject({ version: "0.2.4", method: "web", by: "person", ok: true, sha256: sha, board: "M5Stack ATOMS3 Lite" });
    expect(rec.project.messages.at(-1).text).toContain("0.2.4");
    // 남의 프로젝트에는 기록할 수 없다
    expect((await firmwarePost(post(`/api/projects/${a.projectId}/firmware`, { action: "flash", method: "web", ok: true }, cookie(other.linkToken)), params(a.projectId))).status).toBe(404);
  });

  it("너무 큰 결과는 읽기 전에 돌려보낸다", async () => {
    const a = await samPerson("라");
    await poll(post("/api/helper/poll", { wait: false }, bearer(a.access)));
    const sent = await (await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)))).json();
    await next(post("/api/helper/compile/next", { wait: false }, bearer(a.access)));
    const huge = Buffer.alloc(5 * 1024 * 1024, 7).toString("base64");
    const r = await reportCompile(post(`/api/helper/compile/${sent.jobId}`, { result: { ok: true, log: "", images: [{ name: "a.bin", offset: 0x10000, base64: huge }] } }, bearer(a.access)), params(sent.jobId));
    expect(r.status).toBe(413);
  });

  it("에이전트가 펌웨어 설명을 남기면 get_project에 보이고, 고장 줄에 다음 동작이 없으면 거절한다", async () => {
    const a = await samPerson("마");
    const bad = await a.tool("set_firmware_notes", { projectId: a.projectId, summary: "무게를 재요", onBoot: ["LED가 켜져요"], serialLines: [{ pattern: "[ERR]", meaning: "오류", kind: "fault" }], normal: ["값이 나와요"], faults: [] });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toContain("next");
    const good = await a.tool("set_firmware_notes", { projectId: a.projectId, summary: "로드셀 무게를 10Hz로 재서 시리얼로 보내요.", version: "0.2.4", baud: 115200, onBoot: ["LED가 파랗게 켜져요", "1초 안에 [M] raw= 줄이 나오기 시작해요"], serialLines: [{ pattern: "[M] raw=", meaning: "로드셀 원시값이에요", kind: "normal" }, { pattern: "[ERR] hx711", meaning: "HX711과 말이 안 통해요", kind: "fault", next: "DT(G6)·SCK(G5) 선을 다시 꽂아요" }], normal: ["누르면 raw 숫자가 바뀌어요"], faults: [{ sign: "raw가 0에서 안 움직여요", meaning: "로드셀 선이 빠졌어요", next: "로드셀 네 선을 다시 꽂아요" }] });
    expect(good.isError).toBeFalsy();
    const flash = await a.tool("record_firmware_flash", { projectId: a.projectId, version: "0.2.4", ok: true });
    expect(flash.content[0].text).toContain("1번");
    const project = (await a.tool("get_project", { projectId: a.projectId })).structuredContent;
    expect(project.firmware.notes.serialLines).toHaveLength(2);
    expect(project.firmware.lastFlash).toMatchObject({ version: "0.2.4", method: "ide", by: "agent" });
  });
});

// ─── 연결 앱 없이: 서버가 컴파일한다 ─────────────────────────────────

/** 가짜 컴파일러: 소스에 BROKEN이 있으면 그 줄을 오류로, 아니면 ESP32의 네 조각을 낸다 */
function fakeCompiler(seen: RunRequest[] = [], extra?: (request: RunRequest) => RunResult | null) {
  setCompileRunner(async (request): Promise<RunResult> => {
    seen.push(request);
    const special = extra?.(request);
    if (special) return special;
    request.onStatus?.("코드를 보드가 알아듣는 형태로 바꾸고 있어요.");
    const name = `${request.sketchName}.ino`;
    const ino = request.files.find((f) => f.name === name)!;
    const line = ino.content.split("\n").findIndex((l) => l.includes("BROKEN")) + 1;
    if (line) return { ok: false, log: `${name}: In function 'void loop()':\n${name}:${line}:3: error: 'BROKEN' was not declared in this scope\nexit status 1`, files: [], isolation: "test" };
    return { ok: true, log: "Sketch uses 301234 bytes (9%)", isolation: "test", files: [{ name: `${name}.bootloader.bin`, data: new Uint8Array(1500).fill(1) }, { name: `${name}.partitions.bin`, data: new Uint8Array(300).fill(2) }, { name: "boot_app0.bin", data: new Uint8Array(200).fill(4) }, { name: `${name}.bin`, data: new Uint8Array(30_000).fill(3) }] };
  });
  return seen;
}

type Person = Awaited<ReturnType<typeof samPerson>>;
/** 화면이 하는 그대로: 만들기를 누르고, 결과가 나올 때까지 진행을 읽는다 */
async function pressCompile(a: Person) {
  const r = await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)));
  const sent = await r.json();
  if (!r.ok) return { status: r.status, sent, events: [] as string[], result: null };
  const events: string[] = [];
  let from = 0;
  for (let i = 0; i < 40; i++) {
    const s = await (await readCompile(get(`/api/helper/compile/${sent.jobId}?from=${from}`, cookie(a.linkToken)), params(sent.jobId))).json();
    from = s.next;
    events.push(...s.events.map((e: { text: string }) => e.text));
    if (s.result) return { status: r.status, sent, events, result: s.result, binaryReady: s.binaryReady as boolean };
  }
  throw new Error("컴파일이 끝나지 않았어요");
}

describe("연결 앱 없이 서버가 컴파일하는 길", () => {
  it("연결 앱이 꺼져 있어도 펌웨어 만들기가 되고, 화면은 같은 주소로 네 조각을 주소와 함께 한 번 받는다", async () => {
    const seen = fakeCompiler();
    const a = await samPerson("서버1");
    // 화면이 길을 고를 때 보는 것: 연결 앱은 꺼져 있고 서버가 컴파일해 줄 수 있다
    const status = await (await helperStatusGet(get("/api/helper/status", cookie(a.linkToken)))).json();
    expect(status).toMatchObject({ online: false, serverCompile: { available: true } });

    const done = await pressCompile(a);
    expect(done.status).toBe(200);
    expect(done.sent).toMatchObject({ board: "M5Stack ATOMS3 Lite", by: "server" });
    expect(done.sent.files.some((f: string) => f.endsWith(".ino"))).toBe(true);
    expect(done.result).toMatchObject({ ok: true, problems: [] });
    expect(done.binaryReady).toBe(true);
    // 컴파일러에게 간 것은 보드 이름과 스케치 파일뿐이다
    expect(seen).toHaveLength(1);
    expect(seen[0].fqbn).toBe("esp32:esp32:m5stack_atoms3:CDCOnBoot=cdc,PartitionScheme=default_8MB");
    expect(seen[0].files.every((f) => /^[A-Za-z0-9_.-]+$/.test(f.name))).toBe(true);
    // 연결 앱이 올렸을 때와 같은 배치(ESP32-S3): 부트로더 0, 파티션 0x8000, boot_app0 0xe000, 앱 0x10000
    const bin = await (await binary(get(`/api/helper/compile/${done.sent.jobId}/binary`, cookie(a.linkToken)), params(done.sent.jobId))).json();
    expect(bin.images.map((i: { name: string; offset: number }) => [i.name, i.offset])).toEqual([["bootloader.bin", 0], ["partitions.bin", 0x8000], ["boot_app0.bin", 0xe000], ["app.bin", 0x10000]]);
    expect(Buffer.from(bin.images[3].base64, "base64").length).toBe(30_000);
    expect((await binary(get(`/api/helper/compile/${done.sent.jobId}/binary`, cookie(a.linkToken)), params(done.sent.jobId))).status).toBe(410);
    // 남은 받지 못한다
    const other = await samPerson("서버1남");
    expect((await readCompile(get(`/api/helper/compile/${done.sent.jobId}?from=0&wait=0`, cookie(other.linkToken)), params(done.sent.jobId))).status).toBe(404);
  });

  it("연결 앱이 켜져 있으면 예전 그대로 연결 앱에게 간다(서버는 컴파일하지 않는다)", async () => {
    const seen = fakeCompiler();
    const a = await samPerson("서버2");
    await poll(post("/api/helper/poll", { wait: false }, bearer(a.access)));
    const sent = await (await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)))).json();
    expect(sent.by).toBe("helper");
    const { job } = await (await next(post("/api/helper/compile/next", { wait: false }, bearer(a.access)))).json();
    expect(job.id).toBe(sent.jobId);
    expect(seen).toHaveLength(0);
  });

  it("연결 앱의 도구가 멈추면 같은 화면에서 서버가 이어받고, 그 뒤로는 서버가 먼저 한다", async () => {
    const seen = fakeCompiler();
    const a = await samPerson("서버2나"); await poll(post("/api/helper/poll", { wait: false }, bearer(a.access)));
    const sent = await (await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)))).json(); expect(sent.by).toBe("helper");
    const { job } = await (await next(post("/api/helper/compile/next", { wait: false }, bearer(a.access)))).json();
    const report = (result: Record<string, unknown>) => reportCompile(post(`/api/helper/compile/${job.id}`, { result }, bearer(a.access)), params(job.id));
    expect((await report({ ok: false, log: "error: 결과 파일을 만들지 못해요(Invalid argument)", images: [] })).status).toBe(200);
    expect((await report({ ok: false, log: "error: 늦게 온 같은 보고", images: [] })).status).toBe(200); // 이미 서버의 일이다
    let last; for (let i = 0; i < 40; i++) { last = await (await readCompile(get(`/api/helper/compile/${job.id}?from=0&wait=0`, cookie(a.linkToken)), params(job.id))).json(); if (last.result) break; await new Promise((r) => setTimeout(r, 25)); }
    expect(last.result).toMatchObject({ ok: true }); expect(last.binaryReady).toBe(true); expect(seen).toHaveLength(1);
    expect(last.events.map((e: { text: string }) => e.text).join()).toContain("서버가 이어서");
    expect((await (await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)))).json()).by).toBe("server");
  });
  it("연결 앱이 켜져 있어도 달그락이 쓴 코드가 있으면 서버가 그 최신 코드로 만든다", async () => {
    const seen = fakeCompiler();
    const a = await samPerson("서버2다"); await poll(post("/api/helper/poll", { wait: false }, bearer(a.access)));
    const main = (await a.tool("code_list", { projectId: a.projectId })).structuredContent.firmware.main as string; await a.tool("code_read", { projectId: a.projectId, path: main });
    await a.tool("code_write", { projectId: a.projectId, path: main, content: "// NEWEST\nvoid setup() {}\nvoid loop() {}\n", note: "테스트" });
    const sent = await (await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)))).json(); expect(sent.by).toBe("server");
    expect((await (await next(post("/api/helper/compile/next", { wait: false }, bearer(a.access)))).json()).job).toBeNull();
    for (let i = 0; i < 40 && !seen.length; i++) await new Promise((r) => setTimeout(r, 25));
    expect(seen[0].files.map((f) => f.content).join()).toContain("NEWEST");
  });

  it("코드 작업 공간이 있으면 거기 있는 최신 코드를 컴파일하고, 오류는 파일·줄·쉬운 말·할 일과 함께 온다. 원래 글도 남는다", async () => {
    const seen = fakeCompiler();
    const a = await samPerson("서버3");
    const list = await a.tool("code_list", { projectId: a.projectId });
    expect(list.isError, list.content?.[0]?.text).toBeFalsy();
    const main = list.structuredContent.firmware.main as string;
    const read = await a.tool("code_read", { projectId: a.projectId, path: main });
    expect(read.isError, read.content?.[0]?.text).toBeFalsy();
    const wrote = await a.tool("code_write", { projectId: a.projectId, path: main, content: "void setup() {}\nvoid loop() {\n  BROKEN;\n}\n", note: "테스트" });
    expect(wrote.isError, wrote.content?.[0]?.text).toBeFalsy();
    const done = await pressCompile(a);
    expect(done.sent.by).toBe("server");
    expect(seen[0].files.find((f) => f.name.endsWith(".ino"))!.content).toContain("BROKEN");
    expect(done.result.ok).toBe(false);
    expect(done.result.problems[0]).toMatchObject({ file: expect.stringMatching(/\.ino$/), line: 3 });
    expect(done.result.problems[0].plain).toContain("BROKEN");
    expect(done.result.problems[0].next.length).toBeGreaterThan(5);
    expect(done.result.log).toContain("was not declared in this scope");
    expect(done.binaryReady).toBe(false);
  });

  it("서버 컴파일을 꺼 두면(CODE_COMPILE=off) 예전처럼 연결 앱을 켜라고 안내한다", async () => {
    const a = await samPerson("서버4");
    vi.stubEnv("CODE_COMPILE", "off");
    const status = await (await helperStatusGet(get("/api/helper/status", cookie(a.linkToken)))).json();
    expect(status.serverCompile).toEqual({ available: false, cores: [] });
    const r = await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)));
    expect(r.status).toBe(409);
    expect((await r.json()).code).toBe("offline");
  });

  it("계정마다 횟수 제한이 있고, 넘으면 이유와 기다릴 시간을 말한다", async () => {
    fakeCompiler();
    vi.stubEnv("CODE_COMPILE_PER_HOUR", "2");
    const a = await samPerson("서버5");
    expect((await pressCompile(a)).result.ok).toBe(true);
    expect((await pressCompile(a)).result.ok).toBe(true);
    const third = await pressCompile(a);
    expect(third.status).toBe(429);
    expect(third.sent).toMatchObject({ code: "rate" });
    expect(third.sent.error).toContain("한 시간에 할 수 있는 컴파일 2번");
  });

  it("앞선 컴파일이 도는 동안 같은 코드를 다시 누르면 새로 만들지 않고 그 일을 이어서 본다", async () => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => { release = resolve; });
    setCompileRunner(async (request) => { await gate; return { ok: true, log: "", isolation: "test", files: [{ name: `${request.sketchName}.ino.bin`, data: new Uint8Array(10) }] }; });
    const a = await samPerson("서버6");
    const first = await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)));
    expect(first.status).toBe(200);
    const second = await compile(post("/api/helper/compile", { projectId: a.projectId }, cookie(a.linkToken)));
    expect(second.status).toBe(200);
    const { jobId } = await first.json();
    expect((await second.json()).jobId).toBe(jobId);
    release();
    const s = await (await readCompile(get(`/api/helper/compile/${jobId}?from=0`, cookie(a.linkToken)), params(jobId))).json();
    expect(s.result?.ok ?? (await (await readCompile(get(`/api/helper/compile/${jobId}?from=${s.next}`, cookie(a.linkToken)), params(jobId))).json()).result.ok).toBe(true);
  });

  it("컴파일 서버가 바쁘거나 시간 상한을 넘으면 코드 탓으로 말하지 않고, 이유와 할 일을 화면에 준다. 바쁜 것은 횟수에 넣지 않는다", async () => {
    vi.stubEnv("CODE_COMPILE_PER_HOUR", "1");
    const a = await samPerson("서버7");
    fakeCompiler([], () => ({ ok: false, log: BUSY_TEXT, files: [], isolation: "none", unavailable: "busy" }));
    const busy = await pressCompile(a);
    expect(busy.result).toMatchObject({ ok: false, problems: [{ plain: BUSY_TEXT, file: null }] });
    // 횟수에 넣지 않았으므로(한 시간 1번) 다시 누를 수 있다
    fakeCompiler([], () => ({ ok: false, log: "Compiling sketch...\n시간 상한(180초)을 넘어 멈췄어요.", files: [], isolation: "test", timedOut: true }));
    const slow = await pressCompile(a);
    expect(slow.status).toBe(200);
    expect(slow.result.ok).toBe(false);
    expect(slow.result.problems[0].plain).toContain("시간 상한");
    expect(slow.result.problems[0].plain).not.toContain("고칠 곳");
    expect(slow.result.log).toContain("Compiling sketch");
  });
});

// 진짜 arduino-cli와 esp32 코어가 있을 때만 돈다(수 GB라 보통의 npm test에서는 건너뛴다):
//   DALGRAK_REAL_TOOLCHAIN=/opt/dalgrak-toolchain npx vitest run tests/firmware-routes.test.ts
const TOOL = process.env.DALGRAK_REAL_TOOLCHAIN ?? "";
const real = TOOL && existsSync(`${TOOL}/bin/arduino-cli`) ? describe : describe.skip;
real("연결 앱 없이, 진짜 툴체인으로: 만들기 → 진행 → 조각 받기", () => {
  it("사만다 저울(ATOMS3 Lite, ESP32-S3)의 펌웨어가 서버에서 컴파일되어 올릴 수 있는 조각으로 온다", async (context) => {
    setCompileRunner(null);
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", TOOL);
    const compiler = await probeCompiler(true);
    console.log(JSON.stringify({ available: compiler.available, isolation: compiler.isolation, network: compiler.network, cores: compiler.cores, reason: compiler.reason }));
    if (!compiler.cores.includes("esp32:esp32")) return context.skip();
    expect(compiler.available, compiler.reason ?? "").toBe(true);
    const a = await samPerson("진짜");
    const started = Date.now();
    const done = await pressCompile(a);
    console.log(`flash-card compile ${Date.now() - started}ms · ${JSON.stringify(done.sent)} · ${done.events.join(" / ")}`);
    expect(done.sent.by).toBe("server");
    expect(done.result.ok, done.result.log).toBe(true);
    const bin = await (await binary(get(`/api/helper/compile/${done.sent.jobId}/binary`, cookie(a.linkToken)), params(done.sent.jobId))).json();
    console.log(bin.images.map((i: { name: string; offset: number; base64: string }) => `${i.name}@0x${i.offset.toString(16)} ${Buffer.from(i.base64, "base64").length}B`).join(", "));
    expect(bin.images.map((i: { name: string; offset: number }) => [i.name, i.offset])).toEqual([["bootloader.bin", 0], ["partitions.bin", 0x8000], ["boot_app0.bin", 0xe000], ["app.bin", 0x10000]]);
    // ESP 이미지는 0xE9로 시작한다(부트로더와 앱), 파티션 표는 0xAA 0x50
    const head = (i: number) => [...Buffer.from(bin.images[i].base64, "base64").subarray(0, 2)];
    expect(head(0)[0]).toBe(0xe9);
    expect(head(3)[0]).toBe(0xe9);
    expect(head(1)).toEqual([0xaa, 0x50]);
  }, 600_000);

  it("고칠 곳이 있는 코드는 첫 오류가 파일·줄과 함께 오고, 원래 글 전체도 받을 수 있다", async (context) => {
    setCompileRunner(null);
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", TOOL);
    if (!(await probeCompiler(true)).cores.includes("esp32:esp32")) return context.skip();
    const a = await samPerson("진짜오류");
    const main = (await a.tool("code_list", { projectId: a.projectId })).structuredContent.firmware.main as string;
    await a.tool("code_read", { projectId: a.projectId, path: main });
    const wrote = await a.tool("code_write", { projectId: a.projectId, path: main, content: "void setup() {}\nvoid loop() {\n  notDefinedAnywhere(1);\n}\n", note: "테스트" });
    expect(wrote.isError, wrote.content?.[0]?.text).toBeFalsy();
    const done = await pressCompile(a);
    expect(done.result.ok).toBe(false);
    console.log(JSON.stringify(done.result.problems[0]));
    expect(done.result.problems[0]).toMatchObject({ file: expect.stringMatching(/\.ino$/), line: 3 });
    expect(done.result.problems[0].plain).toContain("notDefinedAnywhere");
    expect(done.result.log).toContain("error:");
    expect(done.result.log).not.toContain("dalgrak-build");
  }, 600_000);
});
