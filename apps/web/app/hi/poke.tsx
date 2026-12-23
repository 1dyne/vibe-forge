"use client";
import { useEffect, useRef, useState } from "react";
import Sprite from "./sprite";
import styles from "./hi.module.css";

const SAY = ["일해라!", "기다리고 있어요"];

/** 콕 찌르기: 누를 때마다 말이 번갈아 나오고, 모두가 누른 횟수가 쌓인다 */
export default function Poke({ instagram }: { instagram: string | null }) {
  const [total, setTotal] = useState<number | null>(null); // 서버가 알려 준 전체 횟수. 못 읽으면 숫자를 숨긴다
  const [mine, setMine] = useState(0); // 아직 서버 숫자에 안 더해진 내 몫
  const [taps, setTaps] = useState(0);
  const waiting = useRef(0);
  const sending = useRef(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  // 빠르게 여러 번 누르면 모아서 보낸다
  async function flush() {
    timer.current = null;
    if (sending.current || !waiting.current) return;
    const n = Math.min(waiting.current, 20);
    waiting.current -= n; sending.current = true;
    const count = await fetch("/api/hi/poke", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ n }), keepalive: true }).then(async (r) => (r.ok ? Number((await r.json()).count) : null), () => null);
    sending.current = false;
    setMine((m) => m - n); // 못 보낸 몫은 숫자에서도 뺀다
    if (count !== null) setTotal(count);
    if (waiting.current) timer.current = setTimeout(() => void flush(), 300);
  }
  useEffect(() => {
    fetch("/api/hi/poke").then(async (r) => { if (r.ok) { const { count } = await r.json(); setTotal((t) => Math.max(t ?? 0, Number(count))); } }).catch(() => undefined);
    const leave = () => void flush();
    addEventListener("pagehide", leave);
    return () => { removeEventListener("pagehide", leave); if (timer.current) clearTimeout(timer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  function poke() {
    waiting.current += 1;
    setMine((m) => m + 1); setTaps((t) => t + 1);
    if (!timer.current && !sending.current) timer.current = setTimeout(() => void flush(), 500);
  }

  return <div className={styles.poke}>
    <h3>메이커가 작업물도 안 올리는 계정을 찾았다면</h3>
    <div className={styles.pokeStage}>
      {taps ? <Sprite key={taps} motion="dalgrak-jump" size={104} once /> : <Sprite motion="dalgrak-wave" size={104} />}
      <p role="status">{taps > 0 && <b key={taps}>{SAY[(taps - 1) % 2]}</b>}</p>
    </div>
    <button type="button" onClick={poke}>콕 찌르기</button>
    {total !== null && <p className={styles.count}>지금까지 <b>{(total + mine).toLocaleString("ko-KR")}</b>번 찔렸어요</p>}
    {instagram && <a className={styles.insta} href={`https://www.instagram.com/${instagram}/`} target="_blank" rel="noopener noreferrer">인스타 @{instagram} 팔로우하고 감시하기</a>}
  </div>;
}
