import type { ReactNode } from "react";
import type { BuildView } from "../../lib/build-guide/guide";
import { minutesText } from "../../lib/build-guide/print-estimate";
import { IconClock, IconHome, IconPrinter, IconSpace, IconTarget, IconCheck, OutcomeGlyph } from "./icons";
import s from "./build-guide.module.css";

export type Today = NonNullable<Extract<BuildView, { state: "ready" }>["today"]>;

// 작업 목표: 오늘 자리가 끝나면 손에 드는 것. 글은 짧은 이름만, 나머지는 그림으로 둔다.
export default function TodayOutcome({ today, door }: { today: Today; /** 3D 작업대로 가는 단추. 제 줄을 쓰면 휴대폰에서 지금 단계가 아래로 밀린다 */ door?: ReactNode }) {
  const ratio = today.total ? Math.round((today.done / today.total) * 100) : 0;
  const Where = today.where === "makerspace" ? IconSpace : IconHome;
  return (
    <section className={s.today} aria-label="작업 목표">
      <div className={s.todayTop}>
        <b>{today.title}{today.work ? ` · ${today.work}` : ""}</b>
        <Where size={15} /><span className={s.sr}>{today.where === "makerspace" ? "메이커스페이스" : "집"}</span>
        <span className={s.push} title="손으로 조립하는 시간이에요. 주문·배송을 기다리는 날은 들어 있지 않아요"><IconClock size={14} />조립 {minutesText(today.left)}{today.left < today.minutes ? " 남음" : ""}{today.setup ? ` + 처음 한 번 ${today.setup}분` : ""}{today.waitText ? ` · 기다리기 ${today.waitText}` : ""}</span>
      </div>
      <div className={s.goal}>
        <span className={s.goalLabel}><IconTarget size={15} />작업 목표</span>
        {today.outcome.map((o) => <span key={o.text} className={s.goalChip}><OutcomeGlyph icon={o.icon} size={16} />{o.text}</span>)}
        {door}
      </div>
      <div className={s.bars}>
        {/* 진행 숫자는 화면에 이것 하나: 끝낸 단계 / 모든 단계 */}
        <div className={s.bar} aria-label={`끝낸 단계 ${today.done}/${today.total}`}>
          <IconCheck size={15} />
          <div className={s.track}><div className={s.fill} style={{ width: `${ratio}%` }} /></div>
          <span>끝낸 단계 {today.done}/{today.total}</span>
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
