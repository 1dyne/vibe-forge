import type { AssemblyStep, LocalProject } from "../project-types";
import { firmwareOf, lastFlash, unanswered } from "../firmware-notes";
import { unitsOf, WIRED, type DesignUnit } from "../units";
import type { GuideStep } from "./types";

// 장치가 여럿인 설계(보드가 여럿이거나 같은 장치를 여러 대)를 장치 하나씩으로 나눠 본다. 계산만 한다.
//
// 장치 하나는 혼자 만들고 혼자 켜 본 뒤에 서로 잇는다. 그래서 만들기 순서는 장치마다 따로 짓는다(steps.ts의 deviceSteps).
// 단계 id의 끝에 '@장치'(같은 것이 여러 대면 '@장치#번호')를 붙인다: 앞부분은 보드 하나짜리와 같은 이름이다.

/** 단계 id의 장치 표시를 뗀 이름 */
export const baseId = (id: string): string => id.split("@")[0];
export const isFlashId = (id: string): boolean => baseId(id) === "flash";
/** 단계 id가 가리키는 장치와 그 가운데 한 대 */
export function deviceOf(id: string): { unitId?: string; instance?: string } {
  const at = id.split("@")[1]?.split("~")[0];
  if (!at) return {};
  const [unitId, instance] = at.split("#");
  return { unitId, ...(instance ? { instance } : {}) };
}

/** 장치마다 따로 짓는 설계인가. 선으로 이어진 장치들이나 어느 장치의 것도 아닌 부품이 있으면 회로 전체를 한 번에 본다 */
export function perDevice(project: Pick<LocalProject, "build">): DesignUnit[] | null {
  const b = project.build?.blueprint, units = b?.units ?? [];
  if (!b || !units.length || (units.length === 1 && units[0].count <= 1)) return null;
  if (units.some((u) => u.platform === "linux") || (b.links ?? []).some((l) => WIRED.includes(l.kind) || l.levelShifter || l.power)) return null;
  const owned = new Set(units.flatMap((u) => u.refs));
  return b.components.every((c) => owned.has(c.ref)) ? units : null;
}

const refsIn = (s: AssemblyStep) => [...s.place, ...s.wires.flatMap((w) => [w.from, w.to]).map((m) => m.split(".")[0])];
const LINKING = /무선|블루투스|와이파이|ESP-?NOW|서로/i;
/** 조립 가이드의 단계가 어느 장치의 것인지. "link"는 장치끼리 잇는 단계다. 적혀 있지 않으면 그 단계의 부품에서, 부품도 없으면 앞 단계에서 읽는다 */
export function guideOwners(project: Pick<LocalProject, "build" | "assembly">): string[] {
  const units = unitsOf(project.build?.blueprint), steps = project.assembly?.steps ?? [];
  let last = "";
  return steps.map((s) => {
    const byRef = units.find((u) => refsIn(s).some((r) => u.refs.includes(r)));
    const said = s.unit === "link" || units.some((u) => u.id === s.unit) ? s.unit! : byRef?.id;
    const named = units.filter((u) => s.title.includes(u.name));
    const owner = said ?? (LINKING.test(s.title) ? "link" : named.length === 1 ? named[0].id : last || units[0]?.id || "");
    if (owner !== "link") last = owner;
    return owner;
  });
}

/** 승인한 수정안으로 회로에서 빠진 부품을 아직 말하는 옛 조립 단계. 그대로 보이면 없는 부품을 꽂으라고 한다: 그 자리는 지금 회로에서 새로 짓는다 */
export function staleGuideStep(project: Partial<Pick<LocalProject, "build" | "assembly" | "revision">>, s: AssemblyStep): boolean {
  const now = new Set(project.build?.blueprint.components.map((c) => c.ref)), written = project.assembly?.updatedAt ?? "";
  const gone = (project.revision?.proposals ?? []).filter((p) => p.status === "approved" && (p.decidedAt ?? "") > written).flatMap((p) => p.previous?.build?.blueprint.components ?? []).filter((c) => !now.has(c.ref));
  if (!gone.length) return false;
  const refs = refsIn(s), kept = (project.build?.blueprint.components ?? []).map((c) => c.valueOrModel).join(" "), said = [s.title, s.action, ...(s.easy ?? [])].join(" ");
  return gone.some((c) => { if (refs.includes(c.ref)) return true; const word = /^[A-Za-z][A-Za-z0-9-]{2,}/.exec(c.valueOrModel)?.[0]; return !!word && said.includes(word) && !kept.includes(word); });
}

/** 장치 하나만 있는 프로젝트처럼 본 것. 몸체·연결·다른 장치의 부품은 들어 있지 않다. guide면 조립 가이드의 그 장치 단계도 담는다 */
export function deviceProject<P extends Partial<LocalProject> & Pick<LocalProject, "build">>(project: P, unit: DesignUnit, guide: boolean): P {
  const b = project.build!.blueprint, mine = new Set(unit.refs), own = (m: string) => mine.has(m.split(".")[0]);
  const owners = guide && project.assembly ? guideOwners(project as unknown as LocalProject) : [];
  const steps = guide ? (project.assembly?.steps ?? []).filter((s, i) => owners[i] === unit.id && !staleGuideStep(project, s)) : [];
  const { units: _u, links: _l, ...rest } = b;
  return {
    ...project,
    build: { ...project.build!, blueprint: { ...rest, title: unit.name, board: unit.board, components: b.components.filter((c) => mine.has(c.ref)), nets: b.nets.map((n) => ({ ...n, members: n.members.filter(own) })).filter((n) => n.members.length > 1), firmware: { ...b.firmware, ...unit.firmware } } },
    assembly: steps.length ? { ...project.assembly!, steps, parts: project.assembly!.parts.filter((p) => mine.has(p.ref)) } : undefined,
    testPlan: project.testPlan ? { ...project.testPlan, cases: project.testPlan.cases.filter((c) => !c.id.startsWith("bg-") && c.unit === unit.id) } : undefined,
    // 전지는 장치를 켜 본 뒤에 잇는다: 첫 전원은 USB다
    housing: undefined, productForm: undefined, preciseMockup: undefined, power: undefined, swInterface: undefined, buildGuide: undefined
  };
}

/** 이 '코드 올리기' 단계의 보드에 코드를 올린 기록이 있는가 */
export function flashedAt(project: Pick<LocalProject, "firmware">, stepId: string): boolean {
  const { unitId, instance } = deviceOf(stepId);
  return firmwareOf(project as LocalProject).flashes.some((f) => f.ok && (!unitId || (f.unitId === unitId && (!instance || f.instance === instance))));
}
/** 올렸지만 사람이 아직 결과를 보고 답하지 않았다: 올리자마자 다음 단계로 넘어가면 됐는지 못 본다 */
export function flashHeld(project: Pick<LocalProject, "firmware">, stepId: string): boolean {
  const { unitId, instance } = deviceOf(stepId);
  return unanswered(lastFlash(project, unitId, instance));
}
/** 이 '코드 올리기' 단계에서 올리고 '됐어요'까지 눌렀는가 */
export function flashAnswered(project: Pick<LocalProject, "firmware">, stepId: string): boolean {
  const { unitId, instance } = deviceOf(stepId);
  return lastFlash(project, unitId, instance)?.check?.answer === "ok";
}
/** 이 단계의 장치에 올린 기록이 있는가(코드 올리기 말고 다른 단계를 물을 때) */
export const deviceFlashed = (project: Pick<LocalProject, "firmware">, step: Pick<GuideStep, "id">): boolean => !!deviceOf(step.id).unitId && flashedAt(project, step.id);
