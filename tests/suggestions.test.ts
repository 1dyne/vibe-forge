import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { GET as mineGet, POST as minePost } from "../apps/web/app/api/me/suggestions/route";
import { DELETE as mineDelete } from "../apps/web/app/api/me/suggestions/[id]/route";
import { GET as adminGet } from "../apps/web/app/api/admin/suggestions/route";
import { PATCH as adminPatch } from "../apps/web/app/api/admin/suggestions/[id]/route";
import { GET as exportGet } from "../apps/web/app/api/me/export/route";
import { POST as devicesPost } from "../apps/web/app/api/devices/route";
import { GET as noticesGet } from "../apps/web/app/api/device/v1/notifications/route";
import { KIND_INFO, TITLE_MAX } from "../apps/web/lib/device/notify";
import { deleteOwnerData } from "../apps/web/lib/local-project-store";
import { SERVER_INSTRUCTIONS, TOOLS, callTool } from "../apps/web/lib/mcp-tools";
import { RATE_LIMITS, resetRateLimits } from "../apps/web/lib/rate-limit";
import { signSession, userSessionValue } from "../apps/web/lib/session";
import { noticeTitle } from "../apps/web/lib/suggestions/service";
import { listAllSuggestions, listOwnerSuggestions } from "../apps/web/lib/suggestions/store";
import { SUGGESTION_KINDS, SUGGESTION_LIMITS, VILLAGE_CLOSED_NOTE } from "../apps/web/lib/suggestions/types";
import { createUser } from "../apps/web/lib/users";

// 건의하기(B): 저장과 모양, 같은 주제는 한 번만, 운영자 목록과 묶음, 알림·감사 기록, 개인정보(삭제·내보내기·횟수 제한·운영자만 읽음), AI는 보내지 못함.

const SECRET = "test-secret-for-suggestions-0123456789abcd";
const ORIGIN = "https://forge.example";
let folder: string;
let operatorCookie: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-suggest-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", ORIGIN);
  operatorCookie = "dalgeurak_session=" + (await signSession(Date.now() + 3_600_000, SECRET));
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => resetRateLimits());

type J = Record<string, any>;
const web = (cookie: string | null, url: string, method = "GET", body?: unknown, origin: string | null = ORIGIN) => new NextRequest(`${ORIGIN}${url}`, { method, headers: { ...(cookie ? { cookie } : {}), ...(origin ? { origin } : {}), "content-type": "application/json" }, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
const idOf = (id: string) => ({ params: Promise.resolve({ id }) });
async function person(name: string) {
  const { user, token } = await createUser(name, false);
  const cookie = "dalgeurak_session=" + userSessionValue(token);
  const send = async (body: J) => { const res = await minePost(web(cookie, "/api/me/suggestions", "POST", body)); return { status: res.status, body: await res.json() as J }; };
  const list = async () => (await (await mineGet(web(cookie, "/api/me/suggestions"))).json()) as J;
  return { user, cookie, send, list };
}
const GPU = { kind: "capability_request", topic: "shape3d_gpu", title: "그래픽카드 없이도 쓰고 싶어요", body: "노트북이라 그래픽카드가 없어요. 사적인-본문-표시", context: { gpu: "Intel UHD 620", vramMb: "확인하지 못함", state: "no_gpu", projectId: "p-1" } };
const admin = async () => (await (await adminGet(web(operatorCookie, "/api/admin/suggestions"))).json()) as J;
const settle = () => new Promise((resolve) => setTimeout(resolve, 80));

describe("B1. 건의의 모양과 저장", () => {
  it("보낸 건의에 누가·언제·종류·주제·제목·내용·맥락·상태·답글·받는 곳이 있다", async () => {
    const a = await person("건의 하나");
    const sent = await a.send(GPU);
    expect(sent.status).toBe(201);
    expect(sent.body.existing).toBe(false);
    const stored = (await listOwnerSuggestions(a.user.id))[0];
    expect(stored).toMatchObject({ ownerId: a.user.id, kind: "capability_request", topic: "shape3d_gpu", title: GPU.title, body: GPU.body, context: GPU.context, status: "open", reply: null, audience: "developer" });
    expect(stored.id).toMatch(/^[0-9a-f-]{36}$/);
    expect(Date.parse(stored.createdAt)).toBeGreaterThan(0);
    // 본인 화면에는 계정 id가 가지 않는다
    expect(sent.body.suggestion.ownerId).toBeUndefined();
    expect(SUGGESTION_KINDS).toEqual(["capability_request", "feature", "bug", "other"]);
  });

  it("글은 서버 디스크에 그대로 남지 않는다 (서버 비밀값으로 잠근다)", async () => {
    const text = await readFile(path.join(folder, "suggestions.json"), "utf8");
    expect(text).not.toContain("사적인-본문-표시");
    expect(text).not.toContain("Intel UHD 620");
    expect(text).toContain("shape3d_gpu"); // 묶어서 셀 것은 잠그지 않는다
  });

  it("제목·내용의 상한과 모르는 항목을 거절한다", async () => {
    const a = await person("상한");
    expect((await a.send({ kind: "feature", title: "가".repeat(SUGGESTION_LIMITS.title + 1), body: "내용" })).status).toBe(400);
    expect((await a.send({ kind: "feature", title: "제목", body: "가".repeat(SUGGESTION_LIMITS.body + 1) })).status).toBe(400);
    expect((await a.send({ kind: "feature", title: "제목", body: "" })).status).toBe(400);
    expect((await a.send({ kind: "wish", title: "제목", body: "내용" })).status).toBe(400);
    expect((await a.send({ kind: "feature", title: "제목", body: "내용", topic: "Bad Topic!" })).status).toBe(400);
    expect((await a.send({ kind: "feature", title: "제목", body: "내용", status: "done" })).status).toBe(400);
    expect((await a.send({ kind: "feature", title: "제목", body: "내용", context: { k: "가".repeat(SUGGESTION_LIMITS.contextValueChars + 1) } })).status).toBe(400);
    expect((await a.send({ kind: "feature", title: "제목", body: "내용", context: Object.fromEntries(Array.from({ length: SUGGESTION_LIMITS.contextKeys + 1 }, (_, i) => [`k${i}`, "v"])) })).status).toBe(400);
    expect((await a.list()).suggestions).toHaveLength(0);
  });

  it("사람이 뺀 맥락은 저장되지 않는다 (보낸 것만 저장한다)", async () => {
    const a = await person("맥락 빼기");
    await a.send({ ...GPU, context: { state: "no_gpu" } });
    expect((await listOwnerSuggestions(a.user.id))[0].context).toEqual({ state: "no_gpu" });
  });

  it("마을 안건은 꺼져 있을 때 받지 않고, 환경 변수 하나로 켠다", async () => {
    const a = await person("마을");
    const listed = await a.list();
    expect(listed.village).toEqual({ open: false, note: VILLAGE_CLOSED_NOTE });
    expect(VILLAGE_CLOSED_NOTE).toBe("마을이 열리면 안건으로도 올릴 수 있어요.");
    const closed = await a.send({ kind: "feature", title: "마을 안건", body: "안건으로 올려요", audience: "village" });
    expect(closed.status).toBe(409);
    expect(closed.body.code).toBe("village_closed");
    expect((await a.list()).suggestions).toHaveLength(0);
    vi.stubEnv("SUGGEST_VILLAGE", "on");
    try {
      expect((await a.list()).village.open).toBe(true);
      const open = await a.send({ kind: "feature", title: "마을 안건", body: "안건으로 올려요", audience: "village" });
      expect(open.status).toBe(201);
      expect(open.body.suggestion.audience).toBe("village");
      expect((await admin()).villageOpen).toBe(true);
    } finally { vi.stubEnv("SUGGEST_VILLAGE", ""); }
  });
});

describe("B1. 같은 주제는 한 번만, 운영자는 몇 명이 원했는지 본다", () => {
  it("같은 주제로 다시 보내면 새로 만들지 않고 '이미 건의했어요'와 상태를 준다", async () => {
    const a = await person("두 번 누름");
    const first = await a.send(GPU);
    const again = await a.send({ ...GPU, title: "다른 제목", body: "다른 글" });
    expect(again.status).toBe(200);
    expect(again.body).toMatchObject({ existing: true, message: "이미 건의했어요." });
    expect(again.body.suggestion).toMatchObject({ id: first.body.suggestion.id, title: GPU.title, status: "open" });
    expect((await a.list()).suggestions).toHaveLength(1);
    // 주제가 없는 일반 건의는 여러 번 보낼 수 있다
    expect((await a.send({ kind: "feature", title: "하나", body: "첫째" })).status).toBe(201);
    expect((await a.send({ kind: "feature", title: "둘", body: "둘째" })).status).toBe(201);
    expect((await a.list()).suggestions).toHaveLength(3);
  });

  it("운영자 목록에 주제별 사람 수가 나온다", async () => {
    const b = await person("같은 걸 원한 사람"); await b.send(GPU);
    const c = await person("또 원한 사람"); await c.send(GPU);
    const data = await admin();
    const group = data.groups.find((g: J) => g.topic === "shape3d_gpu");
    const stored = (await listAllSuggestions()).filter((s) => s.topic === "shape3d_gpu");
    expect(group.people).toBe(new Set(stored.map((s) => s.ownerId)).size);
    expect(group.people).toBeGreaterThanOrEqual(3);
    expect(group.label).toContain("그림으로 외형");
    expect(data.suggestions.find((s: J) => s.ownerId === b.user.id)).toMatchObject({ ownerName: "같은 걸 원한 사람", body: GPU.body });
  });
});

describe("B3. 운영자: 상태·답글, 알림, 감사 기록", () => {
  it("운영자가 상태를 바꾸고 답글을 달면 보낸 사람의 목록에 보인다", async () => {
    const a = await person("답글 받는 사람");
    const { body } = await a.send({ kind: "bug", title: "화면이 멈춰요", body: "단추를 누르면 멈춰요" });
    const id = body.suggestion.id;
    const patched = await adminPatch(web(operatorCookie, `/api/admin/suggestions/${id}`, "PATCH", { status: "planned", reply: "다음 버전에서 고칠게요." }), idOf(id));
    expect(patched.status).toBe(200);
    expect((await a.list()).suggestions[0]).toMatchObject({ status: "planned", reply: "다음 버전에서 고칠게요." });
    expect((await a.list()).suggestions[0].repliedAt).toBeTruthy();
    expect((await adminPatch(web(operatorCookie, `/api/admin/suggestions/${id}`, "PATCH", { status: "nope" }), idOf(id))).status).toBe(400);
    expect((await adminPatch(web(operatorCookie, `/api/admin/suggestions/${id}`, "PATCH", {}), idOf(id))).status).toBe(400);
    expect((await adminPatch(web(operatorCookie, "/api/admin/suggestions/none", "PATCH", { status: "seen" }), idOf("none"))).status).toBe(404);
  });

  it("운영자만 읽고 바꾼다: 참여자와 로그인하지 않은 사람은 못 한다", async () => {
    const a = await person("남의 건의를 보려는 사람");
    const b = await person("건의한 사람");
    const { body } = await b.send({ kind: "other", title: "비공개 글", body: "남이 보면 안 되는 글" });
    expect((await adminGet(web(a.cookie, "/api/admin/suggestions"))).status).toBe(403);
    expect((await adminGet(web(null, "/api/admin/suggestions"))).status).toBe(403);
    expect((await adminPatch(web(a.cookie, `/api/admin/suggestions/${body.suggestion.id}`, "PATCH", { status: "done" }), idOf(body.suggestion.id))).status).toBe(403);
    // 다른 참여자의 목록에는 보이지 않고, 지울 수도 없다
    expect(JSON.stringify(await a.list())).not.toContain("비공개 글");
    expect((await mineDelete(web(a.cookie, `/api/me/suggestions/${body.suggestion.id}`, "DELETE"), idOf(body.suggestion.id))).status).toBe(404);
    expect((await mineGet(web(null, "/api/me/suggestions"))).status).toBe(401);
    expect((await minePost(web(null, "/api/me/suggestions", "POST", GPU))).status).toBe(401);
    // 다른 사이트에서 온 요청은 받지 않는다
    expect((await minePost(web(b.cookie, "/api/me/suggestions", "POST", GPU, "https://evil.example"))).status).toBe(403);
    // 운영자 로그인으로는 건의를 보내지 않는다(참여자 계정의 기능)
    expect((await minePost(web(operatorCookie, "/api/me/suggestions", "POST", GPU))).status).toBe(401);
  });

  it("새 건의가 오면 운영자 기기에 알림이 가고, 제목은 서버가 정한 글이다 (사용자 글 없음)", async () => {
    const made = await (await devicesPost(web(operatorCookie, "/api/devices", "POST", { name: "운영자 키링", projectId: null }))).json();
    const a = await person("알림을 일으키는 사람");
    await a.send({ ...GPU, title: "제목에-든-사적인-글" });
    await settle();
    const res = await noticesGet(new NextRequest(`${ORIGIN}/api/device/v1/notifications?limit=20`, { headers: { authorization: `Bearer ${made.token}` } }));
    const items = (await res.json()).items.filter((n: J) => n.k === "suggest");
    expect(items.at(-1)).toMatchObject({ k: "suggest", t: "건의 접수: 사양 건의 · 그림으로 외형", p: "", lv: "info" });
    expect(JSON.stringify(items)).not.toMatch(/사적인|Intel|알림을 일으키는 사람/);
    expect(KIND_INFO.suggest.operatorOnly).toBe(true);
    for (const kind of SUGGESTION_KINDS) expect([...noticeTitle({ kind, topic: "shape3d_gpu" })].length).toBeLessThanOrEqual(TITLE_MAX);
    // 서버가 모르는 주제 글자는 알림 제목에 넣지 않는다
    expect(noticeTitle({ kind: "feature", topic: "someone_typed_this" })).toBe("건의 접수: 기능 제안");
    // 이미 건의한 주제를 다시 눌러도 알림이 또 가지 않는다
    await a.send(GPU); await settle();
    const after = (await (await noticesGet(new NextRequest(`${ORIGIN}/api/device/v1/notifications?limit=20`, { headers: { authorization: `Bearer ${made.token}` } }))).json()).items.filter((n: J) => n.k === "suggest");
    expect(after).toHaveLength(items.length);
  });

  it("감사 기록에 만든 것·바꾼 것·거둔 것이 남고, 글은 남지 않는다", async () => {
    const a = await person("감사 기록");
    const { body } = await a.send({ kind: "feature", title: "감사-제목-표시", body: "감사-본문-표시" });
    await adminPatch(web(operatorCookie, `/api/admin/suggestions/${body.suggestion.id}`, "PATCH", { reply: "감사-답글-표시" }), idOf(body.suggestion.id));
    expect((await mineDelete(web(a.cookie, `/api/me/suggestions/${body.suggestion.id}`, "DELETE"), idOf(body.suggestion.id))).status).toBe(200);
    const log = await readFile(path.join(folder, "audit.jsonl"), "utf8");
    const mineLines = log.split("\n").filter((l) => l.includes(a.user.id));
    expect(mineLines.map((l) => JSON.parse(l).event)).toEqual(["suggestion_created", "suggestion_updated", "suggestion_withdrawn"]);
    expect(log).not.toMatch(/감사-제목-표시|감사-본문-표시|감사-답글-표시/);
    expect((await a.list()).suggestions).toHaveLength(0);
  });
});

describe("B4. 개인정보: 탈퇴 때 삭제, 내보내기, 횟수 제한", () => {
  it("계정 기록을 지우면 그 사람의 건의도 지워진다 (익명으로 남기지 않는다)", async () => {
    const a = await person("떠나는 사람");
    const keep = await person("남는 사람");
    await a.send(GPU); await a.send({ kind: "other", title: "떠나기 전", body: "떠나는-사람-글" });
    await keep.send(GPU);
    await deleteOwnerData(a.user.id);
    expect(await listOwnerSuggestions(a.user.id)).toHaveLength(0);
    expect((await listAllSuggestions()).some((s) => s.ownerId === a.user.id)).toBe(false);
    expect(await listOwnerSuggestions(keep.user.id)).toHaveLength(1);
    expect(JSON.stringify(await admin())).not.toContain("떠나기 전");
  });

  it("내보내기(/api/me/export)에 내 건의와 답글이 들어간다", async () => {
    const a = await person("내보내는 사람");
    const { body } = await a.send({ kind: "feature", title: "내보낼 제목", body: "내보낼 글" });
    await adminPatch(web(operatorCookie, `/api/admin/suggestions/${body.suggestion.id}`, "PATCH", { reply: "받은 답글" }), idOf(body.suggestion.id));
    const out = JSON.parse(await (await exportGet(web(a.cookie, "/api/me/export"))).text());
    expect(out.suggestions).toHaveLength(1);
    expect(out.suggestions[0]).toMatchObject({ title: "내보낼 제목", body: "내보낼 글", reply: "받은 답글" });
  });

  it("너무 자주 보내면 막는다. 이미 건의한 주제를 다시 눌러 상태를 보는 것은 세지 않는다", async () => {
    const a = await person("자주 보내는 사람");
    await a.send(GPU);
    for (let i = 1; i < RATE_LIMITS.suggest.limit; i++) expect((await a.send({ kind: "other", title: `건의 ${i}`, body: "글" })).status).toBe(201);
    expect((await a.send({ kind: "other", title: "넘침", body: "글" })).status).toBe(429);
    expect((await a.send(GPU)).status).toBe(200);
  });

  it("한 사람이 쌓아 둘 수 있는 수에 상한이 있다", async () => {
    const a = await person("많이 쌓는 사람");
    for (let i = 0; i < SUGGESTION_LIMITS.perOwner; i++) { resetRateLimits(); expect((await a.send({ kind: "other", title: `건의 ${i}`, body: "글" })).status).toBe(201); }
    resetRateLimits();
    expect((await a.send({ kind: "other", title: "넘침", body: "글" })).status).toBe(409);
  });
});

describe("B5. AI는 건의를 보내지 못한다", () => {
  it("도구 목록에 건의를 보내거나 읽는 도구가 없고, 지침은 화면을 안내만 한다", async () => {
    expect(TOOLS.filter((t) => /suggestion|건의/.test(t.name) || /건의/.test(t.title))).toEqual([]);
    expect(SERVER_INSTRUCTIONS).toContain("건의는 사람이 직접 보내고 너는 대신 보내지 않는다");
    const { user } = await createUser("가이드 읽는 사람", false);
    const guide = await callTool("dalgeurak_guide", {}, { user, dashboardUrl: `${ORIGIN}/` });
    expect(guide.content[0].text).toContain("너는 사람 대신 건의를 보내지 못하고, 그 화면이 있다고 안내만 한다");
  });
});
