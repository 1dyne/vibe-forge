import { estimateRegion, minutesText } from "./build-guide/print-estimate";
import { waitNotPrint } from "./print-time";
import type { HousingRegion, LocalProject } from "./project-types";

// 하우징 계획의 시간을 사람에게 보이는 글. 하우징 상세 화면과 내려받는 제작 계획이 함께 쓴다. 계산만 한다.
// 저장된 값은 바꾸지 않는다. 맡기고 기다리는 날까지 든 출력 시간은 만들기 순서와 같은 기준(print-time.ts)으로 거르고, 만들기 순서와 같은 어림을 보인다.

type P = Pick<LocalProject, "productForm" | "housing" | "workflow">;
const KNOWN = (r: HousingRegion) => r.timeHours != null;
const guess = (project: P, r: HousingRegion): number | null => estimateRegion(r, project).minutes;

/** 부위 하나의 시간: "1.5시간", "약 45분(크기에서 어림)". 모르면 null */
export function regionTimeText(project: P, r: HousingRegion): string | null {
  if (!KNOWN(r)) return null;
  if (!waitNotPrint(r, project.productForm)) return `${r.timeHours}시간`;
  const minutes = guess(project, r); return minutes == null ? null : `약 ${minutesText(minutes)}(크기에서 어림)`;
}
/** 모든 부위의 합. 거른 값이 없으면 저장된 합 그대로다 */
export function housingTimeText(project: P): string {
  const h = project.housing, unknown = "시간 확인 필요"; if (!h || h.totals.timeHours == null) return unknown;
  const bad = h.regions.filter((r) => waitNotPrint(r, project.productForm)); if (!bad.length) return `${h.totals.timeHours}시간`;
  const list = h.regions.filter(KNOWN).map((r) => (bad.includes(r) ? guess(project, r) : r.timeHours! * 60));
  return list.some((m) => m == null) ? unknown : `약 ${minutesText(list.reduce<number>((n, m) => n + m!, 0))}`;
}
