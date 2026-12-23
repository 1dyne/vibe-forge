"use client";
import { useEffect, useState, type ReactNode } from "react";
import { Mockup } from "./lighter";
import Sprite from "./sprite";
import { useSeen } from "./use-scroll";
import styles from "./hi.module.css";

function Line({ who, first = false, children }: { who: "me" | "chief" | "jo"; first?: boolean; children: ReactNode }) {
  const { ref, seen } = useSeen<HTMLDivElement>();
  return <div ref={ref} className={styles.line} data-who={who} data-seen={seen}>
    {who === "chief" && <span className={styles.face}>{first && <Sprite motion="dalgrak-wave" size={84} label="대장 달그락" />}</span>}
    <p>{children}</p>
    {who === "jo" && <span className={styles.face}><Sprite motion="jo-bob" size={96} label="조수 까치 조" /></span>}
  </div>;
}

/** 대장 달그락과 나눈 이야기. 설계를 고르고 목업을 확인한다 */
export function Talk() {
  const { ref, seen } = useSeen<HTMLDivElement>();
  const [pick, setPick] = useState<"photo" | "color" | null>(null);
  // 고르지 않고 지나가도 이야기는 이어진다
  useEffect(() => { if (!seen || pick) return; const t = setTimeout(() => setPick("color"), 5000); return () => clearTimeout(t); }, [seen, pick]);
  return <section className={styles.talk}>
    <h2>그래서 달그락한테<br />말해 봤어요</h2>
    <Line who="me">오늘 본 예쁜 하늘을, 너도 같이 볼 수 있으면 좋겠어요</Line>
    <Line who="chief" first>오, 좋아요! 사진으로 담을까요, 색만 담을까요?</Line>
    <div ref={ref} className={styles.choice} data-picked={pick ?? undefined}>
      <button type="button" aria-pressed={pick === "photo"} onClick={() => setPick("photo")}>사진으로요</button>
      <button type="button" aria-pressed={pick === "color"} onClick={() => setPick("color")}>색만 담을래요</button>
    </div>
    <div className={styles.reply}>{pick && <div className={styles.line} data-who="chief" data-seen key={pick}><span className={styles.face} /><p>{pick === "photo" ? "사진은 카메라가 들어가서 조금 더 어려워요. 처음엔 색만 담아 봐요!" : "그럼 훨씬 쉬워요. 작은 부품 하나면 돼요!"}</p></div>}</div>
    <Line who="jo">색 센서 찾아왔어요! 하늘색을 숫자로 읽는 부품이에요</Line>
    <Line who="chief" first>모양은 어떤 게 좋아요?</Line>
    <Line who="me">지포 라이터요! 착 열면 하늘색 불꽃이 켜지게요</Line>
    <Line who="chief" first>이런 모양 맞아요?</Line>
    <Mockup />
    <Line who="me">와, 이거예요!</Line>
  </section>;
}

const TEAM = [
  { img: "hw", name: "전자회로 달그락", does: "부품끼리 선을 이어요" },
  { img: "me", name: "기구설계 달그락", does: "부품이 들어갈 몸통을 그려요" },
  { img: "sw", name: "소프트웨어 달그락", does: "색을 읽는 코드를 짜요" },
  { img: "id", name: "제품 디자인 달그락", does: "불꽃을 하늘색으로 칠해요" }
];
// 각자 붙들고 있는 일. 라이터의 실제 부품과 치수로 그린다
const JOBS: Record<string, ReactNode> = {
  hw: <svg viewBox="0 0 150 96"><g className={styles.wire}><path pathLength={1} d="M52 30H92V22h12" /><path pathLength={1} d="M52 48h52" /><path pathLength={1} d="M52 66H92v8h12" /></g><rect x="14" y="16" width="38" height="64" rx="4" fill="#3b7f9d" /><rect x="104" y="12" width="34" height="19" rx="3" fill="#6bb39f" /><rect x="104" y="38" width="34" height="20" rx="3" fill="#e0f0ec" /><rect x="104" y="65" width="34" height="19" rx="3" fill="#f2a07b" /><g className={styles.tags}><text x="33" y="52">NU40</text><text x="121" y="25">색</text><text x="121" y="52">화면</text><text x="121" y="78">불꽃</text></g></svg>,
  me: <svg viewBox="0 0 150 96"><g className={styles.draft}><path pathLength={1} d="M50 40h50v42q0 4-4 4H54q-4 0-4-4Z" /><path pathLength={1} d="M100 40l28-26-22-10-26 26Z" /><path pathLength={1} d="M60 40V28h20v12" /><path pathLength={1} d="M60 52h28v16H60Z" /><path pathLength={1} d="M36 10v76M32 10h8M32 86h8" /></g><g className={styles.dim}><text x="18" y="46">138</text><text x="18" y="59">mm</text></g></svg>,
  sw: <pre className={styles.code}><span>if (단추.눌림()) {"{"}</span><span>{"  색 = 센서.읽기();"}</span><span>{"  불꽃.켜기(색);"}</span><span>{"}"}</span></pre>,
  id: <svg viewBox="0 0 150 96"><g className={styles.paint}><path d="M58 88h34c5-9 4-13 2-18H56c-3 6-2 12 2 18Z" fill="#F2A07B" /><path d="M56 69h38c-1-7-4-12-7-16H63c-4 5-6 10-7 16Z" fill="#F6C9A0" /><path d="M63 52h23c-2-6-4-10-6-14H70c-4 5-6 9-7 14Z" fill="#E8D9E6" /><path d="M70 37h9c0-6-1-10-2-14h-3c-2 5-4 8-4 14Z" fill="#A9C9EC" /><path d="M74 22h3c0-6-1-10-1-15-2 5-3 9-2 15Z" fill="#6FA3DD" /></g></svg>
};

/** 같이 만들 달그락들이 나와서 일하는 모습 */
export function Team() {
  const { ref, seen } = useSeen<HTMLUListElement>("0px 0px -30% 0px");
  return <section className={styles.team}>
    <Line who="chief" first>좋아요! 같이 만들 친구들을 부를게요</Line>
    <ul ref={ref} data-seen={seen}>{TEAM.map((t, i) => <li key={t.img} style={{ animationDelay: `${i * 0.25}s` }}>
      <div className={styles.job} aria-hidden>{JOBS[t.img]}</div>
      <span className={styles.think} style={{ animationDelay: `${i * -0.7}s` }} aria-hidden>{["idle", "thinking_1", "thinking_2"].map((f) => <img key={f} src={`/characters/${t.img}/${f}.png`} alt="" width={72} height={72} />)}</span>
      <p><b>{t.name}</b>{t.does}</p>
    </li>)}</ul>
  </section>;
}
