"use client";
import { useRef, useState } from "react";
import styles from "./early.module.css";

type Kind = "cheer" | "nag";
const SAY: Record<Kind, string[]> = {
  cheer: ["고마워요! 망치질이 빨라졌어요!", "우와, 힘이 나요!", "뚝딱뚝딱! 더 열심히 지을게요!"],
  nag: ["네! 지금 바로 망치 들었어요!", "앗, 들켰다. 일하러 갈게요!", "안 쉬었어요! 진짜예요!"]
};

/** 응원하기·일해라: 누르면 달그락이 대답하고 몇 번째인지 알려 준다. 메일을 남기지 않아도 누를 수 있다 */
export default function Cheer() {
  const [said, setSaid] = useState<{ kind: Kind; text: string; count: number | null; n: number } | null>(null);
  const n = useRef(0);
  async function press(kind: Kind) {
    const mine = ++n.current;
    setSaid({ kind, text: SAY[kind][(mine - 1) % 3], count: null, n: mine });
    const count = await fetch("/api/find/cheer", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind }) }).then(async (r) => (r.ok ? Number((await r.json()).count) : null), () => null);
    if (count) setSaid((s) => (s?.n === mine ? { ...s, count } : s));
  }
  return (
    <div className={styles.cheer}>
      <div className={styles.cheerRow}>
        <button type="button" onClick={() => void press("cheer")}><span aria-hidden>📣</span> 응원하기</button>
        <button type="button" onClick={() => void press("nag")}><span aria-hidden>🔨</span> 일해라!</button>
      </div>
      <p role="status" key={said?.n ?? 0} className={said ? styles.say : undefined}>{said && <><b>{said.text}</b>{said.count ? ` ${said.count.toLocaleString("ko-KR")}번째 ${said.kind === "cheer" ? "응원이에요" : "일해라예요"}.` : ""}</>}</p>
    </div>
  );
}
