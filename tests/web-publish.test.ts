import { mkdtemp, rm } from "node:fs/promises";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { callTool } from "../apps/web/lib/mcp-tools";
import { GET, POST } from "../apps/web/app/api/code/[projectId]/publish/route";
import { deleteOwnerData, getProject } from "../apps/web/lib/local-project-store";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { vaultFor } from "../apps/web/lib/vault";
import { appIcon, buildSite } from "../apps/web/lib/web-publish/bundle";
import { rawLink, readLink, rekeyLink } from "../apps/web/lib/web-publish/store";
import { cookie, get, ORIGIN, personWithCircuit, post, type Person } from "./code-kit";
import { fakeCloudflare, FAKE_TOKEN } from "./fake-cloudflare.mjs";

void callTool;
let folder: string, server: Server; const cloud = fakeCloudflare();
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-publish-"));
  for (const [k, v] of Object.entries({ FORGE_TEST_DATA_FILE: path.join(folder, "projects.json"), FORGE_TEST_USERS_FILE: path.join(folder, "users.json"), FORGE_TEST_AUDIT_FILE: path.join(folder, "audit.jsonl"), APP_MODE: "mock", SESSION_SECRET: "test-secret-for-publish-0123456789abcdef", APP_BASE_URL: ORIGIN })) vi.stubEnv(k, v);
  server = createServer(cloud.handle); await new Promise<void>((done) => server.listen(0, "127.0.0.1", done));
  vi.stubEnv("CLOUDFLARE_API_BASE", `http://127.0.0.1:${(server.address() as AddressInfo).port}/client/v4`);
});
afterAll(async () => { server.close(); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); cloud.reset(); });

const at = (p: Person) => ({ params: Promise.resolve({ projectId: p.projectId }) });
const act = async (p: Person, body: unknown, as = p) => { const r = await POST(post(`/api/code/${p.projectId}/publish`, body, cookie(as.token)), at(p)); return { status: r.status, body: await r.json() as Record<string, any> }; };
const look = async (p: Person) => await (await GET(get(`/api/code/${p.projectId}/publish`, cookie(p.token)), at(p))).json() as Record<string, any>;
const page = '<!doctype html><html><head><title>t</title></head><body><script type="module" src="./app.js"></script></body></html>';
async function maker(name: string) { const p = await personWithCircuit(name); await p.tool("code_write", { path: "web/walk/index.html", content: page }); await p.tool("code_write", { path: "web/walk/app.js", content: "document.title='1';\n" }); return p; }
const of = (site: ReturnType<typeof buildSite>, file: string) => site.files.find((f) => f.path === file)?.body.toString("utf8");

describe("올릴 묶음", () => {
  it("설치에 필요한 것을 채우고, 화면과 상관없는 파일은 빼고, 폴더 밖에서 부르는 파일은 함께 담는다", () => {
    const site = buildSite([{ path: "web/walk/index.html", content: page }, { path: "web/walk/app.js", content: "import '../lib/a.js'; const s=navigator.usb;" }, { path: "web/lib/a.js", content: "let a" }, { path: "web/lib/b.js", content: "let b" }, { path: "firmware/x/x.ino", content: "x" }, { path: "web/walk/secrets.json", content: "{}" }, { path: "web/walk/note.md", content: "n" }], "web/walk/index.html", "걸음");
    expect(site.files.map((f) => f.path)).toEqual(["/lib/a.js", "/walk/app.js", "/walk/dalgrak-icon-180.png", "/walk/dalgrak-icon-192.png", "/walk/dalgrak-icon-512.png", "/walk/dalgrak-offline.js", "/walk/dalgrak.webmanifest", "/walk/index.html"]);
    expect(site.start).toBe("/walk/"); expect(of(site, "/walk/index.html")).toContain('rel="manifest"'); expect(JSON.parse(of(site, "/walk/dalgrak.webmanifest")!)).toMatchObject({ name: "걸음", display: "standalone" });
    expect(site.notes.join()).toContain("아이폰");
  });
  it("만든 사람이 넣어 둔 매니페스트와 오프라인 파일은 그대로 둔다", () => {
    const html = page.replace("</head>", '<link rel="manifest" href="./m.webmanifest"></head>');
    const site = buildSite([{ path: "web/index.html", content: html }, { path: "web/m.webmanifest", content: "{}" }, { path: "web/app.js", content: "navigator.serviceWorker.register('./sw.js')" }, { path: "web/sw.js", content: "1" }], "web/index.html", "x");
    expect(site.files.map((f) => f.path)).toEqual(["/app.js", "/dalgrak-icon-180.png", "/index.html", "/m.webmanifest", "/sw.js"]); expect(site.start).toBe("/");
  });
  it("맨 위 폴더의 화면은 그것이 부르는 파일만 올린다. 이름이 index.html이 아니어도 열린다", () => {
    const site = buildSite([{ path: "view.html", content: page }, { path: "app.js", content: "1" }, { path: "SPEC.txt", content: "비공개" }], "view.html", "x");
    expect(site.files.some((f) => f.path === "/SPEC.txt")).toBe(false); expect(of(site, "/index.html")).toBe(of(site, "/view.html")); expect(site.start).toBe("/");
  });
  it("열쇠가 들어 있거나 부르는 파일이 없으면 올리지 않는다", () => {
    expect(() => buildSite([{ path: "web/index.html", content: page }], "web/index.html", "x")).toThrow("web/app.js");
    expect(() => buildSite([{ path: "web/index.html", content: page }, { path: "web/app.js", content: `const k="ghp_${"a".repeat(36)}"` }], "web/index.html", "x")).toThrow("비밀 열쇠");
  });
  it("앱 그림은 올바른 PNG다", () => { const png = appIcon(180); expect(png.subarray(1, 4).toString()).toBe("PNG"); expect(png.readUInt32BE(16)).toBe(180); });
});

describe("내 Cloudflare에 올리기", () => {
  it("연결 → 사람이 처음 올리기 → AI가 고쳐 다시 올리기 → 내리기", async () => {
    const p = await maker("올림");
    expect((await p.tool("publish_web_app")).structuredContent).toMatchObject({ published: false, needsPerson: true });
    expect((await act(p, { action: "connect", token: FAKE_TOKEN })).body.account).toBe("가짜 계정");
    expect((await p.tool("publish_web_app")).structuredContent).toMatchObject({ needsPerson: true }); expect(cloud.sites.size).toBe(0);
    const up = await act(p, { action: "publish", entry: "web/walk/index.html", name: "my-walk" });
    expect(up.status, JSON.stringify(up.body)).toBe(200); const app = up.body.apps[0].published;
    expect(app.url).toMatch(/^https:\/\/my-walk\.dalgrak-[0-9a-f]{8}\.workers\.dev\/$/); expect(app.changed).toBe(false);
    expect(cloud.sites.get("my-walk")!.files["/app.js"]).toContain("title='1'"); expect(cloud.sites.get("my-walk")!.enabled).toBe(true);
    await p.tool("code_edit", { path: "web/walk/app.js", edits: [{ old: "'1'", new: "'2'" }] });
    expect((await look(p)).apps[0].published.changed).toBe(true);
    const again = await p.tool("publish_web_app"); expect(again.structuredContent).toMatchObject({ published: true, url: app.url });
    expect(cloud.sites.get("my-walk")!.files["/app.js"]).toContain("title='2'"); expect(cloud.sites.get("my-walk")!.files["/index.html"]).toContain("manifest"); expect((await look(p)).apps[0].published.changed).toBe(false);
    expect((await act(p, { action: "remove", entry: "web/walk/index.html" })).body.apps[0].published).toBeNull(); expect(cloud.sites.size).toBe(0);
  });
  it("열쇠는 잠겨 있고, 어디로도 나가지 않고, 링크를 바꿔도 열리고, 탈퇴하면 지워진다", async () => {
    const p = await maker("열쇠"); const r = await act(p, { action: "connect", token: FAKE_TOKEN });
    expect(JSON.stringify([r.body, await look(p), await p.inVault(() => getProject(p.projectId)), await p.tool("get_project")])).not.toContain(FAKE_TOKEN);
    expect(await rawLink(p.userId)).not.toContain(FAKE_TOKEN);
    const next = vaultFor("다른 링크", p.userId); await rekeyLink(vaultFor(p.token, p.userId), next); expect((await readLink(next))?.token).toBe(FAKE_TOKEN); expect(await readLink(vaultFor(p.token, p.userId))).toBeNull();
    await p.inVault(() => deleteOwnerData(p.userId)); expect(await rawLink(p.userId)).toBeNull();
  });
  it("계정에 이미 있는 다른 프로그램을 덮어쓰지 않는다", async () => {
    const p = await maker("덮기"); await act(p, { action: "connect", token: FAKE_TOKEN }); cloud.sites.set("shop", { files: {}, enabled: true });
    const r = await act(p, { action: "publish", entry: "web/walk/index.html", name: "shop" }); expect(r.status).toBe(409); expect(r.body.error).toContain("이미 쓰는 이름"); expect(cloud.sites.get("shop")!.files).toEqual({});
  });
  it("틀린 열쇠, 계정 여럿, 남의 프로젝트", async () => {
    const p = await maker("주인"), other = await personWithCircuit("남");
    expect((await act(p, { action: "connect", token: "x".repeat(40) })).body.error).toContain("열쇠"); expect((await look(p)).account).toBeNull();
    cloud.accounts.push({ id: "b".repeat(32), name: "둘째" }); const many = await act(p, { action: "connect", token: FAKE_TOKEN }); expect(many.body.pick).toHaveLength(2); expect(many.body.account).toBeNull();
    expect((await act(p, { action: "connect", token: FAKE_TOKEN, accountId: "b".repeat(32) })).body.account).toBe("둘째");
    expect((await act(p, { action: "publish", entry: "web/walk/index.html" }, other)).status).toBe(404); expect(cloud.sites.size).toBe(0);
  });
});
