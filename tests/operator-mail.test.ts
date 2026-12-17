import { beforeEach, describe, expect, it } from "vitest";
import { notifyOperator, outbox } from "../apps/web/lib/mailer";

describe("신고가 들어오면 운영자에게 메일이 간다", () => {
  beforeEach(() => { outbox.length = 0; });
  it("신고 글과 화면 정보를 담아 운영자 주소로 보낸다", async () => {
    const sent = await notifyOperator({ source: "까치 우체통", kind: "이상해요", body: "버튼을 눌러도 <아무> 일도 안 일어나요", details: [["화면", "find:/find"], ["대장간 ID", ""]], adminPath: "/admin/find" });
    expect(sent).toBe(true);
    expect(outbox).toHaveLength(1);
    expect(outbox[0].to).toBe(process.env.OPERATOR_CONTACT_EMAIL || "1dyne.official@gmail.com");
    expect(outbox[0].subject).toContain("[달그락 신고] 이상해요");
    expect(outbox[0].text).toContain("버튼을 눌러도 <아무> 일도 안 일어나요");
    expect(outbox[0].text).toContain("화면: find:/find");
    expect(outbox[0].text).not.toContain("대장간 ID");
    expect(outbox[0].html).toContain("&lt;아무&gt;");
    expect(outbox[0].text).toContain("/admin/find");
  });
});
