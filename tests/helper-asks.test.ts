import { afterEach, describe, expect, it, vi } from "vitest";
import { ASK_ALIVE_MS, answerAsk, closeAsk, listAsks, openAsk, resetHelperAsks, waitAsk } from "../apps/web/lib/helper-asks";

const ask = (user = "u1", more = {}) => openAsk(user, { kind: "command", label: "rm -rf build", detail: "", always: true, projectId: null, projectName: "", ...more });
afterEach(() => { vi.useRealTimers(); resetHelperAsks(); });

describe("화면에서 허락하기", () => {
  it("기다리던 연결 앱이 누른 답을 바로 받고, 답은 한 번뿐이다", async () => {
    const a = ask();
    expect((await listAsks("u1", null)).map((x) => x.id)).toEqual([a.id]);
    const waiting = waitAsk("u1", a.id);
    expect(answerAsk("u1", a.id, "once")).toBe(true);
    expect(answerAsk("u1", a.id, "always")).toBe(false);
    expect(await waiting).toBe("once");
    expect(await listAsks("u1", null)).toEqual([]);
    expect(await waitAsk("u1", a.id, 0)).toBeUndefined();
  });
  it("남의 물음은 보지도 답하지도 못하고, 항상이 없는 물음에 항상으로 답하지 못한다", async () => {
    const a = ask("u1", { always: false });
    expect(await listAsks("u2", null)).toEqual([]);
    expect(answerAsk("u2", a.id, "once")).toBe(false);
    expect(await waitAsk("u2", a.id, 0)).toBeUndefined();
    closeAsk("u2", a.id);
    expect(answerAsk("u1", a.id, "always")).toBe(false);
    expect(answerAsk("u1", a.id, "no")).toBe(true);
  });
  it("화면은 바뀔 때까지 기다렸다가 받고, 연결 앱이 꺼지면 물음이 사라진다", async () => {
    vi.useFakeTimers();
    const list = listAsks("u1", "");
    const a = ask();
    expect((await list).map((x) => x.id)).toEqual([a.id]);
    vi.advanceTimersByTime(ASK_ALIVE_MS + 1);
    expect(await listAsks("u1", null)).toEqual([]);
  });
});
