import { describe, expect, it } from "vitest";
import { closedUnbuilt, completeLabel, completeVersion, completionGate, triedEnough, UNTRIED_LINE } from "../apps/web/lib/release";
import type { LocalProject } from "../apps/web/lib/project-types";

// 써 보기를 전부 "지금은 못 봐요"로 넘긴 것은 완성이 아니다. 만들지 않고 닫는 길은 따로 있고, 완성으로 세지 않는다.
const NOW = "2026-12-25T00:00:00.000Z";
const item = (id: string, status?: "pass" | "fail" | "skipped") => ({ id, area: "function", title: id, how: "해 봐요", expect: "돼요", by: "server", ...(status ? { result: { status, note: status === "skipped" ? "지금은 못 봐요" : "봤어요", by: "person", version: 1, at: NOW } } : {}) });
const project = (statuses: Array<"pass" | "fail" | "skipped">) => ({ id: "p", name: "무드등", messages: [], workflow: { phase: "workshop", profile: { tools: [] }, purchases: {}, evidence: [], decisions: [] }, qa: { enabled: true, items: statuses.map((s, i) => item(`t${i}`, s)), issues: [], updatedAt: NOW } }) as unknown as LocalProject;

describe("완성", () => {
  it("해 본 확인이 절반에 못 미치거나 좋았던 것이 없으면 완성으로 적지 않는다", () => {
    expect(triedEnough({ enabled: true, total: 16, pass: 0, fail: 0, skipped: 16, unanswered: 0, openIssues: 0, openMust: 0 })).toBe(false);
    const none = project(["skipped", "skipped", "skipped", "skipped"]);
    expect(completionGate(none)).toMatchObject({ ok: false, reasons: [UNTRIED_LINE] });
    expect(() => completeVersion(none, "", NOW)).toThrow(/해 본 확인이 적어서/);
    expect(completionGate(project(["pass", "skipped", "skipped", "skipped"])).ok).toBe(false);
    expect(completionGate(project(["pass", "fail", "skipped", "skipped"])).ok).toBe(true);
  });
  it("만들지 않고 닫으면 완성이 아니라 닫음으로 남는다", () => {
    const none = project(["skipped", "skipped"]);
    none.release = completeVersion(none, "", NOW, { unbuilt: true });
    expect(none.release.history.at(-1)).toMatchObject({ version: 1, unbuilt: true });
    expect(closedUnbuilt(none)).toBe(true);
    expect(completeLabel(none)).toBe("v1 닫음");
    const built = project(["pass", "pass"]);
    built.release = completeVersion(built, "", NOW);
    expect(completeLabel(built)).toBe("v1 완성");
  });
});
