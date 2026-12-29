import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as register } from "../apps/web/app/api/oauth/register/route";
import { POST as authorize } from "../apps/web/app/api/oauth/authorize/route";
import { POST as token } from "../apps/web/app/api/oauth/token/route";
import { POST as mcp } from "../apps/web/app/api/mcp/route";
import { POST as chat } from "../apps/web/app/api/helper/chat/route";
import { POST as poll } from "../apps/web/app/api/helper/poll/route";
import { GET as readJob, POST as reportJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { GET as statusRoute } from "../apps/web/app/api/helper/status/route";
import { GET as listRoute } from "../apps/web/app/api/projects/route";
import { POST as boardPost } from "../apps/web/app/api/projects/[id]/board/route";
import { ONLINE_WINDOW_MS, resetHelperRelay } from "../apps/web/lib/helper-relay";
import { POST as handoffPost } from "../apps/web/app/api/helper/handoff/route";
import { cardKind, ownerFor } from "../apps/web/lib/card-owner";
import { emptyBoard } from "../apps/web/lib/board";
import { annotateProject, mutateProject } from "../apps/web/lib/local-project-store";
import type { LocalProject } from "../apps/web/lib/project-types";
import { deriveBuildGuide, emptyState } from "../apps/web/lib/build-guide/guide";
import { workflowFor } from "../apps/web/lib/workflow";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { createUser } from "../apps/web/lib/users";
import { chatRows } from "../apps/web/lib/jo";
import { behindLabel } from "../apps/web/lib/live-rooms";
import { volatileNote } from "../apps/web/lib/web-ai/prompt";
import robot from "./desk-robot.fixture.json";

// 여러 일을 함께 하기: 달그락이 펌웨어를 쓰는 동안 사람은 조립하며 대장에게 묻는다. 진짜 길(route)로 돌고, 연결 앱 자리에는 시험이 선다.
const ORIGIN = "https://forge.example";
const CALLBACK = "http://127.0.0.1:1466/callback";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-lanes-test-"));
  for (const [key, file] of [["DATA", "projects.json"], ["USERS", "users.json"], ["OAUTH", "oauth.json"], ["AUDIT", "audit.jsonl"]]) vi.stubEnv(`FORGE_TEST_${key}_FILE`, path.join(folder, file));
  vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", "test-secret-for-helper-lanes-0123456789"); vi.stubEnv("APP_BASE_URL", ORIGIN);
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); });

const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });
const params = (id: string) => ({ params: Promise.resolve({ id }) });
type Card = { id: string; title: string; owner: "hw" | "sw" | "me" | "id" | "chief"; detail?: string; dependsOn?: string[] };

/** 만들기 단계의 로봇 프로젝트를 가진 사람. cards는 모두 달그락 차례, auto는 사람이 켜고 끈 것(없으면 손대지 않음) */
async function person(name: string, cards: Card[] = [], auto?: { on: boolean }) {
  const { token: linkToken, user } = await createUser(name, false) as { token: string; user: { id: string } };
  const cookie = { cookie: `dalgeurak_session=${userSessionValue(linkToken)}` };
  const client = await (await register(post("/api/oauth/register", { client_name: "달그락 연결 앱", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }))).json();
  const verifier = randomBytes(32).toString("base64url");
  const allowed = await (await authorize(post("/api/oauth/authorize", { client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }, cookie))).json();
  const tokens = await (await token(new NextRequest(`${ORIGIN}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code: new URL(allowed.redirect).searchParams.get("code")!, redirect_uri: CALLBACK, code_verifier: verifier }).toString() }))).json();
  const bearer = { authorization: `Bearer ${tokens.access_token}` };
  const call = async (tool: string, args: unknown, jobId?: string) => (await (await mcp(post("/api/mcp", { jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: tool, arguments: args } }, { ...bearer, ...(jobId ? { "x-dalgrak-job": jobId } : {}) }))).json()).result;
  const made = await call("create_project", { idea: "두 바퀴로 움직이는 책상 로봇", plan: { projectName: name, oneLiner: "작은 로봇", reply: "좋아요", slotUpdates: [], tasks: [] } });
  const id = made.structuredContent.id as string;
  const vault = vaultFor(linkToken, user.id); const edit = (fn: (p: LocalProject) => void) => withVault(vault, () => mutateProject(id, fn));
  const raw = structuredClone((robot as { project?: unknown }).project ?? robot) as LocalProject;
  await edit((p) => {
    const { ownerId, createdAt } = p;
    Object.assign(p, raw, { id, ownerId, createdAt, name, messages: [], codeSpace: undefined, buildPlan: { ...raw.buildPlan, cost: { totalKRW: 80000, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" } } as LocalProject["buildPlan"] });
    p.workflow = { ...workflowFor(p), phase: "workshop", activeAgents: ["hw", "sw", "me", "id"], circuitApprovedAt: createdAt, mockupApprovedAt: createdAt };
    p.buildGuide = { guide: deriveBuildGuide(p), state: emptyState() } as LocalProject["buildGuide"];
    p.board = { ...emptyBoard(), ...(auto ? { auto } : {}) };
    // 앱은 '알아서' 맡긴 사람이다. 고르기 전에 앱 카드가 기다리는 것은 아래 "앱 맡기기"에서 본다
    p.swBrief = { way: "auto", words: "", design: "", at: createdAt, by: "person" };
  });
  if (cards.length) await edit((p) => { const now = new Date().toISOString(); p.board!.cards = cards.map((c, order) => ({ detail: "", dependsOn: [], turn: "agent", order, createdAt: now, updatedAt: now, history: [], ...c })); });
  const running = new Set<string>();
  const hello = async (more: object = { lanes: { background: 2, running: [...running] } }) => { const r = await poll(post("/api/helper/poll", { model: "claude:test", version: "0.7.0", wait: false, device: { id: "11111111-2222-4333-8444-555555555555", startedAt: 1_700_000_000_000, label: "Linux x64" }, ...more }, bearer)); const b = await r.json(); if (!r.ok) throw new Error(JSON.stringify(b)); if (b.job) running.add(b.job.id); return b; };
  const events = async (jobId: string, list: object[]) => { const r = await reportJob(post(`/api/helper/jobs/${jobId}`, { events: list }, bearer), params(jobId)); if (list.some((e) => ["done", "error"].includes((e as { type: string }).type))) running.delete(jobId); return r; };
  const say = async (text: string) => { const r = await chat(post("/api/helper/chat", { projectId: id, text }, cookie)); return { status: r.status, body: await r.json() }; };
  const status = async () => (await statusRoute(new NextRequest(`${ORIGIN}/api/helper/status`, { headers: cookie }))).json();
  const project = async () => ((await (await listRoute(new NextRequest(`${ORIGIN}/api/projects`, { headers: cookie }))).json()).projects as LocalProject[]).find((p) => p.id === id)!;
  const read = async (jobId: string) => (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${jobId}?from=0`, { headers: cookie }), params(jobId))).json();
  const board = async (body: object) => boardPost(post(`/api/projects/${id}/board`, body, cookie), params(id));
  const quiet = (fn: (p: LocalProject) => void) => withVault(vault, () => annotateProject(id, fn));
  return { linkToken, quiet, userId: user?.id, id, call, hello, events, say, status, project, read, board, running, bearer };
}
const done = (text: string) => [{ type: "delta", text }, { type: "done", text }];
const FW: Card = { id: "fw", title: "로봇 펌웨어 쓰기", owner: "hw" };
const APP: Card = { id: "app", title: "조종 앱 만들기", owner: "sw" };
const CASE: Card = { id: "case", title: "바퀴 덮개 손보기", owner: "me" };
const LATER: Card = { id: "later", title: "나중에: 충전 거치대", owner: "id" };

describe("만들기 단계에서 달그락이 스스로 맡기고, 사람은 대장과 이야기한다", () => {
  it("인사: 여러 일을 하는 연결 앱은 lanes를 싣고, 옛 연결 앱은 지금까지처럼 하나씩 받는다", async () => {
    const a = await person("옛 연결 앱", [FW, APP]);
    const old = await a.hello({}); expect(old.features).toContain("lanes"); expect(old.job, "사람이 켜지 않았으면 옛 연결 앱에는 저절로 맡기지 않는다").toBeNull();
    await a.say("첫째"); await a.say("둘째");
    const one = await a.hello({}); expect(one.job.text).toBe("첫째");
    expect(one.job).not.toHaveProperty("background"); expect(one.job).not.toHaveProperty("now"); expect(one.job).not.toHaveProperty("delegate");
    await a.events(one.job.id, done("답")); expect((await a.hello({})).job.text).toBe("둘째");
  });

  it("켜자마자 건네는 첫 인사로 받아 간 말에도 지금 상황이 실린다", async () => {
    const a = await person("첫 인사"); const greet = async () => (await poll(post("/api/helper/poll", { version: "0.7.0", wait: false }, a.bearer))).json();
    await greet(); await a.say("케이블은 몇 cm로 잘라요?"); const first = await greet();
    await a.hello(); expect((await a.status()).standby ?? 0, "첫 인사와 그다음 인사는 같은 연결 앱이다").toBe(0); expect(first.job.now).toContain("사람이 지금 하는 단계");
  });

  it("지금 조립에 필요한 펌웨어를 스스로 시작한다. 스무 장이 한꺼번에 시작하지 않고, 나중에 할 일은 시작하지 않는다", async () => {
    const many = Array.from({ length: 16 }, (_, i): Card => ({ id: `x${i}`, title: `다듬기 ${i}`, owner: (["me", "id", "sw", "hw"] as const)[i % 4] }));
    const a = await person("카드 스무 장", [LATER, ...many, CASE, APP, FW]);
    const first = await a.hello(); expect(first.job).toMatchObject({ background: true, channel: "hw", card: { id: "fw" } });
    expect((await a.hello()).job, "대장이 부르지 않은 일은 시작하지 않는다").toBeNull();
    // 대장이 부른 것은 시작한다. 같은 방(hw)은 앞의 일이 끝나야 한다
    const called = await a.call("update_work_card", { projectId: a.id, cardId: "case", by: "chief", turn: "agent", start: true });
    expect(called.isError, called.content?.[0]?.text).toBeFalsy(); expect(called.content[0].text).toMatch(/시작|곧/);
    expect((await a.hello()).job).toMatchObject({ channel: "me", card: { id: "case" } });
    expect((await a.status()).behind.map((b: { room: string }) => b.room).sort()).toEqual(["hw", "me"]);
    expect(behindLabel((await a.status()).behind, a.id)).toBe("펌웨어·ME 작업 중");
  });

  it("사람이 꺼 두었으면(auto.on === false) 저절로 시작하지 않는다", async () => {
    const a = await person("꺼 둔 사람", [FW, APP], { on: false });
    expect((await a.hello()).job).toBeNull(); expect((await a.hello()).job).toBeNull();
    const text = (await a.call("update_work_card", { projectId: a.id, cardId: "fw", by: "chief", turn: "agent", start: true })).content[0].text as string;
    expect(text).toMatch(/꺼/); expect((await a.hello()).job).toBeNull();
  });

  it("두 방이 함께 일하고 셋째는 기다린다. 사람의 말은 그 앞에 서고, 답은 물은 말 바로 아래에 남는다", async () => {
    const a = await person("함께", [FW, APP, CASE], { on: true });
    const one = (await a.hello()).job, two = (await a.hello()).job;
    expect([one.channel, two.channel]).toEqual(["hw", "sw"]); // HW가 펌웨어를 쓰는 동안 SW는 앱을 만든다
    expect((await a.hello()).job, "셋째는 자리가 없다").toBeNull();
    const asked = await a.say("케이블은 몇 cm로 잘라요?"); expect(asked.status).toBe(200);
    const talk = (await a.hello()).job;
    expect(talk).toMatchObject({ channel: "main", text: "케이블은 몇 cm로 잘라요?", delegate: true }); expect(talk).not.toHaveProperty("background");
    // 지금 상황 한 장: 지금 단계와 그 단계의 선, 뒤에서 하는 일. 프로젝트 전체보다 훨씬 작다
    expect(talk.now).toContain("사람이 지금 하는 단계"); expect(talk.now).toContain("지금 뒤에서 일하는 달그락"); expect(talk.now).toContain("로봇 펌웨어 쓰기"); expect(talk.now.length).toBeLessThanOrEqual(6000);
    const whole = JSON.stringify((await a.call("get_project", { projectId: a.id })).structuredContent).length;
    expect(talk.now.length * 5).toBeLessThan(whole);
    // 답하는 동안 뒤의 일이 끝나고 기록이 적혀도 답은 물은 말 아래다
    await a.events(talk.id, [{ type: "delta", text: "12cm로 " }]);
    await a.events(one.id, done("펌웨어를 다 썼어요."));
    await a.events(talk.id, done("12cm로 잘라 주세요."));
    const p = await a.project(); const main = chatRows(p.messages);
    const at = main.findIndex((r) => r.kind === "message" && r.message.text === "케이블은 몇 cm로 잘라요?");
    expect(main[at + 1]).toMatchObject({ kind: "message", message: { role: "assistant", text: "12cm로 잘라 주세요." } });
    // 뒤에서 한 일은 한 줄이다. 전달하는 말도, 하는 동안의 말도 대화에 따로 끼지 않는다
    expect(main.filter((r) => r.kind === "behind")).toHaveLength(1); expect(main.filter((r) => r.kind === "message")).toHaveLength(2);
    // 자리가 나면 셋째가 시작한다
    expect((await a.hello()).job).toMatchObject({ channel: expect.stringMatching(/me|hw/), background: true });
  });

  it("SW 카드도 펌웨어면 HW의 펌웨어가 끝난 뒤에 넘긴다. 무엇을 만지는지 분명하지 않으면 기다리게 하지 않는다", async () => {
    const a = await person("같은 코드", [FW, { id: "fw2", title: "수신기 펌웨어", owner: "sw" }], { on: true });
    const fw = (await a.hello()).job; expect(fw.channel).toBe("hw"); expect((await a.hello()).job).toBeNull();
    await a.call("update_work_card", { projectId: a.id, cardId: "fw", by: "hw", turn: "done", note: "다 썼어요" }, fw.id); await a.events(fw.id, done("다 썼어요."));
    expect((await a.hello()).job).toMatchObject({ channel: "sw", card: { id: "fw2" } });
    const b = await person("실시간 보기", [FW, { id: "live", title: "실시간 3D 보기", owner: "sw", detail: "수신기가 USB 시리얼로 내보내는 값을 받아 사람 몸 3D로 움직이는 PWA 화면 만들기" }], { on: true });
    expect([(await b.hello()).job.channel, (await b.hello()).job.channel]).toEqual(["hw", "sw"]);
  });

  it("끝난 일은 대장의 다음 턴에 실리고, 진행 물음에는 사실로 답할 수 있다", async () => {
    const a = await person("진행 물음", [FW]);
    const fw = (await a.hello()).job;
    await a.call("report_progress", { projectId: a.id, now: "모터 코드를 쓰는 중", plan: [{ label: "모터", status: "doing" }] }, fw.id);
    await a.say("펌웨어 어디까지 됐어?"); const q = (await a.hello()).job;
    expect(q.now).toContain("「로봇 펌웨어 쓰기」"); expect(q.now).toMatch(/분째/);
    const live = await a.call("get_project", { projectId: a.id, only: ["teamNow", "없는것"] });
    expect(live.structuredContent.teamNow[0]).toMatchObject({ cardId: "fw", state: "working" }); expect(Object.keys(live.structuredContent)).not.toContain("circuit"); expect(live.content[0].text).toContain("없는 자리: 없는것");
    await a.events(q.id, done("모터 코드를 쓰고 있어요."));
    await a.call("update_work_card", { projectId: a.id, cardId: "fw", by: "hw", turn: "done", note: "다 썼어요" }, fw.id);
    await a.events(fw.id, done("모터 코드까지 다 썼고 컴파일을 확인했어요."));
    await a.say("이제 뭐 해요?"); const next = (await a.hello()).job;
    expect(next.now).toContain("방금 끝난 맡긴 일"); expect(next.now).toContain("컴파일을 확인했어요"); expect(next.now).not.toContain("지금 뒤에서 일하는 달그락");
    expect(next.history.some((m: { text: string }) => m.text.includes("컴파일을 확인했어요")), "대화 기록에는 섞이지 않는다").toBe(false);
  });

  it("같은 방에 두 번 맡기지 않고, 앞 카드가 끝나야 하는 일은 기다린다", async () => {
    const a = await person("앞뒤", [FW, { id: "fw2", title: "센서 펌웨어 쓰기", owner: "hw" }, { ...CASE, dependsOn: ["fw"] }], { on: true });
    expect((await a.hello()).job.channel).toBe("hw"); for (let i = 0; i < 3; i++) expect((await a.hello()).job).toBeNull();
  });

  it("뒤의 일 때문에 붐빈다고 거절하지 않고, 자리를 기다리는 것을 꺼졌다고 하지 않는다", async () => {
    const a = await person("붐빔", [FW, CASE], { on: true }); await a.hello(); await a.hello();
    const first = await a.say("첫째"), second = await a.say("둘째"); expect([first.status, second.status]).toEqual([200, 200]);
    const one = (await a.hello()).job; expect(one.text).toBe("첫째"); expect((await a.hello()).job).toBeNull();
    const s = await a.status(); expect(s).toMatchObject({ online: true, link: "connected" }); expect(s.turns.map((t: { text: string }) => t.text)).toEqual(["첫째", "둘째"]); expect(s.turns[1].askId).toBe(second.body.askId);
    const waiting = await a.read(second.body.jobId); expect(waiting.finished).toBe(false); expect(waiting.events.at(-1)).toMatchObject({ type: "status", text: "앞의 일을 마치면 바로 답해요" });
    await a.events(one.id, done("첫 답")); const two = (await a.hello()).job; await a.events(two.id, done("둘째 답"));
    expect((await a.project()).messages.filter((m) => !m.behind).map((m) => m.text)).toEqual(["첫째", "첫 답", "둘째", "둘째 답"]);
  });
});

describe("담당: 대장이 적고, 서버가 규칙으로 확인한다", () => {
  const TEAM = ["chief", "hw", "sw", "me", "id"] as const;
  const right = (title: string, owner?: Card["owner"], detail = "", project: Partial<LocalProject> = {}) => ownerFor(project as LocalProject, { title, detail, owner }, [...TEAM]);
  it("분명히 어긋난 담당만 고치고, 비어 있으면 채운다", () => {
    expect(right("리모컨 펌웨어 쓰기", "me")).toMatchObject({ owner: "hw", fixed: "보드 코드 일" });
    expect(right("펌웨어 컴파일", "chief").owner).toBe("hw"); expect(right("동작 고치기", "id", "firmware/main.ino").owner).toBe("hw");
    expect(right("조종 웹 화면", "hw").owner).toBe("sw"); expect(right("뚜껑 나사 구멍", "sw").owner).toBe("me");
    expect(right("펌웨어 쓰기").owner).toBe("hw"); expect(right("정리하기").owner).toBe("chief");
  });
  it("맞을 수 있으면 대장이 적은 그대로 둔다", () => {
    for (const [title, owner] of [["펌웨어 쓰기", "sw"], ["케이스 색상 정하기", "me"], ["케이스 모양", "id"], ["앱과 펌웨어 약속 맞추기", "me"], ["값 확인", "hw"], ["회로 설명하기", "chief"]] as const) expect(right(title, owner), title).toEqual({ owner });
    expect(ownerFor({} as LocalProject, { title: "펌웨어 쓰기", owner: "me" }, ["chief", "me"]).owner, "팀에 없는 달그락에게 넘기지 않는다").toBe("me");
    expect(cardKind({} as LocalProject, { title: "app.ts와 main.ino 맞추기" })).toBeNull();
  });
  it("카드를 만들 때 고치고 알리며, 맡고 있는 카드는 옮기지 않는다", async () => {
    const a = await person("담당", [], { on: true });
    const made = await a.call("set_work_board", { projectId: a.id, cards: [{ id: "a", title: "펌웨어 쓰기", detail: "할 일", owner: "me", turn: "agent" }, { id: "b", title: "조종 앱 화면", detail: "할 일", turn: "agent" }] });
    expect(made.isError, made.content?.[0]?.text).toBeFalsy(); expect(made.content[0].text).toMatch(/「펌웨어 쓰기」.*HW 달그락/);
    expect((await a.project()).board!.cards.map((c) => [c.id, c.owner])).toEqual([["a", "hw"], ["b", "sw"]]);
    await a.call("update_work_card", { projectId: a.id, cardId: "a", by: "chief", turn: "agent", start: true });
    expect((await a.hello()).job).toMatchObject({ channel: "hw", card: { id: "a" } });
    await a.call("set_work_board", { projectId: a.id, cards: [{ id: "a", title: "케이스 뚜껑", detail: "할 일", owner: "me", turn: "agent" }] });
    expect((await a.project()).board!.cards.find((c) => c.id === "a")!.owner).toBe("hw");
  });
});

describe("대장은 이야기하고, 오래 걸리는 코드 일은 넘긴다", () => {
  const hand = async (a: Awaited<ReturnType<typeof person>>, jobId: string, body: object = {}) => (await handoffPost(post("/api/helper/handoff", { jobId, ...body }, a.bearer))).json();
  it("사람의 턴에서 컴파일을 부르면 담당에게 넘기고 바로 돌아온다. 한 턴에 카드는 하나", async () => {
    const a = await person("컴파일", [], { on: true }); await a.hello();
    await a.say("ESP32 서버 컴파일이 안 돼요"); const talk = (await a.hello()).job; expect(talk.delegate).toBe(true);
    const from = Date.now(), out = await a.call("code_compile", { projectId: a.id }, talk.id);
    expect(Date.now() - from).toBeLessThan(3000); expect(out.isError).toBeFalsy();
    expect(out.structuredContent).toMatchObject({ handedOff: true, owner: "hw" }); expect(out.content[0].text).toMatch(/넘겼어요/);
    const again = await a.call("code_write", { projectId: a.id, path: "firmware/firmware.ino", content: "const char* pass = \"비밀번호1234\";" }, talk.id);
    expect(again.structuredContent.cardId).toBe(out.structuredContent.cardId);
    const cards = (await a.project()).board!.cards; expect(cards).toHaveLength(1); expect(JSON.stringify(cards)).not.toContain("비밀번호1234");
    expect(cards[0]).toMatchObject({ title: "펌웨어 컴파일", owner: "hw", turn: "agent" }); expect(cards[0].detail).toContain("ESP32 서버 컴파일이 안 돼요");
    // 대장이 아직 말하는 중에 담당이 시작한다. 담당의 턴에서는 넘기지 않고 직접 한다
    const work = (await a.hello()).job; expect(work).toMatchObject({ background: true, channel: "hw", card: { id: cards[0].id } });
    const own = await a.call("code_write", { projectId: a.id, path: "firmware/firmware.ino", content: "void setup(){}\nvoid loop(){}\n" }, work.id);
    expect(own.isError, own.content?.[0]?.text).toBeFalsy(); expect(own.structuredContent).not.toHaveProperty("handedOff");
    // 읽기는 대장이 바로 한다
    expect((await a.call("code_list", { projectId: a.id }, talk.id)).structuredContent).not.toHaveProperty("handedOff");
  });
  it("연결 앱이 작업 폴더를 열려 할 때도 넘긴다. 이미 하고 있는 같은 일은 새로 만들지 않는다", async () => {
    const a = await person("폴더", [FW], { on: true }); expect((await a.hello()).job.card.id).toBe("fw");
    await a.say("펌웨어 어떻게 돼 가요?"); const talk = (await a.hello()).job;
    const same = await hand(a, talk.id, { reason: "로봇 펌웨어 쓰기" }); expect(same).toMatchObject({ handed: true, cardId: "fw" });
    expect((await a.project()).board!.cards).toHaveLength(1);
    const app = await hand(a, talk.id, { reason: "버튼이 안 눌리는 까닭 찾기", title: "조종 앱 고치기", owner: "sw" }); expect(app).toMatchObject({ handed: true, owner: "sw" });
    expect((await a.project()).board!.cards.find((c) => c.id === app.cardId)!.title).toBe("조종 앱 고치기");
  });
  it("장치 이름만 같은 회로 카드에 얹지 않고, 사람이 한 말을 줄이지 않고 담당에게 넘긴다", async () => {
    const a = await person("두 장치", [], { on: true });
    await a.quiet((p) => { p.board!.cards = [{ id: "ee", title: "집게 로봇 2개 (IMU + 센서)", detail: "[HW-EE · 회로] 로봇 보드에 센서와 나눔 저항을 더하기", owner: "hw", turn: "agent", dependsOn: [], order: 0, createdAt: "2026-01-01T00:00:00.000Z", updatedAt: "2026-01-01T00:00:00.000Z", history: [], dispatch: { count: 9, at: "2026-01-01T00:00:00.000Z" } }]; });
    await a.hello();
    const long = `집게 로봇이랑 IMU 센서 펌웨어를 0.3.0으로 바꿔줘.\n${"켜지면 저장하고 꺼도 남아 있어야 해. ".repeat(20)}\n마지막으로 꺼내는 명령도 넣어줘.`;
    await a.say(long); const talk = (await a.hello()).job;
    const out = await hand(a, talk.id, { reason: "집게 로봇 2개와 IMU 센서 펌웨어를 0.3.0으로 고치기", title: "로봇 펌웨어 0.3.0", owner: "hw" });
    expect(out).toMatchObject({ handed: true, owner: "hw" }); expect(out.cardId).not.toBe("ee"); expect(out.text).toContain("로봇 펌웨어 0.3.0");
    const work = (await a.hello()).job; expect(work).toMatchObject({ background: true, channel: "hw", card: { id: out.cardId } }); expect(work.text).toContain(long);
    expect(JSON.stringify((await a.call("get_project", { projectId: a.id, only: ["board"] }, talk.id)).structuredContent)).not.toContain("마지막으로 꺼내는 명령도");
  });
  it("일하는 도중에 로그인 열쇠의 시간이 지나도 그 턴의 도구는 끝까지 된다", async () => {
    const a = await person("한 시간", [FW], { on: true }); const work = (await a.hello()).job;
    const file = process.env.FORGE_TEST_OAUTH_FILE!, db = JSON.parse(await readFile(file, "utf8"));
    for (const grant of db.grants) grant.accessExpiresAt = Date.now() - 1000;
    await writeFile(file, JSON.stringify(db));
    expect(await a.call("code_list", { projectId: a.id })).toBeUndefined(); expect(await a.call("code_list", { projectId: a.id }, "no-such-job")).toBeUndefined();
    expect((await a.call("code_write", { projectId: a.id, path: "firmware/firmware.ino", content: "void setup(){}\nvoid loop(){}\n" }, work.id)).isError).toBeFalsy();
  });
  it("이미 하고 있는 일에 새로 한 말은 그 담당에게 전한다", async () => {
    const a = await person("덧붙임", [FW], { on: true }); expect((await a.hello()).job.card.id).toBe("fw");
    await a.say("로봇 펌웨어에 끄는 단추도 넣어줘"); const talk = (await a.hello()).job;
    expect(await hand(a, talk.id, { reason: "로봇 펌웨어 고치기" })).toMatchObject({ handed: true, cardId: "fw" });
    expect((await a.project()).messages.some((m) => m.channel === "hw" && m.text.includes("끄는 단추도 넣어줘"))).toBe(true);
  });
  it("넘길 수 없으면 대장이 직접 한다: 꺼 둠, 옛 연결 앱, 커넥터", async () => {
    const off = await person("꺼 둠", [], { on: false }); await off.hello(); await off.say("고쳐 줘"); const t1 = (await off.hello()).job;
    expect(await hand(off, t1.id, { reason: "컴파일" })).toEqual({ handed: false });
    const direct = await off.call("code_write", { projectId: off.id, path: "firmware/firmware.ino", content: "void setup(){}\nvoid loop(){}\n" }, t1.id); expect(direct.structuredContent).not.toHaveProperty("handedOff");
    const old = await person("옛 앱"); await old.hello({}); await old.say("고쳐 줘"); const t2 = (await old.hello({})).job; expect(await hand(old, t2.id, { reason: "컴파일" })).toEqual({ handed: false });
    const own = await person("커넥터", [], { on: true }); await own.hello();
    expect((await own.call("code_write", { projectId: own.id, path: "firmware/firmware.ino", content: "void setup(){}\nvoid loop(){}\n" })).structuredContent).not.toHaveProperty("handedOff");
    expect((await hand(own, "없는-일", { reason: "컴파일" }))).toEqual({ handed: false });
  });
});

it("전지를 바로 이은 채 이미 조립하고 있던 프로젝트: 화면을 열기만 해도 끄는 법을 묻고, 고르면 그 카드가 먼저 HW에게 간다", async () => {
  const a = await person("전지", [CASE]); await a.hello(); await a.hello();
  await a.quiet((p) => { const b = p.build!.blueprint, board = b.components.find((c) => /board|controller/i.test(c.type)) ?? b.components[0];
    b.components.push({ ...b.components[0], ref: "BT9", type: "power", valueOrModel: "리튬폴리머 1셀 전지", catalogId: "lipo-1s-jstph" }); b.nets.push({ name: "BAT+", kind: "power", members: ["BT9.+", `${board.ref}.VIN`] } as never); });
  const cards = async () => (await a.project()).board!.cards.filter((c) => c.id === "power-switch");
  expect(await cards()).toMatchObject([{ turn: "person" }]); expect(await cards()).toHaveLength(1);
  const said = await (await a.board({ action: "answer", cardId: "power-switch", choice: "switch" })).json(); expect(said.error).toBeUndefined(); expect(said).not.toHaveProperty("talk");
  const job = (await a.hello()).job; expect(job).toMatchObject({ background: true, channel: "hw", card: { id: "power-switch" } }); expect(job.text).toMatch(/설계에서 아직 바뀌지 않은 것[\s\S]*propose_design_change/);
  expect((await a.project()).known).toMatchObject([{ kind: "decided", topic: "전원 스위치", text: "스위치 달기" }]);
});

describe("답이 보이지 않는 일이 없게", () => {
  it("새로 고치거나 다른 기기에서 열어도, 돌고 있는 턴이 지금까지 한 말과 하는 일을 처음부터 받는다", async () => {
    const a = await person("다른 기기"); await a.hello(); const sent = await a.say("선을 어디에 꽂아요?"); const job = (await a.hello()).job;
    await a.events(job.id, [{ type: "delta", text: "노란 선은 " }, { type: "status", text: "회로를 읽는 중" }]);
    const turn = (await a.status()).turns[0]; expect(turn).toMatchObject({ id: job.id, projectId: a.id, channel: "main", askId: sent.body.askId, text: "선을 어디에 꽂아요?" });
    const seen = await a.read(turn.id); expect(seen.events.map((e: { text: string }) => e.text)).toEqual(expect.arrayContaining(["노란 선은 ", "회로를 읽는 중"]));
    // 끝났다고 알리기 전에 답이 이미 저장돼 있다
    await a.events(job.id, done("노란 선은 D25에 꽂아요.")); expect((await a.project()).messages.at(-1)).toMatchObject({ role: "assistant", text: "노란 선은 D25에 꽂아요." });
    expect((await a.status()).turns).toEqual([]);
  });

  it("말하다가 멈춰도 그때까지 한 말이 까닭과 함께 물은 말 아래에 남는다", async () => {
    const a = await person("한도"); await a.hello(); await a.say("다음은요?"); const job = (await a.hello()).job;
    await a.events(job.id, [{ type: "delta", text: "먼저 전원을 끄고" }]); await a.events(job.id, [{ type: "error", code: "claude_usage", message: "사용 한도에 닿았어요." }]);
    expect((await a.project()).messages.at(-1)).toMatchObject({ role: "assistant", text: "먼저 전원을 끄고", cut: "사용 한도에 닿았어요." });
    // 한 마디도 못 하고 멈춰도 물은 말만 덩그러니 남지 않는다
    await a.say("그럼요?"); const two = (await a.hello()).job; await a.events(two.id, [{ type: "error", code: "x", message: "멈췄어요." }]);
    expect((await a.project()).messages.at(-1)).toMatchObject({ role: "assistant", cut: "멈췄어요." });
  });

  it("연결 앱이 다시 켜지며 하던 일을 잃으면, 한 말을 남기고 기다리게 두지 않는다", async () => {
    const a = await person("다시 켜짐"); await a.hello(); await a.say("물음"); const job = (await a.hello()).job; await a.events(job.id, [{ type: "delta", text: "반쯤" }]);
    a.running.clear(); await a.hello(); expect((await a.read(job.id)).finished).toBe(true); expect((await a.project()).messages.at(-1)).toMatchObject({ text: "반쯤", cut: expect.any(String) });
  });

  it("화면의 줄: 답하며 적은 기록은 답 아래로, 뒤에서 한 일은 끝났을 때 한 줄", () => {
    const m = (id: string, role: "user" | "assistant", more = {}) => ({ id, role, text: id, createdAt: "2026-01-01T00:00:00Z", ...more });
    const rows = chatRows([m("q", "user"), m("r1", "assistant", { shared: true }), m("b1", "assistant", { behind: "j", auto: true }), m("b2", "assistant", { behind: "j", shared: true }), m("b3", "assistant", { behind: "j", outcome: "펌웨어 · 완료" }), m("a", "assistant"), m("running", "assistant", { behind: "k", auto: true })] as never);
    expect(rows.map((r) => r.kind === "message" ? r.message.id : r.id)).toEqual(["q", "a", "jo:r1", "behind:b3"]);
    expect(rows[2]).toMatchObject({ of: "a" }); expect((rows[3] as { items: unknown[] }).items).toHaveLength(3);
  });
});

it("켜져 있던 신호가 끊긴 뒤에야 꺼졌다고 본다", async () => {
  const a = await person("꺼짐", [FW]); const from = Date.now(); await a.hello();
  vi.useFakeTimers({ toFake: ["Date"], now: from + ONLINE_WINDOW_MS - 5_000 }); try { expect((await a.status()).online).toBe(true); vi.setSystemTime(from + 10 * 60_000); expect((await a.status()).online).toBe(false); } finally { vi.useRealTimers(); }
});

it("웹 AI도 지금 상황이 있으면 설계를 통째로 읽지 않고 먼저 답한다. 없으면 지금까지처럼 읽고 시작한다", () => {
  const base = { projectId: "p", projectName: "로봇", channel: "main", mode: "work" as const };
  expect(volatileNote(base)).toContain("첫 도구 호출 전에 get_project");
  const quick = volatileNote({ ...base, now: "지금 단계: 3" }); expect(quick).toContain("지금 단계: 3"); expect(quick).not.toContain("첫 도구 호출 전에 get_project");
});

describe("앱 맡기기: 고르고 확인하기 전에는 앱 카드를 시작하지 않는다", () => {
  const SPEC = { title: "조종 화면", goal: "로봇을 움직이는 화면", pieces: [{ name: "화면", kind: "web", purpose: "조종" }], features: [{ name: "방향 단추", detail: "누르면 움직여요" }], acceptance: ["누르면 움직인다"] };
  const asked = async (name: string, cards: Card[]) => { const a = await person(name, cards, { on: true }); await withVault(vaultFor(a.linkToken, a.userId), () => mutateProject(a.id, (p) => { delete p.swBrief; })); return a; };
  const cardOf = async (a: Awaited<ReturnType<typeof person>>, id: string) => (await a.project()).board!.cards.find((c) => c.id === id);

  it("펌웨어는 바로 시작하고 앱은 한 번 묻는다. '내 요청대로'는 명세서 → 확인 → 만들기로 이어진다", async () => {
    const a = await asked("내 요청", [APP, FW]);
    expect((await cardOf(a, "sw-way"))).toMatchObject({ turn: "person", owner: "sw" });
    const fw = (await a.hello()).job; expect(fw.channel, "펌웨어는 묻지도 막지도 않는다").toBe("hw");
    expect((await a.hello()).job, "앱은 기다린다").toBeNull();
    const words = "아이가 누르기 쉬운 큰 단추. 멈춤은 꼭 있어야 해요";
    const res = await a.board({ action: "sw_way", way: "mine", words, design: "밝은 노랑, 둥근 모양" }); expect(res.status).toBe(200);
    expect((await res.json()).say, "뒤에서 일할 달그락이 있으니 대장에게 따로 말하지 않는다").toBeUndefined();
    const write = (await a.hello()).job;
    expect(write).toMatchObject({ channel: "sw" }); expect(write.text).toContain(words); expect(write.text).toContain("밝은 노랑"); expect(write.text).toContain("write_dev_spec");
    const wrote = await a.call("write_dev_spec", { projectId: a.id, ...SPEC }, write.id); expect(wrote.isError, wrote.content[0].text).toBeFalsy(); expect(wrote.content[0].text).toContain("확인할 차례");
    const refused = await a.call("update_work_card", { projectId: a.id, cardId: "app", by: "sw", turn: "done" }, write.id); expect(refused.isError).toBe(true); expect(refused.content[0].text).toContain("확인");
    await a.events(write.id, done("명세서를 썼어요."));
    expect((await a.hello()).job, "확인하기 전에는 이어 가지 않는다").toBeNull();
    expect(await cardOf(a, "sw-spec")).toMatchObject({ turn: "person" });
    expect((await a.board({ action: "sw_ok" })).status).toBe(200);
    const build = (await a.hello()).job;
    expect(build).toMatchObject({ channel: "sw" }); expect(build.text).toContain("조종 앱 만들기"); expect(build.text).toContain("사용자가 명세서를 확인했어요");
    expect((await a.project()).board!.cards.filter((c) => c.id === "sw-way")).toHaveLength(1);
  });

  it("'알아서'는 고르자마자 시작하고, 명세서를 쓴 뒤 멈추지 않는다", async () => {
    const a = await asked("알아서", [APP]);
    expect((await a.hello()).job).toBeNull();
    expect((await a.board({ action: "answer", cardId: "sw-way", choice: "auto" })).status).toBe(200);
    const job = (await a.hello()).job; expect(job).toMatchObject({ channel: "sw" }); expect(job.text).toContain("decisions");
    const bare = await a.call("write_dev_spec", { projectId: a.id, ...SPEC }, job.id); expect(bare.isError).toBe(true); expect(bare.content[0].text).toContain("decisions");
    const wrote = await a.call("write_dev_spec", { projectId: a.id, ...SPEC, decisions: [{ what: "큰 단추 네 개", why: "한 손으로 써요" }] }, job.id); expect(wrote.content[0].text).toContain("이어서");
    expect((await cardOf(a, "sw-spec"))?.turn).not.toBe("person");
    const closed = await a.call("update_work_card", { projectId: a.id, cardId: "app", by: "sw", turn: "done" }, job.id); expect(closed.isError, closed.content[0].text).toBeFalsy();
  });

  it("맡은 카드를 하는 턴은 사용자 대신 갈래를 고르지 못한다", async () => {
    const a = await asked("대신 고르기", [FW, APP]); const fw = (await a.hello()).job;
    const r = await a.call("set_sw_brief", { projectId: a.id, way: "auto", words: "알아서 해" }, fw.id); expect(r.isError).toBe(true);
    expect((await a.project()).swBrief).toBeUndefined();
  });
});
