"use client";
import { useEffect, useRef, useState } from "react";
import styles from "./hi.module.css";

/** 세로(9:16) 소개 영상. 소리 없이 저절로 시작하고, 움직임을 줄이기로 한 사람에게는 멈춘 채로 둔다 */
export default function IntroVideo({ src, poster }: { src: string; poster: string | null }) {
  const ref = useRef<HTMLVideoElement>(null);
  const [playing, setPlaying] = useState(false);
  const [muted, setMuted] = useState(true);
  useEffect(() => { if (!matchMedia("(prefers-reduced-motion:reduce)").matches) ref.current?.play().catch(() => undefined); }, []);
  return <div className={styles.film}>
    <video ref={ref} src={src} poster={poster ?? undefined} muted={muted} loop playsInline preload="metadata" onPlay={() => setPlaying(true)} onPause={() => setPlaying(false)} />
    <div>
      <button type="button" onClick={() => { const v = ref.current; if (v) void (v.paused ? v.play().catch(() => undefined) : v.pause()); }}>{playing ? "잠깐 멈추기" : "재생"}</button>
      <button type="button" onClick={() => setMuted((m) => !m)}>{muted ? "소리 켜기" : "소리 끄기"}</button>
    </div>
  </div>;
}
