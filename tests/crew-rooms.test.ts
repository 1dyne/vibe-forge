import { describe, expect, it } from "vitest";
import { callCards, emptyBoard } from "../apps/web/lib/board";
import { crewMessages, crewRooms } from "../apps/web/lib/crew-rooms";
import type { BehindTurn } from "../apps/web/lib/live-rooms";
import type { ChatMessage, LocalProject } from "../apps/web/lib/project-types";

// 프로젝트 아래의 하위 달그락 채팅: 달그락마다 한 줄, 상태는 있는 그대로.
const NOW = Date.parse("2026-01-02T12:00:00Z"), at = (min: number) => new Date(NOW - min * 60_000).toISOString();
const card = (id: string, owner: string, turn = "agent") => ({ id, title: `일 ${id}`, detail: "", owner, turn, dependsOn: [], order: 1, createdAt: at(1), updatedAt: at(1), history: [] });
const project = (cards: object[] = [], messages: Partial<ChatMessage>[] = []) => ({ id: "p", messages: messages.map((m, i) => ({ id: `m${i}`, createdAt: at(1), text: "말", channel: "hw", ...m })), board: { ...emptyBoard(), cards } }) as unknown as LocalProject;
const turn = (id: string, room: string, since: number | null, more: Partial<BehindTurn> = {}): BehindTurn => ({ id, projectId: "p", room, title: `일 ${id}`, cardId: id, doing: null, since, ...more });
const brief = (list: ReturnType<typeof crewRooms>) => list.map((r) => [r.agent, r.state, r.title, r.more]);

describe("하위 달그락의 채팅 줄", () => {
  it("일하는 것과 기다리는 것을 가르고, 한 달그락에 카드가 여럿이어도 한 줄이다", () => {
    const p = project([card("a", "hw"), card("b", "hw"), card("c", "sw"), card("d", "me")]); p.board = callCards(p.board!, ["a", "b", "c"]);
    expect(brief(crewRooms(p, [turn("a", "hw", NOW - 1000, { doing: "컴파일하는 중" })], { now: NOW }))).toEqual([["hw", "working", "일 a", 1], ["sw", "queued", "일 c", 0]]);
    expect(crewRooms(p, [turn("a", "hw", null)], { now: NOW })[0], "연결 앱이 아직 받지 않은 일은 작업 중이 아니다").toMatchObject({ state: "queued", jobId: "a" });
    expect(crewRooms(p, [turn("x", "me", NOW, { projectId: "other" })], { now: NOW }).some((r) => r.agent === "me"), "다른 프로젝트의 일은 섞이지 않는다").toBe(false);
  });
  it("끝난 것과 멈춘 것은 열어 둔 프로젝트에서만, 하루 동안, 달그락마다 마지막 하나만", () => {
    const p = project([], [{ role: "assistant", agent: "hw", behind: "1", outcome: "옛것 · 완료", cardTitle: "옛것", createdAt: at(50) }, { role: "assistant", agent: "hw", behind: "2", outcome: "펌웨어 · 완료", cardTitle: "펌웨어" }, { role: "assistant", agent: "sw", behind: "3", outcome: "앱 · 멈춤", cut: "여기서 멈췄어요", cardTitle: "앱" }, { role: "assistant", agent: "id", behind: "4", outcome: "색 · 완료", createdAt: at(25 * 60) }]);
    expect(brief(crewRooms(p, [], { selected: true, now: NOW }))).toEqual([["sw", "failed", "앱", 0], ["hw", "done", "펌웨어", 0]]);
    expect(crewRooms(p, [], { now: NOW })).toEqual([]);
    expect(crewRooms(p, [turn("5", "hw", NOW)], { selected: true, now: NOW }).filter((r) => r.agent === "hw"), "다시 일하면 끝난 줄은 사라진다").toHaveLength(1);
  });
  it("채팅에는 그 달그락의 말과 맡긴 말만 있다. 대장과 나눈 말은 섞이지 않는다", () => {
    const p = project([], [{ role: "user", channel: "main", text: "내 말" }, { role: "user", auto: true, behind: "1", text: "맡긴 말" }, { role: "assistant", agent: "hw", behind: "1", text: "다 썼어요" }, { role: "assistant", agent: "sw", channel: "sw", behind: "2", text: "앱 말" }, { role: "assistant", agent: "chief", channel: "main", text: "대장 말" }]);
    expect(crewMessages(p, "hw").map((m) => m.text)).toEqual(["맡긴 말", "다 썼어요"]);
  });
});
