import { describe, expect, it } from "vitest";
import type { LocalProject } from "../apps/web/lib/project-types";
import { emptyBoard, viewBoard, type Board, type WorkCard } from "../apps/web/lib/board";
import { roomState, roomLine } from "../apps/web/app/forge-scene";
import { liveRooms } from "../apps/web/lib/live-rooms";
import { partsList, partsHtml, partsSummaryText } from "../apps/web/lib/parts-list";
import { myTodos } from "../apps/web/lib/my-todos";
import { groupItems, workbenchItems } from "../apps/web/lib/workbench";
import { activeTurns, enqueueJob, openServerJob, resetHelperRelay, touchHelper } from "../apps/web/lib/helper-relay";

const at = "2026-12-11T06:51:21.000Z";
const card = (over: Partial<WorkCard>): WorkCard => ({ id: "c1", title: "포드 회로", detail: "회로를 그려요", owner: "hw", turn: "agent", dependsOn: [], order: 0, createdAt: at, updatedAt: at, history: [], ...over });
const boardWith = (...cards: WorkCard[]): Board => ({ ...emptyBoard(), cards });
const mod = (part: string, qty: number, over: object = {}) => ({ function: `${part}의 일`, part, why: "필요해요", connection: "납땜", whereToBuy: "국내 전자부품 쇼핑몰", searchKeyword: part, estPriceKRW: 1000, difficulty: "보통" as const, qty, ...over });
function project(over: Partial<LocalProject> = {}): LocalProject {
  return { id: "p1", name: "보행 코치", idea: "몸에 차는 센서", messages: [], tasks: [], stage: "idea", ...over } as unknown as LocalProject;
}
const planOf = (modules: ReturnType<typeof mod>[]) => ({ board: { choice: "esp32", model: "XIAO ESP32C3", why: "", alternatives: "" }, modules, cost: { totalKRW: 0, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" } }) as unknown as LocalProject["buildPlan"];

describe("달그락이 실제로 일할 때만 '작업 중'", () => {
  it("맡은 카드가 있다는 것만으로는 작업 중이 아니다", () => {
    const view = viewBoard(boardWith(card({ id: "a", owner: "hw" }), card({ id: "b", owner: "me" })));
    expect(roomState(view, "hw")).toBe("queued");
    expect(roomState(view, "me")).toBe("queued");
    expect(roomState(view, "hw", true)).toBe("working");
    expect(roomLine(view, "hw")).toContain("포드 회로");
  });
  it("카드가 없어도 지금 답하고 있으면 작업 중이고, 사람 차례가 먼저다", () => {
    expect(roomState(viewBoard(emptyBoard()), "chief", true)).toBe("working");
    expect(roomState(viewBoard(emptyBoard()), "chief")).toBe("idle");
    const view = viewBoard(boardWith(card({ turn: "person", ask: "길이를 재 주세요" })));
    expect(roomState(view, "hw", true)).toBe("my_turn");
  });
  it("일하는 달그락은 이 화면의 답, 서버가 아는 턴, 방금 남긴 진행 표시에서만 나온다", () => {
    const now = Date.parse("2026-12-11T07:00:00Z");
    const p = project();
    expect(liveRooms(p, { now })).toEqual([]);
    expect(liveRooms(p, { local: "me", now })).toEqual(["me"]);
    expect(liveRooms(p, { active: [{ projectId: "p1", channel: "hw" }, { projectId: "other", channel: "sw" }, { projectId: "p1", channel: "main" }], now }).sort()).toEqual(["chief", "hw"]);
    const live = (updatedAt: string, status: "doing" | "done") => project({ liveStatus: { title: "회로", plan: [{ label: "핀 고르기", status }], thinking: "", updatedAt } });
    expect(liveRooms(live("2026-12-11T06:59:00Z", "doing"), { now })).toEqual(["chief"]);
    expect(liveRooms(live("2026-12-11T06:50:00Z", "doing"), { now })).toEqual([]);
    expect(liveRooms(live("2026-12-11T06:59:30Z", "done"), { now })).toEqual([]);
  });
  it("서버는 누가 가져간 턴만 '답하는 중'으로 알린다(줄에서 기다리는 일은 아니다)", () => {
    resetHelperRelay();
    touchHelper("u1");
    enqueueJob({ userId: "u1", projectId: "p1", channel: "hw", text: "회로 그려 주세요" });
    expect(activeTurns("u1")).toEqual([]);
    openServerJob({ userId: "u1", projectId: "p1", channel: "main", text: "안녕" });
    expect(activeTurns("u1")).toEqual([{ projectId: "p1", channel: "main" }]);
    expect(activeTurns("u2")).toEqual([]);
    resetHelperRelay();
  });
});

describe("부품 한눈에 보기", () => {
  const sources = {
    U1: [
      { url: "https://shop.example/xiao", title: "Seeed Studio XIAO ESP32-C3 [113991054]", price: "10,560원", checkedAt: at, note: "" },
      { url: "https://shop.example/mini", title: "ESP32-C3 SuperMini 개발보드", price: "7,900원", checkedAt: at, note: "후보" }
    ]
  };
  const p = project({
    buildPlan: planOf([mod("Seeed Studio XIAO ESP32C3", 10, { searchKeyword: "XIAO ESP32C3", estPriceKRW: 7810 }), mod("MPU-6050 모듈 (GY-521)", 10, { searchKeyword: "GY-521 MPU6050", estPriceKRW: 1940 }), mod("택트 스위치", 2, { estPriceKRW: null })]),
    workflow: { phase: "brainstorm", profile: {}, activeAgents: [], circuitApprovedAt: null, mockupApprovedAt: null, sharedUpdates: [], purchases: {}, evidence: [], partSources: sources } as unknown as LocalProject["workflow"]
  });

  it("회로가 없어도 설계도의 부품 줄에서 부품·수량·살 곳이 나온다", () => {
    const list = partsList(p);
    expect(list.stage).toBe("plan");
    expect(list.rows.map((r) => [r.name, r.need, r.buy])).toEqual([["Seeed Studio XIAO ESP32C3", 10, 10], ["MPU-6050 모듈 (GY-521)", 10, 10], ["택트 스위치", 2, 2]]);
    expect(list.rows[0].where).toBe("국내 전자부품 쇼핑몰");
    expect(list.summary).toMatchObject({ kinds: 3, toBuy: 3, buyKRW: 78100 + 19400, unpriced: 1 });
    expect(partsSummaryText(list.summary)).toBe("부품 3종 · 살 것 3종");
  });
  it("구매처는 상품 제목에 그 줄의 검색어가 그대로 있을 때만 잇고, 나머지는 따로 보인다", () => {
    const list = partsList(p);
    expect(list.rows[0].sources.map((s) => s.url)).toEqual(["https://shop.example/xiao"]);
    expect(list.rows[1].sources).toEqual([]);
    expect(list.otherSources).toEqual([{ ref: "U1", sources: [sources.U1[1]] }]);
  });
  it("작업대에 부품목록이 회로 전부터 있고, 내려받는 표에 수량이 들어간다", () => {
    const full = { ...p, buildPlan: { ...p.buildPlan!, track: "hardware", summary: "", connection: { method: "solder", why: "" }, structure: [], stages: [], prerequisites: [], fabrication: { needs3DPrint: false, plan: "" }, risks: [], updatedAt: at } } as unknown as LocalProject;
    const item = workbenchItems(full).find((i) => i.id === "document:bom");
    expect(item?.label).toBe("부품목록");
    expect(partsHtml(p)).toContain("<th>필요</th><th>살 것</th>");
    expect(workbenchItems(project()).some((i) => i.id === "document:bom")).toBe(false);
  });
  it("사람이 '주문했어요'라고 적으면 그 줄이 주문함이 된다", () => {
    const board: Board = { ...emptyBoard(), real: { now: null, availability: null, events: [], deliveries: [{ label: "택트 스위치", status: "ordered", updatedAt: at, expectedAt: "2026-12-14" }] } };
    const list = partsList({ ...p, board } as LocalProject);
    expect(list.rows[2]).toMatchObject({ status: "ordered", expectedAt: "2026-12-14" });
    expect(list.summary).toMatchObject({ toBuy: 2, ordered: 1 });
  });
});

describe("내가 할 일과 파일 묶음", () => {
  it("승인·내 차례 카드·확인할 일·살 부품을 한 목록으로 모으고, 갈 곳을 붙인다", () => {
    const p = project({
      buildStart: {} as LocalProject["buildStart"], scope: { analysis: { areas: [] } } as unknown as LocalProject["scope"],
      board: boardWith(card({ id: "q", owner: "me", turn: "person", title: "띠 길이", ask: "정강이 둘레를 재 주세요" }), card({ id: "w", owner: "hw" })),
      tasks: [{ id: "t1", kind: "measure", title: "전지 두께 재기", plain: "자로 재요", status: "ready" }] as unknown as LocalProject["tasks"],
      buildPlan: planOf([mod("택트 스위치", 2)])
    });
    const todos = myTodos(p);
    const cardTodo = todos.find((t) => t.kind === "card");
    expect(cardTodo).toMatchObject({ title: "띠 길이", detail: "정강이 둘레를 재 주세요", go: { kind: "room", room: "me" }, from: "me" });
    expect(todos.find((t) => t.kind === "task")).toMatchObject({ title: "전지 두께 재기", go: { kind: "item", itemId: "document:tasks" } });
    expect(todos.find((t) => t.kind === "buy")).toMatchObject({ title: "살 부품 보기 1종", go: { kind: "item", itemId: "document:bom" } });
    // 달그락이 맡은 카드(w)는 사람의 할 일이 아니다
    expect(todos.some((t) => t.cardId === "w")).toBe(false);
  });
  it("할 일이 없으면 빈 목록이다", () => {
    expect(myTodos(project())).toEqual([]);
  });
  it("파일은 내가 보고 하는 것 · 설계 · 만든 파일 · 기록으로 묶인다", () => {
    const groups = groupItems([{ kind: "record" }, { kind: "circuit" }, { kind: "bom" }, { kind: "file" }, { kind: "tasks" }, { kind: "scope" }]);
    expect(groups.map((g) => [g.group, g.items.map((i) => i.kind)])).toEqual([["mine", ["bom", "tasks"]], ["design", ["circuit", "scope"]], ["made", ["file"]], ["log", ["record"]]]);
  });
});

describe("프로젝트 없이 시작한 대화의 답", () => {
  it("그 턴이 만든 프로젝트에 답이 남는다(요약 한 줄 자리를 실제 답으로 바꾼다)", async () => {
    const { looseCreatedIn, noteLooseCreated, putTurnAnswer } = await import("../apps/web/lib/helper-relay");
    resetHelperRelay();
    const job = openServerJob({ userId: "u9", projectId: null, channel: "main", text: "키링을 만들고 싶어요" });
    expect(looseCreatedIn(job)).toBeNull();
    noteLooseCreated("u9", "new-project");
    expect(looseCreatedIn(job)).toBe("new-project");
    const made = [{ role: "user", text: "키링을 만들고 싶어요" }, { role: "assistant", text: "먼저 여쭤봤어요." }];
    putTurnAnswer(made, { role: "assistant", text: "1) 화면은 무엇으로 할까요? 2) 밖에서는 어떻게 연결하나요?" }, true);
    expect(made.map((m) => m.text)).toEqual(["키링을 만들고 싶어요", "1) 화면은 무엇으로 할까요? 2) 밖에서는 어떻게 연결하나요?"]);
    // 이미 있던 프로젝트의 대화에는 그냥 덧붙인다
    const old = [{ role: "user", text: "가" }, { role: "assistant", text: "나" }];
    putTurnAnswer(old, { role: "assistant", text: "다" }, false);
    expect(old).toHaveLength(3);
    // 프로젝트가 있는 턴은 해당 없음
    expect(looseCreatedIn(openServerJob({ userId: "u9", projectId: "p", channel: "main", text: "x" }))).toBeNull();
    resetHelperRelay();
  });
});

describe("붙이는 것의 한도", () => {
  it("장수가 아니라 합계 크기로 막는다: 사진 20장·PDF 5개까지 받고, 합쳐서 너무 크면 알린다", async () => {
    const { attachTotalProblem, MAX_ATTACH_TOTAL_CHARS, MAX_DOCS } = await import("../apps/web/lib/attach-rules");
    const { MAX_PHOTOS } = await import("../apps/web/lib/photo-rules");
    expect([MAX_PHOTOS, MAX_DOCS]).toEqual([20, 5]);
    expect(attachTotalProblem([{ dataUrl: "a".repeat(1000) }])).toBe("");
    expect(attachTotalProblem([{ dataUrl: "a".repeat(MAX_ATTACH_TOTAL_CHARS) }, { dataUrl: "a" }])).toContain("나눠서 보내 주세요");
  });
});

describe("대장이 일하는 중인지", () => {
  it("진행 표시에 남은 단계가 있어도, 그 뒤에 대장의 답이 기록됐으면 기다리는 중이다", async () => {
    const { liveRooms, liveStatusWorking } = await import("../apps/web/lib/live-rooms");
    const at = Date.parse("2026-12-12T10:00:00Z");
    const liveStatus = { title: "회로 설계", plan: [{ label: "부품 고르기", status: "done" as const }, { label: "배선", status: "doing" as const }], updatedAt: new Date(at).toISOString() };
    const said = (ms: number, channel = "main", role = "assistant") => ({ id: "m", role, channel, text: "어느 쪽으로 할까요?", createdAt: new Date(at + ms).toISOString() });
    const working = { id: "p", liveStatus, messages: [said(-5000)] } as never;
    expect(liveStatusWorking(working, at + 30_000)).toBe(true);
    expect(liveRooms(working, { now: at + 30_000 })).toEqual(["chief"]);
    const waiting = { id: "p", liveStatus, messages: [said(10_000)] } as never;
    expect(liveStatusWorking(waiting, at + 30_000)).toBe(false);
    expect(liveRooms(waiting, { now: at + 30_000 })).toEqual([]);
    // 다른 대장간의 답이나 사람의 말은 대장의 턴이 끝났다는 뜻이 아니다
    expect(liveStatusWorking({ id: "p", liveStatus, messages: [said(10_000, "sw"), said(10_000, "main", "user")] } as never, at + 30_000)).toBe(true);
    // 실제로 답하고 있는 턴이 있으면 그대로 일하는 중이다
    expect(liveRooms(waiting, { now: at + 30_000, active: [{ projectId: "p", channel: "main" }] })).toEqual(["chief"]);
  });
});

describe("대장간의 안내", () => {
  const card = (id: string, owner: string, turn: string, extra: Record<string, unknown> = {}) => ({ id, title: `${id} 일`, detail: "", owner, turn, dependsOn: [], order: Number(id.replace(/\D/g, "")) || 0, createdAt: "2026-12-01T00:00:00Z", updatedAt: "2026-12-01T00:00:00Z", history: [], ...extra });
  const projectWith = (cards: unknown[], deliveries: unknown[] = []) => ({ id: "p", name: "키링", idea: "", oneLiner: "", messages: [], ownerId: "u", board: { cards, real: { now: null, availability: null, deliveries, events: [] } } }) as never;

  it("자기소개와, 이 달그락이 묻는 것만 올리고 맡은 일은 접어 둔다", async () => {
    const { roomGuide } = await import("../apps/web/lib/room-guide");
    const p = projectWith([card("c1", "hw", "person", { ask: "전지는 몇 시간 가야 하나요?" }), card("c2", "hw", "agent"), card("c3", "sw", "agent"), card("c4", "sw", "person", { ask: "화면은 휴대폰인가요?", dependsOn: ["c3"] })]);
    const hw = roomGuide(p, "hw", { items: [] });
    expect(hw.intro.who).toContain("전자회로 달그락");
    expect(hw.intro.does).toContain("‘c1 일’, ‘c2 일’");
    expect(hw.intro.now).toContain("여쭤볼 것이 1개");
    expect(hw.asks).toEqual(["c1"]);
    expect(hw.assigned.map((c) => [c.cardId, c.startable])).toEqual([["c2", true]]);
    expect(hw.next).toBeNull();
    // 앞 카드가 안 끝난 카드의 질문은 아직 묻지 않는다
    expect(hw.elsewhere).toEqual([]);
    // 대장 방에서는 다른 달그락이 묻는 것을 달그락별로 보여 주고, 거기로 넘겨준다
    const chief = roomGuide(p, "main", { items: [] });
    expect(chief.room).toBe("chief");
    expect(chief.elsewhere).toEqual([{ room: "hw", count: 1, title: "c1 일", ask: "전지는 몇 시간 가야 하나요?" }]);
    expect(chief.next?.room).toBe("hw");
    expect(chief.intro.now).toContain("전자회로 달그락에게 가시면 돼요");
  });

  it("대장과 이야기가 진행 중이면 다른 대장간으로 넘기지 않고, 정리된 뒤에 가서 무엇을 하는지와 함께 넘긴다", async () => {
    const { roomGuide } = await import("../apps/web/lib/room-guide");
    const cards = [card("c2", "sw", "agent", { detail: "보드와 앱이 주고받는 데이터를 정해요." })];
    const say = (role: string, text: string, channel = "main") => ({ id: text, role, channel, text, createdAt: "2026-12-01T00:00:00Z" });
    const withTalk = (messages: unknown[]) => ({ ...(projectWith(cards) as object), messages }) as never;
    // 대장이 묻고 있다 → 넘기지 않는다
    const asking = roomGuide(withTalk([say("user", "키링 만들래요"), say("assistant", "몸통은 어느 쪽이 좋으세요?\n- ① 조\n- ② 달그락")]), "main", { items: [] });
    expect([asking.talking, asking.next, asking.meanwhile]).toEqual([true, null, []]);
    expect(asking.intro.now).toContain("이야기하는 중");
    // 내 말에 아직 답이 없다 → 넘기지 않는다
    expect(roomGuide(withTalk([say("assistant", "정리했어요."), say("user", "하나 더 있어요")]), "main", { items: [] }).next).toBeNull();
    // 대장의 말이 정리로 끝났다 → 넘기고, 가서 하게 되는 일을 알려 준다
    const done = roomGuide(withTalk([say("user", "①로 가요"), say("assistant", "①로 정했고 일을 나눴어요. 소프트웨어 달그락이 데이터 약속부터 시작해요.")]), "main", { items: [] });
    expect(done.talking).toBe(false);
    expect(done.next).toMatchObject({ room: "sw", title: "c2 일", detail: "보드와 앱이 주고받는 데이터를 정해요." });
    // 다른 대장간에서 한 말은 대장과의 이야기로 치지 않는다
    expect(roomGuide(withTalk([say("assistant", "정리했어요."), say("user", "질문 있어요", "sw")]), "main", { items: [] }).talking).toBe(false);
  });

  it("주문한 부품을 기다리는 동안 먼저 시작할 수 있는 일을 알려 준다", async () => {
    const { roomGuide, startText } = await import("../apps/web/lib/room-guide");
    const cards = [card("c1", "hw", "agent", { dependsOn: ["c9"] }), card("c2", "sw", "agent"), card("c9", "hw", "waiting", { waiting: { what: "부품 도착", kind: "delivery", expectedAt: "2026-12-14" } })];
    const none = roomGuide(projectWith([card("c2", "sw", "agent")]), "main", { items: [] });
    expect(none.meanwhile).toEqual([]);
    expect(none.next?.room).toBe("sw");
    const waiting = roomGuide(projectWith(cards), "main", { items: [] });
    expect(waiting.waitingFor).toEqual([{ label: "부품 도착", expectedAt: "2026-12-14" }]);
    // 부품을 기다려야 하는 회로 일(c1)은 빼고, 지금 되는 SW 일만 권한다
    expect(waiting.meanwhile.map((c) => [c.cardId, c.room])).toEqual([["c2", "sw"]]);
    const ordered = roomGuide(projectWith([card("c2", "sw", "agent")], [{ label: "ESP32 보드", status: "ordered", expectedAt: "2026-12-14", updatedAt: "2026-12-12T00:00:00Z" }]), "sw", { items: [] });
    expect(ordered.waitingFor[0].label).toBe("ESP32 보드");
    expect(ordered.meanwhile.map((c) => c.cardId)).toEqual(["c2"]);
    expect(ordered.intro.now).toContain("제가 일할 차례예요");
    expect(startText("대시보드")).toBe("‘대시보드’ 작업을 시작해 주세요.");
  });
});
