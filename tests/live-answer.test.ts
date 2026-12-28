import { beforeEach, describe, expect, it } from "vitest";
import { answerWritten } from "../apps/web/lib/live-answer";
import { claimJob, enqueueJob, readJobEvents, resetHelperRelay, touchHelper } from "../apps/web/lib/helper-relay";

const ask = { id: "q", role: "user" as const, text: "이거 맞아?" };
const answer = (text: string, more = {}) => ({ id: "a", role: "assistant" as const, text, ...more });

describe("흐르던 답과 적힌 답", () => {
  it("같은 답이 적히면 흐르던 답을 거둔다", () => {
    expect(answerWritten([ask, answer("네, 맞아요.\n\n이제 올려요.")], { askId: "q", text: "네, 맞아요.\n\n\n이제 올려요. " })).toBe(true);
  });
  it("쓰는 중이거나, 다른 글이거나, 자동으로 적힌 글이면 그대로 둔다", () => {
    expect(answerWritten([ask], { askId: "q", text: "네, 맞아요." })).toBe(false);
    expect(answerWritten([ask, answer("네, 맞아요. 이제 올려요. 다음은 두 번째 포드예요.")], { askId: "q", text: "네," })).toBe(false);
    expect(answerWritten([ask, answer("네, 맞아요.", { auto: true })], { askId: "q", text: "네, 맞아요." })).toBe(false);
    expect(answerWritten([answer("네, 맞아요."), ask], { askId: "q", text: "네, 맞아요." })).toBe(false);
  });
});

describe("연결 앱이 말을 받았다는 소식", () => {
  beforeEach(resetHelperRelay);
  it("첫 글이 오기 전에도 받아 간 순간 화면에 알린다", async () => {
    touchHelper("u", {});
    const job = enqueueJob({ userId: "u", projectId: null, channel: "main", text: "안녕" });
    const waiting = readJobEvents(job.id, "u", 0, 5_000, true);
    await claimJob("u", 0);
    expect(await waiting).toMatchObject({ taken: true, events: [], finished: false });
    // 이미 본 뒤에는 글이 올 때까지 기다린다(빈손으로 되풀이해 묻지 않게)
    const started = Date.now();
    await readJobEvents(job.id, "u", 0, 60);
    expect(Date.now() - started).toBeGreaterThanOrEqual(50);
  });
});
