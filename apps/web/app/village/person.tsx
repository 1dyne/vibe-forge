"use client";
import { useEffect, useState } from "react";
import type { PublicPost, PublicProfile, PublicWish } from "../../lib/village/types";
import { Empty, Sprite, api, messageOf } from "./kit";
import PostCard from "./post-card";

type Loaded = { profile: PublicProfile; posts: PublicPost[]; wishes: PublicWish[]; mine: boolean };

/** 프로필 머리: 내 대장간과 남의 대장간이 같이 쓴다 */
export function ProfileHead({ profile, children }: { profile: PublicProfile; children?: React.ReactNode }) {
  return <header className="v-profile">
    <Sprite motion="dalgrak-idle" size={96} label={`${profile.nickname}의 달그락`} />
    <div>
      <h1>{profile.nickname}의 대장간{profile.role === "vendor" && <em className="v-vendor">{profile.vendorName ?? "부품사"}</em>}</h1>
      {profile.bio && <p>{profile.bio}</p>}
      {profile.interests.length > 0 && <p className="v-tags">{profile.interests.map((t) => <span key={t}>#{t}</span>)}</p>}
      {children}
    </div>
  </header>;
}

export default function Person({ id }: { id: string }) {
  const [data, setData] = useState<Loaded | null>(null); const [error, setError] = useState("");
  useEffect(() => { void api<Loaded>(`/api/village/people/${id}`).then((b) => { if (b.mine) window.location.replace("/village/me"); else setData(b); }).catch((e) => setError(messageOf(e))); }, [id]);
  if (error) return <Empty motion="dalgrak-squint" title="이 대장간을 찾지 못했어요"><a href="/village">광장으로 돌아가기</a></Empty>;
  if (!data) return <p className="v-quiet v-loading">대장간 문을 여는 중이에요…</p>;
  return <div className="v-col">
    <ProfileHead profile={data.profile} />
    <h2 className="v-sub">올린 글 {data.posts.length}</h2>
    {data.posts.length ? <div className="v-feed">{data.posts.map((p) => <PostCard key={p.id} post={p} />)}</div> : <p className="v-quiet">아직 올린 글이 없어요.</p>}
    {data.wishes.length > 0 && <><h2 className="v-sub">건 연등 {data.wishes.length}</h2><ul className="v-side-wishes is-wide">{data.wishes.map((w) => <li key={w.id}><a href={`/village/wish?w=${w.id}`}>{w.wish}</a><small>{w.status === "done" ? "이뤄졌어요" : `나도 필요해요 ${w.needs}`}</small></li>)}</ul></>}
  </div>;
}
