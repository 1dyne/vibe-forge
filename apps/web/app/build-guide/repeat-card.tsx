"use client";

import { useState, type ReactNode } from "react";
import type { StepView } from "../../lib/build-guide/guide";
import { cutRows } from "../../lib/build-guide/wire-cut";
import { tieLines } from "../../lib/build-guide/solder-plan";
import { PrepareCuts } from "./cut-list";
import { IconCheck, IconShield, IconWire } from "./icons";
import type { OnTick } from "./join-table";
import s from "./build-guide.module.css";

/** 오늘 만들 개수를 정한다 */
export type OnPlan = (stepId: string, today: number) => void;

// 같은 작업 되풀이: 몇 개 더, 무슨 차례, 자를 선 모두, 한 대마다의 안전 테스트. 그림은 열 때만 그린다.
export default function RepeatCard({ step, busy, onTick, onPlan, picture }: { step: StepView; busy?: boolean; onTick?: OnTick; onPlan?: OnPlan; /** 열 때만 그린다 */ picture: () => ReactNode }) {
  const repeat = step.repeat!, now = step.again!, left = now.total - now.made, today = Math.max(0, now.until - now.made), rows = cutRows(step.cuts ?? []), ties = tieLines(repeat.prep?.ties ?? []);
  const cells = repeat.battery;
  const [open, setOpen] = useState(false), [shown, setShown] = useState<number | null>(null), stage = shown === null ? null : repeat.stages[shown];
  return <section className={s.repeat} data-repeat="" aria-label="같은 작업 되풀이">
    <div className={s.repeatTop}>
      <p className={s.repeatCount}><b>{now.made}</b>/{now.total}<span>끝냄</span></p>
      {onPlan && left > 1 && <div className={s.repeatPlan} role="group" aria-label="오늘 만들 개수">
        <button type="button" aria-label="하나 적게" disabled={busy || today <= 1} onClick={() => onPlan(step.id, today - 1)}>−</button>
        <span>오늘 <b>{today}개</b></span>
        <button type="button" aria-label="하나 더" disabled={busy || today >= left} onClick={() => onPlan(step.id, today + 1)}>+</button>
      </div>}
    </div>
    <div>
      <ol className={s.repeatOrder} aria-label="차례">{repeat.stages.map((x, i) => <li key={i}><button type="button" data-safety={!!x.safety} aria-expanded={shown === i} onClick={() => setShown(shown === i ? null : i)}>{x.safety && <IconShield size={13} />}{x.title}</button></li>)}</ol>
      {stage && <div className={s.repeatHow} data-safety={!!stage.safety}>{stage.lines.map((l) => <p key={l}>{l}</p>)}{stage.done && <p><IconCheck size={13} /> {stage.done}</p>}</div>}
    </div>
    {rows.length > 0 && today > 0 && <PrepareCuts list={{ rows, units: today }} who={`남은 ${today}대`} />}
    {ties.length > 0 && <ul className={s.ties}>{ties.map((t) => <li key={t}><IconWire size={15} /><span>{t}</span></li>)}</ul>}
    <ul className={s.repeatUnits} aria-label="한 대씩">{now.units.map((u) => <li key={u.key} data-done={u.made}>
      <b>{u.label}{u.no && <small> {u.no}</small>}</b>
      {!cells ? <>
      <button type="button" aria-pressed={u.sold} aria-label={`${u.label} 납땜`} disabled={!onTick} onClick={() => onTick?.(step.id, `sold:${u.key}`, !u.sold)}>{u.sold && <IconCheck size={15} />}{step.kind === "solder" ? "납땜" : "잇기"}</button>
      <button type="button" data-safe="" aria-pressed={u.safe} aria-label={`${u.label} 안전 테스트`} disabled={!onTick} onClick={() => onTick?.(step.id, `safe:${u.key}`, !u.safe)}>{u.safe ? <IconCheck size={15} /> : <IconShield size={15} />}안전 테스트</button>
      </> : <button type="button" aria-pressed={u.made} aria-label={`${u.label} 전지 잇기`} disabled={!onTick || !u.safe} onClick={() => onTick?.(step.id, `made:${u.key}`, !u.made)}>{u.made && <IconCheck size={15} />}{u.safe ? "전지" : "안전 테스트 먼저"}</button>}
    </li>)}</ul>
    <p className={s.repeatNote}>{cells ? "극성을 잰 다음 전지를 이어요." : "만든 것마다 번호를 붙여 둬요. 코드 속 번호는 올릴 때 저절로 들어가요."}</p>
    <button type="button" className={s.repeatPicture} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "그림 닫기" : "그림 보기"}</button>
    {open && picture()}
  </section>;
}
