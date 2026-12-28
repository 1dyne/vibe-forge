"use client";

import { tieLines, type JoinHole } from "../../lib/build-guide/solder-plan";
import type { StepView } from "../../lib/build-guide/guide";
import { WIRE_HEX } from "../../lib/build-guide/diagram";
import { STRIP_MM } from "../../lib/build-guide/wire-cut";
import { IconCheck, IconWarn, IconWire } from "./icons";
import s from "./build-guide.module.css";

export type OnTick = (stepId: string, key: string, on: boolean) => void;

/** 같은 장치 여러 대를 한꺼번에: 한 대 끝낼 때마다 누른다 */
export function BoardTicks({ step, onTick }: { step: StepView; onTick?: OnTick }) {
  const on = new Set(step.ticks?.on);
  return <div className={s.boards} role="group" aria-label="끝낸 것">{step.boards!.map((b) => <button key={b.key} type="button" aria-pressed={on.has(b.key)} disabled={!onTick} onClick={() => onTick?.(step.id, b.key, !on.has(b.key))}><IconCheck size={14} />{b.label}</button>)}</div>;
}

/** 몰아서 하는 납땜의 표. 구멍(또는 자를 선) 하나에 한 줄이고, 누르면 끝낸 표시가 남는다. 안 눌러도 넘어갈 수 있다 */
export function JoinTable({ step, onTick }: { step: StepView; onTick?: OnTick }) {
  const join = step.join!, prep = join.stage === "prep", many = step.boards?.length ?? 1, on = new Set(step.ticks?.on), half = new Set(step.ticks?.half);
  // 기판 쪽에서는 표의 표시로 충분하다. 구멍에 안 들어가는 것만 글로 한 번 더 말한다
  const ties = tieLines(prep ? join.ties ?? [] : join.holes.filter((h) => h.tie === "splice")), lengthOf = (w: JoinHole["wires"][number]) => (w.cm != null ? `${w.cm}cm` : w.lead ? "그대로" : step.connections[w.c!]?.cutLength ?? "대 보고");
  return <section className={s.join} data-join={join.stage} aria-label={prep ? "준비할 선" : "납땜할 구멍"}>
    {ties.length > 0 && <ul className={s.ties}>{ties.map((t) => <li key={t}><IconWire size={15} /><span>{t}</span></li>)}</ul>}
    <div className={s.joinHead} aria-hidden="true"><span>{prep ? "선" : "구멍"}</span><span>{prep ? "" : "선이 가는 곳"}</span><span>길이</span></div>
    <ol>{join.holes.map((h) => { const done = on.has(h.key), body = <>
      <b>{h.hole}{h.tie && <em>{h.tie === "splice" ? "모아서" : "함께 꼬기"}</em>}</b>
      <span className={s.joinWires}>{h.wires.map((w, i) => <span key={i}><i className={s.wireDot} style={{ background: WIRE_HEX[w.color] }} aria-hidden="true" /><span>{prep ? "" : w.to}</span><strong>{lengthOf(w)}{prep && many > 1 && ` ×${many}`}</strong></span>)}</span>
      {many === 1 && <i className={s.tick} aria-hidden="true">{done && <IconCheck size={14} />}</i>}
    </>; return <li key={h.key} data-done={done}>{many === 1 && onTick ? <button type="button" aria-pressed={done} aria-label={`${h.hole} ${done ? "끝냄" : "끝냄으로 표시"}`} onClick={() => onTick(step.id, h.key, !done)}>{body}</button> : <div>{body}</div>}
      {half.has(h.key) && <p className={s.half}><IconWarn size={14} />이미 납땜한 선이 있어요. 새 선은 구멍 말고 그 선의 벗긴 자리에 이어요.</p>}
    </li>; })}</ol>
    {prep && <p>양 끝을 {STRIP_MM}mm씩 벗겨요. &#39;그대로&#39;는 부품에 달린 선이라 자르지 않아요.</p>}
    {prep && join.holes.some((h) => h.wires.some((w) => w.cm == null && !w.lead && !step.connections[w.c!]?.cutLength)) && <p>&#39;대 보고&#39;는 부품을 자리에 놓고 선이 지날 길을 잰 다음 2cm를 더해 잘라요.</p>}
    {many > 1 && <BoardTicks step={step} onTick={onTick} />}
  </section>;
}
