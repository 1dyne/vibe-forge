import { readFileSync } from "node:fs";
import path from "node:path";
import type { CircuitComponent, CircuitNet, HousingPlan, LocalProject, MakerProfile, ProductForm } from "../apps/web/lib/project-types";

// 만들기 가이드 테스트가 쓰는 프로젝트 둘.
// - 사만다 재고 저울: 시드(apps/web/lib/bench/sam-seed.json)의 회로·하우징·조립 가이드 그대로.
// - 자세 밴드: 몸에 차고 리튬 전지를 쓰는 납땜 프로젝트. 3D 프린트 두 조각.

type Seed = { calls: Array<{ tool: string; args: Record<string, any> }> };
const seed = JSON.parse(readFileSync(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as Seed;
const call = (tool: string) => seed.calls.find((c) => c.tool === tool)!.args;

const profile = (over: Partial<MakerProfile> = {}): MakerProfile => ({ tools: ["멀티미터", "납땜 도구"], toolsConfirmed: true, firmwareExperience: "none", coreBehavior: "", solderingSkill: "tried", printerAccess: "makerspace_have", ...over });
const base = (over: Partial<LocalProject>): LocalProject => ({ id: "00000000-0000-4000-8000-000000000001", name: "테스트", idea: "", oneLiner: "", stage: "workshop", designRevision: 1, slots: [], tasks: [], messages: [], build: null, lastAgentMode: "mock", createdAt: "2026-12-25T00:00:00.000Z", updatedAt: "2026-12-25T00:00:00.000Z", ...over });
const build = (board: string, components: CircuitComponent[], nets: CircuitNet[], behavior: string): LocalProject["build"] => ({
  status: "ready", checks: [], artifacts: [], createdAt: "2026-12-25T00:00:00.000Z", evaluator: { summary: "", hw: { verdict: "unknown", findings: [], requiredMeasurements: [] }, sw: { verdict: "unknown", findings: [], requiredRuns: [] } },
  blueprint: { title: board, board, supplyVoltage: 5, components, nets, enclosure: { widthMm: 80, depthMm: 50, heightMm: 20, wallMm: 2 }, firmware: { platform: "arduino", behavior, pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] }
});
const workflow = (p: MakerProfile): LocalProject["workflow"] => ({ phase: "workshop", profile: p, activeAgents: ["hw", "me"], circuitApprovedAt: "2026-12-25T00:00:00.000Z", mockupApprovedAt: "2026-12-25T00:00:00.000Z", sharedUpdates: [], purchases: {}, evidence: [] });

/** 사만다: 회로만 있을 때(조립 가이드·테스트 계획을 달그락이 아직 안 썼다). withAssembly면 시드의 조립 가이드와 테스트 계획도 넣는다 */
export function samProject(options: { withAssembly?: boolean; profile?: Partial<MakerProfile>; unprepared?: boolean } = {}): LocalProject {
  const blueprint = call("submit_circuit").blueprint;
  const plan = structuredClone(call("set_housing_plan").plan) as HousingPlan;
  if (options.unprepared) for (const r of plan.regions) delete r.prepared;
  const form = call("set_product_form").form as ProductForm;
  const project = base({
    name: "사만다 재고 저울", productForm: form,
    build: build(blueprint.board, blueprint.components, blueprint.nets, blueprint.behavior),
    housing: { ...plan, totals: { costKRW: null, timeHours: null, partial: true }, risks: [], updatedAt: "2026-12-25T00:00:00.000Z" },
    workflow: workflow(profile(options.profile))
  });
  if (options.withAssembly) {
    project.assembly = { ...call("set_assembly_guide").guide, updatedAt: "2026-12-25T00:00:00.000Z" };
    project.testPlan = { board: blueprint.board, cases: call("set_test_plan").cases, updatedAt: "2026-12-25T00:00:00.000Z" };
  }
  return project;
}

/** 자세 밴드: XIAO + IMU + 진동 모터 드라이버를 납땜하고, 리튬 전지를 잇고, 밴드 케이스 두 조각을 뽑는다 */
export function bandProject(over: { profile?: Partial<MakerProfile>; timeHours?: number | null } = {}): LocalProject {
  const components: CircuitComponent[] = [
    { ref: "U1", type: "board", valueOrModel: "XIAO ESP32C3", reason: "", connection: "solder", catalogId: "xiao-esp32c3" },
    { ref: "IMU1", type: "sensor", valueOrModel: "MPU-6050", reason: "", connection: "solder", catalogId: "mpu6050-gy521" },
    { ref: "DRV1", type: "actuator", valueOrModel: "DRV2605L", reason: "", connection: "solder", catalogId: "drv2605l-haptic" },
    { ref: "BT1", type: "power", valueOrModel: "LiPo 1셀 3.7V 전지", reason: "", connection: "solder", catalogId: "lipo-1s-jstph" }
  ];
  const nets: CircuitNet[] = [
    { name: "3V3", kind: "power", members: ["U1.3V3", "IMU1.VCC", "DRV1.VIN"] },
    { name: "GND", kind: "ground", members: ["U1.GND", "IMU1.GND", "DRV1.GND", "BT1.GND"] },
    { name: "SDA", kind: "signal", members: ["U1.D4", "IMU1.SDA", "DRV1.SDA"] },
    { name: "SCL", kind: "signal", members: ["U1.D5", "IMU1.SCL", "DRV1.SCL"] },
    { name: "BAT", kind: "power", members: ["U1.BAT+", "BT1.VBAT"] }
  ];
  const time = over.timeHours === undefined ? 1.5 : over.timeHours;
  const region = (id: string, name: string, shape: number, join: HousingPlan["regions"][number]["join"]): HousingPlan["regions"][number] => ({ id, name, role: "", shapeRefs: [shape], method: "print_fdm", why: "", material: { name: "PLA", thicknessMm: 2 }, join, toleranceMm: 0.3, outputs: [], process: [], costKRW: null, timeHours: time, feasible: "yes" });
  return base({
    name: "자세 밴드",
    scope: { domains: ["wearable", "lithium"] } as LocalProject["scope"],
    build: build("XIAO ESP32C3", components, nets, "등이 굽으면 진동으로 알려요. 바로 펴면 멈춰요."),
    productForm: { shape: [{ name: "케이스", primitive: "box", size: [60, 36, 14], position: [0, 0, 0] }, { name: "뚜껑", primitive: "box", size: [60, 36, 3], position: [0, 0, 14] }] } as unknown as ProductForm,
    housing: { summary: "", regions: [region("case", "케이스", 0, []), region("lid", "뚜껑", 1, [{ to: "case", method: "screw", detail: "M2 나사 4개" }])], environment: { indoorOutdoor: "both", water: "splash", heatSources: [], skinContact: true, childUse: false }, assemblyOrder: ["case", "lid"], totals: { costKRW: null, timeHours: null, partial: true }, risks: [], updatedAt: "2026-12-25T00:00:00.000Z" },
    power: { source: { kind: "battery", part: "LiPo 1셀", capacityMah: 400, voltage: 3.7 }, modes: [], regulatorEfficiency: 0.9, derating: 0.8, result: { avgCurrentMa: 0, peakCurrentMa: 0, hours: null, estimated: true, railWarnings: [] }, updatedAt: "2026-12-25T00:00:00.000Z" },
    workflow: workflow(profile(over.profile))
  });
}
