import type { HousingOption, HousingPlan, LocalProject } from "./project-types";

// 3D 출력에 걸리는 시간은 한 곳에서 읽는다: 하우징 계획에 부위마다 적힌 시간의 합(만들기 순서가 쓰는 것과 같은 값).
// 계획에 시간이 없을 때만 형태에서 어림한 범위를 보인다. 계산만 한다.

const PRINTS: ReadonlySet<string> = new Set(["print_fdm", "print_resin", "print_flex"]);
/** 뽑을 부위의 시간을 다 알 때의 합(시간). 하나라도 모르면 null */
export function plannedPrintHours(housing: Pick<HousingPlan, "regions"> | null | undefined): number | null {
  const list = (housing?.regions ?? []).filter((r) => PRINTS.has(r.method) && !r.prepared);
  if (!list.length || list.some((r) => !(r.timeHours != null && r.timeHours > 0))) return null;
  return Math.round(list.reduce((n, r) => n + r.timeHours!, 0) * 10) / 10;
}
/** 세 갈래 비교의 시간. 프린트 갈래는 부위 계획이 나온 뒤에는 그 합을 쓰고, 그 밖의 값은 기다리는 시간까지 넣은 어림이라고 적는다 */
export function optionTimeText(project: Pick<LocalProject, "housing">, o: Pick<HousingOption, "path" | "timeHours">): string {
  const planned = o.path === "print_cast" ? plannedPrintHours(project.housing) : null;
  return planned != null ? `출력 ${planned}시간` : o.timeHours == null ? "확인 필요" : `기다림 포함 ${o.timeHours}시간`;
}
