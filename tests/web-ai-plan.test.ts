import { touchHelper } from "../apps/web/lib/helper-relay";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { POST as chat } from "../apps/web/app/api/helper/chat/route";
import { GET as readJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { GET as usersGet } from "../apps/web/app/api/admin/users/route";
import { POST as adminPlanPost } from "../apps/web/app/api/admin/users/[id]/plan/route";
import { GET as planGet, POST as planPost } from "../apps/web/app/api/me/plan/route";
import { resetHelperRelay } from "../apps/web/lib/helper-relay";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { signSession, userSessionValue } from "../apps/web/lib/session";
import { accountById, changeAccount, createAccount, createUser } from "../apps/web/lib/users";
import { addCredit, balanceOf, chargeTurn } from "../apps/web/lib/web-ai/credit";
import type { AiCredit } from "../apps/web/lib/web-ai/credit-core";
import { scriptedModel } from "../apps/web/lib/web-ai/model";
import { confirmPayment, paymentReady } from "../apps/web/lib/web-ai/payment";
import { PlanError, assignPlan, cancelPlan, planView, saveLimit, turnBudget } from "../apps/web/lib/web-ai/plan";
import { planConfig } from "../apps/web/lib/web-ai/plan-config";
import { limitRoom, monthKeyKst, monthSpent, nextResetAt, noteSpend, planOf, rollMonth, type PlanState } from "../apps/web/lib/web-ai/plan-core";
import { serverTurnDone, setWebAiModelFactory } from "../apps/web/lib/web-ai/server-turn";
import { resetSpendMemory } from "../apps/web/lib/web-ai/spend-guard";
import { webAiStatus } from "../apps/web/lib/web-ai/status";

// 요금제 층: 달마다 한 번 들어가는 제공분, 달 중간의 요금제 바꿈, 스스로 정한 한도, 예전 계정, 내 AI 길, 결제가 붙을 자리.
const ORIGIN = "https://forge.example";
const SECRET = "test-secret-for-plan-0123456789abcdef";
let folder: string;
// 값표: 출력만 값이 있다(1M에 10달러). 한 번 부르기 전의 어림이 작아야 작은 한도로도 턴이 돈다
const PRICE = { input: 0, output: 10, cacheRead: 0, cacheWrite: 0 };

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-plan-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("FORGE_TEST_SPEND_FILE", path.join(folder, "spend.json"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_PASSWORD", "operator-password-for-tests");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
  vi.stubEnv("SIGNUP_MAX_USERS", "5000");
  vi.stubEnv("WEB_AI_PRICE_INPUT_PER_M", String(PRICE.input));
  vi.stubEnv("WEB_AI_PRICE_OUTPUT_PER_M", String(PRICE.output));
  vi.stubEnv("WEB_AI_PRICE_CACHE_READ_PER_M", String(PRICE.cacheRead));
  vi.stubEnv("WEB_AI_PRICE_CACHE_WRITE_PER_M", String(PRICE.cacheWrite));
  vi.stubEnv("WEB_AI_PRICE_CACHE_WRITE_1H_PER_M", "0");
  vi.stubEnv("WEB_AI_MAX_OUTPUT_TOKENS", "200");
  vi.stubEnv("WEB_AI_WEB_TOOLS", "off");
  vi.stubEnv("WEB_AI_RESEARCH", "off");
});
afterAll(async () => { setWebAiModelFactory(null); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => {
  resetRateLimits(); resetHelperRelay(); resetSpendMemory(); setWebAiModelFactory(null);
  for (const name of ["WEB_AI_FREE_MONTHLY_USD", "WEB_AI_ALLOWANCE_ROLLOVER", "WEB_AI_PLAN_TIERS", "WEB_AI_TOPUPS", "USD_KRW", "WEB_AI_START_CREDIT_USD"]) vi.stubEnv(name, "");
});

const kst = (text: string) => new Date(`${text}+09:00`);
const DEC = kst("2026-12-10T12:00:00");
const JAN = kst("2027-01-03T09:00:00");
const FEB = kst("2027-02-01T00:00:01");
const config = () => planConfig();
const kinds = (credit: AiCredit) => credit.lines.map((line) => line.kind);
const started = (at: Date, balanceUsd = 1): { credit: AiCredit; plan?: PlanState } => ({ credit: { balanceUsd, spentUsd: 0, startGrantedAt: at.toISOString(), lines: [{ at: at.toISOString(), kind: "start", what: "가입 시작 한도", usd: balanceUsd, balanceUsd }] } });

const cookie = (token: string) => ({ cookie: `dalgeurak_session=${userSessionValue(token)}` });
const operator = async () => ({ cookie: `dalgeurak_session=${await signSession(Date.now() + 3_600_000, SECRET)}` });
const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });
const get = (url: string, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { headers });
let rpc = 0;
const mcp = async (token: string, name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`${ORIGIN}/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as { structuredContent?: Record<string, any> };
const seedArgs = async () => (JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ args: Record<string, unknown> }> }).calls[0].args;

/** 웹 안의 AI가 켜진 사람과 프로젝트 n개 */
async function person(name: string, projects = 1) {
  const { user, token } = await createUser(name, true);
  const ids: string[] = [];
  for (let i = 0; i < projects; i++) ids.push((await mcp(token, "create_project", await seedArgs())).structuredContent!.id as string);
  return { userId: user.id, token, projectId: ids[0], projectIds: ids };
}
async function say(token: string, body: Record<string, unknown>) {
  const response = await chat(post("/api/helper/chat", body, cookie(token)));
  const sent = await response.json();
  if (!response.ok) return { status: response.status, sent, events: [] as any[] };
  await serverTurnDone(sent.jobId);
  const read = await (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${sent.jobId}?from=0`, { headers: cookie(token) }), { params: Promise.resolve({ id: sent.jobId }) })).json();
  return { status: response.status, sent, events: read.events as any[] };
}
/** 한 번 답하는 데 dollars만큼 드는 가짜 모델 (출력 토큰으로 맞춘다: 1M에 10달러) */
const costly = (dollars: number) => scriptedModel([{ text: "네", usage: { input: 0, output: Math.round(dollars * 100_000) } }]);

describe("달마다 한 번 들어가는 제공분", () => {
  it("달은 한국 시간으로 센다", () => {
    expect(monthKeyKst(new Date("2026-12-31T14:59:59Z"))).toBe("2026-12");
    expect(monthKeyKst(new Date("2026-12-31T15:00:00Z"))).toBe("2027-01");
    expect(nextResetAt(DEC).toISOString()).toBe("2026-12-31T15:00:00.000Z");
  });

  it("기본값(무료 제공분 0)에서는 달이 바뀌어도 장부에 줄이 생기지 않는다", () => {
    const record = started(kst("2026-11-05T10:00:00"));
    expect(rollMonth(record, DEC, config())).toEqual([]);
    expect(rollMonth(record, JAN, config())).toEqual([]);
    expect(kinds(record.credit)).toEqual(["start"]);
    expect(record.credit.balanceUsd).toBe(1);
  });

  it("같은 달에는 한 번만 넣고, 달이 바뀌는 순간(한국 시간 1일 0시)에 다시 넣는다", () => {
    vi.stubEnv("WEB_AI_FREE_MONTHLY_USD", "0.5");
    const record = started(kst("2026-11-05T10:00:00"));
    expect(rollMonth(record, DEC, config()).map((l) => [l.kind, l.usd])).toEqual([["grant", 0.5]]);
    expect(rollMonth(record, DEC, config())).toEqual([]);
    expect(rollMonth(record, new Date("2026-12-31T14:59:59Z"), config())).toEqual([]);
    expect(record.credit.balanceUsd).toBe(1.5);
    // 1월 1일 0시(한국): 12월 제공분 가운데 안 쓴 0.5는 사라지고 1월 것이 들어온다. 시작 한도 1달러는 남는다
    expect(rollMonth(record, new Date("2026-12-31T15:00:00Z"), config()).map((l) => [l.kind, l.usd])).toEqual([["expire", -0.5], ["grant", 0.5]]);
    expect(record.credit.balanceUsd).toBe(1.5);
    expect(record.plan!.allowance).toEqual({ month: "2027-01", grantedUsd: 0.5, leftUsd: 0.5 });
  });

  it("쓴 만큼은 제공분에서 먼저 빠지고, 남은 제공분만 사라진다. 충전한 것은 사라지지 않는다", () => {
    vi.stubEnv("WEB_AI_FREE_MONTHLY_USD", "0.5");
    const record = started(kst("2026-11-05T10:00:00"), 0);
    rollMonth(record, DEC, config());
    noteSpend(record, monthSpent(record, "2026-12"), 0.2, "p1", DEC);
    record.credit = { ...record.credit, balanceUsd: 0.3 + 2 }; // 0.2를 썼고 운영자가 2달러를 더했다
    const lines = rollMonth(record, JAN, config());
    expect(lines.map((l) => [l.kind, l.usd])).toEqual([["expire", -0.3], ["grant", 0.5]]);
    expect(record.credit.balanceUsd).toBe(2.5);
    expect(record.plan!.meter).toEqual({ month: "2027-01", usd: 0 });
    expect(record.plan!.projects).toEqual({ p1: 0.2 });
  });

  it("넘기기로 설정하면(WEB_AI_ALLOWANCE_ROLLOVER=1) 남은 제공분이 사라지지 않는다", () => {
    vi.stubEnv("WEB_AI_FREE_MONTHLY_USD", "0.5");
    vi.stubEnv("WEB_AI_ALLOWANCE_ROLLOVER", "1");
    const record = started(kst("2026-11-05T10:00:00"), 0);
    rollMonth(record, DEC, config());
    expect(rollMonth(record, JAN, config()).map((l) => l.kind)).toEqual(["grant"]);
    expect(record.credit.balanceUsd).toBe(1);
  });

  it("가입한 달에는 시작 한도가 그달의 무료 제공분을 대신하고, 다음 달부터 들어온다", async () => {
    vi.stubEnv("WEB_AI_FREE_MONTHLY_USD", "0.5");
    const user = await createAccount({ name: "새 사람", email: `plan-new-${Date.now()}@example.com`, auth: "password", emailVerified: true, passwordHash: "x", keys: {}, consent: { termsVersion: "t", privacyVersion: "p", ageConfirmed: true, agreedAt: new Date().toISOString() } });
    const now = new Date();
    const first = await turnBudget(user.id, null, now);
    expect(kinds(first.credit)).toEqual(["start"]);
    expect(first.credit.balanceUsd).toBe(1);
    const nextMonth = new Date(nextResetAt(now).getTime() + 1000);
    const second = await turnBudget(user.id, null, nextMonth);
    expect(kinds(second.credit)).toEqual(["start", "grant"]);
    expect(second.credit.balanceUsd).toBe(1.5);
  });

  it("동시에 여러 번 불러도 이번 달 제공분은 한 번만 들어간다 (저장된 계정)", async () => {
    vi.stubEnv("WEB_AI_FREE_MONTHLY_USD", "0.5");
    const { user } = await createUser("동시", true);
    await changeAccount(user.id, (record) => { Object.assign(record, started(kst("2026-11-05T10:00:00"))); });
    const all = await Promise.all(Array.from({ length: 12 }, () => turnBudget(user.id, null, DEC)));
    expect(new Set(all.map((b) => b.credit.balanceUsd))).toEqual(new Set([1.5]));
    const credit = await balanceOf(user.id);
    expect(kinds(credit)).toEqual(["start", "grant"]);
    await Promise.all(Array.from({ length: 5 }, () => webAiStatus(user.id, false)));
    expect((await balanceOf(user.id)).lines.filter((l) => l.kind === "grant").length).toBeLessThanOrEqual(2); // 오늘 날짜의 달이 12월과 다르면 한 번 더
  });
});

describe("달 중간에 요금제 바꾸기", () => {
  it("올리기는 바로 바뀌고 이미 받은 것과의 차액만 들어간다. 같은 달에 다시 올려도 두 번 주지 않는다", async () => {
    vi.stubEnv("WEB_AI_FREE_MONTHLY_USD", "0.5");
    const { user } = await createUser("올리기", true);
    await changeAccount(user.id, (record) => { Object.assign(record, started(kst("2026-11-05T10:00:00"))); });
    await turnBudget(user.id, null, DEC); // 12월 무료 제공분 0.5
    expect((await assignPlan(user.id, "light", "operator", {}, DEC)).when).toBe("now");
    let account = (await accountById(user.id))!;
    expect(account.credit!.balanceUsd).toBe(1 + 3); // 시작 1 + (0.5 + 차액 2.5)
    expect(account.plan!.allowance).toMatchObject({ grantedUsd: 3, leftUsd: 3 });
    expect((await assignPlan(user.id, "full", "operator", {}, DEC)).when).toBe("now");
    account = (await accountById(user.id))!;
    expect(account.credit!.balanceUsd).toBe(1 + 13.5);
    // 같은 요금제를 다시 정해도 더 들어가지 않는다
    expect((await assignPlan(user.id, "full", "operator", {}, DEC)).when).toBe("same");
    expect((await balanceOf(user.id)).balanceUsd).toBe(14.5);
  });

  it("낮추기와 해지는 다음 달 1일부터다. 그동안은 이번 달 것을 그대로 쓴다", async () => {
    const { user } = await createUser("낮추기", true);
    await changeAccount(user.id, (record) => { Object.assign(record, started(kst("2026-11-05T10:00:00"), 0)); });
    await assignPlan(user.id, "full", "operator", {}, DEC);
    expect((await assignPlan(user.id, "light", "operator", {}, DEC)).when).toBe("next");
    let plan = planOf((await accountById(user.id))!);
    expect(plan).toMatchObject({ tier: "full", next: "light" });
    expect((await balanceOf(user.id)).balanceUsd).toBe(13.5);
    await chargeTurn(user.id, 3.5, "시험", undefined, {}, DEC);
    // 1월: 가볍게로 바뀌고, 12월 제공분의 남은 10달러는 사라지고, 1월 것 3달러가 들어온다
    const jan = await turnBudget(user.id, null, JAN);
    plan = planOf((await accountById(user.id))!);
    expect(plan.tier).toBe("light");
    expect(plan.next).toBeUndefined();
    expect(jan.credit.balanceUsd).toBe(3);
    expect(jan.credit.lines.slice(-2).map((l) => [l.kind, l.usd])).toEqual([["expire", -10], ["grant", 3]]);
    // 사람이 해지 → 다음 달부터 무료, 해지 취소 → 그대로
    expect((await cancelPlan(user.id, false, JAN)).when).toBe("next");
    expect(planOf((await accountById(user.id))!).next).toBe("free");
    expect((await cancelPlan(user.id, true, JAN)).when).toBe("same");
    expect(planOf((await accountById(user.id))!).next).toBeUndefined();
    await cancelPlan(user.id, false, JAN);
    await turnBudget(user.id, null, FEB);
    plan = planOf((await accountById(user.id))!);
    expect(plan.tier).toBe("free");
    expect(plan.history!.map((h) => `${h.from}>${h.to}:${h.by}:${h.when}`)).toEqual(["free>full:operator:now", "full>light:operator:next", "full>light:system:now", "light>free:user:next", "light>light:user:now", "light>free:user:next", "light>free:system:now"]);
  });

  it("기간을 정해 준 월정액은 기간이 끝나면 무료로 돌아간다", async () => {
    const { user } = await createUser("기간", true);
    await assignPlan(user.id, "steady", "operator", { months: 1 }, DEC);
    expect(planOf((await accountById(user.id))!)).toMatchObject({ tier: "steady", until: "2026-12" });
    const jan = await turnBudget(user.id, null, JAN);
    expect(planOf((await accountById(user.id))!).tier).toBe("free");
    expect(jan.credit.lines.at(-1)).toMatchObject({ kind: "expire", usd: -6.5 });
  });

  it("없는 요금제는 받지 않고, 환경 변수로 요금표를 바꿀 수 있다(모양이 틀리면 기본값)", async () => {
    const { user } = await createUser("요금표", true);
    await expect(assignPlan(user.id, "nope", "operator")).rejects.toBeInstanceOf(PlanError);
    vi.stubEnv("WEB_AI_PLAN_TIERS", JSON.stringify([{ id: "one", name: "하나", priceKrw: 3000, allowanceUsd: 2 }]));
    expect(config().tiers).toEqual([{ id: "one", name: "하나", priceKrw: 3000, allowanceUsd: 2 }]);
    vi.stubEnv("WEB_AI_PLAN_TIERS", "[{\"id\":\"free\",\"name\":\"x\",\"priceKrw\":1,\"allowanceUsd\":1}]");
    expect(config().tiers.map((t) => t.id)).toEqual(["light", "steady", "full"]);
    vi.stubEnv("WEB_AI_PLAN_TIERS", "not json");
    expect(config().tiers).toHaveLength(3);
  });
});

describe("스스로 정한 한도", () => {
  it("한도는 지금 쓸 수 있는 금액(이번 달에 쓴 것 + 잔액)까지만 정할 수 있다", async () => {
    const { user } = await createUser("한도 범위", true);
    await turnBudget(user.id, null); // 시작 한도 1달러 = 약 1,400원
    await expect(saveLimit(user.id, { monthKrw: 1500, projectKrw: null })).rejects.toThrow("1,400원까지");
    await expect(saveLimit(user.id, { monthKrw: 50, projectKrw: null })).rejects.toBeInstanceOf(PlanError);
    await saveLimit(user.id, { monthKrw: 1000, projectKrw: null });
    await expect(saveLimit(user.id, { monthKrw: 1000, projectKrw: 1100 })).rejects.toThrow("프로젝트 한도");
    await saveLimit(user.id, { monthKrw: 1000, projectKrw: 500 });
    expect(planOf((await accountById(user.id))!).limit).toEqual({ monthKrw: 1000, projectKrw: 500 });
    await saveLimit(user.id, { monthKrw: null, projectKrw: null });
    expect(planOf((await accountById(user.id))!).limit).toBeUndefined();
  });

  it("남은 금액은 한 달 한도와 프로젝트 한도 가운데 빠듯한 쪽이다", () => {
    const record = started(DEC, 5);
    record.plan = { tier: "free", meter: { month: "2026-12", usd: 0.4 }, projects: { a: 0.3, b: 0.05 }, limit: { monthKrw: 1400, projectKrw: 490 } };
    expect(limitRoom(record, "a", DEC, 1400)).toEqual({ leftUsd: 0.05, hit: "project" });
    expect(limitRoom(record, "b", DEC, 1400)).toEqual({ leftUsd: 0.3, hit: "project" });
    expect(limitRoom(record, null, DEC, 1400)).toEqual({ leftUsd: 0.6, hit: "month" });
    expect(limitRoom(record, "a", JAN, 1400)).toEqual({ leftUsd: 0.05, hit: "project" }); // 프로젝트 한도는 달이 바뀌어도 이어진다
    expect(limitRoom(record, null, JAN, 1400)).toEqual({ leftUsd: 1, hit: "month" });
    expect(limitRoom(started(DEC), "a", DEC, 1400)).toEqual({ leftUsd: null, hit: null });
  });

  it("한 달 한도에 닿으면 턴을 시작하지 않고, 무엇에 닿았는지와 다음에 할 수 있는 것을 알린다", async () => {
    const web = await person("월 한도");
    await addCredit(web.userId, 2, "시험", "operator");
    await turnBudget(web.userId, null);
    await saveLimit(web.userId, { monthKrw: 1000, projectKrw: null }); // 약 0.714달러
    let called = 0;
    setWebAiModelFactory(() => scriptedModel([() => { called++; return { text: "네", usage: { input: 0, output: 40_000 } }; }]));
    expect((await say(web.token, { projectId: web.projectId, text: "하나", channel: "main" })).status).toBe(200);
    expect((await say(web.token, { projectId: web.projectId, text: "둘", channel: "main" })).status).toBe(200);
    called = 0;
    const third = await say(web.token, { projectId: web.projectId, text: "셋", channel: "main" });
    expect(third.status).toBe(402);
    expect(third.sent.code).toBe("user_limit");
    expect(third.sent.error).toContain("이번 달 한도");
    expect(third.sent.error).toContain("다음 달 1일");
    expect(third.sent.error).toContain("한도를 올릴 수");
    expect(third.sent.error).toContain("내 AI");
    expect(called).toBe(0);
    // 잔액은 남아 있다: 한도 때문에 멈춘 것이다
    expect((await balanceOf(web.userId)).balanceUsd).toBeCloseTo(3 - 0.8, 5);
    const view = await (await planGet(get("/api/me/plan", cookie(web.token)))).json();
    expect(view.month.usedKrw).toBe(1120);
    expect(view.limit.monthKrw).toBe(1000);
    // 한도를 올리면 다시 된다
    const raised = await planPost(post("/api/me/plan", { action: "limit", monthKrw: 2000, projectKrw: null }, cookie(web.token)));
    expect(raised.status).toBe(200);
    expect((await say(web.token, { projectId: web.projectId, text: "넷", channel: "main" })).status).toBe(200);
  });

  it("한도까지 조금 남았으면 그만큼만 쓰게 턴의 상한을 줄인다", async () => {
    const web = await person("조금 남음");
    await addCredit(web.userId, 2, "시험", "operator");
    await turnBudget(web.userId, null);
    await saveLimit(web.userId, { monthKrw: 700, projectKrw: null }); // 0.5달러
    // 도구를 끝없이 부르는 모델: 한 번에 0.05달러. 한도 0.5달러에서 멈춰야 한다(턴 상한 0.5달러보다 한도가 먼저 닿게 미리 0.2를 쓴다)
    await chargeTurn(web.userId, 0.2, "시험", undefined, { projectId: web.projectId });
    setWebAiModelFactory(() => scriptedModel([{ text: "목록을 볼게요.", tools: [{ name: "list_projects", input: {} }], usage: { input: 0, output: 5000 } }]));
    expect((await say(web.token, { projectId: web.projectId, text: "계속", channel: "main" })).status).toBe(200);
    const used = monthSpent((await accountById(web.userId))!, monthKeyKst());
    expect(used).toBeGreaterThan(0.2);
    expect(used).toBeLessThanOrEqual(0.5 + 0.05); // 한 번의 호출만큼은 넘을 수 있다
  });

  it("한도까지 남은 금액이 다음 호출의 어림보다 작아 멈췄으면, 한도 때문이라고 말한다", async () => {
    const web = await person("한도 직전");
    await addCredit(web.userId, 2, "시험", "operator");
    await turnBudget(web.userId, null);
    await saveLimit(web.userId, { monthKrw: 100, projectKrw: null }); // 약 0.07달러
    vi.stubEnv("WEB_AI_MAX_OUTPUT_TOKENS", "40000"); // 한 번 부르는 어림이 0.2달러
    let called = 0;
    setWebAiModelFactory(() => scriptedModel([() => { called++; return { text: "x" }; }]));
    const turn = await say(web.token, { projectId: web.projectId, text: "안녕하세요", channel: "main" });
    vi.stubEnv("WEB_AI_MAX_OUTPUT_TOKENS", "200");
    expect(turn.status).toBe(200);
    expect(called).toBe(0);
    const done = turn.events.find((e) => e.type === "done");
    expect(done.text).toContain("이번 달 한도를 다 썼어요");
    expect(done.text).not.toContain("이어서 할까요");
  });

  it("프로젝트 한도는 그 프로젝트만 막는다", async () => {
    const web = await person("프로젝트 한도", 2);
    await addCredit(web.userId, 2, "시험", "operator");
    await turnBudget(web.userId, null);
    await saveLimit(web.userId, { monthKrw: null, projectKrw: 500 }); // 약 0.357달러
    setWebAiModelFactory(() => costly(0.35));
    expect((await say(web.token, { projectId: web.projectIds[0], text: "하나", channel: "main" })).status).toBe(200);
    const blocked = await say(web.token, { projectId: web.projectIds[0], text: "둘", channel: "main" });
    expect(blocked.status).toBe(402);
    expect(blocked.sent.code).toBe("user_limit");
    expect(blocked.sent.error).toContain("이 프로젝트 한도");
    expect(blocked.sent.error).not.toContain("다음 달");
    expect((await say(web.token, { projectId: web.projectIds[1], text: "다른 프로젝트", channel: "main" })).status).toBe(200);
    expect(planOf((await accountById(web.userId))!).projects).toEqual({ [web.projectIds[0]]: 0.35, [web.projectIds[1]]: 0.35 });
  });

  it("동시에 보낸 두 말은 하나만 돌고, 한도를 한 턴보다 더 넘기지 않는다", async () => {
    const web = await person("동시 턴");
    await addCredit(web.userId, 2, "시험", "operator");
    await turnBudget(web.userId, null);
    await saveLimit(web.userId, { monthKrw: 600, projectKrw: null }); // 약 0.43달러
    setWebAiModelFactory(() => costly(0.42));
    const both = await Promise.all([say(web.token, { projectId: web.projectId, text: "가", channel: "main" }), say(web.token, { projectId: web.projectId, text: "나", channel: "main" })]);
    expect(both.map((r) => r.status).sort()).toEqual([200, 429]);
    expect(both.find((r) => r.status === 429)!.sent.code).toBe("busy");
    expect(monthSpent((await accountById(web.userId))!, monthKeyKst())).toBe(0.42);
    // 앞선 턴이 돈을 뺀 뒤에 온 말은 한도에서 막힌다
    const burst = await Promise.all(Array.from({ length: 4 }, (_, i) => say(web.token, { projectId: web.projectId, text: `다시 ${i}`, channel: "main" })));
    expect(burst.every((r) => r.status === 402 && r.sent.code === "user_limit")).toBe(true);
    expect(monthSpent((await accountById(web.userId))!, monthKeyKst())).toBe(0.42);
  });
});

describe("예전 계정과 내 AI 길", () => {
  it("요금제 기록이 없는 예전 계정: 잔액과 줄은 그대로고, 이번 달에 쓴 금액은 남아 있는 줄에서 센다", async () => {
    const { user, token } = await createUser("예전 계정", true);
    const now = new Date();
    const lastMonth = new Date(nextResetAt(now).getTime() - 40 * 86_400_000);
    const old: AiCredit = { balanceUsd: 0.62, spentUsd: 0.38, startGrantedAt: lastMonth.toISOString(), lines: [
      { at: lastMonth.toISOString(), kind: "start", what: "가입 시작 한도", usd: 1, balanceUsd: 1 },
      { at: lastMonth.toISOString(), kind: "turn", what: "지난달", usd: -0.3, balanceUsd: 0.7 },
      { at: now.toISOString(), kind: "turn", what: "이번 달", usd: -0.08, balanceUsd: 0.62 }
    ] };
    await changeAccount(user.id, (record) => { record.credit = structuredClone(old); delete record.plan; });
    const budget = await turnBudget(user.id, null, now);
    expect(budget.credit.balanceUsd).toBe(0.62);
    expect(budget.credit.lines).toEqual(old.lines);
    expect(budget.room).toEqual({ leftUsd: null, hit: null });
    const view = await (await planGet(get("/api/me/plan", cookie(token)))).json();
    expect(view.plan).toMatchObject({ tier: "free", name: "무료" });
    expect(view.month.usedUsd).toBe(0.08);
    expect(view.balance.usd).toBe(0.62);
    // 다음 턴의 금액은 그 위에 쌓인다
    await chargeTurn(user.id, 0.02, "다음 턴", undefined, {}, now);
    expect(monthSpent((await accountById(user.id))!, monthKeyKst(now))).toBe(0.1);
  });

  it("시작 한도 규칙은 그대로다: 운영자가 웹 안의 AI를 켜 준 계정은 처음 볼 때 한 번 받는다", async () => {
    const { user } = await createUser("시작 한도", true);
    expect((await accountById(user.id))!.credit).toBeUndefined();
    await Promise.all([turnBudget(user.id, null), turnBudget(user.id, null), webAiStatus(user.id, false)]);
    const credit = await balanceOf(user.id);
    expect(kinds(credit)).toEqual(["start"]);
    expect(credit.balanceUsd).toBe(1);
  });

  it("내 AI만 쓰는 계정: 요금 화면을 봐도, 상태를 물어도 장부가 바뀌지 않는다", async () => {
    vi.stubEnv("WEB_AI_FREE_MONTHLY_USD", "0.5");
    const { user, token } = await createUser("내 AI", true);
    await changeAccount(user.id, (record) => { Object.assign(record, started(kst("2026-11-05T10:00:00"))); record.aiPath = "own"; });
    const before = JSON.stringify(await accountById(user.id));
    const view = await (await planGet(get("/api/me/plan", cookie(token)))).json();
    expect(view.path).toBe("own");
    expect((await webAiStatus(user.id, false)).path).toBe("own");
    expect(JSON.stringify(await accountById(user.id))).toBe(before);
    // 웹 안의 AI가 꺼진 계정도 같다
    const off = await createUser("꺼진 계정", false);
    const offView = await (await planGet(get("/api/me/plan", cookie(off.token)))).json();
    expect(offView).toMatchObject({ allowed: false, path: "own" });
    expect((await accountById(off.user.id))!.credit).toBeUndefined();
    const denied = await planPost(post("/api/me/plan", { action: "path", path: "web" }, cookie(off.token)));
    expect(denied.status).toBe(403);
    // 길을 바꾸면 그때부터 이번 달 것이 들어온다
    const switched = await (await planPost(post("/api/me/plan", { action: "path", path: "web" }, cookie(token)))).json();
    expect(switched.path).toBe("web");
    expect((await balanceOf(user.id)).lines.at(-1)!.kind).toBe("grant");
  });
});

describe("결제가 붙을 자리와 운영자 화면", () => {
  it("결제는 아직 닫혀 있고, 사람이 화면에서 월정액으로 올리거나 충전할 길은 없다", async () => {
    const { user, token } = await createUser("결제 전", true);
    expect(paymentReady()).toBe(false);
    const view = await (await planGet(get("/api/me/plan", cookie(token)))).json();
    expect(view.paymentReady).toBe(false);
    expect(view.tiers.map((t: { id: string }) => t.id)).toEqual(["light", "steady", "full"]);
    for (const body of [{ action: "choose", tier: "light" }, { action: "topup", id: "t5" }, { action: "cancel", undo: false }]) {
      const response = await planPost(post("/api/me/plan", body, cookie(token)));
      expect(response.status).toBe(400);
    }
    expect(planOf((await accountById(user.id))!).tier).toBe("free");
    // 관심 표시만 남는다
    const wished = await (await planPost(post("/api/me/plan", { action: "wish", id: "light" }, cookie(token)))).json();
    expect(wished.tiers[0].wished).toBe(true);
    expect((await planPost(post("/api/me/plan", { action: "wish", id: "nope" }, cookie(token)))).status).toBe(400);
  });

  it("confirmPayment: 같은 결제 번호는 한 번만, 금액이 다르면 반영하지 않는다", async () => {
    const { user } = await createUser("결제 확인", true);
    await turnBudget(user.id, null, DEC);
    await expect(confirmPayment({ userId: user.id, paymentId: "pay-1", paidKrw: 4000, item: { kind: "topup", id: "t5" } }, DEC)).rejects.toThrow("달라요");
    expect(await confirmPayment({ userId: user.id, paymentId: "pay-1", paidKrw: 5000, item: { kind: "topup", id: "t5" } }, DEC)).toEqual({ applied: true });
    expect(await confirmPayment({ userId: user.id, paymentId: "pay-1", paidKrw: 5000, item: { kind: "topup", id: "t5" } }, DEC)).toEqual({ applied: false });
    let credit = await balanceOf(user.id);
    expect(credit.balanceUsd).toBe(1 + 3.2);
    expect(credit.lines.at(-1)).toMatchObject({ kind: "topup", by: "payment", ref: "pay-1", usd: 3.2 });
    // 월정액: 요금제가 바뀌고 이번 달 것이 들어온다. 같은 요금제를 한 번 더 내면 기간이 이어진다
    expect(await confirmPayment({ userId: user.id, paymentId: "pay-2", paidKrw: 9900, item: { kind: "plan", tier: "steady" } }, DEC)).toEqual({ applied: true });
    expect(await confirmPayment({ userId: user.id, paymentId: "pay-2", paidKrw: 9900, item: { kind: "plan", tier: "steady" } }, DEC)).toEqual({ applied: false });
    credit = await balanceOf(user.id);
    expect(credit.balanceUsd).toBe(4.2 + 6.5);
    expect(planOf((await accountById(user.id))!)).toMatchObject({ tier: "steady", until: "2026-12" });
    await confirmPayment({ userId: user.id, paymentId: "pay-3", paidKrw: 9900, item: { kind: "plan", tier: "steady" } }, DEC);
    expect(planOf((await accountById(user.id))!).until).toBe("2027-01");
    expect((await balanceOf(user.id)).balanceUsd).toBe(10.7);
  });

  it("운영자는 요금제를 정하고, 사람마다 요금제·한도·이번 달에 쓴 금액을 본다", async () => {
    const web = await person("운영자가 정함");
    await turnBudget(web.userId, null);
    const asUser = await adminPlanPost(post(`/api/admin/users/${web.userId}/plan`, { tier: "light" }, cookie(web.token)), { params: Promise.resolve({ id: web.userId }) });
    expect(asUser.status).toBe(403);
    const op = await operator();
    const done = await adminPlanPost(post(`/api/admin/users/${web.userId}/plan`, { tier: "light", months: 2 }, op), { params: Promise.resolve({ id: web.userId }) });
    expect(done.status).toBe(200);
    expect((await done.json()).when).toBe("now");
    expect((await adminPlanPost(post(`/api/admin/users/${web.userId}/plan`, { tier: "nope" }, op), { params: Promise.resolve({ id: web.userId }) })).status).toBe(400);
    await saveLimit(web.userId, { monthKrw: 3000, projectKrw: null });
    await chargeTurn(web.userId, 0.25, "시험", undefined, { projectId: web.projectId });
    const listed = await (await usersGet(get("/api/admin/users", op))).json();
    const row = listed.users.find((u: { id: string }) => u.id === web.userId);
    expect(row.planNow).toMatchObject({ tier: "light", name: "가볍게", monthUsd: 0.25, limit: { monthKrw: 3000 } });
    expect(row.planNow.until).toBe(monthKeyKst(new Date(nextResetAt().getTime() + 1000)));
    expect(listed.plans.tiers).toHaveLength(3);
    // 사람 화면: 월정액을 쓰는 사람은 해지와 해지 취소를 할 수 있다
    const view = await (await planPost(post("/api/me/plan", { action: "cancel", undo: false }, cookie(web.token)))).json();
    expect(view.plan).toMatchObject({ tier: "light", next: "free", nextName: "무료" });
    expect((await planView(web.userId))!.balance.usd).toBe(1 + 3 - 0.25);
    // 잔액을 다 써도 연결 앱이 켜져 있으면 내 AI 요금제로 답하니 '잔액 부족'이라고 하지 않는다
    await chargeTurn(web.userId, 10, "시험", undefined, { projectId: web.projectId });
    expect((await planView(web.userId))!.low).toMatchObject({ turn: true, design: true });
    touchHelper(web.userId);
    expect((await planView(web.userId))!.low).toMatchObject({ turn: false, design: false });
  });
});
