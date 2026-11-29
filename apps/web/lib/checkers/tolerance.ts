import { checkTolerances, partInPocket, RULES, type Dim, type Stack } from "@dalgeurak/tolerance";
import { regionBox } from "../housing";
import type { HousingRegion, LocalProject, ProductInternal } from "../project-types";
import { findCard } from "../parts/catalog";
import { holderOf, internalBox, PRINT_METHODS, slotFits } from "./geometry";
import { report } from "./severity";
import type { CheckerReport } from "./types";
import { CHECKER_VERSION } from "./version";

// 하우징 결합과 부품 치수에서 tolerance-stack의 도우미로 만들 수 있는 스택만 만든다.
// 공차 값: 하우징 부위의 toleranceMm가 있으면 그 값(사람이 적은 값), 없으면 검사기의 프린터 프리셋.
// 부품 카드 치수에는 공차가 없어서 검사기의 module-outline 프리셋을 쓴다. 프리셋은 모두 검사기가
// "가정"으로 표시하고, 결과에 assumed-tolerance(참고)로 나온다.

/** 내부 부품과 벽 사이 여유가 이보다 크면 끼움이 아니라고 보고 스택을 만들지 않는다 (mm) */
export const TIGHT_MM = 2;

const printedDim = (r: HousingRegion, id: string, label: string, nominal: number, axis: "xy" | "z"): Dim => {
  const d: Dim = { id, label, nominal: round(nominal) };
  if (r.toleranceMm != null) d.tolerance = r.toleranceMm;
  else d.preset = r.method === "print_resin" ? "resin-desktop" : axis === "z" ? "fdm-desktop-z" : "fdm-desktop";
  return d;
};

const partDim = (p: ProductInternal, id: string, label: string, nominal: number): Dim => ({ id, label, nominal: round(nominal), preset: "module-outline", note: `${p.ref} 크기 근거: ${p.sizeBasis ?? (findCard(p.catalogId)?.dimensionsMm ? "card" : "assumed")}` });

const round = (x: number) => Math.round(x * 1000) / 1000;

export function toleranceStacks(project: LocalProject): { stacks: Stack[]; notBuilt: string[] } {
  const stacks: Stack[] = [], notBuilt: string[] = [];
  const housing = project.housing, form = project.productForm;
  if (!housing || !form) return { stacks, notBuilt: ["완성품 형태와 하우징 계획이 둘 다 있어야 공차를 계산해요."] };

  // 1) 끼움(slot): 받는 쪽 바닥과 위에 얹힌 부품 사이에 부위를 끼우는 경우
  const { fits, notBuilt: slotNotes } = slotFits(project);
  notBuilt.push(...slotNotes);
  for (const f of fits) {
    const floorTop = regionBox(f.hole, form)!.min[2] + (f.hole.material.thicknessMm ?? 0);
    stacks.push(partInPocket({
      id: f.id,
      title: `${f.shaft.name}이(가) ${f.hole.name} 바닥과 ${f.above.label} 사이에 들어가는지`,
      walls: [
        printedDim(f.hole, "floor-top", `${f.hole.name} 바닥 윗면 높이`, floorTop, "z"),
        { id: "above-bottom", label: `${f.above.label} 밑면 높이`, nominal: round(f.above.position[2]), preset: f.above.stackedWith?.length ? "header-seat" : "hand-placement" }
      ],
      part: printedDim(f.shaft, "height", `${f.shaft.name} 높이`, f.heightMm, "z")
    }));
  }

  // 2) 부위 안의 내부 부품: 벽 사이 폭(가로·세로)에 부품이 들어가는지. 여유가 작은 쪽만.
  let roomy = 0;
  for (const p of form.internals) {
    const holder = holderOf(p, housing, form);
    if (!holder || !PRINT_METHODS.has(holder.method)) continue;
    const hb = regionBox(holder, form)!, pb = internalBox(p), wall = holder.material.thicknessMm;
    if (wall == null) { notBuilt.push(`${p.ref}: ${holder.name}의 벽 두께가 없어 공차를 계산하지 않았어요.`); continue; }
    for (const [k, axis] of [[0, "가로"], [1, "세로"]] as const) {
      const pocket = hb.max[k] - hb.min[k] - 2 * wall, size = pb.max[k] - pb.min[k];
      if (pocket - size > TIGHT_MM) { roomy++; continue; }
      stacks.push(partInPocket({
        id: `${p.ref}-in-${holder.id}-${k === 0 ? "x" : "y"}`,
        title: `${p.label}이(가) ${holder.name} 안에 ${axis}로 들어가는지`,
        pocket: printedDim(holder, "pocket", `${holder.name} 안쪽 ${axis}`, pocket, "xy"),
        part: partDim(p, "part", `${p.label} ${axis}`, size)
      }));
    }
  }
  if (roomy) notBuilt.push(`내부 부품과 벽 사이 여유가 ${TIGHT_MM}mm보다 큰 ${roomy}곳은 끼움이 아니라서 공차를 계산하지 않았어요.`);

  // 3) 만들 수 없는 것
  for (const r of housing.regions) for (const j of r.join) if (j.method === "snap") notBuilt.push(`${r.name} → ${j.to} 스냅: 걸쇠 길이·두께·걸림 깊이가 없어 계산하지 않았어요.`);
  for (const f of form.features) if (f.linkedRef && (f.kind === "port")) notBuilt.push(`${f.name}: 구멍(${f.size.join("×")}mm)에 꽂을 플러그의 바깥 크기가 부품 카드에 없어 구멍-커넥터 정렬을 계산하지 않았어요.`);
  if (housing.regions.some((r) => r.shapeRefs.length && form.shape[r.shapeRefs[0]!]) && form.internals.length) notBuilt.push("뚜껑 아래 쌓인 높이(stackUnderLid)는 부품이 무엇 위에 얹히는지(받침·헤더 높이)가 달그락 데이터에 따로 없어 계산하지 않았어요.");
  return { stacks, notBuilt };
}

export function toleranceReport(project: LocalProject): CheckerReport | null {
  if (!project.housing || !project.productForm) return null;
  const { stacks, notBuilt } = toleranceStacks(project);
  const results = stacks.length ? [{ result: checkTolerances({ stacks }, { locale: "ko" }) }] : [];
  if (!stacks.length) notBuilt.push("만들 수 있는 공차 스택이 없어요.");
  return report("tolerance", CHECKER_VERSION.tolerance, RULES, results, notBuilt);
}
