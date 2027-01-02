import { madeByShape } from "../body/plan";
import { regionBox } from "../housing-geom";
import { waitNotPrint } from "../print-time";
import { estimatePrint } from "../shape/print-estimate";
import type { HousingRegion, LocalProject } from "../project-types";
import { bodyFiles } from "../housing-body";
import type { PrintJob } from "./types";

/** 뽑을 조각의 수: 두 쪽으로 나뉜 부위는 둘로 센다 */
export const pieceCount = (jobs: PrintJob[]): number => jobs.reduce((n, j) => n + (j.files ?? 1), 0);

// 출력 시간·크기 추정.
//
// 기본은 목업 화면과 같은 계산(lib/shape/print-estimate.ts의 estimatePrint)이다: 부위의 감싸는 크기와 벽 두께로
// 속 빈 상자를 재고, 같은 층 높이·속 채움·속도로 시간을 낸다(shapeEstimator). 그래서 목업·준비하기·만들기가 같은 숫자를 말한다.
// 크기를 모르면 임시 계산(stubEstimator)으로 내려간다. 다른 추정기를 쓰려면 setPrintEstimator로 바꿔 끼운다.

export type PrintEstimate = { minutes: number | null; sizeMm: [number, number, number] | null; basis: PrintJob["basis"] };
export type PrintEstimator = (region: HousingRegion, project: Pick<LocalProject, "productForm" | "housing" | "workflow">) => PrintEstimate | null;

export const PRINT_METHODS: ReadonlySet<string> = new Set(["print_fdm", "print_resin", "print_flex"]);

/** 하우징 계획에 적힌 출력 시간(분). 맡기고 기다리는 날까지 든 값은 쓰지 않고 크기에서 어림하게 한다(lib/print-time.ts와 같은 기준) */
const plannedMinutes = (region: HousingRegion, form: LocalProject["productForm"]): number | null => (region.timeHours != null && region.timeHours > 0 && !waitNotPrint(region, form) ? Math.round(region.timeHours * 60) : null);

/** 겉넓이 × 벽 두께로 재료 부피를 어림하고, 시간당 15cm³로 본다. 준비 10분을 더한다. 추정기가 들어오기 전의 임시 값이다 */
export const stubEstimator: PrintEstimator = (region, project) => {
  const box = regionBox(region, project.productForm);
  const sizeMm = box ? ([0, 1, 2].map((k) => Math.round(box.max[k] - box.min[k])) as [number, number, number]) : null;
  const planned = plannedMinutes(region, project.productForm); if (planned) return { minutes: planned, sizeMm, basis: "housing_time" };
  if (!sizeMm) return { minutes: null, sizeMm: null, basis: "unknown" };
  const [x, y, z] = sizeMm;
  const areaMm2 = 2 * (x * y + x * z + y * z);
  const wall = region.material.thicknessMm ?? 2;
  const cm3 = (areaMm2 * wall * 1.3) / 1000;
  return { minutes: Math.max(20, Math.round(((cm3 / 15) * 60 + 10) / 5) * 5), sizeMm, basis: "rough" };
};

/** 목업과 같은 계산으로 내는 출력 시간. 하우징 계획에 시간이 적혀 있으면 그 값을 따른다 */
export const shapeEstimator: PrintEstimator = (region, project) => {
  const box = regionBox(region, project.productForm);
  if (!box) return null;
  const size = [0, 1, 2].map((k) => box.max[k] - box.min[k]) as [number, number, number];
  const sizeMm = size.map((v) => Math.round(v)) as [number, number, number];
  const planned = plannedMinutes(region, project.productForm); if (planned) return { minutes: planned, sizeMm, basis: "housing_time" };
  const [x, y, z] = size;
  if (!(x > 0 && y > 0 && z > 0)) return null;
  const wall = Math.max(0.8, region.material.thicknessMm ?? 2);
  const [ix, iy, iz] = [x - 2 * wall, y - 2 * wall, z - wall];
  const hollow = ix > 0 && iy > 0 && iz > 0;
  const estimate = estimatePrint({ sizeMm: size, volumeMm3: x * y * z - (hollow ? ix * iy * iz : 0), areaMm2: 2 * x * y + 2 * (x + y) * z + (hollow ? 2 * (ix + iy) * iz : 0), overhangMm3: 0 });
  return { minutes: Math.max(5, Math.round(estimate.minutes.mid / 5) * 5), sizeMm, basis: "estimator" };
};

const key = Symbol.for("dalgeurak.printEstimator");
/** 출력 추정기를 바꿔 끼운다. null이면 기본(shapeEstimator)으로 돌아간다 */
export function setPrintEstimator(estimator: PrintEstimator | null) { (globalThis as Record<symbol, unknown>)[key] = estimator; }
const current = (): PrintEstimator => ((globalThis as Record<symbol, unknown>)[key] as PrintEstimator | null | undefined) ?? shapeEstimator;

/** 부위 하나의 출력 시간과 크기. 만들기 순서와 하우징 상세가 같은 값을 말한다 */
export const estimateRegion: (...a: Parameters<PrintEstimator>) => PrintEstimate = (region, project) => current()(region, project) ?? stubEstimator(region, project) ?? { minutes: null, sizeMm: null, basis: "unknown" };

/** 프린터 판 크기: 하우징 계획에 적힌 프린터 → 다니는 메이커스페이스 */
function bedOf(project: Pick<LocalProject, "housing" | "workflow">): [number, number, number] | null {
  return project.housing?.printer?.bedMm ?? project.workflow?.profile.makerspaces?.find((m) => m.maxPrintMm)?.maxPrintMm ?? null;
}
function fits(size: [number, number, number], bed: [number, number, number]): boolean {
  const a = [...size].sort((p, q) => p - q), b = [...bed].sort((p, q) => p - q);
  return a.every((v, i) => v <= b[i]);
}

/** 출력할 부위마다의 시간·크기. 미리 끼워 둔(prepared) 부위는 이미 출력돼 있으므로 뺀다 */
export function printJobs(project: Pick<LocalProject, "productForm" | "housing" | "workflow" | "bodyDesign">): PrintJob[] {
  const bed = bedOf(project);
  // 대장이 직접 만든 조각: 만든 모양에서 잰 부피와 넓이로 시간을 낸다
  const own = (project.bodyDesign?.pieces ?? []).map((p): PrintJob => { const r = project.bodyDesign!.result.pieces.find((x) => x.id === p.id); return { regionId: p.id, name: p.name, minutes: r ? Math.max(5, Math.round(estimatePrint({ sizeMm: r.printMm, volumeMm3: r.volumeMm3, areaMm2: r.areaMm2, overhangMm3: p.print.supports ? r.overhangMm2 * 2 : 0 }).minutes.mid / 5) * 5) : null, sizeMm: r?.printMm ?? null, fitsBed: r && bed ? fits(r.printMm, bed) : null, basis: "estimator" }; });
  return [...own, ...(project.housing?.regions ?? []).filter((r) => PRINT_METHODS.has(r.method) && !r.prepared && !madeByShape(project, r)).map((region) => {
    const estimate = estimateRegion(region, project);
    const files = bodyFiles(project as LocalProject, region.id)?.length ?? 1;
    return { regionId: region.id, ...(files > 1 ? { files } : {}), name: region.name, minutes: estimate.minutes, sizeMm: estimate.sizeMm, fitsBed: estimate.sizeMm && bed ? fits(estimate.sizeMm, bed) : null, basis: estimate.basis };
  })];
}

/** "2시간 30분" / "40분" */
export function minutesText(minutes: number): string {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`;
}
