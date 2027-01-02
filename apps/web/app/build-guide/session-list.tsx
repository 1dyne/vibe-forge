"use client";
import { Fragment, useState } from "react";

import type { SessionView, StepView } from "../../lib/build-guide/guide";
import { CODE_TEXT } from "../../lib/build-guide/code-state";
import { minutesText } from "../../lib/build-guide/print-estimate";
import { waitText } from "../../lib/build-guide/finish";
import { isFlashId } from "../../lib/build-guide/devices";
import { IconChevron } from "../icons";
import { IconCheck, IconClock, IconDot, IconHome, IconRedo, IconShield, IconSpace, IconTarget, KindIcon } from "./icons";
import s from "./build-guide.module.css";

// 자리 목록: 끝낸 것은 한 줄로 접고, 남은 것만 하게 될 차례대로 날마다 보인다. 지금 자리만 펼쳐 둔다.
/** 조립의 걸음 이름. 목록 전체에서 한 번씩만 나온다 */
export const PHASE_NAME = { bench: "① 책상 시험", body: "② 몸체 조립", try: "③ 써 보기" } as const;
const PHASES = Object.keys(PHASE_NAME);

/** 이 날에 할 것이 더 없는 단계 */
const over = (step: StepView) => step.today === 0 || (!step.waiting && (step.status === "done" || (step.status === "skipped" && !isFlashId(step.id))));
/** 미룬 장치의 코드 올리기: 그 장치의 확인 단계가 코드를 기다리고 있다 */
const later = (all: StepView[], step: StepView) => isFlashId(step.id) && step.status === "todo" && !!step.unit && all.some((x) => x.waiting && x.unit?.id === step.unit!.id && x.unit?.instance === step.unit!.instance);

/** 줄 위에 놓는 작은 제목. 장치가 여럿이면 장치 이름 하나, 하나면 걸음 이름. 앞 줄과 같으면 없다 */
export function headings(steps: StepView[], seen: Set<string> = new Set()): Array<{ text: string; unit?: string } | null> {
  const many = steps.some((x) => x.unit);
  return steps.map((step, i) => {
    if (many) { const text = step.unit?.name ?? null; return text && text !== steps[i - 1]?.unit?.name ? { text, unit: step.unit!.id } : null; }
    if (!step.phase || step.phase === steps[i - 1]?.phase) return null;
    // 미룬 일로 돌아왔다: 지나온 걸음의 이름을 다시 적지 않는다
    if ([...seen].some((x) => PHASES.indexOf(x) > PHASES.indexOf(step.phase!))) { const back = seen.has("back"); seen.add("back"); return back ? null : { text: "미룬 것" }; }
    if (seen.has(step.phase)) return null;
    seen.add(step.phase); return { text: PHASE_NAME[step.phase] };
  });
}

export default function SessionList({ sessions, currentStepId, reviewStepId, onPick }: { sessions: SessionView[]; currentStepId?: string | null; /** 다시 보고 있는 단계 */ reviewStepId?: string | null; /** 끝낸 단계를 누르면 그 단계를 다시 연다 */ onPick?: (stepId: string) => void }) {
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const all = sessions.flatMap((x) => x.steps), past = [...new Map(all.filter(over).filter((x) => x.today !== 0 || !all.some((y) => y.id === x.id && !over(y))).map((x) => [x.id, x])).values()], days = sessions.filter((x) => x.status !== "done").map((session) => ({ session, steps: session.steps.filter((x) => !over(x)) })).filter((x) => x.steps.length);
  const seen = new Set<string>(), heads = new Map(days.map((d) => [d.session.id, headings(d.steps, seen)]));
  const rows = (steps: StepView[], titles: ReturnType<typeof headings>) => <ol className={s.stepList}>
    {steps.map((step, at) => {
      const flash = isFlashId(step.id) && !step.role, put = flash && (step.status === "skipped" || later(all, step)), no = step.unit?.instance && !step.repeat ? step.unit.no ?? step.unit.label.replace(/ · .*$/, "").replace(step.unit.name, "").trim() : "", name = step.unit?.no ? step.unit.label.replace(/ · .*$/, "") : "";
      const inner = <>
        <span>{step.safetyTest ? <IconShield size={16} /> : <KindIcon kind={step.kind} size={16} />}</span>
        <span className={s.rowTitle}>{step.title}{(name || no) && <small>{[name, no].filter(Boolean).join(" ")}</small>}</span>
        <span className={s.rowSide}>
          {step.waiting ? "코드 올린 뒤에" : put ? "나중에" : step.code === "again" || (step.code === "check" && step.status !== "done") ? CODE_TEXT[step.code] : step.status === "done" ? <IconCheck size={14} /> : step.status === "redo" ? <IconRedo size={14} /> : step.status === "skipped" ? "–" : step.waitMinutes && step.track !== "hands" ? minutesText(step.waitMinutes) : step.kind === "wait" ? "대기" : minutesText(step.minutes)}
        </span>
      </>;
      // 끝낸 단계와 지금 단계는 눌러서 다시 볼 수 있다. 아직 안 한 단계는 순서대로 온다
      const pickable = !!onPick && (step.status === "done" || step.status === "skipped" || !!step.waiting || later(all, step) || step.id === currentStepId), head = titles[at];
      return (<Fragment key={step.id}>
        {head && <li className={head.unit ? s.unitRow : s.phaseRow} {...(head.unit ? { "data-unit": head.unit } : {})}>{head.text}</li>}
        <li className={s.row} data-status={put ? "todo" : step.status} data-safety={!!step.safetyTest} data-now={step.id === currentStepId} data-track={step.track} data-open={step.id === reviewStepId}>
          {pickable ? <button type="button" className={s.rowBtn} aria-current={step.id === (reviewStepId ?? currentStepId) ? "step" : undefined} onClick={() => onPick!(step.id)}>{inner}</button> : inner}
        </li>
      </Fragment>);
    })}
  </ol>;
  return (
    <section className={s.sessions} aria-label="자리 목록">
      {past.length > 0 && <article className={s.session} data-status="done" data-past="">
        <button type="button" className={s.sessionHead} aria-expanded={!!open.past} onClick={() => setOpen((o) => ({ ...o, past: !o.past }))}>
          <span className={s.mark} data-status="done"><IconCheck size={14} /></span><span className={s.sessionTitle}>끝낸 것</span><span className={s.sessionSide}>{past.length}단계<IconChevron open={!!open.past} /></span>
        </button>
        {open.past && rows(past, headings(past))}
      </article>}
      {days.length > 1 && <p className={s.advice}>날은 권장이에요. 이어서 해도 돼요.</p>}
      {days.map(({ session, steps }) => {
        const shown = open[session.id] ?? session.status === "now", Where = session.where === "makerspace" ? IconSpace : IconHome, wait = waitText(steps, minutesText);
        return (
          <article key={session.id} className={s.session} data-status={session.status}>
            <button type="button" className={s.sessionHead} aria-expanded={shown} onClick={() => setOpen((o) => ({ ...o, [session.id]: !shown }))}>
              <span className={s.mark} data-status={session.status}>{session.status === "now" ? <IconDot size={14} /> : null}</span>
              <span>
                <span className={s.sessionTitle}>{session.title}{session.work ? ` · ${session.work}` : ""}<Where size={14} /><span className={s.sr}>{session.where === "makerspace" ? "메이커스페이스" : "집"}</span></span>
                <span className={s.sessionMeta}>
                  <span><IconTarget size={13} />{session.outcome.map((o) => o.text).join(" · ")}</span>
                  <span title="손으로 조립하는 시간이에요. 주문·배송을 기다리는 날은 들어 있지 않아요"><IconClock size={13} />조립 {minutesText(session.left)}</span>
                  {wait && <span title="손을 놓고 기다리는 시간이에요. 조립 시간에는 들어 있지 않아요"><IconClock size={13} />기다리기 {wait}</span>}
                </span>
              </span>
              <span className={s.sessionSide}>{steps.length}단계<IconChevron open={shown} /></span>
            </button>
            {shown && rows(steps, heads.get(session.id)!)}
          </article>
        );
      })}
    </section>
  );
}
