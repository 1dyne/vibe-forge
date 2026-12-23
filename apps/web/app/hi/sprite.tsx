import type { CSSProperties } from "react";
import styles from "./hi.module.css";

// 다인이 그린 움직임(가로 한 줄 그림)을 한 장씩 넘겨 보여 준다. 움직임을 줄이기로 한 사람에게는 첫 장만 보인다.
const FRAMES = { "dalgrak-wave": 25, "dalgrak-jump": 23, "dalgrak-dance": 25, "jo-bob": 16 };

export default function Sprite({ motion, size, label, once = false }: { motion: keyof typeof FRAMES; size: number; label?: string; once?: boolean }) {
  const n = FRAMES[motion];
  const style: CSSProperties = { width: size, height: size, backgroundImage: `url(/hi/sprites/${motion}.webp)`, backgroundSize: `${n * 100}% 100%`, animationDuration: `${n * 80}ms`, animationTimingFunction: `steps(${n}, jump-none)`, animationIterationCount: once ? 1 : "infinite" };
  return <span className={styles.sprite} style={style} role={label ? "img" : undefined} aria-label={label} aria-hidden={label ? undefined : true} />;
}
