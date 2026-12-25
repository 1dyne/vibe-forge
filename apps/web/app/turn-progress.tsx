"use client";
import { useEffect, useState } from "react";
import { elapsedText, phaseText, stepsSummary, type TurnProgress, type TurnStep } from "../lib/turn-progress";

// 답을 기다리는 동안의 "지금 무엇을 하고 있나"와, 끝난 답 아래의 '한 일 n가지'.
// 목록의 줄은 실제로 온 사건에서만 생긴다(lib/turn-progress.ts). 여기는 그리기만 한다.

/** 휴대폰에서 대화를 밀어내지 않도록, 끝난 일은 가장 최근 몇 줄만 보이고 나머지는 개수로 줄인다 */
const SHOWN = 4;

const STATE_WORD = { run: "하는 중", ok: "됨", fail: "안 됨" } as const;

export function LiveProgress({ progress, startedAt, hasText }: { progress: TurnProgress; startedAt?: number; hasText: boolean }) {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => { const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, []);
  const steps = progress.steps;
  const shown = steps.slice(-SHOWN);
  const hidden = steps.length - shown.length;
  const idle = phaseText(progress);
  return <div className="turn-progress">
    {steps.length > 0 && <ol className="tp-steps" aria-label="이번 답에서 한 일">
      {hidden > 0 && <li className="tp-more">앞서 끝낸 일 {hidden}가지</li>}
      {shown.map((s) => <li key={s.key} className={`tp-step tp-${s.state}`}><i aria-hidden="true">{s.state === "ok" ? "✓" : s.state === "fail" ? "✕" : ""}</i>{s.label.includes("조수") && <img className="jo-mark" src="/characters/jo/side.webp" alt="" width={18} height={18} />}<span>{s.label}</span><em className="sr-only"> ({STATE_WORD[s.state]})</em></li>)}
    </ol>}
    <p className="tp-now">
      <span className="tp-pulse" aria-hidden="true" />
      {/* 긴 턴(설계 받기)은 걸음을 보인다: "부품 고르는 중 2/7". 보통 걸리는 시간도 한 줄 */}
      <b>{progress.stage ?? idle ?? "하는 중"}</b>
      {startedAt ? <time aria-hidden="true">{elapsedText(now - startedAt)}</time> : null}
      {progress.eta ? <small className="tp-eta">{progress.eta}</small> : null}
      {steps.length > 0 && <small>{steps.filter((s) => s.state !== "run").length}가지 끝냄</small>}
      {hasText && idle !== "답을 쓰는 중" ? <small>답은 위에 이어져요</small> : null}
    </p>
  </div>;
}

/** 끝난 답 아래에 접어 두는 '한 일 n가지' */
export function TurnSteps({ steps, onAsk }: { steps: TurnStep[]; /** 주면 한 일 한 줄을 눌러 조에게 "왜 이렇게 했어요?"를 물을 수 있다 */ onAsk?: (line: string) => void }) {
  if (!steps.length) return null;
  return <details className="turn-steps">
    <summary>{stepsSummary(steps)}</summary>
    <ol>{steps.map((s, i) => <li key={i} className={s.ok ? "tp-ok" : "tp-fail"}><i aria-hidden="true">{s.ok ? "✓" : "✕"}</i>{onAsk ? <button type="button" className="tp-ask" title="왜 이렇게 했는지 조에게 묻기" onClick={() => onAsk(s.label)}>{s.label}</button> : <span>{s.label}</span>}{!s.ok && <em>안 됨</em>}</li>)}</ol>
  </details>;
}
