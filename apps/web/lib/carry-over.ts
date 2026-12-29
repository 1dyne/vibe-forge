import type { BuildBlueprint, CircuitComponent, LocalProject } from "./project-types";

// 다음 버전은 새로 만드는 것이 아니다. 사람은 앞 버전의 실물을 손에 들고 있다.
// 그래서 다음 버전의 살 것·조립 순서는 "앞 버전과 달라진 것"만 담는다.
// 이 파일은 앞 버전의 얼린 설계에서 회로만 꺼내 지금 회로와 견준다(계산만, 다른 lib를 부르지 않는다).

/** 값만 적힌 이름(10kΩ, 100nF): 이름만으로는 무엇인지 모른다 */
const VALUE_ONLY = /^\s*[\d.]+\s*(?:[kKMmunpµμ]?\s*(?:Ω|ohm|옴|R|F|H|V|A|W)|[kKM])\s*$/i;
/** 저항을 부르는 말은 기록마다 다르다(passive, resistor, 저항) */
const kindWord = (c: CircuitComponent) => (/^(passive|resistor|저항)$/i.test(c.type.trim()) ? "passive" : c.type);
/** 다른 부품으로 바뀌었는가. 모델 이름이 같으면 갈래(type)를 다르게 적었을 뿐인 같은 부품이다: 다시 사라고 하지 않는다 */
export const otherPart = (was: CircuitComponent, c: CircuitComponent): boolean => was.valueOrModel !== c.valueOrModel || (!!was.catalogId && !!c.catalogId ? was.catalogId !== c.catalogId : kindWord(was) !== kindWord(c) && VALUE_ONLY.test(c.valueOrModel));
const sameModel = (a: CircuitComponent, b: CircuitComponent) => !otherPart(a, b);
type P = Pick<LocalProject, "release" | "build"> & Partial<Pick<LocalProject, "existingDevice" | "revision">>;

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
/** 옛 회로에서 pin과 전기로 같은 자리에 있던 핀을 찾는다. 새 회로에서 빠진 두 다리 부품(저항 같은 것)은 건너가 본다 */
function oldSpot(prev: BuildBlueprint, gonePart: (ref: string) => boolean, starts: string[], ref: string) {
  const netOf = new Map(prev.nets.flatMap((net) => net.members.map((m) => [m, net] as const)));
  const queue = starts.map((pin) => ({ net: netOf.get(pin), via: [] as string[] })), seen = new Set<unknown>();
  while (queue.length) {
    const { net, via } = queue.shift()!;
    if (!net || seen.has(net)) continue;
    seen.add(net);
    const pins = net.members.filter((m) => m.split(".")[0] === ref);
    if (pins.length) return { pins, via };
    for (const m of net.members) {
      const other = m.split(".")[0], legs = [...netOf.keys()].filter((k) => k.split(".")[0] === other);
      if (gonePart(other) && legs.length === 2) queue.push({ net: netOf.get(legs.find((l) => l !== m)!), via: [...via, other] });
    }
  }
  return null;
}
export type RecordFix = {
  /** 실물에 이미 이어져 있어 손대지 않는 핀 */
  kept: Set<string>;
  /** 옛 기록이 틀려서 적혀 있던 핀. 실물에는 선이 없으니 떼라고 하지 않는다 */
  ghostPins: Set<string>;
  /** 옛 기록에만 있고 실물에는 없던 부품 (선으로 바로 이은 자리의 저항 같은 것) */
  ghostRefs: Set<string>;
};
/**
 * 사람이 실물에서 읽어 준 핀(told)으로, 회로의 차이 가운데 "기록만 고치는 것"을 가려낸다.
 * 그대로 쓰는 부품의 핀만 받는다: 새로 다는 부품은 아직 이어져 있을 수 없다.
 */
export function recordFix(prev: BuildBlueprint, now: BuildBlueprint, told: Iterable<string>): RecordFix {
  const fix: RecordFix = { kept: new Set(), ghostPins: new Set(), ghostRefs: new Set() };
  const old = new Map(prev.components.map((c) => [c.ref, c])), next = new Map(now.components.map((c) => [c.ref, c]));
  const [before, after] = [pinNets(prev.nets), pinNets(now.nets)];
  for (const pin of told) {
    const ref = pin.split(".")[0], was = old.get(ref), is = next.get(ref);
    if (was && is && sameModel(was, is) && after.has(pin) && before.get(pin) !== after.get(pin)) fix.kept.add(pin);
  }
  for (const pin of fix.kept) {
    if (before.has(pin)) continue;
    const net = now.nets.find((n) => n.members.includes(pin))!;
    // 함께 물린 핀 가운데 자리가 그대로인 것이 옛 기록의 어디였는지 본다
    const stay = net.members.filter((m) => m !== pin && before.has(m) && (before.get(m) === net.name || fix.kept.has(m)));
    const spot = oldSpot(prev, (r) => !next.has(r), stay, pin.split(".")[0]);
    const gone = spot?.pins.filter((m) => !after.has(m)) ?? [];
    if (!spot || !gone.length) continue;
    for (const m of gone) fix.ghostPins.add(m);
    for (const r of spot.via) { fix.ghostRefs.add(r); for (const m of before.keys()) if (m.split(".")[0] === r) fix.ghostPins.add(m); }
  }
  return fix;
}
/** 그대로 쓰는 보드의 핀 번호만 다른 번호로 바뀐 자리. 선을 옮기는 것인지, 기록이 틀렸던 것인지는 사람만 안다 */
export function replacedPins(prev: BuildBlueprint, now: BuildBlueprint, isBoard: (c: CircuitComponent) => boolean): string[] {
  const boards = new Set(now.components.filter(isBoard).map((c) => c.ref)), before = pinNets(prev.nets);
  return now.nets.flatMap((n) => n.members).filter((m) => boards.has(m.split(".")[0]) && !before.has(m) && recordFix(prev, now, [m]).ghostPins.size > 0);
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
export function asWiredPins(project: P): Set<string> {
  const pins = new Set(project.existingDevice?.asWired ?? []);
  // 승인한 차례대로: 그대로 둔 자리는 더하고, 뒤에 사람이 손으로 옮긴 자리는 뺀다
  for (const p of project.revision?.proposals ?? []) if (p.status === "approved") { for (const pin of p.impact.movedPins ?? []) pins.delete(pin); for (const pin of p.impact.keptPins ?? []) pins.add(pin); }
  return pins;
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
  // 기록만 고친 선(실물에는 이미 그렇게 꽂혀 있다)은 바뀐 곳이 아니다
  const fix = recordFix(prev.blueprint, now, asWiredPins(project));
  const changedRefs = new Set<string>();
  const removed: CircuitComponent[] = [];
  for (const c of now.components) { const was = old.get(c.ref); if (!was) changedRefs.add(c.ref); else if (!sameModel(was, c)) { changedRefs.add(c.ref); removed.push(was); } }
  for (const c of prev.blueprint.components) if (!next.has(c.ref) && !fix.ghostRefs.has(c.ref)) removed.push(c);
  const [a, b] = [pinNets(prev.blueprint.nets), pinNets(now.nets)];
  const changedPins = new Set<string>();
  for (const [pin, net] of b) if (a.get(pin) !== net && !fix.kept.has(pin)) changedPins.add(pin);
  for (const pin of a.keys()) if (!b.has(pin) && !fix.ghostPins.has(pin)) changedPins.add(pin);
  return { version: prev.version, changedRefs, removed, changedPins };
}

/** 다음 버전을 막 시작해서 아직 아무것도 바꾸지 않았나. 이때 사람이 할 일은 '바꿀 것 말하기' 하나다 */
export function nothingChangedYet(project: P): boolean {
  const diff = carryDiff(project);
  return !!diff && diff.changedRefs.size === 0 && diff.removed.length === 0 && diff.changedPins.size === 0;
}
