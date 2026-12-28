import { describe, expect, it } from "vitest";
import { actionLine } from "../apps/web/lib/action-line";
import { BUILD_CONTINUE_TEXT, ASSEMBLY_START_TEXT } from "../apps/web/lib/analysis";
import { DESIGN_RESUME_TEXT } from "../apps/web/lib/web-ai/design-text";

// 단추가 대신 보낸 말은 사람의 말풍선이 아니라 '무엇을 눌렀는지' 한 줄로 보인다.
describe("단추가 보낸 말", () => {
  it("표시가 있으면 한 줄로 줄여 적는다 (붙인 맥락은 뺀다)", () => {
    expect(actionLine({ role: "user", text: BUILD_CONTINUE_TEXT, button: true })).toBe("설계 받기");
    expect(actionLine({ role: "user", text: "3단계에서 막혔어요. 불이 안 켜져요.\n\n자세한 상황…", button: true })).toBe("3단계에서 막혔어요. 불이 안 켜져요");
  });
  it("표시가 없던 예전 기록도 정해진 문장이면 알아본다", () => {
    for (const text of [BUILD_CONTINUE_TEXT, ASSEMBLY_START_TEXT, DESIGN_RESUME_TEXT]) expect(actionLine({ role: "user", text }), text).not.toBeNull();
  });
  it("사람이 적은 말, 사진을 붙인 말, 대장의 말은 그대로 말풍선이다", () => {
    expect(actionLine({ role: "user", text: "버튼을 하나 더 달고 싶어요" })).toBeNull();
    expect(actionLine({ role: "user", text: "이 사진을 봐주세요.", button: true, attachments: [{}] })).toBeNull();
    expect(actionLine({ role: "assistant", text: "설계를 만들어 주세요." })).toBeNull();
  });
  it("물음 세 개에 답하면 고른 답 셋이 모두 보인다", () => {
    const text = "어디에 차나요?: 팔뚝\n무엇으로 알려 주나요?: 진동\n얼마나 오래 쓰나요?: 하루 30분";
    expect(actionLine({ role: "user", text, button: true } as never)).toBe("팔뚝 · 진동 · 하루 30분");
  });
});

it("만들기 단계에서 직접 쓴 물음은 누른 것 한 줄이 아니라 내 말로 남는다", () => {
  const text = "핀헤더 없이 연결해?\n\n— 달그락이 붙인 맥락 —\n단계 1/3 · 납땜 [solder:a]\n물음 id: q1";
  expect(actionLine({ role: "user", text, button: true })).toBeNull();
  expect(actionLine({ role: "user", text: text.replace("물음 id", "막힘 id"), button: true })).not.toBeNull();
});
