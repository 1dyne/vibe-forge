import { describe, expect, it } from "vitest";
import { turnCostLine } from "../apps/web/lib/turn-cost";
import { DEFAULT_ESTIMATE, turnEstimate } from "../apps/web/lib/web-ai/turn-estimate";
import { deltaGate } from "../apps/web/lib/web-ai/server-turn";
import { designStepText, personText } from "../apps/web/lib/web-ai/instruction";
import { primaryFor } from "../apps/web/lib/forge-tabs";
import type { LocalProject } from "../apps/web/lib/project-types";

// 무거운 단추 위의 예상 비용 한 줄, 사람에게 가는 글에서 작업 메모 걸러 내기, 설계 받기의 걸음 표시.
const estimate = { design: { minKrw: 900, maxKrw: 3600, minUsd: 0.6, wait: "보통 3~6분" }, turn: { minKrw: 200, maxKrw: 1500, minUsd: 0.1, wait: "보통 1~3분" } };

describe("누르기 전에 보이는 예상 비용", () => {
  it("웹 안의 AI가 답할 때만 범위와 잔액, 보통 걸리는 시간을 한 줄로 보인다", () => {
    expect(turnCostLine({ path: "server", webAi: { balanceUsd: 2, balanceKrw: 2900, estimate } }, "design")).toEqual({ line: "예상 약 900원~3,600원 · 잔액 약 2,900원 · 보통 3~6분", short: false });
    expect(turnCostLine({ path: "helper", webAi: { balanceUsd: 2, balanceKrw: 2900, estimate } }, "design")).toBeNull();
    expect(turnCostLine(null, "design")).toBeNull();
  });
  it("범위의 두 끝이 같으면 한 값으로 적는다", () => {
    const same = { turn: { minKrw: 200, maxKrw: 200, minUsd: 0.1, wait: "보통 1분 안" } };
    expect(turnCostLine({ path: "server", webAi: { balanceUsd: 2, balanceKrw: 2900, estimate: same } }, "turn")!.line).toBe("예상 약 200원 · 잔액 약 2,900원 · 보통 1분 안");
  });
  it("이어서 설계는 자기 어림을 따로 보인다(처음 설계의 어림을 다시 쓰지 않는다)", () => {
    const both = { ...estimate, resume: { minKrw: 700, maxKrw: 1700, minUsd: 0.5, wait: "보통 4~5분" } };
    expect(turnCostLine({ path: "server", webAi: { balanceUsd: 2, balanceKrw: 2900, estimate: both } }, "resume")!.line).toBe("예상 약 700원~1,700원 · 잔액 약 2,900원 · 보통 4~5분");
    // 기본값(표본이 없을 때): 바깥 테스터의 실제 값(설계 한 번 약 2,000~2,600원, 6~9분)에 맞춘다
    expect(DEFAULT_ESTIMATE.design.maxUsd).toBeGreaterThanOrEqual(1.8);
    expect(DEFAULT_ESTIMATE.design.sec).toBeGreaterThanOrEqual(360);
    expect(turnEstimate("resume", []).maxUsd).toBeLessThan(turnEstimate("design", []).maxUsd);
    // 잰 표본이 있으면 그 가운데에서 나온다(기다린 시간도 들어간 값)
    const samples = [1.4, 1.8, 1.9, 1.6].map((usd, i) => ({ usd, sharedUsd: 0, sec: 380 + i * 60, at: "2026-12-26T00:00:00.000Z" }));
    const measured = turnEstimate("design", samples);
    expect(measured.measured).toBe(true);
    expect(measured.minUsd).toBeGreaterThanOrEqual(1.4);
    expect(measured.sec).toBeGreaterThanOrEqual(380);
  });
  it("잔액이 최소 비용에 못 미치면 시작할 수 없다고 말한다", () => {
    expect(turnCostLine({ path: "server", webAi: { balanceUsd: 0.3, balanceKrw: 435, estimate } }, "design")).toEqual({ line: "잔액 부족 · 최소 약 900원 필요 (잔액 약 435원)", short: true });
    expect(turnCostLine({ path: "server", webAi: { balanceUsd: 0.3, balanceKrw: 435, estimate } }, "turn")!.short).toBe(false);
  });
});

describe("사람에게 가는 글", () => {
  it("한글 없는 문단(작업 메모)은 빼고, 코드 블록과 숫자·주소 줄은 둔다", () => {
    expect(personText("Now resubmit the circuit.\n\n회로를 다시 냈어요.\n\nLet me check.")).toBe("회로를 다시 냈어요.");
    expect(personText("값은 이래요.\n\n```\nint x = 1;\n\nvoid loop() {}\n```\n\nhttps://example.com/a")).toContain("void loop() {}");
    expect(personText("12 × 3 = 36")).toBe("12 × 3 = 36");
    expect(personText("Done.")).toBe("");
  });
  it("흘러오는 글도 문단이 한글을 만나기 전에는 내보내지 않는다", () => {
    const out: string[] = [];
    const gate = deltaGate((text) => out.push(text));
    for (const piece of ["Now ", "resubmit the circuit.", "\n\n", "회로를 ", "다시 냈어요. OK", "\n\n", "Next."]) gate(piece);
    expect(out.join("")).toBe("회로를 다시 냈어요. OK\n\n");
  });
});

describe("설계 받기의 걸음", () => {
  it("도구에서 걸음을 읽고, 뒤로 가지 않는다", () => {
    expect(designStepText("find_part_cards", 0)).toEqual({ text: "부품 고르는 중 2/7", at: 2 });
    expect(designStepText("submit_circuit", 2)).toEqual({ text: "회로 그리는 중 5/7", at: 5 });
    expect(designStepText("find_part_cards", 5)).toEqual({ text: "회로 그리는 중 5/7", at: 5 });
    expect(designStepText("code_read", 0)).toBeNull();
  });
  it("중간에 멈춘 설계는 '이어서 설계' 단추 하나로 이어 간다", () => {
    const project = { id: "p", name: "x", messages: [], scope: {}, designRun: { state: "cut", left: ["하우징", "조립 가이드"], at: "2026-12-25T00:00:00Z" } } as unknown as LocalProject;
    expect(primaryFor(project, "imagine")).toMatchObject({ label: "이어서 설계", act: "resume", disabled: false, why: "남은 것: 하우징, 조립 가이드" });
  });
});
