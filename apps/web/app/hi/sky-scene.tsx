"use client";
import { SKY } from "./oled";
import { useScroll } from "./use-scroll";
import styles from "./hi.module.css";

// 첫 장면: 예쁜 하늘을 보다가 라이터를 떠올리는 순간. 하늘은 라이터가 담는 색 다섯 개 그대로 칠한다.
const LINES = [
  <>오늘 하늘,<br />진짜 예쁘다</>,
  <>사진으로 찍으면<br />왜 이 색이 안 나오지?</>,
  <>너도 같이 보면 좋겠는데,<br />벌써 해가 졌네</>,
  <>라이터처럼 착! 켜면<br />오늘 하늘이 켜진다면?</>,
  <>이런 거 만들고 싶다!</>
];
const Sky = ({ colors }: { colors: string[] }) => <span className={styles.bands}>{[...colors].reverse().map((c) => <i key={c} style={{ background: c }} />)}</span>;

export default function SkyScene() {
  const { ref, progress } = useScroll<HTMLElement>();
  const step = Math.min(LINES.length - 1, Math.floor(progress * LINES.length));
  return <section ref={ref} className={styles.sky} aria-label="하늘을 보다가 떠올린 것">
    <div className={styles.skyPin} data-step={step}>
      <div aria-hidden>
        <Sky colors={SKY} />
        <span className={styles.sun} />
        <span className={styles.night} />
        <svg className={styles.roofs} viewBox="0 0 390 120" preserveAspectRatio="xMidYMax slice"><path d="M-400 120V74H18V44l30-22 30 22v30h24V58h62v24h20V34h12V18h8v16h34v48h28V52l36-20 36 20v26h22V62h48v16H800v82H-400Z" /></svg>
        <div className={styles.phone}><Sky colors={["#b9a79c", "#c3b8ad", "#c4c1c2", "#b5bcc4", "#9fabb8"]} /></div>
        <svg className={styles.sketch} viewBox="0 0 220 260">
          <g className={styles.fire}>{SKY.map((c, i) => <path key={c} d={["M72 118h36c3-9 2-14 0-20H72c-3 7-3 13 0 20Z", "M71 97h38c-1-7-3-12-6-17H77c-3 5-5 10-6 17Z", "M78 79h24c-1-6-3-11-5-15H84c-3 4-5 9-6 15Z", "M85 63h11c0-6-2-10-3-14h-4c-2 4-4 8-4 14Z", "M90 48h3c0-7-1-12-3-18-1 6-2 11 0 18Z"][i]} fill={c} style={{ transitionDelay: `${0.7 + i * 0.14}s` }} />)}</g>
          <g className={styles.pencil}>
            <path pathLength={1} d="M40 142h112v92q0 10-10 10H50q-10 0-10-10Z" />
            <path pathLength={1} d="M62 142v-23h56v23M72 130h.1M84 130h.1M96 130h.1M108 130h.1M128 142v-10h14v10" />
            <path pathLength={1} d="M152 142l12-10M160 136l46-60q-4-8-12-13l-24-15q-9-5-14 3l-32 46Z" />
            <path pathLength={1} d="M66 166h60v34H66Z" />
          </g>
        </svg>
      </div>
      <p className={styles.brand}>달그락 대장간</p>
      <h1 key={step} className={styles.thought}>{LINES[step]}</h1>
      {step === 0 && <p className={styles.down}>아래로 내려 보세요<span aria-hidden>↓</span></p>}
    </div>
  </section>;
}
