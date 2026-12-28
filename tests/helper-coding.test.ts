import { analyzeAndStart } from "./build-gate";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as register } from "../apps/web/app/api/oauth/register/route";
import { POST as authorize } from "../apps/web/app/api/oauth/authorize/route";
import { POST as token } from "../apps/web/app/api/oauth/token/route";
import { POST as mcp } from "../apps/web/app/api/mcp/route";
import { POST as chat } from "../apps/web/app/api/helper/chat/route";
import { POST as poll } from "../apps/web/app/api/helper/poll/route";
import { POST as workspace } from "../apps/web/app/api/helper/workspace/route";
import { GET as readJob, POST as reportJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { GET as listAsk, POST as helperAsk } from "../apps/web/app/api/helper/asks/route";
import { POST as answerRoute } from "../apps/web/app/api/helper/asks/[id]/route";
import { GET as statusRoute } from "../apps/web/app/api/helper/status/route";
import { GET as listRoute } from "../apps/web/app/api/projects/route";
import { ACTIVITY_LIMITS, clipActivity, stripActivityReport, workSummary } from "../apps/web/lib/helper-activity";
import { DONE_MAX_CHARS, JOB_IDLE_MS, JOB_MAX_MS, claimJob, enqueueJob, pushJobEvent, readJobEvents, resetHelperRelay, touchHelper } from "../apps/web/lib/helper-relay";
import { WORKSPACE_LIMITS, workspaceBoards, workspaceFor } from "../apps/web/lib/helper-workspace";
import type { LocalProject } from "../apps/web/lib/project-types";
import { userSessionValue } from "../apps/web/lib/session";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { createUser } from "../apps/web/lib/users";

// 연결 앱의 코드 작업을 웹이 받아 주는 쪽(docs/HELPER-CODING.md). 연결 앱 자리는 테스트가 대신 선다.
const ORIGIN = "https://forge.example";
const CALLBACK = "http://127.0.0.1:1466/callback";
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-helper-coding-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-helper-coding-0123456789");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); });
afterEach(() => { vi.useRealTimers(); });

const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });
const cookie = (linkToken: string) => ({ cookie: `dalgeurak_session=${userSessionValue(linkToken)}` });
const bearer = (access: string) => ({ authorization: `Bearer ${access}` });
const jobParams = (id: string) => ({ params: Promise.resolve({ id }) });
const tool = async (access: string, name: string, args: unknown) => (await mcp(post("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, bearer(access)))).json();

async function person(name: string) {
  const { token: linkToken } = await createUser(name, false);
  const client = await (await register(post("/api/oauth/register", { client_name: "달그락 연결 앱", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }))).json();
  const verifier = randomBytes(32).toString("base64url");
  const allowed = await (await authorize(post("/api/oauth/authorize", { client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }, cookie(linkToken)))).json();
  const code = new URL(allowed.redirect).searchParams.get("code")!;
  const tokens = await (await token(new NextRequest(`${ORIGIN}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code, redirect_uri: CALLBACK, code_verifier: verifier }).toString() }))).json();
  const created = await tool(tokens.access_token, "create_project", { idea: "화분이 마르면 알려 주는 장치", plan: { projectName: "코드 작업 화분", oneLiner: "화분 알림", reply: "좋아요", slotUpdates: [], tasks: [] } });
  return { linkToken, access: tokens.access_token as string, projectId: created.result.structuredContent.id as string };
}
const hello = (access: string, extra: Record<string, unknown> = {}) => poll(post("/api/helper/poll", { model: "claude:sonnet", version: "0.9.0", wait: false, ...extra }, bearer(access)));
const status = async (linkToken: string) => (await statusRoute(new NextRequest(`${ORIGIN}/api/helper/status`, { headers: cookie(linkToken) }))).json();
const events = async (jobId: string, linkToken: string) => (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${jobId}?from=0`, { headers: cookie(linkToken) }), jobParams(jobId))).json();
const project = async (linkToken: string, id: string) => ((await (await listRoute(new NextRequest(`${ORIGIN}/api/projects`, { headers: cookie(linkToken) }))).json()).projects as LocalProject[]).find((p) => p.id === id)!;
/** 화면에서 말을 보내고 연결 앱이 그 일을 가져간다 */
async function turn(a: { linkToken: string; access: string; projectId: string }, text = "펌웨어를 만들어 보드에 올려 줘") {
  await hello(a.access);
  const sent = await (await chat(post("/api/helper/chat", { projectId: a.projectId, text }, cookie(a.linkToken)))).json();
  const { job } = await (await hello(a.access)).json();
  expect(job.id).toBe(sent.jobId);
  return job as { id: string; features: string[] };
}
const report = (a: { access: string }, jobId: string, list: unknown[]) => reportJob(post(`/api/helper/jobs/${jobId}`, { events: list }, bearer(a.access)), jobParams(jobId));

const SPEC = { title: "화분 알림 펌웨어", goal: "흙이 마르면 알려요", whyCode: "센서 값을 읽어 판단해야 해요", pieces: [{ name: "펌웨어", kind: "firmware", purpose: "센서 읽기" }], features: [{ name: "습도 읽기", detail: "10초마다 읽어요" }], acceptance: ["마르면 LED가 켜져요"], outOfScope: [], dataInterface: { transport: "serial", format: "moisture=512" }, stack: [{ name: "Arduino", reason: "자료가 많아요" }], learningSteps: [{ step: "보드 연결", explain: "USB로 꽂아요" }], recommendedTool: "claude_code" };

describe("a. POST /api/helper/workspace", () => {
  it("연결 앱 로그인이 없으면 401, 모양이 틀리면 400, 남의 프로젝트는 404", async () => {
    const a = await person("가"); const b = await person("나");
    expect((await workspace(post("/api/helper/workspace", { projectId: a.projectId }))).status).toBe(401);
    expect((await workspace(post("/api/helper/workspace", { projectId: a.projectId }, cookie(a.linkToken)))).status).toBe(401);
    expect((await workspace(post("/api/helper/workspace", { projectId: "x" }, bearer(a.access)))).status).toBe(400);
    expect((await workspace(post("/api/helper/workspace", { projectId: a.projectId, extra: 1 }, bearer(a.access)))).status).toBe(400);
    expect((await workspace(post("/api/helper/workspace", { projectId: a.projectId }, bearer(b.access)))).status).toBe(404);
    expect((await workspace(post("/api/helper/workspace", { projectId: randomUuid() }, bearer(a.access)))).status).toBe(404);
  });

  it("write_dev_spec이 만든 파일과 보드 목록을 연결 앱이 기대하는 모양으로 준다", async () => {
    const a = await person("다");
    const empty = await (await workspace(post("/api/helper/workspace", { projectId: a.projectId }, bearer(a.access)))).json();
    expect(empty).toMatchObject({ files: [], boards: [] });
    await analyzeAndStart(a.linkToken, a.projectId, async (name, args) => (await tool(a.access, name, args)).result);
    const wrote = await tool(a.access, "write_dev_spec", { projectId: a.projectId, ...SPEC });
    expect(wrote.result?.isError ? wrote.result.content[0].text : "").toBe("");
    const body = await (await workspace(post("/api/helper/workspace", { projectId: a.projectId }, bearer(a.access)))).json();
    expect(body.files.map((f: { filename: string }) => f.filename)).toEqual(["SPEC.md", "CLAUDE.md", "AGENTS.md"]);
    for (const f of body.files) { expect(typeof f.content).toBe("string"); expect(f.content.length).toBeGreaterThan(20); expect(Object.keys(f).sort()).toEqual(["content", "filename"]); }
    expect(Array.isArray(body.boards)).toBe(true);
  });

  const base = (over: Partial<LocalProject>) => ({ id: "p", name: "시험", ownerId: "u", messages: [], workspaceFiles: [], ...over }) as unknown as LocalProject;
  const blueprint = (components: Array<{ ref: string; valueOrModel: string; catalogId?: string }>, board = "보드", platform = "arduino") => ({ blueprint: { board, components: components.map((c) => ({ type: "board", reason: "", ...c })), firmware: { platform } } }) as unknown as LocalProject["build"];

  it("보드는 보드 표에서 채우고, 모르는 값은 지어내지 않고 null로 둔다", () => {
    const boards = workspaceBoards({ build: blueprint([{ ref: "U1", valueOrModel: "ESP32", catalogId: "esp32-devkit-v1" }, { ref: "U2", valueOrModel: "NU40", catalogId: "nucode-nu40-dk" }, { ref: "R1", valueOrModel: "220Ω", catalogId: "resistor-220" }]) });
    expect(boards).toHaveLength(2);
    expect(boards[0]).toEqual({ name: "ESP32 DevKit V1", id: "esp32-devkit-v1", ref: "U1", kind: "mcu", fqbn: "esp32:esp32:esp32", core: "esp32:esp32", coreUrl: "https://espressif.github.io/arduino-esp32/package_esp32_index.json", coreVersion: "3.3.13", baud: 115200 });
    expect(boards[1]).toMatchObject({ id: "nucode-nu40-dk", ref: "U2", kind: "mcu", fqbn: null, core: null, coreUrl: null, coreVersion: null, baud: null });
    // 카드에 없는 보드: 설계도의 이름만 알리고, 리눅스 기기인지는 이름과 플랫폼으로 가른다
    expect(workspaceBoards({ build: blueprint([{ ref: "U1", valueOrModel: "Raspberry Pi 5" }], "Raspberry Pi 5", "linux") })).toEqual([{ name: "Raspberry Pi 5", id: null, ref: null, kind: "linux", fqbn: null, core: null, coreUrl: null, coreVersion: null, baud: null }]);
    expect(workspaceBoards({ build: blueprint([], "Teensy 4.1") })[0]).toMatchObject({ kind: "mcu", fqbn: null });
    expect(workspaceBoards({ build: undefined })).toEqual([]);
  });

  it("데이터 약속이 있으면 contract 파일을 함께 주고, 상한을 넘는 파일은 이유와 함께 뺀다", () => {
    const dataContract = { transport: "serial", format: "kv", baud: 115200, messages: [{ id: "m1", direction: "device_to_app", prefix: "moisture", description: "습도", fields: [{ name: "value", type: "int" }], example: "moisture=512" }], runs: [], updatedAt: "2026-12-01T00:00:00.000Z" } as unknown as LocalProject["dataContract"];
    const file = (filename: string, content: string, agent = "sw") => ({ id: filename, agent, filename, content, createdAt: "2026-12-01T00:00:00.000Z" });
    const out = workspaceFor(base({ dataContract, workspaceFiles: [file("SPEC.md", "옛 명세"), file("SPEC.md", "새 명세"), file("CLAUDE.md", "x".repeat(WORKSPACE_LIMITS.fileBytes + 1)), file("AGENTS.md", "규칙"), file("memo.md", "다른 달그락의 파일", "hw")] as LocalProject["workspaceFiles"] }));
    expect(out.files.map((f) => f.filename)).toEqual(["SPEC.md", "AGENTS.md", "contract.h", "contract.ts", "CONTRACT.md"]);
    expect(out.files[0].content).toBe("새 명세");
    expect(out.skipped).toEqual([{ filename: "CLAUDE.md", why: expect.stringContaining("상한") }]);
    expect(out.files.reduce((n, f) => n + Buffer.byteLength(f.content), 0)).toBeLessThanOrEqual(WORKSPACE_LIMITS.totalBytes);
  });
});
const randomUuid = () => "11111111-2222-4333-8444-555555555555";

const SECRET = "curl -H 'Authorization: Bearer sk-live-SECRET123' https://example.com";
const ACTIVITY = { type: "activity", commands: [{ command: "arduino-cli version", by: "ai" }, { command: SECRET, by: "ai" }], ops: [{ op: "bench_compile", ok: true, summary: "컴파일: arduino-cli compile --fqbn=esp32:esp32:esp32 firmware/esp32" }, { op: "bench_upload", ok: false, summary: "보드에 올리기 실패: 포트를 찾지 못했어요" }], denied: [{ what: "rm -rf build --token=SECRET123", why: "사용자가 허락하지 않았어요" }], files: ["firmware/esp32/esp32.ino", "firmware/esp32/config.h"], removed: ["firmware/esp32/old.ino"] };
const REPORT = `연결 앱이 한 일\n- ✓ 컴파일: arduino-cli compile\n\n실행한 명령 (작업 폴더 안에서)\n- \`arduino-cli version\`\n- \`${SECRET}\`\n\n하지 않은 것 (막았거나 허락을 받지 못했어요)\n- \`rm -rf build --token=SECRET123\` · 사용자가 허락하지 않았어요\n\n만들거나 바꾼 파일 (내 컴퓨터의 /Users/me/Dalgrak/코드 작업 화분)\n- firmware/esp32/esp32.ino\n\n지워진 파일\n- firmware/esp32/old.ino`;

describe("b. activity 사건", () => {
  it("폴 응답의 일에 features: activity가 있다", async () => {
    const a = await person("라");
    expect((await (await hello(a.access)).json()).features).toContain("activity");
    const job = await turn(a);
    expect(job.features).toEqual(expect.arrayContaining(["activity", "approval", "coding"]));
  });

  it("activity를 받아 화면에 흘려보내고, 답 끝의 글 목록은 떼어 내며, 기록에는 좁은 요약만 남긴다", async () => {
    const a = await person("마");
    const job = await turn(a);
    expect((await report(a, job.id, [{ type: "status", text: "컴파일하는 중" }, ACTIVITY, { type: "done", text: `펌웨어를 만들었어요.\n\n올리기는 실패했어요.\n\n${REPORT}` }])).status).toBe(200);
    const seen = await events(job.id, a.linkToken);
    expect(seen.finished).toBe(true);
    const activity = seen.events.find((e: { type: string }) => e.type === "activity");
    // 화면에는 그 턴 동안 명령 원문까지 보인다(메모리에만 있다)
    expect(activity.commands).toHaveLength(2);
    expect(activity.denied[0].why).toBe("사용자가 허락하지 않았어요");
    expect(seen.events.at(-1)).toEqual({ type: "done", text: "펌웨어를 만들었어요.\n\n올리기는 실패했어요." });
    const saved = (await project(a.linkToken, a.projectId)).messages.at(-1)!;
    expect(saved.text).toBe("펌웨어를 만들었어요.\n\n올리기는 실패했어요.");
    expect(saved.work).toEqual({ jobId: job.id, commandCount: 2, deniedCount: 1, ops: [{ op: "bench_compile", ok: true, summary: expect.stringContaining("컴파일") }, { op: "bench_upload", ok: false, summary: expect.stringContaining("실패") }], files: ["firmware/esp32/esp32.ino", "firmware/esp32/config.h"], fileCount: 2, removedCount: 1 });
    // 명령 원문과 '하지 않은 것'의 원문은 저장소 어디에도 없다
    const disk = await readFile(path.join(folder, "projects.json"), "utf8");
    expect(disk).not.toContain("SECRET123");
    expect(JSON.stringify(await project(a.linkToken, a.projectId))).not.toContain("SECRET123");
  });

  it("activity가 없던 턴의 답은 그대로 남는다(옛 연결 앱)", async () => {
    const a = await person("바");
    const job = await turn(a);
    await report(a, job.id, [{ type: "done", text: `했어요.\n\n${REPORT}` }]);
    const saved = (await project(a.linkToken, a.projectId)).messages.at(-1)!;
    expect(saved.text).toContain("실행한 명령");
    expect(saved.work).toBeUndefined();
  });

  it("크기 상한: 넘치는 목록과 긴 글은 거절하지 않고 잘라 담는다", async () => {
    const big = clipActivity({ commands: Array.from({ length: 300 }, (_, i) => ({ command: `echo ${i} ${"x".repeat(1000)}`, by: "ai" })), ops: Array.from({ length: 90 }, () => ({ op: "bench_compile", ok: true, summary: "s".repeat(900) })), denied: Array.from({ length: 50 }, () => ({ what: "w".repeat(900), why: "y".repeat(900) })), files: Array.from({ length: 900 }, (_, i) => `f/${i}`), removed: Array.from({ length: 900 }, (_, i) => `r/${i}`) });
    expect([big.commands.length, big.ops.length, big.denied.length, big.files.length, big.removed.length]).toEqual([ACTIVITY_LIMITS.commands, ACTIVITY_LIMITS.ops, ACTIVITY_LIMITS.denied, ACTIVITY_LIMITS.files, ACTIVITY_LIMITS.removed]);
    expect(big.commands[0].command.length).toBeLessThanOrEqual(ACTIVITY_LIMITS.commandChars);
    expect(big.denied[0].why.length).toBeLessThanOrEqual(ACTIVITY_LIMITS.whyChars);
    const summary = workSummary(big, "j");
    expect(summary.ops.length).toBe(20); expect(summary.files.length).toBe(30); expect(summary.fileCount).toBe(200);
    expect(JSON.stringify(summary)).not.toContain("echo");
    // 경로로도: 상한보다 큰 activity를 보내도 400이 아니다
    const a = await person("사");
    const job = await turn(a);
    expect((await report(a, job.id, [{ type: "activity", commands: Array.from({ length: 100 }, () => ({ command: "c".repeat(2000), by: "ai" })), ops: [], denied: [], files: [], removed: [] }])).status).toBe(200);
    const activity = (await events(job.id, a.linkToken)).events[0];
    expect(activity.commands).toHaveLength(ACTIVITY_LIMITS.commands);
    // 모양이 틀린 activity는 받지 않는다
    expect((await report(a, job.id, [{ type: "activity", commands: [{ command: 1 }] }])).status).toBe(400);
    expect((await report(a, job.id, [{ type: "activity", commands: [], secret: "x" }])).status).toBe(400);
  });

  it("글 목록 떼어 내기는 연결 앱이 붙인 끝자락만 건드린다", () => {
    expect(stripActivityReport(`답이에요.\n\n${REPORT}`)).toBe("답이에요.");
    expect(stripActivityReport("실행한 명령 (작업 폴더 안에서)\n- `ls`\n\n그래서 이렇게 됐어요.")).toBe("실행한 명령 (작업 폴더 안에서)\n- `ls`\n\n그래서 이렇게 됐어요.");
    expect(stripActivityReport("목록이 없는 답")).toBe("목록이 없는 답");
    expect(stripActivityReport(REPORT)).toBe("");
  });
});

describe("c. record_firmware_flash의 method", () => {
  it("연결 앱이 올린 것을 helper로, 사람이 말해 준 것을 ide로 적는다", async () => {
    const a = await person("아");
    const said = await tool(a.access, "record_firmware_flash", { projectId: a.projectId, version: "0.1.0", ok: true });
    expect(said.result.isError ?? false).toBe(false);
    const byHelper = await tool(a.access, "record_firmware_flash", { projectId: a.projectId, version: "0.1.1", ok: true, method: "helper", note: "arduino-cli upload" });
    expect(byHelper.result.content[0].text).toContain("연결 앱이 올림");
    // method를 보내지 않는 지금의 연결 앱: note의 첫머리로 알아본다
    await tool(a.access, "record_firmware_flash", { projectId: a.projectId, version: null, ok: false, note: "연결 앱이 이 컴퓨터에서 올렸어요 (arduino-cli upload -p /dev/ttyUSB0)" });
    const bad = await tool(a.access, "record_firmware_flash", { projectId: a.projectId, version: "1", ok: true, method: "web" });
    expect(bad.result?.isError ?? !!bad.error).toBe(true);
    const flashes = (await project(a.linkToken, a.projectId)).firmware!.flashes;
    expect(flashes.map((f) => [f.method, f.by, f.version])).toEqual([["ide", "agent", "0.1.0"], ["helper", "agent", "0.1.1"], ["helper", "agent", null]]);
    const listed = await (await mcp(post("/api/mcp", { jsonrpc: "2.0", id: 2, method: "tools/list" }, bearer(a.access)))).json();
    const described = listed.result.tools.find((t: { name: string }) => t.name === "record_firmware_flash");
    expect(described.description).toContain("연결 앱이 이 컴퓨터에서 올리고 사람이 확인 창에서 허락했을 때");
    expect(described.inputSchema.properties.method.enum).toEqual(["ide", "helper"]);
  });
});

describe("d. 긴 턴", () => {
  const start = () => { vi.useFakeTimers({ toFake: ["Date"] }); vi.setSystemTime(new Date("2026-12-07T00:00:00Z")); touchHelper("u1"); const job = enqueueJob({ userId: "u1", projectId: null, channel: "main", text: "긴 코드 작업" }); void claimJob("u1", 0); return job; };
  const forward = (ms: number) => vi.setSystemTime(Date.now() + ms);
  const read = (id: string) => readJobEvents(id, "u1", 0, 0);

  it("소식이 올 때마다 유효 시간이 늘어난다: 15분보다 긴 턴이 끊기지 않는다", async () => {
    const job = start();
    for (let minute = 10; minute <= 60; minute += 10) {
      forward(10 * 60_000);
      pushJobEvent(job.id, "u1", minute % 20 ? { type: "status", text: `${minute}분째 컴파일` } : { type: "activity", commands: [], ops: [{ op: "bench_compile", ok: true, summary: "컴파일" }], denied: [], files: [], removed: [] });
      expect((await read(job.id)).finished).toBe(false);
    }
    forward(60_000);
    pushJobEvent(job.id, "u1", { type: "done", text: "61분 만에 끝났어요" });
    const end = await read(job.id);
    expect(end.events.at(-1)).toEqual({ type: "done", text: "61분 만에 끝났어요" });
  });

  it("소식이 15분 끊기면 멈춘 것으로 보고 화면에 알린다", async () => {
    const job = start();
    pushJobEvent(job.id, "u1", { type: "status", text: "시작" });
    forward(JOB_IDLE_MS - 1000);
    expect((await read(job.id)).finished).toBe(false);
    forward(2000);
    const end = await read(job.id);
    expect(end.finished).toBe(true);
    expect(end.events.at(-1)).toMatchObject({ type: "error", code: "timeout", message: expect.stringContaining("소식이 없어") });
  });

  it("소식이 계속 와도 절대 상한(연결 앱의 60분 턴 + 여유)을 넘기지 않는다", async () => {
    expect(JOB_MAX_MS).toBeGreaterThanOrEqual(60 * 60_000);
    expect(JOB_MAX_MS).toBeLessThanOrEqual(90 * 60_000);
    const job = start();
    for (let t = 0; t < JOB_MAX_MS; t += 5 * 60_000) { forward(5 * 60_000); pushJobEvent(job.id, "u1", { type: "status", text: "아직 하는 중" }); }
    forward(60_000);
    pushJobEvent(job.id, "u1", { type: "status", text: "상한을 넘겨서도 계속" });
    const end = await read(job.id);
    expect(end.finished).toBe(true);
    expect(end.events.at(-1)).toMatchObject({ type: "error", code: "timeout", message: expect.stringContaining("나누어") });
  });

  it("화면이 마지막 소식 시각을 받는다", async () => {
    const job = start();
    forward(3 * 60_000);
    pushJobEvent(job.id, "u1", { type: "status", text: "올리는 중" });
    forward(4 * 60_000);
    const seen = await read(job.id);
    expect(seen.now - seen.lastEventAt).toBe(4 * 60_000);
  });

  it("답의 끝이 한도보다 길어도 거절하지 않고 잘라 담는다", async () => {
    const a = await person("자");
    const job = await turn(a);
    expect((await report(a, job.id, [{ type: "done", text: "가".repeat(DONE_MAX_CHARS + 5000) }])).status).toBe(200);
    const seen = await events(job.id, a.linkToken);
    expect(seen.events.at(-1).text).toHaveLength(DONE_MAX_CHARS);
    expect((await project(a.linkToken, a.projectId)).messages.at(-1)!.text).toHaveLength(DONE_MAX_CHARS);
  });
});

describe("e. 사람 확인을 기다리는 상태와 코딩 권한", () => {
  it("연결 앱이 인사에 실은 코딩 권한 상태가 화면에 간다", async () => {
    const a = await person("차");
    await hello(a.access);
    expect((await status(a.linkToken)).coding).toBeNull();
    for (const coding of ["ask", "off", "on"]) { expect((await hello(a.access, { coding })).status).toBe(200); expect((await status(a.linkToken)).coding).toBe(coding); }
    expect((await hello(a.access, { coding: "always" })).status).toBe(400);
  });

  it("허락은 로그인한 본인의 브라우저만 할 수 있다: 연결 앱의 증표(AI도 쓰는 것)로는 답하지 못한다", async () => {
    const a = await person("허"); const b = await person("락");
    const open = async () => (await (await helperAsk(post("/api/helper/asks", { open: { kind: "upload", label: "올리기", always: true } }, bearer(a.access)))).json()).id as string;
    const answer = (id: string, headers: Record<string, string>) => answerRoute(post(`/api/helper/asks/${id}`, { answer: "once" }, headers), jobParams(id));
    const id = await open();
    expect((await helperAsk(post("/api/helper/asks", { open: { kind: "upload", label: "올리기" } }, cookie(a.linkToken)))).status).toBe(401);
    expect((await answer(id, bearer(a.access))).status).toBe(401);
    expect((await answer(id, cookie(b.linkToken))).status).toBe(409);
    expect((await answer(id, { ...cookie(a.linkToken), origin: "https://evil.example" })).status).toBe(403);
    expect((await (await listAsk(new NextRequest(`${ORIGIN}/api/helper/asks`, { headers: cookie(a.linkToken) }))).json()).asks).toHaveLength(1);
    expect((await answer(id, cookie(a.linkToken))).status).toBe(200);
    expect(await (await helperAsk(post("/api/helper/asks", { wait: id }, bearer(a.access)))).json()).toEqual({ answer: "once" });
  });

  it("approval 사건이 화면으로 가고, 코딩 권한을 물은 결과는 상태로 남는다", async () => {
    const a = await person("카");
    await hello(a.access, { coding: "ask" });
    const job = await turn(a);
    expect((await report(a, job.id, [{ type: "approval", state: "waiting", kind: "coding", label: "" }])).status).toBe(200);
    expect((await status(a.linkToken)).coding).toBe("ask");
    expect((await events(job.id, a.linkToken)).events.at(-1)).toEqual({ type: "approval", state: "waiting", kind: "coding", label: "" });
    await report(a, job.id, [{ type: "approval", state: "allowed", kind: "coding", label: "" }, { type: "approval", state: "waiting", kind: "upload", label: `firmware/esp32 → /dev/ttyUSB0 ${"x".repeat(900)}` }]);
    expect((await status(a.linkToken)).coding).toBe("on");
    const last = (await events(job.id, a.linkToken)).events.at(-1);
    expect(last).toMatchObject({ type: "approval", state: "waiting", kind: "upload" });
    expect(last.label.length).toBeLessThanOrEqual(300);
    // 모르는 종류는 other로 받고, 모르는 상태는 받지 않는다
    expect((await report(a, job.id, [{ type: "approval", state: "waiting", kind: "새로운 종류", label: "" }])).status).toBe(200);
    expect((await events(job.id, a.linkToken)).events.at(-1).kind).toBe("other");
    expect((await report(a, job.id, [{ type: "approval", state: "approve", kind: "upload", label: "" }])).status).toBe(400);
    // 화면(브라우저 로그인)은 사건을 올릴 수 없다
    expect((await reportJob(post(`/api/helper/jobs/${job.id}`, { events: [{ type: "approval", state: "allowed", kind: "upload", label: "" }] }, cookie(a.linkToken)), jobParams(job.id))).status).toBe(401);
    // 프로젝트 기록에는 남지 않는다
    expect(JSON.stringify(await project(a.linkToken, a.projectId))).not.toContain("ttyUSB0");
  });
});
