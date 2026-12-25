import { readFileSync } from "node:fs";
import path from "node:path";
import type { HousingPlan, LocalProject, MakerProfile, ProductForm } from "../apps/web/lib/project-types";

// 만들기 가이드 테스트가 쓰는 프로젝트 둘.
// - 사만다 재고 저울: 시드(apps/web/lib/bench/sam-seed.json)의 회로·하우징·조립 가이드 그대로.
// - 자세 밴드: 몸에 차고 리튬 전지를 쓰는 납땜 프로젝트. 3D 프린트 두 조각.

type Seed = { calls: Array<{ tool: string; args: Record<string, any> }> };
const seed = JSON.parse(readFileSync(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as Seed;
const call = (tool: string) => seed.calls.find((c) => c.tool === tool)!.args;
import { demoBandProject, demoBase as base, demoBuild as build, demoProfile as profile, demoWorkflow as workflow } from "../apps/web/lib/build-guide/demo";

export const bandProject = demoBandProject;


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
