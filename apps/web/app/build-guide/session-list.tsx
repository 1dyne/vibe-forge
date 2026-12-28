"use client";
import { Fragment } from "react";

import { useState } from "react";
import type { SessionView } from "../../lib/build-guide/guide";
import { minutesText } from "../../lib/build-guide/print-estimate";
import { waitText } from "../../lib/build-guide/finish";
import { isFlashId } from "../../lib/build-guide/devices";
import { IconChevron } from "../icons";
import { IconCheck, IconClock, IconDot, IconHome, IconRedo, IconShield, IconSpace, IconTarget, KindIcon } from "./icons";
import { batchWho } from "../../lib/unit-places";
import { BATCH_NAME } from "../../lib/build-guide/place-board";
import s from "./build-guide.module.css";

// 자리 목록: 자리마다 손에 드는 것과 단계. 지금 자리만 펼쳐 둔다.
/** 조립의 걸음 이름. 한 걸음은 목록에 한 번만 나온다 */
export const PHASE_NAME = { bench: "① 책상 시험", body: "② 몸체 조립", try: "③ 써 보기" } as const;

/** 미룬 장치의 코드 올리기: 그 장치의 확인 단계가 코드를 기다리고 있다 */
const later = (session: SessionView, step: SessionView["steps"][number]) => isFlashId(step.id) && step.status === "todo" && !!step.unit && session.steps.some((x) => x.waiting && x.unit?.id === step.unit!.id && x.unit?.instance === step.unit!.instance);

export default function SessionList({ sessions, currentStepId, reviewStepId, onPick }: { sessions: SessionView[]; currentStepId?: string | null; /** 다시 보고 있는 단계 */ reviewStepId?: string | null; /** 끝낸 단계를 누르면 그 단계를 다시 연다 */ onPick?: (stepId: string) => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  return (
    <section className={s.sessions} aria-label="자리 목록">
      {sessions.map((session) => {
        const shown = open[session.id] ?? session.status === "now";
        const Where = session.where === "makerspace" ? IconSpace : IconHome;
        return (
          <article key={session.id} className={s.session} data-status={session.status}>
            <button type="button" className={s.sessionHead} aria-expanded={shown} onClick={() => setOpen((o) => ({ ...o, [session.id]: !shown }))}>
              <span className={s.mark} data-status={session.status}>{session.status === "done" ? <IconCheck size={14} /> : session.status === "now" ? <IconDot size={14} /> : null}</span>
              <span>
                <span className={s.sessionTitle}>{session.title}<Where size={14} /><span className={s.sr}>{session.where === "makerspace" ? "메이커스페이스" : "집"}</span></span>
                <span className={s.sessionMeta}>
                  <span><IconTarget size={13} />{session.outcome.map((o) => o.text).join(" · ")}</span>
                  <span title="손으로 조립하는 시간이에요. 주문·배송을 기다리는 날은 들어 있지 않아요"><IconClock size={13} />조립 {minutesText(session.minutes)}</span>
                  {(() => { const wait = waitText(session.steps, minutesText); return wait ? <span title="손을 놓고 기다리는 시간이에요. 조립 시간에는 들어 있지 않아요"><IconClock size={13} />기다리기 {wait}</span> : null; })()}
                </span>
              </span>
              <span className={s.sessionSide}>{session.total}단계<IconChevron open={shown} /></span>
            </button>
            {shown && (
              <>
                <ol className={s.stepList}>
                  {session.steps.map((step, at) => {
                    const inner = <>
                      <span>{step.safetyTest ? <IconShield size={16} /> : <KindIcon kind={step.kind} size={16} />}</span>
                      <span className={s.rowTitle}>{step.title}</span>
                      <span className={s.rowSide}>
                        {step.waiting ? "코드 올린 뒤에" : isFlashId(step.id) && (step.status === "skipped" || later(session, step)) ? "나중에" : step.status === "done" ? <IconCheck size={14} /> : step.status === "redo" ? <IconRedo size={14} /> : step.status === "skipped" ? "–" : step.waitMinutes && step.track !== "hands" ? minutesText(step.waitMinutes) : step.kind === "wait" ? "대기" : `${step.minutes}분`}
                      </span>
                    </>;
                    // 끝낸 단계와 지금 단계는 눌러서 다시 볼 수 있다. 아직 안 한 단계는 순서대로 온다
                    const pickable = !!onPick && (step.status === "done" || step.status === "skipped" || !!step.waiting || later(session, step) || step.id === currentStepId);
                    return (<Fragment key={step.id}>
                      {/* 조립의 두 걸음: 책상 시험이 끝나면 몸체 조립. 걸음이 바뀌는 자리에 이름을 한 번 적는다 */}
                      {step.phase && step.phase !== session.steps[at - 1]?.phase && <li className={s.phaseRow} aria-label={PHASE_NAME[step.phase]}>{PHASE_NAME[step.phase]}</li>}
                      {step.batch && step.batch !== "body" && step.batch !== session.steps[at - 1]?.batch && <li className={s.phaseRow} data-batch={step.batch}>{BATCH_NAME[step.batch]}</li>}
                      {/* 장치가 여럿이면 어느 장치를 만드는 중인지 */}
                      {step.unit && step.unit.label !== session.steps[at - 1]?.unit?.label && <li className={s.unitRow} data-unit={step.unit.id}>{step.again ? batchWho(step.unit.name, step.again.units) : step.unit.label}</li>}
                      <li className={s.row} data-status={isFlashId(step.id) && step.status === "skipped" && session.steps.some((x) => x.waiting) ? "todo" : step.status} data-safety={!!step.safetyTest} data-now={step.id === currentStepId} data-track={step.track} data-open={step.id === reviewStepId}>
                        {pickable ? <button type="button" className={s.rowBtn} aria-current={step.id === (reviewStepId ?? currentStepId) ? "step" : undefined} onClick={() => onPick!(step.id)}>{inner}</button> : inner}
                      </li>
                    </Fragment>);
                  })}
                </ol>
                {session.breakReason && session.status !== "done" && <p className={s.breakLine}><IconClock size={13} />{session.breakReason}</p>}
              </>
            )}
          </article>
        );
      })}
    </section>
  );
}
