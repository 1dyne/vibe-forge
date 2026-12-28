"use client";

import { useState } from "react";
import type { PlaceForm } from "../../lib/unit-places";
import s from "./places.module.css";

export type OnNames = (unitId: string, names: Record<string, string>) => Promise<boolean>;
const OWN = "\u0000own";
const WHY: Record<PlaceForm["from"], string> = { notes: "메모에 적힌 짝이에요. 맞는지 봐 주세요.", order: "차례대로 짝지어 본 거예요. 다르면 바꿔 주세요.", named: "", none: "이름을 적으면 단계마다 그 이름으로 보여요." };

// 번호마다 어디에 쓰는 것인지 한 번 확인받는다. 확인하기 전에는 어디에서도 이 이름을 쓰지 않는다.
export default function PlaceNames({ form, busy, onSave, onKeep, onClose }: { form: PlaceForm; busy?: boolean; onSave: OnNames; /** 번호로 둔다: 다시 묻지 않는다 */ onKeep?: (unitId: string) => void; onClose?: () => void }) {
  const [names, setNames] = useState<Record<string, string>>(() => Object.fromEntries(form.rows.map((r) => [r.id, r.name])));
  const [typing, setTyping] = useState<Record<string, boolean>>({});
  // 다른 번호가 쓰던 이름을 고르면 두 자리를 맞바꾼다: 같은 이름이 둘이 되지 않는다
  const pick = (id: string, to: string) => setNames((v) => { const other = to ? Object.keys(v).find((k) => k !== id && v[k] === to) : undefined; return { ...v, [id]: to, ...(other ? { [other]: v[id] } : {}) }; });
  const said = Object.values(names).map((n) => n.trim()).filter(Boolean), twice = new Set(said).size !== said.length;
  return <section className={s.names} aria-label={`${form.unitName} 자리 이름`} data-names={form.unitId}>
    <h3>{form.unitName}, 몇 번이 어디예요?</h3>
    {WHY[form.from] && <p>{WHY[form.from]}</p>}
    <ul>{form.rows.map((r) => <li key={r.id}><b>{r.no}</b>{typing[r.id] || !form.options.length
      ? <input value={names[r.id]} maxLength={40} placeholder="예: 왼쪽 앞" aria-label={`${r.no} 이름`} onChange={(e) => setNames((v) => ({ ...v, [r.id]: e.target.value }))} />
      : <select value={names[r.id]} aria-label={`${r.no} 이름`} onChange={(e) => (e.target.value === OWN ? setTyping((t) => ({ ...t, [r.id]: true })) : pick(r.id, e.target.value))}>
        <option value="">번호로 두기</option>{[...new Set([...form.options, ...(names[r.id] ? [names[r.id]] : [])])].map((o) => <option key={o} value={o}>{o}</option>)}<option value={OWN}>직접 쓰기</option>
      </select>}</li>)}</ul>
    {twice && <p role="alert">같은 이름이 두 번 있어요.</p>}
    <div className={s.nameActions}>
      <button type="button" data-main="" disabled={busy || twice || (form.ask && !said.length)} onClick={() => void onSave(form.unitId, names).then((ok) => { if (ok) onClose?.(); })}>{form.ask ? "맞아요" : "저장"}</button>
      {form.ask && onKeep ? <button type="button" disabled={busy} onClick={() => onKeep(form.unitId)}>번호로 둘게요</button> : onClose && <button type="button" onClick={onClose}>닫기</button>}
    </div>
  </section>;
}
