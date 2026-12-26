import type { LocalProject } from "../project-types";
import { bodyLayout } from "./body-layout";
import type { GuideStep } from "./types";

// 몸체 조립의 차례 검사: 손에 든 것만으로 그 단계를 할 수 있는가. 단계의 views(줄마다 하는 일)를 앞에서부터 따라간다.
//   고정 → 선 다시 꽂기 → 닫기 → 부위 잇기. 계산만 한다.

export type BodyOrderCode = /** 고정하지 않은 부품에 선을 꽂는다 */ "wire_before_mount" | /** 닫은 뒤에 안쪽에 고정한다 */ "mount_after_close" | /** 두 쪽을 닫기 전에 다른 부위에 고정한다 */ "join_before_close" | /** 아직 없는 서보의 날개에 단다 */ "attach_before_mount" | /** 선을 꽂기 전에 닫는다 */ "close_before_wire" | /** 회로에 이은 뒤에 어댑터 전압을 잰다 */ "adapter_after_wire";
export function bodyOrderProblems(project: Pick<LocalProject, "build" | "productForm" | "housing">, steps: GuideStep[]): Array<{ code: BodyOrderCode; stepId: string }> {
  const layout = bodyLayout(project), out: Array<{ code: BodyOrderCode; stepId: string }> = [], mounted = new Set<string>(), closed = new Set<string>(), wired = new Set<string>();
  const regions = project.housing?.regions ?? [], toWire = new Set(steps.flatMap((s) => (s.views ?? []).filter((v) => v.do === "wire").flatMap((v) => v.refs ?? []))), bad = (code: BodyOrderCode, stepId: string) => { if (!out.some((x) => x.code === code && x.stepId === stepId)) out.push({ code, stepId }); };
  const jacks = new Set(steps.flatMap((s) => (s.plug?.kind === "dc" ? [s.plug.jack] : []))); let jackWired = false;
  for (const s of steps) {
    if (s.plug?.kind === "dc" && s.plug.measure && jackWired) bad("adapter_after_wire", s.id);
    if (s.connections.some((c) => jacks.has(c.from.ref) || jacks.has(c.to.ref))) jackWired = true;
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
