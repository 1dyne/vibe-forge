import type { LocalProject } from "../project-types";
import { bodyLayout } from "./body-layout";
import { isFlashId } from "./devices";
import type { GuideStep } from "./types";

// 몸체 조립의 차례 검사: 손에 든 것만으로 그 단계를 할 수 있는가. 단계의 views(줄마다 하는 일)를 앞에서부터 따라간다.
//   고정 → 선 다시 꽂기 → 닫기 → 부위 잇기. 계산만 한다.

export type BodyOrderCode = /** 고정하지 않은 부품에 선을 꽂는다 */ "wire_before_mount" | /** 닫은 뒤에 안쪽에 고정한다 */ "mount_after_close" | /** 두 쪽을 닫기 전에 다른 부위에 고정한다 */ "join_before_close" | /** 아직 없는 서보의 날개에 단다 */ "attach_before_mount" | /** 선을 꽂기 전에 닫는다 */ "close_before_wire" | /** 회로에 이은 뒤에 어댑터 전압을 잰다 */ "adapter_after_wire" | /** 덜 조인 날개 나사가 든 조각을 닫는다: 조이려면 다시 열어야 한다 */ "close_over_loose_screw" | /** 전원이 들어온 채로 자르거나, 선을 잇거나, 플러그를 꽂는다 */ "work_while_powered";
type P = Pick<LocalProject, "build" | "productForm" | "housing">;
const HALF_TIGHT = /반쯤만 조여요/;
/** 코드를 미뤘을 때 날개 나사를 반만 조이는 단계인가 */
export const leavesLoose = (s: GuideStep): boolean => !!s.views?.some((v) => v.do === "fix") && (s.later?.lines ?? []).some((l) => HALF_TIGHT.test(l));
/** 사람이 실제로 하는 차례: 코드를 미뤘으면 코드가 필요한 단계는 뒤로 밀린다 */
export const walkOrder = (steps: GuideStep[], postponed: boolean): GuideStep[] => (postponed ? [...steps.filter((s) => !s.needsCode && !isFlashId(s.id)), ...steps.filter((s) => s.needsCode || isFlashId(s.id))] : steps);
export const POWER_ON = /(콘센트에|전원을|어댑터를) 꽂|전원을 [^.]*넣어 봐/, POWER_OFF = /(콘센트에서|USB를|전원을|어댑터를) (뽑|뺀|빼|다 빼|다시 빼)|전원을 (다|다시|꺼)/;
/** 한 줄을 읽은 뒤 전원이 들어와 있는가. 한 줄에 둘 다 있으면 뒤의 것이 남는다. "꽂은 채로 두어도"는 하라는 말이 아니다 */
const powerAfter = (line: string, on: boolean): boolean => { const t = line.replace(/(꽂은|뽑은|뺀) 채[^.]*\./g, (m) => (/^꽂은/.test(m) ? "" : "전원을 빼요.")); let at = on; for (const part of t.split(/(?<=[.,])\s*/)) { if (POWER_OFF.test(part)) at = false; else if (POWER_ON.test(part) && !/꽂지 않/.test(part)) at = true; } return at; };
/** 손을 대기 전에 전원을 빼야 하는 일 */
export const CUTTING = /니퍼|인두|납땜|잘라|나사를 풀어/;
export const touches = (s: GuideStep) => !!s.connections.length || s.kind === "solder" || s.plug?.kind === "servo";
/** 전원이 들어온 채로 자르기·잇기·꽂기를 시키는 단계와 그 줄 */
export function poweredWork(steps: GuideStep[]): Array<{ stepId: string; line: number }> {
  const out: Array<{ stepId: string; line: number }> = []; let on = false;
  for (const s of steps) (s.lines?.length ? s.lines : [s.action]).forEach((l, i) => {
    const after = powerAfter(l, on), working = touches(s) ? !POWER_OFF.test(l) : CUTTING.test(l) || s.views?.[i]?.do === "wire";
    if (on && after && working && !out.some((x) => x.stepId === s.id)) out.push({ stepId: s.id, line: i });
    on = after;
  });
  return out;
}
/** 코드를 올린 길과 미룬 길을 둘 다 걸어 본다 */
export function bodyOrderProblems(project: P, steps: GuideStep[]): Array<{ code: BodyOrderCode; stepId: string }> {
  const out: Array<{ code: BodyOrderCode; stepId: string }> = [], has = steps.some((s) => isFlashId(s.id));
  for (const postponed of has ? [false, true] : [false]) for (const x of walkProblems(project, walkOrder(steps, postponed).map((s) => (postponed && s.later?.lines ? { ...s, lines: s.later.lines } : s)), postponed)) if (!out.some((y) => y.code === x.code && y.stepId === x.stepId)) out.push(x);
  return out;
}
function walkProblems(project: P, steps: GuideStep[], postponed: boolean): Array<{ code: BodyOrderCode; stepId: string }> {
  const layout = bodyLayout(project), out: Array<{ code: BodyOrderCode; stepId: string }> = [], mounted = new Set<string>(), closed = new Set<string>(), wired = new Set<string>();
  const regions = project.housing?.regions ?? [], toWire = new Set(steps.flatMap((s) => (s.views ?? []).filter((v) => v.do === "wire").flatMap((v) => v.refs ?? []))), bad = (code: BodyOrderCode, stepId: string) => { if (!out.some((x) => x.code === code && x.stepId === stepId)) out.push({ code, stepId }); };
  const jacks = new Set(steps.flatMap((s) => (s.plug?.kind === "dc" ? [s.plug.jack] : []))); let jackWired = false; const loose = new Set<string>();
  for (const x of poweredWork(steps)) bad("work_while_powered", x.stepId);
  for (const s of steps) {
    if (s.plug?.kind === "dc" && s.plug.measure && jackWired) bad("adapter_after_wire", s.id);
    if (s.connections.some((c) => jacks.has(c.from.ref) || jacks.has(c.to.ref))) jackWired = true;
    if (s.horn === "align") loose.clear(); else if (postponed && s.regionId && leavesLoose(s)) loose.add(s.regionId);
    if (s.regionId && loose.has(s.regionId) && s.views?.some((v) => v.do === "close")) bad("close_over_loose_screw", s.id);
    for (const v of s.views ?? []) for (const ref of v.refs?.length ? v.refs : [""]) {
      const home = layout?.parts.get(ref)?.region;
      if (v.do === "mount" && ref) { if (home && closed.has(home)) bad("mount_after_close", s.id); mounted.add(ref); }
      if (v.do === "wire") { if (!mounted.has(ref)) bad("wire_before_mount", s.id); wired.add(ref); }
      if (v.do === "attach" && !mounted.has(ref)) bad("attach_before_mount", s.id);
      if (v.do === "close" && s.regionId) { if ([...(layout?.parts.values() ?? [])].some((p) => p.region === s.regionId && toWire.has(p.ref) && !wired.has(p.ref))) bad("close_before_wire", s.id); closed.add(s.regionId); }
      if (v.do === "join" && s.regionId) { const r = regions.find((x) => x.id === s.regionId); if (r?.join.some((j) => j.to === r.id) && !closed.has(r.id)) bad("join_before_close", s.id); }
    }
  }
  return out;
}
