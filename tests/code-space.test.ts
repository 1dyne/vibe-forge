import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { inflateRawSync } from "node:zlib";
import { GET as codeGet, POST as codePost } from "../apps/web/app/api/code/[projectId]/route";
import { GET as zipGet } from "../apps/web/app/api/code/[projectId]/zip/route";
import { highlight, langOf } from "../apps/web/lib/code-space/highlight";
import { CodeError, cleanPath, diffLines, diffText, editFile, emptySpace, readFile as readCode, revertBatch, revertChange, searchFiles, writeFile } from "../apps/web/lib/code-space/ops";
import { BRIDGE_SHIM, PREVIEW_ALLOW, PREVIEW_CSP, PREVIEW_SANDBOX, buildPreview, previewEntries } from "../apps/web/lib/code-space/preview";
import { NOT_RUN_HERE, runGuide } from "../apps/web/lib/code-space/run-guide";
import { loadSpace, rawStored } from "../apps/web/lib/code-space/store";
import { deleteOwnerData, deleteProject, getProject } from "../apps/web/lib/local-project-store";
import { SERVER_INSTRUCTIONS, TOOLS } from "../apps/web/lib/mcp-tools";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { toolList } from "../apps/web/lib/web-ai/prompt";
import { workbenchItems } from "../apps/web/lib/workbench";
import { approveCircuit, cookie, get, mcp, personWithCircuit, post, seedCircuit, type Person } from "./code-kit";

// 코드 작업 공간: 저장(암호화·소유자·삭제·상한), AI 도구(목록·읽기·쓰기·부분 고치기·지우기·찾기·되돌리기),
// 하드웨어와 묶기(시작 파일·설계 변경·핀 어긋남), 화면 API, 미리보기 가두기, 실행 안내, 묶음 내려받기.
// 컴파일과 웹 안의 AI의 코딩 턴은 tests/code-compile.test.ts.

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-code-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-code-space-0123456789abcdef");
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => resetRateLimits());

const text = (r: { content: Array<{ text: string }> }) => r.content[0].text;
const ctx = (p: Person) => ({ params: Promise.resolve({ projectId: p.projectId }) });
const screen = async (p: Person) => (await codeGet(get(`/api/code/${p.projectId}`, cookie(p.token)), ctx(p))).json();
const act = async (p: Person, body: Record<string, unknown>) => { const r = await codePost(post(`/api/code/${p.projectId}`, body, cookie(p.token)), ctx(p)); return { status: r.status, body: await r.json() }; };
const LONG = Array.from({ length: 120 }, (_, i) => `int value${i} = ${i};`).join("\n") + "\n";

describe("스펙 1 · 파일 묶음을 서버에 둔다: 암호화, 소유자 검사, 삭제, 상한", () => {
  it("저장된 것은 봉인돼 있어 파일 이름도 내용도 보이지 않고, 프로젝트 안의 열쇠로만 열린다", async () => {
    const a = await personWithCircuit("암호화");
    expect((await a.tool("code_write", { path: "web/secret-notes.js", content: "const MARKER_PLAIN_TEXT = 1;\n" })).isError).toBeFalsy();
    const stored = await rawStored(a.projectId);
    expect(stored!.ownerId).toBe(a.userId);
    expect(stored!.sealed).not.toContain("MARKER_PLAIN_TEXT");
    expect(stored!.sealed).not.toContain("secret-notes");
    // 디스크에 놓인 파일 어디에도 평문이 없다(프로젝트 저장소 포함)
    for (const dir of [folder, `${path.join(folder, "projects.json")}.code-spaces`]) for (const name of await readdir(dir)) { const full = path.join(dir, name); const body = await readFile(full, "utf8").catch(() => ""); expect(body, name).not.toContain("MARKER_PLAIN_TEXT"); }
    // 열쇠는 그 사람의 금고 안에서만 읽힌다
    expect((await getProject(a.projectId))?.codeSpace).toBeUndefined();
    const key = await a.inVault(async () => (await getProject(a.projectId))!.codeSpace!.key);
    const space = await loadSpace(a.projectId, key);
    expect(space!.files.find((f) => f.path === "web/secret-notes.js")!.content).toContain("MARKER_PLAIN_TEXT");
    // 다른 열쇠로는 열리지 않는다
    await expect(loadSpace(a.projectId, Buffer.alloc(32, 7).toString("base64"))).rejects.toThrow();
  });

  it("다른 사람은 도구로도 화면 API로도 내 코드를 열지 못한다", async () => {
    const a = await personWithCircuit("주인");
    const b = await personWithCircuit("남");
    await a.tool("code_write", { path: "web/a.js", content: "let mine = 1;\n" });
    for (const name of ["code_list", "code_read", "code_search", "code_history", "code_compile"]) {
      const r = await mcp(b.token, name, { projectId: a.projectId, ...(name === "code_read" ? { path: "web/a.js" } : name === "code_search" ? { query: "mine" } : {}) });
      expect(r.isError, name).toBe(true);
      expect(text(r)).not.toContain("mine");
    }
    expect((await codeGet(get(`/api/code/${a.projectId}`, cookie(b.token)), ctx(a))).status).toBe(404);
    expect((await codePost(post(`/api/code/${a.projectId}`, { action: "write", path: "web/a.js", content: "x" }, cookie(b.token)), ctx(a))).status).toBe(404);
    expect((await zipGet(get(`/api/code/${a.projectId}/zip`, cookie(b.token)), ctx(a))).status).toBe(404);
    expect((await codeGet(get(`/api/code/${a.projectId}`), ctx(a))).status).toBe(401);
    // 다른 출처에서 온 쓰기는 받지 않는다
    expect((await codePost(post(`/api/code/${a.projectId}`, { action: "create" }, { ...cookie(a.token), origin: "https://evil.example" }), ctx(a))).status).toBe(403);
  });

  it("프로젝트를 지우거나 탈퇴하면 파일 묶음도 지워진다", async () => {
    const a = await personWithCircuit("지우는사람");
    await a.tool("code_list");
    expect(await rawStored(a.projectId)).not.toBeNull();
    expect(await a.inVault(() => deleteProject(a.projectId, a.userId))).toBe(true);
    expect(await rawStored(a.projectId)).toBeNull();

    const b = await personWithCircuit("탈퇴하는사람");
    await b.tool("code_list");
    expect(await rawStored(b.projectId)).not.toBeNull();
    await deleteOwnerData(b.userId);
    expect(await rawStored(b.projectId)).toBeNull();
  });

  it("크기와 파일 수에 상한이 있고, 글 파일만 둘 수 있고, 경로는 작업 공간 밖으로 나가지 못한다", async () => {
    const a = await personWithCircuit("상한");
    vi.stubEnv("CODE_SPACE_MAX_FILE_BYTES", "2000");
    const big = await a.tool("code_write", { path: "web/big.js", content: "x".repeat(2500) });
    expect(big.isError).toBe(true);
    expect(text(big)).toContain("파일 하나는 2KB까지");
    vi.stubEnv("CODE_SPACE_MAX_FILE_BYTES", "");
    vi.stubEnv("CODE_SPACE_MAX_BYTES", "6000");
    const total = await a.tool("code_write", { path: "web/total.js", content: "y".repeat(5000) });
    expect(text(total)).toContain("모두 합쳐 6KB까지");
    vi.stubEnv("CODE_SPACE_MAX_BYTES", "");
    const count = (await a.tool("code_list")).structuredContent!.files.length;
    vi.stubEnv("CODE_SPACE_MAX_FILES", String(count));
    expect(text(await a.tool("code_write", { path: "web/one-more.js", content: "1" }))).toContain(`파일은 ${count}개까지`);
    vi.stubEnv("CODE_SPACE_MAX_FILES", "");
    for (const bad of ["../etc/passwd", "/etc/passwd", "web/../../x.js", ".git/config", "a/b/c/d/e/f/g.js", "web/한글.js", "web/pic.png", "fw/app.bin"]) expect((await a.tool("code_write", { path: bad, content: "x" })).isError, bad).toBe(true);
    expect((await a.tool("code_write", { path: "web/nul.js", content: "a\u0000b" })).isError).toBe(true);
    expect(cleanPath("./web//index.html")).toBe("web/index.html");
    // 되돌리기 기록에도 상한이 있다: 오래된 것부터 버린다
    const space = emptySpace();
    for (let i = 0; i < 140; i++) writeFile(space, "a.txt", `v${i}`, "person", { overwrite: true });
    expect(space.changes.length).toBe(120);
    expect(() => revertChange(space, "c1", "person")).toThrow(CodeError);
  });
});

describe("스펙 2 · AI 도구: 목록·읽기(줄 범위)·새로 쓰기·부분 고치기·지우기·찾기, 되돌리기", () => {
  it("세 경로가 같은 도구를 쓴다: TOOLS에 있고 웹 안의 AI의 도구 목록에도 있다", () => {
    const names = ["code_list", "code_read", "code_write", "code_edit", "code_remove", "code_search", "code_history", "code_revert", "code_compile"];
    for (const name of names) {
      expect(TOOLS.some((t) => t.name === name), name).toBe(true);
      expect(toolList().some((t) => t.name === name), name).toBe(true);
    }
    for (const name of ["code_list", "code_read", "code_search", "code_history"]) expect(TOOLS.find((t) => t.name === name)!.annotations?.readOnlyHint).toBe(true);
  });

  it("쓰고, 줄 범위로 읽고, 정확한 문자열로 고치고, 찾고, 지우고, 되돌린다", async () => {
    const a = await personWithCircuit("도구");
    const made = await a.tool("code_write", { path: "web/app.js", content: "const a = 1;\nconst b = 2;\nconst c = 3;\nconsole.log(a + b);\n" });
    expect(made.structuredContent).toMatchObject({ path: "web/app.js", created: true, added: 4 });
    const read = await a.tool("code_read", { path: "web/app.js", from: 2, to: 3 });
    expect(text(read)).toContain("2| const b = 2;\n3| const c = 3;");
    expect(text(read)).not.toContain("const a = 1");
    expect(read.structuredContent).toMatchObject({ from: 2, to: 3, totalLines: 4 });

    const edited = await a.tool("code_edit", { path: "web/app.js", edits: [{ old: "console.log(a + b);", new: "console.log(a + b + c);" }], note: "c도 더해요" });
    expect(edited.structuredContent).toMatchObject({ replaced: 1, added: 1, removed: 1 });
    expect(text(edited)).toContain("-   4| console.log(a + b);");
    expect(text(edited)).toContain("+   4| console.log(a + b + c);");

    const found = await a.tool("code_search", { query: "CONST B" });
    expect(found.structuredContent!.hits).toEqual([{ path: "web/app.js", line: 2, text: "const b = 2;" }]);
    expect((await a.tool("code_search", { query: "const [ab] =", regex: true })).structuredContent!.hits).toHaveLength(2);
    expect(text(await a.tool("code_search", { query: "없는말" }))).toContain("찾지 못했어요");

    const gone = await a.tool("code_remove", { path: "web/app.js" });
    expect((await a.tool("code_read", { path: "web/app.js" })).isError).toBe(true);
    expect(text(await a.tool("code_read", { path: "web/app.jss" }))).toContain("파일이 없어요");
    // 지운 것을 되살린다 → 고친 뒤의 내용으로 돌아온다
    await a.tool("code_revert", { changeId: gone.structuredContent!.changeId });
    expect(text(await a.tool("code_read", { path: "web/app.js" }))).toContain("a + b + c");
    // 고치기 전으로 되돌린다
    await a.tool("code_revert", { changeId: edited.structuredContent!.changeId });
    expect(text(await a.tool("code_read", { path: "web/app.js" }))).toContain("4| console.log(a + b);");
    const history = await a.tool("code_history", { path: "web/app.js" });
    expect(history.structuredContent!.changes.map((c: { op: string }) => c.op)).toEqual(["revert", "revert", "delete", "edit", "create"]);
    expect((await a.tool("code_revert", {})).isError).toBe(true);
    expect((await a.tool("code_revert", { changeId: "c9999" })).isError).toBe(true);
  });

  it("부분 고치기는 정확히 맞을 때만 바꾼다: 없으면·여러 번 나오면 이유를 말하고 아무것도 바꾸지 않는다", async () => {
    const a = await personWithCircuit("치환");
    await a.tool("code_write", { path: "fw/x.cpp", content: "void a() {\n  go(1);\n}\nvoid b() {\n  go(1);\n}\n" });
    const none = await a.tool("code_edit", { path: "fw/x.cpp", edits: [{ old: "go(1) ;", new: "go(2);" }] });
    expect(none.isError).toBe(true);
    expect(text(none)).toContain("그대로는 없어요");
    const near = await a.tool("code_edit", { path: "fw/x.cpp", edits: [{ old: "go(1);\n  }", new: "x" }] });
    expect(text(near)).toMatch(/2, 5번째 줄이 비슷해요/);
    const many = await a.tool("code_edit", { path: "fw/x.cpp", edits: [{ old: "go(1);", new: "go(2);" }] });
    expect(many.isError).toBe(true);
    expect(text(many)).toContain("2번 나와요(2, 5번째 줄)");
    // 둘 가운데 하나라도 안 맞으면 앞의 것도 바뀌지 않는다
    const half = await a.tool("code_edit", { path: "fw/x.cpp", edits: [{ old: "void a()", new: "void first()" }, { old: "없는 글", new: "y" }] });
    expect(half.isError).toBe(true);
    expect(text(await a.tool("code_read", { path: "fw/x.cpp" }))).toContain("void a()");
    // 앞뒤 줄을 넣어 한 곳만 가리키거나, all로 전부 바꾼다
    expect((await a.tool("code_edit", { path: "fw/x.cpp", edits: [{ old: "void b() {\n  go(1);", new: "void b() {\n  go(3);" }] })).isError).toBeFalsy();
    const all = await a.tool("code_edit", { path: "fw/x.cpp", edits: [{ old: "go(", new: "run(", all: true }] });
    expect(all.structuredContent!.replaced).toBe(2);
    expect((await a.tool("code_edit", { path: "fw/x.cpp", edits: [{ old: "run(1)", new: "run(1)" }] })).isError).toBe(true);
  });

  it("긴 파일은 통째로 다시 쓰지 못한다: 부분 고치기로 돌려보낸다 (이유를 적으면 된다)", async () => {
    const a = await personWithCircuit("긴파일");
    expect((await a.tool("code_write", { path: "fw/long.h", content: LONG })).isError).toBeFalsy();
    const again = await a.tool("code_write", { path: "fw/long.h", content: LONG.replace("value7 = 7", "value7 = 70") });
    expect(again.isError).toBe(true);
    expect(text(again)).toContain("code_edit로 바꿀 부분만");
    expect((await a.tool("code_write", { path: "fw/long.h", content: "int x;\n", overwrite: true })).isError).toBe(true);
    expect((await a.tool("code_write", { path: "fw/long.h", content: "int x;\n", overwrite: true, note: "쓰지 않는 값을 모두 걷어내요" })).isError).toBeFalsy();
    // 짧은 파일은 그대로 다시 쓸 수 있고, 같은 내용이면 바뀐 것이 없다고 말한다
    expect((await a.tool("code_write", { path: "fw/long.h", content: "int y;\n" })).isError).toBeFalsy();
    expect(text(await a.tool("code_write", { path: "fw/long.h", content: "int y;\n" }))).toContain("이미 같은 내용");
    // 읽기도 한 번에 400줄까지만 돌려준다
    const space = emptySpace();
    writeFile(space, "big.txt", Array.from({ length: 900 }, (_, i) => `줄 ${i + 1}`).join("\n"), "person");
    const part = readCode(space, "big.txt");
    expect(part).toMatchObject({ from: 1, to: 400, totalLines: 900, truncated: true });
    expect(readCode(space, "big.txt", 880).to).toBe(900);
  });

  it("한 턴에 이어서 바꾼 것은 한 묶음이고, 묶음을 통째로 되돌릴 수 있다", () => {
    const space = emptySpace();
    const t0 = new Date("2026-01-01T00:00:00Z");
    writeFile(space, "a.txt", "1\n", "person", { now: t0 });
    writeFile(space, "b.txt", "1\n", "person", { now: t0 });
    const later = new Date(t0.getTime() + 60_000);
    editFile(space, "a.txt", [{ old: "1", new: "2" }], "ai", { now: later });
    editFile(space, "a.txt", [{ old: "2", new: "3" }], "ai", { now: later });
    writeFile(space, "c.txt", "new\n", "ai", { now: later });
    const batch = space.changes.at(-1)!.batch;
    expect(space.changes.filter((c) => c.batch === batch)).toHaveLength(3);
    revertBatch(space, batch, "person", new Date(later.getTime() + 1000));
    expect(space.files.map((f) => [f.path, f.content])).toEqual([["a.txt", "1\n"], ["b.txt", "1\n"]]);
    expect(diffLines("a\nb\nc", "a\nB\nc").map((l) => l.kind)).toEqual(["same", "del", "add", "same"]);
    expect(diffText(null, "x\ny")).toBe("+   1| x\n+   2| y");
    expect(searchFiles(space, "1").hits).toHaveLength(2);
  });
});

describe("스펙 3 · 화면이 쓰는 자리: 파일·AI가 바꾼 줄·되돌리기·직접 고치기·zip", () => {
  it("작업대에 '코드'가 있고, 만들기 전에는 없다고 답하고, 만들면 파일과 요약이 온다", async () => {
    const a = await personWithCircuit("화면");
    const project = await a.inVault(async () => (await getProject(a.projectId))!);
    expect(workbenchItems(project).some((i) => i.id === "document:code" && i.kind === "code")).toBe(true);
    expect(await screen(a)).toEqual({ exists: false });
    const made = await act(a, { action: "create" });
    expect(made.status).toBe(200);
    expect(made.body.files.map((f: { path: string }) => f.path)).toEqual(expect.arrayContaining(["README.md", "firmware/dalgrak_pins.h"]));
    expect(made.body.project.codeSpace.files).toBe(made.body.files.length);
    expect(made.body.limits).toMatchObject({ maxFiles: 200 });
    expect(made.body.compiler).toMatchObject({ perHour: 12, perDay: 60 });
  });

  it("AI가 이번 턴에 바꾼 것이 파일마다 전·후로 오고, 사람이 묶음째로 또는 파일 하나만 되돌린다", async () => {
    const a = await personWithCircuit("바뀐줄");
    await act(a, { action: "create" });
    await act(a, { action: "write", path: "web/index.html", content: "<h1>저울</h1>\n<p id=\"w\">0</p>\n" });
    await a.tool("code_edit", { path: "web/index.html", edits: [{ old: "<h1>저울</h1>", new: "<h1>재고 저울</h1>" }] });
    await a.tool("code_write", { path: "web/app.js", content: "console.log('hi');\n" });
    const s = await screen(a);
    expect(s.aiBatch.files.map((f: { path: string }) => f.path).sort()).toEqual(["web/app.js", "web/index.html"]);
    const html = s.aiBatch.files.find((f: { path: string }) => f.path === "web/index.html");
    expect(html.before).toContain("<h1>저울</h1>");
    expect(html.after).toContain("<h1>재고 저울</h1>");
    expect(diffLines(html.before, html.after).filter((l) => l.kind === "add").map((l) => l.newNo)).toEqual([1]);
    expect(s.changes[0]).toMatchObject({ by: "ai", path: "web/app.js", op: "create" });
    // 파일 하나만 되돌리기
    const one = await act(a, { action: "revert", changeId: html.firstChangeId });
    expect(one.body.files.find((f: { path: string }) => f.path === "web/index.html").content).toContain("<h1>저울</h1>");
    // 묶음째 되돌리기: 새로 만든 파일은 사라진다
    const all = await act(a, { action: "revert", batch: s.aiBatch.batch });
    expect(all.body.files.some((f: { path: string }) => f.path === "web/app.js")).toBe(false);
    expect((await act(a, { action: "revert" })).status).toBe(400);
  });

  it("사람이 직접 고친 것도 같은 기록에 남고, AI가 그 내용을 읽는다. 사람은 긴 파일도 통째로 저장할 수 있다", async () => {
    const a = await personWithCircuit("직접");
    await act(a, { action: "create" });
    expect((await act(a, { action: "write", path: "fw/long.h", content: LONG })).status).toBe(200);
    const saved = await act(a, { action: "write", path: "fw/long.h", content: LONG.replace("value7 = 7", "value7 = 77") });
    expect(saved.status).toBe(200);
    expect(saved.body.changes[0]).toMatchObject({ by: "person", path: "fw/long.h", op: "write", added: 1, removed: 1 });
    expect(text(await a.tool("code_read", { path: "fw/long.h", from: 8, to: 8 }))).toContain("value7 = 77");
    expect(text(await a.tool("code_list"))).toContain("fw/long.h · 120줄 · 사람이 고침");
    expect((await act(a, { action: "write", path: "../x", content: "" })).status).toBe(409);
    expect((await act(a, { action: "delete", path: "fw/long.h" })).body.files.some((f: { path: string }) => f.path === "fw/long.h")).toBe(false);
    expect((await act(a, { action: "nope" })).status).toBe(400);
  });

  it("묶음 내려받기: 모든 파일과 실행 안내, 웹 화면이 있으면 기기 연결 스크립트가 zip에 들어 있다", async () => {
    const a = await personWithCircuit("묶음");
    await a.tool("code_write", { path: "web/index.html", content: "<script src=\"dalgrak-device.js\"></script><h1>한글 제목</h1>\n" });
    await a.tool("code_write", { path: "server/main.py", content: "print('hi')\n" });
    const response = await zipGet(get(`/api/code/${a.projectId}/zip`, cookie(a.token)), ctx(a));
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toBe("application/zip");
    expect(response.headers.get("content-disposition")).toContain("attachment");
    const zip = Buffer.from(await response.arrayBuffer());
    // 가운데 목록을 읽어 파일을 꺼낸다
    const entries = new Map<string, string>();
    let at = zip.readUInt32LE(zip.length - 6);
    for (let i = 0; i < zip.readUInt16LE(zip.length - 12); i++) {
      expect(zip.readUInt32LE(at)).toBe(0x02014b50);
      const method = zip.readUInt16LE(at + 10), size = zip.readUInt32LE(at + 20), nameLength = zip.readUInt16LE(at + 28), local = zip.readUInt32LE(at + 42);
      const name = zip.subarray(at + 46, at + 46 + nameLength).toString("utf8");
      const start = local + 30 + zip.readUInt16LE(local + 26) + zip.readUInt16LE(local + 28);
      const body = zip.subarray(start, start + size);
      entries.set(name, (method === 8 ? inflateRawSync(body) : body).toString("utf8"));
      at += 46 + nameLength;
    }
    expect([...entries.keys()]).toEqual(expect.arrayContaining(["web/index.html", "server/main.py", "firmware/dalgrak_pins.h", "README.md", "web/dalgrak-device.js", "실행-안내.txt"]));
    expect(entries.get("web/index.html")).toContain("한글 제목");
    expect(entries.get("web/dalgrak-device.js")).toContain("navigator.serial");
    expect(entries.get("실행-안내.txt")).toContain("python3 main.py");
  });

  it("가벼운 문법 색: 주석·문자열·숫자·예약어·전처리 줄을 가린다", () => {
    expect(langOf("firmware/a.ino")).toBe("c");
    expect(langOf("web/a.html")).toBe("html");
    const rows = highlight('#include "x.h" // 핀\nint led = 13; /* 여러\n줄 */ return "a//b";\n', "c");
    expect(rows[0].map((t) => t.kind)).toEqual(["pre", "comment"]);
    expect(rows[1].find((t) => t.text === "int")!.kind).toBe("keyword");
    expect(rows[1].find((t) => t.text === "13")!.kind).toBe("number");
    expect(rows[1].at(-1)).toMatchObject({ kind: "comment", text: "/* 여러" });
    expect(rows[2][0]).toMatchObject({ kind: "comment", text: "줄 */" });
    expect(rows[2].find((t) => t.kind === "string")!.text).toBe('"a//b"');
    // 조각을 이으면 원래 줄이 된다
    for (const [lang, src] of [["js", "const s = `a ${b}`; // c"], ["py", "x = 'a#b'  # 주석"], ["html", '<a href="x">글</a><!-- 주석 -->'], ["css", "a{color:#fff} /* c */"]] as const) expect(highlight(src, lang)[0].map((t) => t.text).join("")).toBe(src);
  });
});

describe("스펙 4 · 하드웨어와 묶기: 시작 파일, 설계 변경 알림, 핀 어긋남", () => {
  const MSG = { id: "weight", direction: "device_to_app", prefix: "w=", description: "무게", fields: [{ name: "w", type: "float", unit: "g" }], example: "w=12.5" };

  it("처음 만들 때 설계에서 시작 파일이 채워진다: 핀 정의, 메시지 형식 코드, SPEC.md, 달그락이 만든 펌웨어", async () => {
    const a = await personWithCircuit("시작파일");
    expect((await a.tool("set_data_contract", { contract: { transport: "serial", format: "kv", baud: 115200, messages: [MSG] } })).isError, "약속").toBeFalsy();
    const spec = await a.tool("write_dev_spec", { title: "무게 보기 웹", goal: "무게를 화면에서 본다", whyCode: "숫자를 눈으로 보려고", pieces: [{ name: "웹 화면", kind: "web", purpose: "무게 표시" }], features: [{ name: "무게 보기", detail: "숫자로" }], acceptance: ["올리면 숫자가 바뀐다"], outOfScope: [], dataInterface: { transport: "serial", format: "w=12.5" }, stack: [{ name: "HTML", reason: "설치가 없어요" }], learningSteps: [{ step: "폴더", explain: "만들기" }], recommendedTool: "claude_code" });
    expect(spec.isError, text(spec)).toBeFalsy();
    const list = await a.tool("code_list");
    expect(text(list)).toContain("코드 작업 공간을 새로 만들고 설계에서 시작 파일을 채웠어요");
    const paths = list.structuredContent!.files.map((f: { path: string }) => f.path);
    expect(paths).toEqual(expect.arrayContaining(["firmware/dalgrak_pins.h", "firmware/contract.h", "web/contract.ts", "SPEC.md", "README.md"]));
    expect(paths.some((p: string) => /^firmware\/.+\.ino$/.test(p))).toBe(true);
    const pins = text(await a.tool("code_read", { path: "firmware/dalgrak_pins.h" }));
    expect(pins).toContain("#define PIN_LED 35");
    expect(pins).toContain("#define PIN_HX_SCK 5");
    expect(pins).toContain("아직 확정하지 않은 회로의 핀이에요");
    expect(text(await a.tool("code_read", { path: "firmware/contract.h" }))).toContain("send_weight(");
    expect(text(await a.tool("code_read", { path: "SPEC.md" }))).toContain("무게 보기 웹");
    // 펌웨어는 핀 번호를 직접 적지 않고 핀 정의 파일을 쓴다
    const ino = list.structuredContent!.firmware.main as string;
    const source = text(await a.tool("code_read", { path: ino }));
    expect(source).toContain('#include "dalgrak_pins.h"');
    expect(source).not.toMatch(/const int PIN_LED = 35/);
    // 시작 파일은 '달그락이 설계에서 만든 파일'로 표시된다
    expect(text(list)).toContain("firmware/dalgrak_pins.h · 10줄 · 달그락이 설계에서 만든 파일");
  });

  it("회로의 핀이 바뀌면 get_project와 도구 결과에 알림이 뜨고, 서버가 핀 정의를 다시 만들어 차이를 남긴다", async () => {
    const a = await personWithCircuit("핀변경");
    await a.tool("code_list");
    const ino = (await a.tool("code_list")).structuredContent!.firmware.main as string;
    const circuit = await seedCircuit();
    const led = circuit.blueprint.pinAssignments.find((p: { symbol: string }) => p.symbol === "LED");
    led.pin = 38;
    const changed = await a.tool("submit_circuit", circuit);
    expect(changed.isError, text(changed)).toBeFalsy();

    // 아직 코드 화면을 열지 않았어도 get_project가 알려 준다
    const brief = (await a.tool("get_project")).structuredContent!.code;
    expect(brief.designChanged).toEqual(["회로의 핀 배치"]);
    expect(brief.designChangedText).toContain("설계가 바뀌었어요");
    expect(brief.designChangedText).toContain("이 파일들을 다시 확인하세요");
    expect(brief.recheck.map((r: { path: string }) => r.path)).toContain(ino);

    // 작업 공간을 여는 순간 서버가 핀 정의를 다시 만든다
    const list = await a.tool("code_list");
    expect(text(list)).toContain("서버가 만든 파일(핀 정의·약속 코드)을 다시 만들었어요");
    expect(text(list)).toContain("설계가 바뀌었어요(회로의 핀 배치). 이 파일들을 다시 확인하세요: firmware/dalgrak_pins.h");
    expect(list.structuredContent!.recheck.map((r: { path: string }) => r.path)).toEqual(expect.arrayContaining(["firmware/dalgrak_pins.h", ino]));
    expect(text(await a.tool("code_read", { path: "firmware/dalgrak_pins.h" }))).toContain("#define PIN_LED 38");
    const history = await a.tool("code_history", { path: "firmware/dalgrak_pins.h" });
    expect(history.structuredContent!.changes[0]).toMatchObject({ by: "server", op: "write", note: "회로가 바뀌어 핀 정의를 다시 만들었어요" });
    expect(history.structuredContent!.diff).toContain("-   10| #define PIN_LED 35".replace("   10", "  10"));
    expect(history.structuredContent!.diff).toContain("#define PIN_LED 38");

    // 화면에도 같은 알림이 있고, 사람이 '다 확인했어요'를 누르면 사라진다
    const s = await screen(a);
    expect(s.brief.designChanged).toEqual(["회로의 핀 배치"]);
    const acked = await act(a, { action: "ack" });
    expect(acked.body.brief.designChanged).toEqual([]);
    expect((await a.tool("get_project")).structuredContent!.code.designChangedText).toBeNull();
  });

  it("데이터 약속과 전원 조건이 바뀌어도 알린다. 다시 볼 파일을 고치면 그 파일은 목록에서 빠진다", async () => {
    const a = await personWithCircuit("약속변경");
    await a.tool("set_data_contract", { contract: { transport: "serial", format: "kv", baud: 115200, messages: [MSG] } });
    await a.tool("code_list");
    await a.tool("code_write", { path: "web/app.js", content: "import { parseLine } from './contract.js';\n" });
    await a.tool("set_data_contract", { contract: { transport: "serial", format: "kv", baud: 115200, messages: [{ ...MSG, fields: [...MSG.fields, { name: "stable", type: "bool" }], example: "w=12.5;stable=1" }] } });
    const list = await a.tool("code_list");
    expect(list.structuredContent!.designChanged).toEqual(["데이터 약속"]);
    expect(list.structuredContent!.recheck.map((r: { path: string }) => r.path)).toEqual(expect.arrayContaining(["firmware/contract.h", "web/contract.ts", "web/app.js"]));
    expect(text(await a.tool("code_read", { path: "firmware/contract.h" }))).toContain("send_weight(float w, int stable)");
    // 다시 볼 파일을 고치면 '봤다'로 친다
    await a.tool("code_edit", { path: "web/app.js", edits: [{ old: "parseLine", new: "parseLine /* stable도 읽어요 */" }] });
    const after = (await a.tool("get_project")).structuredContent!.code;
    expect(after.recheck.map((r: { path: string }) => r.path)).not.toContain("web/app.js");
    expect(after.recheck.map((r: { path: string }) => r.path)).toContain("firmware/contract.h");

    // 전원 조건
    const power = await a.tool("set_power_budget", { budget: { source: { kind: "usb", voltage: 5, maxCurrentMa: null }, modes: [{ name: "동작", dutyPct: 100, loads: [{ ref: "U1", currentMa: 80, basis: "assumed" }] }], regulatorEfficiency: 0.85, derating: 0.8 } });
    expect(power.isError, text(power)).toBeFalsy();
    const brief = (await a.tool("get_project")).structuredContent!.code;
    expect(brief.designChanged).toContain("전원 조건");
    expect(brief.recheck.find((r: { path: string; why: string }) => /\.ino$/.test(r.path))!.why).toContain("전원 조건이 바뀌었어요");
  });

  it("코드의 핀 번호가 회로와 어긋나면 알리고, 사람이 승인한 회로라면 꼭 고칠 문제로 돌려준다", async () => {
    const a = await personWithCircuit("핀어긋남");
    await a.tool("code_list");
    // 승인 전: 확인으로 알린다
    const before = await a.tool("code_write", { path: "firmware/extra.h", content: "#pragma once\n#define LED_PIN 34\nconst int PIN_HX_DT = 6;\n" });
    expect(before.structuredContent).toMatchObject({ mustFix: false });
    expect(text(before)).toContain("[확인] 코드의 핀 번호가 회로와 달라요");
    expect(before.structuredContent!.pinProblems).toEqual(["firmware/extra.h 2번째 줄: LED_PIN이 코드에서는 34인데 회로에서는 35이에요."]);
    // 사람이 승인한 뒤: 꼭 고칠 문제
    await approveCircuit(a);
    const brief = (await a.tool("get_project")).structuredContent!.code;
    expect(brief.pinProblems.level).toBe("blocked");
    expect(brief.pinProblems.items[0]).toContain("승인한 회로에서는 35");
    const list = await a.tool("code_list");
    expect(list.structuredContent!.mustFix).toBe(true);
    expect(text(list)).toContain("[꼭 고칠 문제] 코드의 핀 번호가 사람이 승인한 회로와 달라요");
    expect(text(list)).toContain("코드가 아니라 회로를 바꿔 주세요");
    expect((await screen(a)).brief.pinProblems.level).toBe("blocked");
    // 고치면 사라진다
    const fixed = await a.tool("code_edit", { path: "firmware/extra.h", edits: [{ old: "#define LED_PIN 34", new: "#define LED_PIN 35" }] });
    expect(fixed.structuredContent!.mustFix).toBeUndefined();
    expect((await a.tool("get_project")).structuredContent!.code.pinProblems).toBeNull();
  });

  it("예전에 저장된 프로젝트(코드 작업 공간 없음)도 그대로 열린다", async () => {
    const a = await personWithCircuit("옛프로젝트");
    const g = await a.tool("get_project");
    expect(g.isError).toBeFalsy();
    expect(g.structuredContent!.code).toMatchObject({ exists: false, files: 0, designChanged: [], pinProblems: null, lastCompile: null });
  });
});

describe("스펙 6 · 웹 화면 미리보기: 가둔 틀", () => {
  const files = [
    { path: "web/index.html", content: '<!doctype html><html><head><meta http-equiv="Content-Security-Policy" content="default-src *"><base href="https://evil.example/"><link rel="stylesheet" href="style.css"><script src="https://cdn.example/lib.js"></script></head><body><img src="img/logo.svg"><script src="dalgrak-device.js"></script><script src="app.js"></script><script type="module" src="./main.js"></script></body></html>' },
    { path: "web/style.css", content: "body{color:red}" },
    { path: "web/app.js", content: "document.title='</script><script>alert(1)';" },
    { path: "web/main.js", content: "import { add } from './lib/math.js';\nconsole.log(add(1, 2));" },
    { path: "web/lib/math.js", content: "export const add = (a, b) => a + b;" },
    { path: "web/img/logo.svg", content: "<svg xmlns='http://www.w3.org/2000/svg'/>" },
    { path: "docs/other.html", content: "<p>다른 화면</p>" }
  ];

  it("틀은 스크립트만 허용하고(같은 출처·맨 위 창 이동·팝업·폼 없음), 기기 권한을 주지 않는다", () => {
    expect(PREVIEW_SANDBOX).toBe("allow-scripts");
    for (const feature of ["serial", "bluetooth", "usb", "hid", "camera", "microphone", "geolocation"]) expect(PREVIEW_ALLOW).toContain(`${feature} 'none'`);
  });

  it("CSP가 바깥과의 통신을 막는다: 열어 둔 것은 내 컴퓨터와 암호화된 웹소켓뿐", () => {
    const rules = Object.fromEntries(PREVIEW_CSP.split("; ").map((r) => [r.split(" ")[0], r.split(" ").slice(1)]));
    expect(rules["default-src"]).toEqual(["'none'"]);
    expect(rules["connect-src"]).toEqual(["ws://localhost:*", "ws://127.0.0.1:*", "http://localhost:*", "http://127.0.0.1:*", "wss:"]);
    expect(rules["script-src"]).not.toContain("https:");
    expect(rules["frame-src"]).toEqual(["'none'"]);
    expect(rules["form-action"]).toEqual(["'none'"]);
    expect(rules["base-uri"]).toEqual(["'none'"]);
    expect(PREVIEW_CSP).not.toMatch(/https?:\/\/(?!localhost|127\.0\.0\.1)/);
  });

  it("작업 공간의 CSS·JS·모듈·SVG를 한 문서로 묶고, 바깥 스크립트와 문서가 가진 CSP·base는 뺀다", () => {
    expect(previewEntries(files)).toEqual(["web/index.html", "docs/other.html"]);
    const bundle = buildPreview(files)!;
    expect(bundle.entry).toBe("web/index.html");
    // 우리 CSP가 문서의 맨 앞에 하나만 있다
    expect(bundle.html.match(/Content-Security-Policy/g)).toHaveLength(1);
    expect(bundle.html.indexOf(PREVIEW_CSP)).toBeLessThan(bundle.html.indexOf("body{color:red}"));
    expect(bundle.html).not.toContain("default-src *");
    expect(bundle.html).not.toContain("<base");
    expect(bundle.html).not.toContain("cdn.example");
    expect(bundle.notes.join(" ")).toContain("바깥 스크립트");
    expect(bundle.html).toContain('<style data-from="web/style.css">');
    // 스크립트 안의 </script>가 문서를 깨지 못한다
    expect(bundle.html).toContain("document.title='<\\/script><script>alert(1)';");
    expect(bundle.inlined).toEqual(expect.arrayContaining(["web/style.css", "web/app.js", "web/main.js", "web/lib/math.js", "web/img/logo.svg"]));
    expect(bundle.html).toContain("data:image/svg+xml");
    // 기기 다리가 들어 있고, 내려받기용 스크립트 꼬리표는 빠진다
    expect(bundle.html).toContain(BRIDGE_SHIM);
    expect(bundle.html).not.toContain('src="dalgrak-device.js"');
    expect(BRIDGE_SHIM).toContain("serial-send");
    expect(BRIDGE_SHIM).not.toContain("navigator.serial");
    expect(buildPreview(files, "docs/other.html")!.html).toContain("다른 화면");
    expect(buildPreview([{ path: "a.js", content: "" }])).toBeNull();
    // 정책은 문서가 무엇이든 맨 앞에 온다(주석 안의 <head>, <head> 앞의 스크립트로 건너뛸 수 없다)
    for (const bad of ['<html><!-- <head> --><body><script>1</script></body></html>', '<html><script>1</script><head></head></html>', '<!doctype html><html><body><script>1</script></body></html>']) {
      const doc = buildPreview([{ path: "index.html", content: bad }])!.html;
      expect(doc.slice(0, doc.indexOf("Content-Security-Policy"))).toBe('<!doctype html><meta charset="utf-8"><meta http-equiv="');
    }
    const missing = buildPreview([{ path: "index.html", content: '<script src="nope.js"></script><script type="module" src="x.ts"></script>' }])!;
    expect(missing.missing).toEqual(["nope.js"]);
    expect(missing.notes.join(" ")).toContain(".ts 파일을 그대로 돌리지 못해요");
  });
});

describe("스펙 7 · 서버 프로그램은 실행하지 않는다: 실행 안내와 묶음으로 잇는다", () => {
  it("파이썬·Node·서비스 파일이 있으면 어디서 어떤 명령으로 돌리는지 알려 준다", async () => {
    const guide = runGuide(["server/main.py", "server/requirements.txt", "bridge/package.json", "bridge/server.js", "deploy/scale.service", "firmware/main.py", "web/index.js"], "내 저울");
    expect(guide.serverCode).toBe(true);
    expect(guide.steps.map((s) => s.title)).toEqual(["파이썬 프로그램 돌리기", "Node 프로그램 돌리기", "리눅스 기기에서 켤 때마다 저절로 돌게 하기"]);
    expect(guide.steps[0].commands).toEqual(expect.arrayContaining(["cd 내-저울/server", "pip install -r requirements.txt", "python3 main.py"]));
    expect(guide.steps[1].commands).toEqual(expect.arrayContaining(["cd 내-저울/bridge", "npm install", "node server.js"]));
    expect(guide.steps[2].commands[2]).toBe("sudo systemctl enable --now scale.service");
    expect(runGuide(["firmware/a.ino", "web/index.html", "web/app.js"]).serverCode).toBe(false);

    const a = await personWithCircuit("실행안내");
    await a.tool("code_write", { path: "server/main.py", content: "print('hi')\n" });
    const list = await a.tool("code_list");
    expect(text(list)).toContain(NOT_RUN_HERE);
    expect(list.structuredContent!.runGuide[0].commands).toContain("python3 main.py");
    expect((await screen(a)).runGuide.serverCode).toBe(true);
    expect(text(await a.tool("code_read", { path: "README.md" }))).toContain("달그락 서버에서 실행하지 않아요");
  });

  it("실행하는 도구는 없다", () => {
    expect(TOOLS.filter((t) => /^code_/.test(t.name)).map((t) => t.name).sort()).toEqual(["code_compile", "code_edit", "code_history", "code_list", "code_read", "code_remove", "code_revert", "code_search", "code_write"]);
    expect(TOOLS.some((t) => /run|exec|shell/i.test(t.name))).toBe(false);
  });
});

describe("스펙 10 · 지침과 도구 설명이 같은 말을 한다", () => {
  it("서버 안내문과 사용 규칙에 코드 작업 공간의 규칙과 경계가 적혀 있다", async () => {
    const a = await personWithCircuit("지침");
    const guide = text(await mcp(a.token, "dalgeurak_guide", {}));
    expect(SERVER_INSTRUCTIONS).toContain("code_edit로 바꿀 부분만 고친다");
    expect(SERVER_INSTRUCTIONS).toContain("달그락 서버에서 실행하지 않으니");
    for (const phrase of ["## 달그락 안에서 코드 쓰기", "작게 고친다", "code_compile로 컴파일하고", "log_dev_progress로", "무엇을 볼지 구체적으로", "달그락 서버에서 실행하지 않는다", "계정당 횟수 제한", "꼭 고칠 문제"]) expect(guide, phrase).toContain(phrase);
    expect(TOOLS.find((t) => t.name === "code_write")!.description).toContain("80줄이 넘는 파일은 거절된다");
    expect(TOOLS.find((t) => t.name === "code_compile")!.description).toContain("횟수 제한");
    for (const tool of TOOLS.filter((t) => /^code_/.test(t.name))) expect(`${tool.title}${tool.description}`).not.toMatch(/—/);
  });
});
