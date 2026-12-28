import { describe, expect, it } from "vitest";
import { callTool, withToolText } from "../apps/web/lib/mcp-tools";

// Claude Code는 structuredContent가 있으면 content의 글을 AI에게 보이지 않는다. 자료만 담으면 도구의 말이 사라진다.
describe("커넥터·연결 앱의 AI도 도구가 한 말을 읽는다", () => {
  const user = { id: "11111111-1111-4111-8111-111111111111", name: "시험" } as never;
  it("도구의 말이 structuredContent에도 있다", async () => {
    const r = await callTool("list_assets", {}, { user, dashboardUrl: "http://localhost/u" } as never);
    expect(r.isError).toBeFalsy();
    const text = r.structuredContent?.text;
    expect(typeof text).toBe("string");
    expect(r.content[0].text.startsWith(text as string)).toBe(true);
  });
  it("웹 안의 AI에는 두 번 담지 않는다", async () => {
    const r = await callTool("list_assets", {}, { user, dashboardUrl: "http://localhost/u", path: "web" } as never);
    expect(r.structuredContent && "text" in r.structuredContent).toBe(false);
  });
  it("자료의 text를 덮지 않는다", () => { expect(withToolText("말", { text: "자료" })).toEqual({ toolText: "말", text: "자료" }); });
});
