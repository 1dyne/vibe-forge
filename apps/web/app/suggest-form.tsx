"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { CONTEXT_LABEL, KIND_LABEL, STATUS_LABEL, SUGGESTION_KINDS, SUGGESTION_LIMITS, TOPIC_LABEL, VILLAGE_CLOSED_NOTE, type MySuggestion, type SuggestionAudience, type SuggestionKind } from "../lib/suggestions/types";

// 건의하기: 개발자에게 보내는 글. 어디서든 부를 수 있는 공통 양식이다.
//   - 부르는 화면이 주제(topic)와 맥락(context)을 미리 채워 줄 수 있다. 맥락은 보내기 전에 그대로 보이고, 항목마다 뺄 수 있다.
//   - 같은 주제로 이미 건의했으면 양식 대신 "이미 건의했어요"와 상태·답글을 보여 준다.
//   - 달그락 마을에 안건으로 올리는 길은 자리만 있고, 마을이 열리기 전에는 고를 수 없다.
// 보내는 것은 사람이다. AI가 부르는 도구에는 건의 보내기가 없다.

export type SuggestPreset = { kind?: SuggestionKind; topic?: string; title?: string; body?: string; context?: Record<string, string> };
type Loaded = { suggestions: MySuggestion[]; village: { open: boolean; note: string | null } };

function useMine() {
  const [data, setData] = useState<Loaded | null>(null);
  const [failed, setFailed] = useState(false);
  const load = useCallback(() => fetch("/api/me/suggestions", { cache: "no-store" }).then(async (r) => { if (!r.ok) throw new Error(); setData(await r.json()); setFailed(false); }).catch(() => setFailed(true)), []);
  useEffect(() => { void load(); }, [load]);
  return { data, failed, load };
}

export function SuggestionStatusCard({ s, onRemoved }: { s: MySuggestion; onRemoved?: () => void }) {
  const [busy, setBusy] = useState(false);
  async function remove() {
    if (!confirm("이 건의를 지울까요? 개발자 쪽 목록에서도 사라져요.")) return;
    setBusy(true);
    const r = await fetch(`/api/me/suggestions/${s.id}`, { method: "DELETE" }).catch(() => null);
    setBusy(false);
    if (r?.ok) onRemoved?.();
  }
  return <article className="suggest-item">
    <header><b>{s.title}</b><span className={`pill ${s.status === "done" ? "pass" : s.status === "declined" ? "unknown" : ""}`}>{STATUS_LABEL[s.status]}</span><span className="pill">{s.audience === "village" ? "마을 안건" : "개발자에게"}</span></header>
    <small className="muted">{KIND_LABEL[s.kind]}{s.topic ? ` · ${TOPIC_LABEL[s.topic] ?? s.topic}` : ""} · {s.createdAt.slice(0, 10)}</small>
    <p className="suggest-body">{s.body}</p>
    {Object.keys(s.context).length > 0 && <details><summary>함께 보낸 정보 {Object.keys(s.context).length}개</summary><ul>{Object.entries(s.context).map(([k, v]) => <li key={k}>{CONTEXT_LABEL[k] ?? k}: {v}</li>)}</ul></details>}
    {s.reply ? <div className="suggest-reply"><b>개발자의 답글</b>{s.repliedAt ? <small className="muted"> · {s.repliedAt.slice(0, 10)}</small> : null}<p>{s.reply}</p></div> : <small className="muted">아직 답글이 없어요.</small>}
    {onRemoved && <div className="upload-actions"><button type="button" className="ref-remove" disabled={busy} onClick={remove}>지우기</button></div>}
  </article>;
}

export function SuggestForm({ preset = {}, onSent }: { preset?: SuggestPreset; onSent?: (s: MySuggestion) => void }) {
  const { data, failed, load } = useMine();
  const [kind, setKind] = useState<SuggestionKind>(preset.kind ?? "feature");
  const [title, setTitle] = useState(preset.title ?? "");
  const [body, setBody] = useState(preset.body ?? "");
  const [audience, setAudience] = useState<SuggestionAudience>("developer");
  const [dropped, setDropped] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [sent, setSent] = useState<MySuggestion | null>(null);
  const context = Object.entries(preset.context ?? {}).filter(([, v]) => v !== "");
  const already = sent ?? (preset.topic ? data?.suggestions.find((s) => s.topic === preset.topic) : undefined) ?? null;

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy || !title.trim() || !body.trim()) return;
    setBusy(true); setError("");
    try {
      const r = await fetch("/api/me/suggestions", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ kind, topic: preset.topic ?? "", title: title.trim(), body: body.trim(), context: Object.fromEntries(context.filter(([k]) => !dropped.includes(k))), audience }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) setError(b.error ?? "보내지 못했어요. 다시 해 주세요.");
      else { setSent(b.suggestion); onSent?.(b.suggestion); void load(); }
    } catch { setError("보내지 못했어요. 연결을 확인하고 다시 해 주세요."); }
    setBusy(false);
  }

  if (failed) return <p className="notice" role="alert">건의하기를 불러오지 못했어요. 참여자 계정으로 로그인했는지 확인해 주세요.</p>;
  if (!data) return <p className="muted">불러오는 중…</p>;
  if (already) return <div className="suggest-form" role="status">
    <p><b>{sent && !preset.topic ? "건의를 보냈어요." : sent ? "건의를 보냈어요. 같은 주제는 한 번만 보내면 돼요." : "이미 건의했어요."}</b> 개발자가 읽으면 아래 상태가 바뀌어요.</p>
    <SuggestionStatusCard s={already} />
    {sent && !preset.topic && <div className="upload-actions"><button type="button" onClick={() => { setSent(null); setTitle(""); setBody(""); }}>하나 더 쓰기</button></div>}
  </div>;
  return <form className="suggest-form" onSubmit={submit}>
    {preset.topic && <small className="muted">주제: {TOPIC_LABEL[preset.topic] ?? preset.topic}. 같은 것을 원하는 사람이 몇 명인지 개발자가 함께 봐요.</small>}
    {!preset.kind && <label>어떤 이야기인가요<select value={kind} onChange={(e) => setKind(e.target.value as SuggestionKind)}>{SUGGESTION_KINDS.map((k) => <option key={k} value={k}>{KIND_LABEL[k]}</option>)}</select></label>}
    <label>제목<input type="text" value={title} maxLength={SUGGESTION_LIMITS.title} onChange={(e) => setTitle(e.target.value)} placeholder="짧게 한 줄" /></label>
    <label>내용<textarea value={body} maxLength={SUGGESTION_LIMITS.body} rows={5} onChange={(e) => setBody(e.target.value)} placeholder="무엇을 하려고 했고, 무엇이 필요한지 적어 주세요." /></label>
    <small className="muted">이름, 전화번호, 주소 같은 개인 정보는 적지 않아도 돼요. {body.length}/{SUGGESTION_LIMITS.body}자</small>
    {context.length > 0 && <fieldset className="suggest-context"><legend>함께 보내는 정보</legend>
      <small className="muted">아래 값이 그대로 개발자에게 가요. 보내고 싶지 않은 것은 표시를 풀어 주세요.</small>
      {context.map(([k, v]) => <label key={k}><input type="checkbox" checked={!dropped.includes(k)} onChange={(e) => setDropped(e.target.checked ? dropped.filter((d) => d !== k) : [...dropped, k])} /><span><b>{CONTEXT_LABEL[k] ?? k}</b> {v}</span></label>)}
    </fieldset>}
    <fieldset className="suggest-context"><legend>어디로 보낼까요</legend>
      <label><input type="radio" name="suggest-audience" checked={audience === "developer"} onChange={() => setAudience("developer")} /><span><b>개발자에게</b> 달그락 대장간을 만드는 사람이 읽어요.</span></label>
      <label><input type="radio" name="suggest-audience" checked={audience === "village"} disabled={!data.village.open} onChange={() => setAudience("village")} /><span><b>달그락 마을에 안건으로</b> '달그락 대장간 업데이트 안건'으로 올려요.{!data.village.open && <> <span className="muted">{data.village.note ?? VILLAGE_CLOSED_NOTE}</span></>}</span></label>
    </fieldset>
    {error && <p className="notice" role="alert">{error}</p>}
    <div className="upload-actions"><button type="submit" className="primary" disabled={busy || !title.trim() || !body.trim()}>{busy ? "보내는 중…" : "건의 보내기"}</button></div>
  </form>;
}

/** 내 건의 목록: 상태와 답글 */
export function MySuggestions() {
  const { data, failed, load } = useMine();
  if (failed) return <p className="muted">건의 목록을 불러오지 못했어요.</p>;
  if (!data) return <p className="muted">불러오는 중…</p>;
  if (!data.suggestions.length) return <p className="muted">아직 보낸 건의가 없어요.</p>;
  return <div className="suggest-list">{data.suggestions.map((s) => <SuggestionStatusCard key={s.id} s={s} onRemoved={() => void load()} />)}</div>;
}

/** 내 계정 → 설정에 들어가는 자리: 건의하기와 내 건의 목록 */
export function SuggestSection() {
  const [open, setOpen] = useState(false);
  const [round, setRound] = useState(0);
  return <div className="suggest-section">
    <p className="muted jo-line"><img className="jo-mark" src="/characters/jo/front.webp" alt="" width={36} height={36} /><span>달그락 대장간에 없는 기능, 불편한 점, 내 컴퓨터로는 안 되는 일을 적어 주세요. 조수 까치 조가 개발자에게 전해요. 보낸 글은 개발자만 읽어요.</span></p>
    {open ? <SuggestForm onSent={() => setRound(round + 1)} /> : <div className="upload-actions"><button type="button" onClick={() => setOpen(true)}>건의하기</button></div>}
    <h4>내 건의</h4>
    <MySuggestions key={round} />
  </div>;
}
