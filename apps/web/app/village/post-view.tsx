"use client";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { LIMITS, type Author, type PublicComment, type PublicPost } from "../../lib/village/types";
import { Empty, Linked, Name, ReportButton, api, messageOf, timeAgo } from "./kit";
import { KindBadge } from "./post-card";

type Loaded = { post: PublicPost; comments: PublicComment[]; joiners: Author[] | null };

export function Comments({ target, targetId, comments, onChange, ideaMode = false }: { target: "post" | "wish"; targetId: string; comments: PublicComment[]; onChange: () => void; ideaMode?: boolean }) {
  const [body, setBody] = useState(""); const [idea, setIdea] = useState(ideaMode); const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await api("/api/village/comments", { body: { target, targetId, body, idea: ideaMode && idea } }); setBody(""); onChange(); }
    catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  }
  return <section className="v-comments" aria-label="댓글">
    <ul>{comments.map((c) => <li key={c.id} className={c.idea ? "is-idea" : undefined}>
      <header>{c.idea && <span className="v-badge is-idea">이렇게 풀어 볼 수 있어요</span>}<Name author={c.author} /><span className="v-quiet">{timeAgo(c.createdAt)}</span></header>
      <p><Linked text={c.body} /></p>
      <footer>{c.mine ? <button type="button" className="v-text" onClick={async () => { if (window.confirm("이 댓글을 지울까요?")) { await api(`/api/village/comments/${c.id}`, { method: "DELETE" }).catch(() => {}); onChange(); } }}>지우기</button> : <ReportButton target="comment" targetId={c.id} onHidden={onChange} />}</footer>
    </li>)}</ul>
    <form onSubmit={submit} className="v-form">
      {ideaMode && <label className="v-check"><input type="checkbox" checked={idea} onChange={(e) => setIdea(e.target.checked)} />풀어 볼 방법으로 적기 <span className="v-quiet">(어떤 부품·구조로 만들 수 있을지)</span></label>}
      <textarea value={body} onChange={(e) => setBody(e.target.value)} maxLength={LIMITS.comment} rows={3} required aria-label="댓글" placeholder={ideaMode && idea ? "예: 컵 받침 밑에 무게 센서를 두면 마신 양을 알 수 있어요. 부품은 로드셀과 HX711, ESP32 정도면 돼요." : "궁금한 것, 해 본 것, 응원을 남겨 주세요."} />
      {error && <p className="v-error" role="alert">{error}</p>}
      <button className="v-btn is-small" disabled={busy || !body.trim()}>{busy ? "남기는 중…" : "남기기"}</button>
    </form>
  </section>;
}

export default function PostView({ id }: { id: string }) {
  const [data, setData] = useState<Loaded | null>(null);
  const [error, setError] = useState(""); const [copied, setCopied] = useState(false);
  const load = useCallback(async () => { try { setData(await api<Loaded>(`/api/village/posts/${id}`)); setError(""); } catch (e) { setError(messageOf(e)); } }, [id]);
  useEffect(() => { void load(); }, [load]);
  async function act(body: Record<string, boolean>) { try { const out = await api<{ post: PublicPost }>(`/api/village/posts/${id}`, { method: "PATCH", body }); setData((d) => d && { ...d, post: out.post }); if ("join" in body) void load(); } catch (e) { setError(messageOf(e)); } }
  if (error && !data) return <Empty motion="dalgrak-squint" title="글을 열지 못했어요"><>{error} <a href="/village">광장으로 돌아가기</a></></Empty>;
  if (!data) return <p className="v-quiet v-loading">글을 가져오는 중이에요…</p>;
  const { post } = data;
  return <article className="v-view">
    <a className="v-crumb" href="/village">← 광장</a>
    <header>
      <KindBadge post={post} />
      <h1>{post.title}</h1>
      <p className="v-byline"><Name author={post.author} /><span className="v-quiet">{timeAgo(post.createdAt)}</span></p>
    </header>
    {post.hidden && <p className="v-note">신고가 쌓여 지금은 나에게만 보여요. 운영자가 확인하고 있어요.</p>}
    {post.wish && <a className="v-wishlink" href={`/village/wish?w=${post.wish.id}`}>이 연등에서 시작했어요 · {post.wish.wish}</a>}
    {post.images.length > 0 && <div className={`v-gallery n${post.images.length}`}>{post.images.map((image) => <a key={image} href={`/api/village/images/${image}`} target="_blank" rel="noopener"><img src={`/api/village/images/${image}`} alt={`${post.title} 사진`} /></a>)}</div>}
    <div className="v-text-body"><Linked text={post.body} /></div>
    {post.team && <section className="v-card v-team">
      <h2>{post.team.mode === "study" ? "같이 공부해요" : "같이 만들어요"}</h2>
      <dl><dt>어디서</dt><dd>{post.team.where || "글에서 정해요"}</dd><dt>언제</dt><dd>{post.team.when || "글에서 정해요"}</dd><dt>인원</dt><dd>{post.joins}/{post.team.seats}명</dd></dl>
      {!post.mine && <button type="button" className={`v-btn${post.joined ? " is-ghost" : ""}`} onClick={() => act({ join: !post.joined })}>{post.joined ? "같이하기 취소" : "같이할게요"}</button>}
      {post.mine && data.joiners && <p className="v-quiet">{data.joiners.length ? <>같이하겠다고 한 사람: {data.joiners.map((j, i) => <span key={j.id}>{i > 0 && ", "}<Name author={j} /></span>)}</> : "아직 손 든 사람이 없어요."}</p>}
      <p className="v-quiet">연락처는 글에 적지 말고, 모일 곳(오픈채팅 링크 등)은 같이하기로 한 뒤 댓글로 주고받아 주세요.</p>
    </section>}
    {post.card && <section className="v-card v-project">
      <h2>대장간 프로젝트 · {post.card.name}</h2>
      {post.card.oneLiner && <p>{post.card.oneLiner}</p>}
      <dl><dt>지금 단계</dt><dd>{post.card.stage}</dd>{post.card.parts.length > 0 && <><dt>쓴 부품</dt><dd><ul className="v-parts">{post.card.parts.map((part) => <li key={part}>{part}</li>)}</ul></dd></>}</dl>
    </section>}
    {post.code && <section className="v-code"><header><b>코드</b><button type="button" className="v-text" onClick={() => { void navigator.clipboard?.writeText(post.code).then(() => { setCopied(true); setTimeout(() => setCopied(false), 1500); }); }}>{copied ? "복사했어요" : "복사"}</button></header><pre tabIndex={0}><code>{post.code}</code></pre></section>}
    {post.link && <p className="v-linkrow">링크 <a href={post.link} target="_blank" rel="noopener noreferrer nofollow">{post.link}</a></p>}
    {post.tags.length > 0 && <p className="v-tags">{post.tags.map((t) => <span key={t}>#{t}</span>)}</p>}
    <div className="v-actions">
      <button type="button" className="v-toggle" aria-pressed={post.liked} onClick={() => act({ like: !post.liked })}>♥ 좋아요 {post.likes}</button>
      <button type="button" className="v-toggle" aria-pressed={post.saved} onClick={() => act({ save: !post.saved })}>{post.saved ? "담아 뒀어요" : "담아 두기"}</button>
      <span className="v-grow" />
      {post.mine ? <button type="button" className="v-text" onClick={async () => { if (window.confirm("이 글을 지울까요? 댓글도 함께 지워져요.")) { await api(`/api/village/posts/${id}`, { method: "DELETE" }).catch(() => {}); window.location.href = "/village"; } }}>글 지우기</button> : <ReportButton target="post" targetId={post.id} onHidden={() => { window.location.href = "/village"; }} />}
    </div>
    {error && <p className="v-error" role="alert">{error}</p>}
    <h2 className="v-sub">댓글 {data.comments.length}</h2>
    <Comments target="post" targetId={post.id} comments={data.comments} onChange={load} />
  </article>;
}
