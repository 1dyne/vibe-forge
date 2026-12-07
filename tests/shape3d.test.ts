import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as register } from "../apps/web/app/api/oauth/register/route";
import { POST as authorize } from "../apps/web/app/api/oauth/authorize/route";
import { POST as token } from "../apps/web/app/api/oauth/token/route";
import { POST as mcp } from "../apps/web/app/api/mcp/route";
import { POST as poll } from "../apps/web/app/api/helper/poll/route";
import { GET as readJob, POST as reportJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { GET as statusRoute } from "../apps/web/app/api/helper/status/route";
import { DELETE as shapeCancel, GET as shapeGet, POST as shapeStart } from "../apps/web/app/api/projects/[id]/shape3d/route";
import { POST as uploadPost } from "../apps/web/app/api/projects/[id]/uploads/route";
import { GET as uploadGet, PATCH as uploadPatch, POST as hollowPost } from "../apps/web/app/api/projects/[id]/uploads/[uploadId]/route";
import { HELPER_FEATURES, resetHelperRelay } from "../apps/web/lib/helper-relay";
import { SERVER_INSTRUCTIONS, TOOLS } from "../apps/web/lib/mcp-tools";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { userSessionValue } from "../apps/web/lib/session";
import { SHAPE3D_IMAGE, SHAPE3D_NEED, SHAPE3D_SUGGEST_CODES, SHAPE3D_TOPIC, SHAPE3D_UNCONFIRMED, generatedCredit, shape3dAdvice, shape3dBrief, sniffImage } from "../apps/web/lib/shape3d";
import { analyzeUpload } from "../apps/web/lib/uploads/analyze";
import { uploadFit } from "../apps/web/lib/uploads/fit";
import { uploadsMarkdown } from "../apps/web/lib/uploads/markdown";
import { needsScale, SCALE_RANGE, type ShapeUpload } from "../apps/web/lib/uploads/types";
import { createUser } from "../apps/web/lib/users";
import { workbenchItems } from "../apps/web/lib/workbench";
import type { LocalProject } from "../apps/web/lib/project-types";
import { binaryBox, threeMfBox, stepFile } from "./shape-mesh";

// 그림으로 외형 만들기(A): 연결 앱 상태별 안내, 사람만 시작, 그림은 지나가기만, 사건, 연결 앱의 올리기, 크기 맞추기·돌리기, 출처, AI는 읽기만.

const ORIGIN = "https://forge.example";
const CALLBACK = "http://127.0.0.1:1466/callback";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-shape3d-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-shape3d-0123456789abcdef");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); });

type J = Record<string, any>;
const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });
const idOf = (id: string) => ({ params: Promise.resolve({ id }) });
const PNG = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.from("그림-속-비밀-표시-PIXELS")]);
const JPEG = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(40, 7)]);
const READY = { state: "ready", gpu: { name: "NVIDIA GeForce RTX 3060", vramMb: 12288 } };

async function person(name: string) {
  const { user, token: linkToken } = await createUser(name, false);
  const cookie = { cookie: `dalgeurak_session=${userSessionValue(linkToken)}` };
  const client = await (await register(post("/api/oauth/register", { client_name: "달그락 연결 앱", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }))).json();
  const verifier = randomBytes(32).toString("base64url");
  const allowed = await (await authorize(post("/api/oauth/authorize", { client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }, cookie))).json();
  const code = new URL(allowed.redirect).searchParams.get("code")!;
  const tokens = await (await token(new NextRequest(`${ORIGIN}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code, redirect_uri: CALLBACK, code_verifier: verifier }).toString() }))).json();
  const bearer = { authorization: `Bearer ${tokens.access_token}` };
  const tool = async (toolName: string, args: J) => (await (await mcp(post("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: toolName, arguments: args } }, bearer))).json()).result as J;
  const projectId = (await tool("create_project", { idea: "캐릭터 모양 키링", plan: { projectName: `${name} 키링`, oneLiner: "캐릭터 키링", reply: "좋아요", slotUpdates: [], tasks: [] } })).structuredContent.id as string;
  const hello = async (shape3d?: J | null, extra: J = {}) => { const res = await poll(post("/api/helper/poll", { version: "0.9.0", wait: false, ...(shape3d === undefined ? {} : { shape3d }), ...extra }, bearer)); return { status: res.status, body: await res.json() as J }; };
  const info = async (id = projectId) => (await (await shapeGet(new NextRequest(`${ORIGIN}/api/projects/${id}/shape3d`, { headers: cookie }), idOf(id))).json()) as J;
  const start = async (image: J = { name: "내 캐릭터.png", mime: "image/png", base64: PNG.toString("base64") }, headers: J = cookie, id = projectId) => { const res = await shapeStart(post(`/api/projects/${id}/shape3d`, { image }, headers), idOf(id)); return { status: res.status, body: await res.json() as J }; };
  const events = async (jobId: string, list: J[], headers: J = bearer) => { const res = await reportJob(post(`/api/helper/jobs/${jobId}`, { events: list }, headers), idOf(jobId)); return { status: res.status, body: await res.json() as J }; };
  const read = async (jobId: string) => (await (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${jobId}?from=0`, { headers: cookie }), idOf(jobId))).json()) as J;
  const helperUpload = async (bytes: Uint8Array, query = "?name=character-3d.stl", headers: J = bearer, id = projectId) => { const res = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${id}/uploads${query}`, { method: "POST", headers: { "content-type": "model/stl", ...headers }, body: bytes }), idOf(id)); return { status: res.status, body: await res.json() as J }; };
  const project = async () => (await (await shapeGet(new NextRequest(`${ORIGIN}/api/projects/${projectId}/shape3d?project=1`, { headers: cookie }), idOf(projectId))).json()).project as LocalProject;
  const patch = async (uploadId: string, body: J) => { const res = await uploadPatch(new NextRequest(`${ORIGIN}/api/projects/${projectId}/uploads/${uploadId}`, { method: "PATCH", headers: { "content-type": "application/json", origin: ORIGIN, ...cookie }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: projectId, uploadId }) }); return { status: res.status, body: await res.json() as J }; };
  const cancel = async () => { const res = await shapeCancel(new NextRequest(`${ORIGIN}/api/projects/${projectId}/shape3d`, { method: "DELETE", headers: { origin: ORIGIN, ...cookie } }), idOf(projectId)); return { status: res.status, body: await res.json() as J }; };
  return { user, cookie, bearer, projectId, tool, hello, info, start, events, read, helperUpload, project, patch, cancel };
}
/** 연결 앱 자리에 서서: 준비됐다고 알리고, 화면이 시작한 일을 받아 온다 */
async function running(name: string) {
  const a = await person(name);
  await a.hello(READY);
  const started = await a.start();
  const claimed = await a.hello(READY);
  return { a, jobId: started.body.jobId as string, job: claimed.body.job as J };
}
// 그림에서 만든 메시처럼 치수가 없는(1 안팎의 숫자) 상자
const UNITLESS = binaryBox(1, 0.5, 0.25);

describe("A5. 연결 앱 인사: features와 shape3d 상태", () => {
  it("features에 shape3d가 있고, 인사의 shape3d를 기억해 화면에 알린다", async () => {
    const a = await person("인사");
    expect(HELPER_FEATURES).toContain("shape3d");
    const first = await a.hello();
    expect(first.body.features).toContain("shape3d");
    expect((await a.info()).shape3d).toBeNull();
    expect((await a.hello(READY)).status).toBe(200);
    const info = await a.info();
    expect(info).toMatchObject({ online: true, shape3d: READY, job: null });
    expect(info.advice.kind).toBe("start");
    const status = await (await statusRoute(new NextRequest(`${ORIGIN}/api/helper/status`, { headers: a.cookie }))).json();
    expect(status.shape3d).toEqual(READY);
    // shape3d를 싣지 않은 인사가 뒤따라도 앞서 알린 상태를 잊지 않는다
    await a.hello();
    expect((await a.info()).shape3d).toEqual(READY);
  });

  it("그래픽카드 이름과 메모리 말고 다른 컴퓨터 정보가 붙으면 거절한다", async () => {
    const a = await person("좁은 인사");
    expect((await a.hello({ state: "ready", gpu: { name: "RTX", vramMb: 8192 }, hostname: "my-pc" })).status).toBe(400);
    expect((await a.hello({ state: "ready", gpu: { name: "RTX", vramMb: 8192, serial: "x" } })).status).toBe(400);
    expect((await a.hello({ state: "great" })).status).toBe(400);
    expect((await a.hello({ state: "unknown", reason: "가".repeat(301) })).status).toBe(400);
    expect((await a.hello({ state: "low_vram", gpu: { name: "GTX 1650", vramMb: null }, reason: "가".repeat(300) })).status).toBe(200);
  });
});

describe("A1. 연결 앱 상태에 따른 안내", () => {
  const gpu = { name: "NVIDIA GeForce GTX 1650", vramMb: 4096 };
  it("ready는 시작, not_installed는 설치 안내", () => {
    expect(shape3dAdvice(true, READY as any)).toMatchObject({ kind: "start" });
    const install = shape3dAdvice(true, { state: "not_installed", gpu: READY.gpu });
    expect(install.kind).toBe("install");
    expect(install.why).toContain("설치");
  });
  it("low_vram·no_gpu·unknown·연결 앱 없음은 왜 안 되는지, 필요한 것, 내 것, 다른 길을 말하고 건의로 이어진다", () => {
    const low = shape3dAdvice(true, { state: "low_vram", gpu });
    expect(low.kind).toBe("suggest");
    expect(low.need).toBe(SHAPE3D_NEED.text);
    expect(low.need).toMatch(/NVIDIA.*8GB/);
    expect(low.mine).toContain("NVIDIA GeForce GTX 1650");
    expect(low.mine).toContain("4.0GB");
    expect(low.alternatives.join(" ")).toMatch(/STL/);
    expect(low.alternatives.join(" ")).toMatch(/기본 도형/);
    expect(shape3dAdvice(true, { state: "no_gpu" })).toMatchObject({ kind: "suggest", mine: "확인하지 못함" });
    expect(shape3dAdvice(true, { state: "unknown", reason: "nvidia-smi를 찾지 못했어요" })).toMatchObject({ kind: "suggest", tryAnyway: true });
    expect(shape3dAdvice(true, { state: "unknown", reason: "nvidia-smi를 찾지 못했어요" }).why).toContain("nvidia-smi를 찾지 못했어요");
    expect(shape3dAdvice(false, null).kind).toBe("suggest");
    expect(shape3dAdvice(true, null).kind).toBe("suggest");
    // 메모리를 모르면 지어내지 않는다
    expect(shape3dAdvice(true, { state: "low_vram", gpu: { name: "어떤 카드", vramMb: null } }).mine).toContain("확인하지 못함");
    expect(SHAPE3D_SUGGEST_CODES).toEqual(["low_vram", "no_gpu", "out_of_memory"]);
    expect(SHAPE3D_TOPIC).toBe("shape3d_gpu");
  });
  it("준비되지 않은 연결 앱에는 서버도 일을 넣지 않고, 안내를 함께 돌려준다", async () => {
    const a = await person("사양 부족");
    const off = await a.start();
    expect(off.status).toBe(409);
    expect(off.body.code).toBe("offline");
    for (const state of ["low_vram", "no_gpu", "not_installed"]) {
      await a.hello({ state, gpu });
      const res = await a.start();
      expect(res.status).toBe(409);
      expect(res.body.code).toBe("not_ready");
      expect(res.body.advice.kind).toBe(state === "not_installed" ? "install" : "suggest");
    }
    expect((await a.hello(null, { wait: false })).body.job).toBeNull();
  });
});

describe("A1·A3. 사람만 시작하고, 그림은 지나가기만 한다", () => {
  it("시작하면 연결 앱이 kind shape3d 일을 받는다: 그림·면 수·id와 jobId", async () => {
    const { a, jobId, job } = await running("시작");
    expect(job).toMatchObject({ kind: "shape3d", id: jobId, jobId, projectId: a.projectId, image: { name: "내 캐릭터.png", mime: "image/png", base64: PNG.toString("base64") } });
    expect(job.options.faces).toBeGreaterThan(0);
    expect(job.options.faces).toBeLessThanOrEqual(150_000);
    expect(job.features).toContain("shape3d");
    expect((await a.info()).job).toMatchObject({ id: jobId });
  });

  it("그림은 서버 디스크에 남지 않고, 연결 앱이 가져간 뒤에는 메모리에서도 지운다", async () => {
    const { a, jobId } = await running("지나가기만");
    const { jobFor } = await import("../apps/web/lib/helper-relay");
    expect(jobFor(jobId, a.user.id).shape3d!.image.base64).toBe("");
    expect(jobFor(jobId, a.user.id).shape3d!.image.name).toBe("내 캐릭터.png");
    const walk = async (dir: string): Promise<string[]> => (await Promise.all((await readdir(dir, { withFileTypes: true })).map((e) => e.isDirectory() ? walk(path.join(dir, e.name)) : [path.join(dir, e.name)]))).flat();
    for (const file of await walk(folder)) expect((await readFile(file)).includes(Buffer.from("그림-속-비밀-표시-PIXELS"))).toBe(false);
    // 프로젝트 기록에도 그림 내용이 없다
    expect(JSON.stringify(await a.project())).not.toContain(PNG.toString("base64"));
  });

  it("그림은 PNG·JPEG 한 장, 4MB까지. 이름과 mime만 믿지 않고 첫 바이트를 본다", async () => {
    const a = await person("그림 검사");
    await a.hello(READY);
    expect(SHAPE3D_IMAGE.maxBytes).toBe(4_000_000);
    expect(sniffImage(PNG)).toBe("image/png");
    expect(sniffImage(JPEG)).toBe("image/jpeg");
    expect(sniffImage(Buffer.from("GIF89a...."))).toBeNull();
    expect((await a.start({ name: "a.gif", mime: "image/gif", base64: "R0lGODlh" })).status).toBe(400);
    expect((await a.start({ name: "a.png", mime: "image/png", base64: Buffer.from("<svg onload=alert(1)>").toString("base64") })).status).toBe(400);
    expect((await a.start({ name: "a.png", mime: "image/png", base64: JPEG.toString("base64") })).status).toBe(400);
    const big = Buffer.concat([PNG, Buffer.alloc(SHAPE3D_IMAGE.maxBytes)]);
    const tooBig = await a.start({ name: "big.png", mime: "image/png", base64: big.toString("base64") });
    expect(tooBig.status).toBe(413);
    expect(tooBig.body.code).toBe("image_too_big");
    expect((await a.start({ name: "a.png", mime: "image/png", base64: PNG.toString("base64"), url: "https://x" })).status).toBe(400);
    expect((await a.hello(READY)).body.job).toBeNull();
    expect((await a.start({ name: "../../etc/사진.jpg", mime: "image/jpeg", base64: JPEG.toString("base64") })).status).toBe(201);
    expect((await a.hello(READY)).body.job.image.name).toBe("사진.jpg");
  });

  it("시작은 브라우저 로그인으로만 한다: 연결 앱 토큰·다른 사이트·남의 프로젝트·로그인 없음은 안 된다", async () => {
    const a = await person("주인");
    const b = await person("남");
    await a.hello(READY); await b.hello(READY);
    expect((await a.start(undefined, a.bearer)).status).toBe(401);
    expect((await a.start(undefined, {})).status).toBe(401);
    expect((await a.start(undefined, { ...a.cookie, origin: "https://evil.example" })).status).toBe(403);
    expect((await b.start(undefined, b.cookie, a.projectId)).status).toBe(404);
    expect((await a.hello(READY)).body.job).toBeNull();
    // 한 번에 하나만 돈다
    expect((await a.start()).status).toBe(201);
    const second = await a.start();
    expect(second.status).toBe(409);
    expect(second.body.code).toBe("busy");
  });

  it("AI 도구에는 시작하는 길이 없다", () => {
    expect(TOOLS.filter((t) => /shape3d|image_to_3d|generate_shape/.test(t.name))).toEqual([]);
    expect(TOOLS.filter((t) => /그림으로 외형/.test(t.title))).toEqual([]);
    const upload = TOOLS.find((t) => t.name === "list_shape_uploads")!;
    expect(upload.annotations?.readOnlyHint).toBe(true);
  });
});

describe("A1·A5. 진행 사건: 스키마 검증, 상한, 끝", () => {
  it("단계 사건이 화면에 차례로 보이고, done이 일을 끝낸다", async () => {
    const { a, jobId } = await running("진행");
    expect((await a.events(jobId, [{ type: "shape3d", state: "started" }, { type: "shape3d", state: "downloading_weights", note: "모델 가중치를 받고 있어요." }])).status).toBe(200);
    await a.events(jobId, [{ type: "shape3d", state: "generating", note: "모양을 만들고 있어요 (1분째)." }]);
    await a.events(jobId, [{ type: "shape3d", state: "generating", note: "모양을 만들고 있어요 (2분째)." }]);
    await a.events(jobId, [{ type: "shape3d", state: "converting" }]);
    const up = await a.helperUpload(UNITLESS);
    expect(up.status).toBe(201);
    await a.events(jobId, [{ type: "shape3d", state: "done", uploadId: up.body.uploadId, note: "삼각형 12개" }]);
    const seen = await a.read(jobId);
    expect(seen.finished).toBe(true);
    expect(seen.events.map((e: J) => e.state)).toEqual(["started", "downloading_weights", "generating", "generating", "converting", "uploading", "done"]);
    expect(seen.events.at(-1)).toMatchObject({ type: "shape3d", state: "done", uploadId: up.body.uploadId });
    expect((await a.info()).job).toBeNull();
    // 끝난 뒤에는 새 일을 시작할 수 있다
    expect((await a.start()).status).toBe(201);
  });

  it("모르는 단계·모르는 항목은 거절하고, 긴 글은 받아서 자르고, 모르는 실패 code는 tool_error로 받는다", async () => {
    const { a, jobId } = await running("검증");
    expect((await a.events(jobId, [{ type: "shape3d", state: "thinking" }])).status).toBe(400);
    expect((await a.events(jobId, [{ type: "shape3d", state: "generating", hostname: "pc" }])).status).toBe(400);
    expect((await a.events(jobId, [{ type: "shape3d", state: "done", uploadId: "not-a-uuid" }])).status).toBe(400);
    expect((await a.events(jobId, [{ type: "shape3d", state: "generating", note: "가".repeat(2001) }])).status).toBe(400);
    expect((await a.events(jobId, Array.from({ length: 51 }, () => ({ type: "shape3d", state: "generating" })))).status).toBe(400);
    expect((await a.events(jobId, [{ type: "shape3d", state: "generating", note: "가".repeat(1500) }])).status).toBe(200);
    expect((await a.read(jobId)).events[0].note).toHaveLength(300);
    await a.events(jobId, [{ type: "shape3d", state: "failed", code: "new_kind_of_failure" }]);
    expect((await a.read(jobId)).events.at(-1)).toMatchObject({ state: "failed", code: "tool_error" });
    // 브라우저 로그인으로는 사건을 올릴 수 없다
    expect((await a.events(jobId, [{ type: "shape3d", state: "done" }], a.cookie)).status).toBe(401);
  });

  it("out_of_memory 실패가 화면에 그대로 가고(건의로 이어지는 code), 일이 끝난다", async () => {
    const { a, jobId } = await running("메모리 부족");
    await a.events(jobId, [{ type: "shape3d", state: "generating" }, { type: "shape3d", state: "failed", code: "out_of_memory", note: "CUDA out of memory" }]);
    const seen = await a.read(jobId);
    expect(seen.finished).toBe(true);
    expect(seen.events.at(-1)).toMatchObject({ state: "failed", code: "out_of_memory" });
    expect(SHAPE3D_SUGGEST_CODES).toContain(seen.events.at(-1).code);
    expect((await a.project()).uploads ?? []).toHaveLength(0);
  });

  it("남의 일에는 사건을 올리지 못한다", async () => {
    const { jobId } = await running("일 주인");
    const b = await person("남의 연결 앱");
    expect((await b.events(jobId, [{ type: "shape3d", state: "done" }])).status).toBe(404);
  });

  it("취소: 화면에서 누르면 연결 앱의 다음 사건 응답에 cancel: true가 가고, 그 뒤의 올리기는 받지 않는다", async () => {
    const { a, jobId } = await running("취소");
    expect((await a.events(jobId, [{ type: "shape3d", state: "generating" }])).body.cancel).toBeUndefined();
    const cancelled = await a.cancel();
    expect(cancelled.status).toBe(200);
    expect(cancelled.body).toMatchObject({ jobId, finished: false, cancelling: true });
    expect((await a.info()).job).toMatchObject({ cancelling: true });
    expect((await a.events(jobId, [{ type: "shape3d", state: "generating", note: "2분째" }])).body).toMatchObject({ ok: true, cancel: true });
    expect((await a.helperUpload(UNITLESS)).status).toBe(409);
    await a.events(jobId, [{ type: "shape3d", state: "failed", code: "cancelled", note: "그만두었어요." }]);
    expect((await a.read(jobId)).events.at(-1)).toMatchObject({ state: "failed", code: "cancelled" });
    expect((await a.cancel()).status).toBe(404);
    // 연결 앱이 가져가기 전에 취소하면 바로 끝난다
    const again = await a.start();
    expect((await a.cancel()).body).toMatchObject({ finished: true });
    expect((await a.read(again.body.jobId)).events.at(-1)).toMatchObject({ state: "failed", code: "cancelled" });
    expect((await a.hello(READY)).body.job).toBeNull();
  });
});

describe("A3·A5. 연결 앱이 결과를 올리는 길", () => {
  it("진행 중인 일이 있을 때만 연결 앱의 로그인으로 올릴 수 있고, 출처는 서버가 적는다", async () => {
    const idle = await person("일 없는 연결 앱");
    await idle.hello(READY);
    const refused = await idle.helperUpload(UNITLESS);
    expect(refused.status).toBe(409);
    expect(refused.body.code).toBe("no_job");

    const { a } = await running("올리기");
    // 연결 앱이 보내는 generated 값이 달라도 서버가 정한 도구·라이선스와 사람이 고른 그림 이름이 남는다
    const spoof = encodeURIComponent(JSON.stringify({ kind: "generated", tool: "다른 도구", license: "아무렇게나 써도 됨", image: "남의그림.png" }));
    const up = await a.helperUpload(UNITLESS, `?name=character-3d.stl&generated=${spoof}`);
    expect(up.status).toBe(201);
    expect(typeof up.body.uploadId).toBe("string");
    const stored = (await a.project()).uploads![0];
    expect(stored.origin).toEqual({ kind: "generated", tool: "TripoSG", license: "MIT (코드)", image: "내 캐릭터.png" });
    expect(stored.name).toBe("character-3d.stl");
    // 한 일에 한 번만 올린다
    expect((await a.helperUpload(binaryBox(2, 1, 1))).status).toBe(409);
    // 남의 프로젝트에는 올리지 못한다(없는 프로젝트와 똑같이 404)
    const b = await person("남의 프로젝트로");
    await b.hello(READY); await b.start(); await b.hello(READY);
    expect((await b.helperUpload(UNITLESS, "?name=x.stl", b.bearer, a.projectId)).status).toBe(404);
    // 로그인이 틀리면 401, STL이 아니면 거절
    expect((await a.helperUpload(UNITLESS, "?name=x.stl", { authorization: "Bearer wrong-token" })).status).toBe(401);
    expect((await b.helperUpload(new TextEncoder().encode("not a mesh"), "?name=x.stl")).status).toBe(400);
    expect((await b.helperUpload(UNITLESS, "?name=x.exe")).status).toBe(415);
  });

  it("브라우저에서 사람이 올리는 길은 그대로이고, 사람이 올린 파일에는 origin이 없다", async () => {
    const a = await person("사람이 올림");
    const res = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${a.projectId}/uploads?name=box.stl`, { method: "POST", headers: { "content-type": "application/octet-stream", origin: ORIGIN, ...a.cookie }, body: binaryBox(30, 20, 10) }), idOf(a.projectId));
    expect(res.status).toBe(200);
    const u = (await a.project()).uploads![0];
    expect(u.origin).toBeUndefined();
    expect(needsScale(u)).toBe(false);
    // 쿠키 없이, 연결 앱 토큰도 없이 오면 로그인이 필요하다
    const none = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${a.projectId}/uploads?name=b.stl`, { method: "POST", headers: { origin: ORIGIN }, body: binaryBox(3, 2, 1) }), idOf(a.projectId));
    expect(none.status).toBe(401);
  });
});

describe("A2. 크기 맞추기와 돌리기", () => {
  async function generated(name: string) {
    const { a, jobId } = await running(name);
    const up = await a.helperUpload(UNITLESS);
    await a.events(jobId, [{ type: "shape3d", state: "done", uploadId: up.body.uploadId }]);
    return { a, uploadId: up.body.uploadId as string };
  }
  it("그림에서 만든 외형은 크기를 정하기 전에는 '들어가는지'를 말하지 않는다", async () => {
    const { a } = await generated("크기 전");
    const p = await a.project();
    const u = p.uploads![0];
    expect(needsScale(u)).toBe(true);
    expect(uploadFit(p, u)).toMatchObject({ verdict: "unmeasured" });
    expect(uploadFit(p, u).message).toContain("가장 긴 변을 몇 mm로 할지");
    expect(p.messages.at(-1)!.text).toContain("실제 치수가 없는 파일");
    const listed = await a.tool("list_shape_uploads", { projectId: a.projectId });
    expect(listed.structuredContent.uploads[0]).toMatchObject({ needsScale: true, origin: { tool: "TripoSG", image: "내 캐릭터.png" } });
    expect(listed.content[0].text).toContain("실제 치수가 없는 파일");
    expect(listed.content[0].text).toContain("그림 '내 캐릭터.png'에서 TripoSG로 만든 외형");
  });

  it("가장 긴 변을 정하면 같은 비율로 맞추고 치수·검사·속을 다시 잰다", async () => {
    const { a, uploadId } = await generated("크기 맞춤");
    const res = await a.patch(uploadId, { longestMm: 60 });
    expect(res.status).toBe(200);
    const u = (res.body.project as LocalProject).uploads![0];
    expect(u.measure!.sizeMm.map((v) => Math.round(v * 100) / 100)).toEqual([60, 30, 15]);
    expect(u.measure!.bboxMin.map((v) => Math.round(v * 100) / 100)).toEqual([0, 0, 0]);
    expect(u.measure!.watertight).toBe(true);
    expect(Math.round(u.measure!.volumeMm3!)).toBe(60 * 30 * 15);
    expect(u.scale).toMatchObject({ longestMm: 60, factor: 60 });
    expect(u.scale!.fromSizeMm.map((v) => Math.round(v * 100) / 100)).toEqual([1, 0.5, 0.25]);
    expect(u.hollow).toBeTruthy();
    expect(needsScale(u)).toBe(false);
    expect(u.origin).toMatchObject({ tool: "TripoSG" });
    expect(res.body.uploads[0]).toMatchObject({ needsScale: false });
    // 저장된 파일도 바뀌었다: 내려받아 다시 재면 같은 치수다
    const file = await uploadGet(new NextRequest(`${ORIGIN}/api/projects/${a.projectId}/uploads/${uploadId}`, { headers: a.cookie }), { params: Promise.resolve({ id: a.projectId, uploadId }) });
    const again = analyzeUpload("x.stl", new Uint8Array(await file.arrayBuffer()));
    expect(again.measure!.sizeMm.map((v) => Math.round(v * 100) / 100)).toEqual([60, 30, 15]);
    // 다시 맞추면 처음 파일 기준의 배율이 쌓인다
    const twice = await a.patch(uploadId, { longestMm: 30 });
    expect((twice.body.project as LocalProject).uploads![0].scale).toMatchObject({ longestMm: 30 });
    expect(Math.round((twice.body.project as LocalProject).uploads![0].scale!.factor)).toBe(30);
  });

  it("속 비우기와 이어진다: 크기를 정하기 전에는 비우지 않고, 크기나 방향을 바꾸면 전에 만든 속 빈 파일을 지운다", async () => {
    const { a, uploadId } = await generated("속 비우기");
    const hollow = async (body: unknown) => { const res = await hollowPost(new NextRequest(`${ORIGIN}/api/projects/${a.projectId}/uploads/${uploadId}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...a.cookie }, body: JSON.stringify(body) }), { params: Promise.resolve({ id: a.projectId, uploadId }) }); return { status: res.status, body: await res.json() }; };
    const early = await hollow({ wallMm: 2, mode: "whole" });
    expect(early.status).toBe(422);
    expect(early.body.error).toContain("먼저 크기를 정해 주세요");
    expect((await a.project()).uploads![0].hollowed).toBeUndefined();
    expect((await a.patch(uploadId, { longestMm: 60 })).status).toBe(200);
    const made = await hollow({ wallMm: 2, mode: "whole" });
    expect(made.status).toBe(200);
    expect((await a.project()).uploads![0].hollowed).toMatchObject({ wallMm: 2 });
    const turned = await a.patch(uploadId, { turn: "x" });
    expect(turned.status).toBe(200);
    expect((await a.project()).uploads![0].hollowed).toBeUndefined();
  }, 120_000);

  it("범위 밖 숫자, STEP, 없는 파일은 거절한다", async () => {
    const { a, uploadId } = await generated("크기 거절");
    expect((await a.patch(uploadId, { longestMm: SCALE_RANGE.min - 1 })).status).toBe(400);
    expect((await a.patch(uploadId, { longestMm: SCALE_RANGE.max + 1 })).status).toBe(400);
    expect((await a.patch(uploadId, { longestMm: -5 })).status).toBe(400);
    expect((await a.patch(uploadId, { longestMm: "60" })).status).toBe(400);
    expect((await a.patch("00000000-0000-4000-8000-000000000000", { longestMm: 60 })).status).toBe(404);
    const step = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${a.projectId}/uploads?name=part.step`, { method: "POST", headers: { origin: ORIGIN, ...a.cookie }, body: stepFile() }), idOf(a.projectId));
    const stepId = (await step.json()).uploadId;
    expect((await a.patch(stepId, { longestMm: 60 })).status).toBe(422);
    expect((await a.patch(stepId, { turn: "x" })).status).toBe(422);
  });

  it("사람이 올린 파일(3MF 포함)에도 쓸 수 있다", async () => {
    const a = await person("일반 파일 크기");
    const res = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${a.projectId}/uploads?name=${encodeURIComponent("상자.3mf")}`, { method: "POST", headers: { origin: ORIGIN, ...a.cookie }, body: threeMfBox(10, 20, 40) }), idOf(a.projectId));
    const { uploadId } = await res.json();
    const scaled = await a.patch(uploadId, { longestMm: 80 });
    expect(scaled.status).toBe(200);
    const u = (scaled.body.project as LocalProject).uploads![0];
    expect(u.measure!.sizeMm.map((v) => Math.round(v))).toEqual([20, 40, 80]);
    expect(u).toMatchObject({ format: "stl", name: "상자.stl" });
    expect(u.origin).toBeUndefined();
  });

  it("90도 돌리기: 치수의 자리가 바뀌고 부피는 그대로, 네 번 돌리면 제자리", async () => {
    const { a, uploadId } = await generated("돌리기");
    await a.patch(uploadId, { longestMm: 60 });
    const turned = await a.patch(uploadId, { turn: "x" });
    expect(turned.status).toBe(200);
    const u = (turned.body.project as LocalProject).uploads![0];
    expect(u.measure!.sizeMm.map((v) => Math.round(v * 100) / 100)).toEqual([60, 15, 30]);
    expect(Math.round(u.measure!.volumeMm3!)).toBe(60 * 30 * 15);
    expect(u.measure!.watertight).toBe(true);
    expect(u.scale).toMatchObject({ longestMm: 60 });
    expect((await a.patch(uploadId, { turn: "z" })).body.project.uploads[0].measure.sizeMm.map((v: number) => Math.round(v * 100) / 100)).toEqual([15, 60, 30]);
    expect((await a.patch(uploadId, { turn: "y" })).body.project.uploads[0].measure.sizeMm.map((v: number) => Math.round(v * 100) / 100)).toEqual([30, 60, 15]);
    expect((await a.patch(uploadId, { turn: "w" })).status).toBe(400);
    // 크기를 정하기 전에 돌려도 크기를 정한 것으로 치지 않는다
    const fresh = await generated("돌리기만");
    const only = await fresh.a.patch(fresh.uploadId, { turn: "x" });
    expect(needsScale((only.body.project as LocalProject).uploads![0])).toBe(true);
  });
});

describe("A3. 출처: 올린 파일, '원작과 출처', 내려받는 문서", () => {
  it("원작이 없어도 '원작과 출처' 자리가 생기고, 문서마다 출처 표시가 붙는다", async () => {
    const { a } = await running("출처");
    await a.helperUpload(UNITLESS);
    const p = await a.project();
    const items = workbenchItems(p);
    const ref = items.find((i) => i.id === "document:reference")!;
    expect(ref).toBeTruthy();
    expect(ref.content).toContain("그림에서 만든 외형");
    expect(ref.content).toContain("그림 '내 캐릭터.png'에서 TripoSG로 만들었어요");
    expect(ref.content).toContain("MIT (코드)");
    expect(ref.content).toContain("확인하지 못했어요");
    const uploads = items.find((i) => i.id === "document:uploads")!;
    expect(uploads.content).toContain("## 출처 표시");
    expect(uploads.content).toContain("briaai/RMBG-1.4");
    expect(uploadsMarkdown(p)).toContain("실제 치수가 없는 파일이에요");
    // 사람이 올린 파일만 있는 프로젝트에는 이 자리가 생기지 않는다
    const b = await person("출처 없음");
    await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${b.projectId}/uploads?name=box.stl`, { method: "POST", headers: { origin: ORIGIN, ...b.cookie }, body: binaryBox(30, 20, 10) }), idOf(b.projectId));
    expect(workbenchItems(await b.project()).some((i) => i.id === "document:reference")).toBe(false);
  });

  it("확인하지 못한 라이선스를 지어내지 않고 그대로 알린다", () => {
    const credit = generatedCredit("a.stl", { kind: "generated", tool: "TripoSG", license: "MIT (코드)", image: "그림.png" });
    expect(SHAPE3D_UNCONFIRMED).toContain("확인하지 못했어요");
    expect(credit).toContain(SHAPE3D_UNCONFIRMED);
    expect(credit).toContain("달그락 서버는 원본 그림을 저장하지 않았어요");
    expect(credit).not.toMatch(/Apache|CC-BY|상업적으로 써도/);
  });
});

describe("A4. AI 도구: 상태와 결과만 읽는다", () => {
  it("get_project에 연결 앱의 shape3d 상태 요약이 있다", async () => {
    const a = await person("도구");
    const off = (await a.tool("get_project", { projectId: a.projectId })).structuredContent.shape3d;
    expect(off).toMatchObject({ helperOnline: false, canStart: false, state: null });
    await a.hello({ state: "low_vram", gpu: { name: "NVIDIA GeForce GTX 1650", vramMb: 4096 } });
    const low = (await a.tool("get_project", { projectId: a.projectId })).structuredContent.shape3d;
    expect(low).toMatchObject({ helperOnline: true, state: "low_vram", canStart: false, gpu: { name: "NVIDIA GeForce GTX 1650", vramMb: 4096 } });
    expect(low.say).toContain("개발자에게 건의하기");
    await a.hello(READY);
    const ok = (await a.tool("get_project", { projectId: a.projectId })).structuredContent.shape3d;
    expect(ok).toMatchObject({ state: "ready", canStart: true });
    expect(ok.say).toContain("AI는 시작하지 못해요");
    expect(shape3dBrief(true, { state: "not_installed" }).say).toContain("shape3d install");
  });

  it("지침과 guide에 그림으로 만들기 단추와 건의하기 안내가 한 줄씩 있다", async () => {
    expect(SERVER_INSTRUCTIONS).toContain("'그림으로 외형 만들기' 단추를 안내하고");
    expect(SERVER_INSTRUCTIONS).toContain("'개발자에게 건의하기'를 안내한다");
    const a = await person("가이드");
    const guide = (await a.tool("dalgeurak_guide", {})).content[0].text as string;
    expect(guide).toContain("'그림으로 외형 만들기' 단추를 안내한다");
    expect(guide).toContain("'개발자에게 건의하기'를 안내하고");
  });

  it("새 필드가 없는 예전 기록도 그대로 읽힌다", () => {
    const old = { id: "u", name: "old.stl", format: "stl", bytes: 1, sha256: "x", key: "k", uploadedAt: "2026-11-01T00:00:00.000Z", measure: { triangles: 12, sizeMm: [30, 20, 10], bboxMin: [0, 0, 0], bboxMax: [30, 20, 10], volumeMm3: 6000, watertight: true, openEdges: 0, nonManifoldEdges: 0, shells: 1 }, findings: [], skipped: [] } as ShapeUpload;
    expect(needsScale(old)).toBe(false);
    const p = { id: "p", name: "예전", uploads: [old], messages: [], tasks: [] } as unknown as LocalProject;
    expect(uploadFit(p, old).verdict).toBe("no_parts");
    expect(uploadsMarkdown(p)).not.toContain("출처");
  });
});
