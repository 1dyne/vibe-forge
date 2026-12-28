import type { LocalProject } from "./project-types";

// 3D 출력을 어디서 하기로 했는가. 준비하기에서 고른 것 하나를 값·장바구니·만들기가 함께 읽는다.

export type PrintWay = "own" | "makerspace" | "service";
const SERVICE = /(출력|프린트|프린팅).{0,4}(대행|서비스)/;
/** 설계도의 줄이 물건이 아니라 '출력을 맡기는 값'인가 */
export const isPrintService = (name: string): boolean => SERVICE.test(name);
/** 고른 곳. 아직 고르지 않았으면 null */
export function printWay(project: Partial<Pick<LocalProject, "workflow">>): PrintWay | null {
  const access = project.workflow?.profile?.printerAccess;
  return access === "own" || access === "service" ? access : access === "makerspace" || access === "makerspace_have" ? "makerspace" : null;
}
/** 출력 대행의 살 곳. 전자부품 가게에서 찾지 않는다 */
export const SERVICE_SHOP = "출력 대행";
export const SERVICE_SEARCH = "3D 프린터 출력 대행";
/** 출력 대행 줄을 고른 방식에 맞춘다: 집이나 메이커스페이스에서 뽑으면 빼고(이미 받은 것은 남긴다), 맡기면 전자부품 가게가 아니라 대행 업체에서 찾는다 */
export function byPrintWay<R extends { name: string; status: string; where: string; search: string; service?: true }>(project: Partial<Pick<LocalProject, "workflow">>, rows: R[]): R[] {
  const way = printWay(project);
  return rows.filter((r) => !(isPrintService(r.name) && (way === "own" || way === "makerspace") && r.status !== "received"))
    .map((r) => (isPrintService(r.name) ? { ...r, where: SERVICE_SHOP, search: SERVICE_SEARCH, service: true as const } : r));
}
