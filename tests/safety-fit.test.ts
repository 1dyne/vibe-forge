import { describe, expect, it } from "vitest";
import { requiredSafety } from "../apps/web/lib/safety";
import { housingDecideMarkdown, housingStatus } from "../apps/web/lib/housing-fit";
import type { LocalProject } from "../apps/web/lib/project-types";
import { emptyProfile } from "../apps/web/lib/workflow";

// 바깥 테스터: 전지가 든 완제품 보드인데 '전지 고르기·열수축', 레진을 쓰지 않는데 '덜 굳은 레진', 구멍을 뚫지 않는 기성품인데 칼·드릴 항목이 나왔다
const comp = (ref: string, type: string, model: string, reason = "") => ({ ref, type, valueOrModel: model, reason, connection: "breadboard" });
function project(over: Partial<LocalProject> & { components: ReturnType<typeof comp>[] }): LocalProject {
  const { components, ...rest } = over;
  return {
    id: "p1", name: "팔뚝 밴드", idea: "", oneLiner: "", stage: "circuit", designRevision: 1, createdAt: "", updatedAt: "", messages: [], tasks: [], slots: [],
    workflow: { phase: "circuit", profile: emptyProfile(), activeAgents: ["hw"], circuitApprovedAt: null, mockupApprovedAt: null, sharedUpdates: [], purchases: {}, evidence: [] },
    build: { blueprint: { title: "t", board: "", supplyVoltage: 5, components, nets: [], enclosure: { widthMm: 10, depthMm: 10, heightMm: 10, wallMm: 2 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] }, checks: [], evaluator: { summary: "", hw: { verdict: "pass", findings: [], requiredMeasurements: [] }, sw: { verdict: "pass", findings: [], requiredMeasurements: [] } }, artifacts: [] },
    ...rest
  } as unknown as LocalProject;
}
const env = { skinContact: true, childUse: false, water: "none", heatSources: [] };
const region = (method: string) => ({ id: "r1", name: "몸체", role: "", shapeRefs: [0], method, why: "", material: { name: "", thicknessMm: null }, join: [], toleranceMm: null, outputs: [], process: [] });
const ids = (p: LocalProject) => requiredSafety(p).map((i) => i.id);

describe("안전 항목은 이 설계에 있는 일에만 붙는다", () => {
  it("전지가 보드 안에 들어 있으면 전지 고르기·단자 절연을 묻지 않는다", () => {
    const p = project({
      components: [comp("U1", "board", "M5StickC Plus2", "내장 전지 200mAh로 움직여요"), comp("M1", "actuator", "Vibration Motor Unit")],
      power: { source: { kind: "battery", part: "M5StickC Plus2 내장 전지", voltage: 3.7, capacityMah: 200 } }
    } as never);
    expect(ids(p)).toEqual(expect.arrayContaining(["bat-unattended", "bat-swell"]));
    expect(ids(p)).not.toContain("bat-protect");
    expect(ids(p)).not.toContain("bat-short");
    expect(ids(p)).not.toContain("lipo-charge");
    expect(requiredSafety(p).map((i) => i.text).join(" ")).not.toMatch(/열수축|보호회로/);
  });
  it("전지를 따로 달면 전처럼 다 묻는다", () => {
    const p = project({ components: [comp("U1", "board", "XIAO ESP32C3"), comp("BAT1", "battery", "리튬 폴리머 전지 3.7V 500mAh")] });
    expect(ids(p)).toEqual(expect.arrayContaining(["bat-protect", "bat-short", "bat-unattended", "bat-swell"]));
  });
  it("레진 이야기는 레진으로 만드는 부위가 있을 때만 한다", () => {
    const band = project({ components: [comp("U1", "board", "M5StickC Plus2")], housing: { environment: env, regions: [region("fabric_sew")] } } as never);
    expect(requiredSafety(band).find((i) => i.id === "skin-material")!.text).not.toContain("레진");
    const cast = project({ components: [comp("U1", "board", "M5StickC Plus2")], housing: { environment: env, regions: [region("soft_cast")] } } as never);
    expect(requiredSafety(cast).find((i) => i.id === "skin-material")!.text).toContain("레진");
  });
  it("구멍을 뚫지 않는 기성품에는 칼·드릴 항목이 없고, 문서도 그렇게 말한다", () => {
    const form = { summary: "", shapes: [{ kind: "box", size: [100, 70, 30], position: [0, 0, 15] }], internals: [{ ref: "U1", position: [0, 0, 10], size: [85, 56, 17] }], features: [] };
    const sealed = project({ components: [comp("U1", "board", "Raspberry Pi 5 4GB")], productForm: form, housing: { environment: { ...env, skinContact: false }, regions: [region("off_the_shelf")] } } as never);
    expect(ids(sealed).filter((id) => id.startsWith("cut-"))).toEqual([]);
    expect(housingStatus(sealed).openings).toEqual([]);
    const doc = housingDecideMarkdown(sealed);
    expect(doc).toContain("뚫을 구멍이 없어요");
    expect(doc).not.toMatch(/드릴|features|record_ready_made/);
    // 구멍이 있으면(겉에 포트가 있으면) 같은 곳에서 계산한 구멍이 문서와 안전 항목에 함께 나온다
    const open = project({ components: [comp("U1", "board", "Raspberry Pi 5 4GB")], productForm: { ...form, features: [{ kind: "port", name: "USB-C 전원", facing: "back", position: [0, 35, 10], size: [12, 6] }] }, housing: { environment: { ...env, skinContact: false }, regions: [region("off_the_shelf")] } } as never);
    expect(housingStatus(open).openings).toHaveLength(1);
    expect(ids(open).filter((id) => id.startsWith("cut-"))).toEqual(["cut-fix", "cut-drill", "cut-knife", "cut-edge"]);
    expect(housingDecideMarkdown(open)).toContain("## 뚫어야 할 구멍");
  });
  it("몸의 느낌 안내에 도구 이름이 보이지 않는다", () => {
    const p = project({ components: [comp("U1", "board", "Raspberry Pi 5 4GB")], productForm: { summary: "", bodyFeel: "ready_made", shapes: [], internals: [], features: [] } } as never);
    expect(housingStatus(p).startPlain).not.toMatch(/[a-z]+_[a-z]+/);
  });
  it("보드 전용 케이스처럼 구멍이 이미 나 있으면 포트가 있어도 뚫을 구멍이 아니다. 자르는 단계가 있으면 뚫는 것으로 본다", () => {
    const form = { summary: "", shapes: [{ kind: "box", size: [100, 70, 30], position: [0, 0, 15] }], internals: [{ ref: "U1", position: [0, 0, 10], size: [85, 56, 17] }], features: [{ kind: "port", name: "USB-C 전원", facing: "back", position: [0, 35, 10], size: [12, 6] }] };
    const own = { ...region("off_the_shelf"), name: "공식 케이스 SC1160", why: "단자 구멍이 이미 뚫려 있어요" };
    const p = project({ components: [comp("U1", "board", "Raspberry Pi 5 4GB")], productForm: form, housing: { environment: { ...env, skinContact: false }, regions: [own] } } as never);
    expect(housingStatus(p).openings).toEqual([]);
    expect(ids(p).filter((id) => id.startsWith("cut-"))).toEqual([]);
    expect(housingDecideMarkdown(p)).toContain("뚫을 구멍이 없어요");
    const cutting = { ...p, assembly: { steps: [{ actions: [{ kind: "cut", target: "r1" }] }] } } as never;
    expect(housingStatus(cutting).openings).toHaveLength(1);
    expect(ids(cutting)).toContain("cut-drill");
    // 통에 넣는 것이고 뚫어야 한다고 적혀 있으면 그대로 뚫을 구멍이다
    const box = { ...p, housing: { ...p.housing!, regions: [{ ...own, name: "반찬통", why: "크기가 맞아요", holesReady: false }] } } as never;
    expect(housingStatus(box).openings).toHaveLength(1);
  });
});
