"use client";

import { useState } from "react";
import { createPortal } from "react-dom";
import { IconCheck, IconShield } from "./icons";
import s from "./places.module.css";

/** 체크한 것을 한 번에 적는다. finish: 다 했으면 단계도 끝낸다. 적었으면 true */
export type OnCheck = (stepId: string, items: Array<{ key: string; on: boolean }>, finish: boolean) => Promise<boolean>;
export type CheckRow = { key: string; label: string; no?: string; done: boolean; /** 아직 체크할 수 없는 까닭 */ blocked?: string };

// 같은 일을 여러 대에 했을 때: 한 것을 체크하고 확인을 한 번 누른다. 누르기 전에는 아무것도 적지 않는다.
// 이미 적힌 것의 체크를 풀고 확인하면 되돌린다.
export default function CheckOff({ stepId, label, verb, rows, safety, busy, finish, dock, onCheck, onDone }: { /** 확인 단추를 놓는 다른 자리. 없으면 목록 바로 아래, null이면 그 자리가 아직 없다 */ dock?: HTMLElement | null; stepId: string; label: string; /** 단추에 적는 일 */ verb: string; rows: CheckRow[]; safety?: boolean; busy?: boolean; finish: boolean; onCheck?: OnCheck; onDone?: () => void }) {
  const [draft, setDraft] = useState<Record<string, boolean>>({}), [sending, setSending] = useState(false);
  const open = rows.filter((r) => !r.blocked || r.done), at = (r: CheckRow) => draft[r.key] ?? r.done, changed = open.filter((r) => at(r) !== r.done);
  const added = changed.filter((r) => !r.done).length, removed = changed.length - added, every = open.length > 0 && open.every(at), off = !onCheck || busy || sending;
  const all = () => setDraft((v) => ({ ...v, ...Object.fromEntries(open.filter((r) => !r.done || !every).map((r) => [r.key, !every])) }));
  const send = async () => { setSending(true); const ok = await onCheck!(stepId, changed.map((r) => ({ key: r.key, on: !r.done })), finish).catch(() => false); setSending(false); if (ok) { setDraft({}); onDone?.(); } };
  const confirm = <button type="button" className={`${s.confirm} ${dock ? s.docked : ""}`} data-confirm="" disabled={off || !changed.length} onClick={() => void send()}>{safety ? <IconShield size={17} /> : <IconCheck size={17} />}{!changed.length ? "확인" : added ? `${added}개 ${verb} 완료${removed ? ` · ${removed}개 되돌리기` : ""}` : `${removed}개 되돌리기`}</button>;
  return <div className={s.check} data-safety={!!safety}>
    <ul aria-label={label}>
      {open.length > 1 && open.some((r) => !r.done) && <li data-all=""><label><input type="checkbox" checked={every} disabled={off} onChange={all} /><span>모두</span></label></li>}
      {rows.map((r) => <li key={r.key} data-done={r.done}><label><input type="checkbox" checked={at(r)} disabled={off || (!!r.blocked && !r.done)} aria-label={`${r.label}${r.no ? ` ${r.no}` : ""} ${verb}`} onChange={() => setDraft((v) => ({ ...v, [r.key]: !at(r) }))} /><span>{r.label}{r.no && <small className={s.no}>{r.no}</small>}</span></label>{r.blocked && !r.done ? <em>{r.blocked}</em> : r.done && <em><IconCheck size={13} />끝</em>}</li>)}
    </ul>
    {onCheck && (dock === undefined ? confirm : dock && createPortal(confirm, dock))}
  </div>;
}
