"use client";
import { useEffect, useRef, useState } from "react";

/** 화면에 붙어 있는 구역을 얼마나 내려왔는지(0~1)와, 가까이 왔는지 */
export function useScroll<T extends HTMLElement>() {
  const ref = useRef<T>(null);
  const [progress, setProgress] = useState(0);
  const [near, setNear] = useState(false);
  useEffect(() => {
    const el = ref.current!;
    let raf = 0;
    const read = () => { raf = 0; const r = el.getBoundingClientRect(); setProgress(Math.min(1, Math.max(0, -r.top / Math.max(1, r.height - innerHeight)))); };
    const later = () => { raf ||= requestAnimationFrame(read); };
    const seen = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "200px" });
    seen.observe(el); read();
    addEventListener("scroll", later, { passive: true }); addEventListener("resize", later);
    return () => { seen.disconnect(); cancelAnimationFrame(raf); removeEventListener("scroll", later); removeEventListener("resize", later); };
  }, []);
  return { ref, progress, near };
}

/** 한 번이라도 화면에 들어왔는지 */
export function useSeen<T extends HTMLElement>(margin = "0px 0px -18% 0px") {
  const ref = useRef<T>(null);
  const [seen, setSeen] = useState(false);
  useEffect(() => {
    const io = new IntersectionObserver(([e]) => { if (e.isIntersecting) { setSeen(true); io.disconnect(); } }, { rootMargin: margin });
    io.observe(ref.current!);
    return () => io.disconnect();
  }, [margin]);
  return { ref, seen };
}
