import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { GET as compileGet, POST as compilePost } from "../apps/web/app/api/code/[projectId]/compile/route";
import { GET as binaryGet } from "../apps/web/app/api/helper/compile/[id]/binary/route";
import { POST as chat } from "../apps/web/app/api/helper/chat/route";
import { GET as readJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { parseErrors, resetCompileCounters, sketchFromSpace } from "../apps/web/lib/code-space/compile";
import { compileLimits, probeCompiler, sandboxCommand, setCompileRunner, type RunRequest, type RunResult } from "../apps/web/lib/code-space/compiler";
import { codingLimits, codingNote } from "../apps/web/lib/code-space/coding-turn";
import { emptySpace, writeFile } from "../apps/web/lib/code-space/ops";
import { isCodingTurn } from "../apps/web/lib/code-space/service";
import { resetCompileRelay } from "../apps/web/lib/firmware-flash";
import { resetHelperRelay } from "../apps/web/lib/helper-relay";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { balanceOf, ensureStartCredit } from "../apps/web/lib/web-ai/credit";
import { turnLimits } from "../apps/web/lib/web-ai/loop";
import { scriptedModel, type ModelRequest } from "../apps/web/lib/web-ai/model";
import { serverTurnDone, setWebAiModelFactory } from "../apps/web/lib/web-ai/server-turn";
import { resetSpendMemory } from "../apps/web/lib/web-ai/spend-guard";
import { ORIGIN, approveCircuit, cookie, get, personWithCircuit, post, type Person } from "./code-kit";

// 펌웨어 컴파일(가짜 컴파일러 자리)과 웹 안의 AI의 코딩 턴. 모델은 scriptedModel로 흉내 낸다.
// 진짜 arduino-cli로 도는 확인은 tests/code-compile-real.test.ts(툴체인이 있을 때만)와 이 파일 맨 끝.

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-compile-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("FORGE_TEST_SPEND_FILE", path.join(folder, "spend.json"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-code-compile-0123456789abcdef");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
  vi.stubEnv("WEB_AI_PRICE_INPUT_PER_M", "2");
  vi.stubEnv("WEB_AI_PRICE_OUTPUT_PER_M", "10");
  vi.stubEnv("WEB_AI_PRICE_CACHE_READ_PER_M", "0.1");
  vi.stubEnv("WEB_AI_PRICE_CACHE_WRITE_PER_M", "2.5");
});
afterAll(async () => { setWebAiModelFactory(null); setCompileRunner(null); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); resetCompileRelay(); resetCompileCounters(); resetSpendMemory(); setWebAiModelFactory(null); });
afterEach(() => { setCompileRunner(null); for (const name of ["CODE_COMPILE_PER_HOUR", "CODE_COMPILE_PER_DAY", "CODE_COMPILE", "WEB_AI_CODING_MAX_TOOL_CALLS", "WEB_AI_CODING_MAX_USD", "WEB_AI_CODING_MAX_SECONDS"]) vi.stubEnv(name, ""); });

const text = (r: { content: Array<{ text: string }> }) => r.content[0].text;
const ctx = (p: Person) => ({ params: Promise.resolve({ projectId: p.projectId }) });

/** 가짜 컴파일러: 소스에 BROKEN이 있으면 그 줄을 오류로, 아니면 ESP32의 네 조각을 낸다 */
function fakeCompiler(seen: RunRequest[] = []) {
  setCompileRunner(async (request): Promise<RunResult> => {
    seen.push(request);
    request.onStatus?.("코드를 보드가 알아듣는 형태로 바꾸고 있어요.");
    const ino = request.files.find((f) => f.name === `${request.sketchName}.ino`)!;
    const line = ino.content.split("\n").findIndex((l) => l.includes("BROKEN")) + 1;
    if (line) return { ok: false, log: `${request.sketchName}.ino: In function 'void loop()':\n${request.sketchName}.ino:${line}:3: error: 'BROKEN' was not declared in this scope\nexit status 1`, files: [], isolation: "test" };
    const name = `${request.sketchName}.ino`;
    return { ok: true, log: "Sketch uses 301234 bytes (9%)", isolation: "test", files: [{ name: `${name}.bootloader.bin`, data: new Uint8Array(1500).fill(1) }, { name: `${name}.partitions.bin`, data: new Uint8Array(300).fill(2) }, { name: "boot_app0.bin", data: new Uint8Array(200).fill(4) }, { name: `${name}.bin`, data: new Uint8Array(30_000).fill(3) }] };
  });
  return seen;
}
const mainIno = async (p: Person) => (await p.tool("code_list")).structuredContent!.firmware.main as string;

describe("스펙 5 · 펌웨어 컴파일: 가둬서 돌리는 명령의 모양", () => {
  it("서버의 환경 변수는 넘기지 않고, 시간·메모리·파일 크기 상한을 건다", () => {
    const limits = compileLimits();
    expect(limits).toMatchObject({ timeoutMs: 180_000, perHour: 12, perDay: 60, concurrency: 1, logChars: 200_000 });
    for (const isolation of ["namespace", "uid", "none"] as const) {
      const { command, args, env } = sandboxCommand(isolation, { tool: "/opt/dalgrak-toolchain", job: "/tmp/dalgrak-build/job-x" }, "esp32:esp32:esp32", "blink");
      // 바깥 명령에는 PATH만 준다(서버의 비밀값이 따라가지 않는다). 안쪽은 env -i로 비운다
      expect(Object.keys(env)).toEqual(["PATH"]);
      const all = [command, ...args];
      expect(all).toContain("-i");
      expect(all[all.indexOf("-i") - 1]).toMatch(/env$/);
      const prlimit = args.slice(args.indexOf("prlimit"));
      expect(prlimit).toEqual(expect.arrayContaining([`--as=${limits.memoryBytes}`, `--fsize=${limits.fileBytes}`, "--core=0"]));
      expect(args.join(" ")).toContain("ARDUINO_NETWORK_PROXY=http://127.0.0.1:9");
      expect(args.at(-1)).toMatch(/\/sketch\/blink$/);
    }
    // 이름공간: 네트워크·프로세스·파일 뿌리를 새로 만들고, 안에서는 툴체인(읽기 전용)과 /work만 본다
    const ns = sandboxCommand("namespace", { tool: "/opt/dalgrak-toolchain", job: "/tmp/dalgrak-build/job-x" }, "arduino:avr:uno", "blink");
    expect(ns.command).toBe("unshare");
    expect(ns.args).toEqual(expect.arrayContaining(["--user", "--net", "--pid", "--mount", "--ipc", "--kill-child"]));
    const script = ns.args[ns.args.indexOf("-c") + 1];
    expect(script).toContain("pivot_root");
    expect(script).toContain("--bounding-set=-all");
    // 툴체인은 바깥과 같은 경로에 읽기 전용으로 붙인다(미리 만든 코어를 찾는 열쇠에 경로가 들어간다). 일 폴더는 /work로만 보인다
    expect(ns.args).toContain("/opt/dalgrak-toolchain/bin/arduino-cli");
    expect(script).toContain('mount --rbind "$TOOL" "$R$TOOL"; mount -o remount,bind,ro "$R$TOOL"');
    expect(ns.args.join(" ")).toContain("ARDUINO_BUILD_CACHE_PATH=/work/cache");
    expect(ns.args.join(" ")).toContain("ARDUINO_BUILD_CACHE_EXTRA_PATHS=/opt/dalgrak-toolchain/cache");
    expect(ns.args.at(-1)).toBe("/work/sketch/blink");
    expect(ns.args.join(" ")).not.toContain("/tmp/dalgrak-build/job-x/work/sketch");
    // 권한 없는 사용자: nobody로 바꾸고 새 권한을 못 얻게 한다
    const uid = sandboxCommand("uid", { tool: "/opt/dalgrak-toolchain", job: "/tmp/j" }, "arduino:avr:uno", "blink");
    expect(uid.command).toBe("setpriv");
    expect(uid.args).toEqual(expect.arrayContaining(["--reuid=65534", "--regid=65534", "--clear-groups", "--no-new-privs"]));
  });

  it("툴체인이 없거나 운영자가 껐으면 쓸 수 없다고 말하고, 연결 앱·IDE 길을 알려 준다", async () => {
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", path.join(folder, "no-toolchain"));
    const status = await probeCompiler(true);
    expect(status).toMatchObject({ available: false, isolation: null });
    expect(status.reason).toContain("툴체인");
    const a = await personWithCircuit("툴체인없음");
    const r = await a.tool("code_compile");
    expect(r.isError).toBe(true);
    // 대장은 사람에게 한 줄로 말하고 '다시 시도'를 짚는다. Arduino IDE 길을 먼저 내밀지 않는다
    expect(text(r)).toContain("지금은 코드를 올릴 수 없어요");
    expect(text(r)).toContain("'다시 시도'");
    expect(text(r)).toContain("사람이 먼저 물었을 때만");
    vi.stubEnv("CODE_COMPILE", "off");
    expect((await probeCompiler(true)).reason).toContain("운영자가 서버 컴파일을 꺼 두었어요");
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", "");
  });

  it("작업 공간에서 스케치를 뽑는다: 중심 .ino와 같은 폴더의 소스만, 다른 폴더·다른 사람 것은 없다", () => {
    const space = emptySpace();
    writeFile(space, "firmware/scale.ino", '#define FW_VERSION "0.3.1"\nvoid setup(){}\nvoid loop(){}\n', "ai");
    writeFile(space, "firmware/dalgrak_pins.h", "#pragma once\n", "server");
    writeFile(space, "firmware/src/filter.cpp", "int f(){return 1;}\n", "ai");
    writeFile(space, "firmware/notes/old.cpp", "x", "ai");
    writeFile(space, "web/app.js", "x", "ai");
    writeFile(space, "server/main.py", "x", "ai");
    const sketch = sketchFromSpace(space)!;
    expect(sketch).toMatchObject({ sketchName: "scale", main: "firmware/scale.ino", version: "0.3.1" });
    expect(sketch.files.map((f) => f.name).sort()).toEqual(["dalgrak_pins.h", "scale.ino", "src/filter.cpp"]);
    expect(sketchFromSpace({ files: [] })).toBeNull();
    const errors = parseErrors("/work/sketch/scale/src/filter.cpp:1:5: error: expected ';'\nscale.ino:2:1: fatal error: nope.h: No such file or directory\nscale.ino:2:1: fatal error: nope.h: No such file or directory", sketch, space);
    expect(errors).toEqual([
      { path: "firmware/src/filter.cpp", line: 1, column: 5, message: "expected ';'", excerpt: "int f(){return 1;}" },
      { path: "firmware/scale.ino", line: 2, column: 1, message: "nope.h: No such file or directory", excerpt: "void setup(){}" }
    ]);
  });
});

describe("스펙 5 · 펌웨어 컴파일: 도구와 화면 (가짜 컴파일러 자리)", () => {
  it("컴파일이 되면 결과가 올리기 화면으로 넘어간다: 주소가 붙은 조각을 본인만 한 번 받는다", async () => {
    const seen = fakeCompiler();
    const a = await personWithCircuit("컴파일됨");
    const ino = await mainIno(a);
    const r = await a.tool("code_compile");
    expect(r.isError, text(r)).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ compiled: true, ok: true, board: "M5Stack ATOMS3 Lite", by: "server", problems: [], remaining: { hour: 11, day: 59 } });
    expect(text(r)).toContain("컴파일이 됐어요");
    expect(text(r)).toContain("보드에서 기대대로 도는지는 사람이 올려서 확인해야 해요");
    // 컴파일러에게 간 것: 보드 이름과 펌웨어 폴더의 소스뿐
    expect(seen).toHaveLength(1);
    expect(seen[0].fqbn).toBe("esp32:esp32:m5stack_atoms3:CDCOnBoot=cdc,PartitionScheme=default_8MB");
    expect(seen[0].files.map((f) => f.name).sort()).toEqual(["dalgeurak_firmware.ino", "dalgrak_pins.h"]);
    expect(Object.keys(seen[0]).sort()).toEqual(["files", "fqbn", "onStatus", "sketchName"]);
    // 요약에 남는다
    const last = (await a.tool("get_project")).structuredContent!.code.lastCompile;
    expect(last).toMatchObject({ ok: true, by: "ai", board: "M5Stack ATOMS3 Lite", problems: [], size: 30_000 });
    expect(ino).toBe("firmware/dalgeurak_firmware.ino");
    // 브라우저가 받아 가는 조각: ESP32-S3의 주소가 붙어 있다. 한 번 주면 지운다. 다른 사람은 못 받는다
    const jobId = r.structuredContent!.jobId as string;
    const other = await personWithCircuit("남의결과");
    expect((await binaryGet(get(`/api/helper/compile/${jobId}/binary`, cookie(other.token)), { params: Promise.resolve({ id: jobId }) })).status).toBe(404);
    const images = (await (await binaryGet(get(`/api/helper/compile/${jobId}/binary`, cookie(a.token)), { params: Promise.resolve({ id: jobId }) })).json()).images as Array<{ name: string; offset: number; base64: string }>;
    expect(images.map((i) => [i.name, i.offset])).toEqual([["bootloader.bin", 0], ["partitions.bin", 0x8000], ["boot_app0.bin", 0xe000], ["app.bin", 0x10000]]);
    expect(Buffer.from(images[3].base64, "base64").length).toBe(30_000);
    expect((await binaryGet(get(`/api/helper/compile/${jobId}/binary`, cookie(a.token)), { params: Promise.resolve({ id: jobId }) })).status).toBe(410);
  });

  it("secrets.h의 값은 AI가 읽을 때도, 컴파일러로 보낼 때도 가려진다", async () => {
    const seen: RunRequest[] = [];
    fakeCompiler(seen);
    const a = await personWithCircuit("비밀값");
    const ino = await mainIno(a);
    const dir = ino.slice(0, ino.lastIndexOf("/") + 1);
    await a.tool("code_write", { path: `${dir}secrets.h`, content: '#pragma once\n#define WIFI_PASS "hunter2-real"\n#define NODE 3\n' });
    await a.tool("code_edit", { path: ino, edits: [{ old: "void loop() {", new: '#include "secrets.h"\nvoid loop() {' }] });
    const read = text(await a.tool("code_read", { path: `${dir}secrets.h` }));
    expect(read).not.toContain("hunter2-real");
    expect(read).toContain('#define WIFI_PASS ""'); expect(read).toContain("#define NODE 3"); expect(read).toContain("값은 가렸어요");
    expect(text(await a.tool("code_search", { query: "WIFI_PASS" }))).not.toContain("hunter2-real");
    const edit = text(await a.tool("code_edit", { path: `${dir}secrets.h`, edits: [{ old: "#define NODE 3", new: "#define NODE 4" }] }));
    expect(edit).not.toContain("hunter2-real");
    expect(text(await a.tool("code_history", { path: `${dir}secrets.h` }))).not.toContain("hunter2-real");
    const r = await a.tool("code_compile");
    expect(r.isError).toBeFalsy();
    expect(JSON.stringify(seen.at(-1)!.files)).not.toContain("hunter2-real");
    expect(seen.at(-1)!.files.find((f) => f.name === "secrets.h")!.content).toContain('#define WIFI_PASS ""');
    expect(text(r)).toContain("컴파일에 넣지 않았어요");
  });

  it("컴파일 오류는 작업 공간의 파일·줄·그 줄의 내용과 함께 돌아온다", async () => {
    fakeCompiler();
    const a = await personWithCircuit("컴파일오류");
    const ino = await mainIno(a);
    const source = text(await a.tool("code_read", { path: ino }));
    const loopLine = Number(source.match(/^\s*(\d+)\| void loop\(\)/m)![1]);
    await a.tool("code_edit", { path: ino, edits: [{ old: "void loop() {", new: "void loop() {\n  BROKEN();" }] });
    const r = await a.tool("code_compile");
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ compiled: true, ok: false });
    expect(r.structuredContent!.problems).toEqual([{ path: ino, line: loopLine + 1, column: 3, message: "'BROKEN' was not declared in this scope", excerpt: "BROKEN();" }]);
    expect(text(r)).toContain(`- ${ino}:${loopLine + 1}:3 'BROKEN' was not declared in this scope`);
    expect(text(r)).toContain("> BROKEN();");
    expect(text(r)).toContain("code_read로 읽고 code_edit로 고친 뒤 다시 컴파일");
    const last = (await a.tool("get_project")).structuredContent!.code.lastCompile;
    expect(last).toMatchObject({ ok: false });
    expect(last.problems[0]).toMatchObject({ file: ino, line: loopLine + 1 });
  });

  it("도구가 멈춘 것은 '코드에 고칠 곳'으로 기록하지 않고, 원래 글을 AI에게 준다", async () => {
    setCompileRunner(async (): Promise<RunResult> => ({ ok: false, log: "pod.ino.cpp:1: fatal error: opening dependency file /b/pod.d: Invalid argument", files: [], isolation: "test" }));
    const a = await personWithCircuit("도구멈춤"); await a.tool("code_list", { projectId: a.projectId });
    const r = await a.tool("code_compile", { projectId: a.projectId });
    expect(r.isError).toBe(true); const text = r.content[0].text as string;
    expect(text).toContain("코드 문제가 아니에요"); expect(text).toContain("opening dependency file"); expect(text).not.toContain("고칠 곳");
    expect(JSON.stringify((await a.tool("code_list", { projectId: a.projectId })).structuredContent)).not.toContain('"ok":false');
    // 줄을 짚지 못한 진짜 실패도 컴파일러의 글이 그대로 간다
    setCompileRunner(async (): Promise<RunResult> => ({ ok: false, log: "Sketch uses 1500000 bytes\nSketch too big; see tips", files: [], isolation: "test" }));
    const big = (await a.tool("code_compile", { projectId: a.projectId })).content[0].text as string; expect(big).toContain("컴파일러의 글:"); expect(big).toContain("Sketch too big; see tips");
  });

  it("화면의 컴파일: 일 번호를 바로 받고, 결과는 본인만 읽는다. 오류에는 쉬운 말과 할 일이 붙는다", async () => {
    fakeCompiler();
    const a = await personWithCircuit("화면컴파일");
    const ino = await mainIno(a);
    await a.tool("code_edit", { path: ino, edits: [{ old: "void loop() {", new: "void loop() {\n  BROKEN();" }] });
    const started = await compilePost(post(`/api/code/${a.projectId}/compile`, {}, cookie(a.token)), ctx(a));
    expect(started.status).toBe(200);
    const { jobId } = await started.json();
    expect(jobId).toBeTruthy();
    const done = await (await compileGet(get(`/api/code/${a.projectId}/compile?job=${jobId}`, cookie(a.token)), ctx(a))).json();
    expect(done).toMatchObject({ status: "done", ok: false, board: "M5Stack ATOMS3 Lite", by: "server" });
    expect(done.problems[0]).toMatchObject({ path: ino, excerpt: "BROKEN();" });
    expect(done.problems[0].plain.length).toBeGreaterThan(5);
    expect(done.problems[0].next.length).toBeGreaterThan(5);
    expect(JSON.stringify(done)).not.toContain("base64");
    const other = await personWithCircuit("남의화면");
    expect((await compileGet(get(`/api/code/${a.projectId}/compile?job=${jobId}`, cookie(other.token)), ctx(a))).status).toBe(404);
    expect((await compilePost(post(`/api/code/${a.projectId}/compile`, {}, cookie(other.token)), ctx(a))).status).toBe(404);
    expect((await compilePost(post(`/api/code/${a.projectId}/compile`, {}, { ...cookie(a.token), origin: "https://evil.example" }), ctx(a))).status).toBe(403);
  });

  it("사람이 승인한 회로와 코드의 핀이 어긋나면 컴파일하지 않고 꼭 고칠 문제로 돌려준다", async () => {
    const seen = fakeCompiler();
    const a = await personWithCircuit("핀막힘");
    await a.tool("code_write", { path: "firmware/extra.h", content: "#define LED_PIN 34\n" });
    // 승인 전에는 알리기만 하고 컴파일은 된다
    expect((await a.tool("code_compile")).structuredContent).toMatchObject({ compiled: true, ok: true });
    await approveCircuit(a);
    const r = await a.tool("code_compile");
    expect(r.isError).toBeFalsy();
    expect(r.structuredContent).toMatchObject({ compiled: false, mustFix: true });
    expect(r.structuredContent!.pinProblems[0]).toContain("firmware/extra.h 1번째 줄");
    expect(text(r)).toContain("사람이 승인한 회로와 달라서 컴파일하지 않았어요");
    expect(seen).toHaveLength(1);
    const viaScreen = await compilePost(post(`/api/code/${a.projectId}/compile`, {}, cookie(a.token)), ctx(a));
    expect(viaScreen.status).toBe(409);
    expect(await viaScreen.json()).toMatchObject({ status: "refused", code: "pins" });
  });

  it("횟수 제한: 한 시간·하루 횟수를 넘으면 이유와 기다릴 시간을 말한다 (AI에게도 화면에도)", async () => {
    const seen = fakeCompiler();
    vi.stubEnv("CODE_COMPILE_PER_HOUR", "2");
    const a = await personWithCircuit("횟수");
    expect((await a.tool("code_compile")).structuredContent!.remaining).toEqual({ hour: 1, day: 59 });
    expect((await a.tool("code_compile")).structuredContent!.remaining).toEqual({ hour: 0, day: 58 });
    const third = await a.tool("code_compile");
    expect(third.isError).toBe(true);
    expect(text(third)).toContain("한 시간에 할 수 있는 컴파일 2번을 다 썼어요");
    expect(text(third)).toMatch(/약 \d+분 뒤에 다시 할 수 있어요/);
    expect(text(third)).toContain("여러 사람이 나눠 쓰기 때문에");
    expect(seen).toHaveLength(2);
    const viaScreen = await compilePost(post(`/api/code/${a.projectId}/compile`, {}, cookie(a.token)), ctx(a));
    expect(viaScreen.status).toBe(429);
    expect((await viaScreen.json()).reason).toContain("다 썼어요");
    // 다른 사람의 횟수는 따로 센다
    const b = await personWithCircuit("횟수-다른사람");
    expect((await b.tool("code_compile")).structuredContent).toMatchObject({ ok: true });
    // 하루 횟수
    vi.stubEnv("CODE_COMPILE_PER_HOUR", "50");
    vi.stubEnv("CODE_COMPILE_PER_DAY", "2");
    expect(text(await a.tool("code_compile"))).toContain("오늘 할 수 있는 컴파일 2번을 다 썼어요");
  });

  it("계정당 한 번에 하나: 앞선 컴파일이 도는 동안 같은 장치를 다시 부르면 그 일을 이어 기다린다", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let running = 0, peak = 0;
    setCompileRunner(async (request) => { running += 1; peak = Math.max(peak, running); await gate; running -= 1; return { ok: true, log: "", isolation: "test", files: [{ name: `${request.sketchName}.ino.bin`, data: new Uint8Array(10) }] }; });
    const a = await personWithCircuit("동시");
    const b = await personWithCircuit("동시-다른사람");
    await a.tool("code_list"); await b.tool("code_list");
    const first = a.tool("code_compile");
    await vi.waitFor(() => expect(running).toBe(1));
    // 두 번째는 새로 시작하지도, "바빠요"로 끝나지도 않는다: 같은 일의 상태가 온다
    vi.stubEnv("CODE_COMPILE_TOOL_WAIT_MS", "30");
    const second = await a.tool("code_compile");
    expect(second.isError).toBeFalsy();
    expect(second.structuredContent).toMatchObject({ compiled: false, running: true });
    vi.stubEnv("CODE_COMPILE_TOOL_WAIT_MS", "");
    // 다른 사람의 것은 받되, 서버 전체에서 동시에 하나만 돈다(줄을 선다)
    const others = b.tool("code_compile");
    await new Promise((resolve) => setTimeout(resolve, 60));
    expect(peak).toBe(1);
    release();
    expect((await first).structuredContent).toMatchObject({ ok: true });
    expect((await others).structuredContent).toMatchObject({ ok: true });
    expect(peak).toBe(1);
  });

  it("오래 걸리면 도는 중이라고 먼저 답하고, 다시 부르면 새로 시작하지 않고 끝난 결과를 준다", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    let runs = 0;
    setCompileRunner(async (request) => { runs += 1; if (runs === 1) await gate; return { ok: true, log: "", isolation: "test", files: [{ name: `${request.sketchName}.ino.bin`, data: new Uint8Array(10) }] }; });
    vi.stubEnv("CODE_COMPILE_TOOL_WAIT_MS", "30");
    const a = await personWithCircuit("오래걸림");
    const first = await a.tool("code_compile");
    expect(first.structuredContent).toMatchObject({ compiled: false, running: true });
    expect(text(first)).toMatch(/컴파일 중.*실패가 아니라/);
    // 목록과 프로젝트에서도 도는 중인 것이 보인다
    expect((await a.tool("code_list")).structuredContent!.compiling).toMatchObject({ by: "server" });
    expect(JSON.stringify((await a.tool("get_project")).structuredContent)).toContain("\"compiling\"");
    release();
    await vi.waitFor(async () => expect((await a.tool("code_list")).structuredContent!.compiling).toBeUndefined());
    const again = await a.tool("code_compile");
    expect(again.structuredContent).toMatchObject({ compiled: true, ok: true, jobId: first.structuredContent!.jobId });
    expect(runs).toBe(1);
    // 결과를 들은 뒤의 부름은 새 컴파일이다
    await a.tool("code_compile");
    expect(runs).toBe(2);
  });

  it("도는 동안 코드를 고쳤으면 옛 코드의 결과를 새 코드의 것으로 주지 않는다", async () => {
    let release!: () => void;
    const gate = new Promise<void>((resolve) => { release = resolve; });
    const seen: string[] = [];
    setCompileRunner(async (request) => { seen.push(JSON.stringify(request.files)); if (seen.length === 1) await gate; return { ok: true, log: "", isolation: "test", files: [{ name: `${request.sketchName}.ino.bin`, data: new Uint8Array(10) }] }; });
    vi.stubEnv("CODE_COMPILE_TOOL_WAIT_MS", "30");
    const a = await personWithCircuit("고침");
    await a.tool("code_compile");
    await a.tool("code_write", { path: "firmware/extra.h", content: "// 새 코드\n" });
    const mid = await a.tool("code_compile");
    expect(mid.structuredContent).toMatchObject({ running: true, sourceChanged: true });
    vi.stubEnv("CODE_COMPILE_TOOL_WAIT_MS", "2000");
    const waiting = a.tool("code_compile");
    await new Promise((r) => setTimeout(r, 30));
    release();
    expect((await waiting).structuredContent).toMatchObject({ compiled: true, ok: true });
    expect(seen).toHaveLength(2);
    expect(seen[1]).toContain("새 코드");
  });

  it("보드를 모르거나 펌웨어가 없으면 이유를 말한다", async () => {
    fakeCompiler();
    const a = await personWithCircuit("펌웨어없음");
    const ino = await mainIno(a);
    await a.tool("code_remove", { path: ino });
    expect(text(await a.tool("code_compile"))).toContain("컴파일할 Arduino 펌웨어(.ino)가 작업 공간에 없어요");
    await a.tool("code_write", { path: "firmware/main.py", content: "print(1)\n" });
    expect(text(await a.tool("code_compile"))).toContain("파이썬(MicroPython)이라 컴파일하지 않아요");
  });
});

describe("스펙 8·9 · 웹 안의 AI의 코딩 턴: 지침, 따로 둔 상한, 비용 표시", () => {
  async function say(token: string, body: Record<string, unknown>) {
    const response = await chat(post("/api/helper/chat", body, cookie(token)));
    const sent = await response.json();
    if (!response.ok) return { status: response.status, sent, events: [] as any[] };
    await serverTurnDone(sent.jobId);
    const read = await (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${sent.jobId}?from=0`, { headers: cookie(token) }), { params: Promise.resolve({ id: sent.jobId }) })).json();
    return { status: response.status, sent, events: read.events as any[] };
  }
  const lastToolResult = (request: ModelRequest) => JSON.stringify(request.messages.at(-1)?.content ?? "");

  it("코딩 턴의 상한 자리는 환경 변수로 따로 있다", () => {
    const base = turnLimits(false);
    expect(codingLimits(base)).toMatchObject({ maxToolCalls: 40, maxUsd: 1, maxMs: 420_000, maxTokensPerCall: base.maxTokensPerCall });
    vi.stubEnv("WEB_AI_CODING_MAX_TOOL_CALLS", "7"); vi.stubEnv("WEB_AI_CODING_MAX_USD", "0.25"); vi.stubEnv("WEB_AI_CODING_MAX_SECONDS", "90");
    expect(codingLimits(base)).toMatchObject({ maxToolCalls: 7, maxUsd: 0.25, maxMs: 90_000 });
    expect(turnLimits(false).maxToolCalls).toBe(base.maxToolCalls);
    expect(codingNote()).toContain("도구를 7번까지");
    // 코딩 턴: 코드 작업 공간이 있고, 소프트웨어 방이거나 방금 코드 화면을 열었거나 코드를 고쳤을 때
    const meta = (openedAt: string, updatedAt: string) => ({ codeSpace: { openedAt, updatedAt } as never });
    const now = Date.parse("2026-06-01T12:00:00Z");
    expect(isCodingTurn({}, "sw", now)).toBe(false);
    expect(isCodingTurn(meta("2026-06-01T08:00:00Z", "2026-06-01T08:00:00Z"), "sw", now)).toBe(true);
    expect(isCodingTurn(meta("2026-06-01T08:00:00Z", "2026-06-01T08:00:00Z"), "main", now)).toBe(false);
    expect(isCodingTurn(meta("2026-06-01T11:50:00Z", "2026-06-01T08:00:00Z"), "main", now)).toBe(true);
  });

  it("읽고, 작게 고치고, 컴파일 결과를 보고 다시 고치고, 한 일을 남긴다. 비용은 기존 방식대로 잔액에서 빠지고 '코딩'으로 적힌다", async () => {
    fakeCompiler();
    const a = await personWithCircuit("코딩턴", { webAi: true });
    const ino = await mainIno(a);
    const id = a.projectId;
    const seenResults: string[] = [];
    const model = scriptedModel([
      { tools: [{ name: "get_project", input: { projectId: id } }, { name: "code_search", input: { projectId: id, query: "void loop" } }], usage: { input: 3000, output: 200 } },
      { tools: [{ name: "code_edit", input: { projectId: id, path: ino, edits: [{ old: "void loop() {", new: "void loop() {\n  BROKEN();" }], note: "깜빡임을 넣어요" } }], usage: { input: 500, output: 300 } },
      { tools: [{ name: "code_compile", input: { projectId: id } }], usage: { input: 500, output: 100 } },
      (request) => { seenResults.push(lastToolResult(request)); return { tools: [{ name: "code_edit", input: { projectId: id, path: ino, edits: [{ old: "  BROKEN();", new: "  digitalWrite(PIN_LED, HIGH);" }] } }], usage: { input: 600, output: 300 } }; },
      { tools: [{ name: "code_compile", input: { projectId: id } }], usage: { input: 500, output: 100 } },
      (request) => { seenResults.push(lastToolResult(request)); return { tools: [{ name: "log_dev_progress", input: { projectId: id, summary: "LED를 켜는 줄을 넣고 컴파일을 확인했어요.", done: ["loop에 LED 켜기 추가", "컴파일 확인"], next: ["보드에 올려 LED 확인"], hardwareRequests: ["보드에 올린 뒤 가운데 LED가 켜지는지 봐 주세요"] } }], usage: { input: 500, output: 200 } }; },
      { text: "LED를 켜는 줄을 넣었고 컴파일이 됐어요. 코드 화면의 ‘보드에 올리기’로 올린 뒤 가운데 LED가 켜지는지 봐 주세요.", usage: { input: 500, output: 100 } }
    ]);
    setWebAiModelFactory(() => model);
    const before = (await ensureStartCredit(a.userId)).balanceUsd;
    const { status, events } = await say(a.token, { projectId: id, text: "LED를 켜 주세요", channel: "sw" });
    expect(status).toBe(200);
    // 지침: 코딩 턴 덧붙임이 턴마다 바뀌는 뒤쪽 블록에만 들어간다(앞쪽 캐시 블록은 그대로)
    const system = model.calls[0].system;
    expect(system.at(-1)!.text).toContain("# 코딩 턴");
    for (const phrase of ["작게 고친다", "컴파일 결과를 보고 고친다", "log_dev_progress로 남긴다", "무엇을 볼지 구체적으로", "달그락 서버에서 실행하지 않는다", "도구를 40번까지"]) expect(system.at(-1)!.text, phrase).toContain(phrase);
    expect(system[0].text).not.toContain("# 코딩 턴");
    // 코드 규칙 전문도 코딩 턴의 뒤쪽 블록에 붙는다(앞부분에는 싣지 않는다: lib/web-ai/tool-groups.ts)
    expect(system[0].text).not.toContain("## 달그락 안에서 코드 쓰기");
    expect(system.at(-1)!.text).toContain("## 달그락 안에서 코드 쓰기");
    // 모델은 컴파일 오류(파일·줄)를 도구 결과로 받고, 고친 뒤에는 성공을 받는다
    expect(seenResults[0]).toContain("컴파일 오류가 1개 있어요");
    expect(seenResults[0]).toContain(`${ino}:`);
    expect(seenResults[1]).toContain("컴파일이 됐어요");
    // 도구 호출 7번: 보통 턴의 상한(16)이 아니라 코딩 턴의 상한으로 돈다
    const done = events.find((e) => e.type === "done");
    expect(done.text).toContain("LED를 켜는 줄을 넣었고");
    // 코드가 실제로 바뀌었고 기록에 AI의 묶음으로 남는다
    expect(text(await a.tool("code_read", { path: ino }))).toContain("digitalWrite(PIN_LED, HIGH);");
    const history = (await a.tool("code_history", { path: ino })).structuredContent!.changes;
    expect(history.slice(0, 2).map((c: { by: string; op: string }) => [c.by, c.op])).toEqual([["ai", "edit"], ["ai", "edit"]]);
    expect(history[0].batch).toBe(history[1].batch);
    // 비용: 쓴 만큼 잔액에서 빠지고, 줄에 '코딩'이 적힌다
    const usage = events.find((e) => e.type === "usage");
    const expected = (6100 * 2 + 1300 * 10) / 1_000_000;
    expect(usage.usd).toBeCloseTo(expected, 6);
    const after = await balanceOf(a.userId);
    expect(after.balanceUsd).toBeCloseTo(before - expected, 6);
    expect(after.lines.at(-1)!.what).toContain("소프트웨어 방");
    expect(after.lines.at(-1)!.what).toContain("도구 7번");
    expect(after.lines.at(-1)!.what).toContain("· 코딩");
  });

  it("코딩 턴의 도구 상한에 닿으면 멈추고 사람에게 넘긴다. 코드 작업 공간이 없는 대화는 코딩 턴이 아니다", async () => {
    fakeCompiler();
    const a = await personWithCircuit("코딩상한", { webAi: true });
    const plain = scriptedModel([{ text: "네" }]);
    setWebAiModelFactory(() => plain);
    await say(a.token, { projectId: a.projectId, text: "안녕하세요", channel: "sw" });
    expect(plain.calls[0].system.at(-1)!.text).not.toContain("# 코딩 턴");

    await a.tool("code_list");
    vi.stubEnv("WEB_AI_CODING_MAX_TOOL_CALLS", "3");
    const forever = scriptedModel([{ text: "파일을 볼게요.", tools: [{ name: "code_list", input: { projectId: a.projectId } }], usage: { input: 100, output: 10 } }]);
    setWebAiModelFactory(() => forever);
    const { events } = await say(a.token, { projectId: a.projectId, text: "계속 고쳐 주세요", channel: "sw" });
    expect(forever.calls[0].system.at(-1)!.text).toContain("도구를 3번까지");
    expect(forever.calls.length).toBeLessThanOrEqual(4);
    expect(events.find((e) => e.type === "done").text).toMatch(/이어서/);
    expect((await balanceOf(a.userId)).lines.at(-1)!.what).toContain("상한에서 멈춤");
  });

  it("컴파일 횟수 제한에 걸리면 그 이유가 모델에게 거절로 돌아간다", async () => {
    fakeCompiler();
    vi.stubEnv("CODE_COMPILE_PER_HOUR", "1");
    const a = await personWithCircuit("코딩횟수", { webAi: true });
    await a.tool("code_compile");
    let refusal = "";
    setWebAiModelFactory(() => scriptedModel([
      { tools: [{ name: "code_compile", input: { projectId: a.projectId } }] },
      (request) => { refusal = lastToolResult(request); return { text: "이번 시간의 컴파일 횟수를 다 써서 지금은 컴파일하지 못했어요. 잠시 뒤에 다시 할게요." }; }
    ]));
    const { events } = await say(a.token, { projectId: a.projectId, text: "컴파일해 주세요", channel: "sw" });
    expect(refusal).toContain("[거절됨]");
    expect(refusal).toContain("한 시간에 할 수 있는 컴파일 1번을 다 썼어요");
    expect(events.find((e) => e.type === "done").text).toContain("횟수를 다 써서");
  });
});

// 진짜 툴체인이 있을 때만: 설계에서 채운 시작 펌웨어가 그대로 컴파일되는지(도구 → 가둔 arduino-cli → 올리기용 조각)
const TOOL = process.env.DALGRAK_REAL_TOOLCHAIN ?? "";
describe.skipIf(!TOOL || !existsSync(`${TOOL}/bin/arduino-cli`))("진짜 툴체인 · 시작 펌웨어가 그대로 컴파일된다", () => {
  it("code_compile → 가둔 arduino-cli → 주소가 붙은 조각", async () => {
    setCompileRunner(null);
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", TOOL);
    const a = await personWithCircuit("진짜컴파일");
    const r = await a.tool("code_compile");
    expect(r.isError, text(r)).toBeFalsy();
    expect(r.structuredContent, text(r)).toMatchObject({ compiled: true, ok: true, by: "server" });
    expect(r.structuredContent!.images.map((i: { name: string }) => i.name)).toEqual(["bootloader.bin", "partitions.bin", "boot_app0.bin", "app.bin"]);
    const ino = await mainIno(a);
    await a.tool("code_edit", { path: ino, edits: [{ old: "void loop() {", new: "void loop() {\n  notAFunction();" }] });
    const bad = await a.tool("code_compile");
    expect(bad.structuredContent).toMatchObject({ ok: false });
    expect(bad.structuredContent!.problems[0]).toMatchObject({ path: ino, excerpt: "notAFunction();" });
    vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", "");
  }, 600_000);
});
