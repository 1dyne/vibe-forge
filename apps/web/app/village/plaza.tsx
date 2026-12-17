"use client";
import { useCallback, useEffect, useState } from "react";
import { KIND_LABEL, MOOD_LABEL, POST_KINDS, type PostKind, type PublicPost, type PublicSeat, type PublicWish } from "../../lib/village/types";
import Compose, { type Draft } from "./compose";
import { Empty, Sprite, api, messageOf } from "./kit";
import PostCard from "./post-card";

// 광장: 만든 것·노하우·같이해요·부품 소식이 한 줄로 흐른다. 옆에는 지금 작업실에 있는 사람과 새로 걸린 연등.
export default function Plaza() {
  const [kind, setKind] = useState<PostKind | "all">("all");
  const [q, setQ] = useState("");
  const [posts, setPosts] = useState<PublicPost[] | null>(null);
  const [seats, setSeats] = useState<PublicSeat[]>([]);
  const [wishes, setWishes] = useState<PublicWish[]>([]);
  const [error, setError] = useState("");
  const [draft, setDraft] = useState<Draft | null>(null);

  const load = useCallback(async () => {
    try {
      const params = new URLSearchParams(); if (kind !== "all") params.set("kind", kind); if (q.trim()) params.set("q", q.trim());
      setPosts((await api<{ posts: PublicPost[] }>(`/api/village/posts?${params}`)).posts); setError("");
    } catch (e) { setError(messageOf(e)); }
  }, [kind, q]);
  useEffect(() => { const timer = setTimeout(() => { void load(); }, q ? 250 : 0); return () => clearTimeout(timer); }, [load, q]);
  useEffect(() => {
    void api<{ seats: PublicSeat[] }>("/api/village/room").then((b) => setSeats(b.seats)).catch(() => {});
    void api<{ wishes: PublicWish[] }>("/api/village/wishes").then((b) => setWishes(b.wishes.filter((w) => w.status === "lit").slice(0, 4))).catch(() => {});
    // 노트나 연등에서 '광장에 나누기'로 넘어온 글감
    const query = new URLSearchParams(window.location.search);
    const saved = window.localStorage.getItem("dalgrak-compose");
    if (query.get("compose") && saved) { try { setDraft(JSON.parse(saved) as Draft); } catch { /* 글감이 깨졌으면 빈 화면으로 */ } window.localStorage.removeItem("dalgrak-compose"); window.history.replaceState(null, "", "/village"); }
    else if (query.get("compose")) { setDraft({}); window.history.replaceState(null, "", "/village"); }
  }, []);

  return <div className="v-plaza">
    <section className="v-col">
      <header className="v-head">
        <div><h1>광장</h1><p>만든 것, 만드는 중인 것, 다음 사람이 덜 헤매게 해 줄 이야기를 올려요.</p></div>
        <button type="button" className="v-btn" onClick={() => setDraft({})}>글 올리기</button>
      </header>
      <div className="v-filter">
        <div className="v-chips" role="group" aria-label="글 갈래">
          <button type="button" aria-pressed={kind === "all"} onClick={() => setKind("all")}>전체</button>
          {POST_KINDS.map((k) => <button type="button" key={k} aria-pressed={kind === k} onClick={() => setKind(k)}>{KIND_LABEL[k]}</button>)}
        </div>
        <input type="search" value={q} onChange={(e) => setQ(e.target.value)} placeholder="부품 이름, 낱말로 찾기" aria-label="광장에서 찾기" />
      </div>
      {error && <p className="v-error" role="alert">{error}</p>}
      {posts === null ? !error && <p className="v-quiet v-loading">글을 가져오는 중이에요…</p>
        : posts.length === 0 ? <Empty title={q || kind !== "all" ? "여기에 맞는 글이 아직 없어요" : "광장이 아직 조용해요"}>{q || kind !== "all" ? "다른 갈래를 보거나, 처음으로 올려 보세요." : "덜 된 것이어도 좋아요. 지금 만들고 있는 것이나, 부품 고르다 알게 된 것을 첫 글로 올려 보세요."}</Empty>
        : <div className="v-feed">{posts.map((p) => <PostCard key={p.id} post={p} />)}</div>}
    </section>
    <aside className="v-side">
      <section className="v-card">
        <h2>지금 작업실</h2>
        {seats.length === 0 ? <p className="v-quiet">아직 아무도 없어요. 먼저 자리를 잡고 작업을 시작해 보세요.</p>
          : <ul className="v-side-seats">{seats.slice(0, 5).map((s) => <li key={s.id}><Sprite motion={s.mood === "rest" ? "dalgrak-sleep" : "dalgrak-idle"} size={34} still /><span><b>{s.author.nickname}</b><small>{s.doing || MOOD_LABEL[s.mood]}</small></span></li>)}</ul>}
        <a className="v-more" href="/village/room">{seats.length > 0 ? `${seats.length}명이 작업 중 · 같이 앉기` : "작업실 가 보기"}</a>
      </section>
      <section className="v-card">
        <h2>새로 걸린 연등</h2>
        {wishes.length === 0 ? <p className="v-quiet">“이런 게 있으면 좋겠다” 싶은 것을 연등으로 걸어 보세요. 만들 줄 몰라도 돼요.</p>
          : <ul className="v-side-wishes">{wishes.map((w) => <li key={w.id}><a href={`/village/wish?w=${w.id}`}>{w.wish}</a><small>나도 필요해요 {w.needs} · 만들어 볼게요 {w.makers.length}</small></li>)}</ul>}
        <a className="v-more" href="/village/wish">연등 보러 가기</a>
      </section>
    </aside>
    {draft && <Compose draft={draft} onClose={() => setDraft(null)} onDone={(id) => { window.location.href = `/village/p/${id}`; }} />}
  </div>;
}
