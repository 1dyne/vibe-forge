"use client";
import { useEffect, useState, type FormEvent } from "react";
import { LIMITS as L, type PublicPost, type PublicWish } from "../../lib/village/types";
import { api, messageOf, useMe } from "./kit";
import Notes from "./notes";
import { ProfileHead } from "./person";
import PostCard from "./post-card";
import { Welcome } from "./shell";

// 내 대장간: 대장장이 노트(나만 봄)가 먼저, 그리고 내가 올린 글·건 연등·담아 둔 글.
type Tab = "notes" | "posts" | "wishes" | "saved";

function EditProfile({ onDone }: { onDone: () => void }) {
  const { me, reload } = useMe(); const p = me.profile!;
  const [nickname, setNickname] = useState(p.nickname); const [bio, setBio] = useState(p.bio); const [interests, setInterests] = useState(p.interests.join(", "));
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await api("/api/village/me", { method: "PUT", body: { nickname, bio, interests: interests.split(/[,#]+/).map((s) => s.trim()).filter(Boolean).slice(0, L.interests) } }); await reload(); onDone(); }
    catch (e) { setError(messageOf(e)); setBusy(false); }
  }
  return <form className="v-card v-form" onSubmit={submit}>
    <label>마을에서 쓸 이름<input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={L.nickname} required /></label>
    <label>한 줄 소개<input value={bio} onChange={(e) => setBio(e.target.value)} maxLength={L.bio} /></label>
    <label>관심 있는 것 <span className="v-quiet">(쉼표로, {L.interests}개까지)</span><input value={interests} onChange={(e) => setInterests(e.target.value)} placeholder="ESP32, 3D 프린팅, 식물" /></label>
    {error && <p className="v-error" role="alert">{error}</p>}
    <footer><button type="button" className="v-btn is-ghost" onClick={onDone} disabled={busy}>그만두기</button><button className="v-btn" disabled={busy || !nickname.trim()}>{busy ? "바꾸는 중…" : "바꾸기"}</button></footer>
  </form>;
}

export default function MyForge() {
  const { me, reload } = useMe();
  const [tab, setTab] = useState<Tab>("notes"); const [editing, setEditing] = useState(false);
  const [posts, setPosts] = useState<PublicPost[] | null>(null); const [saved, setSaved] = useState<PublicPost[] | null>(null); const [wishes, setWishes] = useState<PublicWish[] | null>(null);
  const [error, setError] = useState("");
  const has = Boolean(me.profile);
  useEffect(() => {
    if (!has) return;
    const fail = (e: unknown) => setError(messageOf(e));
    void api<{ posts: PublicPost[] }>("/api/village/posts?owner=me").then((b) => setPosts(b.posts)).catch(fail);
    void api<{ posts: PublicPost[] }>("/api/village/posts?saved=1").then((b) => setSaved(b.posts)).catch(fail);
    void api<{ wishes: PublicWish[] }>("/api/village/wishes?owner=me").then((b) => setWishes(b.wishes)).catch(fail);
  }, [has]);
  const tabs: Array<[Tab, string, number | null]> = [["notes", "대장장이 노트", null], ["posts", "내 글", posts?.length ?? null], ["wishes", "내 연등", wishes?.length ?? null], ["saved", "담아 둔 글", saved?.length ?? null]];
  return <div className="v-col v-me">
    {me.profile ? editing ? <EditProfile onDone={() => setEditing(false)} /> : <ProfileHead profile={me.profile}><p><button type="button" className="v-text" onClick={() => setEditing(true)}>이름·소개 바꾸기</button> <a className="v-text" href="/api/me/export">내 기록 내려받기</a></p></ProfileHead>
      : <Welcome suggested={me.suggestedName} onDone={reload} compact />}
    {me.blocked && <p className="v-note">운영자가 이 계정의 글쓰기를 잠시 막았어요. 노트는 그대로 쓸 수 있어요.</p>}
    {has && <div className="v-tabs" role="tablist">{tabs.map(([id, label, n]) => <button type="button" key={id} role="tab" aria-selected={tab === id} onClick={() => setTab(id)}>{label}{n !== null && <i>{n}</i>}</button>)}</div>}
    {error && <p className="v-error" role="alert">{error}</p>}
    {tab === "notes" && <Notes />}
    {tab === "posts" && (posts?.length ? <div className="v-feed">{posts.map((p) => <PostCard key={p.id} post={p} />)}</div> : <p className="v-quiet v-notes-empty">{posts ? <>아직 올린 글이 없어요. <a href="/village?compose=1">광장에 첫 글 올리기</a></> : "가져오는 중이에요…"}</p>)}
    {tab === "saved" && (saved?.length ? <div className="v-feed">{saved.map((p) => <PostCard key={p.id} post={p} />)}</div> : <p className="v-quiet v-notes-empty">{saved ? "담아 둔 글이 없어요. 광장에서 나중에 다시 볼 글을 ‘담아 두기’ 해 보세요." : "가져오는 중이에요…"}</p>)}
    {tab === "wishes" && (wishes?.length ? <ul className="v-side-wishes is-wide">{wishes.map((w) => <li key={w.id}><a href={`/village/wish?w=${w.id}`}>{w.wish}</a><small>{w.status === "done" ? "이뤄졌어요" : `나도 필요해요 ${w.needs} · 만들어 볼게요 ${w.makers.length} · 방법 ${w.comments}`}</small></li>)}</ul> : <p className="v-quiet v-notes-empty">{wishes ? <>아직 건 연등이 없어요. <a href="/village/wish">연등 걸러 가기</a></> : "가져오는 중이에요…"}</p>)}
  </div>;
}
