"use client";

import { useState, type ReactNode } from "react";
import type { StepView } from "../../lib/build-guide/guide";
import { cutRows } from "../../lib/build-guide/wire-cut";
import { tieLines } from "../../lib/build-guide/solder-plan";
import CheckOff, { type OnCheck } from "./check-off";
import { PrepareCuts } from "./cut-list";
import { IconCheck, IconShield, IconWire } from "./icons";
import s from "./build-guide.module.css";

/** 오늘 만들 개수를 정한다 */
const WORKS = ["sold", "safe"] as const;
export type OnPlan = (stepId: string, today: number) => void;

// 같은 작업 되풀이: 몇 개 더, 무슨 차례, 자를 선 모두, 한 대마다의 안전 테스트. 그림은 열 때만 그린다.
export default function RepeatCard({ step, busy, onCheck, onPlan, picture, dock }: { /** '확인'을 놓는 자리: 단추 줄의 '다음' 자리 */ dock?: HTMLElement | null; step: StepView; busy?: boolean; onCheck?: OnCheck; onPlan?: OnPlan; /** 열 때만 그린다 */ picture: () => ReactNode }) {
  const repeat = step.repeat!, now = step.again!, left = now.total - now.made, today = Math.min(left, step.today ?? Math.max(0, now.until - now.made)), uncut = Math.max(0, now.until - now.units.filter((u) => u.sold).length), rows = cutRows(step.cuts ?? []), ties = tieLines(repeat.prep?.ties ?? []);
  const cells = repeat.battery, name = { sold: step.kind === "solder" ? "납땜" : "잇기", safe: "안전 테스트", made: "전지" };
  // 납땜을 다 했으면 안전 테스트로 넘어간다. 사람이 고른 것이 먼저다
  const [picked, setPicked] = useState<"sold" | "safe" | null>(null), work = cells ? "made" as const : picked ?? (now.units.filter((u) => u.sold).length < Math.max(now.until, 1) ? "sold" as const : "safe" as const);
  const [open, setOpen] = useState(false), [shown, setShown] = useState<number | null>(null), stage = shown === null ? null : repeat.stages[shown];
  return <section className={s.repeat} data-repeat="" aria-label="같은 작업 되풀이">
    <div className={s.repeatTop}>
      <p className={s.repeatCount}>{left > 0 ? <><b>{left}</b>개 남음</> : <><b>{now.total}</b>개 끝</>}</p>
      {onPlan && left > 1 && <div className={s.repeatPlan} role="group" aria-label="이번에 만들 개수">
        <button type="button" aria-label="하나 적게" disabled={busy || today <= 1} onClick={() => onPlan(step.id, today - 1)}>−</button>
        <span>이번에 <b>{today}개</b></span>
        <button type="button" aria-label="하나 더" disabled={busy || today >= left} onClick={() => onPlan(step.id, today + 1)}>+</button>
      </div>}
    </div>
    <div>
      <ol className={s.repeatOrder} aria-label="차례">{repeat.stages.map((x, i) => <li key={i}><button type="button" data-safety={!!x.safety} aria-expanded={shown === i} onClick={() => setShown(shown === i ? null : i)}>{x.safety && <IconShield size={13} />}{x.title}</button></li>)}</ol>
      {stage && <div className={s.repeatHow} data-safety={!!stage.safety}>{stage.lines.map((l) => <p key={l}>{l}</p>)}{stage.done && <p><IconCheck size={13} /> {stage.done}</p>}</div>}
    </div>
    {/* 납땜한 것의 선은 이미 잘랐다 */}
    {rows.length > 0 && uncut > 0 && <PrepareCuts list={{ rows, units: uncut }} who={`남은 ${uncut}대`} />}
    {ties.length > 0 && uncut > 0 && <ul className={s.ties}>{ties.map((t) => <li key={t}><IconWire size={15} /><span>{t}</span></li>)}</ul>}
    <div className={s.repeatChecks}>
      {!cells && <div className={s.repeatWork} role="group" aria-label="체크할 일">{WORKS.map((w) => <button key={w} type="button" data-safe={w === "safe"} aria-pressed={work === w} onClick={() => setPicked(w)}>{w === "safe" ? <IconShield size={15} /> : <IconWire size={15} />}{name[w]} {(() => { const rest = now.units.filter((u) => !u[w]).length; return rest ? <b>{rest}개 남음</b> : <IconCheck size={15} />; })()}</button>)}</div>}
      {work === "safe" && <p className={s.repeatSafe}>합선을 잰 것만 체크해요.</p>}
      <CheckOff key={work} stepId={step.id} label={name[work]} verb={name[work]} safety={work === "safe"} busy={busy} finish dock={onCheck ? dock : undefined} onCheck={onCheck} onDone={() => setPicked(null)}
        rows={now.units.map((u) => ({ key: `${work}:${u.key}`, label: u.label, no: u.no, done: u[work], ...(cells && !u.safe ? { blocked: "안전 테스트 먼저" } : {}) }))} />
    </div>
    <p className={s.repeatNote}>{cells ? "극성을 잰 다음 전지를 이어요." : "만든 것마다 번호를 붙여 둬요. 코드 속 번호는 올릴 때 저절로 들어가요."}</p>
    <button type="button" className={s.repeatPicture} aria-expanded={open} onClick={() => setOpen((v) => !v)}>{open ? "그림 닫기" : "그림 보기"}</button>
    {open && picture()}
  </section>;
}
