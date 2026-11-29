import { describe, expect, it } from "vitest";
import { mergeSpots, mergeSteps } from "../apps/web/lib/checkers/merge";
import type { DesignFinding } from "../apps/web/lib/checkers/types";

// 같은 자리에 대한 검사기 결과를 한 묶음으로, 고치는 방법은 순서 있는 한 목록으로 (O7, lib/checkers/merge.ts)
const f = (o: Partial<DesignFinding>): DesignFinding => ({ checker: "print", ruleId: "r", severity: "warning", originalSeverity: "warning", assumption: false, source: null, affected: ["ped-in-body"], message: "", evidence: "e", ...o });

const clearance = f({ ruleId: "fit-clearance", text: "받침대를 몸통에 끼우는 자리: 설계상 틈이 0이에요(딱 맞춤).", fixText: "밀어 넣는 대신 양면테이프·접착제·나사로 고정하거나, 틈을 주고 고정 수단을 따로 두세요." });
const retention = f({ ruleId: "fit-retention", assumption: true, text: "받침대를 몸통에 끼우는 자리: 밀어 넣는 끼움인데 붙잡아 주는 것이 없어요.", fixText: "양면테이프·접착제로 붙이거나, 나사로 잡거나, 걸림턱을 넣으세요. 테이프라면 붙이기 전에 자리를 먼저 대 보게 안내하세요." });
const fails = f({ checker: "tolerance", ruleId: "fit-fails", assumption: true, originalSeverity: "blocked", affected: ["ped-in-body", "ped-in-body.height"], text: "받침대가 ATOMS3 Lite 밑에 들어가지 않아요. 100개를 만들면 약 50개가 그래요.", fixText: "테이프로 붙이는 대신, 자리를 잡아 주는 턱이나 홈을 출력해 넣어요. 또는 틈을 0.90mm 넓히면 모두 맞아요." });
const fixInfo = f({ checker: "tolerance", ruleId: "suggested-fix", severity: "info", originalSeverity: "info", affected: ["ped-in-body", "ped-in-body.above-bottom"], text: "가장 나쁜 경우 틈이 0.90mm 모자라요.", fixText: fails.fixText });
const other = f({ ruleId: "fit-margin", affected: ["brow-in-body"], text: "앞쪽 띠를 몸통에 끼우는 자리: 프린터 오차가 나쁜 쪽으로 겹치면 안 들어갈 수 있어요." });

describe("엇갈리는 권고를 한 묶음으로", () => {
  const { spots, rest } = mergeSpots([clearance, retention, fails, fixInfo, other]);

  it("같은 자리(받침대 슬롯)의 프린트·공차 결과는 한 묶음이고, 다른 자리는 그대로 남는다", () => {
    expect(spots).toHaveLength(1);
    expect(spots[0]!.title).toBe("받침대를 몸통에 끼우는 자리");
    expect(spots[0]!.findings.map((x) => x.ruleId)).toEqual(["fit-clearance", "fit-retention", "fit-fails", "suggested-fix"]);
    expect(rest).toEqual([other]);
  });
  it("문제 문장은 자리 이름 머리를 떼고 한 번씩", () => {
    expect(spots[0]!.problems).toEqual(["설계상 틈이 0이에요(딱 맞춤).", "밀어 넣는 끼움인데 붙잡아 주는 것이 없어요.", "받침대가 ATOMS3 Lite 밑에 들어가지 않아요. 100개를 만들면 약 50개가 그래요."]);
    expect(spots[0]!.assumption).toBe(true);
  });
  it("고치는 방법: ① 턱 ② 틈 ③ 어려우면 테이프(붙이기 전에 대 보기) — 서로 엇갈리지 않는 한 목록", () => {
    const steps = spots[0]!.steps;
    expect(steps[0]).toMatch(/^자리를 잡아 주는 턱이나 홈/);
    expect(steps[1]).toBe("턱을 넣기 어렵다면 틈을 0.9mm 넓혀요. 그러면 거의 모두 맞아요.");
    expect(steps[2]).toBe("앞의 방법이 어렵다면 양면테이프·접착제·나사로 고정해요. 붙이기 전에 자리를 먼저 대 봐요.");
    expect(steps).toHaveLength(3);
  });
  it("문제가 하나뿐인 자리는 묶지 않는다", () => {
    expect(mergeSpots([other]).spots).toEqual([]);
  });
  it("틈·모따기·시험 조각 권고도 잃지 않는다", () => {
    expect(mergeSteps(["틈을 0.4mm쯤 더 주거나, 입구를 모따기하고, 시험 조각을 먼저 뽑아 맞춰 보세요. 세로 구멍은 보통 작게 나와요."])).toEqual([
      "틈을 0.4mm 넓혀요. 그러면 거의 모두 맞아요.", "입구를 비스듬히 깎아(모따기) 잘 들어가게 해요.", "본 출력 전에 작은 시험 조각을 뽑아 맞춰 봐요.", "세로 구멍은 보통 작게 나와요."
    ]);
  });
});
