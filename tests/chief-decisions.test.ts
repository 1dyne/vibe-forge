import { describe, expect, it } from "vitest";
import { chiefDecisions } from "../apps/web/lib/chief-decisions";
import type { LocalProject } from "../apps/web/lib/project-types";

// 대장이 묻지 않고 정한 것 세 가지를 짧은 카드로: 무엇을, 왜, 그리고 바꾸자고 말할 문장.
const option = (name: string) => ({ name, costKRW: 8000, difficulty: 2, good: "값이 싸고 예제가 많아요.", tradeoff: "핀이 적어요." });
const block = (key: string, names: string[], why: string, chosen?: number) => ({ key, need: "필요한 일", options: names.map(option), recommended: 0, why, ...(chosen != null ? { chosen } : {}) });
const project = {
  id: "p", name: "무드등", messages: [],
  slots: [{ key: "tools", label: "가진 도구", status: "assumed", valueText: null, assumption: "도구가 없다고 보고 정했어요", acknowledged: false }, { key: "size", label: "크기", status: "filled", valueText: "컵만 한", assumption: null, acknowledged: true }],
  scope: { blocks: [block("body", ["PP 시트 갓", "3D 출력"], "칼로 자를 수 있어 프린터가 없어도 돼요."), block("power", ["USB 어댑터 5V 2A", "리튬 전지"], "창가에 늘 꽂아 두는 물건이라 전지가 필요 없어요. 충전 걱정도 없어요."), block("brain", ["XIAO ESP32C3", "라즈베리파이"], "무선이 되고 작아요.", 0), block("connect", ["ESP-NOW"], "하나뿐이에요.")] },
  build: { blueprint: { components: [], nets: [], assumptions: ["LED는 24알로 잡았어요. 갓의 둘레에 맞춘 수예요."] }, checks: [] }
} as unknown as LocalProject;

describe("대장이 정한 것", () => {
  it("사람이 고르지 않은 권고, 가정으로 채운 칸, 회로의 가정 가운데 세 가지를 설계를 가르는 순서로 낸다", () => {
    const cards = chiefDecisions(project);
    expect(cards.map((c) => c.id)).toEqual(["block:power", "block:body", "slot:tools"]);
    expect(cards[0]).toMatchObject({ decision: "전원: USB 어댑터 5V 2A", why: "창가에 늘 꽂아 두는 물건이라 전지가 필요 없어요." });
    expect(cards[0].ask).toContain("'USB 어댑터 5V 2A' 말고 다른 것으로 바꾸고 싶어요");
    for (const c of cards) { expect(c.decision.length).toBeLessThanOrEqual(42); expect(c.why.length).toBeLessThanOrEqual(70); }
  });
  it("사람이 고른 블록과 선택지가 하나뿐인 블록은 대장이 정한 것이 아니다", () => {
    const ids = chiefDecisions(project, 10).map((c) => c.id);
    expect(ids).not.toContain("block:brain");
    expect(ids).not.toContain("block:connect");
    expect(ids).toContain("circuit:0");
  });
  it("정한 것이 없으면 카드도 없다", () => {
    expect(chiefDecisions({ id: "p", name: "x", messages: [], slots: [] } as unknown as LocalProject)).toEqual([]);
  });
});
