import { beforeEach, describe, expect, it } from "vitest";
import { talkedHistory, laneFields } from "../apps/web/lib/crew";
import { crewMessages, openAsks } from "../apps/web/lib/crew-rooms";
import { crewText } from "../apps/web/lib/crew-say";
import { emptyBoard } from "../apps/web/lib/board";
import { claimJob, enqueueJob, openTurns, pushJobEvent, resetHelperRelay, sayToRoom, takeSays, touchHelper, turnsInFlight, withSays } from "../apps/web/lib/helper-relay";
import { chatRows } from "../apps/web/lib/jo";
import type { ChatMessage, LocalProject } from "../apps/web/lib/project-types";

const U = "u", P = "p", D = "device-1";
const on = (say = true) => touchHelper(U, { version: "0.8.0", lanes: 2 } as Parameters<typeof touchHelper>[1], { id: D, startedAt: 1, lanes: true, say });
const card = (channel: string) => enqueueJob({ userId: U, projectId: P, channel, text: `${channel} 일`, background: true, card: { id: channel, title: channel } });
const tell = (id: string, channel = "hw") => sayToRoom({ userId: U, projectId: P, channel, id, said: `말 ${id}`, text: `말 ${id}` });
const claim = () => claimJob(U, 0, D, 2);
beforeEach(() => resetHelperRelay());

describe("하위 달그락에게 직접 하는 말", () => {
  it("일하는 중이면 하던 일에 끼워 넣는다. 읽었다고 하면 다시 보내지 않고 새 턴도 없다", async () => {
    on(); const job = card("hw"); await claim(); expect(tell("a")).toMatchObject({ jobId: job.id, read: "now" });
    expect(takeSays(U, D)).toEqual([{ jobId: job.id, id: "a", text: "[사용자가 직접 한 말]\n말 a", images: [] }]); expect(takeSays(U, D)).toEqual([]); expect(takeSays(U, "다른 기기")).toEqual([]);
    pushJobEvent(job.id, U, { type: "heard", id: "a" }); pushJobEvent(job.id, U, { type: "done", text: "끝" }); expect(turnsInFlight(U)).toEqual([]);
  });
  it("읽지 못하고 끝난 말과, 도중에 받지 못하는 옛 연결 앱의 말은 다음 턴 하나로 이어진다", async () => {
    on(false); const job = card("hw"); await claim(); expect(tell("a").read).toBe("after"); tell("b"); expect(takeSays(U, D)).toEqual([]);
    pushJobEvent(job.id, U, { type: "done", text: "끝" }); const next = await claim(); expect(next).toMatchObject({ channel: "hw", text: "말 a\n\n말 b", talk: { ids: ["a", "b"], title: "말 a" } }); expect(laneFields({} as LocalProject, next!, [])).toEqual({ direct: true });
  });
  it("쉬고 있으면 바로 시작하고, 다른 일 둘이 돌고 있어도 기다리지 않는다. 사람과 대장의 자리도 뺏지 않는다", async () => {
    on(); card("hw"); card("me"); await claim(); await claim(); expect(tell("a", "id").read).toBe("new"); const talk = await claim(); expect(talk?.channel).toBe("id");
    enqueueJob({ userId: U, projectId: P, channel: "main", text: "대장님" }); expect((await claim())?.channel).toBe("main"); expect(openTurns(U).behind.find((b) => b.room === "id")).toMatchObject({ title: "말 a" }); expect(openTurns(U).turns).toHaveLength(1);
  });
  it("기다리는 인사를 바로 깨운다", async () => {
    on(); card("hw"); await claim(); const from = Date.now(), waiting = claimJob(U, 5000, D, 2); tell("a"); expect(await waiting).toBeNull(); expect(Date.now() - from).toBeLessThan(1000); expect(takeSays(U, D)).toHaveLength(1);
  });
  it("줄에 서 있는 일에 한 말은 그 일을 건넬 때 함께 준다", () => {
    on(); const job = card("hw"); expect(tell("a").jobId).toBe(job.id); expect(withSays(job)).toMatchObject({ text: "hw 일\n\n[사용자가 직접 한 말]\n말 a", ids: ["a"] });
  });
  it("연결 앱이 꺼져 있으면 까닭을 말한다", () => { expect(() => tell("a")).toThrow(/꺼져 있어요/); });
  it("대화: 그 채팅에만 보이고, 하던 일의 답까지 알고 답한다", () => {
    const m = (x: Partial<ChatMessage>) => ({ id: "x", role: "user", text: "t", createdAt: "2026-12-28T00:00:00Z", ...x }) as ChatMessage;
    const messages = [m({ id: "o", channel: "hw", auto: true, behind: "j" }), m({ id: "a", channel: "hw", auto: true, direct: true, behind: "j" }), m({ id: "r", role: "assistant", agent: "hw", channel: "hw", behind: "j", outcome: "끝" }), m({ id: "z", role: "assistant", agent: "hw", channel: "hw", behind: "k", outcome: "답함", direct: true })];
    expect(crewMessages({ messages }, "hw").map((x) => x.id)).toEqual(["o", "a", "r", "z"]); expect(chatRows(messages)).toHaveLength(1);
    expect(talkedHistory(messages.slice(0, 3), { channel: "hw", text: "t", background: true, talk: { ids: ["a"], title: "t" } }, 24).map((x) => x.id)).toEqual(["o", "r"]);
  });
  it("그 달그락이 물어 둔 것만 그 채팅에 보이고, 답할 때 어느 카드인지 함께 간다", () => {
    const card = (id: string, owner: string, turn: string, ask = "") => ({ id, title: id, owner, turn, ask, detail: "", dependsOn: [], order: 1, createdAt: "2026-12-28T00:00:00Z", updatedAt: "2026-12-28T00:00:00Z", history: [] });
    const project = { messages: [], board: { ...emptyBoard(), cards: [card("pin", "hw", "person", "어느 핀을 쓸까요?"), card("lid", "me", "person", "뚜껑은 어떻게 닫을까요?"), card("fw", "hw", "agent")] } } as unknown as LocalProject;
    expect(openAsks(project, "hw")).toEqual([{ id: "pin", title: "pin", ask: "어느 핀을 쓸까요?" }]); expect(crewText(project, "hw", "D3이요")).toMatch(/^D3이요[\s\S]*cardId: pin\) 어느 핀을 쓸까요\?/); expect(crewText(project, "sw", "안녕")).toBe("안녕");
  });
});
