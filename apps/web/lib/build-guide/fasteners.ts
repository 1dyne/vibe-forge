import { kindOfPart } from "../bench/part-models";
import type { LocalProject } from "../project-types";

// 몸체를 잇는 데 드는 작은 것(나사·와셔). 하우징 계획의 이음에 적힌 크기와 수를 더하고, 살 것에만 있는 것은 이름만 쓴다. 지어낸 수는 적지 않는다.

type P = Pick<LocalProject, "housing" | "buildPlan">;
export type Fastener = { kind: "screws" | "washers"; label: string; count?: number };
const sizeOf = (t: string) => /M\d+(?:\.\d+)?\s*[×x]\s*\d+/i.exec(t)?.[0].replace(/\s*[x×]\s*/i, "×") ?? null;

export function fastenersOf(project: P): Fastener[] {
  const sum = new Map<string, number>();
  for (const r of project.housing?.regions ?? []) for (const j of r.join) { const hit = /(M\d+(?:\.\d+)?\s*[×x]\s*\d+)[^,.·]*?나사\s*(\d+)개/i.exec(j.method === "screw" ? j.detail ?? "" : ""); if (hit) { const k = sizeOf(hit[1])!; sum.set(k, (sum.get(k) ?? 0) + Number(hit[2])); } }
  const bought = (project.buildPlan?.modules ?? []).filter((m) => ["screws", "washers"].includes(kindOfPart(m.part))), out: Fastener[] = [...sum].map(([size, count]) => ({ kind: "screws", label: `${size} 나사 ${count}개`, count }));
  for (const m of bought) { const kind = kindOfPart(m.part) as Fastener["kind"], size = sizeOf(m.part); if (kind === "screws" && (size ? sum.has(size) : sum.size)) continue; out.push({ kind, label: kind === "washers" ? `무게추(와셔)${m.qty ? ` ${m.qty}개` : ""}` : `${size ? `${size} ` : ""}나사${m.qty ? ` ${m.qty}개` : ""}`, ...(m.qty ? { count: m.qty } : {}) }); }
  return out;
}
/** 산 점퍼선의 갈래: 수-암, 수-수 */
export const jumperKinds = (project: P): string[] => [...new Set((project.buildPlan?.modules ?? []).filter((m) => kindOfPart(m.part) === "jumpers").flatMap((m) => /(수|암)\s*-\s*(수|암)/.exec(m.part)?.[0].replace(/\s/g, "") ?? []))];
