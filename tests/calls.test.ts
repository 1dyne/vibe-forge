import { describe, expect, it } from "vitest";
import { callGuard, CALL_LABEL_MAX, callsFor, newCalls, staleShopLine } from "../apps/web/lib/calls";
import { demoBandProject } from "../apps/web/lib/build-guide/demo";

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

describe("새로 온 부름 알리기", () => {
  const call = (id: string, target: "ask" | "reply" | "cart", tab: "build" | "prepare" = "build") => ({ key: `p/${id}`, project: { id: "p" }, call: { id, label: id, tab, target } });
  const here = { projectId: "p", tab: "build" as const, tabShown: true, chatShown: false };
  it("처음 읽은 것은 알리지 않고, 나중에 생긴 것만 알린다", () => {
    expect(newCalls(null, [call("a", "ask")], here)).toEqual([]);
    expect(newCalls(new Set(["p/a"]), [call("a", "ask"), call("b", "ask")], here).map((x) => x.key)).toEqual(["p/b"]);
  });
  it("이미 보고 있는 자리의 것은 알리지 않는다", () => {
    const none = new Set<string>();
    expect(newCalls(none, [call("r", "reply")], here)).toHaveLength(1);
    expect(newCalls(none, [call("r", "reply")], { ...here, chatShown: true })).toEqual([]);
    expect(newCalls(none, [call("c", "cart", "prepare")], here)).toHaveLength(1);
    expect(newCalls(none, [call("c", "cart", "prepare")], { ...here, tab: "prepare" })).toEqual([]);
  });
});
describe("모아 보는 것", () => {
  it("요청 카드에는 무엇을 묻는지가 함께 있고, 조사 여부도 모인다", () => {
    const p = demoBandProject(); p.researchAsk = { question: "어떤 센서가 맞나요?", at: "2026-12-25T00:00:00.000Z" } as never;
    p.board = { deliveries: [], ...p.board, real: { deliveries: [] }, cards: [{ id: "c1", title: "극성 확인", owner: "hw", turn: "person", ask: "빨간 선이 +인지 봐 주세요.", active: true, dependsOn: [], detail: "", updatedAt: "2026-12-25T00:00:00.000Z" }, { id: "c2", title: "코드 쓰기", owner: "sw", turn: "agent", dependsOn: [], detail: "", updatedAt: "2026-12-25T00:00:00.000Z" }] } as never;
    const calls = callsFor(p);
    expect(calls[0]).toMatchObject({ id: "ask:c1", detail: "빨간 선이 +인지 봐 주세요." }); expect(calls.some((c) => c.id === "ask:c2")).toBe(false);
    expect(calls.find((c) => c.id === "research")).toMatchObject({ target: "reply" });
  });
});
