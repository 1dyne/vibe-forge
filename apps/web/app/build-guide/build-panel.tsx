"use client";

import { useState } from "react";
import type { BuildView } from "../../lib/build-guide/guide";
import CurrentStep, { type StuckInput } from "./current-step";
import { IconCheck, IconWrench } from "./icons";
import SessionList from "./session-list";
import TodayOutcome from "./today-outcome";
import s from "./build-guide.module.css";

// 세 조각을 한 화면에 세운 것. 자료를 어디서 받고 어디로 보내는지는 모른다(use-build-guide.ts가 맡는다).
export default function BuildPanel({ view, busy, error, theme, onNext, onStuck, onUnstuck, onSkipAll }: {
  view: BuildView;
  busy?: boolean;
  error?: string | null;
  /** 넣지 않으면 기기의 밝기 설정을 따른다 */
  theme?: "light" | "dark";
  onNext: (stepId: string) => void;
  onStuck: (input: StuckInput) => void;
  onUnstuck?: (stuckId: string) => void;
  /** 남은 단계를 건너뛰고 써 보기로 간다. 주면 맨 아래에 확인을 거치는 길이 생긴다 */
  onSkipAll?: () => void;
}) {
  const [asking, setAsking] = useState(false);
  if (view.state === "blocked") return <div className={s.root} data-theme={theme}><div className={s.blocked} data-code={view.code}><IconWrench size={22} /><span>{view.personLine}</span></div></div>;
  return (
    <div className={s.root} data-theme={theme}>
      {view.today && <TodayOutcome today={view.today} />}
      {view.current && <CurrentStep current={view.current} busy={busy} error={error} onNext={onNext} onStuck={onStuck} onUnstuck={onUnstuck} />}
      {view.finished && <div className={s.done} role="status"><IconCheck size={20} />조립 완료</div>}
      <SessionList sessions={view.sessions} currentStepId={view.current?.step.id ?? null} />
      {onSkipAll && view.current && (() => { const left = view.current.total - view.current.step.number + 1; return (
        <div className={s.skip}>
          {asking
            ? <div className={s.skipAsk} role="group" aria-label="건너뛰기 확인"><p>{left}단계가 남았어요. 건너뛸까요?</p><div><button type="button" className={s.btn} onClick={() => setAsking(false)}>계속 만들기</button><button type="button" className={s.btn} disabled={busy} onClick={() => { setAsking(false); onSkipAll(); }}>건너뛰기</button></div></div>
            : <button type="button" className={s.skipLink} onClick={() => setAsking(true)}>이미 다 만들었어요</button>}
        </div>
      ); })()}
    </div>
  );
}
