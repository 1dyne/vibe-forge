import { describe, expect, it } from "vitest";
import { RETRY_LINE, errorLine, readJson } from "../apps/web/lib/read-json";

// 서버의 답이 비었을 때 브라우저의 원문 오류를 사람에게 보이지 않는다.
describe("서버 답 읽기", () => {
  it("빈 답이나 JSON이 아닌 답은 다시 눌러 달라는 한 줄이 된다", async () => {
    await expect(readJson(new Response("", { status: 502 }))).rejects.toThrow(RETRY_LINE);
    await expect(readJson(new Response("<html>Bad Gateway</html>", { status: 502 }))).rejects.toThrow(RETRY_LINE);
    expect(await readJson(new Response(JSON.stringify({ ok: true })))).toEqual({ ok: true });
  });
  it("한글이 없는 오류 글은 보이지 않는다", () => {
    expect(errorLine(new SyntaxError("Unexpected end of JSON input"))).toBe(RETRY_LINE);
    expect(errorLine(new TypeError("Failed to fetch"))).toBe(RETRY_LINE);
    expect(errorLine(new Error("이미 가입한 이메일이에요."))).toBe("이미 가입한 이메일이에요.");
  });
});
