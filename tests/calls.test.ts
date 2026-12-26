import { describe, expect, it } from "vitest";
import { callGuard, CALL_LABEL_MAX, staleShopLine } from "../apps/web/lib/calls";

// 부름의 규칙: 사람을 부를 때는 확인할 것 한 가지가 있어야 한다. 소식만 전하는 부름은 받지 않는다.
describe("부름 (lib/calls.ts)", () => {
  it("할 일이 있는 부름은 받는다", () => {
    expect(callGuard({ title: "출력일 정하기", ask: "3D 출력을 맡길 날짜를 골라 주세요.", hasPrompt: false })).toBeNull();
    expect(callGuard({ title: "전압 확인", ask: "3V3와 GND 사이를 멀티미터로 재서 알려 주세요.", hasPrompt: false })).toBeNull();
  });
  it("고를 것이 붙은 부름은 ask가 짧아도 받는다", () => {
    expect(callGuard({ title: "색 고르기", ask: "색", hasPrompt: true })).toBeNull();
  });
  it("할 일이 없거나 소식만 전하는 부름은 돌려보낸다", () => {
    expect(callGuard({ title: "회로", ask: "", hasPrompt: false })).toMatch(/요\.?$/);
    expect(callGuard({ title: "회로 저장", ask: "회로를 저장했어요.", hasPrompt: false })).not.toBeNull();
    expect(callGuard({ title: "진행", ask: "하우징을 만드는 중이에요", hasPrompt: false })).not.toBeNull();
  });
  it("부름의 이름은 짧다", () => { expect(CALL_LABEL_MAX).toBeLessThanOrEqual(14); });
});

it("준비하기 안내는 만들기에 오면 접힌 줄에 남지 않는다: 빌드 시작 때 남기는 말과 같은 글이다", async () => {
  const route = await (await import("node:fs/promises")).readFile("apps/web/app/api/projects/[id]/workflow/route.ts", "utf8");
  const said = /announce\(shopsLeft[^"]*"([^"]+)"/.exec(route)![1];
  expect(staleShopLine(said)).toBe(true);
  expect(staleShopLine("만들기에서 한 단계씩 따라 해 주세요.")).toBe(false);
});
