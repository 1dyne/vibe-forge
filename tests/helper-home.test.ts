import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { readFileSync, readdirSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as register } from "../apps/web/app/api/oauth/register/route";
import { POST as authorize } from "../apps/web/app/api/oauth/authorize/route";
import { POST as token } from "../apps/web/app/api/oauth/token/route";
import { POST as poll } from "../apps/web/app/api/helper/poll/route";
import { POST as control } from "../apps/web/app/api/helper/control/route";
import { GET as statusRoute } from "../apps/web/app/api/helper/status/route";
import { WISH_KINDS, chooseComputer, dismissTakeover, putWish, takeWish, type HelperHome } from "../apps/web/lib/helper-home";
import { HELPER_FEATURES, HELPER_KNOWN_VERSION, ONLINE_WINDOW_MS, claimJob, enqueueJob, helperPlaces, helperSeen, helperStatus, isLead, resetHelperRelay, syncRunning, touchHelper, wishTarget } from "../apps/web/lib/helper-relay";
import { helperLink } from "../apps/web/lib/helper-link";
import { HELPER_URL, advance, canStartFromWeb } from "../apps/web/lib/helper-setup";
import { RATE_LIMITS, resetRateLimits } from "../apps/web/lib/rate-limit";
import { userSessionValue } from "../apps/web/lib/session";
import { accountById, createUser } from "../apps/web/lib/users";

// 연결 앱이 켜진 컴퓨터가 두 대일 때: 학교 컴퓨터가 꺼지고 집 컴퓨터가 말없이 이어받던 일 (lib/helper-home.ts)
const U = "u1";
const home = (n: number, name: string, more: Partial<HelperHome> = {}): HelperHome => ({ id: `0000000${n}-0000-4000-8000-000000000000`, name, autostart: false, ai: "ok", installed: true, ...more });
const SCHOOL = home(1, "학교 컴퓨터"), HOME = home(2, "집 컴퓨터");
type Info = Parameters<typeof touchHelper>[1];
const hello = (run: string, place: HelperHome | null, info: Info = {}, label = "Windows") => touchHelper(U, { version: "0.7.0", coding: "on", lanes: 2, ...info }, { id: run, startedAt: Date.now(), label, lanes: true, home: place });
const pass = (ms: number) => vi.advanceTimersByTime(ms);
beforeEach(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-01-05T00:00:00Z")); resetHelperRelay(); });
afterEach(() => { vi.useRealTimers(); });

describe("어느 컴퓨터가 답하는가", () => {
  it("쓰던 컴퓨터가 꺼지고 다른 컴퓨터가 이어받으면 그렇게 말하고, 권한과 버전도 그 컴퓨터의 것으로 바뀐다", () => {
    hello("run-home-1", HOME, { coding: "off", version: "0.7.0" }); pass(1000);
    hello("run-school-1", SCHOOL, { coding: "on", version: "0.7.1" });
    expect(helperPlaces(U)).toMatchObject({ computer: { name: "학교 컴퓨터", online: true }, takeover: null });
    for (let i = 0; i < 3; i++) { pass(20_000); hello("run-home-1", HOME, { coding: "off", version: "0.7.0" }); }
    expect(helperPlaces(U)).toMatchObject({ computer: { name: "집 컴퓨터" }, takeover: { from: "학교 컴퓨터", to: "집 컴퓨터" } });
    expect(helperStatus(U)).toMatchObject({ online: true, coding: "off", version: "0.7.0", standby: 0 });
    // 돌아오면(가장 나중에 켠 것이 맡는다) 그 말은 사라진다
    hello("run-school-2", SCHOOL, { coding: "on", version: "0.7.1" });
    expect(helperPlaces(U)).toMatchObject({ computer: { name: "학교 컴퓨터" }, takeover: null });
    expect(helperStatus(U)).toMatchObject({ coding: "on", version: "0.7.1" });
  });

  it("이름을 알리지 않는 옛 연결 앱이 이어받아도 말한다 (실제로 있었던 일)", () => {
    touchHelper(U, { version: "0.6.3", coding: "off" }, { id: "legacy", startedAt: 0, label: null });
    pass(1000); hello("run-old-school", null, { version: "0.6.5", coding: "on" }, "Windows x64");
    for (let i = 0; i < 3; i++) { pass(20_000); touchHelper(U, { version: "0.6.3", coding: "off" }, { id: "legacy", startedAt: 0, label: null }); }
    const places = helperPlaces(U);
    expect(places).toMatchObject({ computer: { name: "이름 모르는 컴퓨터", version: "0.6.3", home: false }, takeover: { from: "Windows x64 컴퓨터", to: "이름 모르는 컴퓨터" } });
    expect(wishTarget(U)).toBe("old");
  });

  it("같은 컴퓨터에서 껐다 켠 것은 이어받은 것도, 두 대도 아니다", () => {
    hello("run-school-1", SCHOOL); pass(5000); hello("run-school-2", SCHOOL);
    expect(helperStatus(U).standby).toBe(0);
    expect(helperPlaces(U)).toMatchObject({ takeover: null, computers: [{ name: "학교 컴퓨터" }] });
    // 꺼진 앞의 것이 붙들고 있던 인사가 뒤늦게 끝나도 되살아나지 않는다
    touchHelper(U, {}, { id: "run-school-1", startedAt: 0 });
    expect(helperStatus(U).standby).toBe(0);
    // 이름 없는 옛 연결 앱을 껐다 켠 것도 마찬가지다
    resetHelperRelay(); hello("run-old-1", null); pass(ONLINE_WINDOW_MS + 60_000); hello("run-old-2", null);
    expect(helperPlaces(U).takeover).toBeNull();
  });

  it("사람이 고른 컴퓨터가 켜져 있는 동안 맡고, 꺼지면 남은 컴퓨터가, 돌아오면 다시 그 컴퓨터가 맡는다", () => {
    hello("run-home-1", HOME); pass(1000); hello("run-school-1", SCHOOL);
    chooseComputer(U, HOME.id);
    expect(isLead(U, "run-home-1")).toBe(true);
    expect(helperPlaces(U)).toMatchObject({ computer: { name: "집 컴퓨터" }, chosen: HOME.id, takeover: null });
    for (let i = 0; i < 3; i++) { pass(20_000); hello("run-school-1", SCHOOL); }
    expect(helperPlaces(U)).toMatchObject({ computer: { name: "학교 컴퓨터" }, takeover: { from: "집 컴퓨터", to: "학교 컴퓨터" } });
    dismissTakeover(U); expect(helperPlaces(U).takeover).toBeNull();
    hello("run-home-2", HOME); pass(1000); hello("run-school-1", SCHOOL);
    expect(isLead(U, "run-home-2")).toBe(true);
  });

  it("끄면서 알리면 바로 꺼짐이고, 하던 일은 기다리지 않고 끝나며, 다른 일을 건네지 않는다", async () => {
    hello("run-school-1", SCHOOL);
    const job = enqueueJob({ userId: U, projectId: null, channel: "main", text: "안녕" });
    expect((await claimJob(U, 0, "run-school-1", 2))?.id).toBe(job.id);
    hello("run-school-1", { ...SCHOOL, bye: true });
    expect(job).toMatchObject({ finished: true }); expect(job.events.at(-1)).toMatchObject({ code: "helper_lost" });
    expect(helperStatus(U).online).toBe(false);
    touchHelper(U, {}, { id: "run-school-1", startedAt: 0 });
    hello("run-school-1", SCHOOL);
    expect(helperStatus(U).online).toBe(false);
    expect(helperLink({ online: false, ...helperSeen(U), linkedAt: "2026-01-01", grantUsedAt: null })).toBe("off");
    expect(helperPlaces(U).computer).toMatchObject({ name: "학교 컴퓨터", online: false });
    // 다시 켜면 이어진다
    hello("run-school-2", SCHOOL); expect(helperStatus(U).online).toBe(true);
  });

  it("다시 켜지는 틈에 꺼진 앞의 것이 받아 간 말은 새로 켜진 것이 이어서 한다", async () => {
    hello("run-school-1", SCHOOL);
    const waiting = claimJob(U, 25_000, "run-school-1", 2);
    const job = enqueueJob({ userId: U, projectId: null, channel: "main", text: "안녕" });
    expect((await waiting)?.id).toBe(job.id);
    pass(3000); hello("run-school-2", SCHOOL); syncRunning(U, "run-school-2", []);
    expect(job.finished).toBe(false); expect((await claimJob(U, 0, "run-school-2", 2))?.id).toBe(job.id);
  });

  it("새 버전으로 바뀌면 10분 동안 한 줄 알린다", () => {
    hello("run-school-1", SCHOOL, { version: "0.7.0" }); pass(2000); hello("run-school-2", SCHOOL, { version: "0.7.1" });
    expect(helperPlaces(U).updated).toEqual({ from: "0.7.0", to: "0.7.1" });
    pass(11 * 60_000); hello("run-school-2", SCHOOL, { version: "0.7.1" });
    expect(helperPlaces(U).updated).toBeNull();
  });
});

describe("화면에서 누른 부탁", () => {
  it("그 컴퓨터에 한 번만 건네고, 묵은 것은 버리고, 맞서는 것은 나중 것만 남긴다", () => {
    putWish(U, SCHOOL.id, "coding_on"); putWish(U, SCHOOL.id, "coding_off");
    expect(takeWish(U, HOME.id)).toBeNull();
    expect(takeWish(U, SCHOOL.id)).toMatchObject({ kind: "coding_off" }); expect(takeWish(U, SCHOOL.id)).toBeNull();
    putWish(U, SCHOOL.id, "stop"); pass(61_000); expect(takeWish(U, SCHOOL.id)).toBeNull();
  });
  it("붙들고 있던 인사를 바로 깨운다", async () => {
    hello("run-school-1", SCHOOL);
    const waiting = claimJob(U, 25_000, "run-school-1", 2);
    putWish(U, SCHOOL.id, "coding_on");
    const { nudgeHelpers } = await import("../apps/web/lib/helper-relay"); nudgeHelpers(U);
    expect(await waiting).toBeNull();
    expect(takeWish(U, SCHOOL.id)).toMatchObject({ kind: "coding_on" });
  });
});

describe("켜기와 다시 설치", () => {
  it("켜는 주소에는 아무 값도 싣지 않고, 옛 버전에는 켜기를 권하지 않는다", () => {
    expect(HELPER_URL).toBe("dalgrak://start");
    expect(canStartFromWeb("0.6.5")).toBe(false); expect(canStartFromWeb("0.7.0")).toBe(true); expect(canStartFromWeb(null)).toBe(true);
    expect(HELPER_KNOWN_VERSION).toBe("0.7.0"); expect(HELPER_FEATURES).toContain("home");
  });
  it("켜져 있는 옛 연결 앱을 바꾸는 동안에는 새 버전이 보일 때까지 '준비 끝'이 아니다", () => {
    const seen = { online: true, linkedAt: "t1", link: "connected" };
    expect(advance("get", { ...seen, version: "0.6.5" }, "t1", "0.6.5")).toBe("get");
    expect(advance("run", { ...seen, online: false, version: "0.6.5" }, "t1", "0.6.5")).toBe("run");
    expect(advance("run", { ...seen, version: "0.7.0" }, "t1", "0.6.5")).toBe("done");
  });
});

describe("누가 부탁할 수 있는가", () => {
  const ORIGIN = "https://forge.example", CALLBACK = "http://127.0.0.1:1466/callback";
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "forge-home-test-"));
    for (const [name, file] of [["DATA", "projects.json"], ["USERS", "users.json"], ["OAUTH", "oauth.json"], ["AUDIT", "audit.jsonl"]]) vi.stubEnv(`FORGE_TEST_${name}_FILE`, path.join(folder, file));
    vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", "test-secret-for-helper-home-0123456789"); vi.stubEnv("APP_BASE_URL", ORIGIN);
  });
  afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
  beforeEach(() => { vi.useRealTimers(); resetRateLimits(); });
  const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });
  async function person(name: string) {
    const { user, token: link } = await createUser(name, false), cookie = { cookie: `dalgeurak_session=${userSessionValue(link)}` };
    const client = await (await register(post("/api/oauth/register", { client_name: "연결 앱", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }))).json();
    const verifier = randomBytes(32).toString("base64url");
    const allowed = await (await authorize(post("/api/oauth/authorize", { client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }, cookie))).json();
    const tokens = await (await token(new NextRequest(`${ORIGIN}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code: new URL(allowed.redirect).searchParams.get("code")!, redirect_uri: CALLBACK, code_verifier: verifier }).toString() }))).json();
    const bearer = { authorization: `Bearer ${tokens.access_token}` };
    const greet = async (run: string, place: HelperHome | null, more = {}) => (await poll(post("/api/helper/poll", { version: "0.7.0", coding: "off", wait: false, device: { id: run, startedAt: Date.now(), label: "Windows" }, lanes: { background: 2, running: [] }, ...(place ? { home: place } : {}), ...more }, bearer))).json();
    const status = async () => (await statusRoute(new NextRequest(`${ORIGIN}/api/helper/status`, { headers: cookie }))).json();
    return { id: user.id, cookie, bearer, greet, status };
  }

  it("로그인한 본인의 브라우저만 부탁한다. 연결 앱의 증표(AI의 도구와 같은 로그인)와 다른 곳에서 온 요청은 막는다", async () => {
    const a = await person("가"); await a.greet("run-school-1", SCHOOL);
    const wish = { do: "wish", kind: "coding_on" };
    expect((await control(post("/api/helper/control", wish, a.bearer))).status).toBe(401);
    expect((await control(post("/api/helper/control", wish))).status).toBe(401);
    expect((await control(post("/api/helper/control", wish, { ...a.cookie, origin: "https://evil.example" }))).status).toBe(403);
    expect((await a.greet("run-school-1", SCHOOL)).wish).toBeUndefined();
    expect((await control(post("/api/helper/control", wish, a.cookie))).status).toBe(200);
    expect((await a.greet("run-school-1", SCHOOL)).wish).toMatchObject({ kind: "coding_on" });
    expect((await a.greet("run-school-1", SCHOOL)).wish).toBeUndefined();
    // 부탁만으로는 켜지지 않는다: 연결 앱이 물어보고 켠 뒤 인사로 알려야 바뀐다
    expect((await a.status()).coding).toBe("off");
  });
  it("정해진 이름만 받고, 남의 컴퓨터에는 닿지 않고, 횟수를 센다", async () => {
    const a = await person("나"), b = await person("다"); await a.greet("run-school-1", SCHOOL);
    expect((await control(post("/api/helper/control", { do: "wish", kind: "run", command: "calc" }, a.cookie))).status).toBe(400);
    expect((await control(post("/api/helper/control", { do: "wish", kind: "stop", key: SCHOOL.id }, b.cookie))).status).toBe(409);
    expect((await control(post("/api/helper/control", { do: "choose", key: SCHOOL.id }, b.cookie))).status).toBe(409);
    expect((await a.greet("run-school-1", SCHOOL)).wish).toBeUndefined();
    let last = 0; for (let i = 0; i <= RATE_LIMITS.helperControl.limit; i++) last = (await control(post("/api/helper/control", { do: "dismiss" }, a.cookie))).status;
    expect(last).toBe(429);
  });
  it("옛 연결 앱에는 부탁할 수 없고 다시 설치하라고 한다", async () => {
    const a = await person("라"); await a.greet("run-old-1", null, { version: "0.6.5" });
    const answer = await control(post("/api/helper/control", { do: "wish", kind: "coding_on" }, a.cookie));
    expect(answer.status).toBe(409); expect(await answer.json()).toMatchObject({ code: "old" });
  });
  it("고른 컴퓨터는 계정에 남아 서버가 다시 켜져도 그대로다", async () => {
    const a = await person("마"); await a.greet("run-home-1", HOME); await new Promise((r) => setTimeout(r, 5)); await a.greet("run-school-1", SCHOOL);
    expect((await a.status()).computer.name).toBe("학교 컴퓨터");
    expect((await control(post("/api/helper/control", { do: "choose", key: HOME.id }, a.cookie))).status).toBe(200);
    expect((await accountById(a.id))?.helperHome).toBe(HOME.id);
    resetHelperRelay();
    await a.greet("run-home-1", HOME); await new Promise((r) => setTimeout(r, 5)); expect((await a.greet("run-school-1", SCHOOL)).standby).toBeTruthy();
    expect((await a.status())).toMatchObject({ computer: { name: "집 컴퓨터" }, chosen: HOME.id });
    await control(post("/api/helper/control", { do: "choose", key: null }, a.cookie));
    expect((await a.status()).computer.name).toBe("학교 컴퓨터"); expect((await accountById(a.id))?.helperHome).toBeUndefined();
  });
  it("컴퓨터 이름은 보이지 않는 글자를 빼고 40자까지만 받는다", async () => {
    const a = await person("바"); await a.greet("run-school-1", { ...SCHOOL, name: `가\u202e나\n${"다".repeat(60)}` });
    const { name } = (await a.status()).computer; expect(name.length).toBe(40); expect(name.startsWith("가 나 다")).toBe(true);
  });
  it("AI의 도구 어디에도 이 부탁을 올리는 길이 없다", () => {
    const root = path.resolve(__dirname, "../apps/web");
    const files = (dir: string): string[] => readdirSync(path.join(root, dir), { recursive: true, encoding: "utf8" }).filter((f) => /\.tsx?$/.test(f)).map((f) => path.join(dir, f));
    const callers = [...files("lib"), ...files("app/api")].filter((f) => /putWish|helper\/control/.test(readFileSync(path.join(root, f), "utf8")));
    expect(callers.sort()).toEqual(["app/api/helper/control/route.ts", "lib/helper-home.ts"]);
    expect(WISH_KINDS).toContain("coding_on");
  });
});
