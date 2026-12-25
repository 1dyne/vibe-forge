"use client";
import { useCallback, useEffect, useState } from "react";
import { MEMO_FIELD, MEMO_KIND, MEMO_TEXT_MAX, type Memo, type MemoField } from "../lib/memo";
import { IconCheck, IconClose } from "./icons";
import styles from "./jo-memos.module.css";

// 쪽지: 만드는 중에 떠오른 딴 이야기(아이디어·디자인·질문·바꿀 것). 하던 일을 멈추지 않고 적어 두면 대장이 다음 멈추는 자리에서 꺼낸다.
// 분야(회로·기구·코드·디자인)로 걸러 본다. 조의 서랍(app/jo-sheet.tsx)의 '쪽지' 탭에 들어간다.
const FIELDS: MemoField[] = ["ee", "me", "sw", "id", "all"];
const FROM = (m: Memo) => m.from === "person" ? "나" : m.from === "jo" ? "조" : "달그락";

export default function JoMemos({ projectId, revision, onCount }: { projectId: string; /** 바뀌면 다시 읽는다 */ revision?: string | number; /** 열린 쪽지 수가 바뀔 때 */ onCount?: (open: number) => void }) {
  const [memos, setMemos] = useState<Memo[] | null>(null);
  const [field, setField] = useState<MemoField | null>(null);
  const [closed, setClosed] = useState(false);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const url = `/api/projects/${projectId}/memos`;
  const take = useCallback((list: Memo[]) => { setMemos(list); onCount?.(list.filter((m) => m.status === "open").length); }, [onCount]);
  useEffect(() => { let off = false; fetch(`${url}?status=all`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b) => { if (!off && b?.memos) take(b.memos); }).catch(() => {}); return () => { off = true; }; }, [url, revision, take]);
  const post = async (body: Record<string, unknown>) => {
    setBusy(true); setError("");
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const b = await r.json().catch(() => null);
      if (!r.ok || !b?.memos) throw new Error(b?.error ?? "다시 해 주세요.");
      take(b.memos); return true;
    } catch (e) { setError(e instanceof Error ? e.message : "다시 해 주세요."); return false; }
    finally { setBusy(false); }
  };
  const add = async () => { const said = text.trim(); if (!said || busy) return; if (await post({ action: "add", kind: "idea", text: said, ...(field && field !== "all" ? { field } : {}) })) setText(""); };
  const all = memos ?? [];
  const used = FIELDS.filter((f) => all.some((m) => m.field === f));
  const shown = all.filter((m) => (!field || m.field === field) && (closed ? m.status !== "open" : m.status === "open"));
  const closedCount = all.filter((m) => m.status !== "open" && (!field || m.field === field)).length;
  return <div className={styles.wrap}>
    <div className={styles.filters} role="group" aria-label="분야">
      <button type="button" aria-pressed={!field} onClick={() => setField(null)}>모두</button>
      {used.map((f) => <button key={f} type="button" aria-pressed={field === f} onClick={() => setField(field === f ? null : f)}>{MEMO_FIELD[f]}<em>{all.filter((m) => m.field === f && m.status === "open").length}</em></button>)}
    </div>
    <ul className={styles.list}>
      {memos && !shown.length && <li className={styles.empty}>{closed ? "닫은 쪽지 없음" : "열린 쪽지 없음"}</li>}
      {shown.map((m) => <li key={m.id} className={styles.memo} data-status={m.status}>
        <div className={styles.body}>
          <span className={styles.meta}>{MEMO_FIELD[m.field]} · {MEMO_KIND[m.kind]} · {FROM(m)}</span>
          <p>{m.text}</p>
          {m.reply && <p className={styles.reply}>{m.reply}</p>}
          {m.status !== "open" && <p className={styles.reply}>{m.status === "done" ? "반영" : "안 함"}{m.note ? ` · ${m.note}` : ""}</p>}
        </div>
        {m.status === "open"
          ? <><button type="button" disabled={busy} aria-label="반영함" title="반영함" onClick={() => void post({ action: "close", memoId: m.id, status: "done" })}><IconCheck /></button><button type="button" disabled={busy} aria-label="안 함" title="안 함" onClick={() => void post({ action: "close", memoId: m.id, status: "dropped" })}><IconClose /></button></>
          : <button type="button" disabled={busy} className={styles.reopen} onClick={() => void post({ action: "close", memoId: m.id, status: "open" })}>다시 열기</button>}
      </li>)}
    </ul>
    {closedCount > 0 || closed ? <button type="button" className={styles.toggle} aria-pressed={closed} onClick={() => setClosed((v) => !v)}>{closed ? "열린 쪽지" : `닫은 쪽지 ${closedCount}`}</button> : null}
    {error && <p className={styles.error} role="alert">{error}</p>}
    <form className={styles.form} onSubmit={(e) => { e.preventDefault(); void add(); }}>
      <input value={text} maxLength={MEMO_TEXT_MAX} placeholder="쪽지 적기" aria-label="쪽지 적기" onChange={(e) => setText(e.target.value)} />
      <button disabled={busy || !text.trim()}>적기</button>
    </form>
  </div>;
}
