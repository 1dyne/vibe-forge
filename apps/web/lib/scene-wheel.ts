// 3D 그림 위에서 마우스 바퀴: 페이지가 굴러야 한다. 그림이 바퀴를 먹으면 글과 단추까지 내려갈 수 없다.
//  - 그냥 바퀴: 페이지를 굴린다.
//  - Ctrl(맥은 ⌘)+바퀴, 트랙패드 두 손가락 벌리기(브라우저가 ctrl+wheel로 알린다): 확대·축소
//  - 그림을 한 번 누른 뒤 마우스가 그림 위에 머무는 동안, 또는 크게 보기: 바퀴로 확대·축소

/** 이 바퀴를 그림의 확대·축소로 쓸 것인가 */
export const wheelZooms = (e: Pick<WheelEvent, "ctrlKey" | "metaKey">, state: { picked: boolean; big: boolean }): boolean => e.ctrlKey || e.metaKey || state.picked || state.big;

/**
 * 그림 칸(el)에서 확대·축소로 쓰지 않을 바퀴를 조작 장치(OrbitControls)에 닿기 전에 거른다. 막지 않으므로 페이지가 굴러간다.
 * 손가락: 칸의 CSS touch-action이 정한 대로 둔다(OrbitControls가 캔버스에 none을 박는 것을 푼다).
 */
export function pageFirstWheel(el: HTMLElement, canvas: HTMLElement): () => void {
  let picked = false;
  const wheel = (e: WheelEvent) => { if (!wheelZooms(e, { picked, big: !!el.closest('[data-big="true"], [role="dialog"], dialog, :fullscreen') })) e.stopPropagation(); };
  const pick = () => { picked = true; }, leave = () => { picked = false; };
  // 바깥 칸에서 먼저(capture) 받아야 캔버스의 처리보다 앞선다
  el.addEventListener("wheel", wheel, { capture: true, passive: true });
  el.addEventListener("click", pick);
  el.addEventListener("pointerleave", leave);
  canvas.style.touchAction = "auto";
  return () => { el.removeEventListener("wheel", wheel, { capture: true }); el.removeEventListener("click", pick); el.removeEventListener("pointerleave", leave); };
}
