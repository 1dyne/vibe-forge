import type { BuildBlueprint, CircuitComponent, LocalProject } from "./project-types";

// 다음 버전은 새로 만드는 것이 아니다. 사람은 앞 버전의 실물을 손에 들고 있다.
// 그래서 다음 버전의 살 것·조립 순서는 "앞 버전과 달라진 것"만 담는다.
// 이 파일은 앞 버전의 얼린 설계에서 회로만 꺼내 지금 회로와 견준다(계산만, 다른 lib를 부르지 않는다).

type P = Pick<LocalProject, "release" | "build">;

let cached: { design: string; blueprint: BuildBlueprint | null } | null = null;
function blueprintIn(design: string): BuildBlueprint | null {
  if (cached?.design === design) return cached.blueprint;
  let blueprint: BuildBlueprint | null = null;
  try { blueprint = (JSON.parse(design) as { blueprint?: BuildBlueprint | null }).blueprint ?? null; } catch { /* 깨진 기록은 없는 것으로 본다 */ }
  cached = { design, blueprint };
  return blueprint;
}

/** 지금 버전이 딛고 선 앞 버전의 회로. 첫 버전을 만드는 중이면 null */
export function previousBlueprint(project: P): { version: number; blueprint: BuildBlueprint } | null {
  const state = project.release;
  if (!state?.history.length) return null;
  const record = [...state.history].reverse().find((r) => r.version < state.current);
  return record ? pick(record) : null;
}
const pick = (record: { version: number; design: string }) => { const blueprint = blueprintIn(record.design); return blueprint?.components?.length ? { version: record.version, blueprint } : null; };
/** 사람이 실물로 가지고 있는 회로: 앞 버전, 또는 "이미 만든 기기"로 알려 준 지금 버전 */
function inHand(project: P) {
  const state = project.release;
  const declared = state?.status === "complete" ? state.history.find((r) => r.version === state.current && r.declared) : undefined;
  return declared ? pick(declared) : previousBlueprint(project);
}

const sameModel = (a: CircuitComponent, b: CircuitComponent) => a.valueOrModel === b.valueOrModel && a.type === b.type;

/** 앞 버전에서 그대로 가져온 부품의 ref (같은 자리, 같은 부품). 사람이 이미 가지고 있다 */
export function carriedRefs(project: P): Map<string, number> {
  const out = new Map<string, number>();
  const prev = inHand(project);
  if (!prev) return out;
  const old = new Map(prev.blueprint.components.map((c) => [c.ref, c]));
  for (const c of project.build?.blueprint.components ?? []) { const was = old.get(c.ref); if (was && sameModel(was, c)) out.set(c.ref, prev.version); }
  return out;
}

export type CarryDiff = {
  version: number;
  /** 새로 들어오거나 다른 부품으로 바뀐 자리 */
  changedRefs: Set<string>;
  /** 바뀐 자리에서 빠지는 예전 부품 (떼어 낼 것) */
  removed: CircuitComponent[];
  /** 물린 선이 달라진 핀 (U1.D32 꼴) */
  changedPins: Set<string>;
};
/** 앞 버전과 지금 회로의 차이. 앞 버전이 없으면 null (처음부터 만드는 프로젝트) */
export function carryDiff(project: P): CarryDiff | null {
  const prev = previousBlueprint(project);
  const now = project.build?.blueprint;
  if (!prev || !now) return null;
  const old = new Map(prev.blueprint.components.map((c) => [c.ref, c]));
  const next = new Map(now.components.map((c) => [c.ref, c]));
  const changedRefs = new Set<string>();
  const removed: CircuitComponent[] = [];
  for (const c of now.components) { const was = old.get(c.ref); if (!was) changedRefs.add(c.ref); else if (!sameModel(was, c)) { changedRefs.add(c.ref); removed.push(was); } }
  for (const c of prev.blueprint.components) if (!next.has(c.ref)) removed.push(c);
  const pinNet = (nets: BuildBlueprint["nets"]) => new Map(nets.flatMap((net) => net.members.map((m) => [m, net.name] as const)));
  const [a, b] = [pinNet(prev.blueprint.nets), pinNet(now.nets)];
  const changedPins = new Set<string>();
  for (const [pin, net] of b) if (a.get(pin) !== net) changedPins.add(pin);
  for (const pin of a.keys()) if (!b.has(pin)) changedPins.add(pin);
  return { version: prev.version, changedRefs, removed, changedPins };
}

/** 다음 버전을 막 시작해서 아직 아무것도 바꾸지 않았나. 이때 사람이 할 일은 '바꿀 것 말하기' 하나다 */
export function nothingChangedYet(project: P): boolean {
  const diff = carryDiff(project);
  return !!diff && diff.changedRefs.size === 0 && diff.removed.length === 0 && diff.changedPins.size === 0;
}
