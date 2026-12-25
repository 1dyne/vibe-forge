import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { randomUUID } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { activeStore } from "./at-rest";
import { GET as devicesGet, POST as devicesPost } from "../apps/web/app/api/devices/route";
import { DELETE as deviceDelete, PATCH as devicePatch } from "../apps/web/app/api/devices/[id]/route";
import { GET as noticesGet } from "../apps/web/app/api/device/v1/notifications/route";
import { POST as readPost } from "../apps/web/app/api/device/v1/notifications/read/route";
import { GET as streamGet } from "../apps/web/app/api/device/v1/notifications/stream/route";
import { POST as dataPost } from "../apps/web/app/api/device/v1/data/route";
import { GET as meGet } from "../apps/web/app/api/device/v1/me/route";
import { DELETE as viewDelete, GET as viewGet } from "../apps/web/app/api/projects/[id]/device-data/route";
import { POST as pagesPost } from "../apps/web/app/api/projects/[id]/pen-pages/route";
import { POST as examplesPost } from "../apps/web/app/api/projects/[id]/device-examples/route";
import { POST as noticePost } from "../apps/web/app/api/admin/device-notice/route";
import { POST as qaPost } from "../apps/web/app/api/projects/[id]/qa/route";
import { POST as mcpPost } from "../apps/web/app/api/mcp/route";
import { addPoint, checkLines, INGEST_LIMITS, latestValues, pageSize, PEN_LIMITS, penPoint, series, strokeShape, type PenStroke, type Sample } from "../apps/web/lib/device/data";
import { openWith, publicKeyOf, sealTo, seedFromToken, tokenHash } from "../apps/web/lib/device/crypto";
import { esp32Example, EXAMPLE_FILES, linuxExample } from "../apps/web/lib/device/examples";
import { diffNotices, fingerprint, KIND_INFO, NOTICE_KINDS, PROJECT_MAX, TITLE_MAX } from "../apps/web/lib/device/notify";
import { DEVICE_LIMITS, deviceStoreText, devicesOfOwner, dataAfter, pushData, pushEvents, eventsAfter } from "../apps/web/lib/device/store";
import { annotateProject, createProject, deleteOwnerData, deleteProject, getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { callTool, SERVER_INSTRUCTIONS, TOOLS } from "../apps/web/lib/mcp-tools";
import { checkPhotos } from "../apps/web/lib/photo-rules";
import type { DataContract, LocalProject } from "../apps/web/lib/project-types";
import { RATE_LIMITS, resetRateLimits } from "../apps/web/lib/rate-limit";
import { endPool } from "../apps/web/lib/row-store";
import { signSession, userSessionValue } from "../apps/web/lib/session";
import { createUser, updateUser } from "../apps/web/lib/users";
import { vaultFor, withVault, type Vault } from "../apps/web/lib/vault";
import { workbenchItems } from "../apps/web/lib/workbench";

// 만든 기기와 달그락이 주고받는 길. 스펙의 줄마다 확인한다 (docs/DEVICE-API.md).
// 파일 저장소로 돈다. Postgres로도 같은 테스트를 돌리려면:
//   FORGE_TEST_DATABASE_URL=postgresql://... npx vitest run tests/device.test.ts

const SECRET = "test-secret-for-device-api-0123456789abcdef";
const ORIGIN = "http://localhost:3000";
const NOW = "2026-12-07T00:00:00.000Z";

const CONTRACT: DataContract = {
  transport: "wifi_http", format: "kv", baud: null, runs: [], updatedAt: NOW,
  messages: [
    { id: "env", direction: "device_to_app", prefix: "temp=", description: "온도와 습도", fields: [{ name: "temp", type: "float", unit: "°C", min: -20, max: 60 }, { name: "hum", type: "int", unit: "%", min: 0, max: 100 }], example: "temp=23.5;hum=40" },
    { id: "led", direction: "app_to_device", prefix: "led=", description: "불 켜기", fields: [{ name: "led", type: "bool" }], example: "led=1" }
  ]
};
const PEN: DataContract = {
  transport: "ble", format: "csv", baud: null, runs: [], updatedAt: NOW,
  messages: [{ id: "stroke", direction: "device_to_app", prefix: "P", description: "펜 점", fields: [{ name: "pen", type: "bool" }, { name: "x", type: "float", min: 0, max: 210 }, { name: "y", type: "float", min: 0, max: 297 }, { name: "t", type: "int" }, { name: "p", type: "int", min: 0, max: 1023 }], example: "P,1,10.5,20,100,512" }]
};

type Person = { id: string; token: string; cookie: string; vault: Vault };
let folder: string;
let operatorCookie: string;

async function person(name: string): Promise<Person> {
  const { user, token } = await createUser(name, false);
  return { id: user.id, token, cookie: "dalgeurak_session=" + userSessionValue(token), vault: vaultFor(token, user.id) };
}
async function project(who: Person, name: string, contract: DataContract | null = CONTRACT): Promise<LocalProject> {
  return withVault(who.vault, async () => {
    const made = await createProject("비밀 아이디어 원문", { projectName: name, oneLiner: "한 줄", reply: "첫 답", slotUpdates: [], tasks: [] }, "mock", [], { ownerId: who.id });
    return contract ? mutateProject(made.id, (p) => { p.dataContract = contract; }) : made;
  });
}
const web = (cookie: string, url: string, method = "GET", body?: unknown) => new NextRequest(`${ORIGIN}${url}`, { method, headers: { cookie, origin: ORIGIN, "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const dev = (token: string | null, url: string, init: { method?: string; body?: string; headers?: Record<string, string>; signal?: AbortSignal } = {}) =>
  new NextRequest(`${ORIGIN}/api/device/v1${url}`, { method: init.method ?? "GET", headers: { ...(token ? { authorization: `Bearer ${token}` } : {}), ...(init.headers ?? {}) }, ...(init.body === undefined ? {} : { body: init.body }), ...(init.signal ? { signal: init.signal } : {}) });
async function newDevice(cookie: string, name: string, projectId: string | null) {
  const res = await devicesPost(web(cookie, "/api/devices", "POST", { name, projectId }));
  const body = await res.json();
  return { status: res.status, id: body.device?.id as string, token: body.token as string, body };
}
const settle = () => new Promise((resolve) => setTimeout(resolve, 60));
const notices = async (token: string, query = "") => { const res = await noticesGet(dev(token, `/notifications${query}`)); return { res, body: res.status === 200 ? await res.json() : null }; };
const idOf = (id: string) => ({ params: Promise.resolve({ id }) });

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-device-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", ORIGIN);
  operatorCookie = "dalgeurak_session=" + (await signSession(Date.now() + 3_600_000, SECRET));
});
afterAll(async () => { vi.unstubAllEnvs(); await endPool(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => resetRateLimits());

describe("1. 기기 등록: 열쇠는 한 번만, 서버에는 해시만, 범위는 좁게", () => {
  it("만들 때 열쇠가 한 번 나오고, 저장소와 목록에는 열쇠가 없다", async () => {
    const who = await person("기기 주인");
    const p = await project(who, "온습도계");
    const made = await newDevice(who.cookie, "책상 키링", p.id);
    expect(made.status).toBe(201);
    expect(made.token).toMatch(/^dgk_[A-Za-z0-9_-]{43}$/);
    const stored = await deviceStoreText();
    expect(stored).not.toContain(made.token);
    expect(stored).toContain(tokenHash(made.token));
    const list = await (await devicesGet(web(who.cookie, "/api/devices"))).json();
    expect(JSON.stringify(list)).not.toContain(made.token);
    expect(JSON.stringify(list)).not.toContain(tokenHash(made.token));
    expect(list.devices[0]).toMatchObject({ name: "책상 키링", projectId: p.id, lastSeenAt: null, revokedAt: null, hasContract: true });
    expect(list.scopes).toEqual(["notifications:read", "data:write"]);
  });

  it("기기 열쇠로는 설계·대화·계정에 닿지 못한다", async () => {
    const who = await person("범위 확인");
    const p = await project(who, "범위 프로젝트");
    const { token } = await newDevice(who.cookie, "보드", p.id);
    // 커넥터(MCP)는 기기 열쇠를 로그인으로 받지 않는다
    const mcp = await mcpPost(new NextRequest(`${ORIGIN}/api/mcp`, { method: "POST", headers: { authorization: `Bearer ${token}`, "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/list" }) }));
    expect(mcp.status).toBe(401);
    // 사람 화면의 자리는 쿠키만 본다: 기기 열쇠를 쿠키 자리에 넣어도 로그인이 아니다
    for (const cookie of [`dalgeurak_session=${token}`, `dalgeurak_session=u.${token}`]) {
      expect((await viewGet(web(cookie, `/api/projects/${p.id}/device-data`), idOf(p.id))).status).toBe(401);
      expect((await devicesGet(web(cookie, "/api/devices"))).status).toBe(401);
    }
    // 열쇠가 알려 주는 것은 이름·범위·한도뿐이다
    const me = await (await meGet(dev(token, "/me"))).json();
    expect(Object.keys(me).sort()).toEqual(["canSendData", "kinds", "last", "limits", "name", "read", "scopes", "unread"]);
    expect(JSON.stringify(me)).not.toContain("범위 프로젝트");
    expect(JSON.stringify(me)).not.toContain(who.id);
  });

  it("마지막 접속 시각이 남고, 끊으면 그 열쇠는 바로 쓸 수 없다. 남의 기기는 끊지 못한다", async () => {
    const who = await person("끊는 사람"), other = await person("남");
    const p = await project(who, "끊기 프로젝트");
    const made = await newDevice(who.cookie, "잃어버릴 키링", p.id);
    expect((await meGet(dev(made.token, "/me"))).status).toBe(200);
    const seen = (await (await devicesGet(web(who.cookie, "/api/devices"))).json()).devices[0].lastSeenAt;
    expect(Date.now() - new Date(seen).getTime()).toBeLessThan(5000);
    expect((await deviceDelete(web(other.cookie, `/api/devices/${made.id}`, "DELETE"), idOf(made.id))).status).toBe(404);
    expect((await meGet(dev(made.token, "/me"))).status).toBe(200);
    const gone = await deviceDelete(web(who.cookie, `/api/devices/${made.id}`, "DELETE"), idOf(made.id));
    expect((await gone.json()).device.revokedAt).toBeTruthy();
    expect((await meGet(dev(made.token, "/me"))).status).toBe(401);
    expect((await dataPost(dev(made.token, "/data", { method: "POST", body: "temp=20;hum=40" }))).status).toBe(401);
    expect(await deviceStoreText()).not.toContain(tokenHash(made.token));
    expect((await readFile(path.join(folder, "audit.jsonl"), "utf8"))).toContain("device_revoked");
  });

  it("주인의 계정이 멈추면 기기도 들어오지 못하고, 다른 사이트에서 온 요청으로는 만들 수 없다", async () => {
    const who = await person("멈출 사람");
    const { token } = await newDevice(who.cookie, "계정 키링", null);
    expect((await meGet(dev(token, "/me"))).status).toBe(200);
    await updateUser(who.id, { revoke: true });
    expect((await meGet(dev(token, "/me"))).status).toBe(401);
    const cross = await devicesPost(new NextRequest(`${ORIGIN}/api/devices`, { method: "POST", headers: { cookie: who.cookie, origin: "https://evil.example", "content-type": "application/json" }, body: JSON.stringify({ name: "x", projectId: null }) }));
    expect(cross.status).toBe(403);
  });

  it("한 사람이 만들 수 있는 기기 수에 상한이 있다", async () => {
    const who = await person("많이 만드는 사람");
    for (let i = 0; i < DEVICE_LIMITS.devicesPerOwner; i++) expect((await newDevice(who.cookie, `기기${i}`, null)).status).toBe(201);
    const over = await newDevice(who.cookie, "하나 더", null);
    expect(over.status).toBe(409);
    expect(over.body.error).toContain(`${DEVICE_LIMITS.devicesPerOwner}개까지`);
  });
});

describe("2. 알림: 달그락의 사건이 짧은 알림으로 쌓인다", () => {
  const base = () => fingerprint({ messages: [], qa: undefined, build: null } as unknown as LocalProject);

  it("사건마다 종류가 정해지고, 글은 서버가 정한 짧은 문장이다", () => {
    const before = base();
    const kinds = (after: Partial<ReturnType<typeof base>>) => diffNotices(before, { ...before, ...after }, "저울", NOW).map((n) => n.k);
    expect(kinds({ replies: 1 })).toEqual(["reply"]);
    expect(kinds({ blocked: 2 })).toEqual(["check"]);
    expect(kinds({ buildAt: NOW })).toEqual(["approval"]);
    expect(kinds({ phase: "mockup" })).toEqual(["stage", "approval"]);
    expect(kinds({ asks: ["c1"] })).toEqual(["approval"]);
    expect(kinds({ proposals: 1 })).toEqual(["approval"]);
    expect(kinds({ reports: 1 })).toEqual(["stage"]);
    expect(kinds({ tests: "pf" })).toEqual(["stage"]);
    expect(kinds({ qaOpen: ["i1"], qaAll: 1 })).toEqual(["qa"]);
    expect(diffNotices({ ...before, qaOpen: ["i1"], qaAll: 1 }, { ...before, qaAll: 1 }, "저울", NOW)[0]).toMatchObject({ k: "qa", t: "문제 하나가 정리됐어요" });
    expect(diffNotices(before, before, "저울", NOW)).toEqual([]);
    const urgent = diffNotices(before, { ...before, blocked: 1 }, "아주 긴 프로젝트 이름이 스물네 자를 넘어가면 잘라서 보내요", NOW)[0];
    expect(urgent).toMatchObject({ k: "check", lv: "urgent", c: "EF4444", i: "alert", at: NOW });
    expect(Object.keys(urgent).sort()).toEqual(["at", "c", "i", "k", "lv", "p", "t"]);
    expect([...urgent.p].length).toBeLessThanOrEqual(PROJECT_MAX);
    for (const kind of NOTICE_KINDS) { expect(KIND_INFO[kind].color).toMatch(/^[0-9A-F]{6}$/); expect(KIND_INFO[kind].icon).toMatch(/^[a-z]{2,8}$/); }
  });

  it("AI 답이 저장되면 그 프로젝트의 기기와 계정 기기에 알림이 가고, 대화 원문은 실리지 않는다", async () => {
    const who = await person("알림 받는 사람");
    const p = await project(who, "알림 프로젝트"), elsewhere = await project(who, "다른 프로젝트");
    const bound = await newDevice(who.cookie, "프로젝트 기기", p.id);
    const account = await newDevice(who.cookie, "계정 기기", null);
    const other = await newDevice(who.cookie, "다른 프로젝트 기기", elsewhere.id);
    await withVault(who.vault, () => annotateProject(p.id, (x) => { x.messages.push({ id: randomUUID(), role: "assistant", text: "비밀스러운 답변 원문입니다", createdAt: NOW }); }));
    await settle();
    for (const device of [bound, account]) {
      const { body } = await notices(device.token);
      expect(body.items).toHaveLength(1);
      expect(body.items[0]).toMatchObject({ k: "reply", t: "달그락의 답이 도착했어요", p: "알림 프로젝트", lv: "info", c: "3B82F6", i: "chat" });
      expect(Object.keys(body.items[0]).sort()).toEqual(["at", "c", "i", "k", "lv", "p", "seq", "t"]);
      expect([...body.items[0].t].length).toBeLessThanOrEqual(TITLE_MAX);
      expect(JSON.stringify(body)).not.toContain("비밀스러운");
    }
    expect((await notices(other.token)).body.items).toHaveLength(0);
    // 저장된 자리에는 제목도 프로젝트 이름도 글자 그대로 없다(기기 상자로 잠겨 있다)
    const stored = await deviceStoreText();
    expect(stored).not.toContain("알림 프로젝트");
    expect(stored).not.toContain("달그락의 답이");
  });

  it("종류별로 끌 수 있다", async () => {
    const who = await person("끄는 사람");
    const p = await project(who, "끄기 프로젝트");
    const made = await newDevice(who.cookie, "조용한 기기", p.id);
    const patched = await (await devicePatch(web(who.cookie, `/api/devices/${made.id}`, "PATCH", { kinds: { reply: false } }), idOf(made.id))).json();
    expect(patched.device.kinds).toMatchObject({ reply: false, qa: true });
    expect(patched.device.kinds.bug).toBeUndefined();
    await withVault(who.vault, () => annotateProject(p.id, (x) => { x.messages.push({ id: randomUUID(), role: "assistant", text: "답", createdAt: NOW }); }));
    await withVault(who.vault, () => mutateProject(p.id, (x) => { x.workflow!.phase = "workshop"; }));
    await settle();
    expect((await notices(made.token)).body.items.map((n: { k: string }) => n.k)).toEqual(["stage"]);
  });

  it("운영자 공지는 모든 기기로 가고, 운영자만 보낼 수 있다", async () => {
    const who = await person("공지 받는 사람");
    const made = await newDevice(who.cookie, "공지 기기", null);
    expect((await noticePost(web(who.cookie, "/api/admin/device-notice", "POST", { title: "몰래 공지" }))).status).toBe(403);
    const sent = await noticePost(web(operatorCookie, "/api/admin/device-notice", "POST", { title: "오늘 밤 10시에 10분 점검해요", level: "warn" }));
    expect((await sent.json()).sent).toBeGreaterThanOrEqual(1);
    const { body } = await notices(made.token);
    expect(body.items.at(-1)).toMatchObject({ k: "notice", t: "오늘 밤 10시에 10분 점검해요", p: "", lv: "warn", i: "horn" });
    expect((await noticePost(web(operatorCookie, "/api/admin/device-notice", "POST", { title: "가".repeat(TITLE_MAX + 1) }))).status).toBe(400);
  });
});

describe("3. 기기가 받는 방법: 주기적으로 묻기와 오래 물고 있기", () => {
  let who: Person, token: string, deviceId: string;
  beforeAll(async () => {
    who = await person("폴링 주인");
    const made = await newDevice(who.cookie, "ESP32", null);
    token = made.token; deviceId = made.id;
    const row = (await devicesOfOwner(who.id))[0];
    await pushEvents(Array.from({ length: 8 }, (_, i) => ({ deviceId, body: sealTo(row.publicKey, { k: "stage", t: `알림 ${i + 1}`, p: "프로젝트", at: NOW, lv: "info", c: "22C55E", i: "step" }, `event:${deviceId}`) })));
  });

  it("조건부 요청: 새 알림이 없으면 304, 생기면 다시 200", async () => {
    const first = await noticesGet(dev(token, "/notifications"));
    const etag = first.headers.get("etag")!;
    expect(first.status).toBe(200);
    expect(etag).toMatch(/^"n\d+/);
    const again = await noticesGet(dev(token, "/notifications", { headers: { "if-none-match": etag } }));
    expect(again.status).toBe(304);
    expect(await again.text()).toBe("");
    const row = (await devicesOfOwner(who.id))[0];
    await pushEvents([{ deviceId, body: sealTo(row.publicKey, { k: "qa", t: "새 알림", p: "", at: NOW, lv: "warn", c: "F97316", i: "bug" }, `event:${deviceId}`) }]);
    expect((await noticesGet(dev(token, "/notifications", { headers: { "if-none-match": etag } }))).status).toBe(200);
  });

  it("마지막 읽은 위치와 건수·크기 상한", async () => {
    const page = (await notices(token, "?limit=3")).body;
    expect(page.items.map((n: { t: string }) => n.t)).toEqual(["알림 1", "알림 2", "알림 3"]);
    expect(page).toMatchObject({ more: true, unread: 9, next: page.items[2].seq });
    const next = (await notices(token, `?after=${page.next}&limit=2`)).body;
    expect(next.items.map((n: { t: string }) => n.t)).toEqual(["알림 4", "알림 5"]);
    // 한 번에 줄 수 있는 건수는 20건까지, 크기는 요청한 바이트 안
    expect((await notices(token, "?limit=999")).body.items.length).toBeLessThanOrEqual(20);
    const small = await noticesGet(dev(token, "/notifications?limit=20&max_bytes=256"));
    const text = await small.text();
    expect(Buffer.byteLength(text)).toBeLessThanOrEqual(256 + 120);
    expect(JSON.parse(text)).toMatchObject({ more: true });
    expect(JSON.parse(text).items.length).toBeGreaterThanOrEqual(1);
  });

  it("JSON을 읽기 버거운 보드용 글 형식", async () => {
    const res = await noticesGet(dev(token, "/notifications?fmt=text&limit=2"));
    expect(res.headers.get("content-type")).toContain("text/plain");
    const lines = (await res.text()).trim().split("\n");
    expect(lines[0]).toMatch(/^#next=\d+ unread=9 more=1$/);
    expect(lines[1].split("\t")).toEqual([expect.stringMatching(/^\d+$/), "stage", "info", "22C55E", "step", NOW, "알림 1", "프로젝트"]);
  });

  it("읽음 처리하면 그 뒤부터 온다. 읽은 위치는 뒤로 가지 않는다", async () => {
    const page = (await notices(token, "?limit=4")).body;
    const done = await readPost(dev(token, `/notifications/read?upTo=${page.next}`, { method: "POST" }));
    expect((await done.json()).read).toBe(page.next);
    const after = (await notices(token)).body;
    expect(after.items[0].t).toBe("알림 5");
    expect(after.unread).toBe(5);
    expect((await (await readPost(dev(token, "/notifications/read", { method: "POST", body: JSON.stringify({ upTo: 1 }), headers: { "content-type": "application/json" } }))).json()).read).toBe(page.next);
    // 아직 없는 순번까지 읽었다고 해도 마지막 알림을 넘지 않는다
    expect((await (await readPost(dev(token, "/notifications/read?upTo=999999999", { method: "POST" }))).json()).read).toBe(after.last);
    expect((await readPost(dev(token, "/notifications/read", { method: "POST", body: "{}" }))).status).toBe(400);
  });

  it("요청 횟수 제한: 넘으면 429와 Retry-After, 열쇠가 틀린 요청은 IP로 센다", async () => {
    let last = 200;
    for (let i = 0; i <= RATE_LIMITS.deviceRead.limit; i++) last = (await meGet(dev(token, "/me"))).status;
    expect(last).toBe(429);
    const limited = await meGet(dev(token, "/me"));
    expect(Number(limited.headers.get("retry-after"))).toBeGreaterThan(0);
    resetRateLimits();
    expect((await meGet(dev(null, "/me"))).status).toBe(401);
    for (let i = 0; i < RATE_LIMITS.deviceAuthFail.limit; i++) await meGet(dev("dgk_" + "x".repeat(43), "/me"));
    expect((await meGet(dev(token, "/me"))).status).toBe(429);
  });

  it("오래 물고 있는 길(SSE): 새 알림이 event: notice 로 흘러오고, 기기당 동시에 두 개까지", async () => {
    const abort = new AbortController();
    const res = await streamGet(dev(token, "/notifications/stream?after=0", { signal: abort.signal }));
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    expect(res.headers.get("x-accel-buffering")).toBe("no");
    const reader = res.body!.getReader();
    let text = "";
    while (!text.includes("event: notice")) { const { value, done } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); }
    expect(text).toContain("retry: 3000");
    expect(text).toMatch(/id: \d+\nevent: notice\ndata: \{"seq":\d+,"k":"stage","t":"알림 1"/);
    const second = await streamGet(dev(token, "/notifications/stream"));
    expect(second.status).toBe(200);
    expect((await streamGet(dev(token, "/notifications/stream"))).status).toBe(429);
    await second.body!.cancel();
    abort.abort();
    await reader.cancel().catch(() => {});
    // 닫으면 자리가 돌아온다
    const third = await streamGet(dev(token, "/notifications/stream"));
    expect(third.status).toBe(200);
    await third.body!.cancel();
  });

  it("알림은 기기마다 정해진 수까지만 쌓인다", async () => {
    const owner = await person("많이 받는 사람");
    const made = await newDevice(owner.cookie, "가득 찬 기기", null);
    const row = (await devicesOfOwner(owner.id))[0];
    await pushEvents(Array.from({ length: DEVICE_LIMITS.eventsPerDevice + 30 }, (_, i) => ({ deviceId: made.id, body: sealTo(row.publicKey, { n: i }, `event:${made.id}`) })));
    const kept = await eventsAfter(made.id, 0, 1000);
    expect(kept).toHaveLength(DEVICE_LIMITS.eventsPerDevice);
    // 오래된 날짜의 알림은 다음에 쌓을 때 지워진다
    await pushEvents([{ deviceId: made.id, body: "old" }], new Date(Date.now() - (DEVICE_LIMITS.eventDays + 1) * 86_400_000).toISOString());
    await pushEvents([{ deviceId: made.id, body: "new" }]);
    expect((await eventsAfter(made.id, 0, 1000)).some((e) => e.body === "old")).toBe(false);
  });
});

describe("4. 운영자용 버그 리포트 알림", () => {
  it("사용자가 문제를 적으면 운영자 기기에 종류와 심각도만 간다", async () => {
    const operator = await newDevice(operatorCookie, "운영자 키링", null);
    expect(operator.status).toBe(201);
    const kinds = (await (await devicesGet(web(operatorCookie, "/api/devices"))).json()).kinds.map((k: { kind: string }) => k.kind);
    expect(kinds).toContain("bug");
    const who = await person("문제 적는 사람");
    const p = await project(who, "이름에 든 비밀");
    const mine = await newDevice(who.cookie, "내 기기", p.id);
    const reported = await qaPost(web(who.cookie, `/api/projects/${p.id}/qa`, "POST", { action: "issue", kind: "firmware", severity: "must", title: "제목에 든 사적인 글", detail: "본문에 든 사적인 글" }), idOf(p.id));
    expect(reported.status).toBe(200);
    await settle();
    const op = (await notices(operator.token, "?limit=20")).body.items.filter((n: { k: string }) => n.k === "bug");
    expect(op.at(-1)).toMatchObject({ k: "bug", t: "문제 접수: 펌웨어 · 못 써요", p: "", lv: "urgent" });
    expect(JSON.stringify(op)).not.toMatch(/사적인|비밀|문제 적는 사람/);
    // 사용자 자신의 기기에는 'qa' 알림이 가고, 운영자용 종류는 가지 않는다
    const own = (await notices(mine.token)).body.items.map((n: { k: string }) => n.k);
    expect(own).toContain("qa");
    expect(own).not.toContain("bug");
    // 운영자가 아닌 사람은 운영자용 종류를 켤 수 없다
    const tried = await (await devicePatch(web(who.cookie, `/api/devices/${mine.id}`, "PATCH", { kinds: { bug: true } }), idOf(mine.id))).json();
    expect(tried.device.kinds.bug).toBeUndefined();
  });
});

describe("5. 기기가 보내는 데이터: 약속으로 검사하고 정해진 만큼만 보관", () => {
  it("맞는 줄은 받고, 틀린 줄은 이유와 함께 거절한다", async () => {
    const who = await person("데이터 주인");
    const p = await project(who, "측정 프로젝트");
    const { token } = await newDevice(who.cookie, "센서 보드", p.id);
    const res = await dataPost(dev(token, "/data", { method: "POST", body: "temp=23.5;hum=40\n# 주석\ntemp=abc;hum=40\ntemp=99;hum=40\nled=1\n" }));
    const body = await res.json();
    expect(res.status).toBe(200);
    expect(body).toMatchObject({ accepted: 1, rejected: 3 });
    expect(body.problems.map((x: { n: number }) => x.n)).toEqual([2, 3, 4]);
    expect(body.problems[0].errors[0]).toContain("숫자가 아니에요");
    expect(body.problems[1].errors[0]).toContain("최대 60");
    // 앱→보드 메시지는 기기가 보낼 줄이 아니다
    expect(body.problems[2].errors[0]).toContain("어느 약속 메시지에도 안 맞아요");
    const json = await dataPost(dev(token, "/data", { method: "POST", body: JSON.stringify({ lines: ["temp=24.0;hum=41"] }), headers: { "content-type": "application/json" } }));
    expect((await json.json()).accepted).toBe(1);
    expect((await dataPost(dev(token, "/data", { method: "POST", body: "아무 글" }))).status).toBe(422);
    expect((await dataPost(dev(token, "/data", { method: "POST", body: "" }))).status).toBe(400);
    expect((await dataPost(dev(token, "/data", { method: "POST", body: "temp=1;hum=1\n".repeat(INGEST_LIMITS.linesPerPost + 1) }))).status).toBe(413);
    expect((await dataPost(dev(token, "/data", { method: "POST", body: "x".repeat(INGEST_LIMITS.bytesPerPost + 1) }))).status).toBe(413);

    // 주인의 화면에서는 열린다. 저장된 자리에는 값이 글자 그대로 없다.
    const view = await (await viewGet(web(who.cookie, `/api/projects/${p.id}/device-data`), idOf(p.id))).json();
    const lines = view.batches.flatMap((b: { lines: Array<{ l: string; ok: boolean; e?: string[] }> }) => b.lines);
    expect(lines.filter((l: { ok: boolean }) => l.ok).map((l: { l: string }) => l.l)).toEqual(["temp=23.5;hum=40", "temp=24.0;hum=41"]);
    expect(lines.find((l: { l: string }) => l.l === "temp=abc;hum=40").e[0]).toContain("숫자가 아니에요");
    expect(view.retention).toEqual({ days: DEVICE_LIMITS.dataDays, bytesPerDevice: DEVICE_LIMITS.dataBytesPerDevice });
    expect(await deviceStoreText()).not.toContain("temp=23.5");
    // 남은 열지 못한다
    const other = await person("남의 화면");
    expect((await viewGet(web(other.cookie, `/api/projects/${p.id}/device-data`), idOf(p.id))).status).toBe(404);
  });

  it("프로젝트에 묶이지 않은 기기와 약속이 없는 프로젝트는 보낼 수 없고, 약속이 바뀌면 새 약속으로 검사한다", async () => {
    const who = await person("약속 주인");
    const account = await newDevice(who.cookie, "계정 기기", null);
    expect((await (await dataPost(dev(account.token, "/data", { method: "POST", body: "temp=1;hum=1" }))).json()).error).toBe("no_project");
    const p = await project(who, "약속 없는 프로젝트", null);
    const { token } = await newDevice(who.cookie, "보드", p.id);
    expect((await (await dataPost(dev(token, "/data", { method: "POST", body: "temp=1;hum=1" }))).json()).error).toBe("no_contract");
    await withVault(who.vault, () => mutateProject(p.id, (x) => { x.dataContract = CONTRACT; }));
    await settle();
    expect((await dataPost(dev(token, "/data", { method: "POST", body: "temp=1;hum=1" }))).status).toBe(200);
    await withVault(who.vault, () => mutateProject(p.id, (x) => { x.dataContract = { ...PEN, updatedAt: "2026-12-07T01:00:00.000Z" }; }));
    await settle();
    expect((await dataPost(dev(token, "/data", { method: "POST", body: "temp=1;hum=1" }))).status).toBe(422);
    expect((await dataPost(dev(token, "/data", { method: "POST", body: "P,1,10,20,5,300" }))).status).toBe(200);
  });

  it("최근 값만 보관한다: 기간이 지난 묶음과 크기 상한을 넘는 오래된 묶음은 지워진다", async () => {
    const ownerId = randomUUID(), projectId = randomUUID(), deviceId = randomUUID();
    const old = new Date(Date.now() - (DEVICE_LIMITS.dataDays + 1) * 86_400_000).toISOString();
    await pushData({ deviceId, projectId, ownerId, n: 1, body: "expired" }, old);
    await pushData({ deviceId, projectId, ownerId, n: 1, body: "fresh" });
    expect((await dataAfter(projectId, ownerId, 0, 100)).map((r) => r.body)).toEqual(["fresh"]);
    const chunk = "x".repeat(DEVICE_LIMITS.dataBytesPerDevice / 4);
    for (let i = 0; i < 6; i++) await pushData({ deviceId, projectId, ownerId, n: 1, body: `${i}${chunk}` });
    const kept = await dataAfter(projectId, ownerId, 0, 100);
    expect(kept.reduce((n, r) => n + Buffer.byteLength(r.body), 0)).toBeLessThanOrEqual(DEVICE_LIMITS.dataBytesPerDevice);
    expect(kept.at(-1)!.body.startsWith("5")).toBe(true);
    expect(kept.some((r) => r.body === "fresh")).toBe(false);
    // 가장 최근 것부터 limit개
    expect((await dataAfter(projectId, ownerId, -1, 2)).map((r) => r.body[0])).toEqual(["4", "5"]);
  });

  it("값 지우기·프로젝트 삭제·탈퇴 때 함께 지워진다", async () => {
    const who = await person("지우는 사람");
    const p = await project(who, "지울 프로젝트"), keep = await project(who, "남길 프로젝트");
    const a = await newDevice(who.cookie, "지울 기기", p.id);
    const b = await newDevice(who.cookie, "남길 기기", keep.id);
    await newDevice(who.cookie, "계정 기기", null);
    for (const d of [a, b]) expect((await dataPost(dev(d.token, "/data", { method: "POST", body: "temp=20;hum=40" }))).status).toBe(200);
    expect((await viewDelete(web(who.cookie, `/api/projects/${keep.id}/device-data`, "DELETE"), idOf(keep.id))).status).toBe(200);
    expect((await dataAfter(keep.id, who.id, 0, 10))).toHaveLength(0);
    expect((await dataAfter(p.id, who.id, 0, 10))).toHaveLength(1);
    expect(await withVault(who.vault, () => deleteProject(p.id, who.id))).toBe(true);
    expect((await dataAfter(p.id, who.id, 0, 10))).toHaveLength(0);
    expect((await devicesOfOwner(who.id)).map((d) => d.name).sort()).toEqual(["계정 기기", "남길 기기"]);
    expect((await meGet(dev(a.token, "/me"))).status).toBe(401);
    await withVault(who.vault, () => deleteOwnerData(who.id));
    expect(await devicesOfOwner(who.id)).toHaveLength(0);
    expect((await meGet(dev(b.token, "/me"))).status).toBe(401);
    expect(await deviceStoreText()).not.toContain(who.id);
  });
});

describe("6. 실시간 수신 화면: 값 표·그래프·필기", () => {
  const sample = (line: string, at = NOW): Sample => ({ at, line: checkLines(CONTRACT, [line]).lines[0] });

  it("값 표는 이름마다 가장 최근 값, 그래프는 숫자 값의 흐름", () => {
    const samples = [sample("temp=20.5;hum=40", "2026-12-07T00:00:01.000Z"), sample("temp=21;hum=41", "2026-12-07T00:00:02.000Z"), sample("temp=zz;hum=1")];
    expect(latestValues(CONTRACT, samples)).toEqual([
      { messageId: "env", field: "temp", unit: "°C", value: "21", at: "2026-12-07T00:00:02.000Z", numeric: true },
      { messageId: "env", field: "hum", unit: "%", value: "41", at: "2026-12-07T00:00:02.000Z", numeric: true }
    ]);
    expect(series(samples, "env", "temp").map((p) => p.value)).toEqual([20.5, 21]);
    expect(samples[2].line).toMatchObject({ ok: false, m: "env" });
  });

  it("화면이 읽는 자리는 SSE로도 새 묶음을 흘려보낸다", async () => {
    const who = await person("화면 보는 사람");
    const p = await project(who, "화면 프로젝트");
    const { token } = await newDevice(who.cookie, "보드", p.id);
    await dataPost(dev(token, "/data", { method: "POST", body: "temp=22.5;hum=45" }));
    const res = await viewGet(web(who.cookie, `/api/projects/${p.id}/device-data?stream=1&after=0`), idOf(p.id));
    expect(res.headers.get("content-type")).toContain("text/event-stream");
    const reader = res.body!.getReader();
    let text = "";
    while (!text.includes("event: data")) { const { value, done } = await reader.read(); if (done) break; text += new TextDecoder().decode(value); }
    expect(text).toContain('"l":"temp=22.5;hum=45"');
    await reader.cancel();
  });

  it("약속의 메시지가 획 형식이면 필기로 읽는다: 펜 올림/내림, x, y, 시각, 압력", () => {
    expect(strokeShape(CONTRACT)).toBeNull();
    const shape = strokeShape(PEN)!;
    expect(shape).toMatchObject({ messageId: "stroke", x: "x", y: "y", pen: "pen", t: "t", pressure: "p" });
    const strokes: PenStroke[] = [];
    const state = { down: false, lastT: null as number | null };
    for (const raw of ["P,1,10,10,0,1023", "P,1,20,10.26,10,512", "P,0,20,10,20,0", "P,1,50,50,30,0", "P,1,60,60,40,300"]) addPoint(strokes, penPoint(shape, checkLines(PEN, [raw]).lines[0])!, state, shape);
    expect(strokes).toEqual([[[10, 10, 1], [20, 10.3, 0.5]], [[50, 50, 0], [60, 60, 0.29]]]);
    expect(pageSize(shape, strokes)).toEqual({ x0: 0, y0: 0, w: 210, h: 297 });
    // 범위가 없는 약속이면 그려진 획을 감싸는 크기
    const loose = strokeShape({ format: "kv", messages: [{ id: "pt", direction: "device_to_app", prefix: "x=", description: "", fields: [{ name: "x", type: "float" }, { name: "y", type: "float" }], example: "x=1;y=2" }] })!;
    expect(loose).toMatchObject({ pen: null, t: null, pressure: null });
    expect(pageSize(loose, [[[10, 10], [30, 50]]]).w).toBeGreaterThan(20);
    expect(penPoint(shape, checkLines(PEN, ["P,1,999,10,0,0"]).lines[0])).toBeNull();
  });

  it("필기 쪽을 저장하고 지운다. 쪽은 프로젝트 기록 안에 들어가고 상한이 있다", async () => {
    const who = await person("필기하는 사람");
    const p = await project(who, "필기 프로젝트", PEN);
    const post = async (body: unknown, cookie = who.cookie) => { const r = await pagesPost(web(cookie, `/api/projects/${p.id}/pen-pages`, "POST", body), idOf(p.id)); return { status: r.status, body: await r.json() }; };
    const saved = await post({ action: "save", w: 210, h: 297, strokes: [[[10, 10, 1], [20, 10]], [[50, 50]]] });
    expect(saved.status).toBe(200);
    expect(saved.body.pages).toHaveLength(1);
    expect(saved.body.pages[0]).toMatchObject({ name: "1쪽", w: 210, h: 297 });
    expect((await withVault(who.vault, () => getProject(p.id)))!.penPages).toHaveLength(1);
    expect((await post({ action: "save", w: 210, h: 297, strokes: [] })).status).toBe(400);
    expect((await post({ action: "save", w: 210, h: 297, strokes: [Array.from({ length: PEN_LIMITS.pointsPerPage + 1 }, () => [1, 1])] })).body.error).toContain("새 쪽에서 이어");
    expect((await post({ action: "save", w: 1, h: 1, strokes: [[[1, 1]]] }, (await person("남")).cookie)).status).toBe(404);
    const removed = await post({ action: "delete", pageId: saved.body.pages[0].id });
    expect(removed.body.pages).toHaveLength(0);
    // 저장된 자리(프로젝트 파일)에는 쪽이 글자 그대로 없다
    expect(await activeStore([path.join(folder, "projects.json")])).not.toContain("penPages");
  });

  it("작업대에 '기기 데이터' 화면이 있고, 예전 프로젝트(새 필드 없음)도 그대로 열린다", async () => {
    const who = await person("작업대 보는 사람");
    const p = await project(who, "작업대 프로젝트");
    expect(workbenchItems(p).find((i) => i.kind === "device")).toMatchObject({ id: "document:device", label: "기기 데이터" });
    const bare = await project(who, "빈 프로젝트", null);
    expect(workbenchItems(bare).some((i) => i.kind === "device")).toBe(false);
    expect(fingerprint({ ...bare, penPages: undefined, qa: undefined, board: undefined, workflow: undefined } as LocalProject)).toMatchObject({ replies: 1, phase: "brainstorm", qaOpen: [] });
  });
});

describe("7. AI가 필기를 볼 수 있게: 쪽을 그림으로 대화에 붙인다", () => {
  it("필기 쪽 그림(PNG)은 기존 사진 첨부 규칙을 그대로 통과한다", async () => {
    const png = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
    expect(checkPhotos([{ name: "필기-1쪽.png", dataUrl: png }])).toEqual({ ok: [{ name: "필기-1쪽.png", dataUrl: png }], rejected: [] });
    // 화면은 입력칸의 사진 첨부로 넘긴다: 입력칸이 이 이벤트를 듣고 같은 규칙으로 받는다(lib/web-ai는 건드리지 않는다)
    const composer = await readFile(path.join(__dirname, "..", "apps", "web", "app", "helper-composer.tsx"), "utf8");
    expect(composer).toContain("ATTACH_PHOTO_EVENT");
    expect(composer).toContain("checkPhotos([{ name: detail.name, dataUrl: detail.dataUrl }])");
    const view = await readFile(path.join(__dirname, "..", "apps", "web", "app", "device-view.tsx"), "utf8");
    expect(view).toContain("attachPhotoToChat(");
    expect(view).toContain('toDataURL("image/png")');
  });
});

describe("8. 기기 쪽 예제와 AI 도구", () => {
  it("예제에는 열쇠가 비어 있고, TLS 검증을 끄는 코드가 없다", () => {
    const ino = esp32Example("https://dalgrak.app", CONTRACT), py = linuxExample("https://dalgrak.app", CONTRACT);
    expect(ino).toContain("String WIFI_SSID, WIFI_PASS, DEVICE_KEY;");
    expect(ino).toContain('#include "dalgrak_secrets.h"');
    expect(ino).toContain('const char* ROOT_CA    = "";');
    expect(ino).toContain("tls.setCACert(ROOT_CA)");
    expect(ino.split("\n").filter((line) => !line.trim().startsWith("//")).join("\n")).not.toMatch(/setInsecure/);
    expect(ino).toContain("https://dalgrak.app/api/device/v1");
    expect(ino).toContain("If-None-Match");
    expect(ino).toContain('sendLine("temp=23.5;hum=40")');
    expect(py).toContain("device.key");
    expect(py).not.toMatch(/verify\s*=\s*False|_create_unverified_context|CERT_NONE|check_hostname\s*=\s*False/);
    expect(py).toContain("/notifications/stream");
    expect(py).toContain("Last-Event-ID");
    for (const code of [ino, py]) expect(code).not.toMatch(/dgk_[A-Za-z0-9_-]{20,}/);
    // 약속이 없으면 보내는 코드를 지어내지 않는다
    expect(esp32Example("https://dalgrak.app", null)).not.toContain("sendLine(");
  });

  it("사람이 누르면 예제가 작업대에 놓인다", async () => {
    const who = await person("예제 받는 사람");
    const p = await project(who, "예제 프로젝트");
    const { token } = await newDevice(who.cookie, "보드", p.id);
    const res = await (await examplesPost(web(who.cookie, `/api/projects/${p.id}/device-examples`, "POST"), idOf(p.id))).json();
    expect(res.files).toEqual(Object.values(EXAMPLE_FILES));
    const files = res.project.workspaceFiles as Array<{ filename: string; content: string }>;
    expect(files.map((f) => f.filename)).toEqual(Object.values(EXAMPLE_FILES));
    expect(JSON.stringify(files)).not.toContain(token);
    expect(files[0].content).toContain(`${ORIGIN}/api/device/v1`);
    // 다시 눌러도 같은 이름이 두 벌 생기지 않는다
    const again = await (await examplesPost(web(who.cookie, `/api/projects/${p.id}/device-examples`, "POST"), idOf(p.id))).json();
    expect(again.project.workspaceFiles).toHaveLength(Object.values(EXAMPLE_FILES).length);
  });

  it("AI 도구: 안내·예제·최근 데이터. 어떤 결과에도 열쇠가 없다", async () => {
    const who = await person("도구 쓰는 사람");
    const p = await project(who, "도구 프로젝트");
    const { token } = await newDevice(who.cookie, "키링", p.id);
    await dataPost(dev(token, "/data", { method: "POST", body: "temp=19.5;hum=33\ntemp=bad;hum=1" }));
    const context = { user: { id: who.id, name: "도구 쓰는 사람" } as never, dashboardUrl: "https://dalgrak.app/" };
    const call = (name: string, args: Record<string, unknown>) => withVault(who.vault, () => callTool(name, args, context));
    expect(TOOLS.map((t) => t.name)).toEqual(expect.arrayContaining(["device_api_guide", "put_device_examples", "read_device_data"]));
    expect(TOOLS.some((t) => /create_device|device_key|device_token/.test(t.name))).toBe(false);

    const guide = await call("device_api_guide", { projectId: p.id });
    expect(guide.isError).toBeFalsy();
    expect(guide.content[0].text).toContain("https://dalgrak.app/api/device/v1");
    expect(guide.content[0].text).toContain("끊기");
    expect(guide.structuredContent).toMatchObject({ hasDataContract: true, penMessage: null, devices: [{ name: "키링", for: "이 프로젝트", revoked: false, canSendData: true }] });

    const put = await call("put_device_examples", { projectId: p.id });
    expect(put.isError).toBeFalsy();
    expect((await withVault(who.vault, () => getProject(p.id)))!.workspaceFiles!.map((f) => f.filename)).toEqual(Object.values(EXAMPLE_FILES));

    const data = await call("read_device_data", { projectId: p.id });
    expect(data.structuredContent).toMatchObject({ latest: [{ field: "temp", value: "19.5" }, { field: "hum", value: "33" }], recent: [{ line: "temp=19.5;hum=33" }], rejected: [{ line: "temp=bad;hum=1" }] });
    for (const result of [guide, put, data]) { expect(JSON.stringify(result)).not.toContain(token); expect(JSON.stringify(result)).not.toContain(tokenHash(token)); }
    // 남의 프로젝트는 읽지 못한다
    const other = await person("남");
    expect((await withVault(other.vault, () => callTool("read_device_data", { projectId: p.id }, { user: { id: other.id } as never, dashboardUrl: "https://dalgrak.app/" }))).isError).toBe(true);
    // 지침: 열쇠를 묻지도 받지도 않는다
    const rules = (await call("dalgeurak_guide", {})).content[0].text;
    expect(rules).toContain("만든 기기와 달그락 잇기");
    expect(rules).toMatch(/열쇠를 묻지도, 받아 적지도/);
    expect(SERVER_INSTRUCTIONS).not.toMatch(/dgk_/);
    expect(SERVER_INSTRUCTIONS).toMatch(/device_api_guide/);
    expect(SERVER_INSTRUCTIONS).toMatch(/기기 등록과 열쇠 보기는 사람만/);
  });
});

describe("9. 안전 영역 'accounts'와 이어서: 분실과 권한 범위 안내", () => {
  it("기기 안내와 화면에 분실 시 끊기와 열쇠의 범위가 적혀 있다", async () => {
    const { deviceApiText } = await import("../apps/web/lib/tools/device-tools");
    const { RISK_DOMAINS } = await import("../apps/web/lib/scope");
    const text = deviceApiText("https://dalgrak.app");
    expect(text).toContain(RISK_DOMAINS.accounts.safety[0].replace(/^[a-z-]+: /, ""));
    expect(text).toContain(RISK_DOMAINS.accounts.safety[1].replace(/^[a-z-]+: /, ""));
    const view = await readFile(path.join(__dirname, "..", "apps", "web", "app", "device-view.tsx"), "utf8");
    expect(view).toContain("RISK_DOMAINS.accounts.safety");
    expect(view).toContain("disabled={busy || !name.trim() || !agreed}");
    expect(view).toContain("기기를 잃어버렸나요?");
  });
});

describe("기기 상자: 저장소만으로는 열리지 않는다", () => {
  it("공개 키로 잠근 글은 그 기기의 열쇠에서 나온 씨앗으로만 열린다", () => {
    const seed = seedFromToken("dgk_token-a", "device-1");
    const sealed = sealTo(publicKeyOf(seed), { hello: "기기" }, "label");
    expect(openWith(seed, sealed, "label")).toEqual({ hello: "기기" });
    expect(openWith(seed, sealed, "other-label")).toBeNull();
    expect(openWith(seedFromToken("dgk_token-b", "device-1"), sealed, "label")).toBeNull();
    expect(openWith(seedFromToken("dgk_token-a", "device-2"), sealed, "label")).toBeNull();
    expect(sealed).not.toContain("기기");
    expect(sealTo(publicKeyOf(seed), { hello: "기기" }, "label")).not.toBe(sealed);
  });
});

describe("10. 문서", () => {
  it("DEVICE-API.md에 경로·형식·제한·보안이, SECURITY.md에 기기 열쇠가 적혀 있다", async () => {
    const doc = await readFile(path.join(__dirname, "..", "docs", "DEVICE-API.md"), "utf8");
    for (const part of ["/api/device/v1/notifications", "/api/device/v1/notifications/read", "/api/device/v1/notifications/stream", "/api/device/v1/data", "/api/device/v1/me", "If-None-Match", "Last-Event-ID", "429", `${DEVICE_LIMITS.dataDays}일`, `${DEVICE_LIMITS.eventsPerDevice}건`, "Web Serial", "Web Bluetooth", "개인정보"]) expect(doc, part).toContain(part);
    for (const kind of NOTICE_KINDS) expect(doc).toContain(`\`${kind}\``);
    for (const [name, rule] of Object.entries({ deviceRead: RATE_LIMITS.deviceRead, deviceStream: RATE_LIMITS.deviceStream, deviceData: RATE_LIMITS.deviceData })) expect(doc, name).toContain(`${rule.limit}회`);
    const security = await readFile(path.join(__dirname, "..", "docs", "SECURITY.md"), "utf8");
    expect(security).toContain("기기 열쇠");
    expect(security).toContain("lib/device/crypto.ts");
  });
});
