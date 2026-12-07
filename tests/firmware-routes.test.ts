import { pressBuildStart } from "./build-gate";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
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
beforeEach(() => { resetRateLimits(); resetHelperRelay(); resetCompileRelay(); });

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
    // 사람이 아이디어 정리를 보고 '빌드 시작'을 누른다 (그 전에는 설계 도구가 거절된다)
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
    expect(sent).toMatchObject({ board: "M5Stack ATOMS3 Lite" });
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
