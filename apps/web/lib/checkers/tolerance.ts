import { checkTolerances, partInPocket, RULES, type Dim, type Stack } from "@dalgeurak/tolerance";
import { regionBox } from "../housing";
import type { HousingRegion, LocalProject, ProductInternal } from "../project-types";
import { findCard } from "../parts/catalog";
import { holderOf, internalBox, PRINT_METHODS, slotFits } from "./geometry";
import { printerFacts } from "./print";
import { report } from "./severity";
import type { CheckerReport } from "./types";
import { CHECKER_VERSION } from "./version";

// 하우징 결합과 부품 치수에서 tolerance-stack의 도우미로 만들 수 있는 스택만 만든다.
// 공차 값: 하우징 부위의 toleranceMm가 있으면 그 값(사람이 적은 값), 없으면 검사기의 프린터 프리셋.
// 부품 카드 치수에는 공차가 없어서 검사기의 module-outline 프리셋을 쓴다. 프리셋은 모두 검사기가
// "가정"으로 표시하고, 결과에 assumed-tolerance(참고)로 나온다.

/** 내부 부품과 벽 사이 여유가 이보다 크면 끼움이 아니라고 보고 스택을 만들지 않는다 (mm) */
export const TIGHT_MM = 2;

const printedDim = (r: HousingRegion, id: string, label: string, nominal: number, axis: "xy" | "z", printTol?: number): Dim => {
  const d: Dim = { id, label, nominal: round(nominal) };
  const tol = printTol ?? r.toleranceMm;
  if (tol != null) d.tolerance = tol;
  else d.preset = r.method === "print_resin" ? "resin-desktop" : axis === "z" ? "fdm-desktop-z" : "fdm-desktop";
  return d;
};

const partDim = (p: ProductInternal, id: string, label: string, nominal: number): Dim => ({ id, label, nominal: round(nominal), preset: "module-outline", note: `${p.ref} 크기 근거: ${p.sizeBasis ?? (findCard(p.catalogId)?.dimensionsMm ? "card" : "assumed")}` });

const round = (x: number) => Math.round(x * 1000) / 1000;

export function toleranceStacks(project: LocalProject): { stacks: Stack[]; notBuilt: string[] } {
  const stacks: Stack[] = [], notBuilt: string[] = [];
  const housing = project.housing, form = project.productForm;
  if (!housing || !form) return { stacks, notBuilt: ["완성품 모양과 하우징 계획이 둘 다 있어야 계산해요."] };

  // 1) 끼움(slot): 받는 쪽 바닥과 위에 얹힌 부품 사이에 부위를 끼우는 경우
  const pt = printerFacts(project).printToleranceMm;
  const { fits, notBuilt: slotNotes } = slotFits(project);
  notBuilt.push(...slotNotes);
  for (const f of fits) {
    const floorTop = regionBox(f.hole, form)!.min[2] + (f.hole.material.thicknessMm ?? 0);
    stacks.push(partInPocket({
      id: f.id,
      title: `${f.hole.name} 바닥과 ${f.above.label} 사이의 ${f.shaft.name}`,
      walls: [
        printedDim(f.hole, "floor-top", `${f.hole.name} 바닥 윗면 높이`, floorTop, "z", pt),
        { id: "above-bottom", label: `${f.above.label} 밑면 높이`, nominal: round(f.above.position[2]), preset: f.above.stackedWith?.length ? "header-seat" : "hand-placement" }
      ],
      part: printedDim(f.shaft, "height", `${f.shaft.name} 높이`, f.heightMm, "z", pt)
    }));
  }

  // 2) 부위 안의 내부 부품: 벽 사이 폭(가로·세로)에 부품이 들어가는지. 여유가 작은 쪽만.
  let roomy = 0;
  for (const p of form.internals) {
    const holder = holderOf(p, housing, form);
    if (!holder || !PRINT_METHODS.has(holder.method)) continue;
    const hb = regionBox(holder, form)!, pb = internalBox(p), wall = holder.material.thicknessMm;
    if (wall == null) { notBuilt.push(`${p.label}: ${holder.name}의 벽 두께가 설계에 없어서 들어가는지 계산하지 못했어요.`); continue; }
    for (const [k, axis] of [[0, "가로"], [1, "세로"]] as const) {
      const pocket = hb.max[k] - hb.min[k] - 2 * wall, size = pb.max[k] - pb.min[k];
      if (pocket - size > TIGHT_MM) { roomy++; continue; }
      stacks.push(partInPocket({
        id: `${p.ref}-in-${holder.id}-${k === 0 ? "x" : "y"}`,
        title: `${holder.name} 안쪽 ${axis}의 ${p.label}`,
        pocket: printedDim(holder, "pocket", `${holder.name} 안쪽 ${axis}`, pocket, "xy", pt),
        part: partDim(p, "part", `${p.label} ${axis}`, size)
      }));
    }
  }
  if (roomy) notBuilt.push(`안에 든 부품과 벽 사이가 ${TIGHT_MM}mm보다 넉넉한 ${roomy}곳은 꽉 끼는 자리가 아니라서 따로 계산하지 않았어요.`);

  // 3) 만들 수 없는 것
  for (const r of housing.regions) for (const j of r.join) if (j.method === "snap") notBuilt.push(`${r.name}의 걸쇠(스냅): 걸쇠의 길이·두께·걸리는 깊이가 설계에 없어서 계산하지 못했어요.`);
  for (const f of form.features) if (f.linkedRef && (f.kind === "port")) notBuilt.push(`${f.name}: 이 구멍(${f.size.join("×")}mm)으로 꽂을 플러그의 바깥 크기를 몰라서, 플러그가 걸리지 않는지 계산하지 못했어요.`);
  if (housing.regions.some((r) => r.shapeRefs.length && form.shape[r.shapeRefs[0]!]) && form.internals.length) notBuilt.push("뚜껑이 닫히는지(안에 쌓인 높이)는 부품이 무엇 위에 얼마나 높이 얹히는지가 설계에 없어서 계산하지 못했어요.");
  return { stacks, notBuilt };
}

export function toleranceReport(project: LocalProject): CheckerReport | null {
  if (!project.housing || !project.productForm) return null;
  const { stacks, notBuilt } = toleranceStacks(project);
  const results = stacks.length ? [{ result: checkTolerances({ stacks }, { locale: "ko" }) }] : [];
  if (!stacks.length) notBuilt.push("지금 설계로는 계산할 수 있는 끼움 자리가 없었어요.");
  return report("tolerance", CHECKER_VERSION.tolerance, RULES, results, notBuilt);
}
