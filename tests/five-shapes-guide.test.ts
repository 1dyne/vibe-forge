import { describe, expect, it } from "vitest";
import { SERVER_INSTRUCTIONS } from "../apps/web/lib/mcp-tools";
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
