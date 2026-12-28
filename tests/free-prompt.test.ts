import { describe, expect, it } from "vitest";
import { TOOLS } from "../apps/web/lib/mcp-tools";
import { rulesText, toolList } from "../apps/web/lib/web-ai/prompt";

// 웹 안의 AI가 읽는 글: 막지 않고 저장하고, 모르는 것은 검사하지 않았다고 말한다.

describe("웹 안의 AI가 읽는 글", () => {
  it("도구 설명이 끝까지 간다", () => {
    const listed = new Map(toolList().map((t) => [t.name, t.description]));
    let seen = 0;
    for (const t of TOOLS) { const d = listed.get(t.name); if (!d) continue; seen += 1; expect(d.endsWith(t.description.slice(-60)), t.name).toBe(true); }
    expect(seen).toBeGreaterThan(20);
  });
  it("맞는 프로그램을 알려 줘도 되고, 정해진 목록이 아니라는 것을 안다", () => {
    expect(rulesText()).toContain("KiCad");
    expect(rulesText()).not.toContain("다른 앱으로 가라고 하지 않는다");
    const desc = (n: string) => JSON.stringify(TOOLS.find((t) => t.name === n));
    expect(desc("set_data_contract")).toContain("정해진 목록이 아니다");
    expect(desc("record_part_source")).toContain("해외 가게");
    expect(desc("submit_circuit")).toMatch(/목록에 없|그대로 적/);
  });
});
