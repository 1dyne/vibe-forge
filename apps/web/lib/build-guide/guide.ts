import type { LocalProject, RuleCheck, TestCase } from "../project-types";
import { mergeSafety } from "../safety";
import { previousBlueprint } from "../carry-over";
import { deviceCodeMade, wantsHelper } from "../linux-device";
import { isPrintService } from "../print-way";
import { unitsOf } from "../units";
import { deviceFlashed, flashAnswered, flashedAt, flashHeld, isFlashId } from "./devices";
import { powerBasis } from "../power-switch";
import { stepDiagram } from "./diagram";
import { minutesText, printJobs } from "./print-estimate";
import { uploadsHere, waitText } from "./finish";
import { deriveSessions, eachMinutes, workOf, type SessionOptions, type WorkItem } from "./sessions";
import { codeStateOf, type CodeState } from "./code-state";
import { linkedCards } from "./step-cards";
import { personStep } from "./see-words";
import { carryResults, connectWay, guideOnlyParts, type ConnectWay } from "./connect-way";
import { generateSteps } from "./steps";
import { codePostponed, codeUploaded, stepFinished } from "./postpone";
import { applyEdits, personFindings, unusedPieces, type FoundView } from "./own-steps";
import { effectiveSteps, symptomsFor } from "./stuck";
import { labelSafety } from "./safety-test";
import { carrySplit, carryUnits, madeKey, repeatText, repeatView, restingSteps, safeKey, soldKey, type RepeatView } from "./repeat";
import { batchView, onKey, placeLines, placeRows, type BatchView, type PlaceRow } from "./place-board";
import { placeForms, placesOf, type PlaceForm } from "../unit-places";
import { ticksOf } from "./solder-plan";
import { cutText, withCuts } from "./wire-cut";
import type { BuildGuide, BuildGuideRecord, BuildSession, GuideFinding, GuideState, GuideStep, Outcome, Readiness, StepRecord, StepStatus, StuckReport, StuckSymptom } from "./types";

// 만들기 가이드를 만들고, 비어 있지 않게 지키고, 화면에 줄 모양으로 바꾼다. 계산만 한다(Node 모듈 없음).
//
// 가이드는 AI를 기다리지 않는다. 회로 기록과 하우징 계획만 있으면 서버가 바로 만든다(deriveBuildGuide).
// 달그락이 조립 가이드·테스트 계획을 쓰면 그것을 따라 다시 만든다(지문 basis가 달라지므로).
// 사람이 한 기록(끝남·막힘·고치기 단계)은 다시 만들어도 같은 단계 id에 남는다.

type P = LocalProject;

function hash(text: string): string {
  let h = 0;
  for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0;
  return (h >>> 0).toString(16);
}

function printWhereOf(project: P, hasJobs: boolean): BuildGuide["print"]["where"] {
  if (!hasJobs) return "none";
  const access = project.workflow?.profile.printerAccess;
  // 프린터가 있는지 답하지 않았어도 설계도가 출력 대행을 산다고 적었으면 맡기는 것이다
  if ((!access || access === "none") && project.buildPlan?.modules?.some((m) => isPrintService(m.part))) return "service";
  return access === "own" ? "home" : access === "service" ? "service" : "makerspace";
}

/** 리눅스 컴퓨터의 단계가 읽는 것: 기기 이름·잇는 방법, 프로그램이 만들어졌는지, 도우미를 돌리는 기기인지 */
function linuxBasis(project: P) {
  if (!unitsOf(project.build?.blueprint).some((u) => u.platform === "linux")) return undefined;
  return [Object.entries(project.unitSetup ?? {}).map(([id, u]) => [id, u.linux]), deviceCodeMade(project), project.codeSpace?.firmware.about, wantsHelper(project), project.buildPlan?.setupItems?.map((x) => x.item)];
}

/** 보드용 무료 프로그램을 처음 까는 시간(어림). 이 화면에서 바로 올리는 보드에는 들지 않는다 */
const SETUP_MINUTES = 30;

/** 달그락이 가이드를 고친 것. 없으면 지문에 자리가 없다(고치지 않은 가이드는 다시 만들지 않는다) */
const ownBasis = (project: P) => { const s = project.buildGuide?.state; return s?.edits?.length || Object.keys(s?.overrides ?? {}).length ? [s!.edits, s!.overrides] : undefined; };

/** 가이드의 지문. 회로·조립 가이드·하우징·준비물·테스트 계획이 바뀌면 달라진다 */
export function guideBasis(project: P): string {
  const profile = project.workflow?.profile;
  return hash(JSON.stringify({
    v: 24, places: placesOf(project).filter((x) => x.named && x.instance).map((x) => x.name), files: (project.uploads ?? []).map((u) => u.regionId ?? "").filter(Boolean).sort(), linux: linuxBasis(project), minutes: project.buildGuide?.options?.sessionMinutes, method: project.buildPlan?.connection.method, carry: previousBlueprint(project)?.version,
    plan: project.buildPlan?.modules?.map((m) => m.part), components: project.build?.blueprint.components, nets: project.build?.blueprint.nets, behavior: project.build?.blueprint.firmware?.behavior, units: project.build?.blueprint.units?.map((u) => [u.id, u.name, u.count, u.refs, u.instances.map((i) => i.id + i.label), u.firmware.behavior, u.upload.method]), links: project.build?.blueprint.links?.map((l) => [l.id, l.from, l.to, l.kind]), base: project.assembly?.base.kind,
    assembly: project.assembly?.steps, parts: project.assembly?.parts.map((p) => [p.ref, p.catalogId]),
    regions: project.housing?.regions.map((r) => [r.id, r.name, r.method, r.join, r.easy, r.prepared, r.timeHours, r.shapeRefs, r.material.thicknessMm]), order: project.housing?.assemblyOrder, printer: project.housing?.printer?.bedMm,
    edits: ownBasis(project), own: project.bodyDesign?.updatedAt, shape: project.productForm?.shape, inner: project.productForm?.internals, features: project.productForm?.features, power: project.power?.source, off: powerBasis(project as LocalProject), domains: project.scope?.domains, skin: project.housing?.environment.skinContact,
    tools: profile?.tools, confirmed: profile?.toolsConfirmed, skill: profile?.solderingSkill, printer2: profile?.printerAccess, spaces: profile?.makerspaces?.map((m) => m.maxPrintMm),
    tests: (project.testPlan?.cases ?? []).filter((c) => !c.id.startsWith("bg-")).map((c) => [c.id, c.stage, c.title, c.do, c.expect])
  }));
}

/** 회로 기록·하우징 계획에서 가이드를 만든다. 만들 것이 없으면 단계와 자리가 빈 가이드가 나온다(checkReadiness가 막는다) */
export function deriveBuildGuide(project: P, options: Partial<SessionOptions> = {}, now = new Date().toISOString()): BuildGuide {
  const jobs = printJobs(project);
  const where = printWhereOf(project, jobs.length > 0);
  const { steps: made, source, notes } = generateSteps(project, jobs, where);
  const { steps: edited, findings } = applyEdits(project, made, project.buildGuide?.state), steps = withCuts(project, edited).map(labelSafety);
  const absent = guideOnlyParts(project);
  findings.push(...unusedPieces(project, steps));
  if (absent.length) findings.push({ code: "guide_only_part", level: "must", message: `회로에 없는 부품이 있어요: ${absent.join(", ")}. 납땜 단계에 나오지 않으니, 잇기 전에 대장에게 배선을 물어봐 주세요.` });
  const sessions = deriveSessions(steps, where === "service" ? [] : jobs, { printWhere: where, ...options });
  const totalMinutes = jobs.length && jobs.every((j) => j.minutes != null) ? jobs.reduce((sum, j) => sum + j.minutes!, 0) : null;
  const way = connectWay(project);
  return { version: 1, ...(way ? { way } : {}), basis: guideBasis(project), generatedAt: now, source, sessions, steps, print: { jobs, totalMinutes, where }, notes, ...(findings.length ? { findings } : {}) };
}
/** 서버가 만든 그대로의 단계(달그락이 고친 것을 얹기 전). 고치기 도구가 여기서 시작한다 */
export function serverSteps(project: P): GuideStep[] { const jobs = printJobs(project); return generateSteps(project, jobs, printWhereOf(project, jobs.length > 0)).steps; }

export const emptyState = (now = new Date(0).toISOString()): GuideState => ({ results: {}, stuck: [], fixes: [], startedAt: null, updatedAt: now });

const blocking = (checks: RuleCheck[] | undefined) => (checks ?? []).filter((c) => c.verdict === "fail" && c.severity === "blocked");

/** 빈 만들기 화면을 보이지 않는다: 가이드가 사람이 따라 할 만큼 차 있는지 본다 */
export function checkReadiness(project: P, guide: BuildGuide | null): Readiness {
  const wait = "설계를 마무리하고 있어요.";
  const hasCircuit = !!project.build?.blueprint.components.length;
  const hasHousing = !!project.housing?.regions.length || !!project.bodyDesign;
  if (!hasCircuit && !hasHousing) return { ok: false, code: "no_design", internal: "회로(build.blueprint)도 하우징 계획(housing.regions)도 없어 만들 단계가 없다.", agentNext: "submit_circuit으로 회로를 저장하거나 set_housing_plan으로 하우징을 저장한 뒤 get_build_guide를 다시 부른다.", personLine: wait };
  const blocked = blocking(project.build?.checks);
  if (blocked.length) return { ok: false, code: "circuit_blocked", internal: `회로 검사에 꼭 고쳐야 할 문제가 ${blocked.length}건 있다: ${blocked.map((c) => c.id).join(", ")}`, agentNext: "회로를 고쳐 submit_circuit으로 다시 제출한다. 틀린 배선으로 조립 단계를 보이지 않는다.", personLine: "회로를 고치고 있어요." };
  if (!guide || !guide.sessions.length || !guide.steps.length) return { ok: false, code: "no_sessions", internal: `단계 ${guide?.steps.length ?? 0}개, 자리 ${guide?.sessions.length ?? 0}개. ${guide?.notes.join(" ") ?? "가이드가 없다."}`, agentNext: hasCircuit ? "회로의 연결(nets)이 비어 있는지 본다. 비어 있으면 submit_circuit으로 연결을 넣고, 아니면 set_assembly_guide로 조립 가이드를 쓴다." : "set_housing_plan의 부위에 고정 방법(join)이나 쉬운 순서(easy)를 넣는다.", personLine: wait };
  const ids = new Set(guide.steps.map((s) => s.id));
  const emptySession = guide.sessions.find((s) => !s.stepIds.length || s.stepIds.some((id) => !ids.has(id)));
  if (emptySession) return { ok: false, code: "empty_session", internal: `${emptySession.title}에 단계가 없거나 없는 단계를 가리킨다.`, agentNext: "get_build_guide를 다시 불러 가이드를 새로 만든다. 그래도 같으면 set_assembly_guide로 조립 가이드를 쓴다.", personLine: wait };
  const noOutcome = guide.sessions.find((s) => !s.outcome.length);
  if (noOutcome) return { ok: false, code: "no_outcome", internal: `${noOutcome.title}의 작업 목표가 비어 있다.`, agentNext: "get_build_guide를 다시 불러 가이드를 새로 만든다.", personLine: wait };
  const thin = (project.buildGuide?.guide === guide ? effectiveSteps(guide, project.buildGuide.state) : guide.steps).find((s) => !s.action.trim() || !s.keep && !s.doneLook.trim() || !s.keep && ((s.kind === "solder" || s.kind === "wire") && !s.connections.length));
  if (thin) return { ok: false, code: "step_incomplete", internal: `단계 ${thin.id}에 할 일·된 모습 가운데 빈 것이 있거나 핀이 없다.`, agentNext: `refine_build_step으로 ${thin.id}의 빈 칸을 채운다.`, personLine: wait };
  // 달그락이 확인 단계를 뺀 것은 빈 화면이 아니라 사람에게 보이는 알림(findings)으로 말한다
  if (hasCircuit && !guide.findings?.length && !guide.steps.some((s) => s.kind === "check")) return { ok: false, code: "no_tests", internal: "회로가 있는데 중간 테스트(check) 단계가 하나도 없다.", agentNext: "set_test_plan으로 테스트 계획을 저장한 뒤 get_build_guide를 다시 부른다.", personLine: wait };
  return { ok: true };
}

/** 예전 '테스트' 자리도 비지 않게, 가이드의 확인 단계에서 테스트 계획을 만든다(달그락이 쓴 계획이 없을 때만) */
export function testCasesFrom(guide: BuildGuide): TestCase[] {
  return guide.steps.filter((s) => s.check).slice(0, 30).map((s, i) => ({
    id: `bg-${i + 1}`, stage: Math.min(20, i + 1), title: s.title.slice(0, 80), setup: (s.check!.guards.length ? "앞 단계를 끝낸 뒤에 해요." : "전원을 뺀 상태에서 시작해요.").slice(0, 300), do: s.action.slice(0, 300), expect: { observe: s.check!.expect.slice(0, 200) }
  }));
}

/**
 * 가이드가 없거나 설계가 바뀌었으면 다시 만든다. 사람의 기록은 남긴다. 프로젝트를 고친다(mutateProject 안에서 부른다).
 * 테스트 계획과 안전 검토가 비어 있으면 함께 채운다(있는 것은 건드리지 않는다).
 */
export function ensureBuildGuide(project: P, now = new Date().toISOString()): { changed: boolean; readiness: Readiness } {
  const basis = guideBasis(project);
  let changed = false;
  if (!project.buildGuide || project.buildGuide.guide.basis !== basis) {
    const options = project.buildGuide?.options;
    const guide = deriveBuildGuide(project, options?.sessionMinutes ? { sessionMinutes: options.sessionMinutes } : {}, now);
    // 잇는 방식이 바뀌었으면 끝낸 기록을 새 단계 이름으로 옮긴다. 방식을 적기 전에 만든 가이드는 늘 꽂아 보는 순서였다
    const old = project.buildGuide, moved = guide.way && old && (old.guide.way ?? "breadboard") !== guide.way;
    const state = !old ? emptyState(now) : moved ? carryResults(old.state, guide.way!) : old.state;
    if (old) carrySplit(old.guide, guide, state);
    carryGroups(guide, state);
    // 사라진 단계 앞에 끼워 둔 고치기 단계는 버린다
    const ids = new Set(guide.steps.map((s) => s.id));
    state.fixes = state.fixes.filter((f) => ids.has(f.beforeId));
    project.buildGuide = { guide, state, ...(options ? { options } : {}) };
    changed = true;
  }
  const readiness = checkReadiness(project, project.buildGuide.guide);
  if (readiness.ok) {
    const guide = project.buildGuide.guide;
    if (!project.testPlan?.cases.length && project.build) {
      const cases = testCasesFrom(guide);
      if (cases.length) { project.testPlan = { board: project.build.blueprint.board || "보드 미정", cases, updatedAt: now }; changed = true; }
    }
    if (!project.safety) { const safety = mergeSafety([], project); if (safety.items.length) { project.safety = safety; changed = true; } }
  }
  return { changed, readiness };
}

/** 선 하나 한 단계로 하던 기록을 묶음으로 옮긴다: 대신하는 단계를 모두 끝냈으면 끝난 것이고, 막힘은 그 선이 든 묶음에 남는다. 일부만 끝낸 것은 표에서 끝낸 줄로 보인다(ticksOf) */
function carryGroups(guide: BuildGuide, state: GuideState): void {
  carryUnits(guide, state);
  for (const s of guide.steps) if (s.repeat && !state.results[s.id]) { const v = repeatView(s, state)!, at = Object.entries(state.ticks ?? {}).filter(([k]) => /^(safe|made):/.test(k)).map(([, t]) => t).sort().at(-1); if (v.made === v.total) state.results[s.id] = { status: "done", at: at ?? state.updatedAt, by: "person", attempts: 0 }; }
  for (const s of guide.steps) if (s.was?.length && !state.results[s.id]) {
    const old = s.was.map((id) => state.results[id]); if (!old.every((r) => r?.status === "done")) continue;
    const last = old.reduce((a, b) => (a.at > b.at ? a : b)); state.results[s.id] = { status: "done", at: last.at, by: last.by, attempts: 0 };
  }
  const ids = new Set(guide.steps.map((s) => s.id)), home = (id: string) => (ids.has(id) ? id : (guide.steps.find((s) => s.was?.includes(id) && state.results[s.id]?.status !== "done") ?? guide.steps.find((s) => s.was?.includes(id) || s.repeat?.units.some((u) => [...u.past.solder, ...u.past.battery].flat().includes(id))))?.id ?? id);
  for (const x of state.stuck) if (x.status === "open") { const to = home(x.stepId); if (to !== x.stepId) { if (state.results[x.stepId]?.status === "stuck") state.results[to] = { ...state.results[x.stepId] }; x.stepId = to; } }
  for (const f of state.fixes) f.beforeId = home(f.beforeId);
}
/** 묶음 안의 한 자리(구멍, 자른 선, 한 대)를 끝냈다고 적거나 지운다 */
export function tickStep(record: BuildGuideRecord, stepId: string, key: string, on: boolean, now = new Date().toISOString()): GuideState {
  const target = effectiveSteps(record.guide, record.state).find((s) => s.id === stepId);
  const mate = target?.repeat?.units.find((u) => (target.repeat!.battery ? madeKey(u) === key : safeKey(u) === key || soldKey(u) === key)), lit = !!target?.turnOn?.some((x) => onKey(x.key) === key);
  if (!target || (!mate && !lit && !target.join?.holes.some((x) => x.key === key))) throw new GuideError("그 자리를 찾지 못했어요.");
  const next: GuideState = structuredClone(record.state), ticks = { ...next.ticks };
  // 전지는 그 한 대의 안전 테스트 뒤에만 잇는다. 안전 테스트를 지우면 전지 표시도 지운다
  if (mate && on && key === madeKey(mate) && !ticks[safeKey(mate)]) throw new GuideError(`${mate.label}: 안전 테스트를 먼저 해요.`);
  if (on) ticks[key] = now; else if (mate) { ticks[key] = ""; if (key !== madeKey(mate)) for (const k of [safeKey(mate), madeKey(mate)]) if (k in ticks) ticks[k] = ""; } else delete ticks[key];
  // 쉬던 되풀이를 다시 시작했다
  if (mate && on && next.repeats?.[stepId]?.rested) { const { [stepId]: _r, ...rest } = next.repeats; next.repeats = rest; }
  return { ...next, ticks, startedAt: next.startedAt ?? now, updatedAt: now };
}

/** 체크한 것을 한 번에 적는다. 하나라도 적을 수 없으면 아무것도 적지 않는다. finish면 할 것을 다 했을 때 그 단계도 끝낸다(다음을 또 누르지 않게) */
export function tickSteps(record: BuildGuideRecord, stepId: string, items: Array<{ key: string; on: boolean }>, finish = false, now = new Date().toISOString()): GuideState {
  let state = record.state;
  for (const x of items) state = tickStep({ ...record, state }, stepId, x.key, x.on, now);
  const target = finish && items.some((x) => x.on) ? effectiveSteps(record.guide, state).find((s) => s.id === stepId) : undefined; if (!target) return state;
  const v = repeatView(target, state), all = v ? v.made > 0 && v.made >= v.until && !v.rested : !!target.turnOn?.every((x) => state.ticks?.[onKey(x.key)]);
  // 멈춰 둔 단계는 끝내지 않는다. 체크한 것은 남는다
  if (all) try { return recordStep({ ...record, state }, stepId, "done", "person", undefined, now); } catch (error) { if (!(error instanceof GuideError)) throw error; }
  return state;
}

/** 되풀이 단계에서 오늘 몇 개를 더 만들지 정한다. 나머지는 끝난 것으로 적지 않는다 */
export function planRepeat(record: BuildGuideRecord, stepId: string, today: number, now = new Date().toISOString()): GuideState {
  const target = record.guide.steps.find((s) => s.id === stepId), v = target && repeatView(target, record.state);
  if (!v) throw new GuideError("그 단계를 찾지 못했어요.");
  return { ...structuredClone(record.state), repeats: { ...record.state.repeats, [stepId]: { until: Math.min(v.total, v.made + Math.max(1, Math.round(today))) } }, updatedAt: now };
}

/** 다시 만들 필요가 있는지(읽기만 하는 자리에서 먼저 본다) */
export const guideStale = (project: P) => !project.buildGuide || project.buildGuide.guide.basis !== guideBasis(project) || (!project.testPlan?.cases.length && !!project.build) || !project.safety;

export class GuideError extends Error {}

/** 단계의 결과를 적는다: 끝남 / 건너뜀 / 다시 */
export function recordStep(record: BuildGuideRecord, stepId: string, status: "done" | "skipped" | "redo", by: "person" | "agent", note?: string, now = new Date().toISOString()): GuideState {
  const steps = effectiveSteps(record.guide, record.state);
  const target = steps.find((s) => s.id === stepId);
  if (!target) throw new GuideError("그 단계를 찾지 못했어요.");
  const next: GuideState = structuredClone(record.state);
  const again = status === "done" ? repeatView(target, record.state) : null;
  if (again && again.made < again.total) {
    if (again.made < again.until || again.rested) throw new GuideError(`아직 ${again.until - again.made}개가 남았어요. 한 대마다 ${target.repeat!.battery ? "전지를" : "안전 테스트를"} 눌러 표시해요.`);
    // 오늘 정한 만큼 했다: 끝난 것으로 적지 않고 쉰다. 다른 일을 다 하면 다시 나온다
    return { ...next, repeats: { ...next.repeats, [stepId]: { until: again.until, rested: true } }, startedAt: next.startedAt ?? now, updatedAt: now };
  }
  const prev = next.results[stepId];
  if (prev?.status === "stuck" && status === "done" && next.stuck.some((s) => s.stepId === stepId && s.status === "open" && s.adapted === "stopped")) throw new GuideError("멈춰 둔 단계예요. 대장의 답을 받은 뒤에 이어 가요.");
  if (status === "skipped" && (target.repeat || (target.kind === "check" && (target.id.startsWith("check:short") || target.id.startsWith("check:polarity")))) && !note?.trim()) throw new GuideError("전원을 넣기 전 확인은 그냥 건너뛸 수 없어요. 건너뛰는 까닭을 적어 주세요.");
  next.results[stepId] = { status, at: now, by, attempts: (prev?.attempts ?? 0) + (status === "redo" ? 1 : 0), ...(note?.trim() ? { note: note.trim().slice(0, 300) } : {}) };
  // 납땜 카드를 까닭을 적고 건너뛰면 그 전지 카드도 함께다: 안전 테스트를 안 한 것에 전지를 잇게 하지 않는다
  if (status === "skipped" && target.repeat && !target.repeat.battery) { const cell = steps.find((s) => s.repeat?.battery && s.id === target.id.replace(/#rest$/, "#power")); if (cell && !next.results[cell.id]) next.results[cell.id] = { ...next.results[stepId] }; }
  // 끝냈으면 그 단계에 열려 있던 막힘도 닫는다
  if (status === "done") for (const s of next.stuck) if (s.stepId === stepId && s.status === "open") { s.status = "resolved"; s.resolvedAt = now; s.resolvedBy = by; s.resolution = s.resolution ?? "다시 해서 됐어요."; }
  next.startedAt = next.startedAt ?? now;
  next.updatedAt = now;
  return next;
}

export type StepView = GuideStep & { status: StepStatus; record: StepRecord | null; number: number; /** 코드 올리기를 미뤄서 기다리는 단계 */ waiting?: boolean; /** 이 단계 안에서 끝낸 자리들 */ ticks?: ReturnType<typeof ticksOf>; /** 되풀이 단계: 한 대마다 어디까지 했는지 */ again?: RepeatView; /** 오늘은 여기까지 하고 나중에 이어서 할 단계 */ resting?: boolean; /** '자세히'에 접는 개발자 말 */ more?: string[]; /** 코드 올리기: 이 보드에 올린 기록이 어떤지. 목록·표·장치 고르기가 모두 이것을 읽는다 */ code?: CodeState; /** 되풀이를 여러 날에 나눴을 때, 이 날에 남은 개수 */ today?: number };
export type SessionView = Omit<BuildSession, "stepIds" | "breakReason"> & { steps: StepView[]; /** 남은 일의 시간(분) */ left: number; done: number; total: number; status: "done" | "now" | "later" };
export type CurrentView = { step: StepView; total: number; sessionId: string; picture: string; symptoms: StuckSymptom[]; stuck: StuckReport | null; /** 이 단계에서 처음 쓰는데 없다고 답한 도구. 그 뒤 단계에서는 다시 말하지 않는다 */ missing?: string[]; next: { title: string; kind: GuideStep["kind"] } | null };
export type BuildView =
  | { state: "blocked"; code: Exclude<Readiness, { ok: true }>["code"]; personLine: string }
  | { state: "ready"; /** 잇는 방식. 고를 것이 없는 설계면 자리도 없다 */ way?: ConnectWay; /** 고친 가이드의 검사 결과. 없으면 자리도 없다 */ findings?: GuideFinding[]; /** 그 가운데 사람에게 보일 것. 달그락만 볼 것은 빠져 있다 */ found?: FoundView; /** 단계와 같은 일인 맡긴 카드: 카드 id → 단계 id */ cards?: Record<string, string>; /** 모든 단계를 차례대로 한 번씩. sessions에는 여러 날에 나눈 되풀이가 날마다 나온다 */ steps: StepView[]; /** 코드 올리기를 미뤄 두었다 */ postponed?: boolean; sessions: SessionView[]; /** 자리마다 어디까지 됐는지. 장치가 하나면 없다 */ places?: PlaceRow[]; /** 지금 몰아서 하는 일 */ batch?: BatchView; /** 번호마다 이름을 붙이는 목록 */ names?: PlaceForm[]; today: { sessionId: string; title: string; where: BuildSession["where"]; outcome: Outcome[]; /** 끝낸 단계 / 모든 단계. 만들기 화면의 진행 숫자는 이것 하나다 */ done: number; total: number; minutes: number; /** 오늘 남은 시간(분) */ left: number; /** 오늘 하는 일 */ work?: string; /** 손을 놓고 기다리는 시간(분). 조립 시간에 넣지 않는다 */ waitLeft?: number; /** 처음 한 번만 드는 프로그램 까는 시간(분, 어림). 조립 시간에 넣지 않는다 */ setup?: number; /** 그 시간을 단계의 글과 같은 말로 */ waitText?: string | null; /** 이 자리에 챙길 도구 */ tools: string[]; /** 그 가운데 가지고 있다고 답하지 않은 것 (도구를 아직 확인하지 않았으면 비어 있다) */ missingTools: string[]; print: { minutes: number | null; finishesHere: boolean; started: boolean } | null } | null; current: CurrentView | null; finished: boolean; openStuck: StuckReport[] };

// 도구 이름은 가이드와 제작 프로필이 다르게 적는다(인두·실납 ↔ 납땜 도구). 같은 것으로 본다
const TOOL_GROUP: Array<[RegExp, RegExp]> = [[/인두|실납|납땜/, /납땜|인두|solder/i], [/멀티미터|테스터/, /멀티미터|테스터|multimeter/i], [/3D ?프린터/, /3D ?프린터|printer/i]];
// 쓰고 없어지는 것·흔한 것은 '없는 도구'로 세지 않는다
// 도구가 아니라 사서 쓰는 것(부품·소모품): 브레드보드는 살 것 목록의 부품이다
const NOT_A_TOOL = /필라멘트|테이프|케이블|접착제|본드|나사|헤더|전선|점퍼|브레드보드|빵판|벨크로|밴드|컴퓨터|노트북|휴대전화|휴대폰|스마트폰|충전기|천$|가위|펜|^자$/;
/** 이 자리에 필요한 도구 가운데 사람이 가지고 있다고 답하지 않은 것. 도구를 아직 확인하지 않았으면 모른다(빈 목록) */
export function missingTools(tools: string[], profile: { tools: string[]; toolsConfirmed: boolean } | undefined | null, where: BuildSession["where"] = "home"): string[] {
  if (!profile?.toolsConfirmed) return [];
  const norm = (t: string) => t.toLowerCase().replace(/\s+/g, "");
  const owns = (tool: string) => profile.tools.some((o) => { const group = TOOL_GROUP.find(([need]) => need.test(tool)); return group ? group[1].test(o) : norm(o).includes(norm(tool)) || norm(tool).includes(norm(o)); });
  // 메이커스페이스에서 하는 자리의 프린터는 거기 것을 쓴다
  return tools.filter((t) => t.trim() && !NOT_A_TOOL.test(t) && !(where === "makerspace" && /3D ?프린터/.test(t)) && !owns(t));
}

/** 되풀이 카드의 이름은 남은 수를 말한다 */
const againView = (s: GuideStep, state: GuideState, status: StepStatus): Partial<StepView> => { const v = repeatView(s, state)!, left = v.total - v.made; /* 수는 남은 것 하나로 센다: 이름·시간·자리 이름이 모두 이 수다 */ return { again: v, title: `${s.repeat!.battery ? "전지" : "같은 작업"} ${status === "done" || !left ? `${v.total}개` : `${left}개 남음`}`, ...(left && status !== "done" ? { minutes: Math.round(eachMinutes(s) * left) } : {}) }; };
/** 화면에 줄 모양. 비어 있으면 blocked로만 나간다(빈 ready는 없다) */
/** 지금 사정에 맞는 글: 코드를 미뤘으면 미룬 사람의 글로, 몸체에 넣은 뒤에 올리면 그 자리의 글과 그림으로 */
export function nowText(s: GuideStep, now: { postponed: boolean; inBody: boolean }): GuideStep {
  if (s.closed && now.inBody) return { ...s, atBody: true, action: s.closed.lines[0], lines: s.closed.lines, ...(s.closed.views || s.closed.view ? { views: s.closed.views ?? s.closed.lines.map(() => s.closed!.view!) } : {}) };
  // 코드를 올린 뒤에야 하는 단계에는 "코드를 올린 뒤에 켜져요"라고 말하지 않는다
  return now.postponed && s.later && !s.needsCode ? { ...s, ...s.later, ...(s.later.lines ? { action: s.later.lines[0] } : {}) } : s;
}
export function viewBuildGuide(project: P, why?: Map<string, string>): BuildView {
  const record = project.buildGuide ?? null;
  const readiness = checkReadiness(project, record?.guide ?? null);
  if (!readiness.ok) return { state: "blocked", code: readiness.code, personLine: readiness.personLine };
  const { guide, state } = record!, way = connectWay(project);
  const all = effectiveSteps(guide, state);
  let n = 0;
  const postponed = codePostponed(project), uploaded = codeUploaded(project);
  // 몸체를 하나라도 맞추기 시작했으면 보드는 몸 안에 있다: 늦은 코드 올리기는 그 자리에서 한다
  const inBody = all.some((s) => (s.kind === "housing" || s.kind === "close") && state.results[s.id]?.status === "done");
  const resting = restingSteps(all, state);
  const views: StepView[] = all.map((raw) => { const s = nowText(raw, { postponed: postponed && !uploaded, inBody: inBody && state.results[raw.id]?.status !== "done" }); const saved = state.results[s.id]?.status ?? "todo", flash = isFlashId(s.id) && !s.role && saved !== "done", status: StepStatus = flash && (flashAnswered(project, s.id) || (saved === "skipped" && flashedAt(project, s.id) && !flashHeld(project, s.id))) ? "done" : flash && saved === "skipped" && flashHeld(project, s.id) ? "todo" : saved; return { ...personStep(s), status, record: state.results[s.id] ?? null, number: ++n, ...(flash || (isFlashId(s.id) && !s.role) ? { code: codeStateOf(project, s.id, status === "done") } : {}), ...(s.join ? { ticks: ticksOf(s, state) } : s.turnOn ? { ticks: { half: [], on: s.turnOn.map((x) => onKey(x.key)).filter((k) => !!state.ticks?.[k]) } } : {}), ...(s.repeat ? againView(s, state, status) : {}), ...(resting.has(s.id) && status !== "done" ? { resting: true } : {}), ...(postponed && s.needsCode && status === "todo" && !deviceFlashed(project, s) ? { waiting: true } : {}) }; });
  const isDone = (s: StepView) => stepFinished(s, s.status, postponed, project);
  // 코드를 미뤘으면 코드가 필요 없는 단계를 먼저 한다. 그것이 없으면 코드 올리기로 돌아온다
  // 쉬는 되풀이는 다른 할 일이 하나도 없을 때 다시 나온다
  const undone = views.filter((s) => !isDone(s)), awake = undone.filter((s) => !s.resting), left = awake.length ? awake : undone, free = left.filter((s) => !s.waiting && (!isFlashId(s.id) || (!!s.unit && flashedAt(project, s.id))));
  const pending = postponed ? (free.length ? free : left) : left;
  // 기계 줄(출력 걸기, 충전)은 걸어 두면 끝이라 순서대로 지나가고, 지금 할 일은 맨 앞의 안 끝난 단계다
  const current = pending[0] ?? null;
  // 몸체까지 다 하고 미룬 코드로 돌아왔다: 목표는 첫째 날의 것이 아니라 지금 남은 일이다
  const resumed = !!current && Object.entries(state.results).some(([id, r]) => isFlashId(id) && r.status === "skipped") && (isFlashId(current.id) || (current.needsCode && uploaded)) && views.some((s) => s.number > current.number && isDone(s));
  const sessions = daysOf(project, record!, views, { isDone, resting, free: postponed && free.length ? new Set(free.map((s) => s.id)) : null, currentId: current?.id ?? null }, why);
  const now = sessions.find((s) => s.status === "now") ?? null, dayOf = (s: StepView) => (s.id === current?.id ? now : null) ?? sessions.find((d) => d.steps.some((x) => x.id === s.id))!;
  // 되풀이 카드의 '오늘 N개'는 자리 목록의 오늘과 같은 수다
  if (current?.again && now) { const mine = now.steps.find((x) => x.id === current.id)?.today; if (mine != null) current.today = mine; }
  const printTrack = now?.tracks.find((t) => t.id === "print");
  const openStuck = state.stuck.filter((s) => s.status === "open");
  const after = current ? pending[1] ?? null : null;
  // 살 것으로 적힌 것(회로의 부품, 설계도의 부품 줄)은 '없는 도구'로 알리지 않는다
  const bought = [...(project.build?.blueprint.components ?? []).map((c) => c.valueOrModel), ...(project.buildPlan?.modules ?? []).map((m) => m.part)].map((n) => n.replace(/\s+/g, ""));
  const lacks = (tools: string[], where?: BuildSession["where"]) => missingTools(tools, project.workflow?.profile, where).filter((t) => !bought.some((name) => name.includes(t.replace(/\s+/g, ""))));
  const firstLack = (s: StepView) => (s.kind === "prepare" ? [] : lacks(s.tools.filter((t) => !s.optionalTools?.includes(t) && views.find((v) => v.kind !== "prepare" && v.tools.includes(t) && !v.optionalTools?.includes(t))?.id === s.id), dayOf(s).where));
  const found = personFindings(guide.findings ?? [], views.filter((s) => !isDone(s))), cards = linkedCards(project, views);
  const rows = placeRows(project, views, state), batch = batchView(project, views, state, current), names = placeForms(project);
  return {
    state: "ready", ...(rows.length > 1 ? { places: rows } : {}), ...(batch ? { batch } : {}), ...(rows.length > 1 && names.length ? { names } : {}), ...(way ? { way } : {}), ...(guide.findings?.length ? { findings: guide.findings } : {}), ...(found ? { found } : {}), ...(Object.keys(cards).length ? { cards } : {}), steps: views, ...(postponed ? { postponed } : {}), sessions, finished: !current, openStuck,
    today: now ? { sessionId: now.id, title: now.title, where: now.where, outcome: resumed ? [{ icon: "code" as const, text: "코드 올려 움직이기" }] : now.outcome, done: views.filter(isDone).length, total: views.length, /* 상상하기·자리 목록과 같은 숫자. 얼마나 했는지는 막대가 말한다 */ minutes: resumed ? left.reduce((sum, s) => sum + s.minutes, 0) : now.minutes, left: resumed ? left.reduce((sum, s) => sum + s.minutes, 0) : now.left, ...(now.work && !resumed ? { work: now.work } : {}), ...(!uploaded && now.steps.some((s) => isFlashId(s.id) && !s.role && !isDone(s)) && !uploadsHere(project) ? { setup: SETUP_MINUTES } : {}), waitLeft: now.steps.filter((s) => s.track === "hands").reduce((sum, s) => sum + (s.waitMinutes ?? 0), 0), waitText: resumed ? null : waitText(now.steps, minutesText), tools: now.tools, missingTools: lacks(now.tools.filter((t) => !now.steps.filter((s) => s.tools.includes(t)).every((s) => s.optionalTools?.includes(t))), now.where), print: printTrack ? { minutes: printTrack.minutes, finishesHere: !!printTrack.finishesHere, started: ["done", "skipped"].includes(state.results[printTrack.stepIds[0]]?.status ?? "todo") } : null } : null,
    current: current ? { step: current, total: views.length, sessionId: now!.id, picture: stepDiagram(current, guide.print.jobs), symptoms: symptomsFor(current), stuck: openStuck.filter((s) => s.stepId === current.id).at(-1) ?? null, missing: firstLack(current), next: after ? { title: after.title, kind: after.kind } : null } : null
  };
}

/**
 * 날마다 나눈 것. 끝낸 것까지 모두 넣고 나눠서, 단계를 하나 끝낼 때마다 날이 밀리지 않는다.
 * 차례는 실제로 하게 되는 차례다: 오늘 할 개수를 정한 되풀이의 나머지와, 미룬 코드를 기다리는 단계는 뒤에 온다.
 * 다 끝낸 날은 앞으로 모으고, 그 뒤에 남은 날을 차례대로 센다.
 */
function daysOf(project: P, record: BuildGuideRecord, views: StepView[], now: { isDone: (s: StepView) => boolean; resting: Set<string>; /** 코드를 미뤘을 때 먼저 할 수 있는 단계 */ free: Set<string> | null; currentId: string | null }, /** 나눈 까닭을 받아 가는 곳(달그락의 글). 화면에 주는 모양에는 없다 */ why?: Map<string, string>): SessionView[] {
  const { guide, state, options } = record, plan = (s: StepView) => { const p = state.repeats?.[s.id]; return s.again && p && p.until > 0 && p.until < s.again.total ? p : null; };
  // 오늘 몇 개만 하기로 했으면, 그만큼 한 뒤에 쉬게 될 단계도 미리 뒤로 보낸다
  const planned = Object.fromEntries(views.filter((s) => plan(s) && !now.isDone(s)).map((s) => [s.id, { until: plan(s)!.until, rested: true as const }])), later = Object.keys(planned).length ? restingSteps(views, { ...state, repeats: { ...state.repeats, ...planned } }) : now.resting;
  // 되풀이의 시간은 남은 수로 줄여 보이지만, 나눌 때는 모두의 시간으로 센다
  const minutes = new Map(guide.steps.map((s) => [s.id, s.minutes])), full = new Map(views.map((s) => [s.id, s.repeat ? { ...s, minutes: minutes.get(s.id) ?? s.minutes } : s]));
  const front: WorkItem[] = [], back: WorkItem[] = [], last: WorkItem[] = [];
  for (const s of views) {
    const p = plan(s), done = now.isDone(s);
    if (!done && p) { front.push({ step: full.get(s.id)!, from: 0, to: p.until, whole: true }); last.push({ step: full.get(s.id)!, from: p.until, to: s.again!.total, rest: true }); }
    else if (!done && later.has(s.id)) last.push({ step: full.get(s.id)!, rest: true });
    else if (!done && now.free && !now.free.has(s.id)) back.push({ step: full.get(s.id)! });
    else front.push({ step: full.get(s.id)! });
  }
  const days = deriveSessions([...front, ...back, ...last], guide.print.where === "service" ? [] : guide.print.jobs, { printWhere: guide.print.where, ...(options?.sessionMinutes ? { sessionMinutes: options.sessionMinutes } : {}) });
  const byId = new Map(views.map((s) => [s.id, s]));
  const shown = days.map((day) => {
    const { stepIds, breakReason, ...rest } = day; if (breakReason) why?.set(day.id, breakReason);
    const steps = stepIds.map((id): StepView => {
      const s = byId.get(id)!, part = day.parts?.[id]; if (!part || !s.again) return s;
      const left = now.isDone(s) ? 0 : Math.max(0, part.to - Math.max(part.from, s.again.made)), n = left || part.to - part.from;
      return { ...s, today: left, title: `${s.repeat!.battery ? "전지" : "같은 작업"} ${n}개`, minutes: Math.round(eachMinutes(full.get(id)!) * n), ...(left ? {} : { status: "done" as const }) };
    }), open = steps.filter((s) => !(s.today === 0 || now.isDone(s)));
    // 오늘 이미 몇 개를 했으면 날 이름도 남은 수로
    const parts = Object.fromEntries(steps.filter((s) => s.today).map((s) => [s.id, { from: 0, to: s.today! }]));
    return { ...rest, ...(Object.keys(parts).length ? { work: workOf(open, parts) } : {}), steps, done: steps.length - open.length, total: steps.length, left: Math.round(open.reduce((sum, s) => sum + s.minutes, 0)) };
  });
  const at = shown.find((d) => d.steps.some((s) => s.id === now.currentId && s.today !== 0));
  return [...shown.filter((d) => d.done === d.total), ...shown.filter((d) => d.done < d.total)].map((d, i) => ({ ...d, index: i + 1, title: `${i + 1}일차`, status: d.done === d.total ? "done" as const : d === at ? "now" as const : "later" as const }));
}

/** 대화에서 답할 때도 화면과 같은 순서로 말하게 한다 */
const SOLDER_RULE = "납땜 순서: 선을 모두 자르고 벗겨 납을 묻히기 → 한 기판의 구멍을 한 번에 → 다음 기판 → 안전 테스트(합선·극성) → 전원 → 전지. 선 하나씩 시키지 않고, 한 구멍에 두 가닥이면 미리 함께 꼬으라고 먼저 말한다. 납땜한 구멍으로 돌려보내지 않는다. 같은 것의 나머지는 단계를 다시 하나씩 시키지 않고 남은 개수와 차례만 말한다.";

/** 지금 단계의 자리: " · 위 흉추 포드 · 1번" */
export const whereText = (s: Pick<GuideStep, "unit">) => (s.unit ? ` · ${s.unit.label.replace(/ · 모두.*$/, "")}` : "");
/** 자리마다의 진행. 사람이 아직 확인하지 않은 이름은 사실이 아니라고 적는다 */
export function progressLines(view: Extract<BuildView, { state: "ready" }>): string[] {
  const asks = (view.names ?? []).filter((f) => f.ask).map((f) => `${f.unitName}: 어느 번호가 어디인지 사람이 아직 확인하지 않았다(만들기 화면에 확인 목록이 있다). 번호로 말하고 짐작해 말하지 않는다.`);
  return [...(view.batch ? [`몰아서 하는 일: ${view.batch.title}${view.batch.items.length ? ` ${view.batch.done}/${view.batch.items.length}` : ""}`] : []), ...placeLines(view.places ?? []).map((l) => `- ${l}`), ...asks];
}

/** 달그락(AI)이 읽는 짧은 요약 */
export function guideBrief(project: P): string {
  const record = project.buildGuide ?? null;
  const readiness = checkReadiness(project, record?.guide ?? null);
  if (!readiness.ok) return `만들기 가이드를 보일 수 없어요 [${readiness.code}]. 이유: ${readiness.internal}\n다음에 할 일: ${readiness.agentNext}`;
  const why = new Map<string, string>(), view = viewBuildGuide(project, why);
  if (view.state !== "ready") return "";
  const lines = [`만들기 가이드: 자리 ${view.sessions.length}개, 단계 ${view.steps.length}개 (${{ circuit: "회로 기록에서 서버가 만듦", assembly: "조립 가이드를 따라 만듦", housing_only: "하우징 계획에서 만듦" }[record!.guide.source]}).`];
  for (const s of view.sessions) lines.push(`- ${s.title}${s.work ? ` ${s.work}` : ""} · ${s.where === "makerspace" ? "메이커스페이스" : "집"} · ${s.done ? `${s.left}분 남음(모두 ${s.minutes}분)` : `${s.minutes}분`} · 작업 목표: ${s.outcome.map((o) => o.text).join(", ")} · ${s.done}/${s.total}${s.status !== "done" && why.has(s.id) ? ` · 나눈 까닭(너만 본다): ${why.get(s.id)}` : ""}`);
  lines.push(...progressLines(view));
  if (view.current) lines.push(`지금 단계 ${view.current.step.number}/${view.current.total}${whereText(view.current.step)}: ${view.current.step.title} [${view.current.step.id}] — ${view.current.step.action}${view.current.step.cuts ? ` 선: ${view.current.step.cuts.map(cutText).join(" ")}` : ""}`);
  else lines.push("모든 단계가 끝났어요.");
  if (view.current?.step.repeat) lines.push(...repeatText(view.current.step, record!.state));
  if (record!.guide.steps.some((s) => s.join)) lines.push(SOLDER_RULE);
  if (view.postponed) lines.push("코드 올리기를 나중으로 미뤘어요. 코드가 필요한 단계는 아직 하지 않았어요.");
  for (const s of view.openStuck) lines.push(`열린 막힘 [${s.id}] 단계 ${s.stepId}: ${s.symptomLabel}${s.text ? ` — "${s.text}"` : ""}${s.hasPhoto ? " (사진 있음)" : ""} · 바로 안내: ${s.firstAid} · resolve_stuck으로 답한다.`);
  for (const f of record!.guide.findings ?? []) lines.push(`${f.for === "agent" ? "너만 볼 것 (사람 화면에는 없다)" : f.level === "must" ? "꼭 볼 것 (사람 화면에도 보인다)" : "알아 둘 것 (사람 화면에도 보인다)"}${f.stepId ? ` [${f.stepId}]` : ""}: ${f.message}${f.restore ? ` 되돌리려면 edit_build_steps의 restore ${f.restore}.` : ""}`);
  if (record!.guide.notes.length) lines.push(`알아 둘 것: ${record!.guide.notes.join(" ")}`);
  return lines.join("\n");
}
