import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { callTool, TOOLS, toolVisible } from "../apps/web/lib/mcp-tools";
import { GET as uploadGet, PATCH as uploadPatch } from "../apps/web/app/api/projects/[id]/uploads/[uploadId]/route";
import { POST as uploadPost } from "../apps/web/app/api/projects/[id]/uploads/route";
import { PUT as filePut } from "../apps/web/app/api/helper/files/route";
import { deleteProject, getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { extOf, handName, zipNames } from "../apps/web/lib/uploads/hand-rules";
import { fileNameIndex } from "../apps/web/lib/file-tree";
import { workbenchItems } from "../apps/web/lib/workbench";
import { asciiBox, binaryBox, BOX_FACES, stepFile, threeMfBox, zipOne } from "./shape-mesh";

// put_project_file: AI가 만든 파일을 사람에게 넘기는 길. 받아서 저장하고 검사를 붙인다. 막는 것은 실행 파일·비밀·상한·남의 프로젝트뿐이다.
const SECRET = "test-secret-for-hand-files-0123456789ab";
const ORIGIN = "http://localhost:3000";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-hand-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", SECRET); vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterEach(() => { for (const k of ["LIMIT_HAND_FILE_BYTES", "LIMIT_UPLOAD_FILE_BYTES", "LIMIT_UPLOAD_PROJECT_BYTES", "LIMIT_UPLOADS_PER_PROJECT", "LIMIT_UPLOAD_TRIANGLES"]) delete process.env[k]; });
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

type J = Record<string, any>;
const b64 = (b: Uint8Array) => Buffer.from(b).toString("base64");
async function session(name: string) {
  const { user, token } = await createUser(name, false);
  const vault = vaultFor(token, user.id), cookie = "dalgeurak_session=" + userSessionValue(token);
  const call = (tool: string, args: J, more: J = {}) => withVault(vault, () => callTool(tool, args, { user, dashboardUrl: "https://forge.example/", ...more }));
  const projectId = (await call("create_project", { idea: "라이터 모양 등을 만들고 싶어요.", plan: { projectName: `${name} 등`, oneLiner: "등", reply: "같이 봐요.", slotUpdates: [], tasks: [] } })).structuredContent!.id as string;
  const put = async (args: J, more: J = {}) => { const r = await call("put_project_file", { projectId, ...args }, more); return { bad: !!r.isError, text: r.content[0].text, file: (r.structuredContent as J | undefined)?.file as J, data: r.structuredContent as J }; };
  const get = (uploadId: string, query = "", id = projectId) => uploadGet(new NextRequest(`${ORIGIN}/api/projects/${id}/uploads/${uploadId}${query}`, { headers: { cookie } }), { params: Promise.resolve({ id, uploadId }) });
  const read = async () => (await withVault(vault, () => getProject(projectId)))!;
  return { projectId, call, put, get, read, vault, cookie, user };
}
const blobs = (projectId: string) => readdir(path.join(folder, "uploads", projectId)).catch(() => [] as string[]);
const send = (token: string, body: Uint8Array, headers: J = {}) => filePut(new NextRequest(`${ORIGIN}/api/helper/files`, { method: "PUT", headers: { "x-dalgrak-file": token, ...headers }, body: body as unknown as BodyInit }));
const tokenIn = (text: string) => /x-dalgrak-file: ([A-Za-z0-9_-]+)/.exec(text)![1];

describe("만든 파일 넘기기", () => {
  it("세 길 모두에 있다", () => {
    const tool = TOOLS.find((t) => t.name === "put_project_file")!;
    expect(toolVisible(tool, "web")).toBe(true); expect(toolVisible(tool, "own")).toBe(true);
  });

  it("STL을 base64로 넘기면 사람이 올린 것과 같은 검사를 하고, 3D 미리보기·스케치·내려받기가 된다", async () => {
    const s = await session("가");
    const stl = binaryBox(40, 30, 14);
    const r = await s.put({ filename: "뚜껑.stl", base64: b64(stl), what: "여닫는 뚜껑" }, { path: "web" });
    expect(r.bad).toBe(false);
    expect(r.file).toMatchObject({ name: "뚜껑.stl", format: "stl", by: "ai", what: "여닫는 뚜껑", measure: { sizeMm: [40, 30, 14], watertight: true } });
    expect(JSON.stringify(r)).not.toContain((await s.read()).uploads![0].key);
    const down = await s.get(r.file.id);
    expect(Buffer.from(await down.arrayBuffer()).equals(Buffer.from(stl))).toBe(true);
    expect((await s.get(r.file.id, "?preview=1")).status).toBe(200);
    const shown = await s.call("show_concept", { projectId: s.projectId, title: "뚜껑", assets: [{ asset: `upload/${r.file.id}` }] });
    expect(shown.isError).toBeFalsy();
    const p = await s.read();
    expect(workbenchItems(p, { files: true }).some((i) => i.id === "document:files")).toBe(true);
    expect(fileNameIndex(p).find((f) => f.name === "뚜껑.stl")!.url).toContain(r.file.id);
    expect((await s.call("list_files", { projectId: s.projectId })).content[0].text).toContain("뚜껑.stl");
    expect((await s.call("list_shape_uploads", { projectId: s.projectId })).content[0].text).toContain("네가 올림");
  });

  it("글 STL·3MF·STEP·OBJ를 받고, OBJ는 원래 파일도 남긴다", async () => {
    const s = await session("나");
    expect((await s.put({ filename: "a.stl", text: new TextDecoder().decode(asciiBox(20, 12, 8)) })).file.measure.sizeMm).toEqual([20, 12, 8]);
    expect((await s.put({ filename: "b.3mf", base64: b64(threeMfBox(10, 10, 10)) })).file.format).toBe("3mf");
    expect((await s.put({ filename: "c.step", base64: b64(stepFile()) })).file.format).toBe("step");
    const obj = "v 0 0 0\nv 10 0 0\nv 0 10 0\nv 0 0 10\nf 1 3 2\nf 1 2 4\nf 2 3 4\nf 3 1 4\n";
    const o = await s.put({ filename: "d.obj", text: obj });
    expect(o.file).toMatchObject({ name: "d.stl", convertedFrom: "obj" });
    expect(await (await s.get(o.file.originalId)).text()).toBe(obj);
  });

  it("열려 있거나 읽히지 않는 메시도 저장하고, 무엇이 문제인지 붙인다", async () => {
    const s = await session("다");
    const open = await s.put({ filename: "open.stl", base64: b64(binaryBox(10, 10, 10, BOX_FACES.slice(2))) });
    expect(open.bad).toBe(false); expect(open.file.measure.watertight).toBe(false); expect(open.text).toContain("닫히지 않은 면");
    const cut = await s.put({ filename: "cut.stl", base64: b64(binaryBox(10, 10, 10).subarray(0, 300)) });
    expect(cut.bad).toBe(false); expect(cut.file).toMatchObject({ format: "file", measure: null }); expect(cut.text).toContain("3D로 읽지 못했어요");
    expect((await s.get(cut.file.id)).status).toBe(200);
    process.env.LIMIT_UPLOAD_TRIANGLES = "8";
    expect((await s.put({ filename: "many.stl", base64: b64(binaryBox(9, 9, 9)) })).file.findings[0].message).toContain("삼각형이 8개를 넘어요");
  });

  it("PDF·DXF·SVG·KiCad·zip은 '검사하지 않음'으로 보관하고, 첨부로만 내보낸다", async () => {
    const s = await session("라");
    const svg = `<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>`;
    const r = await s.put({ filename: "앞판.svg", text: svg });
    expect(r.file).toMatchObject({ format: "file", findings: [] }); expect(r.text).toContain("검사하지 않음");
    for (const [name, text] of [["a.html", "<script>1</script>"], ["b.pdf", "%PDF-1.4\n"], ["c.kicad_pcb", "(kicad_pcb)"], ["d.dxf", "0\nSECTION\n0\nENDSEC\n0\nEOF\n"], ["e.csv", "a,b"]]) expect((await s.put({ filename: name, text })).bad, name).toBe(false);
    const p = await s.read();
    for (const u of p.uploads!) {
      const res = await s.get(u.id);
      expect(res.headers.get("content-type")).toBe("application/octet-stream");
      expect(res.headers.get("content-disposition")).toMatch(/^attachment;/);
      expect(res.headers.get("x-content-type-options")).toBe("nosniff");
      expect(res.headers.get("content-security-policy")).toContain("sandbox");
      expect((await s.get(u.id, "?preview=1")).status).toBe(422);
    }
    const board = await s.put({ filename: "board.zip", base64: b64(zipOne("board.kicad_pcb", new TextEncoder().encode("(kicad_pcb)"))) });
    expect(board.text).toContain("기판 파일은 달그락이 확인하지 않아요"); expect(board.text).toContain("안에 파일 1개");
    expect((await s.put({ filename: "bad.dxf", text: "0\nSECTION\n0" })).text).toContain("잘렸을 수 있어요");
  });

  it("압축은 풀지 않고 목록만 읽는다", () => {
    const bomb = zipOne("big.txt", new Uint8Array(1000)); // 목록의 크기를 4GB로 속인다
    const at = Buffer.from(bomb).indexOf(Buffer.from([0x50, 0x4b, 1, 2]));
    new DataView(bomb.buffer, bomb.byteOffset).setUint32(at + 24, 0xffffffff, true);
    expect(zipNames(bomb)).toMatchObject({ names: ["big.txt"], total: 0xffffffff });
    expect(zipNames(bomb.subarray(0, 40))).toBeNull();
  });

  it("실행 파일과 비밀 열쇠는 이름을 바꿔도 받지 않는다", async () => {
    const s = await session("마");
    const exe = new Uint8Array(200); exe.set([0x4d, 0x5a]); exe[60] = 100; exe.set([0x50, 0x45, 0, 0], 100);
    const elf = new Uint8Array(100); elf.set([0x7f, 0x45, 0x4c, 0x46]);
    for (const [filename, body] of [["x.exe", elf], ["body.stl.scr", exe], ["body.stl", exe], ["doc.pdf", elf], ["run.sh", new Uint8Array([35])], ["k.zip", zipOne("in/setup.exe", new Uint8Array([1]))]] as Array<[string, Uint8Array]>) expect((await s.put({ filename, base64: b64(body) })).bad, filename).toBe(true);
    expect((await s.put({ filename: "note.txt", text: `key = dgk_${"a".repeat(24)}` })).text).toContain("비밀 열쇠");
    expect((await s.read()).uploads ?? []).toHaveLength(0);
    expect(await blobs(s.projectId)).toHaveLength(0);
  });

  it("파일 이름을 안전하게 바꾼다", () => {
    expect(handName("../../etc/뚜껑.stl")).toBe("뚜껑.stl");
    expect(handName("..\\..\\win\\a.step")).toBe("a.step");
    expect(handName("a\u202elts.dxf")).toBe("alts.dxf");
    expect(handName('a"\r\nb.pdf')).toBe("ab.pdf");
    expect(handName("con.pdf")).toBe("_con.pdf");
    expect(extOf(handName("가".repeat(300) + ".stl"))).toBe("stl");
    for (const bad of ["body", ".stl", "", "a.exe", "a.exe ", "a.exe.", "a.e\u200bxe"]) expect(() => handName(bad), bad).toThrow();
  });

  it("고쳐 보내면 id와 이은 부위·스케치가 남고, 사람이 올린 파일은 바꾸거나 지우지 못한다", async () => {
    const s = await session("바");
    const a = await s.put({ filename: "body.stl", base64: b64(binaryBox(10, 10, 10)) });
    await s.call("show_concept", { projectId: s.projectId, title: "몸통", assets: [{ asset: `upload/${a.file.id}` }] });
    const b = await s.put({ filename: "body.stl", base64: b64(binaryBox(20, 10, 10)), replace: true });
    expect(b.file).toMatchObject({ id: a.file.id, version: 2, measure: { sizeMm: [20, 10, 10] } });
    expect((await s.read()).concepts!.at(-1)!.assets![0].sizeMm).toEqual([20, 10, 10]);
    expect(await blobs(s.projectId)).toHaveLength(1);
    expect((await s.put({ filename: "body.stl", base64: b64(binaryBox(30, 10, 10)) })).file.name).toBe("body-2.stl");
    const mine = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${s.projectId}/uploads?name=mine.stl`, { method: "POST", headers: { cookie: s.cookie, origin: ORIGIN }, body: binaryBox(5, 5, 5) as unknown as BodyInit }), { params: Promise.resolve({ id: s.projectId }) });
    const mineId = (await mine.json()).uploadId as string;
    const c = await s.put({ filename: "mine.stl", base64: b64(binaryBox(6, 5, 5)), replace: true });
    expect(c.file.name).toBe("mine-2.stl");
    expect((await s.put({ remove: mineId })).bad).toBe(true);
    expect((await s.put({ remove: c.file.id })).bad).toBe(false);
    expect((await s.read()).uploads!.map((u) => u.name).sort()).toEqual(["body-2.stl", "body.stl", "mine.stl"]);
  });

  it("하우징 부위에 바로 잇고, 재단 파일(DXF)도 이을 수 있다. 부위가 없으면 저장만 하고 알려 준다", async () => {
    const s = await session("사");
    await withVault(s.vault, () => mutateProject(s.projectId, (p) => { delete p.buildStart; p.housing = { summary: "", regions: [{ id: "lid", name: "뚜껑", method: "fdm_print", shapes: [], join: [], material: { name: "PLA", thicknessMm: 2 }, outputs: [], process: {}, steps: [] }], updatedAt: "" } as never; }));
    const a = await s.put({ filename: "lid.stl", base64: b64(binaryBox(10, 10, 3)), regionId: "lid" });
    expect(a.text).toContain("'뚜껑'의 제작 파일로 이었어요");
    expect((await s.read()).housing!.regions[0].outputs.some((o) => o.uploadId === a.file.id)).toBe(true);
    const none = await s.put({ filename: "x.stl", base64: b64(binaryBox(11, 10, 3)), regionId: "nope" });
    expect(none.bad).toBe(false); expect(none.text).toContain("저장했지만 잇지 못했어요");
    const dxf = await s.put({ filename: "panel.dxf", text: "0\nSECTION\n0\nEOF\n" });
    expect((await s.call("link_shape_upload", { projectId: s.projectId, uploadId: dxf.file.id, regionId: "lid" })).isError).toBeFalsy();
  });

  it("크기·개수·합계 상한을 지킨다", async () => {
    const s = await session("아");
    process.env.LIMIT_HAND_FILE_BYTES = "1000";
    expect((await s.put({ filename: "a.csv", text: "x".repeat(1001) })).bad).toBe(true);
    expect((await s.put({ filename: "a.csv", text: "x".repeat(990) })).bad).toBe(false);
    process.env.LIMIT_UPLOAD_PROJECT_BYTES = "1500";
    expect((await s.put({ filename: "b.csv", text: "y".repeat(900) })).text).toContain("합계");
    delete process.env.LIMIT_UPLOAD_PROJECT_BYTES;
    process.env.LIMIT_UPLOADS_PER_PROJECT = "1";
    expect((await s.put({ filename: "b.csv", text: "y" })).text).toContain("1개까지");
    delete process.env.LIMIT_HAND_FILE_BYTES; delete process.env.LIMIT_UPLOADS_PER_PROJECT;
    process.env.LIMIT_UPLOAD_FILE_BYTES = "500";
    expect((await s.put({ filename: "big.stl", base64: b64(binaryBox(1, 2, 3)) })).file.format).toBe("file"); // 검사 상한을 넘은 메시는 보관만
  });

  it("나눠 보내면 순서와 상관없이 이어 붙이고, 다 온 뒤 조각을 지운다", async () => {
    const s = await session("자");
    const whole = b64(binaryBox(40, 30, 14)), cut = [whole.slice(0, 101), whole.slice(101, 502), whole.slice(502)];
    const part = (n: number, of = 3) => s.put({ filename: "p.stl", base64: cut[n - 1], part: { n, of } });
    expect((await part(3)).data.missing).toEqual([1, 2]);
    expect((await part(1)).data.missing).toEqual([2]);
    await part(1); // 다시 보내도 된다
    expect(await blobs(s.projectId)).toHaveLength(2);
    expect((await part(2)).file.measure.sizeMm).toEqual([40, 30, 14]);
    expect(await blobs(s.projectId)).toHaveLength(1);
    expect((await s.read()).filesPending).toBeUndefined();
    // 글자 가운데(이모지)에서 잘려도 원래대로 돌아온다
    const text = "이름,😀값", at = text.indexOf("😀") + 1;
    await s.put({ filename: "t.csv", text: text.slice(0, at), part: { n: 1, of: 2 } });
    const done = await s.put({ filename: "t.csv", text: text.slice(at), part: { n: 2, of: 2 } });
    expect(await (await s.get(done.file.id)).text()).toBe(text);
    process.env.LIMIT_HAND_FILE_BYTES = "100";
    await s.put({ filename: "q.csv", text: "x".repeat(80), part: { n: 1, of: 2 } });
    expect((await s.put({ filename: "q.csv", text: "x".repeat(80), part: { n: 2, of: 2 } })).bad).toBe(true);
  });

  it("주소로 파일째 보내고 sent로 저장한다. 주소는 한 번만, 때가 지나거나 고치면 안 된다", async () => {
    const s = await session("차");
    const stl = binaryBox(40, 30, 14);
    const a = await s.put({ filename: "real.stl", address: true });
    const token = tokenIn(a.text);
    expect(a.text).toContain("https://forge.example/api/helper/files");
    expect(token).not.toContain(s.projectId);
    expect((await s.put({ sent: a.data.sent })).text).toContain("아직 파일이 오지 않았어요");
    expect((await send(token.slice(0, -2) + "xx", stl)).status).toBe(401);
    expect((await send("", stl)).status).toBe(401);
    expect((await send(token, stl)).status).toBe(200);
    expect((await send(token, stl)).status).toBe(409);
    const done = await s.put({ sent: a.data.sent, what: "몸통" });
    expect(done.file).toMatchObject({ name: "real.stl", what: "몸통", measure: { sizeMm: [40, 30, 14] } });
    expect((await send(token, stl)).status).toBe(410);
    expect((await s.put({ sent: a.data.sent })).bad).toBe(true);
    expect(await blobs(s.projectId)).toHaveLength(1);
    // 크기 상한은 길이를 속여도 지킨다
    const b = await s.put({ filename: "b.stl", address: true });
    process.env.LIMIT_HAND_FILE_BYTES = "100";
    expect((await send(tokenIn(b.text), stl)).status).toBe(413);
    delete process.env.LIMIT_HAND_FILE_BYTES;
    // 때가 지나면 받지 않고, 다음 호출이 빈 자리를 치운다
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 16 * 60_000 });
    try { expect((await send(tokenIn(b.text), stl)).status).toBe(401); await s.put({ filename: "c.csv", text: "a", part: { n: 1, of: 2 } }); expect((await s.read()).filesPending!.map((f) => f.kind)).toEqual(["parts"]); } finally { vi.useRealTimers(); }
    // 프로젝트를 지우면 남은 주소도 끝난다
    const c = await s.put({ filename: "d.stl", address: true });
    await withVault(s.vault, () => deleteProject(s.projectId, s.user.id));
    expect((await send(tokenIn(c.text), stl)).status).toBe(410);
    expect(await blobs(s.projectId)).toHaveLength(0);
  });

  it("다른 사람의 프로젝트에는 넣지도, 읽지도, 지우지도 못한다", async () => {
    const a = await session("카"), b = await session("타");
    const mine = await a.put({ filename: "secret.stl", base64: b64(binaryBox(12, 10, 10)) });
    const ticket = await a.put({ filename: "t.stl", address: true });
    for (const args of [{ filename: "x.stl", base64: b64(binaryBox(1, 1, 1)) }, { filename: "x.stl", address: true }, { sent: ticket.data.sent }, { remove: mine.file.id }, { filename: "x.csv", text: "a", part: { n: 1, of: 2 } }]) expect((await b.put({ ...args, projectId: a.projectId })).bad).toBe(true);
    expect((await b.put({ sent: ticket.data.sent })).bad).toBe(true);
    expect((await b.get(mine.file.id, "", a.projectId)).status).toBe(404);
    expect((await b.get(mine.file.id)).status).toBe(404);
    expect((await b.call("show_concept", { projectId: b.projectId, title: "남의 것", assets: [{ asset: `upload/${mine.file.id}` }] })).isError).toBe(true);
    const res = await uploadPatch(new NextRequest(`${ORIGIN}/api/projects/${a.projectId}/uploads/${mine.file.id}`, { method: "PATCH", headers: { "content-type": "application/json", origin: ORIGIN, cookie: b.cookie }, body: "{}" }), { params: Promise.resolve({ id: a.projectId, uploadId: mine.file.id }) });
    expect(res.status).toBe(404);
    expect((await a.read()).uploads).toHaveLength(1);
    // 웹 안의 AI 턴은 그 턴이 열린 프로젝트에만 넣는다
    expect((await a.put({ filename: "y.csv", text: "a" }, { path: "web", turnProjectId: "00000000-0000-4000-8000-000000000000" })).bad).toBe(true);
    // 저장된 자리에는 잠긴 내용만 있다
    for (const f of await blobs(a.projectId)) expect((await readFile(path.join(folder, "uploads", a.projectId, f))).includes(Buffer.from("dalgrak"))).toBe(false);
  });
});
