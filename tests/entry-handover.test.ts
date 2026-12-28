import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as signup } from "../apps/web/app/api/auth/signup/route";
import { POST as verify } from "../apps/web/app/api/auth/verify/route";
import { POST as login } from "../apps/web/app/api/auth/login/route";
import { POST as resend } from "../apps/web/app/api/auth/resend/route";
import { POST as claim } from "../apps/web/app/api/me/seed/route";
import { GET as listRoute } from "../apps/web/app/api/projects/route";
import { EARLY_TAP_SCRIPT, readTyped, takeEarlyTap, type EarlyWindow } from "../apps/web/app/join/early-input";
import { ideaInSeed } from "../apps/web/app/seed-draft";
import { makeSeed } from "../apps/web/lib/find/seed";
import { SEED_REPLY_HEAD } from "../apps/web/lib/find/seed-reply";
import { outbox } from "../apps/web/lib/mailer";
import { startCreditUsd } from "../apps/web/lib/web-ai/credit-core";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { proxy } from "../apps/web/proxy";

// 온보딩(도깨비불 찾기)에서 가입을 거쳐 내 첫 프로젝트에 닿기까지.
const ORIGIN = "https://forge.example";
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-entry-test-"));
  for (const [name, file] of [["DATA", "projects.json"], ["USERS", "users.json"], ["OAUTH", "oauth.json"], ["AUTH", "auth.json"], ["AUDIT", "audit.jsonl"]]) vi.stubEnv(`FORGE_TEST_${name}_FILE`, path.join(folder, file));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-entry-routes-0123456789");
  vi.stubEnv("APP_PASSWORD", "operator-password-for-tests");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
  vi.stubEnv("SIGNUP_MODE", "open");
  vi.stubEnv("EMAIL_SIGNUP", "on");
  vi.stubEnv("DATABASE_URL", ""); vi.stubEnv("DATABASE_URL_WEB", "");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); outbox.length = 0; });

const json = (url: string, body: unknown, cookie?: string) => new NextRequest(url, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...(cookie ? { cookie } : {}) }, body: JSON.stringify(body) });
const cookieOf = (response: Response) => response.headers.getSetCookie().map((c) => c.split(";")[0]).find((c) => c.startsWith("dalgeurak_session=") && c.length > 20);
/** 메일의 링크로 인증하고 로그인한 쿠키 */
async function verifyAndLogin(email: string) {
  const token = outbox.filter((m) => m.to === email).at(-1)!.text.match(/\/auth\/verify#([A-Za-z0-9_-]+)/)![1];
  await verify(json(`${ORIGIN}/api/auth/verify`, { token }));
  return cookieOf(await login(json(`${ORIGIN}/api/auth/login`, { email, password, remember: true })))!;
}
const consent = { agreeTerms: true, agreePrivacy: true, age14: true };
const password = "handover-pass-0123";
const seedFor = (idea: string) => makeSeed({ idea, kind: "hardware", sentence: "책상 위에서 빛으로 알려줘.", fireId: null, fireName: null, forgeId: null });
const projectsOf = async (cookie: string) => (await (await listRoute(new NextRequest(`${ORIGIN}/api/projects`, { headers: { cookie } }))).json()).projects as Array<{ id: string; idea: string; seedStamp?: string; messages: Array<{ role: string; text: string }> }>;

describe("가입하면 온보딩의 아이디어가 첫 프로젝트가 된다", () => {
  it("가입한 자리에서 프로젝트가 생기고, 아이디어가 대장에게 가 있다", async () => {
    const idea = "물 마시는 걸 자꾸 까먹어";
    const seed = seedFor(idea);
    const response = await signup(json(`${ORIGIN}/api/auth/signup`, { name: "하늘", email: "sky@example.com", password, seed, ...consent }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ verified: false, signedIn: false, email: "sky@example.com" });
    expect(body.recoveryCode).toMatch(/^[A-Z0-9-]{10,}$/);
    const cookie = await verifyAndLogin("sky@example.com");
    expect(cookie).toBeTruthy();
    const projects = await projectsOf(cookie);
    expect(projects.map((p) => p.id)).toEqual([body.projectId]);
    expect(projects[0].idea).toBe(idea);
    expect(projects[0].messages[0]).toMatchObject({ role: "user", text: idea });
    expect(projects[0].messages[1].text.startsWith(SEED_REPLY_HEAD)).toBe(true);
    // 같은 쪽지를 가입 뒤에 다시 내도(구글 가입의 길) 프로젝트는 하나다
    const again = await (await claim(json(`${ORIGIN}/api/me/seed`, { seed }, cookie))).json();
    expect(again).toMatchObject({ projectId: body.projectId, created: false });
    expect(await projectsOf(cookie)).toHaveLength(1);
    expect((await claim(json(`${ORIGIN}/api/me/seed`, { seed: "not-a-seed.at-all" }, cookie))).status).toBe(400);
  });

  it("인증 메일이 필요하면 로그인되지 않고 그 주소로 메일이 가며, 인증 뒤 어디서 로그인해도 프로젝트가 기다린다", async () => {
    const idea = "고양이가 밥 먹었는지 모르겠어";
    const response = await signup(json(`${ORIGIN}/api/auth/signup`, { name: "모", email: "mo@example.com", password, seed: seedFor(idea), ...consent }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ verified: false, signedIn: false, email: "mo@example.com" });
    expect(body.projectId).toBeTruthy();
    expect(cookieOf(response)).toBeUndefined();
    expect(outbox.filter((m) => m.to === "mo@example.com")).toHaveLength(1);
    // 인증 전에는 들어가지 못하고, 화면이 알아볼 표시(unverified)가 온다
    const early = await login(json(`${ORIGIN}/api/auth/login`, { email: "mo@example.com", password, remember: true }));
    expect(early.status).toBe(403);
    expect((await early.json()).code).toBe("unverified");
    // 다시 받기
    expect((await resend(json(`${ORIGIN}/api/auth/resend`, { email: "mo@example.com" }))).status).toBe(200);
    const mail = outbox.filter((m) => m.to === "mo@example.com").at(-1)!;
    const token = mail.text.match(/\/auth\/verify#([A-Za-z0-9_-]+)/)![1];
    const verified = await verify(json(`${ORIGIN}/api/auth/verify`, { token }));
    expect(await verified.json()).toEqual({ email: "mo@example.com" });
    // 다른 기기: 쿠키도 저장해 둔 쪽지도 없이 로그인만 한다
    const entered = await login(json(`${ORIGIN}/api/auth/login`, { email: "mo@example.com", password, remember: true }));
    expect(entered.status).toBe(200);
    const projects = await projectsOf(cookieOf(entered)!);
    expect(projects).toHaveLength(1);
    expect(projects[0]).toMatchObject({ id: body.projectId, idea });
  });

  it("QA 값을 넣어도 메일 인증을 건너뛰거나 시작 금액이 바뀌지 않는다", async () => {
    vi.stubEnv("QA_AUTO_VERIFY", "on"); vi.stubEnv("QA_START_CREDIT_USD", "50");
    try {
      const response = await signup(json(`${ORIGIN}/api/auth/signup`, { name: "비", email: "rain@example.com", password, ...consent }));
      expect(await response.json()).toMatchObject({ verified: false, signedIn: false });
      expect(outbox.filter((m) => m.to === "rain@example.com")).toHaveLength(1);
      expect(startCreditUsd()).toBe(1);
    } finally { vi.stubEnv("QA_AUTO_VERIFY", ""); vi.stubEnv("QA_START_CREDIT_USD", undefined); }
  });

  it("쪽지를 읽지 못해도 가입은 되고, 프로젝트 없이 돌아온다(화면이 새 아이디어 칸에 글을 채운다)", async () => {
    const response = await signup(json(`${ORIGIN}/api/auth/signup`, { name: "셈", email: "sem@example.com", password, seed: "not-a-seed.at-all", ...consent }));
    expect(response.status).toBe(201);
    const body = await response.json();
    expect(body).toMatchObject({ signedIn: false, projectId: null });
    expect(await projectsOf(await verifyAndLogin("sem@example.com"))).toEqual([]);
  });

  it("쪽지에서 칸에 채울 글을 읽는다", () => {
    expect(ideaInSeed(seedFor("책상에서 집중 시간을 재고 싶어"))).toBe("책상에서 집중 시간을 재고 싶어");
    expect(ideaInSeed("garbage")).toBeNull();
    expect(ideaInSeed(null)).toBeNull();
  });
});

describe("가입 화면: 화면이 살아나기 전에 적고 누른 것", () => {
  it("이미 적힌 별명과 체크를 읽는다", () => {
    const fields: Record<string, { value?: string; checked?: boolean }> = { "#join-name": { value: "하늘" }, 'input[data-agree="age14"]': { checked: true }, 'input[data-agree="terms"]': { checked: true }, 'input[data-agree="privacy"]': { checked: false } };
    expect(readTyped({ querySelector: (s: string) => fields[s] ?? null })).toEqual({ name: "하늘", code: "", age14: true, terms: true, privacy: false });
    expect(readTyped({ querySelector: () => null })).toEqual({ name: "", code: "", age14: false, terms: false, privacy: false });
  });

  it("먼저 누른 가입 방법을 적어 두었다가 한 번 꺼내고, 살아난 뒤의 탭은 적지 않는다", () => {
    const w: EarlyWindow = {};
    let listener: (e: unknown) => void = () => undefined;
    const document = { addEventListener: (_: string, fn: (e: unknown) => void) => { listener = fn; } };
    new Function("document", "window", EARLY_TAP_SCRIPT)(document, w);
    const tapOn = (method: string | null) => listener({ target: { closest: () => (method ? { getAttribute: () => method } : null) } });
    tapOn(null);
    expect(w.__joinEarly).toBeUndefined();
    tapOn("email");
    expect(takeEarlyTap(w)).toBe("email");
    expect(takeEarlyTap(w)).toBeNull();
    tapOn("google");
    expect(w.__joinEarly).toBeUndefined();
  });
});

describe("로그인한 사람의 첫 화면", () => {
  it("온보딩 주소에서도 로그인한 사람에게는 온보딩을 다시 보여 주지 않는다", async () => {
    vi.stubEnv("FIND_HOSTS", "forge.example");
    await signup(json(`${ORIGIN}/api/auth/signup`, { name: "별", email: "star@example.com", password, ...consent }));
    const cookie = await verifyAndLogin("star@example.com");
    const anonymous = await proxy(new NextRequest(`${ORIGIN}/`, { headers: { host: "forge.example" } }));
    expect(anonymous.headers.get("x-middleware-rewrite")).toContain("/find");
    const signedIn = await proxy(new NextRequest(`${ORIGIN}/`, { headers: { cookie, host: "forge.example" } }));
    expect(signedIn.headers.get("x-middleware-rewrite")).toBeNull();
    expect(signedIn.headers.get("x-middleware-next")).toBe("1");
    vi.stubEnv("FIND_HOSTS", "");
  });
});
