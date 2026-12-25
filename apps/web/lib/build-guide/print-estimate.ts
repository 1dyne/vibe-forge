import { regionBox } from "../housing-geom";
import type { HousingRegion, LocalProject } from "../project-types";
import type { PrintJob } from "./types";

// 출력 시간·크기 추정이 들어올 자리.
//
// 출력 추정기는 따로 만들어지고 있다. 여기는 그 추정기가 지켜야 할 작은 약속(PrintEstimator)과,
// 합쳐지기 전까지 쓰는 임시 계산(stubEstimator)만 둔다. 추정기가 들어오면 setPrintEstimator로 바꿔 끼운다.
// 임시 계산의 값은 '어림'이라고 표시된다(basis: rough). 사람에게 정확한 시간처럼 보이지 않게 한다.

export type PrintEstimate = { minutes: number | null; sizeMm: [number, number, number] | null; basis: PrintJob["basis"] };
export type PrintEstimator = (region: HousingRegion, project: Pick<LocalProject, "productForm" | "housing" | "workflow">) => PrintEstimate | null;

export const PRINT_METHODS: ReadonlySet<string> = new Set(["print_fdm", "print_resin", "print_flex"]);

/** 겉넓이 × 벽 두께로 재료 부피를 어림하고, 시간당 15cm³로 본다. 준비 10분을 더한다. 추정기가 들어오기 전의 임시 값이다 */
export const stubEstimator: PrintEstimator = (region, project) => {
  const box = regionBox(region, project.productForm);
  const sizeMm = box ? ([0, 1, 2].map((k) => Math.round(box.max[k] - box.min[k])) as [number, number, number]) : null;
  if (region.timeHours != null && region.timeHours > 0) return { minutes: Math.round(region.timeHours * 60), sizeMm, basis: "housing_time" };
  if (!sizeMm) return { minutes: null, sizeMm: null, basis: "unknown" };
  const [x, y, z] = sizeMm;
  const areaMm2 = 2 * (x * y + x * z + y * z);
  const wall = region.material.thicknessMm ?? 2;
  const cm3 = (areaMm2 * wall * 1.3) / 1000;
  return { minutes: Math.max(20, Math.round(((cm3 / 15) * 60 + 10) / 5) * 5), sizeMm, basis: "rough" };
};

const key = Symbol.for("dalgeurak.printEstimator");
/** 출력 추정기를 끼운다. null이면 임시 계산으로 돌아간다 */
export function setPrintEstimator(estimator: PrintEstimator | null) { (globalThis as Record<symbol, unknown>)[key] = estimator; }
const current = (): PrintEstimator => ((globalThis as Record<symbol, unknown>)[key] as PrintEstimator | null | undefined) ?? stubEstimator;

/** 프린터 판 크기: 하우징 계획에 적힌 프린터 → 다니는 메이커스페이스 */
function bedOf(project: Pick<LocalProject, "housing" | "workflow">): [number, number, number] | null {
  return project.housing?.printer?.bedMm ?? project.workflow?.profile.makerspaces?.find((m) => m.maxPrintMm)?.maxPrintMm ?? null;
}
function fits(size: [number, number, number], bed: [number, number, number]): boolean {
  const a = [...size].sort((p, q) => p - q), b = [...bed].sort((p, q) => p - q);
  return a.every((v, i) => v <= b[i]);
}

/** 출력할 부위마다의 시간·크기. 미리 끼워 둔(prepared) 부위는 이미 출력돼 있으므로 뺀다 */
export function printJobs(project: Pick<LocalProject, "productForm" | "housing" | "workflow">): PrintJob[] {
  const bed = bedOf(project);
  return (project.housing?.regions ?? []).filter((r) => PRINT_METHODS.has(r.method) && !r.prepared).map((region) => {
    const estimate = current()(region, project) ?? stubEstimator(region, project) ?? { minutes: null, sizeMm: null, basis: "unknown" as const };
    return { regionId: region.id, name: region.name, minutes: estimate.minutes, sizeMm: estimate.sizeMm, fitsBed: estimate.sizeMm && bed ? fits(estimate.sizeMm, bed) : null, basis: estimate.basis };
  });
}

/** "2시간 30분" / "40분" */
export function minutesText(minutes: number): string {
  const h = Math.floor(minutes / 60), m = Math.round(minutes % 60);
  return h ? (m ? `${h}시간 ${m}분` : `${h}시간`) : `${m}분`;
}
