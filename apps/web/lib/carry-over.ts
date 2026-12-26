import type { BuildBlueprint, CircuitComponent, LocalProject } from "./project-types";

// 다음 버전은 새로 만드는 것이 아니다. 사람은 앞 버전의 실물을 손에 들고 있다.
// 그래서 다음 버전의 살 것·조립 순서는 "앞 버전과 달라진 것"만 담는다.
// 이 파일은 앞 버전의 얼린 설계에서 회로만 꺼내 지금 회로와 견준다(계산만, 다른 lib를 부르지 않는다).

const sameModel = (a: CircuitComponent, b: CircuitComponent) => a.valueOrModel === b.valueOrModel && a.type === b.type;
type P = Pick<LocalProject, "release" | "build"> & Partial<Pick<LocalProject, "existingDevice">>;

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


/** 앞 버전에서 그대로 가져온 부품의 ref (같은 자리, 같은 부품). 사람이 이미 가지고 있다 */
export function carriedRefs(project: P): Map<string, number> {
  const out = new Map<string, number>();
  const prev = inHand(project);
  if (!prev) return out;
  const old = new Map(prev.blueprint.components.map((c) => [c.ref, c]));
  for (const c of project.build?.blueprint.components ?? []) { const was = old.get(c.ref); if (was && sameModel(was, c)) out.set(c.ref, prev.version); }
  return out;
}

const pinNets = (nets: BuildBlueprint["nets"]) => new Map(nets.flatMap((net) => net.members.map((m) => [m, net.name] as const)));
/**
 * 앞 버전 기록에는 없던 선인데 양 끝이 모두 그대로 쓰는 부품인 핀.
 * 이미 만든 기기를 들여올 때 선 자리를 몰라 비워 둔 것이 뒤에 채워진 것일 수 있다. 그때 실물의 선은 이미 그 자리에 꽂혀 있다.
 * 정말 그런지는 사람만 안다(수정안의 alreadyWired). 여기서는 후보만 고른다.
 */
export function unrecordedPins(prev: BuildBlueprint, now: BuildBlueprint): string[] {
  const old = new Map(prev.components.map((c) => [c.ref, c]));
  const kept = new Set(now.components.filter((c) => { const was = old.get(c.ref); return !!was && sameModel(was, c); }).map((c) => c.ref));
  const before = pinNets(prev.nets);
  const out: string[] = [];
  for (const net of now.nets) {
    if (!net.members.every((m) => kept.has(m.split(".")[0]))) continue;
    const fresh = net.members.filter((m) => !before.has(m));
    // 갈래 전체가 새로 적힌 것만: 이미 있던 갈래에 핀이 하나 더 붙은 것은 새 선이다
    if (fresh.length === net.members.length) out.push(...fresh);
  }
  return out;
}
/** 선 자리를 모를 때 사람이 확인하는 방법. 화면과 달그락의 말이 같은 문장을 쓴다 */
export const WIRING_HOW = "뚜껑을 열고 선이 꽂힌 자리의 글자가 보이게 사진을 찍어 올려요";
/** 보드와 이어진 신호선이 하나도 적히지 않은 부품(어디에 꽂혀 있는지 모른다). 다른 부품을 거쳐 보드에 닿는 것(로드셀 → 측정 칩)은 뺀다 */
export function unknownWiringRefs(blueprint: Pick<BuildBlueprint, "components" | "nets">): CircuitComponent[] {
  const boards = new Set(blueprint.components.filter((c) => c.type === "board").map((c) => c.ref));
  if (!boards.size) return [];
  const signal = blueprint.nets.filter((n) => n.kind !== "power" && n.kind !== "ground").map((n) => new Set(n.members.map((m) => m.split(".")[0])));
  // 신호선으로 보드까지 닿는 부품(다른 부품을 거쳐도 된다)
  const reached = new Set(boards);
  for (let grew = true; grew;) { grew = false; for (const net of signal) if ([...net].some((r) => reached.has(r))) for (const r of net) if (!reached.has(r)) { reached.add(r); grew = true; } }
  // 선만 달린 부품(로드셀, 저항 같은 것)은 보드에 꽂는 쪽이 아니다: 그것이 매달린 부품을 짚는다
  const leaf = (c: CircuitComponent) => c.type === "passive" || /load ?cell|로드셀/i.test(c.valueOrModel) && !/hx711|nau7802|ads1232|앰프/i.test(c.valueOrModel);
  const lost = blueprint.components.filter((c) => !reached.has(c.ref) && c.connection !== "builtin");
  const hubs = lost.filter((c) => !leaf(c));
  return hubs.length ? hubs : lost;
}
/** 사람이 "실물에 이미 그렇게 꽂혀 있다"고 알려 준 핀 (lib/revision.ts가 승인할 때 적는다) */
export const asWiredPins = (project: P): Set<string> => new Set(project.existingDevice?.asWired ?? []);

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
  // 기록만 채운 선(실물에는 이미 꽂혀 있다)은 바뀐 곳이 아니다
  const wired = asWiredPins(project);
  for (const [pin, net] of b) if (a.get(pin) !== net && !(wired.has(pin) && !a.has(pin))) changedPins.add(pin);
  for (const pin of a.keys()) if (!b.has(pin)) changedPins.add(pin);
  return { version: prev.version, changedRefs, removed, changedPins };
}

/** 다음 버전을 막 시작해서 아직 아무것도 바꾸지 않았나. 이때 사람이 할 일은 '바꿀 것 말하기' 하나다 */
export function nothingChangedYet(project: P): boolean {
  const diff = carryDiff(project);
  return !!diff && diff.changedRefs.size === 0 && diff.removed.length === 0 && diff.changedPins.size === 0;
}
