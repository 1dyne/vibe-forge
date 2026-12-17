"use client";
import { usePathname } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import { LIMITS } from "../../lib/village/types";
import { MeContext, Sprite, api, messageOf, type Me } from "./kit";

// 마을의 틀: 위쪽 띠(넓은 화면)와 아래 탭(좁은 화면), 그리고 처음 온 사람의 이름 정하기.
const TABS = [
  { href: "/village", label: "광장", hint: "만든 것과 노하우" },
  { href: "/village/wish", label: "소원 연등", hint: "이런 게 필요해요" },
  { href: "/village/room", label: "작업실", hint: "각자 작업하는 곳" },
  { href: "/village/me", label: "내 대장간", hint: "대장장이 노트" }
];

export default function Shell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [me, setMe] = useState<Me | null>(null);
  const [error, setError] = useState("");
  const reload = useCallback(async () => { try { setMe(await api<Me>("/api/village/me")); setError(""); } catch (e) { setError(messageOf(e)); } }, []);
  useEffect(() => { void reload(); }, [reload]);
  const active = (href: string) => href === "/village" ? pathname === "/village" || pathname.startsWith("/village/p/") : pathname.startsWith(href);
  const nav = <nav className="v-nav" aria-label="달그락 마을">{TABS.map((t) => <a key={t.href} href={t.href} aria-current={active(t.href) ? "page" : undefined} title={t.hint}>{t.label}</a>)}</nav>;
  return <div className="village">
    <header className="v-top">
      <a className="v-brand" href="/village"><Sprite motion="dalgrak-idle" size={34} still /><span>달그락 마을<em>베타</em></span></a>
      {nav}
      <a className="v-back" href="/">대장간으로</a>
    </header>
    <main className="v-main">
      {error && <p className="v-error" role="alert">{error}</p>}
      {/* 대장장이 노트는 나만 보는 기록이라 마을 이름이 없어도 쓸 수 있다. 그 밖의 곳은 이름을 정한 뒤에 들어간다 */}
      {me === null ? !error && <p className="v-quiet v-loading">마을 문을 여는 중이에요…</p>
        : me.profile || pathname.startsWith("/village/me") ? <MeContext.Provider value={{ me, reload }}>{children}</MeContext.Provider>
        : <Welcome suggested={me.suggestedName} onDone={reload} />}
    </main>
    <div className="v-tabbar">{nav}</div>
  </div>;
}

export function Welcome({ suggested, onDone, compact = false }: { suggested: string; onDone: () => Promise<void>; compact?: boolean }) {
  const [nickname, setNickname] = useState(suggested);
  const [bio, setBio] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { await api("/api/village/me", { method: "PUT", body: { nickname, bio, interests: [] } }); await onDone(); }
    catch (e) { setError(messageOf(e)); } finally { setBusy(false); }
  }
  return <section className={`v-card v-welcome${compact ? " is-compact" : ""}`}>
    {!compact && <div className="v-welcome-art"><Sprite motion="dalgrak-wave" size={150} label="손을 흔드는 달그락" /><Sprite motion="jo-bob" size={110} label="까치 조" /></div>}
    <h1>{compact ? "마을에서 쓸 이름을 정해 주세요" : "달그락 마을에 어서 와요"}</h1>
    {!compact && <p>여기는 잘 만든 것을 자랑하는 곳이라기보다, <b>필요한 것이 있는 사람</b>과 <b>만들어 보고 싶은 사람</b>이 만나는 곳이에요. 덜 된 것도, 막힌 것도, “이런 게 있으면 좋겠다”도 그대로 올려 주세요.</p>}
    <form onSubmit={submit} className="v-form">
      <label>마을에서 쓸 이름<input value={nickname} onChange={(e) => setNickname(e.target.value)} maxLength={LIMITS.nickname} required placeholder="예: 납땜하는 고양이" autoComplete="off" /><small>글과 댓글에 이 이름이 보여요. 실명이 아니어도 돼요. {LIMITS.nickname}자까지.</small></label>
      <label>한 줄 소개 <span className="v-quiet">(나중에 적어도 돼요)</span><input value={bio} onChange={(e) => setBio(e.target.value)} maxLength={LIMITS.bio} placeholder="예: 아두이노는 처음이에요. 화분 물 주는 걸 만들고 있어요" /></label>
      {error && <p className="v-error" role="alert">{error}</p>}
      <button className="v-btn" disabled={busy || !nickname.trim()}>{busy ? "들어가는 중…" : "이 이름으로 들어가기"}</button>
    </form>
  </section>;
}
