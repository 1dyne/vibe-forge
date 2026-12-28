"use client";
import { useEffect, useLayoutEffect, useState, type RefObject } from "react";
import { keyboardView, NARROW_PX } from "../lib/narrow";

/** 대화와 탭 화면을 한 번에 하나만 보이는 좁은 폭인지(app/css/tabs.css의 @container chat과 같은 자리를 잰다) */
export function useNarrow(panel: RefObject<HTMLElement | null>): boolean {
  const [narrow, setNarrow] = useState(false);
  useLayoutEffect(() => {
    const el = panel.current;
    if (!el) return;
    const read = () => setNarrow(el.clientWidth > 0 && el.clientWidth < NARROW_PX);
    read();
    const seen = new ResizeObserver(read);
    seen.observe(el);
    return () => seen.disconnect();
  }, [panel]);
  return narrow;
}

/** 휴대폰 키보드가 올라와 있는지. 올라온 동안 보이는 높이와 밀린 만큼을 --vvh·--vvt로 알려, 입력창이 키보드 바로 위에 오게 한다 */
export function useKeyboard(on: boolean): boolean {
  const [up, setUp] = useState(false);
  useEffect(() => {
    const view = window.visualViewport;
    if (!on || !view) { setUp(false); return; }
    const root = document.documentElement;
    let shown = false;
    const read = () => {
      // 한번 올라온 키보드는 화면이 다시 커질 때까지 올라온 것으로 본다(단추로 초점이 옮겨 가도 자리가 튀지 않게)
      const typing = shown || !!document.activeElement?.matches("textarea,input,select,[contenteditable=true]");
      const seen = keyboardView({ inner: window.innerHeight, height: view.height, top: view.offsetTop, scale: view.scale, typing });
      if (seen) { root.style.setProperty("--vvh", `${seen.height}px`); root.style.setProperty("--vvt", `${seen.top}px`); }
      shown = !!seen;
      setUp(shown);
    };
    read();
    view.addEventListener("resize", read); view.addEventListener("scroll", read);
    document.addEventListener("focusin", read); document.addEventListener("focusout", read);
    return () => { view.removeEventListener("resize", read); view.removeEventListener("scroll", read); document.removeEventListener("focusin", read); document.removeEventListener("focusout", read); root.style.removeProperty("--vvh"); root.style.removeProperty("--vvt"); };
  }, [on]);
  return up;
}
