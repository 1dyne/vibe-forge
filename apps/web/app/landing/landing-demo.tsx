"use client";
import dynamic from "next/dynamic";
import { useEffect, useMemo, useState } from "react";
import { CircuitPartsView } from "../circuit-parts";
import { PLANT_BLUEPRINT, plantKit } from "./demo-plant";

const GuideBench = dynamic(() => import("../bench/guide-bench"), { ssr: false });

// 랜딩의 "회로도와 3D 조립" 칸. 대장간의 회로 그리개와 3D 작업대 장면을 그대로 쓴다.
export default function LandingDemo() {
  const kit = useMemo(() => plantKit(), []);
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(true);
  const [no3d, setNo3d] = useState(false);
  const [replay, setReplay] = useState(0);
  const n = kit?.steps.length ?? 0;
  useEffect(() => { if (!auto || n < 2) return; const t = setInterval(() => setStep((s) => (s + 1) % n), 5000); return () => clearInterval(t); }, [auto, n]);
  if (!kit) return null;
  const s = kit.steps[step];
  const go = (to: number) => { setAuto(false); setStep((to + n) % n); };
  return <div className="l-demo">
    <figure className="l-demo-card">
      <figcaption><b>회로도</b><span>어느 부품의 어느 핀을 어디에 잇는지, 실제 부품 모양과 선 색으로 보여 줍니다.</span></figcaption>
      <div className="l-demo-circuit"><CircuitPartsView blueprint={PLANT_BLUEPRINT} plain /></div>
    </figure>
    <figure className="l-demo-card">
      <figcaption><b>3D로 따라 하는 조립</b><span>한 단계씩 넘기며 화면과 똑같이 꽂고 잇습니다. 손가락으로 돌려 볼 수 있어요.</span></figcaption>
      <div className="l-demo-bench">
        {!no3d ? <GuideBench kit={kit} step={step} replayKey={replay} onFail={() => setNo3d(true)} /> : <p className="l-demo-no3d">이 기기에서는 3D를 보여 줄 수 없어 단계 글로 보여 드려요.</p>}
      </div>
      <div className="l-demo-step" aria-live="polite"><small>{step + 1} / {n}단계</small><b>{s.title}</b><p>{s.action.replace(/\*\*/g, "")}</p></div>
      <div className="l-demo-nav">
        <button type="button" onClick={() => go(step - 1)}>← 이전</button>
        <button type="button" onClick={() => { if (auto) setAuto(false); else setReplay((r) => r + 1); }}>{auto ? "멈추기" : "다시 보기"}</button>
        <button type="button" onClick={() => go(step + 1)}>다음 →</button>
      </div>
    </figure>
  </div>;
}
