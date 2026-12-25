// 되묻지 않기: 사람이 알려 준 것·정한 것·맡긴 것의 기록과, 그 기록으로 질문 카드를 막고 닫는 일.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, SERVER_INSTRUCTIONS } from "../apps/web/lib/mcp-tools";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { userSessionValue } from "../apps/web/lib/session";
import { POST as boardPost } from "../apps/web/app/api/projects/[id]/board/route";
import { ASK_MAX, AUTO_OPTION, aboutSame, addKnown, askGuard, closeAnswered, knownDigest, knownNote, nearlySame, notePersonText, readPersonText, withAutoOption, type KnownEntry } from "../apps/web/lib/known";
import { emptyBoard, moveCard, upsertCards, type Board } from "../apps/web/lib/board";
import { rulesText, volatileNote } from "../apps/web/lib/web-ai/prompt";
import type { LocalProject } from "../apps/web/lib/project-types";
import { analyzeAndStart } from "./build-gate";

let folder = "";
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-known-test-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-known-0123456789abcdef");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

const NOW = "2026-12-25T03:00:00.000Z";
let n = 0;
const id = () => `k${(n += 1)}`;
const board = (cards: Array<{ id: string; title: string; ask?: string }>): Board => {
  let b = upsertCards(emptyBoard(), cards.map((c) => ({ id: c.id, title: c.title, detail: "d", owner: "chief" as const })), ["chief"], "chief", NOW);
  for (const c of cards) if (c.ask) b = moveCard(b, c.id, { turn: "person", ask: c.ask }, "chief", NOW);
  return b;
};

describe("사람의 말에서 읽기", () => {
  it("'어림으로', '알아서 정해 주세요', '그냥 진행'을 맡긴 것으로 읽는다", () => {
    expect(readPersonText("치수는 지금은 어림으로 해 주세요")).toEqual([expect.objectContaining({ kind: "assume", scope: "measure" })]);
    expect(readPersonText("색은 알아서 정해 주세요")).toEqual([expect.objectContaining({ kind: "assume", scope: "choice" })]);
    expect(readPersonText("묻지 말고 그냥 진행해 주세요")).toEqual([expect.objectContaining({ kind: "assume", scope: "all" })]);
    expect(readPersonText("대충 잡고 추천대로 가요").map((e) => e.scope).sort()).toEqual(["choice", "measure"]);
  });
  it("하지 말라는 말은 맡긴 것으로 읽지 않고, 평범한 말에서는 아무것도 읽지 않는다", () => {
    expect(readPersonText("어림으로 하지 말고 제가 잴게요")).toEqual([]);
    expect(readPersonText("버튼을 누르면 불이 켜지면 좋겠어요")).toEqual([]);
  });
  it("링크를 알려 준 것으로 읽고, 말의 원문은 남기지 않는다", () => {
    const got = readPersonText("핀은 여기서 확인해 주세요 https://wiki.example.com/board/pinout?x=1 제 이름은 홍길동이에요");
    expect(got).toEqual([expect.objectContaining({ kind: "told", text: "https://wiki.example.com/board/pinout?x=1", via: "link" })]);
    expect(JSON.stringify(got)).not.toContain("홍길동");
    // 맡긴 말도 정해 둔 문장으로만 적는다
    expect(JSON.stringify(readPersonText("비밀인데 대충 해 주세요"))).not.toContain("비밀");
  });
});

describe("같은 이야기인지", () => {
  it("주제의 낱말이 물음에 들어 있으면 같은 이야기다", () => {
    expect(aboutSame("LED 색 표현", "LED의 색을 어떻게 표현할지 골라 주세요")).toBe(true);
    expect(aboutSame("로드셀 핀 배치", "버튼은 몇 개가 좋을까요?")).toBe(false);
    expect(aboutSame("전원", "전원")).toBe(false); // 한 낱말짜리 짧은 주제로는 막지 않는다
  });
  it("거의 같은 물음을 알아본다", () => {
    expect(nearlySame("뚜껑 안쪽 폭을 캘리퍼스로 재서 mm로 알려주세요", "뚜껑 안쪽 폭을 캘리퍼스로 재서 알려 주세요")).toBe(true);
    expect(nearlySame("뚜껑 안쪽 폭을 재서 알려주세요", "보드에 불이 들어오는지 봐 주세요")).toBe(false);
  });
});

describe("기록", () => {
  it("같은 주제는 새 것으로 바꾸고, 넓게 맡긴 것은 범위마다 하나만 둔다", () => {
    let list: KnownEntry[] = [];
    list = addKnown(list, { kind: "decided", topic: "LED 색 표현", text: "하늘 사진의 평균 색" }, id(), NOW);
    list = addKnown(list, { kind: "decided", topic: "LED 색 표현", text: "위아래 두 색 그라데이션" }, id(), NOW);
    list = addKnown(list, { kind: "assume", scope: "measure", topic: "치수", text: "어림으로" }, id(), NOW);
    list = addKnown(list, { kind: "assume", scope: "measure", topic: "치수", text: "어림으로 해요" }, id(), NOW);
    expect(list.map((e) => e.text)).toEqual(["위아래 두 색 그라데이션", "어림으로 해요"]);
  });
  it("get_project용 요약은 맡긴 것·정한 것·알려 준 것을 나누고, 카드의 답과 참고 링크도 함께 보여 준다", () => {
    let b = board([{ id: "c1", title: "뚜껑 폭", ask: "뚜껑 안쪽 폭을 재서 알려주세요" }]);
    b = { ...b, cards: b.cards.map((c) => ({ ...c, turn: "agent" as const, answer: { at: NOW, note: "42mm" } })) };
    const project = { known: addKnown([], { kind: "assume", scope: "measure", topic: "치수", text: "치수와 값은 재지 않고 어림으로 진행해요" }, id(), NOW), board: b, references: [{ id: "r1", url: "https://example.com/a", title: "원작" }] } as unknown as LocalProject;
    const d = knownDigest(project);
    expect(d.assume).toEqual([expect.objectContaining({ scope: "measure", text: "치수와 값은 재지 않고 어림으로 진행해요" })]);
    expect(d.told).toEqual(expect.arrayContaining(["뚜껑 폭: 42mm", "참고 링크 원작: https://example.com/a"]));
    const note = knownNote(project);
    expect(note).toContain("다시 묻지 않는다");
    expect(note).toContain("맡김: 치수와 값은 재지 않고 어림으로 진행해요");
    expect(knownNote({} as LocalProject)).toBe("");
  });
});

describe("질문 카드의 문지기", () => {
  const base = (known: KnownEntry[], b = board([{ id: "c1", title: "LED" }])) => ({ known, board: b }) as unknown as LocalProject;
  it("이미 기록에 있는 것을 묻는 카드는 거절하고 기록의 값을 알려 준다", () => {
    const p = base(addKnown([], { kind: "decided", topic: "LED 색 표현", text: "하늘 사진의 위아래 두 색" }, id(), NOW));
    const no = askGuard(p, { cardId: "c1", ask: "LED 색을 어떻게 표현할지 골라 주세요" });
    expect(no).toContain("이미 기록에 있어요");
    expect(no).toContain("하늘 사진의 위아래 두 색");
    // 다른 것을 묻는 것은 지나간다. 다른 점을 적으면 겹쳐도 지나간다.
    expect(askGuard(p, { cardId: "c1", ask: "버튼은 몇 개가 좋을까요?" })).toBeNull();
    expect(askGuard(p, { cardId: "c1", ask: "LED 색을 어떻게 표현할지 골라 주세요", reaskReason: "밤 사진일 때의 색은 정하지 않았어요" })).toBeNull();
  });
  it("사람이 준 링크가 있는데 링크나 핀 배치를 다시 달라고 하면 거절한다", () => {
    const p = { board: board([{ id: "c1", title: "핀" }]) } as unknown as LocalProject;
    notePersonText(p, "핀은 https://wiki.example.com/board 여기 있어요", id, NOW);
    expect(askGuard(p, { cardId: "c1", ask: "보드의 핀 배치 링크를 알려 주세요" })).toContain("https://wiki.example.com/board");
    expect(askGuard(p, { cardId: "c1", ask: "데이터시트 주소를 보내 주실 수 있나요?" })).toContain("다시 달라고 하지 않아요");
  });
  it("어림으로 하라고 맡겼으면 재 달라는 카드를 거절한다. 제안(갈림길)은 막지 않는다", () => {
    const p = base(addKnown([], { kind: "assume", scope: "measure", topic: "치수", text: "치수와 값은 재지 않고 어림으로 진행해요" }, id(), NOW));
    expect(askGuard(p, { cardId: "c1", ask: "보드의 짧은 쪽 길이를 캘리퍼스로 재서 mm로 알려주세요" })).toContain("사람이 맡겼어요");
    expect(askGuard(p, { cardId: "c1", ask: "보드 크기", prompt: { kind: "request", fields: [{ id: "w", label: "폭", kind: "number", unit: "mm" }] } })).toContain("어림값");
    // 치수만 맡겼으니 뜻을 묻는 질문은 된다
    expect(askGuard(p, { cardId: "c1", ask: "눈이 앞을 볼까요 위를 볼까요?", prompt: { kind: "question", options: [{ id: "a", label: "앞" }, { id: "b", label: "위" }] } })).toBeNull();
    expect(askGuard(p, { cardId: "c1", ask: "배송이 밀렸어요. 어떻게 할까요?", prompt: { kind: "proposal", options: [{ id: "a", label: "기다린다", effect: "+4일" }, { id: "b", label: "바꾼다", effect: "+3,000원" }] } })).toBeNull();
    const all = base(addKnown([], { kind: "assume", scope: "all", topic: "진행", text: "묻지 않고 진행해요" }, id(), NOW));
    expect(askGuard(all, { cardId: "c1", ask: "눈이 앞을 볼까요 위를 볼까요?", prompt: { kind: "question", options: [{ id: "a", label: "앞" }, { id: "b", label: "위" }] } })).toContain("사람이 맡겼어요");
  });
  it("답을 받은 카드에서 같은 것을 다시 묻거나, 다른 카드가 이미 묻고 있는 것을 또 물으면 거절한다", () => {
    let b = board([{ id: "c1", title: "뚜껑", ask: "뚜껑 안쪽 폭을 캘리퍼스로 재서 mm로 알려주세요" }, { id: "c2", title: "몸통" }]);
    expect(askGuard({ board: b } as LocalProject, { cardId: "c2", ask: "뚜껑 안쪽 폭을 캘리퍼스로 재서 mm로 알려 주세요" })).toContain("이미 묻고 있어요");
    b = { ...b, cards: b.cards.map((c) => c.id === "c1" ? { ...c, turn: "agent" as const, answer: { at: NOW, note: "42" } } : c) };
    const no = askGuard({ board: b } as LocalProject, { cardId: "c1", ask: "뚜껑 안쪽 폭을 캘리퍼스로 재서 mm로 알려주세요" });
    expect(no).toMatch(/이미 (물었고|기록에)/);
  });
  it("열린 질문이 셋이면 더 열지 않고, 요청 한 번의 칸은 셋까지다", () => {
    const b = board([1, 2, 3].map((i) => ({ id: `q${i}`, title: `질문 ${i}`, ask: `${["가", "나", "다"][i - 1]} 쪽을 골라 주세요` })).concat([{ id: "c9", title: "새 카드" } as never]));
    expect(askGuard({ board: b } as LocalProject, { cardId: "c9", ask: "손잡이 모양을 골라 주세요" })).toContain("한 번에 3개까지만");
    // 손으로 하는 일을 맡기는 카드는 질문으로 세지 않는다
    const work = board([1, 2, 3].map((i) => ({ id: `w${i}`, title: `조립 ${i}`, ask: `${i}단계를 따라 조립하고 다 됐으면 눌러 주세요` })).concat([{ id: "c9", title: "새 카드" } as never]));
    expect(askGuard({ board: work } as LocalProject, { cardId: "c9", ask: "손잡이 모양을 골라 주세요" })).toBeNull();
    const fields = [1, 2, 3, 4].map((i) => ({ id: `f${i}`, label: `칸 ${i}`, kind: "text" as const }));
    expect(askGuard({ board: board([{ id: "c1", title: "t" }]) } as LocalProject, { cardId: "c1", ask: "알려 주세요", prompt: { kind: "request", fields } })).toContain("칸은 3개까지");
  });
  it("질문에는 '알아서 정해 주세요' 보기가 붙는다(이미 있으면 붙이지 않는다)", () => {
    const q = withAutoOption({ kind: "question", options: [{ id: "a", label: "앞" }, { id: "b", label: "위" }] })!;
    expect(q.kind === "question" && q.options.at(-1)).toEqual(AUTO_OPTION);
    const had = withAutoOption({ kind: "question", options: [{ id: "a", label: "앞" }, { id: "x", label: "잘 모르겠어요" }] })!;
    expect(had.kind === "question" && had.options).toHaveLength(2);
    expect(withAutoOption({ kind: "request", fields: [{ id: "w", label: "폭", kind: "number" }] })!.kind).toBe("request");
  });
});

describe("뒤에 생긴 기록으로 질문 닫기", () => {
  it("맡긴 범위의 질문과, 기록으로 답이 된 질문을 달그락 차례로 돌려놓는다. 제안과 손으로 하는 일은 그대로 둔다", () => {
    let b = board([
      { id: "m", title: "보드 치수", ask: "보드의 짧은 쪽 길이를 재서 mm로 알려주세요" },
      { id: "q", title: "LED 색", ask: "LED 색 표현을 어떻게 할지 골라 주세요" },
      { id: "w", title: "납땜", ask: "3단계를 따라 납땜하고 다 됐으면 눌러 주세요" },
      { id: "p", title: "배송" }
    ]);
    b = moveCard(b, "p", { turn: "person", ask: "배송이 밀렸어요. 길을 골라 주세요", prompt: { kind: "proposal", options: [{ id: "a", label: "기다린다", effect: "+4일" }, { id: "b", label: "바꾼다", effect: "+3,000원" }] } }, "chief", NOW);
    const measure = closeAnswered(b, addKnown([], { kind: "assume", scope: "measure", topic: "치수", text: "치수와 값은 재지 않고 어림으로 진행해요" }, id(), NOW), NOW);
    expect(measure.closed).toEqual(["보드 치수"]);
    const m = measure.board.cards.find((c) => c.id === "m")!;
    expect(m.turn).toBe("agent");
    expect(m.answer).toMatchObject({ auto: true, note: expect.stringContaining("맡기셨어요") });
    const decided = closeAnswered(measure.board, addKnown([], { kind: "decided", topic: "LED 색 표현", text: "위아래 두 색" }, id(), NOW), NOW);
    expect(decided.closed).toEqual(["LED 색"]);
    expect(decided.board.cards.filter((c) => c.turn === "person").map((c) => c.id)).toEqual(["w", "p"]);
  });
});

describe("도구와 화면에서", () => {
  async function setup(name: string) {
    const { user, token } = await createUser(name, false);
    const context = { user, dashboardUrl: "https://forge.example/" };
    const vault = vaultFor(token, user.id);
    const call = (tool: string, args: Record<string, unknown>) => withVault(vault, () => callTool(tool, args, context));
    const read = async (pid: string) => (await withVault(vault, () => getProject(pid)))!;
    const edit = (pid: string, fn: (p: LocalProject) => void) => withVault(vault, () => mutateProject(pid, fn));
    const pid = ((await call("create_project", { idea: "하늘 사진의 색을 LED로 보여 주는 라이터 모양 무드등", plan: { projectName: "스카이라이터", oneLiner: "하늘색 무드등", reply: "좋아요", slotUpdates: [], tasks: [] } })).structuredContent as { id: string }).id;
    await analyzeAndStart(token, pid, call);
    return { token, call, read, edit, pid };
  }
  const text = (r: { content: Array<{ text: string }> }) => r.content[0].text;

  it("record_known으로 적은 것이 get_project의 앞머리에 나오고, 겹치는 질문 카드는 거절된다", async () => {
    const s = await setup("되묻지 않기");
    const cardId = (await s.read(s.pid)).board!.cards[0].id;
    const saved = await s.call("record_known", { projectId: s.pid, items: [{ kind: "decided", topic: "LED 색 표현", text: "하늘 사진의 위아래 두 색" }, { kind: "assume", scope: "measure", topic: "치수", text: "치수는 어림으로 진행해요" }] });
    expect(saved.isError).toBeFalsy();
    // 저장 결과(줄인 모양)에도 맡긴 것은 늘 있다
    expect((saved.structuredContent as any).assume).toEqual(["치수는 어림으로 진행해요"]);
    const got = (await s.call("get_project", { projectId: s.pid })).structuredContent as any;
    expect(Object.keys(got).indexOf("known")).toBeLessThan(8);
    expect(got.known.decided).toContain("LED 색 표현: 하늘 사진의 위아래 두 색");
    expect(got.known.assume[0]).toMatchObject({ scope: "measure" });

    const dup = await s.call("update_work_card", { projectId: s.pid, cardId, by: "chief", turn: "person", ask: "LED 색을 어떻게 표현할지 골라 주세요" });
    expect(dup.isError).toBe(true);
    expect(text(dup)).toContain("이미 기록에 있어요");
    const measure = await s.call("update_work_card", { projectId: s.pid, cardId, by: "chief", turn: "person", ask: "보드의 짧은 쪽 길이를 캘리퍼스로 재서 mm로 알려주세요" });
    expect(measure.isError).toBe(true);
    expect(text(measure)).toContain("사람이 맡겼어요");
    expect((await s.read(s.pid)).board!.cards.find((c) => c.id === cardId)!.turn).toBe("agent");

    // 길게 쓴 부탁은 받지 않는다
    const long = await s.call("update_work_card", { projectId: s.pid, cardId, by: "chief", turn: "person", ask: "가".repeat(ASK_MAX + 1) });
    expect(long.isError).toBe(true);
    expect(text(long)).toContain(`${ASK_MAX}자 이내`);

    // 새 질문은 되고, '알아서 정해 주세요'가 붙는다
    const ok = await s.call("update_work_card", { projectId: s.pid, cardId, by: "chief", turn: "person", ask: "버튼을 어디에 둘까요?", prompt: { kind: "question", options: [{ id: "top", label: "위" }, { id: "side", label: "옆" }] } });
    expect(ok.isError).toBeFalsy();
    const card = (await s.read(s.pid)).board!.cards.find((c) => c.id === cardId)!;
    expect(card.prompt?.kind === "question" && card.prompt.options.map((o) => o.id)).toEqual(["top", "side", "auto"]);

    // 기록을 지우면 다시 물을 수 있다
    const ids = Object.keys(got.known.ids);
    expect((await s.call("record_known", { projectId: s.pid, forget: ids })).isError).toBeFalsy();
    expect(((await s.call("get_project", { projectId: s.pid })).structuredContent as any).known.decided).toEqual([]);
  });

  it("사람이 '알아서 정해 주세요'를 고르면 맡긴 것으로 남고, 기록이 생기면 열린 질문이 닫힌다", async () => {
    const s = await setup("맡기기");
    const cards = (await s.read(s.pid)).board!.cards;
    await s.call("update_work_card", { projectId: s.pid, cardId: cards[0].id, by: "chief", turn: "person", ask: "버튼을 어디에 둘까요?", prompt: { kind: "question", options: [{ id: "top", label: "위" }, { id: "side", label: "옆" }] } });
    const res = await boardPost(new NextRequest(`http://localhost:3000/api/projects/${s.pid}/board`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(s.token) }, body: JSON.stringify({ action: "answer", cardId: cards[0].id, choice: "auto" }) }), { params: Promise.resolve({ id: s.pid }) });
    expect(res.status).toBe(200);
    const after = await s.read(s.pid);
    expect(after.known).toEqual([expect.objectContaining({ kind: "assume", scope: "choice", topic: cards[0].title, via: "card" })]);

    // 열린 질문 → 사람의 말로 답이 되면 닫힌다
    await s.call("update_work_card", { projectId: s.pid, cardId: cards[1].id, by: "chief", turn: "person", ask: "몸체의 높이를 자로 재서 mm로 알려주세요" });
    await s.edit(s.pid, (p) => { notePersonText(p, "지금은 어림으로 해 주세요", () => `auto-${Math.random()}`, NOW); });
    const closed = (await s.read(s.pid)).board!.cards.find((c) => c.id === cards[1].id)!;
    expect(closed.turn).toBe("agent");
    expect(closed.answer?.auto).toBe(true);
    // 도구로 적어도 닫히고, 닫은 카드를 알려 준다
    await s.call("update_work_card", { projectId: s.pid, cardId: cards[2].id, by: "chief", turn: "person", ask: "LED 색 표현을 어떻게 할지 골라 주세요" });
    const rec = await s.call("record_known", { projectId: s.pid, items: [{ kind: "decided", topic: "LED 색 표현", text: "위아래 두 색" }] });
    expect(text(rec)).toContain("답이 된 질문 1개를 닫았어요");
  });

  it("지침에 되묻지 않기 규칙이 있고, 웹 안의 AI는 매 턴 기록을 받는다", () => {
    for (const phrase of ["다시 묻지 않", "한 주제는 한 번", "알아서 정해 주세요", "바뀐 것만"]) expect(SERVER_INSTRUCTIONS, phrase).toContain(phrase);
    expect(rulesText()).toContain("다시 묻지 않");
    const note = volatileNote({ projectId: "p", projectName: "n", channel: "main", mode: "work", known: "# 사람이 이미 알려 준 것·정한 것·맡긴 것 (다시 묻지 않는다)\n- 맡김: 어림으로" });
    expect(note).toContain("맡김: 어림으로");
  });
});
