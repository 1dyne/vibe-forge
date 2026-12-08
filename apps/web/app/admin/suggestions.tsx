"use client";
import { useEffect, useState } from "react";
import { CONTEXT_LABEL, KIND_LABEL, STATUS_LABEL, SUGGESTION_LIMITS, SUGGESTION_STATUSES, type Suggestion, type SuggestionStatus } from "../../lib/suggestions/types";

// 운영자 화면의 건의 목록: 주제별로 몇 명이 같은 것을 원했는지, 건의마다 상태 바꾸기와 답글.
type Row = Suggestion & { ownerName: string };
type Group = { topic: string; label: string; count: number; people: number; open: number; latestAt: string };
type Data = { villageOpen: boolean; groups: Group[]; suggestions: Row[] };

export default function AdminSuggestions() {
  const [data, setData] = useState<Data | null>(null);
  const [error, setError] = useState("");
  const [topic, setTopic] = useState<string | null>(null);
  const [replies, setReplies] = useState<Record<string, string>>({});
  const load = () => fetch("/api/admin/suggestions", { cache: "no-store" }).then(async (r) => { const b = await r.json(); if (!r.ok) throw new Error(b.error); setData(b); }).catch((e) => setError(e instanceof Error && e.message ? e.message : "건의를 불러오지 못했어요."));
  useEffect(() => { void load(); }, []);
  async function patch(id: string, body: { status?: SuggestionStatus; reply?: string }) {
    setError("");
    const r = await fetch(`/api/admin/suggestions/${id}`, { method: "PATCH", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const b = await r.json().catch(() => ({}));
    if (!r.ok) setError(b.error ?? "바꾸지 못했어요."); else { setReplies((x) => { const { [id]: _gone, ...rest } = x; return rest; }); await load(); }
  }
  const shown = (data?.suggestions ?? []).filter((s) => topic === null || s.topic === topic);
  return <section className="admin-card" id="suggestions">
    <h2>건의 {data ? `${data.suggestions.length}건` : ""}</h2>
    <p className="muted">참여자가 개발자에게 보낸 글이에요. 운영자만 읽어요. 기기 알림에는 종류와 주제 이름만 가고, 글은 여기서만 보여요. 달그락 마을 안건으로 올리는 길은 {data?.villageOpen ? "열려 있어요" : "닫혀 있어요"}(<code>SUGGEST_VILLAGE=on</code>으로 열어요).</p>
    {error && <div role="alert" className="error-banner">{error}</div>}
    {!data ? <p className="muted">불러오는 중…</p> : <>
      {data.groups.length > 0 && <table className="user-table"><thead><tr><th>주제</th><th>원한 사람</th><th>아직 안 읽음</th><th></th></tr></thead><tbody>
        {data.groups.map((g) => <tr key={g.topic || "(none)"}><td>{g.label}{g.topic && <><br /><small>{g.topic}</small></>}</td><td><b>{g.people}명</b>{g.count !== g.people ? <small> · {g.count}건</small> : null}</td><td>{g.open}건</td><td><button type="button" aria-pressed={topic === g.topic} onClick={() => setTopic(topic === g.topic ? null : g.topic)}>{topic === g.topic ? "모두 보기" : "이 주제만"}</button></td></tr>)}
      </tbody></table>}
      {shown.length === 0 && <p className="muted">아직 건의가 없어요.</p>}
      <div className="suggest-list">{shown.map((s) => <article className="suggest-item" key={s.id}>
        <header><b>{s.title}</b><span className="pill">{KIND_LABEL[s.kind]}</span>{s.audience === "village" && <span className="pill unknown">마을 안건</span>}</header>
        <small className="muted">{s.ownerName} · {new Date(s.createdAt).toLocaleString("ko-KR")}{s.topic ? ` · ${s.topic}` : ""}</small>
        <p className="suggest-body">{s.body}</p>
        {Object.keys(s.context).length > 0 && <ul className="suggest-context-list">{Object.entries(s.context).map(([k, v]) => <li key={k}><b>{CONTEXT_LABEL[k] ?? k}</b> {v}</li>)}</ul>}
        <label className="suggest-admin-row">상태<select value={s.status} onChange={(e) => void patch(s.id, { status: e.target.value as SuggestionStatus })}>{SUGGESTION_STATUSES.map((x) => <option key={x} value={x}>{STATUS_LABEL[x]} ({x})</option>)}</select></label>
        <label className="suggest-admin-row">답글 (보낸 사람에게 보여요)<textarea rows={2} maxLength={SUGGESTION_LIMITS.reply} value={replies[s.id] ?? s.reply ?? ""} onChange={(e) => setReplies({ ...replies, [s.id]: e.target.value })} /></label>
        <div className="upload-actions"><button type="button" disabled={replies[s.id] === undefined || replies[s.id] === (s.reply ?? "")} onClick={() => void patch(s.id, { reply: replies[s.id] ?? "" })}>답글 저장</button></div>
      </article>)}</div>
    </>}
  </section>;
}
