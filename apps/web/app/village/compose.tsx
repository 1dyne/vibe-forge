"use client";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { KIND_HINT, KIND_LABEL, KNOWHOW_TOPICS, LIMITS as L, NOT_ALLOWED, POST_KINDS, TEAM_LABEL, TEAM_MODES, TOPIC_LABEL, WORK_LABEL, WORK_STATES, type KnowhowTopic, type PostKind, type TeamMode, type WorkState } from "../../lib/village/types";
import { api, messageOf, shrinkImage, useMe } from "./kit";

export type Draft = { kind?: PostKind; title?: string; body?: string; topic?: KnowhowTopic; wishId?: string; wishText?: string };
type Photo = { id: string; url: string };

// 글 올리기. 갈래마다 묻는 것이 조금 다르다. 올리기 전에 '누구에게 보이는지'와 '올리면 안 되는 것'을 그대로 보여 준다.
export default function Compose({ draft, onClose, onDone }: { draft: Draft; onClose: () => void; onDone: (id: string) => void }) {
  const { me } = useMe();
  const vendor = me.profile?.role === "vendor";
  const dialog = useRef<HTMLDialogElement>(null);
  const [kind, setKind] = useState<PostKind>(draft.kind ?? "work");
  const [title, setTitle] = useState(draft.title ?? "");
  const [body, setBody] = useState(draft.body ?? "");
  const [work, setWork] = useState<WorkState>("making");
  const [topic, setTopic] = useState<KnowhowTopic>(draft.topic ?? "part");
  const [mode, setMode] = useState<TeamMode>("study");
  const [where, setWhere] = useState(""); const [when, setWhen] = useState(""); const [seats, setSeats] = useState(4);
  const [code, setCode] = useState(""); const [link, setLink] = useState(""); const [tags, setTags] = useState("");
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [projects, setProjects] = useState<Array<{ id: string; name: string }>>([]);
  const [projectId, setProjectId] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");

  useEffect(() => { dialog.current?.showModal(); void fetch("/api/projects", { cache: "no-store" }).then((r) => r.ok ? r.json() : { projects: [] }).then((b) => setProjects(((b.projects ?? []) as Array<{ id: string; name: string }>).map((p) => ({ id: p.id, name: p.name })))).catch(() => {}); }, []);

  async function addPhotos(files: FileList | null) {
    if (!files) return; setError("");
    for (const file of [...files].slice(0, L.images - photos.length)) {
      try { const blob = await shrinkImage(file, L.imageBytes); const { id } = await api<{ id: string }>("/api/village/images", { raw: blob }); setPhotos((list) => [...list, { id, url: URL.createObjectURL(blob) }]); }
      catch (e) { setError(messageOf(e)); }
    }
  }
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      const out = await api<{ id: string }>("/api/village/posts", { body: {
        kind, title, body, tags: tags.split(/[,\s#]+/).map((t) => t.trim()).filter(Boolean).slice(0, L.tags), images: photos.map((p) => p.id),
        work: kind === "work" ? work : null, topic: kind === "knowhow" ? topic : null, team: kind === "team" ? { mode, where, when, seats } : null,
        code, link, wishId: draft.wishId ?? null, projectId: projectId || null
      } });
      onDone(out.id);
    } catch (e) { setError(messageOf(e)); setBusy(false); }
  }
  const placeholder: Record<PostKind, string> = {
    work: "무엇을, 왜 만들었나요? 어디서 막혔고 어떻게 풀었나요? 덜 된 상태여도 좋아요.",
    knowhow: "다음 사람이 덜 헤매게 적어 주세요. 예: 왜 이 부품을 골랐는지, 어디서 샀는지, 처음에 무엇을 잘못 알았는지.",
    team: "무엇을 같이 하고 싶은지, 어느 정도 아는 사람을 찾는지 적어 주세요. 연락은 댓글로 주고받아요.",
    part: "어떤 부품이고, 무엇을 만들 때 좋은지, 처음 쓰는 사람이 볼 자료는 어디 있는지 적어 주세요."
  };
  return <dialog ref={dialog} className="v-dialog" onClose={onClose} onCancel={(e) => { if (busy) e.preventDefault(); }}>
    <form onSubmit={submit} className="v-form">
      <header><h2>광장에 글 올리기</h2><button type="button" className="v-text" onClick={onClose} aria-label="닫기">닫기</button></header>
      {draft.wishText && <p className="v-note">이 글은 연등 “{draft.wishText}”에 이어져요.</p>}
      <div className="v-seg" role="radiogroup" aria-label="글 갈래">{POST_KINDS.filter((k) => k !== "part" || vendor).map((k) => <button type="button" key={k} role="radio" aria-checked={kind === k} onClick={() => setKind(k)}>{KIND_LABEL[k]}</button>)}</div>
      <p className="v-quiet">{KIND_HINT[kind]}</p>
      {kind === "work" && <div className="v-seg is-small" role="radiogroup" aria-label="상태">{WORK_STATES.map((w) => <button type="button" key={w} role="radio" aria-checked={work === w} onClick={() => setWork(w)}>{WORK_LABEL[w]}</button>)}</div>}
      {kind === "knowhow" && <div className="v-seg is-small" role="radiogroup" aria-label="주제">{KNOWHOW_TOPICS.map((t) => <button type="button" key={t} role="radio" aria-checked={topic === t} onClick={() => setTopic(t)}>{TOPIC_LABEL[t]}</button>)}</div>}
      {kind === "team" && <>
        <div className="v-seg is-small" role="radiogroup" aria-label="모임 종류">{TEAM_MODES.map((m) => <button type="button" key={m} role="radio" aria-checked={mode === m} onClick={() => setMode(m)}>{TEAM_LABEL[m]}</button>)}</div>
        <div className="v-row">
          <label>어디서<input value={where} onChange={(e) => setWhere(e.target.value)} maxLength={L.teamWhere} placeholder="온라인, 성수동 메이커스페이스" /><small>동네나 장소 이름까지만 적어 주세요.</small></label>
          <label>언제<input value={when} onChange={(e) => setWhen(e.target.value)} maxLength={L.teamWhen} placeholder="매주 토요일 오후" /></label>
          <label className="is-narrow">몇 명<input type="number" min={1} max={L.teamSeats} value={seats} onChange={(e) => setSeats(Number(e.target.value) || 1)} /></label>
        </div>
      </>}
      <label>제목<input value={title} onChange={(e) => setTitle(e.target.value)} maxLength={L.title} required placeholder={kind === "team" ? "예: ESP32 처음 써 보는 사람끼리 같이 공부해요" : kind === "knowhow" ? "예: 로드셀 살 때 HX711 보드를 같이 사야 하는 이유" : "예: 화분 물 알림기, 납땜 전까지 왔어요"} /></label>
      <label>내용<textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={L.body} required rows={7} placeholder={placeholder[kind]} /></label>
      {(kind === "knowhow" || kind === "work") && <label>코드 <span className="v-quiet">(있으면)</span><textarea className="is-code" value={code} onChange={(e) => setCode(e.target.value)} maxLength={L.code} rows={4} spellCheck={false} placeholder="달그락에서 쓴 코드나 설정을 그대로 붙여 넣어요. 와이파이 비밀번호·열쇠는 지우고요." /></label>}
      <div className="v-photos">
        {photos.map((p) => <span key={p.id} className="v-photo"><img src={p.url} alt="" /><button type="button" onClick={() => setPhotos((list) => list.filter((x) => x.id !== p.id))} aria-label="이 사진 빼기">빼기</button></span>)}
        {photos.length < L.images && <label className="v-photo-add">사진 넣기<input type="file" accept="image/*" multiple onChange={(e) => { void addPhotos(e.target.files); e.target.value = ""; }} /><small>{photos.length}/{L.images}</small></label>}
      </div>
      {projects.length > 0 && kind !== "team" && <label>대장간 프로젝트 붙이기 <span className="v-quiet">(고르면)</span>
        <select value={projectId} onChange={(e) => setProjectId(e.target.value)}><option value="">붙이지 않기</option>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>
        <small>붙이면 프로젝트 이름, 한 줄 설명, 지금 단계, 부품 이름만 글에 실려요. 대화·측정값·파일은 실리지 않아요.</small></label>}
      <div className="v-row">
        <label>링크 <span className="v-quiet">(있으면)</span><input value={link} onChange={(e) => setLink(e.target.value)} maxLength={L.link} placeholder="https://" inputMode="url" /></label>
        <label>꼬리표 <span className="v-quiet">(쉼표로)</span><input value={tags} onChange={(e) => setTags(e.target.value)} placeholder="ESP32, 로드셀" /></label>
      </div>
      <p className="v-note">이 글은 달그락 마을에 들어온 사람 누구나 볼 수 있어요. {NOT_ALLOWED}</p>
      {error && <p className="v-error" role="alert">{error}</p>}
      <footer><button type="button" className="v-btn is-ghost" onClick={onClose} disabled={busy}>그만두기</button><button className="v-btn" disabled={busy || !title.trim() || !body.trim()}>{busy ? "올리는 중…" : "올리기"}</button></footer>
    </form>
  </dialog>;
}
