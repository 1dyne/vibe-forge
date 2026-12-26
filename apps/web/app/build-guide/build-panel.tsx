"use client";

import { useState, type ReactNode } from "react";
import type { BuildView } from "../../lib/build-guide/guide";
import type { BuildBench } from "../../lib/bench/from-build";
import CurrentStep, { type StuckInput } from "./current-step";
import { IconCheck, IconWrench } from "./icons";
import SessionList from "./session-list";
import TodayOutcome from "./today-outcome";
import s from "./build-guide.module.css";

// 세 조각을 한 화면에 세운 것. 자료를 어디서 받고 어디로 보내는지는 모른다(use-build-guide.ts가 맡는다).
export default function BuildPanel({ bench, view, busy, error, theme, onNext, onStuck, onUnstuck, onSkipAll, flash, calibrate, uploadPending }: {
  /** 3D 단계 그림의 장면(없으면 2D 그림) */ bench?: BuildBench | null;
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
  /** 코드 올리기 카드. 올리는 단계에서는 그 단계 안에, 아니면 목록 아래에 놓는다 */
  flash?: ReactNode;
  /** 보정 카드. 보정 단계에서 그 단계 안에 놓는다 (저울만) */
  calibrate?: ReactNode;
  /** 올릴 코드를 아직 한 번도 안 올렸다: 올리는 단계의 '다음'이 '나중에 올릴게요'가 되고, 다 끝나도 조립 완료로 적지 않는다 */
  uploadPending?: boolean;
}) {
  const atFlash = view.state === "ready" && view.current?.step.kind === "flash";
  const [asking, setAsking] = useState(false);
  if (view.state === "blocked") return <div className={s.root} data-theme={theme}><div className={s.blocked} data-code={view.code}><IconWrench size={22} /><span>{view.personLine}</span></div></div>;
  return (
    <div className={s.root} data-theme={theme}>
      {view.today && <TodayOutcome today={view.today} />}
      {view.current && <CurrentStep bench={bench} current={view.current} busy={busy} error={error} onNext={onNext} onStuck={onStuck} onUnstuck={onUnstuck} slot={atFlash ? flash : view.current.step.id === "check:recalibrate" ? calibrate ?? null : null} nextLabel={atFlash && uploadPending ? "나중에 올릴게요" : undefined} />}
      {view.finished && (uploadPending
        ? <><div className={s.done} data-pending="true" role="status"><IconWrench size={20} />코드 올리기 남음</div>{flash}</>
        : <div className={s.done} role="status"><IconCheck size={20} />조립 완료</div>)}
      <SessionList sessions={view.sessions} currentStepId={view.current?.step.id ?? null} />
      {!atFlash && !(view.finished && uploadPending) && flash}
      {onSkipAll && !view.current && view.finished && uploadPending && (
        <div className={s.skip}>
          {asking
            ? <div className={s.skipAsk} role="group" aria-label="건너뛰기 확인"><p>코드를 안 올리면 움직이지 않아요. 그래도 넘어갈까요?</p><div><button type="button" className={s.btn} onClick={() => setAsking(false)}>올릴게요</button><button type="button" className={s.btn} disabled={busy} onClick={() => { setAsking(false); onSkipAll(); }}>나중에 올릴게요</button></div></div>
            : <button type="button" className={s.skipLink} onClick={() => setAsking(true)}>나중에 올릴게요</button>}
        </div>
      )}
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
