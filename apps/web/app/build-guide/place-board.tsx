"use client";

import type { CSSProperties } from "react";
import type { BatchView, Mark, PlaceRow } from "../../lib/build-guide/place-board";
import { IconCheck, IconCode, IconIron, IconPower, IconShield } from "./icons";
import type { OnTick } from "./join-table";
import s from "./places.module.css";

// 어느 자리의 것을 만드는지, 자리마다 어디까지 됐는지.
const No = ({ no }: { no?: string }) => (no ? <small className={s.no}>{no}</small> : null);

/** 지금 몰아서 하는 일의 머리: 무엇을 만드는지, 앞 일에서 무엇이 끝났는지. 되풀이 카드는 목록이 카드 안에 있어 이름을 다시 적지 않는다 */
export function BatchHead({ batch, listed }: { batch: BatchView; /** 아래 카드가 같은 목록을 보인다 */ listed?: boolean }) {
  const chips = !listed && batch.id !== "first" && batch.items.length > 1;
  if (!chips && !batch.ended) return null;
  return <section className={s.batch} data-batch={batch.id} aria-label="지금 하는 일">
    {batch.ended && <p className={s.ended} role="status" data-batch-ended=""><IconCheck size={15} /><span><b>{batch.ended.title}</b> {batch.ended.places}</span><span className={s.left}>남은 것 {batch.ended.left}</span></p>}
    {chips && <><b className={s.batchTitle}>{batch.title} <span>{batch.done}/{batch.items.length}</span></b>
      <ul className={s.items}>{batch.items.map((x) => <li key={x.key} data-done={x.done}>{x.done && <IconCheck size={12} />}{x.name}<No no={x.no} />{x.done && <span className={s.sr}> 끝</span>}</li>)}</ul></>}
  </section>;
}

const MARKS = [["solder", "납땜", IconIron], ["safety", "안전", IconShield], ["code", "코드", IconCode], ["on", "켜 보기", IconPower]] as const;
const SAY: Record<Mark, string> = { done: "끝", todo: "남음", none: "없음" };
/** 자리마다 한 줄: 납땜 · 안전 테스트 · 코드 · 켜 보기. 누르면 그 자리의 단계를 연다 */
export function PlaceBoard({ rows, openId, onOpen, onName }: { rows: PlaceRow[]; openId?: string | null; onOpen: (stepId: string) => void; /** 자리 이름 고치기를 연다 */ onName?: () => void }) {
  const has = MARKS.filter(([k]) => rows.some((r) => r[k] !== "none"));
  return <section className={s.board} aria-label="자리마다의 진행" style={{ "--marks": has.length } as CSSProperties}>
    <header><b>만드는 것 {rows.length}개</b>{has.map(([k, name]) => <span key={k}>{name}</span>)}</header>
    <ul>{rows.map((r) => <li key={r.key}><button type="button" data-place={r.key} aria-pressed={!!r.stepId && r.stepId === openId && rows.filter((x) => x.stepId === openId).length === 1} disabled={!r.stepId} onClick={() => onOpen(r.stepId!)} aria-label={`${r.name}${r.no ? ` ${r.no}` : ""}: ${has.map(([k, name]) => `${name} ${SAY[r[k]]}`).join(", ")}`}>
      <span className={s.name}>{r.name}<No no={r.no} /></span>
      {has.map(([k, , Icon]) => <span key={k} className={s.mark} data-mark={r[k]}>{r[k] === "done" ? <IconCheck size={14} /> : r[k] === "todo" ? <Icon size={14} /> : null}</span>)}
    </button></li>)}</ul>
    {onName && <button type="button" className={s.rename} onClick={onName}>이름 고치기</button>}
  </section>;
}

/** 모두 켜 보기: 한 대씩 켜졌는지 표시한다 */
export function TurnOnList({ stepId, places, on, onTick }: { stepId: string; places: Array<{ key: string; label: string; no?: string }>; on: string[]; onTick?: OnTick }) {
  return <ul className={s.turnOn} aria-label="켜진 것">{places.map((p) => { const key = `on:${p.key}`, lit = on.includes(key); return <li key={p.key}><button type="button" aria-pressed={lit} disabled={!onTick} onClick={() => onTick?.(stepId, key, !lit)}>{lit ? <IconCheck size={15} /> : <IconPower size={15} />}{p.label}<No no={p.no} /></button></li>; })}</ul>;
}
