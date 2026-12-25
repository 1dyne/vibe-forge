"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ENTRY_ASK, entryLabel, type JoEntry, type JoMessage, type JoState, type MyWork } from "../lib/jo-chat";
import styles from "./jo-chat.module.css";

// 조와의 채팅. 대장과의 대화와 따로 뜨는 독립 부품이다(프로젝트 화면에 아직 끼우지 않았다).
//
// 끼우는 법:
//   <JoChat projectId={project.id} entry={entry} onClose={...} onHandOff={...} />
// - entry를 주면 그 문(낱말 / 달그락이 방금 한 일 / 고쳐진 코드)으로 바로 열린다. 빈 입력칸으로 시작하지 않는다.
//   entry 없이 열면 서버가 고른 문(최근 글의 낱말, 방금 한 일)이 단추로 뜬다.
// - 문을 만드는 도우미: joTermEntry("GND"), joActivityEntry("회로를 저장했어요", "submit_circuit"), joFixEntry({ ... }).
// - 화면의 글은 짧은 명사로 둔다(두세 낱말).

export const joTermEntry = (term: string): JoEntry => ({ kind: "term", term });
export const joActivityEntry = (line: string, tool?: string): JoEntry => ({ kind: "activity", line, ...(tool ? { tool } : {}) });
export const joFixEntry = (fix: { summary: string; file?: string; before?: string; after?: string; error?: string }): JoEntry => ({ kind: "fix", ...fix });

export type JoChatProps = {
  projectId: string;
  /** 들어온 문. 바뀌면 그 문으로 다시 연다 */
  entry?: JoEntry | null;
  onClose?: () => void;
  /** 대장에게 쪽지로 넘긴 뒤에 불린다 (쪽지 목록을 다시 읽을 때) */
  onHandOff?: () => void;
  /** 조의 기록이 바뀔 때마다 (배운 것 수를 밖에서 보일 때) */
  onChange?: (jo: JoState) => void;
};

type View = { jo: JoState; entries: JoEntry[]; myWork: MyWork };
type Tab = "chat" | "learned" | "work";
const KIND: Record<JoEntry["kind"], string> = { term: "낱말", activity: "한 일", fix: "고침" };
const TABS: Array<[Tab, string]> = [["chat", "채팅"], ["learned", "배운 것"], ["work", "한 일"]];

export function JoChat({ projectId, entry, onClose, onHandOff, onChange }: JoChatProps) {
  const [view, setView] = useState<View | null>(null);
  const [tab, setTab] = useState<Tab>("chat");
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [live, setLive] = useState("");
  const [error, setError] = useState("");
  const end = useRef<HTMLDivElement | null>(null);
  const opened = useRef<string>("");
  const url = `/api/projects/${projectId}/jo`;

  const take = useCallback((next: View) => { setView(next); onChange?.(next.jo); }, [onChange]);
  const refresh = useCallback(async () => { const r = await fetch(url, { cache: "no-store" }).catch(() => null); if (r?.ok) take(await r.json()); }, [url, take]);

  /** 답을 흘려 받는다. 끝나면 서버에 남은 기록을 다시 읽는다 */
  const follow = useCallback(async (jobId: string) => {
    let from = 0; let shown = "";
    for (let misses = 0, turns = 0; turns < 200; turns++) {
      const res = await fetch(`/api/helper/jobs/${jobId}?from=${from}`, { cache: "no-store" }).catch(() => null);
      if (!res?.ok) { if (++misses > 5 || res?.status === 404) throw new Error("답을 받지 못했어요."); await new Promise((x) => setTimeout(x, 1500)); continue; }
      misses = 0;
      const body = await res.json() as { events: Array<{ type: string; text?: string; message?: string }>; next: number; finished: boolean };
      from = body.next;
      for (const e of body.events) {
        if (e.type === "delta") { shown += e.text ?? ""; setLive(shown); }
        else if (e.type === "error") throw new Error(e.message ?? "답을 받지 못했어요.");
        else if (e.type === "done") return;
      }
      if (body.finished) return;
    }
  }, []);

  const post = useCallback(async (body: Record<string, unknown>) => {
    setBusy(true); setError("");
    try {
      const r = await fetch(url, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
      const b = await r.json().catch(() => ({}));
      if (b.jo) take(b as View);
      if (!r.ok) throw new Error(b.error ?? "지금은 안 돼요. 잠시 뒤 다시 해 주세요.");
      if (b.jobId) { await follow(b.jobId); await refresh(); }
      if (body.action === "handoff") onHandOff?.();
    } catch (e) { setError(e instanceof Error ? e.message : "지금은 안 돼요."); }
    finally { setLive(""); setBusy(false); }
  }, [url, take, follow, refresh, onHandOff]);

  useEffect(() => { void refresh(); }, [refresh]);
  // 문이 주어지면 그 문으로 연다 (같은 문을 두 번 열지 않는다)
  useEffect(() => {
    if (!entry) return;
    const key = JSON.stringify(entry);
    if (opened.current === key) return;
    opened.current = key; setTab("chat");
    void post({ action: "open", entry });
  }, [entry, post]);
  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [view?.jo.messages.length, live]);

  const messages = view?.jo.messages ?? [];
  const last = messages.at(-1);
  const send = () => { const said = text.trim(); if (!said || busy) return; setText(""); void post({ action: "ask", text: said }); };
  const chip = (m: JoMessage) => m.handoff
    ? <button className={styles.chip} disabled={busy} onClick={() => void post({ action: "handoff", messageId: m.id })}>대장에게 넘기기</button>
    : m.more ? <button className={styles.chip} disabled={busy} onClick={() => void post({ action: "more", messageId: m.id })}>{m.more.label}</button> : null;

  return (
    <section className={styles.wrap} aria-label="조와의 채팅">
      <div className={styles.head}>
        <strong>조</strong>
        <div className={styles.tabs} role="tablist">
          {TABS.map(([key, label]) => <button key={key} role="tab" aria-selected={tab === key} className={styles.tab} onClick={() => setTab(key)}>{label}{key === "learned" && view?.jo.learned.length ? ` ${view.jo.learned.length}` : ""}</button>)}
        </div>
        {onClose && <button className={styles.close} aria-label="닫기" onClick={onClose}>×</button>}
      </div>

      {tab === "chat" && <>
        <div className={styles.list}>
          {messages.map((m) => <div key={m.id} className={`${styles.msg} ${m.role === "user" ? styles.mine : ""}`}>{m.text}</div>)}
          {live && <div className={styles.msg}>{live}</div>}
          {busy && !live && <div className={`${styles.msg} ${styles.empty}`}>…</div>}
          <div ref={end} />
        </div>
        <div className={styles.chips}>
          {last?.role === "jo" && chip(last)}
          {/* 문: 처음이거나 한 이야기가 끝났을 때만 보인다 */}
          {(!last || (last.role === "jo" && !last.more && !last.handoff)) && (view?.entries ?? []).map((e, i) => (
            <button key={i} className={styles.chip} disabled={busy} title={ENTRY_ASK[e.kind]} onClick={() => void post({ action: "open", entry: e })}><span className={styles.kind}>{KIND[e.kind]}</span>{entryLabel(e)}</button>
          ))}
        </div>
        {error && <div className={styles.error} role="alert">{error}</div>}
        <form className={styles.form} onSubmit={(e) => { e.preventDefault(); send(); }}>
          <input value={text} onChange={(e) => setText(e.target.value)} maxLength={600} placeholder="조에게 묻기" aria-label="조에게 묻기" />
          <button className={styles.send} disabled={busy || !text.trim()}>묻기</button>
        </form>
      </>}

      {tab === "learned" && <div className={styles.list}>
        {view?.jo.learned.length ? view.jo.learned.map((n) => (
          <div key={n.id} className={styles.note}><b>{n.title}</b><span>{n.text}</span><button aria-label="지우기" onClick={() => void post({ action: "forget", learnedId: n.id })}>×</button></div>
        )) : <div className={styles.empty}>아직 없어요.</div>}
      </div>}

      {tab === "work" && <div className={styles.list}>
        {view?.myWork.groups.length ? view.myWork.groups.map((g) => (
          <div key={g.key} className={styles.group}><h4>{g.label}</h4><ul>{g.lines.map((l, i) => <li key={i}>{l}</li>)}</ul></div>
        )) : <div className={styles.empty}>아직 없어요.</div>}
      </div>}
    </section>
  );
}

export default JoChat;
