"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import { SKY } from "./oled";
import Sprite from "./sprite";
import { POD_WORK, SCALE_WORK, SKY_WORK, TALKS, type Work } from "./works-data";
import type { Model } from "./work-model";
import styles from "./hi.module.css";

const SLIDES = [{ title: "하늘 라이터", work: SKY_WORK }, { title: "조 번역기", work: null }, { title: "움직임 포드", work: POD_WORK }, { title: "나사 저울", work: SCALE_WORK }];

/** 요즘 만드는 것들. 아래로 스크롤하면 조립되고, 옆으로 넘기면 다음 작업물이 나온다 */
export default function Works() {
  const section = useRef<HTMLElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  const [now, setNow] = useState(0);
  const [near, setNear] = useState(false); // 화면에 보이는 동안만 3D를 그린다
  const [progress, setProgress] = useState(0); // 0~1, 이 구역을 얼마나 내려왔는지

  useEffect(() => {
    const el = section.current!;
    let raf = 0;
    const read = () => { raf = 0; const r = el.getBoundingClientRect(), room = r.height - innerHeight; setProgress(Math.min(1, Math.max(0, (-r.top + innerHeight * 0.25) / (room * 0.92 + innerHeight * 0.25)))); };
    const later = () => { raf ||= requestAnimationFrame(read); };
    const seen = new IntersectionObserver(([e]) => setNear(e.isIntersecting), { rootMargin: "200px" });
    seen.observe(el); read();
    addEventListener("scroll", later, { passive: true }); addEventListener("resize", later);
    return () => { seen.disconnect(); cancelAnimationFrame(raf); removeEventListener("scroll", later); removeEventListener("resize", later); };
  }, []);
  const go = useCallback((i: number) => { const s = strip.current!; s.scrollTo({ left: i * s.clientWidth, behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth" }); }, []);

  return <section ref={section} className={styles.works} aria-label="요즘 만드는 것들">
    <div className={styles.pin}>
      <div className={styles.worksHead}>
        <h2>요즘 만드는 것들</h2>
        <nav aria-label="작업물 고르기">{SLIDES.map((s, i) => <button key={s.title} type="button" aria-current={i === now} onClick={() => go(i)}>{s.title}</button>)}</nav>
      </div>
      <div ref={strip} className={styles.strip} onScroll={(e) => { const s = e.currentTarget; setNow(Math.min(SLIDES.length - 1, Math.max(0, Math.round(s.scrollLeft / s.clientWidth)))); }}>
        {SLIDES.map((s, i) => <article key={s.title} className={styles.slide} aria-label={s.title} inert={i !== now}>
          {s.work ? <WorkSlide work={s.work} active={near && i === now} progress={progress} /> : <JoSlide active={near && i === now} progress={progress} />}
        </article>)}
      </div>
      <p className={styles.guide}><button type="button" onClick={() => go(now - 1)} disabled={now === 0} aria-label="앞 작업물">‹</button><span>{progress < 0.97 ? "내리면 조립되고, 옆으로 넘기면 다른 작업물이 나와요" : "옆으로 넘기면 다른 작업물이 나와요"}</span><button type="button" onClick={() => go(now + 1)} disabled={now === SLIDES.length - 1} aria-label="다음 작업물">›</button></p>
    </div>
  </section>;
}

function WorkSlide({ work, active, progress }: { work: Work; active: boolean; progress: number }) {
  const host = useRef<HTMLDivElement>(null);
  const model = useRef<Model | null>(null);
  const [step, setStep] = useState(0);
  const [pick, setPick] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [sky, setSky] = useState(0);
  const [opened, setOpened] = useState(false);
  const total = work.steps.length;
  const goal = useRef(0);
  goal.current = Math.max(0.9, progress * total);

  useEffect(() => { if (active) setOpened(true); }, [active]);
  const live = useRef(active); live.current = active;
  useEffect(() => {
    if (!opened) return;
    let gone = false;
    import("./work-model").then((m) => m.buildModel(host.current!, work, setStep)).then((m) => {
      if (gone) { m.dispose(); return; }
      model.current = m; m.target(goal.current); m.show(live.current);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; model.current?.dispose(); model.current = null; };
  }, [opened, work]);
  // 다른 작업물에서 넘어오면 처음부터 조립하는 모습을 보여 준다
  useEffect(() => { const m = model.current; if (!m) return; if (active) m.replay(); m.show(active); }, [active]);
  useEffect(() => { setPick(null); model.current?.focus(null); model.current?.target(goal.current); }, [progress]);

  function choose(id: string) {
    const next = pick === id ? null : id;
    setPick(next); model.current?.focus(next);
    // 아직 안 나온 부품을 누르면 그 부품이 들어가는 데까지 보여 준다
    model.current?.target(next ? Math.max(goal.current, work.steps.findIndex((s) => s.parts.includes(next)) + 1) : goal.current);
  }
  const part = work.parts.find((p) => p.id === pick);
  const seen = new Set(work.steps.slice(0, step + 1).flatMap((s) => s.parts));
  const finished = step === total - 1;
  return <>
    <h3>{work.title}</h3>
    <p className={styles.line}>{work.line}</p>
    <div ref={host} className={styles.stage} role="img" aria-label={`${work.title}의 3D 조립 과정`}>
      {failed && <p>이 기기에서는 3D를 보여 줄 수 없어요.</p>}
      {work.id === "sky" && finished && <button type="button" className={styles.snap} onClick={() => { const n = sky >= 5 ? 0 : sky + 1; setSky(n); model.current?.snap(n); }}>{sky >= 5 ? "처음부터 다시" : "하늘색 찍기"}{sky > 0 && <i aria-hidden>{SKY.map((c, i) => <b key={c} style={{ background: i < sky ? c : undefined }} />)}</i>}</button>}
    </div>
    <p className={styles.say} aria-live="polite">{part ? <><b>{part.name}</b> {part.does}</> : <><b>{step + 1}/{total}</b> {work.steps[step].say}</>}</p>
    <ul className={styles.parts} aria-label="부품 목록">{work.parts.map((p) => <li key={p.id}><button type="button" aria-pressed={pick === p.id} data-in={seen.has(p.id)} onClick={() => choose(p.id)}>{p.name}</button></li>)}</ul>
    <p className={styles.status}>{work.status}</p>
  </>;
}

function JoSlide({ active, progress }: { active: boolean; progress: number }) {
  const [talk, setTalk] = useState(0);
  const [pick, setPick] = useState<number | null>(null);
  const { said, terms, plain } = TALKS[talk];
  // 내려온 만큼 낱말이 하나씩 풀리고, 마지막에 문장 전체가 쉬운 말로 바뀐다
  const auto = Math.min(terms.length, Math.floor(progress * (terms.length + 0.6)));
  useEffect(() => { setPick(null); }, [progress]);
  const shown = pick ?? auto;
  const cut: Array<string | number> = [];
  let rest = said;
  terms.forEach((t, i) => { const at = rest.indexOf(t.word); cut.push(rest.slice(0, at), i); rest = rest.slice(at + t.word.length); });
  cut.push(rest);
  return <>
    <h3>조의 개발자 언어 번역기</h3>
    <p className={styles.line}>못 알아들은 말을 누르면 조가 풀어 줘요.</p>
    <div className={`${styles.stage} ${styles.chat}`}>
      <p className={styles.dev}><small>개발자</small><span>{cut.map((c, i) => typeof c === "string" ? c : <button key={i} type="button" aria-pressed={shown === c} onClick={() => setPick(c)}>{terms[c].word}</button>)}</span></p>
      <div className={styles.joSays}>
        <p key={`${talk}-${shown}`} aria-live="polite">{shown < terms.length ? <><small>{terms[shown].kind}</small><b>{terms[shown].word}</b>{terms[shown].means}</> : <><small>쉬운 말로</small>{plain}</>}</p>
        {active && <Sprite motion="jo-bob" size={128} label="까치 조" />}
      </div>
    </div>
    <div className={styles.joButtons}>
      <button type="button" onClick={() => setPick(shown === terms.length ? 0 : terms.length)}>{shown === terms.length ? "낱말로 보기" : "문장 통째로 번역"}</button>
      <button type="button" onClick={() => { setTalk((talk + 1) % TALKS.length); setPick(0); }}>다른 말 들어보기</button>
    </div>
    <p className={styles.status}>만드는 중 · 여기 나온 건 미리 적어 둔 예시예요</p>
  </>;
}
