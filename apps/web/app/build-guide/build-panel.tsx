"use client";

import type { BuildView } from "../../lib/build-guide/guide";
import CurrentStep, { type StuckInput } from "./current-step";
import { IconCheck, IconWrench } from "./icons";
import SessionList from "./session-list";
import TodayOutcome from "./today-outcome";
import s from "./build-guide.module.css";

// 세 조각을 한 화면에 세운 것. 자료를 어디서 받고 어디로 보내는지는 모른다(use-build-guide.ts가 맡는다).
export default function BuildPanel({ view, busy, error, theme, onNext, onStuck, onUnstuck }: {
  view: BuildView;
  busy?: boolean;
  error?: string | null;
  /** 넣지 않으면 기기의 밝기 설정을 따른다 */
  theme?: "light" | "dark";
  onNext: (stepId: string) => void;
  onStuck: (input: StuckInput) => void;
  onUnstuck?: (stuckId: string) => void;
}) {
  if (view.state === "blocked") return <div className={s.root} data-theme={theme}><div className={s.blocked} data-code={view.code}><IconWrench size={22} /><span>{view.personLine}</span></div></div>;
  return (
    <div className={s.root} data-theme={theme}>
      {view.today && <TodayOutcome today={view.today} />}
      {view.current && <CurrentStep current={view.current} busy={busy} error={error} onNext={onNext} onStuck={onStuck} onUnstuck={onUnstuck} />}
      {view.finished && <div className={s.done}><IconCheck size={20} />다 만들었어요</div>}
      <SessionList sessions={view.sessions} currentStepId={view.current?.step.id ?? null} />
    </div>
  );
}
