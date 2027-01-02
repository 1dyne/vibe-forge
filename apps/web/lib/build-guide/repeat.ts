import type { LocalProject } from "../project-types";
import type { DesignUnit } from "../units";
import type { BuildGuide, GuideState, GuideStep } from "./types";

// 같은 작업 되풀이: 첫 대를 끝낸 뒤 똑같이 만드는 나머지. 3D 단계를 다시 걷게 하지 않고 카드 한 장으로 보인다.
// 몇 개 남았는지, 무슨 차례인지, 선을 모두 몇 개 자르는지, 한 대마다 안전 테스트를 했는지만 있으면 된다.
// 코드가 달라도 부품과 배선이 같으면 납땜은 같은 일이다(포드와 정강이 포드). 코드 올리기는 따로 남는다.

/** 되풀이하는 차례의 한 줄. 이미 해 본 일이라 자세한 글은 접어 둔다 */
export type RepeatStage = { title: string; lines: string[]; done: string; safety?: true };
export type RepeatUnit = {
  /** 장치와 그 한 대: "pod#2" */ key: string; label: string; /** 이름이 따로 있을 때 보드에 적는 번호 */ no?: string;
  /** 예전 가이드에서 한 대씩 끝낸 기록의 이름들. 한 묶음은 [단계, 그 단계가 대신하는 옛 단계들…] */
  past: { solder: string[][]; battery: string[][] };
};
/** 납땜 카드와 전지 카드 둘로 나뉜다: 인두를 켠 김에 납땜을 모두 하고, 전지는 코드를 올린 뒤 맨 끝에 잇는다 */
export type StepRepeat = { units: RepeatUnit[]; stages: RepeatStage[]; /** 전지를 잇는 카드. 안전 테스트를 한 것만 할 수 있다 */ battery: boolean; /** 미리 꼬거나 덧대는 짧은 선 */ prep?: GuideStep["join"] };
/** 오늘 만들 개수. until: 모두 합쳐 몇 개까지. rested: 거기까지 하고 다른 일로 넘어갔다 */
export type RepeatPlan = { until: number; rested?: true };

export const soldKey = (u: Pick<RepeatUnit, "key">) => `sold:${u.key}`;
export const safeKey = (u: Pick<RepeatUnit, "key">) => `safe:${u.key}`;
export const madeKey = (u: Pick<RepeatUnit, "key">) => `made:${u.key}`;

export type RepeatView = { units: Array<{ key: string; label: string; no?: string; /** 납땜함 */ sold: boolean; safe: boolean; made: boolean }>; made: number; total: number; until: number; rested: boolean };
export function repeatView(step: Pick<GuideStep, "id" | "repeat">, state: Pick<GuideState, "ticks" | "repeats">): RepeatView | null {
  const r = step.repeat; if (!r) return null;
  const units = r.units.map((u) => { const safe = !!state.ticks?.[safeKey(u)]; return { key: u.key, label: u.label, ...(u.no ? { no: u.no } : {}), sold: safe || !!state.ticks?.[soldKey(u)], safe, made: safe && (!r.battery || !!state.ticks?.[madeKey(u)]) }; });
  const made = units.filter((u) => u.made).length, total = units.length, plan = state.repeats?.[step.id], rested = !!plan?.rested && made < total;
  // 전지는 안전 테스트를 한 대까지만 오늘의 일이다
  const reach = r.battery ? units.filter((u) => u.safe).length : total;
  return { units, made, total, until: Math.min(reach, plan && !rested && plan.until > 0 ? plan.until : total), rested };
}

/** 오늘은 여기까지 한 되풀이 때문에 함께 쉬는 단계: 되풀이 자신, 아직 안 만든 대의 코드 올리기, 더 이을 것이 없는 전지, 모두 모아 켜 보기 */
export function restingSteps(steps: GuideStep[], state: GuideState): Set<string> {
  const out = new Set<string>();
  for (const s of steps) {
    const v = repeatView(s, state); if (!v?.rested) continue;
    out.add(s.id); const left = new Set(s.repeat!.battery ? [] : v.units.filter((u) => !u.made).map((u) => u.key));
    for (const x of steps) { const cells = x.repeat?.battery ? repeatView(x, state) : null; if (left.has(x.id.split("@")[1]?.split("~")[0] ?? "") || x.id.startsWith("check:all@") || (cells && !cells.units.some((u) => u.safe && !u.made))) out.add(x.id); }
  }
  return out;
}

/** 예전 기록을 한 대의 표시로 옮긴다. 사람이 지운 표시(빈 글)는 다시 켜지 않는다 */
export function carryUnits(guide: BuildGuide, state: GuideState): void {
  const did = (id: string) => state.results[id]?.status === "done", all = (groups: string[][]) => groups.length > 0 && groups.every(([id, ...was]) => did(id) || (was.length > 0 && was.every(did)));
  for (const s of guide.steps) for (const u of s.repeat?.units ?? []) {
    const put = (key: string, from: string[][]) => { if (state.ticks && key in state.ticks) return; const at = from.flat().map((id) => state.results[id]?.at ?? "").sort().at(-1); state.ticks = { ...state.ticks, [key]: at || state.updatedAt }; };
    if (!s.repeat!.battery && all(u.past.solder)) put(safeKey(u), u.past.solder);
    if (s.repeat!.battery && all(u.past.battery) && state.ticks?.[safeKey(u)]) put(madeKey(u), u.past.battery);
  }
}
/** 카드 한 장이던 되풀이를 둘로 나눌 때: 까닭을 적고 건너뛴 카드는 전지 카드도 건너뛴 것이다. 표시(ticks)는 한 대마다라 그대로 남는다 */
export function carrySplit(old: BuildGuide, guide: BuildGuide, state: GuideState): void {
  for (const s of guide.steps) {
    const from = s.repeat?.battery ? s.id.replace(/#power$/, "#rest") : s.id; if (from === s.id || state.results[s.id]) continue;
    if (old.steps.some((x) => x.id === from && x.repeat?.battery) && state.results[from]?.status === "skipped") state.results[s.id] = { ...state.results[from] };
  }
}

// ── 같은 납땜인가 ──
const word = (v: string) => v.toLowerCase().replace(/\s+/g, " ").trim();
/** 장치 하나의 부품과 배선을 이름 없이 적은 것. 장치 id·부품 번호·선의 이름은 보지 않는다 */
function wiringOf(project: Pick<LocalProject, "build">, unit: DesignUnit): { text: string; refs: Map<string, string> } {
  const b = project.build!.blueprint, seen = new Map<string, number>(), refs = new Map<string, string>();
  for (const c of b.components) if (unit.refs.includes(c.ref)) {
    // 전지는 용량과 커넥터가 이름에만 적혀 있다
    const cell = /^(battery|power)$/i.test(c.type) || /전지|배터리|li-?po|18650|battery/i.test(c.valueOrModel), kind = `${c.type}|${c.catalogId && !cell ? c.catalogId : word(c.valueOrModel)}`, n = (seen.get(kind) ?? 0) + 1;
    seen.set(kind, n); refs.set(c.ref, `${kind}|${n}`);
  }
  const nets = b.nets.map((n) => ({ kind: n.kind, pins: n.members.flatMap((m) => { const [ref, ...pin] = m.split("."), k = refs.get(ref); return k ? [`${k}.${pin.join(".")}`] : []; }).sort() })).filter((n) => n.pins.length > 1).map((n) => `${n.kind}:${n.pins.join(",")}`).sort();
  return { text: JSON.stringify([refs.get(unit.boardRef), [...refs.values()].sort(), nets]), refs };
}
const NEAR_MM = 5;
/** 두 장치의 납땜이 같은 일인가: 부품·배선이 같고, 놓는 자리를 둘 다 알면 부품 사이의 거리도 같다(선 길이가 같아진다) */
export function sameSoldering(project: Pick<LocalProject, "build" | "productForm">, a: DesignUnit, b: DesignUnit): boolean {
  const one = wiringOf(project, a), two = wiringOf(project, b); if (one.text !== two.text || a.platform !== b.platform) return false;
  const at = (ref: string) => project.productForm?.internals?.find((i) => i.ref === ref)?.position, twin = new Map([...two.refs].map(([ref, k]) => [k, ref])), far = (x?: readonly number[], y?: readonly number[]) => (x && y ? Math.hypot(...x.map((v, i) => v - y[i])) : null);
  for (const [ref, k] of one.refs) { const p = far(at(ref), at(a.boardRef)), q = far(at(twin.get(k)!), at(b.boardRef)); if (p != null && q != null && Math.abs(p - q) > NEAR_MM) return false; }
  return true;
}

/** AI에게 주는 글: 3D 단계를 다시 시키지 않게 남은 수와 차례만 */
export function repeatText(step: GuideStep, state: GuideState): string[] {
  const v = repeatView(step, state); if (!v) return [];
  const cell = step.repeat!.battery;
  return [`같은 작업 되풀이: ${v.made}/${v.total}개 끝냄${v.until < v.total ? `, 이번에는 ${v.until}개까지` : ""}. 차례: ${step.repeat!.stages.map((x) => x.title).join(" → ")}`,
    `한 대씩: ${v.units.map((u) => `${u.no ? `${u.label} ${u.no}` : u.label}(${u.made ? "끝" : cell ? (u.safe ? "전지 아직" : "안전 테스트 아직") : u.sold ? "납땜함, 안전 테스트 아직" : "아직"})`).join(", ")}. 안전 테스트를 하기 전에는 전지를 잇지 않는다. 번호는 화면에서 올릴 때 저절로 들어가니 파일을 고치라고 하지 않는다.`];
}
