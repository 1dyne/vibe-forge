// 달그락 마을(걸어 다니는 마을·지도·이웃·도감·소원 등불)은 아직 준비 중이라 닫아 둔다.
// 열 때는 이 값을 true로 바꾼다. 도깨비불 찾기(/find)와 내 대장간(/f/…)은 닫지 않는다.
export const VILLAGE_OPEN = false;

const CLOSED = ["/find/village", "/find/world", "/find/map", "/find/wish", "/find/neighbors", "/find/dex", "/find/random"];
/** 닫혀 있는 동안 '준비 중' 화면으로 보낼 주소인가 */
export const villageClosedPath = (pathname: string) => !VILLAGE_OPEN && CLOSED.some((p) => pathname === p || pathname.startsWith(`${p}/`));
