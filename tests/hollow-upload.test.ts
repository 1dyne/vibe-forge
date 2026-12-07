import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readdir, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { analyzeMesh, parseStl } from "@dalgeurak/print-check";
import { callTool, SERVER_INSTRUCTIONS, TOOLS } from "../apps/web/lib/mcp-tools";
import { POST as uploadPost } from "../apps/web/app/api/projects/[id]/uploads/route";
import { GET as uploadGet, POST as hollowPost, DELETE as uploadDelete } from "../apps/web/app/api/projects/[id]/uploads/[uploadId]/route";
import { deleteProject, getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { uploadsMarkdown } from "../apps/web/lib/uploads/markdown";
import { binaryBox, BOX_FACES } from "./shape-mesh";
import { box, dumbbell, sphere, toStl } from "./hollow-mesh";

// 속 비우기의 경로: 사람만 누른다, 벽 두께는 부위의 값이나 사람이 준 값, 만든 파일은 올린 파일과 같은 저장소·상한·삭제를 따른다,
// AI는 결과 요약만 읽는다.

const SECRET = "test-secret-for-hollow-0123456789abcdef";
const ORIGIN = "http://localhost:3000";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-hollow-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterEach(() => { for (const name of ["LIMIT_UPLOAD_PROJECT_BYTES", "LIMIT_HOLLOW_GRID_NODES", "LIMIT_HOLLOW_TIME_MS"]) delete process.env[name]; });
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
  const upload = async (fileName: string, bytes: Uint8Array) => {
    const res = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${projectId}/uploads?name=${encodeURIComponent(fileName)}`, { method: "POST", headers: { "content-type": "application/octet-stream", cookie, origin: ORIGIN }, body: bytes as unknown as BodyInit }), { params: Promise.resolve({ id: projectId }) });
    const body = await res.json() as J;
    return body.uploadId as string;
  };
  const get = (uploadId: string, query = "", id = projectId) => uploadGet(new NextRequest(`${ORIGIN}/api/projects/${id}/uploads/${uploadId}${query}`, { headers: { cookie } }), { params: Promise.resolve({ id, uploadId }) });
  const hollow = async (uploadId: string, body: J, opts: { id?: string; headers?: J } = {}) => {
    const id = opts.id ?? projectId;
    const res = await hollowPost(new NextRequest(`${ORIGIN}/api/projects/${id}/uploads/${uploadId}`, { method: "POST", headers: opts.headers ?? json, body: JSON.stringify(body) }), { params: Promise.resolve({ id, uploadId }) });
    return { status: res.status, body: await res.json() as J };
  };
  const remove = async (uploadId: string, query = "") => { const res = await uploadDelete(new NextRequest(`${ORIGIN}/api/projects/${projectId}/uploads/${uploadId}${query}`, { method: "DELETE", headers: json }), { params: Promise.resolve({ id: projectId, uploadId }) }); return { status: res.status, body: await res.json() as J }; };
  const read = async () => (await withVault(vault, () => getProject(projectId)))!;
  return { projectId, userId: user.id, call, upload, get, hollow, remove, read, vault, cookie };
}
const stored = async (projectId: string) => readdir(path.join(folder, "uploads", projectId)).catch(() => [] as string[]);
const stl = async (res: Response) => { const bytes = new Uint8Array(await res.arrayBuffer()); const r = parseStl(bytes); if (!r.ok) throw new Error(r.error); const s = analyzeMesh(r.mesh); return { bytes, stats: s, closed: s.openEdges === 0 && s.nonManifoldEdges === 0 && s.inconsistentEdges === 0 }; };

describe("속 비우기는 사람이 화면에서 누른다", () => {
  it("벽 두께가 없으면 만들지 않고 묻는다. 주면 속 빈 파일과 가른 두 조각이 나온다", async () => {
    const s = await session("hollow-a");
    const id = await s.upload("ball.stl", toStl(await sphere(20)));
    const asked = await s.hollow(id, { mode: "split" });
    expect(asked.status).toBe(422);
    expect(asked.body.error).toContain("벽 두께를 정해 주세요");
    expect((await s.read()).uploads![0].hollowed).toBeUndefined();
    expect(await stored(s.projectId)).toHaveLength(1);
    expect((await (await s.get(id, "?hollow=whole")).json()).error).toContain("아직 속을 비우지 않았어요");
    expect((await (await s.get(id, "?hollowStatus=1")).json()).progress).toBeNull();

    const done = await s.hollow(id, { wallMm: 2, mode: "split" });
    expect(done.status).toBe(200);
    const h = (await s.read()).uploads![0].hollowed!;
    expect(h).toMatchObject({ wallMm: 2, wallFrom: "person", mode: "split", cavities: 1 });
    // 가르는 자리를 주지 않으면 달그락의 제안(가장 짧은 방향의 가운데)을 쓴다
    expect(h.split).toMatchObject({ ok: true, askedMm: 0 });
    expect(h.pieces.map((p) => p.piece)).toEqual(["whole", "a", "b"]);
    expect(h.pieces.every((p) => p.closed)).toBe(true);
    expect(h.minWallMm).toBeGreaterThan(1.8);
    expect(h.shellMm3).toBeCloseTo(h.outerMm3 - h.cavityMm3, 0);
    expect(h.fit.verdict).toBe("no_parts");
    // 화면에 가는 응답의 요약(uploads)에는 열쇠가 없다
    expect(JSON.stringify(done.body.uploads)).not.toContain(h.key);
    // 대화 기록에 남는다
    expect((await s.read()).messages.at(-1)!.text).toContain("속을 비웠어요");

    // 내려받기: 한 덩어리와 두 조각. 모두 닫힌 덩어리이고 기록한 부피와 같다
    const whole = await s.get(id, "?hollow=whole");
    expect(whole.headers.get("content-type")).toBe("model/stl");
    expect(decodeURIComponent(whole.headers.get("content-disposition")!)).toContain("ball-속빈.stl");
    const w = await stl(whole);
    expect(w.closed).toBe(true);
    expect(w.bytes.length).toBe(h.bytes);
    expect(w.stats.signedVolume).toBeCloseTo(h.shellMm3, 0);
    const a = await stl(await s.get(id, "?hollow=a")), b = await stl(await s.get(id, "?hollow=b"));
    expect(a.closed && b.closed).toBe(true);
    expect(a.stats.signedVolume + b.stats.signedVolume).toBeCloseTo(h.shellMm3, 0);
    expect(a.stats.signedVolume).toBeCloseTo(h.pieces[1].volumeMm3, 0);
    expect((await s.get(id, "?hollow=c")).status).toBe(400);
    // 올린 원본은 그대로다
    expect((await stl(await s.get(id))).stats.triangles).toBe(2048);
  }, 60_000);

  it("이은 부위에 벽 두께가 있으면 그 값을 쓴다. 안 부품이 빈 속에 들어가는지도 잰다", async () => {
    const s = await session("hollow-b");
    const id = await s.upload("body.stl", toStl(await box(60, 40, 30)));
    // 부위와 부품 배치를 프로젝트 기록에 바로 넣는다(하우징 도구의 흐름은 다른 시험이 본다)
    await withVault(s.vault, () => mutateProject(s.projectId, (p) => {
      p.productForm = { summary: "", answers: [], shape: [], features: [], internals: [{ ref: "U1", label: "보드", size: [30, 20, 6], position: [0, 0, 2] }], material: "", updatedAt: "2026-01-02T00:00:00.000Z" } as any;
      p.housing = { summary: "", regions: [{ id: "body", name: "몸통", shapeNames: [], method: "print_fdm", material: { name: "PLA", thicknessMm: 2.4 }, joins: [], finish: "", steps: [], outputs: [], costKrw: 0, hours: 0 }], order: ["body"], openings: [] } as any;
      p.uploads![0].regionId = "body";
    }));
    const done = await s.hollow(id, { mode: "whole" });
    expect(done.status).toBe(200);
    const h = (await s.read()).uploads![0].hollowed!;
    expect(h).toMatchObject({ wallMm: 2.4, wallFrom: "region", mode: "whole", split: null, drain: null });
    expect(h.pieces.map((p) => p.piece)).toEqual(["whole"]);
    expect(h.fit.verdict).toBe("fits");
    expect((await s.get(id, "?hollow=a")).status).toBe(404);
  }, 60_000);

  it("AI에게는 실행하는 도구가 없고, 요약만 읽는다(열쇠는 나가지 않는다)", async () => {
    const s = await session("hollow-c");
    const id = await s.upload("two.stl", toStl(await dumbbell(15, 1.8, 40)));
    const before = await s.call("list_shape_uploads", { projectId: s.projectId });
    expect(before.content[0].text).toContain("서버의 속 비우기: 아직 하지 않았어요");
    expect((await s.hollow(id, { wallMm: 2, mode: "whole", drain: { diameterMm: 3, count: 1 } })).status).toBe(200);
    const p = await s.read(), h = p.uploads![0].hollowed!;
    expect(h.cavities).toBe(2);
    expect(h.drain).toMatchObject({ diameterMm: 3, holes: 2 });
    const listed = await s.call("list_shape_uploads", { projectId: s.projectId });
    const text = listed.content[0].text as string;
    expect(text).toContain("서버가 속을 비운 결과");
    expect(text).toContain("벽 2mm");
    expect(text).toContain("방 2개");
    expect(text).toContain("물 빼는 구멍: 지름 3mm 2개");
    expect(text).toContain("실제로 뽑아 확인한 것은 아니에요");
    const data = JSON.stringify(listed.structuredContent);
    expect(data).toContain("\"minWallMm\"");
    expect(data).not.toContain(h.key);
    expect(data).not.toContain(p.uploads![0].key);
    const whole = JSON.stringify((await s.call("get_project", { projectId: s.projectId })).structuredContent);
    expect(whole).not.toContain(h.key);
    // 속 비우기를 실행하는 도구는 없다. 지침은 사람이 누른다고 말한다
    expect(TOOLS.some((t) => /hollow/i.test(t.name))).toBe(false);
    expect(TOOLS.find((t) => t.name === "list_shape_uploads")!.description).toContain("속 비우기를 실행하는 것은 사람뿐");
    expect(SERVER_INSTRUCTIONS).toContain("'속 비우기'를 누르면 서버가 속 빈 파일을 만든다");
    expect(SERVER_INSTRUCTIONS).not.toContain("서버가 속을 비우지 않는다");
    const guide = (await s.call("dalgeurak_guide", {})).content[0].text as string;
    expect(guide).toContain("올린 껍데기의 속 비우기는 서버가 한다. 다만 누르는 것은 사람이다");
    expect(guide).not.toContain("올린 파일의 속을 직접 비우지 않는다");
    // 내려받는 문서에도 결과가 들어간다
    expect(uploadsMarkdown(p)).toContain("서버가 속을 비운 결과");
  }, 60_000);

  it("남의 프로젝트, 출처 없는 요청, 틀린 입력은 거절한다", async () => {
    const s = await session("hollow-d"), other = await session("hollow-e");
    const id = await s.upload("ball.stl", toStl(await sphere(12, 32)));
    expect((await other.hollow(id, { wallMm: 2, mode: "whole" }, { id: s.projectId })).status).toBe(404);
    expect((await s.hollow(id, { wallMm: 2, mode: "whole" }, { headers: { "content-type": "application/json", cookie: s.cookie, origin: "https://evil.example" } })).status).toBe(403);
    expect((await s.hollow(id, { wallMm: 2 })).status).toBe(400);
    expect((await s.hollow(id, { wallMm: 2, mode: "whole", drain: { diameterMm: 0.2, count: 1 } })).status).toBe(400);
    const both = await s.hollow(id, { wallMm: 2, mode: "split", drain: { diameterMm: 2, count: 1 } });
    expect(both.status).toBe(400);
    expect(both.body.error).toContain("한 덩어리에만");
    const edge = await s.hollow(id, { wallMm: 2, mode: "split", split: { axis: "z", atMm: 11.5 } });
    expect(edge.status).toBe(400);
    expect(edge.body.error).toContain("끝에 너무 가까워요");
    const thick = await s.hollow(id, { wallMm: 8, mode: "whole" });
    expect(thick.status).toBe(422);
    expect(thick.body.error).toMatch(/빈 공간이/);
    expect((await s.read()).uploads![0].hollowed).toBeUndefined();
    expect(await stored(s.projectId)).toHaveLength(1);
  }, 60_000);

  it("닫히지 않은 메시와 덩어리가 여럿인 파일은 거절한다", async () => {
    const s = await session("hollow-f");
    const open = await s.upload("open.stl", binaryBox(30, 30, 30, BOX_FACES.slice(0, 10)));
    const r = await s.hollow(open, { wallMm: 2, mode: "whole" });
    expect(r.status).toBe(422);
    expect(r.body.error).toContain("닫힌 면이 아니라서");
    const a = await box(20, 20, 20), b = await box(20, 20, 20);
    const two = { positions: [...a.positions, ...b.positions.map((v, i) => (i % 3 === 0 ? v + 40 : v))], indices: [...a.indices, ...b.indices.map((i) => i + a.positions.length / 3)] };
    const r2 = await s.hollow(await s.upload("two.stl", toStl(two)), { wallMm: 2, mode: "whole" });
    expect(r2.status).toBe(422);
    expect(r2.body.error).toContain("덩어리가 2개");
  });
});

describe("저장: 올린 파일과 같은 저장소, 같은 상한, 함께 지우기", () => {
  it("잠가서 저장하고, 다시 만들면 앞의 것을 지우고, 올린 파일이나 프로젝트를 지우면 함께 지운다", async () => {
    const s = await session("hollow-g");
    const id = await s.upload("ball.stl", toStl(await sphere(15, 32)));
    expect((await s.hollow(id, { wallMm: 2, mode: "whole" })).status).toBe(200);
    const first = (await s.read()).uploads![0].hollowed!;
    expect(await stored(s.projectId)).toEqual(expect.arrayContaining([`${id}.bin`, `${first.id}.bin`]));
    // 디스크의 내용은 잠겨 있다(파일 머리글이 그대로 보이지 않는다)
    const raw = await readFile(path.join(folder, "uploads", s.projectId, `${first.id}.bin`));
    expect(raw.includes(Buffer.from("dalgrak forge hollow"))).toBe(false);
    expect(raw.length).toBeGreaterThan(first.bytes);
    // 다시 만들면 앞의 파일은 사라진다
    expect((await s.hollow(id, { wallMm: 3, mode: "whole" })).status).toBe(200);
    const second = (await s.read()).uploads![0].hollowed!;
    expect(second.id).not.toBe(first.id);
    expect(second.wallMm).toBe(3);
    expect(await stored(s.projectId)).toHaveLength(2);
    expect(await stored(s.projectId)).not.toContain(`${first.id}.bin`);
    // 속 빈 파일만 지우기
    expect((await s.remove(id, "?hollow=1")).status).toBe(200);
    expect((await s.read()).uploads![0].hollowed).toBeUndefined();
    expect(await stored(s.projectId)).toEqual([`${id}.bin`]);
    // 올린 파일을 지우면 속 빈 파일도 지운다
    expect((await s.hollow(id, { wallMm: 2, mode: "whole" })).status).toBe(200);
    expect(await stored(s.projectId)).toHaveLength(2);
    expect((await s.remove(id)).status).toBe(200);
    expect(await stored(s.projectId)).toEqual([]);
    // 프로젝트를 지우면 모두 지운다
    const again = await s.upload("ball2.stl", toStl(await sphere(15, 32)));
    expect((await s.hollow(again, { wallMm: 2, mode: "whole" })).status).toBe(200);
    expect(await stored(s.projectId)).toHaveLength(2);
    expect(await withVault(s.vault, () => deleteProject(s.projectId, s.userId))).toBe(true);
    expect(await stored(s.projectId)).toEqual([]);
  }, 60_000);

  it("프로젝트의 파일 합계 상한을 넘으면 저장하지 않고 알린다. 속 빈 파일도 합계에 센다", async () => {
    const s = await session("hollow-h");
    const ball = toStl(await sphere(15, 32));
    const id = await s.upload("ball.stl", ball);
    vi.stubEnv("LIMIT_UPLOAD_PROJECT_BYTES", String(ball.length + 100_000));
    const r = await s.hollow(id, { wallMm: 2, mode: "whole" });
    expect(r.status).toBe(413);
    expect(r.body.error).toContain("합계");
    expect(await stored(s.projectId)).toHaveLength(1);
    vi.stubEnv("LIMIT_UPLOAD_PROJECT_BYTES", "30000000");
    expect((await s.hollow(id, { wallMm: 2, mode: "whole" })).status).toBe(200);
    const h = (await s.read()).uploads![0].hollowed!;
    // 올린 파일 + 속 빈 파일이 상한을 채우면 새 파일을 올리지 못한다
    vi.stubEnv("LIMIT_UPLOAD_PROJECT_BYTES", String(ball.length + h.bytes + 100));
    const res = await uploadPost(new NextRequest(`${ORIGIN}/api/projects/${s.projectId}/uploads?name=more.stl`, { method: "POST", headers: { "content-type": "application/octet-stream", cookie: s.cookie, origin: ORIGIN }, body: binaryBox(10, 10, 10) as unknown as BodyInit }), { params: Promise.resolve({ id: s.projectId }) });
    expect(res.status).toBe(413);
    vi.stubEnv("LIMIT_UPLOAD_PROJECT_BYTES", "30000000");
  }, 60_000);

  it("시간 상한과 격자 상한을 넘으면 저장하지 않고 이유를 알린다", async () => {
    const s = await session("hollow-i");
    const id = await s.upload("ball.stl", toStl(await sphere(20)));
    vi.stubEnv("LIMIT_HOLLOW_GRID_NODES", "20000");
    const grid = await s.hollow(id, { wallMm: 2, mode: "whole" });
    expect(grid.status).toBe(413);
    expect(grid.body.error).toContain("격자 상한");
    vi.stubEnv("LIMIT_HOLLOW_GRID_NODES", "6000000");
    vi.stubEnv("LIMIT_HOLLOW_TIME_MS", "5");
    const time = await s.hollow(id, { wallMm: 2, mode: "whole" });
    expect(time.status).toBe(413);
    expect(time.body.error).toContain("시간 상한");
    vi.stubEnv("LIMIT_HOLLOW_TIME_MS", "60000");
    expect(await stored(s.projectId)).toHaveLength(1);
    // 멈춘 뒤에도 다음 속 비우기를 할 수 있다
    expect((await s.hollow(id, { wallMm: 2, mode: "whole" })).status).toBe(200);
  }, 60_000);
});
