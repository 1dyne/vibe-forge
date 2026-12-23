"use client";
import { useEffect, useRef, useState } from "react";
import { SKY } from "./oled";
import { useScroll } from "./use-scroll";
import { PARTS, STATUS, STEPS } from "./works-data";
import type { Model } from "./work-model";
import styles from "./hi.module.css";

function useModel(mock: boolean, active: boolean, onStep: (step: number) => void) {
  const host = useRef<HTMLDivElement>(null);
  const model = useRef<Model | null>(null);
  const [ready, setReady] = useState(false);
  const [failed, setFailed] = useState(false);
  const [opened, setOpened] = useState(false);
  useEffect(() => { if (active) setOpened(true); model.current?.show(active); }, [active, ready]);
  useEffect(() => {
    if (!opened) return;
    let gone = false;
    import("./work-model").then((m) => m.buildModel(host.current!, mock, onStep)).then((m) => {
      if (gone) { m.dispose(); return; }
      model.current = m; setReady(true);
    }).catch(() => { if (!gone) setFailed(true); });
    return () => { gone = true; model.current?.dispose(); model.current = null; setReady(false); };
  }, [opened, mock, onStep]);
  return { host, model, ready, failed };
}
const none = () => undefined;
const NoModel = () => <p>이 기기에서는 3D를 보여 줄 수 없어요.</p>;

/** 대장이 대화 중에 보여 주는 목업. 뚜껑을 여닫고 돌려 볼 수 있다 */
export function Mockup() {
  const { ref, near } = useScroll<HTMLDivElement>();
  const { host, model, ready, failed } = useModel(true, near, none);
  const [open, setOpen] = useState(false);
  useEffect(() => { model.current?.lid(open); }, [open, ready, model]);
  return <div ref={ref} className={styles.mock}>
    <div ref={host} className={styles.stage} role="img" aria-label="라이터 모양 목업">{failed && <NoModel />}</div>
    {!failed && <button type="button" className={styles.snap} onClick={() => setOpen(!open)}>{open ? "뚜껑 닫기" : "뚜껑 열어 보기"}</button>}
  </div>;
}

/** 지금 만들고 있는 라이터. 아래로 내리면 조립되고, 다 되면 하늘색을 담아 볼 수 있다 */
export function Assembly() {
  const { ref, near, progress } = useScroll<HTMLElement>();
  const [step, setStep] = useState(0);
  const { host, model, ready, failed } = useModel(false, near, setStep);
  const [pick, setPick] = useState<string | null>(null);
  const [sky, setSky] = useState(0);
  const goal = Math.max(0.9, Math.min(1, progress * 1.12) * STEPS.length);
  useEffect(() => { setPick(null); model.current?.focus(null); model.current?.target(goal); }, [goal, ready, model]);

  function choose(id: string) {
    const next = pick === id ? null : id;
    setPick(next); model.current?.focus(next);
    // 아직 안 나온 부품을 누르면 그 부품이 들어가는 데까지 보여 준다
    model.current?.target(next ? Math.max(goal, STEPS.findIndex((s) => s.parts.includes(next)) + 1) : goal);
  }
  const part = PARTS.find((p) => p.id === pick);
  const seen = new Set(STEPS.slice(0, step + 1).flatMap((s) => s.parts));
  const finished = step === STEPS.length - 1;
  return <section ref={ref} className={styles.works} aria-label="지금 만들고 있는 라이터">
    <div className={styles.pin}>
      <h2>그래서 지금, <br />이만큼 만들었어요</h2>
      <div className={styles.mock}>
        <div ref={host} className={styles.stage} role="img" aria-label="하늘색을 찍는 라이터의 3D 조립 과정">{failed && <NoModel />}</div>
        {finished && <button type="button" className={styles.snap} onClick={() => { const n = sky >= 5 ? 0 : sky + 1; setSky(n); model.current?.snap(n); }}>{sky >= 5 ? "처음부터 다시" : "하늘색 담기"}{sky > 0 && <i aria-hidden>{SKY.map((c, i) => <b key={c} style={{ background: i < sky ? c : undefined }} />)}</i>}</button>}
      </div>
      <p className={styles.say} aria-live="polite">{part ? <><b>{part.name}</b> {part.does}</> : finished && sky >= 5 ? <><b>다 담았어요!</b> 이제 해가 져도 켤 수 있어요</> : <><b>{step + 1}/{STEPS.length}</b> {STEPS[step].say}</>}</p>
      <ul className={styles.parts} aria-label="부품 목록">{PARTS.map((p) => <li key={p.id}><button type="button" aria-pressed={pick === p.id} data-in={seen.has(p.id)} onClick={() => choose(p.id)}>{p.name}</button></li>)}</ul>
      <p className={styles.status}>{STATUS}</p>
    </div>
  </section>;
}
