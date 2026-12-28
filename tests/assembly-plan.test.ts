import { describe, expect, it } from "vitest";
import { checkAssemblyPlan, withBase, type AssemblyAction } from "../apps/web/lib/assembly-plan";
import type { HousingPlan } from "../apps/web/lib/project-types";

// 사만다 저울의 하우징: 받침대(ped)는 몸통(body)에 양면테이프로 붙는다. 밋업 때 에이전트는 이것을
// "끼움"으로 안내했고 사람이 현장에서 고쳤다. 구조화된 동작이 있으면 서버가 저장할 때 잡는다.
const region = (id: string, name: string, join: Array<[string, string]>) => ({ id, name, join: join.map(([to, method]) => ({ to, method, detail: "" })) });
const housing = { regions: [region("body", "몸통", [["internal", "screw"]]), region("ped", "받침대", [["body", "tape"]]), region("brow", "앞쪽 띠", [["body", "snap"]])] } as unknown as HousingPlan;
const parts = [{ ref: "LC1" }, { ref: "HX1" }, { ref: "U1" }];
const a = (kind: AssemblyAction["kind"], target: string, extra: Partial<AssemblyAction> = {}): AssemblyAction => ({ kind, target, tools: [], consumables: [], ...extra });
const step = (title: string, actions?: AssemblyAction[], extra: { requires?: number[]; prepared?: boolean } = {}) => ({ title, actions, ...extra });
const ids = (r: ReturnType<typeof checkAssemblyPlan>, severity?: string) => r.findings.filter((f) => !severity || f.severity === severity).map((f) => f.ruleId);
const owned = { housing, tools: ["납땜 도구", "멀티미터", "십자드라이버"], toolsConfirmed: true };

describe("조립 단계의 구조화된 동작 검사", () => {
  it("동작이 하나도 없으면 검사를 건너뛰고 그렇다고 알린다 (예전 가이드)", () => {
    const r = checkAssemblyPlan({ parts, steps: [step("꽂기"), step("확인")] }, owned);
    expect(r.findings).toEqual([]);
    expect(r.skipped[0]).toContain("구조화된 동작");
  });

  it("하우징 계획과 다른 고정 방법은 꼭 볼 것으로 알린다 (받침대: 끼움이 아니라 양면테이프)", () => {
    const wrong = checkAssemblyPlan({ parts, steps: [step("받침대 고정", [a("join", "ped", { onto: "body", method: "slot" })])] }, owned);
    expect(ids(wrong, "blocked")).toEqual(["join-differs-from-housing"]);
    expect(wrong.findings[0].message).toContain("양면테이프");
    const right = checkAssemblyPlan({ parts, steps: [step("받침대 고정", [a("dry_fit", "ped", { onto: "body" }), a("join", "ped", { onto: "body", method: "tape", consumables: ["양면테이프"] })])] }, owned);
    expect(ids(right, "blocked")).toEqual([]);
    expect(ids(right)).not.toContain("no-dry-fit");
  });

  it("되돌리기 어려운 고정 앞에 대 보기가 없으면 알린다", () => {
    const r = checkAssemblyPlan({ parts, steps: [step("받침대 고정", [a("join", "ped", { onto: "body", method: "tape", consumables: ["양면테이프"] })])] }, owned);
    expect(ids(r)).toContain("no-dry-fit");
  });

  it("덮은 뒤의 납땜은 막는다", () => {
    const r = checkAssemblyPlan({ parts, steps: [
      step("보드 놓기", [a("place", "U1", { onto: "body" })]),
      step("띠 끼우기", [a("close", "brow", { onto: "body", method: "snap" })]),
      step("납땜", [a("solder", "U1", { tools: ["인두"] })])
    ] }, owned);
    expect(ids(r, "blocked")).toEqual(["work-after-close"]);
  });

  it("놓일 자리가 아직 없으면 막고, 먼저 끝나야 하는 단계는 앞 단계만 가리킨다", () => {
    const r = checkAssemblyPlan({ parts, steps: [step("보드 꽂기", [a("place", "U1", { onto: "HX1", method: "header" })], { requires: [2] }), step("앰프 놓기", [a("place", "HX1", { onto: "body" })])] }, owned);
    expect(ids(r, "blocked").sort()).toEqual(["onto-not-ready", "requires-order"]);
  });

  it("없는 대상, 방법 없는 고정, 규격 없는 나사, 준비물에 없는 도구", () => {
    const r = checkAssemblyPlan({ parts, steps: [step("고정", [a("join", "X9", { onto: "body", method: "screw" }), a("join", "LC1", { onto: "body" }), a("join", "HX1", { onto: "body", method: "screw", tools: ["육각렌치"] })])] }, owned);
    expect(ids(r, "blocked")).toEqual([]);
    expect(ids(r, "warning")).toEqual(expect.arrayContaining(["join-no-method", "unknown-target", "screw-unspecified", "tool-not-owned", "housing-join-not-in-steps"]));
    expect(r.materials.tools).toEqual(["육각렌치"]);
  });

  it("모르는 동작과 고정 방법도 받는다. 아는 검사만 하고 막지 않는다", () => {
    const r = checkAssemblyPlan({ parts, steps: [step("감기", [a("구부리기", "U1"), a("join", "ped", { onto: "body", method: "케이블타이", consumables: ["케이블타이 2개"] })])] }, owned);
    expect(ids(r, "blocked")).toEqual([]);
    expect(ids(r, "warning")).toContain("join-differs-from-housing");
  });

  it("바닥을 적지 않으면 부품이 다 들어가는 책상 위로 채운다", () => {
    const p = [{ ref: "U1", label: "보드", x: 20, y: 10, width: 60, height: 50 }];
    expect(withBase({ stage: "1", parts: p }).base).toEqual({ name: "책상 위", kind: "desk", width: 90, height: 70 });
    expect(withBase({ stage: "1", parts: p, base: { name: "합판", kind: "합판", width: 300, height: 200 } }).base.kind).toBe("합판");
  });

  it("인두·실납은 체크리스트의 '납땜 도구'에 든 것으로 본다", () => {
    const r = checkAssemblyPlan({ parts, steps: [step("납땜", [a("place", "HX1", { onto: "base" }), a("solder", "HX1", { tools: ["인두", "실납"] })])] }, { ...owned, housing: null });
    expect(ids(r)).not.toContain("tool-not-owned");
  });

  it("도구를 아직 확인하지 않았으면 대조하지 못했다고 알린다", () => {
    const r = checkAssemblyPlan({ parts, steps: [step("놓기", [a("place", "HX1", { onto: "base", tools: ["핀셋"] })])] }, { housing: null, tools: [], toolsConfirmed: false });
    expect(ids(r)).not.toContain("tool-not-owned");
    expect(r.skipped.join(" ")).toContain("도구");
  });
});
