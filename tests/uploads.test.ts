import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { callTool, TOOLS } from "../apps/web/lib/mcp-tools";
import { POST as uploadPost, GET as uploadList } from "../apps/web/app/api/projects/[id]/uploads/route";
import { GET as uploadGet, PATCH as uploadPatch, DELETE as uploadDelete } from "../apps/web/app/api/projects/[id]/uploads/[uploadId]/route";
import { deleteProject, getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { analyzeUpload } from "../apps/web/lib/uploads/analyze";
import { uploadFit } from "../apps/web/lib/uploads/fit";
import { FORMAT_SUPPORT, REFUSED_FORMATS, type ShapeUpload } from "../apps/web/lib/uploads/types";
import { parse3mf } from "../apps/web/lib/uploads/threemf";
import { workbenchItems } from "../apps/web/lib/workbench";
import { asciiBox, binaryBox, BOX_FACES, stepFile, threeMfBox, zipOne } from "./shape-mesh";

// 외형 파일 올리기: 형식 검사, 크기·개수 상한, 프로젝트 데이터와 같은 수준의 저장·소유자 검사·삭제, 메시 검사.

const SECRET = "test-secret-for-uploads-0123456789abcdef";
const ORIGIN = "http://localhost:3000";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-uploads-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

type J = Record<string, any>;
async function session(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  const vault = vaultFor(token, user.id);
  const call = (tool: string, args: J) => withVault(vault, () => callTool(tool, args, context));
  const cookie = "dalgeurak_session=" + userSessionValue(token);
  const json = { "content-type": "application/json", origin: ORIGIN, cookie };
  const created = await call("create_project", { idea: "캐릭터 모양 키링을 만들고 싶어요.", plan: { projectName: `${name} 키링`, oneLiner: "캐릭터 키링", reply: "같이 봐요.", slotUpdates: [], tasks: [] } });
  const projectId = created.structuredContent!.id as string;
  const upload = async (fileName: string, bytes: Uint8Array, opts: { id?: string; origin?: string | null; query?: string; headers?: J } = {}) => {
    const id = opts.id ?? projectId;
    const res = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${id}/uploads?name=${encodeURIComponent(fileName)}${opts.query ?? ""}`, { method: "POST", headers: { "content-type": "application/octet-stream", cookie, ...(opts.origin === null ? {} : { origin: opts.origin ?? ORIGIN }), ...opts.headers }, body: bytes as unknown as BodyInit }), { params: Promise.resolve({ id }) });
    return { status: res.status, body: await res.json() as J };
  };
  const list = async (id = projectId) => { const res = await uploadList(new NextRequest(`${ORIGIN}/api/projects/${id}/uploads`, { headers: { cookie } }), { params: Promise.resolve({ id }) }); return { status: res.status, body: await res.json() as J }; };
  const get = (uploadId: string, query = "", id = projectId) => uploadGet(new NextRequest(`${ORIGIN}/api/projects/${id}/uploads/${uploadId}${query}`, { headers: { cookie } }), { params: Promise.resolve({ id, uploadId }) });
  const patch = async (uploadId: string, body: J, id = projectId) => { const res = await uploadPatch(new NextRequest(`${ORIGIN}/api/projects/${id}/uploads/${uploadId}`, { method: "PATCH", headers: json, body: JSON.stringify(body) }), { params: Promise.resolve({ id, uploadId }) }); return { status: res.status, body: await res.json() as J }; };
  const remove = async (uploadId: string, id = projectId) => { const res = await uploadDelete(new NextRequest(`${ORIGIN}/api/projects/${id}/uploads/${uploadId}`, { method: "DELETE", headers: json }), { params: Promise.resolve({ id, uploadId }) }); return { status: res.status, body: await res.json() as J }; };
  const read = async () => (await withVault(vault, () => getProject(projectId)))!;
  return { projectId, userId: user.id, call, upload, list, get, patch, remove, read, vault };
}
const stored = async (projectId: string) => readdir(path.join(folder, "uploads", projectId)).catch(() => [] as string[]);

describe("형식 읽기와 메시 검사", () => {
  it("이진 STL과 글 STL을 읽어 치수·부피·삼각형 수·닫힌 면을 잰다", () => {
    const bin = analyzeUpload("box.stl", binaryBox(40, 30, 14));
    expect(bin.measure).toMatchObject({ triangles: 12, sizeMm: [40, 30, 14], watertight: true, openEdges: 0, encoding: "binary" });
    expect(bin.measure!.volumeMm3).toBeCloseTo(16800, 0);
    const txt = analyzeUpload("BOX.STL", asciiBox(20, 12, 8));
    expect(txt.measure).toMatchObject({ triangles: 12, sizeMm: [20, 12, 8], watertight: true, encoding: "ascii" });
    expect(txt.measure!.volumeMm3).toBeCloseTo(1920, 0);
  });

  it("닫히지 않은 메시는 그렇다고 말하고 부피를 비워 둔다(값 없음은 통과가 아니다)", () => {
    const open = analyzeUpload("open.stl", binaryBox(10, 10, 10, BOX_FACES.slice(2)));
    expect(open.measure!.watertight).toBe(false);
    expect(open.measure!.openEdges).toBeGreaterThan(0);
    expect(open.measure!.volumeMm3).toBeNull();
    expect(open.findings.some((f) => f.severity !== "info")).toBe(true); // print-check의 메시 검사가 그대로 돈다
  });

  it("깨진 STL, 빈 파일, 삼각형이 너무 많은 파일, 단위가 이상한 파일을 거절한다", () => {
    expect(() => analyzeUpload("a.stl", new Uint8Array(0))).toThrow("빈 파일");
    expect(() => analyzeUpload("a.stl", binaryBox(10, 10, 10).subarray(0, 300))).toThrow(/STL로 읽지 못했어요/);
    expect(() => analyzeUpload("a.stl", new TextEncoder().encode("이건 STL이 아니에요"))).toThrow(/STL/);
    expect(() => analyzeUpload("a.stl", binaryBox(9000, 10, 10))).toThrow("단위가 mm가 아닐 수 있어요");
    vi.stubEnv("LIMIT_UPLOAD_TRIANGLES", "8");
    try {
      expect(() => analyzeUpload("a.stl", binaryBox(10, 10, 10))).toThrow("삼각형이 8개를 넘어요");
      expect(() => analyzeUpload("a.3mf", threeMfBox(10, 10, 10))).toThrow("삼각형이 8개를 넘어요");
    } finally { vi.stubEnv("LIMIT_UPLOAD_TRIANGLES", "400000"); }
  });

  it("3MF는 안의 삼각형을 읽는다: 압축, 단위, 놓는 자리", () => {
    for (const deflate of [true, false]) {
      const a = analyzeUpload("box.3mf", threeMfBox(40, 30, 14, { deflate }));
      expect(a.format).toBe("3mf");
      expect(a.measure).toMatchObject({ triangles: 12, sizeMm: [40, 30, 14], watertight: true });
      expect(a.measure!.volumeMm3).toBeCloseTo(16800, 0);
    }
    expect(analyzeUpload("cm.3mf", threeMfBox(4, 3, 1, { unit: "centimeter" })).measure!.sizeMm).toEqual([40, 30, 10]);
    // z축으로 90도 돌려 놓으면 가로와 세로가 바뀐다
    const turned = analyzeUpload("t.3mf", threeMfBox(40, 30, 14, { transform: "0 1 0 -1 0 0 0 0 1 100 0 0" })).measure!;
    expect(turned.sizeMm.map((v) => Math.round(v))).toEqual([30, 40, 14]);
    // 읽지 못하면 이유를 말한다. 짐작해서 채우지 않는다
    expect(() => analyzeUpload("x.3mf", new TextEncoder().encode("zip이 아니에요. ".repeat(10)))).toThrow("끝 표시를 찾지 못했어요");
    expect(() => analyzeUpload("x.3mf", zipOne("readme.txt", new TextEncoder().encode("hello")))).toThrow("모델(3D/3dmodel.model)을 찾지 못했어요");
    expect(parse3mf(zipOne("3D/3dmodel.model", new TextEncoder().encode("<model><resources/></model>")), 100)).toMatchObject({ ok: false });
  });

  it("STEP은 보관만 하고, 재지 못한 이유를 말한다. 다른 형식은 받지 않고 이유를 말한다", () => {
    const step = analyzeUpload("part.step", stepFile());
    expect(step.measure).toBeNull();
    expect(step.note).toContain("CAD 엔진");
    expect(step.note).toContain("확인하지 못했어요");
    expect(step.skipped).toEqual(expect.arrayContaining(["치수", "닫힌 면"]));
    expect(analyzeUpload("part.STP", stepFile()).format).toBe("step");
    expect(() => analyzeUpload("part.step", new TextEncoder().encode("not a step file"))).toThrow("ISO-10303-21");
    expect(() => analyzeUpload("model.fbx", new TextEncoder().encode("v 0 0 0"))).toThrow("STL, 3MF, STEP");
    expect(FORMAT_SUPPORT.map((f) => f.format)).toEqual(["stl", "3mf", "step", "glb", "obj"]);
    expect(FORMAT_SUPPORT.find((f) => f.format === "step")!.does).toContain("보관과 내려받기만");
    expect(REFUSED_FORMATS).toContain("FBX");
  });

  it("들어가는지는 바깥 상자 기준이라고 정직하게 말한다", () => {
    const up = (size: [number, number, number]): ShapeUpload => ({ id: "u", name: "case.stl", format: "stl", bytes: 1, sha256: "x", key: "k", uploadedAt: "2026-01-01T00:00:00.000Z", findings: [], skipped: [], measure: { triangles: 12, sizeMm: size, bboxMin: [0, 0, 0], bboxMax: size, volumeMm3: size[0] * size[1] * size[2], watertight: true, openEdges: 0, nonManifoldEdges: 0, shells: 1 } });
    const form = (internals: J[]) => ({ productForm: { summary: "", answers: [], shape: [], features: [], internals, material: "", updatedAt: "2026-01-02T00:00:00.000Z" } }) as any;
    const board = { ref: "U1", label: "보드", size: [30, 20, 5], position: [0, 0, 0], sizeBasis: "measured" };
    const fits = uploadFit(form([board]), up([50, 40, 20]));
    expect(fits.verdict).toBe("fits_box");
    expect(fits.basis).toContain("바깥 상자");
    expect(fits.message).not.toMatch(/^들어가요\.?$/); // 속 모양을 모르므로 단정하지 않는다
    expect(uploadFit(form([board]), up([25, 15, 4])).verdict).toBe("short");
    expect(uploadFit(form([]), up([50, 40, 20])).verdict).toBe("no_parts");
    expect(uploadFit(form([board]), { ...up([1, 1, 1]), measure: null }).verdict).toBe("unmeasured");
  });
});

describe("올리기 길: 저장·소유자 검사·상한·삭제", () => {
  it("사람이 올리면 잠가서 저장하고, 요약에는 열쇠가 없다. 내려받으면 올린 그대로다", async () => {
    const s = await session("저장");
    const bytes = binaryBox(40, 30, 14);
    const up = await s.upload("../../etc/case top.stl", bytes);
    expect(up.status, JSON.stringify(up.body).slice(0, 300)).toBe(200);
    const view = up.body.uploads[0];
    expect(view.name).toBe("case top.stl"); // 경로는 떼어 낸다
    expect(view.measure.sizeMm).toEqual([40, 30, 14]);
    expect(view.key).toBeUndefined();
    expect(view.downloadUrl).toBe(`/api/projects/${s.projectId}/uploads/${view.id}`);
    const p = await s.read();
    const key = p.uploads![0].key;
    expect(key.length).toBeGreaterThan(30);
    // 디스크에는 잠긴 채로 있다: 올린 내용이 그대로 보이지 않는다
    const files = await stored(s.projectId);
    expect(files).toEqual([`${view.id}.bin`]);
    const sealed = await readFile(path.join(folder, "uploads", s.projectId, files[0]));
    expect(sealed.includes(Buffer.from("dalgeurak test mesh"))).toBe(false);
    expect((await readFile(path.join(folder, "projects.json"), "utf8")).includes(key)).toBe(false); // 열쇠는 봉인된 프로젝트 기록 안에만 있다
    // AI가 읽는 요약과 get_project에도 열쇠가 없다
    const listed = await s.call("list_shape_uploads", { projectId: s.projectId });
    const project = await s.call("get_project", { projectId: s.projectId });
    expect(JSON.stringify(listed)).not.toContain(key);
    expect(JSON.stringify(project)).not.toContain(key);
    expect((project.structuredContent as J).uploads[0].measure.triangles).toBe(12);
    expect(JSON.stringify((await s.list()).body)).not.toContain(key);
    // 내려받기와 미리보기
    const got = await s.get(view.id);
    expect(got.status).toBe(200);
    expect(got.headers.get("content-disposition")).toContain("attachment");
    expect(Buffer.from(await got.arrayBuffer()).equals(Buffer.from(bytes))).toBe(true);
    const preview = await s.get(view.id, "?preview=1");
    expect(preview.status).toBe(200);
    expect(new DataView(await preview.arrayBuffer()).getUint32(80, true)).toBe(12);
    // 작업대 문서에 올린 파일의 요약이 들어간다
    expect(workbenchItems(p).find((i) => i.id === "document:uploads")!.content).toContain("case top.stl");
  });

  it("AI가 부르는 도구에는 올리기가 없다", () => {
    const names = TOOLS.map((t) => t.name);
    expect(names).toContain("list_shape_uploads");
    expect(names.filter((n) => /upload/.test(n))).toEqual(expect.arrayContaining(["list_shape_uploads", "link_shape_upload"]));
    expect(names.filter((n) => /upload/.test(n))).toHaveLength(2);
    const schema = JSON.stringify(TOOLS.find((t) => t.name === "link_shape_upload")!.inputSchema);
    expect(schema).not.toMatch(/content|bytes|base64/);
  });

  it("다른 사람의 프로젝트에는 올리지도, 읽지도, 지우지도 못한다(찾을 수 없음)", async () => {
    const owner = await session("주인");
    const other = await session("남");
    const up = await owner.upload("a.stl", binaryBox(10, 10, 10));
    const id = up.body.uploadId as string;
    expect((await other.upload("b.stl", binaryBox(11, 10, 10), { id: owner.projectId })).status).toBe(404);
    expect((await other.list(owner.projectId)).status).toBe(404);
    expect((await other.get(id, "", owner.projectId)).status).toBe(404);
    expect((await other.get(id, "?preview=1", owner.projectId)).status).toBe(404);
    expect((await other.patch(id, { regionId: null }, owner.projectId)).status).toBe(404);
    expect((await other.remove(id, owner.projectId)).status).toBe(404);
    expect((await other.call("list_shape_uploads", { projectId: owner.projectId })).isError).toBe(true);
    expect((await owner.read()).uploads).toHaveLength(1);
    // 로그인 없이, 다른 출처에서
    const anon = await uploadGet(new NextRequest(`${ORIGIN}/api/projects/${owner.projectId}/uploads/${id}`), { params: Promise.resolve({ id: owner.projectId, uploadId: id }) });
    expect(anon.status).toBe(401);
    expect((await owner.upload("c.stl", binaryBox(12, 10, 10), { origin: "https://evil.example" })).status).toBe(403);
    // 내 프로젝트라도 없는 파일
    expect((await owner.get("00000000-0000-4000-8000-000000000000")).status).toBe(404);
  });

  it("형식·크기·개수·합계 상한과 같은 파일 다시 올리기를 막는다", async () => {
    const s = await session("상한");
    expect((await s.upload("model.fbx", new TextEncoder().encode("v 0 0 0"))).status).toBe(415);
    expect((await s.upload("noext", binaryBox(10, 10, 10))).status).toBe(415);
    const broken = await s.upload("broken.stl", binaryBox(10, 10, 10).subarray(0, 200));
    expect(broken.status).toBe(400);
    expect(broken.body.error).toContain("STL로 읽지 못했어요");
    expect(await stored(s.projectId)).toEqual([]); // 거절된 파일은 남지 않는다
    vi.stubEnv("LIMIT_UPLOAD_FILE_BYTES", "500");
    try {
      const big = await s.upload("big.stl", binaryBox(10, 10, 10));
      expect(big.status).toBe(413);
      expect(big.body.error).toContain("까지 올릴 수 있어요");
    } finally { vi.stubEnv("LIMIT_UPLOAD_FILE_BYTES", "8000000"); }
    expect((await s.upload("a.stl", binaryBox(10, 10, 10))).status).toBe(200);
    const same = await s.upload("again.stl", binaryBox(10, 10, 10));
    expect(same.status).toBe(409);
    expect(same.body.error).toContain("같은 파일");
    vi.stubEnv("LIMIT_UPLOAD_PROJECT_BYTES", "1000");
    try { expect((await s.upload("b.stl", binaryBox(11, 10, 10))).status).toBe(413); } finally { vi.stubEnv("LIMIT_UPLOAD_PROJECT_BYTES", "30000000"); }
    vi.stubEnv("LIMIT_UPLOADS_PER_PROJECT", "2");
    try {
      expect((await s.upload("b.3mf", threeMfBox(11, 10, 10))).status).toBe(200);
      const third = await s.upload("c.step", stepFile());
      expect(third.status).toBe(409);
      expect(third.body.error).toContain("2개까지");
    } finally { vi.stubEnv("LIMIT_UPLOADS_PER_PROJECT", "8"); }
    expect((await s.read()).uploads!.map((u) => u.format)).toEqual(["stl", "3mf"]);
  });

  it("STEP은 보관되고 내려받을 수 있지만 미리보기와 외형으로 쓰기는 안 된다", async () => {
    const s = await session("스텝");
    const up = await s.upload("part.step", stepFile());
    expect(up.status).toBe(200);
    const id = up.body.uploadId as string;
    expect(up.body.uploads[0].measure).toBeNull();
    expect(up.body.uploads[0].fit.verdict).toBe("unmeasured");
    expect((await s.get(id)).status).toBe(200);
    const preview = await s.get(id, "?preview=1");
    expect(preview.status).toBeGreaterThanOrEqual(400);
    const outer = await s.patch(id, { asOuterForm: true });
    expect(outer.status).toBeGreaterThanOrEqual(400);
    expect(outer.body.error).toContain("치수를 재지 못해서");
  });

  it("지우면 내용도 사라지고, 프로젝트를 지우면 올린 파일도 함께 지워진다", async () => {
    const s = await session("삭제");
    const a = await s.upload("a.stl", binaryBox(10, 10, 10));
    await s.upload("b.stl", binaryBox(12, 10, 10));
    expect(await stored(s.projectId)).toHaveLength(2);
    const removed = await s.remove(a.body.uploadId);
    expect(removed.status).toBe(200);
    expect((await s.read()).uploads!.map((u) => u.name)).toEqual(["b.stl"]);
    expect(await stored(s.projectId)).toHaveLength(1);
    expect((await s.get(a.body.uploadId)).status).toBe(404);
    expect((await s.remove(a.body.uploadId)).status).toBe(404);
    expect(await withVault(s.vault, () => deleteProject(s.projectId, "someone-else"))).toBe(false);
    expect(await stored(s.projectId)).toHaveLength(1);
    expect(await withVault(s.vault, () => deleteProject(s.projectId, s.userId))).toBe(true);
    expect(await stored(s.projectId)).toEqual([]);
  });

  it("올린 파일 칸이 없는 예전 프로젝트도 그대로 열린다", async () => {
    const s = await session("예전");
    const p = await s.read();
    expect(p.uploads).toBeUndefined();
    expect(p.referenceBuild).toBeUndefined();
    const project = await s.call("get_project", { projectId: s.projectId });
    expect(project.isError).toBeFalsy();
    expect((project.structuredContent as J).uploads).toEqual([]);
    expect((project.structuredContent as J).referenceBuild ?? null).toBeNull();
    expect((await s.list()).body.uploads).toEqual([]);
    expect(workbenchItems(p).some((i) => i.id === "document:uploads" || i.id === "document:reference")).toBe(false);
  });
});

// GLB·OBJ로 올린 외형, 올린 메시를 스케치에 세우기
/** 상자 하나가 든 GLB. 크기는 미터 [x 가로, y 높이, z 앞뒤], 발바닥이 y=0. 노드에 자리 옮김과 크기 배율을 둘 수 있다 */
function glbBox(w: number, h: number, d: number, node: J = {}): Uint8Array {
  const p = [[-w / 2, 0, -d / 2], [w / 2, 0, -d / 2], [w / 2, h, -d / 2], [-w / 2, h, -d / 2], [-w / 2, 0, d / 2], [w / 2, 0, d / 2], [w / 2, h, d / 2], [-w / 2, h, d / 2]];
  const idx = [0, 2, 1, 0, 3, 2, 4, 5, 6, 4, 6, 7, 0, 1, 5, 0, 5, 4, 3, 7, 6, 3, 6, 2, 0, 4, 7, 0, 7, 3, 1, 2, 6, 1, 6, 5];
  const bin = new Uint8Array(8 * 12 + 36 * 2); const view = new DataView(bin.buffer);
  p.flat().forEach((v, i) => view.setFloat32(i * 4, v, true)); idx.forEach((v, i) => view.setUint16(96 + i * 2, v, true));
  const json = { asset: { version: "2.0" }, scene: 0, scenes: [{ nodes: [0] }], nodes: [{ mesh: 0, ...node }], meshes: [{ primitives: [{ attributes: { POSITION: 0 }, indices: 1 }] }],
    accessors: [{ bufferView: 0, componentType: 5126, count: 8, type: "VEC3" }, { bufferView: 1, componentType: 5123, count: 36, type: "SCALAR" }],
    bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 96 }, { buffer: 0, byteOffset: 96, byteLength: 72 }], buffers: [{ byteLength: 168 }] };
  let text = JSON.stringify(json); while (text.length % 4) text += " ";
  const head = new TextEncoder().encode(text);
  const out = new Uint8Array(12 + 8 + head.length + 8 + bin.length); const o = new DataView(out.buffer);
  o.setUint32(0, 0x46546c67, true); o.setUint32(4, 2, true); o.setUint32(8, out.length, true);
  o.setUint32(12, head.length, true); o.setUint32(16, 0x4e4f534a, true); out.set(head, 20);
  o.setUint32(20 + head.length, bin.length, true); o.setUint32(24 + head.length, 0x004e4942, true); out.set(bin, 28 + head.length);
  return out;
}
const objBox = (w: number, h: number, d: number) => new TextEncoder().encode([
  ...[[0, 0, 0], [w, 0, 0], [w, h, 0], [0, h, 0], [0, 0, d], [w, 0, d], [w, h, d], [0, h, d]].map((v) => `v ${v.join(" ")}`),
  "f 1 4 3 2", "f 5 6 7 8", "f 1 2 6 5", "f 4 8 7 3", "f 1 5 8 4", "f 2/1/1 3/2/1 7/3/1 6/4/1"].join("\n"));

describe("GLB·OBJ로 올린 외형과, 올린 메시를 스케치에 세우기", () => {
  it("GLB는 미터를 mm로, y(위)를 z(위)로 옮겨 닫힌 STL로 저장한다. 노드의 자리 옮김과 배율도 따른다", async () => {
    const s = await session("글브");
    const up = await s.upload("dummy.glb", glbBox(0.4, 1.7, 0.2, { translation: [0, 0.1, 0], scale: [1, 1, 1] }));
    expect(up.status, JSON.stringify(up.body).slice(0, 300)).toBe(200);
    const u = (await s.read()).uploads![0];
    expect(u).toMatchObject({ name: "dummy.stl", format: "stl", convertedFrom: "glb" });
    expect(u.measure!.sizeMm.map(Math.round)).toEqual([400, 200, 1700]);
    expect(Math.round(u.measure!.bboxMin[2])).toBe(100);
    expect(u.measure).toMatchObject({ triangles: 12, watertight: true });
    expect(u.measure!.volumeMm3).toBeCloseTo(400 * 200 * 1700, -3); // 면의 방향이 뒤집히지 않았다
    expect((await s.get(u.id, "?preview=1")).status).toBe(200);
  });
  it("OBJ는 여러 각형을 삼각형으로 가르고 y를 위로 읽는다. 깨진 파일과 받지 않는 형식은 이유를 말한다", async () => {
    const s = await session("오비제이");
    const up = await s.upload("case.obj", objBox(30, 50, 20));
    expect(up.status, JSON.stringify(up.body).slice(0, 300)).toBe(200);
    const u = (await s.read()).uploads![0];
    expect(u).toMatchObject({ name: "case.stl", convertedFrom: "obj" });
    expect(u.measure!.sizeMm.map(Math.round)).toEqual([30, 20, 50]);
    expect(u.measure).toMatchObject({ triangles: 12, watertight: true });
    const broken = await s.upload("bad.glb", new TextEncoder().encode("this is not a glb file at all"));
    expect(broken.status).toBe(400); expect(broken.body.error).toContain("GLB");
    expect((await s.upload("empty.obj", new TextEncoder().encode("v 0 0 0\nv 1 0 0\n"))).body.error).toContain("면");
    const fbx = await s.upload("man.fbx", new Uint8Array(40));
    expect(fbx.status).toBe(415); expect(fbx.body.error).toContain("GLB");
    expect((await s.read()).uploads).toHaveLength(1);
  });
  it("올린 메시를 show_concept의 assets에 upload/<id>로 세운다. 바닥 가운데가 자리에 오고, heightMm로 높이를 맞춘다", async () => {
    const s = await session("세우기");
    await s.upload("dummy.glb", glbBox(0.4, 1.7, 0.2));
    const u = (await s.read()).uploads![0];
    const shown = await s.call("show_concept", { projectId: s.projectId, title: "내 더미", assets: [{ asset: `upload/${u.id}`, position: [0, 0, 0], rotation: [0, 0, 180], heightMm: 1600, opacity: 0.6 }], parts: [{ name: "등 센서", primitive: "box", size: [40, 15, 40], position: [0, -110, 1100] }] });
    expect(shown.isError, JSON.stringify(shown).slice(0, 400)).toBeFalsy();
    const placed = (await s.read()).concepts![0].assets![0];
    expect(placed).toMatchObject({ asset: `upload/${u.id}`, name: "dummy", rotation: [0, 0, 180] });
    expect(placed.upload!.scale).toBeCloseTo(1600 / 1700, 4);
    expect(placed.upload!.origin.map(Math.round)).toEqual([0, 0, 0]);
    expect(placed.sizeMm[2]).toBe(1600);
    expect(JSON.stringify(placed)).not.toContain(u.key); // 내용을 푸는 열쇠는 스케치에 들어가지 않는다
    // 이름으로도 부른다. 없는 파일, STEP, 쓸 수 없는 값은 이유와 함께 거절한다
    expect((await s.call("show_concept", { projectId: s.projectId, title: "이름으로", assets: [{ asset: "upload/dummy.stl" }] })).isError).toBeFalsy();
    const none = await s.call("show_concept", { projectId: s.projectId, title: "없음", assets: [{ asset: "upload/00000000-nope" }] });
    expect(none.isError).toBe(true); expect(JSON.stringify(none)).toContain("list_shape_uploads");
    expect((await s.call("show_concept", { projectId: s.projectId, title: "자세", assets: [{ asset: `upload/${u.id}`, pose: "sitting" }] })).isError).toBe(true);
    await s.upload("part.step", stepFile());
    const step = (await s.read()).uploads!.find((x) => x.format === "step")!;
    expect((await s.call("show_concept", { projectId: s.projectId, title: "스텝", assets: [{ asset: `upload/${step.id}` }] })).isError).toBe(true);
    // 다른 사람의 프로젝트에 올린 파일은 부를 수 없다
    const other = await session("남");
    expect((await other.call("show_concept", { projectId: other.projectId, title: "남의 것", assets: [{ asset: `upload/${u.id}` }] })).isError).toBe(true);
  });
});
