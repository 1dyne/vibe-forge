import { describe, expect, it } from "vitest";
import { projectProgress, projectStages } from "../apps/web/lib/progress";
import type { LocalProject } from "../apps/web/lib/project-types";

// 체크리스트를 통과하는 최소 프로필.
const answered = { tools: ["멀티미터"], toolsConfirmed: true, firmwareExperience: "none", coreBehavior: "버튼을 누르면 불이 켜진다" };

const steps = (count: number) => Array.from({ length: count }, (_, i) => ({ step: i + 1 }));
const built = (count: number) => Array.from({ length: count }, (_, i) => ({ step: i + 1, cardId: null, text: "됐어요", createdAt: "2026-01-01T00:00:00.000Z" }));

function project(parts: Record<string, unknown> = {}, workflow: Record<string, unknown> = {}): LocalProject {
  return {
    id: "p1", name: "테스트 프로젝트", idea: "아이디어", oneLiner: "", tasks: [], designRevision: 1, messages: [],
    workflow: { phase: "brainstorm", profile: { ...answered }, activeAgents: [], circuitApprovedAt: null, mockupApprovedAt: null, sharedUpdates: [], purchases: {}, evidence: [], ...workflow },
    ...parts
  } as unknown as LocalProject;
}

// 설계는 다 끝났지만 아직 아무것도 조립하지 않은 상태.
const designDone = (assemblySteps = 4, reports: ReturnType<typeof built> = []) => project({
  productForm: { kind: "box" },
  buildPlan: { track: "hardware", board: { model: "Nano" }, stages: [], io: { inputs: [], outputs: [], wireless: "none" }, preBuyChecks: [] },
  build: { checks: [], blueprint: { title: "회로" }, evaluator: { summary: "" } },
  assembly: { stage: "조립", steps: steps(assemblySteps), base: {}, parts: [], updatedAt: "" },
  assemblyReports: reports
}, { phase: "workshop", circuitApprovedAt: "2026-01-01T00:00:00.000Z", mockupApprovedAt: "2026-01-01T00:00:00.000Z" });

describe("프로젝트 진행률", () => {
  // 2026-12 P4: 첫 단계가 '첫 대화'(급 안내·기능 블록)가 됐다. 그 전에는 체크리스트가 첫 할 일이었다
  it("막 시작한 프로젝트는 0%이고 첫 대화가 지금 할 일이다", () => {
    // 새 프로젝트는 빌드 시작 문 앞에서 태어난다(buildStart.startedAt null)
    const fresh = project({ buildStart: { startedAt: null } }, { profile: { tools: [], toolsConfirmed: false, firmwareExperience: "unanswered", coreBehavior: "" } });
    const progress = projectProgress(fresh);
    expect(progress.percent).toBe(0);
    expect(progress.current?.label).toBe("첫 대화 · 어떤 물건인지");
    expect(progress.blocked).toBe(false);
  });

  it("설계만 끝나고 조립을 하나도 안 했으면 한참 남은 것으로 센다", () => {
    const progress = projectProgress(designDone());
    // 여덟 단계를 똑같이 1로 세면 7/8 = 88%가 나온다. 부품도 사지 않은 사람에게
    // 88%라고 말하는 셈이라, 이 숫자가 다시 그렇게 되지 않도록 잠가둔다.
    expect(progress.percent).toBeLessThan(70);
    expect(progress.percent).toBeGreaterThan(0);
    // 첫 대화 단계가 더해져(설계도가 있으면 지나간 것으로 봄) 끝난 단계가 7 → 8이 됐다. 빌드 시작 단계가 더해져(이미 설계가 있으면 지나간 것으로 봄) 9가 됐다
    expect(projectStages(designDone()).filter((s) => s.status === "done")).toHaveLength(9);
  });

  it("조립이 진행된 만큼 올라간다", () => {
    const none = projectProgress(designDone(4, [])).percent;
    const half = projectProgress(designDone(4, built(2))).percent;
    expect(half).toBeGreaterThan(none);
    expect(half).toBeLessThan(100);
  });

  it("모든 단계를 마치면 100%다", () => {
    expect(projectProgress(designDone(4, built(4))).percent).toBe(100);
  });

  it("다 끝내기 전에는 100%라고 하지 않는다", () => {
    expect(projectProgress(designDone(4, built(3))).percent).toBeLessThan(100);
  });

  it("꼭 고칠 것은 %에 섞지 않고 따로 알린다", () => {
    const risky = project({
      productForm: { kind: "box" },
      buildPlan: { track: "hardware", board: { model: "Nano" }, stages: [], io: { inputs: [], outputs: [], wireless: "none" }, preBuyChecks: [] },
      build: { checks: [{ id: "C1", severity: "blocked", message: "전압을 확인해주세요", verdict: "fail" }], blueprint: { title: "회로" }, evaluator: { summary: "" } }
    });
    const progress = projectProgress(risky);
    expect(progress.blocked).toBe(true);
    expect(progress.current?.label).toBe("회로 · 규칙 검사");
  });

  it("완성한 버전은 조립 결과를 다 보내지 않았어도 100%다", () => {
    const done = { ...designDone(4, []), release: { current: 1, status: "complete", history: [] } } as unknown as LocalProject;
    expect(projectProgress(done)).toMatchObject({ percent: 100, current: null });
  });

  it("v2를 시작하면 이어받은 문제와 다시 확인할 QA로 다시 센다", () => {
    const issue = (id: string, status: string, fixedInVersion?: number) => ({ id, status, fixedInVersion, foundInVersion: 1, severity: "must" });
    const v2 = (issues: unknown[], answered: number) => ({ ...designDone(4, built(4)), release: { current: 2, status: "building", history: [] },
      qa: { enabled: true, issues, items: [0, 1, 2].map((i) => ({ id: `q${i}`, result: i < answered ? { status: "pass" } : undefined })), updatedAt: null } }) as unknown as LocalProject;
    expect(projectProgress(v2([issue("a", "open")], 0))).toMatchObject({ percent: 0, current: { label: "v2 고치고 다시 확인" } });
    const half = projectProgress(v2([issue("a", "fixed", 2), issue("b", "open")], 1)).percent;
    expect(half).toBe(40);
    // v1에서 이미 닫힌 문제는 v2의 일로 세지 않는다
    expect(projectProgress(v2([issue("old", "fixed", 1)], 3)).percent).toBe(99);
  });
});
