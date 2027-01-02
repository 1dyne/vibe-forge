import { regionBox } from "./housing-geom";
import { estimatePrint } from "./shape/print-estimate";
import type { HousingOption, HousingPlan, HousingRegion, LocalProject } from "./project-types";

// 3D 출력에 걸리는 시간은 한 곳에서 읽는다: 하우징 계획에 부위마다 적힌 시간의 합(만들기 순서가 쓰는 것과 같은 값).
// 계획에 시간이 없을 때만 형태에서 어림한 범위를 보인다. 계산만 한다.

const PRINTS: ReadonlySet<string> = new Set(["print_fdm", "print_resin", "print_flex"]);
/**
 * 이 부위를 아무리 꽉 채워 느리게 뽑아도 넘지 않는 시간(시간). 크기를 모르면 null.
 * 감싸는 상자를 통째로 채운 덩어리의 가장 긴 어림에 세 배와 한 시간을 더한 넉넉한 값이다: 사람이나 대장이 적은 그럴듯한 값은 걸리지 않는다.
 */
export function printHoursCeiling(region: Pick<HousingRegion, "shapeRefs">, form: LocalProject["productForm"]): number | null {
  const box = regionBox(region as HousingRegion, form); if (!box) return null;
  const [x, y, z] = [0, 1, 2].map((k) => box.max[k] - box.min[k]); if (!(x > 0 && y > 0 && z > 0)) return null;
  return (estimatePrint({ sizeMm: [x, y, z], volumeMm3: x * y * z, areaMm2: 2 * (x * y + y * z + z * x), overhangMm3: 0 }).minutes.high * 3) / 60 + 1;
}
/** 뽑는 시간으로 적힌 값이 크기에 견줘 터무니없는가. 작은 케이스에 '출력 72시간'이 적혀 있었다: 맡기고 기다리는 사흘이나 접착제가 굳는 시간을 넣은 값이다 */
export function waitNotPrint(region: Pick<HousingRegion, "shapeRefs" | "method" | "timeHours">, form: LocalProject["productForm"]): boolean {
  const top = PRINTS.has(region.method) && region.timeHours ? printHoursCeiling(region, form) : null;
  return top != null && region.timeHours! > top;
}
/** 저장하기 전에: 기다리는 시간이 든 값을 빼고(모르는 것으로 두면 크기에서 어림한다), 무엇을 뺐는지 대장에게 알린다 */
export function dropWaitHours(regions: HousingRegion[], form: LocalProject["productForm"]): string[] {
  return regions.filter((r) => waitNotPrint(r, form)).map((r) => { const was = r.timeHours; r.timeHours = null; return `${r.name}: 출력 ${was}시간은 이 크기에 나올 수 없는 시간이라 빼고 크기에서 어림했어요. timeHours에는 프린터가 도는 시간만 넣고, 맡기고 기다리는 날이나 굳는 시간은 process에 적어요.`; });
}
/** 뽑을 부위의 시간을 다 알 때의 합(시간). 하나라도 모르거나, 크기에 견줘 터무니없으면(form을 주었을 때) null */
export function plannedPrintHours(housing: Pick<HousingPlan, "regions"> | null | undefined, form?: LocalProject["productForm"]): number | null {
  const list = (housing?.regions ?? []).filter((r) => PRINTS.has(r.method) && !r.prepared);
  if (!list.length || list.some((r) => !(r.timeHours != null && r.timeHours > 0))) return null;
  if (form && list.some((r) => waitNotPrint(r, form))) return null;
  return Math.round(list.reduce((n, r) => n + r.timeHours!, 0) * 10) / 10;
}
/** 세 갈래 비교의 시간. 프린트 갈래는 부위 계획이 나온 뒤에는 그 합을 쓰고, 그 밖의 값은 기다리는 시간까지 넣은 어림이라고 적는다 */
export function optionTimeText(project: Pick<LocalProject, "housing"> & Partial<Pick<LocalProject, "productForm">>, o: Pick<HousingOption, "path" | "timeHours">): string {
  const planned = o.path === "print_cast" ? plannedPrintHours(project.housing, project.productForm) : null;
  return planned != null ? `출력 ${planned}시간` : o.timeHours == null ? "확인 필요" : `기다림 포함 ${o.timeHours}시간`;
}
