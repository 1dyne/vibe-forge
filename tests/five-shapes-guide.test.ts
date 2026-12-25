import { describe, expect, it } from "vitest";
import { SERVER_INSTRUCTIONS, TALK_RULES, callTool } from "../apps/web/lib/mcp-tools";
import { GUIDE_SECTION as RELEASE_GUIDE } from "../apps/web/lib/tools/release-tools";
import { GUIDE_SECTION as RESEARCH_GUIDE } from "../apps/web/lib/tools/research-tools";

// 다섯 가지 기본형(무드등·몸에 차는 것·리눅스 기기·이미 만든 저울·로봇)에서 에이전트가 먼저 꺼내야 하는 것이 지침에 있는지.

describe("사전 조사 분야", () => {
  it("로봇·계측·리눅스 기기도 조사 대상이다 (서버 지침과 가이드 둘 다)", () => {
    for (const text of [SERVER_INSTRUCTIONS, RESEARCH_GUIDE]) {
      expect(text).toMatch(/로봇\(관절[^)]*토크[^)]*\)/);
      expect(text).toMatch(/계측\(저울[^)]*보정[^)]*\)/);
      expect(text).toMatch(/리눅스 기기\(전원[^)]*발열[^)]*\)/);
      // 원래 있던 분야는 그대로
      for (const field of ["재활", "음향", "광학", "농업"]) expect(text).toContain(field);
    }
  });
});

describe("종류마다 먼저 꺼내는 결정", () => {
  const talk = TALK_RULES.join("\n");
  it("묻지 않고 기본값으로 정해 한 줄로 알린다는 규칙이 그대로 있다", () => {
    expect(talk).toContain("사람이 생각하지 못했을 결정은 질문으로 막지 않는다");
    expect(talk).toContain("추천 하나를 한 줄로");
  });
  it("조명·몸에 차는 것·리눅스·이미 만든 기기·로봇의 결정이 한 줄씩 있다", () => {
    for (const need of [/LED 간격과 덮개 거리, 최대 전류와 전원/, /읽는 빠르기, 값이 흐르는 것, 찰 때마다 보정/, /열과 입력 방법/, /재는 부품을 바꾸면 다시 보정/, /관절 힘과 무게중심을 check_robot_statics/]) expect(talk).toMatch(need);
    // 서버 지침(처음 연결할 때 읽는 글)에도 들어간다
    expect(SERVER_INSTRUCTIONS).toContain("check_robot_statics");
  });
  it("걷는 로봇은 막지 않고 솔직히 말한다", () => {
    expect(talk).toMatch(/두 발로 걷는 로봇은 달그락이 균형을 확인해 주지 못한다\. 막지 않고/);
  });
  it("이미 만든 기기는 처음부터 다시 설계하지 않는다", () => {
    expect(RELEASE_GUIDE).toContain("register_existing_device");
    expect(RELEASE_GUIDE).toContain("달그락은 그 단추를 대신 누르지 않는다");
  });
  it("새 도구가 등록돼 있다", async () => {
    for (const name of ["check_robot_statics", "register_existing_device"]) {
      const result = await callTool(name, {}, { user: { id: "nobody" } } as never);
      expect(result.content[0].text, name).not.toContain("알 수 없는 도구");
    }
    expect((await callTool("no_such_tool", {}, { user: { id: "nobody" } } as never)).content[0].text).toContain("알 수 없는 도구");
  });
});
