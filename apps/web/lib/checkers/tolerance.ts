import { madeByShape } from "../body/plan";
import { checkTolerances, josa, partInPocket, quickFit, RULES, type Dim, type Stack } from "@dalgeurak/tolerance";
import { regionBox, SOFT_METHODS, type Box3 } from "../housing";
import type { HousingRegion, LocalProject, ProductInternal } from "../project-types";
import { holderOf, internalBox, PRINT_METHODS, slotFits } from "./geometry";
import { printerFacts } from "./print";
import { report } from "./severity";
import type { CheckerReport } from "./types";
import { CHECKER_VERSION } from "./version";

// 하우징 결합과 부품 치수에서 tolerance-stack의 스택을 만든다.
// - 받침대처럼 "바닥과 부품 사이에 끼우는" 자리는 partInPocket (치수가 다 있다)
// - 내부 부품은 quickFit: 부위 상자 크기·벽 두께와 부품 크기만으로 첫 답을 낸다. 부품마다 가장 빡빡한
//   방향(가로·세로·뚜껑 아래) 하나만 만든다. 채워 넣은 가정은 Stack.assumed에 남고 화면의 '숫자로 보기'에 보인다.
// 공차 값: 프린터 출력 오차(printer.printToleranceMm)가 있으면 그 값, 없으면 부위의 toleranceMm,
// 그것도 없으면 검사기의 프린터 프리셋(가정).

const round = (x: number) => Math.round(x * 1000) / 1000;
const preset = (r: HousingRegion, axis: "xy" | "z") => r.method === "print_resin" ? "resin-desktop" : axis === "z" ? "fdm-desktop-z" : "fdm-desktop";

const printedDim = (r: HousingRegion, id: string, label: string, nominal: number, axis: "xy" | "z", printTol?: number): Dim => {
  const d: Dim = { id, label, nominal: round(nominal) };
  const tol = printTol ?? r.toleranceMm;
  if (tol != null) d.tolerance = tol;
  else d.preset = preset(r, axis);
  return d;
};

const overlapXY = (a: Box3, b: Box3) => a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[1] < b.max[1] && b.min[1] < a.max[1];

type Candidate = { gap: number; stack: Stack };

/** 내부 부품 하나에 대해 가로·세로·뚜껑 아래 가운데 가장 빡빡한 곳 */
function internalStack(p: ProductInternal, project: LocalProject, printTol: number | undefined): Candidate | { skip: string } {
  const housing = project.housing!, form = project.productForm!;
  const holder = holderOf(p, housing, form);
  if (holder && SOFT_METHODS.has(holder.method)) return { skip: `${p.label}: ${holder.name}은 말랑하거나 휘는 부위라 들어가는지 계산하지 않았어요. 늘어나는 정도를 숫자로 알 수 없어서예요. 실물을 넣어 보고 확인해 주세요.` };
  // 직접 만든 조각은 상자가 아니라 만든 모양에서 이미 쟀다(lib/body/check.ts)
  if (!holder || !PRINT_METHODS.has(holder.method) || madeByShape(project, holder)) return { skip: "" };
  const hb = regionBox(holder, form)!, pb = internalBox(p), wall = holder.material.thicknessMm;
  if (wall == null) return { skip: `${p.label}: ${holder.name}의 벽 두께가 설계에 없어서 들어가는지 계산하지 못했어요.` };
  const tol = printTol != null ? { spaceToleranceMm: printTol } : holder.toleranceMm != null ? { spaceToleranceMm: holder.toleranceMm } : { spacePreset: preset(holder, "xy") };
  const tolNote = printTol == null && holder.toleranceMm != null ? [`${holder.name}의 만든 치수 오차는 부위에 적은 끼움 여유 ${holder.toleranceMm}mm로 가정했어요. 프린터 출력 오차를 알려 주시면 그 값으로 다시 계산해요`] : [];
  const out: Candidate[] = [];
  for (const [k, axis, ax] of [[0, "가로", "x"], [1, "세로", "y"]] as const) {
    const size = round(pb.max[k] - pb.min[k]), outer = round(hb.max[k] - hb.min[k]);
    const s = quickFit({ id: `${p.ref}-in-${holder.id}-${ax}`, title: `${holder.name} 안쪽 ${axis}의 ${p.label}`, kind: "pocket", part: { sizeMm: size, label: `${p.label} ${axis}` }, space: { outerMm: outer, wallMm: wall, label: `${holder.name} 안쪽 ${axis}` }, ...tol });
    s.requirement = { ...s.requirement!, failText: `${josa(p.label, "이/가")} ${holder.name} 안에 ${axis}로 들어가지 않아요.` };
    s.assumed = [...(s.assumed ?? []), ...tolNote];
    out.push({ gap: outer - 2 * wall - size, stack: s });
  }
  // 뚜껑 아래: 부품 위를 덮는 부위가 있으면, 받는 부위 바닥 윗면에서 덮개 밑면까지에 부품 윗면이 들어가는지
  const floorTop = hb.min[2] + wall;
  const cover = housing.regions.map((r) => ({ r, b: regionBox(r, form) })).filter((x): x is { r: HousingRegion; b: Box3 } => !!x.b && x.r.id !== holder.id && overlapXY(x.b, pb) && x.b.min[2] >= pb.max[2] - 0.5).sort((a, b) => a.b.min[2] - b.b.min[2])[0];
  if (cover) {
    const space = round(cover.b.min[2] - floorTop), top = round(pb.max[2] - floorTop);
    const s = quickFit({ id: `${p.ref}-under-${cover.r.id}`, title: `${cover.r.name} 아래의 ${p.label}`, kind: "lid", part: { sizeMm: top, label: `바닥에서 ${p.label} 윗면까지` }, space: { sizeMm: space, label: `바닥에서 ${cover.r.name} 밑면까지` }, ...tol });
    s.requirement = { ...s.requirement!, failText: `${josa(cover.r.name, "이/가")} ${p.label}에 닿아 닫히지 않아요.` };
    s.assumed = [...(s.assumed ?? []), `${josa(p.label, "이/가")} 놓이는 높이는 완성품 미리보기의 위치를 그대로 썼어요`, ...tolNote];
    out.push({ gap: space - top, stack: s });
  }
  return out.sort((a, b) => a.gap - b.gap)[0]!;
}

export function toleranceStacks(project: LocalProject): { stacks: Stack[]; notBuilt: string[] } {
  const stacks: Stack[] = [], notBuilt: string[] = [];
  const housing = project.housing, form = project.productForm;
  if (!housing || !form) return { stacks, notBuilt: ["완성품 모양과 하우징 계획이 둘 다 있어야 계산해요."] };
  const pt = printerFacts(project).printToleranceMm;

  // 1) 바닥과 위에 얹힌 부품 사이에 부위를 끼우는 자리 (치수가 다 있다)
  const { fits, notBuilt: slotNotes } = slotFits(project);
  notBuilt.push(...slotNotes);
  for (const f of fits) {
    const floorTop = regionBox(f.hole, form)!.min[2] + (f.hole.material.thicknessMm ?? 0);
    const s = partInPocket({
      id: f.id,
      title: `${f.hole.name} 바닥과 ${f.above.label} 사이의 ${f.shaft.name}`,
      walls: [
        printedDim(f.hole, "floor-top", `${f.hole.name} 바닥 윗면 높이`, floorTop, "z", pt),
        { id: "above-bottom", label: `${f.above.label} 밑면 높이`, nominal: round(f.above.position[2]), preset: f.above.stackedWith?.length ? "header-seat" : "hand-placement" }
      ],
      part: printedDim(f.shaft, "height", `${f.shaft.name} 높이`, f.heightMm, "z", pt)
    });
    s.requirement = { ...s.requirement!, failText: `${josa(f.shaft.name, "이/가")} ${f.above.label} 밑에 들어가지 않아요.` };
    stacks.push(s);
  }

  // 2) 안에 든 부품마다 가장 빡빡한 곳 하나 (quickFit)
  for (const p of form.internals) {
    const c = internalStack(p, project, pt);
    if ("skip" in c) { if (c.skip) notBuilt.push(c.skip); continue; }
    stacks.push(c.stack);
  }

  // 3) 만들 수 없는 것
  for (const r of housing.regions) for (const j of r.join) if (j.method === "snap") notBuilt.push(`${r.name}의 걸쇠(스냅): 걸쇠의 길이·두께·걸리는 깊이가 설계에 없어서 계산하지 못했어요.`);
  for (const f of form.features) if (f.linkedRef && f.kind === "port") notBuilt.push(`${f.name}: 이 구멍(${f.size.join("×")}mm)으로 꽂을 플러그의 바깥 크기를 몰라서, 플러그가 걸리지 않는지 계산하지 못했어요.`);
  return { stacks, notBuilt };
}

export function toleranceReport(project: LocalProject): CheckerReport | null {
  if (!project.housing || !project.productForm) return null;
  const { stacks, notBuilt } = toleranceStacks(project);
  if (!stacks.length) notBuilt.push("지금 설계로는 계산할 수 있는 끼움 자리가 없었어요.");
  const r = report("tolerance", CHECKER_VERSION.tolerance, RULES, stacks.length ? [{ result: checkTolerances({ stacks }, { locale: "ko" }) }] : [], notBuilt);
  // 채워 넣은 가정은 그 스택의 결과마다 붙여서 '숫자로 보기'에 보인다
  const assumedOf = new Map(stacks.map((s) => [s.id, s.assumed ?? []]));
  for (const f of r.findings) { const a = assumedOf.get(f.affected[0] ?? ""); if (a?.length) f.assumed = a; }
  return r;
}
