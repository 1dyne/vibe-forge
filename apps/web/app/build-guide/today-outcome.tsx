import type { BuildView } from "../../lib/build-guide/guide";
import { minutesText } from "../../lib/build-guide/print-estimate";
import { IconClock, IconHome, IconPrinter, IconSpace, IconTarget, IconCheck, IconWarn, OutcomeGlyph } from "./icons";
import s from "./build-guide.module.css";

export type Today = NonNullable<Extract<BuildView, { state: "ready" }>["today"]>;

// 작업 목표: 오늘 자리가 끝나면 손에 드는 것. 글은 짧은 이름만, 나머지는 그림으로 둔다.
export default function TodayOutcome({ today }: { today: Today }) {
  const ratio = today.total ? Math.round((today.done / today.total) * 100) : 0;
  const Where = today.where === "makerspace" ? IconSpace : IconHome;
  return (
    <section className={s.today} aria-label="작업 목표">
      <div className={s.todayTop}>
        <b>{today.title}</b>
        <Where size={15} /><span className={s.sr}>{today.where === "makerspace" ? "메이커스페이스" : "집"}</span>
        <span className={s.push} title="손으로 조립하는 시간이에요. 주문·배송을 기다리는 날은 들어 있지 않아요"><IconClock size={14} />조립 {minutesText(today.minutesLeft)}{(today.waitLeft ?? 0) > 0 ? ` · 기다리기 ${minutesText(today.waitLeft!)}` : ""}</span>
      </div>
      <div className={s.goal}>
        <span className={s.goalLabel}><IconTarget size={15} />작업 목표</span>
        {today.outcome.map((o) => <span key={o.text} className={s.goalChip}><OutcomeGlyph icon={o.icon} size={16} />{o.text}</span>)}
      </div>
      {/* 준비물은 첫 단계(꺼내 놓기)가 늘어놓는다. 여기서는 없는 도구만 먼저 알린다 */}
      {today.missingTools.length > 0 && <p className={s.missing} role="status"><IconWarn size={15} /><span>없는 도구 {today.missingTools.join(", ")}</span></p>}
      <div className={s.bars}>
        <div className={s.bar} aria-label={`단계 ${today.done}/${today.total}`}>
          <IconCheck size={15} />
          <div className={s.track}><div className={s.fill} style={{ width: `${ratio}%` }} /></div>
          <span>{today.done}/{today.total}</span>
        </div>
        {today.print && (
          <div className={s.bar} aria-label={today.print.started ? "출력 중" : "출력 전"}>
            <IconPrinter size={15} />
            <div className={s.track}><div className={`${s.fill} ${today.print.started ? s.fillPrint : s.fillIdle}`} /></div>
            <span>{today.print.minutes == null ? "?" : minutesText(today.print.minutes)}</span>
          </div>
        )}
      </div>
    </section>
  );
}
