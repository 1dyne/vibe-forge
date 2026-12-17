"use client";
import { useCallback, useEffect, useMemo, useState, type FormEvent } from "react";
import { LIMITS as L, NOTE_SOURCES, NOTE_STATES, SOURCE_LABEL, STATE_LABEL, type Note, type NoteSource, type NoteState } from "../../lib/village/types";
import { Sprite, api, messageOf, timeAgo } from "./kit";

// 대장장이 노트: 달그락과의 대화나 카톡에서 이해하지 못한 말을 그대로 담고, 조에게 묻고, 내 말로 다시 적어 둔다. 나만 본다.
// 흐름은 한 방향이다: ① 들은 말 담기 → ② 조에게 묻기 → ③ 내 말로 적기 → ④ 가리고 떠올려 보기.
type JoAnswer = { text: string; from: "book" | "ai"; usd: number; related: string[] };
const CLIP_KEY = "dalgrak-note-clip";

function NoteCard({ note, quiz, onChange, onDelete, onAskRelated }: { note: Note; quiz: boolean; onChange: (n: Note) => void; onDelete: () => void; onAskRelated: (term: string, clip: string) => void }) {
  const [open, setOpen] = useState(false); const [shown, setShown] = useState(false);
  const [body, setBody] = useState(note.body); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [related, setRelated] = useState<string[]>([]);
  async function patch(change: Partial<Note>) { setBusy(true); setError(""); try { onChange((await api<{ note: Note }>(`/api/village/notes/${note.id}`, { method: "PATCH", body: change })).note); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } }
  async function ask() { setBusy(true); setError(""); try { const a = await api<JoAnswer>("/api/village/notes/ask", { body: { term: note.term, clip: note.clip } }); setRelated(a.related); onChange((await api<{ note: Note }>(`/api/village/notes/${note.id}`, { method: "PATCH", body: { jo: a.text, joFrom: a.from, state: note.state === "new" ? "learning" : note.state } })).note); } catch (e) { setError(messageOf(e)); } finally { setBusy(false); } }
  function share() {
    window.localStorage.setItem("dalgrak-compose", JSON.stringify({ kind: "knowhow", topic: "tip", title: `${note.term}, 내 말로 풀면`, body: note.body }));
    window.location.href = "/village?compose=1";
  }
  const hide = quiz && !shown;
  return <li className={`v-notecard is-${note.state}${open ? " is-open" : ""}`}>
    <button type="button" className="v-notecard-head" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
      <strong>{note.term}</strong>
      <span className={`v-state is-${note.state}`}>{STATE_LABEL[note.state]}</span>
      <small>{SOURCE_LABEL[note.source]} · {timeAgo(note.updatedAt)}</small>
    </button>
    {!open && !quiz && (note.body || note.jo) && <p className="v-notecard-peek">{note.body || note.jo}</p>}
    {quiz && !open && <div className="v-quiz">{hide ? <button type="button" className="v-btn is-ghost is-small" onClick={() => setShown(true)}>떠올려 본 뒤 열어 보기</button>
      : <><p>{note.body || note.jo || "아직 풀이를 적지 않았어요."}</p><p className="v-quiz-rate">{NOTE_STATES.map((s) => <button type="button" key={s} className="v-toggle" aria-pressed={note.state === s} disabled={busy} onClick={() => { void patch({ state: s }); setShown(false); }}>{STATE_LABEL[s]}</button>)}</p></>}</div>}
    {open && <div className="v-notecard-body">
      {note.clip && <section><h4>들은 말 그대로</h4><blockquote>{note.clip}</blockquote></section>}
      <section className="v-jo">
        <h4><Sprite motion="jo-bob" size={36} still />조의 풀이{note.joFrom && <small>{note.joFrom === "book" ? "달그락의 낱말 풀이에서" : "AI가 풀어 준 말이라 틀릴 수 있어요"}</small>}</h4>
        {note.jo ? <p className="v-jo-text">{note.jo}</p> : <p className="v-quiet">아직 묻지 않았어요.</p>}
        <button type="button" className="v-btn is-ghost is-small" disabled={busy} onClick={ask}>{busy ? "조가 찾아보는 중…" : note.jo ? "다시 묻기" : "조에게 묻기"}</button>
        {related.length > 0 && <p className="v-related">같이 나온 말: {related.map((t) => <button type="button" key={t} className="v-chip" onClick={() => onAskRelated(t, note.clip)}>{t} 담기</button>)}</p>}
      </section>
      <section>
        <h4>내 말로 다시 적기</h4>
        <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={L.noteBody} rows={4} placeholder="조의 풀이를 베끼지 말고, 내가 친구에게 설명한다면 어떻게 말할지 적어 보세요." aria-label="내 말로 다시 적기" />
        <p className="v-note-row">
          <button type="button" className="v-btn is-small" disabled={busy || body === note.body} onClick={() => patch({ body, state: note.state === "new" && body.trim() ? "learning" : note.state })}>적어 두기</button>
          <span className="v-seg is-small" role="radiogroup" aria-label="얼마나 아는지">{NOTE_STATES.map((s) => <button type="button" key={s} role="radio" aria-checked={note.state === s} disabled={busy} onClick={() => patch({ state: s })}>{STATE_LABEL[s]}</button>)}</span>
        </p>
      </section>
      {error && <p className="v-error" role="alert">{error}</p>}
      <footer>
        {note.body.trim() && <button type="button" className="v-text" onClick={share} title="내 말로 적은 것만 광장의 노하우 글감으로 옮겨요. 들은 말(스크랩)은 옮기지 않아요.">광장에 노하우로 나누기</button>}
        <span className="v-grow" />
        <button type="button" className="v-text" onClick={async () => { if (window.confirm(`‘${note.term}’ 노트를 지울까요?`)) { await api(`/api/village/notes/${note.id}`, { method: "DELETE" }).catch(() => {}); onDelete(); } }}>지우기</button>
      </footer>
    </div>}
  </li>;
}

export default function Notes() {
  const [notes, setNotes] = useState<Note[] | null>(null); const [locked, setLocked] = useState(0);
  const [error, setError] = useState("");
  const [term, setTerm] = useState(""); const [clip, setClip] = useState(""); const [source, setSource] = useState<NoteSource>("dalgrak");
  const [answer, setAnswer] = useState<JoAnswer | null>(null); const [askError, setAskError] = useState("");
  const [busy, setBusy] = useState<"" | "ask" | "save">("");
  const [filter, setFilter] = useState<NoteState | "all">("all"); const [q, setQ] = useState(""); const [quiz, setQuiz] = useState(false);

  const load = useCallback(async () => { try { const b = await api<{ notes: Note[]; locked: number }>("/api/village/notes"); setNotes(b.notes); setLocked(b.locked); setError(""); } catch (e) { setError(messageOf(e)); } }, []);
  useEffect(() => {
    void load();
    // 대장간 대화의 '노트에 담기'에서 넘어온 말
    const from = new URLSearchParams(window.location.search).get("new");
    const saved = window.localStorage.getItem(CLIP_KEY);
    if (from && saved) { setClip(saved.slice(0, L.noteClip)); if ((NOTE_SOURCES as readonly string[]).includes(from)) setSource(from as NoteSource); window.localStorage.removeItem(CLIP_KEY); window.history.replaceState(null, "", "/village/me"); document.getElementById("note-term")?.focus(); }
  }, [load]);

  async function ask() { setBusy("ask"); setAskError(""); setAnswer(null); try { setAnswer(await api<JoAnswer>("/api/village/notes/ask", { body: { term, clip } })); } catch (e) { setAskError(messageOf(e)); } finally { setBusy(""); } }
  async function save(event?: FormEvent) {
    event?.preventDefault(); setBusy("save"); setError("");
    try {
      const { note } = await api<{ note: Note }>("/api/village/notes", { body: { term, clip, source, jo: answer?.text ?? "", joFrom: answer?.from ?? null, state: answer ? "learning" : "new" } });
      setNotes((list) => [note, ...(list ?? [])]); setTerm(""); setClip(""); setAnswer(null); setAskError("");
    } catch (e) { setError(messageOf(e)); } finally { setBusy(""); }
  }
  const counts = useMemo(() => Object.fromEntries(NOTE_STATES.map((s) => [s, (notes ?? []).filter((n) => n.state === s).length])) as Record<NoteState, number>, [notes]);
  const shown = (notes ?? []).filter((n) => (filter === "all" || n.state === filter) && (!q.trim() || `${n.term} ${n.body} ${n.clip}`.toLowerCase().includes(q.trim().toLowerCase())));

  return <section className="v-notes">
    <header className="v-notes-head">
      <Sprite motion="jo-bob" size={84} label="까치 조" />
      <div><h2>대장장이 노트</h2><p>대화하다, 카톡을 읽다 이해가 안 된 말을 그대로 담아 두세요. 조에게 묻고, 내 말로 다시 적으면 내 것이 돼요. <b>이 노트는 나만 볼 수 있어요.</b></p></div>
    </header>
    <form className="v-card v-form v-capture" onSubmit={save}>
      <div className="v-row">
        <label>모르는 말<input id="note-term" value={term} onChange={(e) => { setTerm(e.target.value); setAnswer(null); }} maxLength={L.noteTerm} required placeholder="예: 풀업 저항, I2C, 딥슬립" autoComplete="off" /></label>
        <label className="is-narrow">어디서 들었나요<select value={source} onChange={(e) => setSource(e.target.value as NoteSource)}>{NOTE_SOURCES.map((s) => <option key={s} value={s}>{SOURCE_LABEL[s]}</option>)}</select></label>
      </div>
      <label>들은 말 그대로 <span className="v-quiet">(붙여 넣어도 돼요)</span><textarea value={clip} onChange={(e) => setClip(e.target.value)} maxLength={L.noteClip} rows={3} placeholder="예: “그 핀은 플로팅이라 풀업 달아야 해요. 내부 풀업 켜도 되고요.”" /><small>다른 사람의 이름이나 연락처는 지우고 붙여 주세요. 봉인해서 나만 열 수 있게 보관해요.</small></label>
      {answer && <div className="v-jo is-answer"><h4><Sprite motion="jo-bob" size={36} />조의 풀이<small>{answer.from === "book" ? "달그락의 낱말 풀이에서" : "AI가 풀어 준 말이라 틀릴 수 있어요"}</small></h4><p className="v-jo-text">{answer.text}</p>
        {answer.related.length > 0 && <p className="v-related">들은 말 속에 같이 나온 말: {answer.related.join(", ")} <span className="v-quiet">(이 노트를 담은 뒤 하나씩 물어보세요)</span></p>}</div>}
      {askError && <p className="v-note" role="status">{askError}</p>}
      {error && <p className="v-error" role="alert">{error}</p>}
      <footer><button type="button" className="v-btn is-ghost" disabled={!term.trim() || busy !== ""} onClick={ask}>{busy === "ask" ? "조가 찾아보는 중…" : "조에게 묻기"}</button><button className="v-btn" disabled={!term.trim() || busy !== ""}>{busy === "save" ? "담는 중…" : answer ? "풀이와 함께 담기" : "일단 담아 두기"}</button></footer>
    </form>
    {notes && notes.length > 0 && <div className="v-filter">
      <div className="v-chips" role="group" aria-label="노트 고르기">
        <button type="button" aria-pressed={filter === "all"} onClick={() => setFilter("all")}>전체 {notes.length}</button>
        {NOTE_STATES.map((s) => <button type="button" key={s} aria-pressed={filter === s} onClick={() => setFilter(s)}>{STATE_LABEL[s]} {counts[s]}</button>)}
      </div>
      <button type="button" className="v-toggle" aria-pressed={quiz} onClick={() => setQuiz((v) => !v)} title="풀이를 가리고, 떠올려 본 뒤 열어 봐요">가리고 떠올려 보기</button>
      <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="노트에서 찾기" aria-label="노트에서 찾기" />
    </div>}
    {locked > 0 && <p className="v-note">열쇠가 바뀌어 지금 열 수 없는 노트가 {locked}개 있어요.</p>}
    {notes === null ? !error && <p className="v-quiet v-loading">노트를 펴는 중이에요…</p>
      : notes.length === 0 ? <p className="v-quiet v-notes-empty">아직 담은 말이 없어요. 오늘 들은 말 중에 고개만 끄덕이고 넘어간 것 하나를 적어 보세요.</p>
      : shown.length === 0 ? <p className="v-quiet v-notes-empty">여기에 맞는 노트가 없어요.</p>
      : <ul className="v-notelist">{shown.map((n) => <NoteCard key={n.id} note={n} quiz={quiz} onChange={(next) => setNotes((list) => (list ?? []).map((x) => x.id === next.id ? next : x))} onDelete={() => setNotes((list) => (list ?? []).filter((x) => x.id !== n.id))} onAskRelated={(t, c) => { setTerm(t); setClip(c); setAnswer(null); window.scrollTo({ top: 0, behavior: "smooth" }); document.getElementById("note-term")?.focus(); }} />)}</ul>}
  </section>;
}
