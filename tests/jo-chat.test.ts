// 조와의 채팅과 쪽지: 문으로 열기, 이 프로젝트의 것으로 예 들기, 조는 바꾸지 못함, 쪽지, 배운 것, 내가 한 일.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { callTool, SERVER_INSTRUCTIONS, TOOLS } from "../apps/web/lib/mcp-tools";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { userSessionValue } from "../apps/web/lib/session";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { claimJob, openServerJob, pushJobEvent, resetHelperRelay, touchHelper } from "../apps/web/lib/helper-relay";
import { GET as joGet, POST as joPost } from "../apps/web/app/api/projects/[id]/jo/route";
import { GET as memoGet, POST as memoPost } from "../apps/web/app/api/projects/[id]/memos/route";
import { HANDOFF_TEXT, JO_CONTEXT_MAX, JO_RULES, addLearned, joContext, joEntries, joOpening, joStep, joTurnText, myWork, projectExample, splitMore, wantsChange, type JoState } from "../apps/web/lib/jo-chat";
import { MEMO_TEXT_MAX, addMemo, closeMemo, guessField, listMemos, memoBrief, type Memo } from "../apps/web/lib/memo";
import { noteFor } from "../apps/web/lib/learn";
import { JO_TOOLS, joLimits, joSystem, joTools, joTurnDone } from "../apps/web/lib/web-ai/jo-turn";
import { setWebAiModelFactory } from "../apps/web/lib/web-ai/server-turn";
import { saveLimit, turnBudget } from "../apps/web/lib/web-ai/plan";
import { chargeTurn } from "../apps/web/lib/web-ai/credit";
import { scriptedModel } from "../apps/web/lib/web-ai/model";
import { rulesText } from "../apps/web/lib/web-ai/prompt";
import type { LocalProject } from "../apps/web/lib/project-types";

let folder = "";
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-jo-test-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-jo-0123456789abcdef");
});
afterAll(async () => { setWebAiModelFactory(null); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); setWebAiModelFactory(null); });

const NOW = "2026-12-25T03:00:00.000Z";
const design = {
  name: "스카이라이터", oneLiner: "하늘색 무드등",
  build: { blueprint: {
    board: "Arduino Uno", supplyVoltage: 5,
    components: [{ ref: "U1", type: "board", valueOrModel: "Arduino Uno", reason: "" }, { ref: "D1", type: "led", valueOrModel: "WS2812B LED", reason: "" }, { ref: "R1", type: "resistor", valueOrModel: "330Ω", reason: "" }],
    nets: [{ name: "5V", kind: "power", members: ["U1.5V", "D1.VDD"] }, { name: "GND", kind: "ground", members: ["U1.GND", "D1.GND"] }, { name: "DATA", kind: "signal", members: ["U1.D6", "R1.1"] }],
    firmware: { pinAssignments: [{ symbol: "LED_PIN", pin: 6, role: "pwm_output" }], behavior: "버튼을 누르면 하늘색으로 천천히 밝아져요" }
  } }
} as unknown as LocalProject;

describe("문으로 열기 (AI 없이)", () => {
  it("낱말은 사전의 한 줄에 이 프로젝트의 부품을 붙여 설명하고, 다음 걸음을 하나만 내민다", () => {
    const open = joOpening(design, { kind: "term", term: "GND" });
    expect(open.text).toContain(noteFor("GND")!.oneLine);
    expect(open.text).toContain("Arduino Uno의 GND");
    expect(open.more).toEqual({ label: "왜 중요해요?", step: "why" });
    const why = joStep(design, { kind: "term", term: "GND" }, "why")!;
    expect(why.text).toBe(noteFor("GND")!.why);
    const decide = joStep(design, { kind: "term", term: "GND" }, "decide")!;
    expect(decide.more).toBeUndefined();
    expect(decide.learned?.title).toBe(noteFor("GND")!.term);
  });
  it("기록에 없는 것은 예로 지어내지 않는다", () => {
    expect(projectExample({ build: undefined } as unknown as LocalProject, noteFor("GND")!)).toBeNull();
    expect(projectExample(design, noteFor("PWM")!)).toContain("LED_PIN(6번 핀)");
  });
  it("달그락이 방금 한 일에서 열면 그 단계가 왜 있는지 말한다. 고친 코드는 '왜 안 됐는지'를 내민다", () => {
    const did = joOpening(design, { kind: "activity", line: "회로를 저장했어요", tool: "submit_circuit" });
    expect(did.text).toContain("방금 한 일: 회로를 저장했어요");
    expect(did.more?.step).toBe("learn");
    const fix = joOpening(design, { kind: "fix", file: "main.ino", summary: "핀 번호를 6으로 고쳤어요" });
    expect(fix.more?.label).toBe("왜 안 됐는지 볼래요?");
    expect(fix.more?.ask).toBeTruthy();
  });
  it("열 수 있는 문을 프로젝트에서 고른다: 방금 한 일과 최근 글의 낱말", () => {
    const entries = joEntries({ ...design, messages: [{ id: "m", role: "assistant", text: "GND를 먼저 잇고 풀업 저항을 달아요", createdAt: NOW }], activity: [{ id: "a", at: NOW, source: "tool", title: "회로를 저장했어요" }] } as unknown as LocalProject);
    expect(entries[0]).toEqual({ kind: "activity", line: "회로를 저장했어요" });
    expect(entries.some((e) => e.kind === "term" && e.term === "GND")).toBe(true);
  });
});

describe("조의 지침과 맥락", () => {
  it("맥락은 작고, 이 프로젝트의 부품·배선·핀과 들어온 문을 담는다", () => {
    const text = joContext(design, { kind: "fix", summary: "핀을 고쳤어요", error: "LED가 안 켜져요", before: "x".repeat(5000) });
    expect(text.length).toBeLessThanOrEqual(JO_CONTEXT_MAX);
    expect(text).toContain("D1=WS2812B LED");
    expect(text).toContain("LED_PIN=6");
    expect(text).toContain("오류: LED가 안 켜져요");
  });
  it("조의 지침: 수업이 아니다, 짧게, 더 알아보기 하나, 바꾸지 못한다, 의료 조언이 아니다", () => {
    for (const phrase of ["수업을 하지 않는다", "2~4문장", "하나만", "바꾸지 못한다", "대장에게 넘길까요?", "의료 조언이 아니라고", "해요체"]) expect(JO_RULES).toContain(phrase);
    expect(JO_RULES.length).toBeLessThan(1300);
    // 답 글을 먼저 쓰고, 꾸밈 기호와 개발자 말을 쓰지 않는다 (2026-12 사용자 테스트: 답 없이 도구만 부르고 멈췄고, 별표가 그대로 보였다)
    for (const phrase of ["답 글을 먼저 쓴다", "별표(**)", "가장 최근에 물은 것 하나"]) expect(JO_RULES).toContain(phrase);
    expect(joTurnText(design, null, "GND가 뭐예요?")).toContain("사람의 말: GND가 뭐예요?");
  });
  it("답 끝의 '더: …' 한 줄은 다음 걸음 단추가 된다", () => {
    expect(splitMore("GND는 기준점이에요.\n더: 풀업 저항")).toEqual({ text: "GND는 기준점이에요.", more: expect.objectContaining({ label: "풀업 저항" }) });
    expect(splitMore("그게 다예요.").more).toBeUndefined();
  });
  it("바꿔 달라는 말과 묻는 말을 가른다", () => {
    expect(wantsChange("LED 색을 파란색으로 바꿔 주세요")).toBe(true);
    expect(wantsChange("버튼을 하나 더 추가해 주세요")).toBe(true);
    expect(wantsChange("왜 저항을 넣어 줘야 해요?")).toBe(false);
    expect(wantsChange("GND가 뭐예요?")).toBe(false);
  });
  it("웹 안의 AI의 조 턴은 작다: 도구 넷, 낮은 상한, 대장의 지침을 보내지 않는다", () => {
    expect(joTools().map((t) => t.name).sort()).toEqual([...JO_TOOLS].sort());
    expect(joLimits().maxToolCalls).toBeLessThanOrEqual(3);
    expect(joLimits().maxUsd).toBeLessThanOrEqual(0.15);
    const system = joSystem({ ...design, id: "p1" } as LocalProject, { kind: "term", term: "GND" }).map((b) => b.text).join("\n");
    expect(system.length).toBeLessThan(3200);
    expect(system.length).toBeLessThan(rulesText().length + SERVER_INSTRUCTIONS.length);
  });
});

describe("쪽지", () => {
  const add = (list: Memo[], text: string, extra: Partial<Parameters<typeof addMemo>[1]> = {}) => addMemo(list, { kind: "idea", text, from: "person", ...extra }, `m${list.length + 1}`, `2026-12-25T03:0${list.length}:00.000Z`);
  it("분야 꼬리표를 글에서 어림하고, 분야·상태로 거른다", () => {
    expect(guessField("뚜껑 구멍을 조금 키우고 싶어요")).toBe("me");
    expect(guessField("앱 화면에 그래프도 있으면")).toBe("sw");
    expect(guessField("배터리가 더 오래 가면")).toBe("ee");
    expect(guessField("색을 더 밝게")).toBe("id");
    let list = add([], "뚜껑 구멍을 조금 키우고 싶어요").list;
    list = add(list, "앱 화면에 그래프도 있으면 좋겠어요", { field: "sw", reply: "다음 버전에 넣어 볼게요." }).list;
    expect(listMemos(list, { field: "me" }).map((m) => m.id)).toEqual(["m1"]);
    list = closeMemo(list, "m1", { status: "done", note: "구멍을 8mm로 키웠어요" }, NOW);
    expect(listMemos(list).map((m) => m.id)).toEqual(["m2"]);
    expect(listMemos(list, { status: "all" })).toHaveLength(2);
    expect(memoBrief({ memos: list })).toMatchObject({ open: 1, byField: { sw: 1 } });
  });
  it("열려 있는 같은 쪽지는 두 번 적지 않는다", () => {
    const first = add([], "뚜껑 색을 파란색으로 바꾸고 싶어요");
    const again = add(first.list, "뚜껑 색을 파란색으로 바꾸고 싶어요.");
    expect(again.added).toBe(false);
    expect(again.list).toHaveLength(1);
  });
});

describe("내가 한 일", () => {
  it("사람이 한 일만 모은다: 정한 것·만든 것·확인한 것·배운 것", () => {
    let jo: JoState = { messages: [], learned: [] };
    jo = addLearned(jo, { title: "GND", text: "모든 부품의 기준점이에요" }, "l1", NOW);
    const work = myWork({ ...design, jo, buildStart: { startedAt: NOW }, workflow: { circuitApprovedAt: NOW, mockupApprovedAt: null, purchases: { U1: "received", D1: "ordered" }, evidence: [{ taskId: "t", text: "5.02V", createdAt: NOW }] }, assemblyReports: [{ step: 1, cardId: null, text: "했어요", createdAt: NOW }, { step: 1, cardId: "c", text: "했어요", createdAt: NOW }], firmware: { flashes: [{ ok: true }, { ok: false }] } } as unknown as LocalProject);
    const lines = (key: string) => work.groups.find((g) => g.key === key)?.lines ?? [];
    expect(lines("decided")).toEqual(expect.arrayContaining(["아이디어 분석을 보고 설계를 시작했어요", "빌드 시작으로 회로를 확정했어요"]));
    expect(lines("made")).toEqual(["부품 1가지를 구해 받았어요", "조립 1단계를 직접 하고 결과를 보냈어요", "보드에 코드를 1번 올렸어요"]);
    expect(lines("checked")).toEqual(["측정·실행 결과 1건을 남겼어요"]);
    expect(lines("learned")).toEqual(["GND: 모든 부품의 기준점이에요"]);
    expect(work.text).toContain("스카이라이터에서 내가 한 일");
    expect(myWork(design).groups).toEqual([]);
  });
});

describe("도구와 화면에서 (세 길)", () => {
  async function setup(name: string, webAi = false) {
    const { user, token } = await createUser(name, webAi);
    const context = { user, dashboardUrl: "https://forge.example/" };
    const vault = vaultFor(token, user.id);
    const call = (tool: string, args: Record<string, unknown>) => withVault(vault, () => callTool(tool, args, context));
    const read = async (pid: string) => (await withVault(vault, () => getProject(pid)))!;
    const edit = (pid: string, fn: (p: LocalProject) => void) => withVault(vault, () => mutateProject(pid, fn));
    const pid = ((await call("create_project", { idea: "하늘 사진의 색을 LED로 보여 주는 무드등", plan: { projectName: "스카이라이터", oneLiner: "하늘색 무드등", reply: "좋아요", slotUpdates: [], tasks: [] } })).structuredContent as { id: string }).id;
    const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(token) };
    const jo = async (body: Record<string, unknown>) => { const r = await joPost(new NextRequest(`http://localhost:3000/api/projects/${pid}/jo`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id: pid }) }); return { status: r.status, body: await r.json() }; };
    const memo = async (body: Record<string, unknown>) => { const r = await memoPost(new NextRequest(`http://localhost:3000/api/projects/${pid}/memos`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id: pid }) }); return { status: r.status, body: await r.json() }; };
    return { user, token, call, read, edit, pid, jo, memo, headers };
  }
  const text = (r: { content: Array<{ text: string }> }) => r.content[0].text;

  it("커넥터: jo_open이 조의 지침·맥락·첫 설명을 주고, 쪽지와 배운 것이 get_project에 보인다", async () => {
    const s = await setup("jo-connector");
    const opened = await s.call("jo_open", { projectId: s.pid, entry: { kind: "term", term: "GND" } });
    expect(text(opened)).toContain("수업을 하지 않는다");
    expect(text(opened)).toContain("# 이 프로젝트: 스카이라이터");
    expect(text(opened)).toContain(noteFor("GND")!.oneLine);
    await s.call("jo_note_learned", { projectId: s.pid, title: "GND", text: "모든 부품이 같이 쓰는 기준점이에요" });
    const added = await s.call("add_memo", { projectId: s.pid, kind: "design", text: "뚜껑 색을 더 밝게 하고 싶어요", reply: "조립이 끝나면 같이 골라요." });
    expect(added.isError).toBeFalsy();
    const project = (await s.call("get_project", { projectId: s.pid })).structuredContent as { memos: { open: number; byField: Record<string, number> }; learned: string[]; next: string };
    expect(project.memos).toMatchObject({ open: 1, byField: { id: 1 } });
    expect(project.learned).toEqual(["GND"]);
    expect(project.next).toContain("열린 쪽지가 1개");
    const listed = (await s.call("list_memos", { projectId: s.pid, field: "id" })).structuredContent as { memos: Memo[] };
    expect(listed.memos).toHaveLength(1);
    expect((await s.call("list_memos", { projectId: s.pid, field: "sw" })).structuredContent).toEqual({ text: "쪽지가 없어요.", memos: [] });
    await s.call("close_memo", { projectId: s.pid, memoId: listed.memos[0].id, status: "dropped", note: "지금 색이 좋대요" });
    expect((await s.read(s.pid)).memos![0]).toMatchObject({ status: "dropped", note: "지금 색이 좋대요" });
    expect(text(await s.call("jo_my_work", { projectId: s.pid }))).toContain("GND: 모든 부품이 같이 쓰는 기준점이에요");
  });

  it("글자 수 상한: 쪽지와 배운 것의 제목은 짧게", async () => {
    const s = await setup("jo-caps");
    expect((await s.call("add_memo", { projectId: s.pid, kind: "idea", text: "가".repeat(MEMO_TEXT_MAX + 1) })).isError).toBe(true);
    expect((await s.call("jo_note_learned", { projectId: s.pid, title: "풀업 저항이 왜 필요한지에 대해서 내가 알게 된 것", text: "선이 떠 있지 않게 해요" })).isError).toBe(true);
  });

  it("조와의 채팅 턴이 돌고 있으면 설계·코드를 바꾸는 도구는 거절되고, 쪽지는 받는다", async () => {
    const s = await setup("jo-lock");
    openServerJob({ userId: s.user.id, projectId: s.pid, channel: "jo", text: "색을 바꿔 주세요" });
    const refused = await s.call("record_brainstorm", { projectId: s.pid, plan: { projectName: "바꾼 이름", oneLiner: "x", reply: "y", slotUpdates: [], tasks: [] } });
    expect(refused.isError).toBe(true);
    expect(text(refused)).toContain("조는 설계와 코드를 바꾸지 못해요");
    expect((await s.call("add_memo", { projectId: s.pid, kind: "change", text: "LED 색을 파란색으로", from: "jo" })).isError).toBeFalsy();
    expect((await s.call("get_project", { projectId: s.pid })).isError).toBeFalsy();
    expect((await s.read(s.pid)).name).toBe("스카이라이터");
    // 대장의 턴이 함께 돌고 있으면 막지 않는다
    openServerJob({ userId: s.user.id, projectId: s.pid, channel: "main", text: "이어서" });
    expect(text(await s.call("record_brainstorm", { projectId: s.pid, plan: { projectName: "스카이라이터", oneLiner: "x", reply: "y", slotUpdates: [], tasks: [] } }))).not.toContain("조는 설계와 코드를 바꾸지 못해요");
  });

  it("묻기 전의 한 줄: 연결 앱이 켜져 있으면 값 대신 내 요금제로 한다고 알린다", async () => {
    const s = await setup("jo-fee"); const read = async () => (await joGet(new NextRequest(`http://localhost:3000/api/projects/${s.pid}/jo`, { headers: s.headers }), { params: Promise.resolve({ id: s.pid }) })).json();
    vi.stubEnv("APP_MODE", "live"); vi.stubEnv("WEB_AI_ALLOW_ALL", "1");
    try {
      const off = await read(); expect(off.ask.minUsd).toBeGreaterThan(0); expect(off.own).toBeUndefined();
      touchHelper(s.user.id);
      const on = await read(); expect(on.own).toBe(true); expect(on.ask).toBeUndefined();
    } finally { vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("WEB_AI_ALLOW_ALL", ""); }
  });

  it("화면: 문으로 열고 '더'를 누르면 AI 없이 이어지고, 끝까지 가면 배운 것에 쌓인다. 대장 방의 기록에는 섞이지 않는다", async () => {
    const s = await setup("jo-screen");
    const before = (await s.read(s.pid)).messages.length;
    const opened = await s.jo({ action: "open", entry: { kind: "term", term: "GND" } });
    expect(opened.status).toBe(200);
    const first = opened.body.jo.messages.at(-1);
    expect(first.more.step).toBe("why");
    const why = await s.jo({ action: "more", messageId: first.id });
    expect(why.body.jobId).toBeUndefined();
    const second = why.body.jo.messages.at(-1);
    expect(second.text).toBe(noteFor("GND")!.why);
    const decide = await s.jo({ action: "more", messageId: second.id });
    expect(decide.body.jo.learned.map((n: { title: string }) => n.title)).toEqual([noteFor("GND")!.term]);
    expect((await s.read(s.pid)).messages.length).toBe(before);
    const got = await (await joGet(new NextRequest(`http://localhost:3000/api/projects/${s.pid}/jo`, { headers: s.headers }), { params: Promise.resolve({ id: s.pid }) })).json();
    expect(got.myWork.groups.map((g: { key: string }) => g.key)).toContain("learned");
  });

  it("화면: 바꿔 달라고 하면 AI에 보내지 않고 넘길지 묻고, 넘기면 대장에게 가는 쪽지가 된다", async () => {
    const s = await setup("jo-handoff");
    const asked = await s.jo({ action: "ask", text: "LED 색을 파란색으로 바꿔 주세요" });
    expect(asked.body.jobId).toBeUndefined();
    const offer = asked.body.jo.messages.at(-1);
    expect(offer.text).toBe(HANDOFF_TEXT);
    const done = await s.jo({ action: "handoff", messageId: offer.id });
    expect(done.status).toBe(200);
    const memos = (await s.read(s.pid)).memos!;
    expect(memos).toEqual([expect.objectContaining({ kind: "change", from: "jo", status: "open", text: "LED 색을 파란색으로 바꿔 주세요" })]);
    // 같은 것을 두 번 넘길 수 없다
    expect((await s.jo({ action: "handoff", messageId: offer.id })).status).toBe(400);
  });

  it("화면: 사람이 쪽지를 적고 분야로 걸러 본다", async () => {
    const s = await setup("memo-screen");
    expect((await s.memo({ action: "add", text: "배터리가 더 오래 갔으면 좋겠어요" })).status).toBe(200);
    const r = await memoGet(new NextRequest(`http://localhost:3000/api/projects/${s.pid}/memos?field=ee`, { headers: s.headers }), { params: Promise.resolve({ id: s.pid }) });
    expect((await r.json()).memos).toEqual([expect.objectContaining({ field: "ee", from: "person" })]);
  });

  it("AI가 연결돼 있지 않으면 묻는 말은 안내로 답한다 (문으로 여는 것은 그대로 된다)", async () => {
    const s = await setup("jo-offline");
    const asked = await s.jo({ action: "ask", text: "이 저항은 왜 330옴이에요?" });
    expect(asked.status).toBe(409);
    expect(asked.body.code).toBe("offline");
  });

  it("웹 안의 AI: 조의 작은 턴이 답하고, 답은 조의 기록에 남고 '더:' 줄은 단추가 된다", async () => {
    const s = await setup("jo-web", true);
    const seen: Array<{ system: string; tools: string[]; history: number }> = [];
    setWebAiModelFactory(() => { const model = scriptedModel([{ text: "저항은 LED에 전류가 너무 많이 흐르지 않게 막아요.\n더: 옴의 법칙" }]); return { ...model, call: async (request, onText, onEvent) => { seen.push({ system: request.system.map((b) => b.text).join("\n"), tools: request.tools.map((t) => t.name), history: request.messages.length }); return model.call(request, onText, onEvent); } }; });
    const before = (await s.read(s.pid)).messages.length;
    const asked = await s.jo({ action: "ask", text: "이 저항은 왜 있어요?", entry: { kind: "term", term: "저항" } });
    expect(asked.status).toBe(200);
    expect(asked.body.path).toBe("server");
    await joTurnDone(asked.body.jobId);
    expect(seen).toHaveLength(1);
    expect(seen[0].system).toContain("너는 달그락 대장간의 까치 '조'다");
    expect(seen[0].system).not.toContain("set_project_scope");
    expect(seen[0].system.length).toBeLessThan(3200);
    expect(seen[0].tools.sort()).toEqual([...JO_TOOLS].sort());
    const project = await s.read(s.pid);
    expect(project.jo!.messages.at(-1)).toMatchObject({ role: "jo", text: "저항은 LED에 전류가 너무 많이 흐르지 않게 막아요.", more: { label: "옴의 법칙" } });
    expect(project.messages.length).toBe(before);
  });

  it("웹 안의 AI: 사람이 스스로 정한 한도에 닿으면 조에게 묻는 것도 멈춘다", async () => {
    const s = await setup("jo-limit", true);
    let calls = 0;
    setWebAiModelFactory(() => { const model = scriptedModel([{ text: "답" }]); return { ...model, call: async (request, onText, onEvent) => { calls += 1; return model.call(request, onText, onEvent); } }; });
    await turnBudget(s.user.id, s.pid);
    await saveLimit(s.user.id, { monthKrw: 1000, projectKrw: 100 });
    // 이 프로젝트에서 한도(100원 ≈ 0.07달러)만큼 썼다
    await chargeTurn(s.user.id, 0.07, "웹 안의 AI · 대화", undefined, { projectId: s.pid });
    const asked = await s.jo({ action: "ask", text: "이 저항은 왜 있어요?", entry: { kind: "term", term: "저항" } });
    expect(asked.status).toBe(402);
    expect(asked.body.code).toBe("user_limit");
    expect(calls).toBe(0);
    // 한도를 없애면 다시 된다
    await saveLimit(s.user.id, { monthKrw: null, projectKrw: null });
    const again = await s.jo({ action: "ask", text: "이 저항은 왜 있어요?", entry: { kind: "term", term: "저항" } });
    expect(again.status).toBe(200);
    await joTurnDone(again.body.jobId);
    expect(calls).toBe(1);
  });

  it("연결 앱: 조의 지침과 맥락을 실은 일이 'jo' 방으로 가고, 지난 대장 대화는 싣지 않는다", async () => {
    const s = await setup("jo-helper");
    touchHelper(s.user.id);
    const asked = await s.jo({ action: "ask", text: "이 저항은 왜 있어요?" });
    expect(asked.status).toBe(200);
    const job = await claimJob(s.user.id, 0);
    expect(job).toMatchObject({ id: asked.body.jobId, channel: "jo" });
    expect(job!.text).toContain("[조와의 채팅]");
    expect(job!.text).toContain("사람의 말: 이 저항은 왜 있어요?");
    pushJobEvent(job!.id, s.user.id, { type: "done", text: "답" });
  });
});

describe("지침", () => {
  it("서버 지침과 안내서가 조와 쪽지를 알려 준다", async () => {
    expect(SERVER_INSTRUCTIONS).toContain("jo_open");
    expect(SERVER_INSTRUCTIONS).toContain("add_memo");
    for (const name of ["jo_open", "jo_note_learned", "jo_my_work", "add_memo", "list_memos", "close_memo"]) expect(TOOLS.some((t) => t.name === name)).toBe(true);
  });
});
