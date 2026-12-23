"use client";
import { useEffect, useRef, useState } from "react";
import type { FindResult } from "../../lib/find/search";
import { currentEntry, rememberEntry, track, type Entry } from "./track";
import styles from "./find-projects.module.css";

const EXAMPLES = ["화분에 물 주는 걸 자꾸 까먹어", "고양이가 밥을 먹었는지 궁금해", "현관문을 잠갔는지 불안해", "누워서 불 끄고 싶어", "오래 앉아 있어서 허리가 아파"];

// 비슷한 작품 찾아보기: 한 줄을 적으면 다른 사람들이 공개한 작품을 바로 보여 준다. 하는 일은 이것 하나다.
export default function FindProjects({ findHost, home }: { /** 온보딩 전용 주소로 들어왔는지 */ findHost: boolean; /** 소개 화면 주소 */ home: string }) {
  const [entry, setEntry] = useState<Entry>("find");
  const [idea, setIdea] = useState("");
  const [asked, setAsked] = useState("");
  const [result, setResult] = useState<FindResult | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const latest = useRef(0);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    const e: Entry = findHost ? "find" : currentEntry("find");
    rememberEntry(e); setEntry(e);
    if (e === "find") track("entry_view", { entry: "find", page: "find" });
    track("screen_view", { screen: "find" });
  }, [findHost]);
  useEffect(() => { if (result) heading.current?.focus(); }, [result]);

  async function search(text: string, example: boolean) {
    const line = text.trim();
    if (line.length < 2) { setError("두 글자 이상 적어 주세요."); return; }
    const turn = ++latest.current;
    setIdea(text); setBusy(true); setError("");
    track("idea_submit", { length: line.length, example: String(example) });
    try {
      const response = await fetch("/api/find/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idea: line }) });
      const body = await response.json();
      if (turn !== latest.current) return;
      if (!response.ok) { setError(body.error ?? "다시 눌러 주세요."); return; }
      setAsked(line); setResult(body as FindResult);
      track("onboard_done", { entry, matches: (body as FindResult).projects.length });
    } catch {
      if (turn === latest.current) setError("인터넷 연결을 확인하고 다시 눌러 주세요.");
    } finally { if (turn === latest.current) setBusy(false); }
  }

  return (
    <main className={styles.page}>
      <header className={styles.top}><a href={home}><img src="/characters/idle.png" alt="" width={30} height={30} />달그락 대장간</a></header>
      <section className={styles.ask}>
        <h1>내 아이디어, 누가 이미 만들었을까?</h1>
        <p>만들고 싶은 것이나 요즘 귀찮은 일을 적어 보세요. 다른 사람들이 만들어서 공개한 비슷한 작품을 찾아 드려요.</p>
        <form onSubmit={(e) => { e.preventDefault(); void search(idea, false); }}>
          <input aria-label="만들고 싶은 것이나 귀찮은 일" maxLength={300} enterKeyHint="search" placeholder="예: 화분에 물 주는 걸 자꾸 까먹어" value={idea} onChange={(e) => setIdea(e.target.value)} />
          <button type="submit" disabled={busy}>{busy ? "찾는 중…" : "찾아보기"}</button>
        </form>
        {error && <p className={styles.error} role="alert">{error}</p>}
        <div className={styles.examples}><span>이런 것도 눌러 보세요</span>{EXAMPLES.map((t) => <button key={t} type="button" disabled={busy} onClick={() => void search(t, true)}>{t}</button>)}</div>
      </section>

      {result && <section className={styles.results} aria-live="polite">
        {!result.safety.ok ? <>
          <h2 ref={heading} tabIndex={-1}>이건 도와드릴 수 없어요</h2>
          <p>남을 다치게 하거나 몰래 엿보는 물건은 만들지 않아요. 다른 아이디어를 적어 주세요.</p>
        </> : result.projects.length ? <>
          <h2 ref={heading} tabIndex={-1}>비슷한 작품을 {result.projects.length}개 찾았어요</h2>
          <p>“{asked}” · 누르면 만든 사람이 올린 원문으로 가요.</p>
          <div className={styles.grid}>{result.projects.map((p) => (
            <a key={p.id} className={styles.project} href={p.source_url} target="_blank" rel="noopener noreferrer" onClick={() => track("project_open", { id: p.id })}>
              {p.image && <img src={p.image.url} alt={`${p.title_ko} 사진`} loading="lazy" />}
              <div>
                <b>{p.title_ko}</b>
                <p>{p.summary_ko}</p>
                {p.parts.length > 0 && <p className={styles.parts}>쓴 부품: {p.parts.join(", ")}</p>}
                <small>{[p.author, p.source, p.license].filter(Boolean).join(" · ")}</small>
                <span className={styles.open}>만든 방법 보기 ↗</span>
              </div>
            </a>
          ))}</div>
        </> : <>
          <h2 ref={heading} tabIndex={-1}>비슷한 작품을 아직 못 찾았어요</h2>
          <p>“{asked}” · {result.kind === "software" ? "앱이나 웹으로 풀 수 있는 일 같아요. 여기에는 손에 잡히는 물건만 모아 두었어요." : "모아 둔 작품이 아직 많지 않아요. 다른 말로 적어 보거나, 위의 예시를 눌러 보세요."}</p>
        </>}
      </section>}

      {result?.safety.ok && <section className={styles.next}>
        <img src="/characters/idle.png" alt="" width={84} height={84} />
        <h2>{result.projects.length ? "똑같은 거 말고, 내 것을 만들고 싶다면" : "없으면, 만들어 볼까요?"}</h2>
        <p>달그락 대장간은 내 아이디어에 맞춘 부품 목록, 회로도, 조립 설명서를 만들어 주는 곳이에요. 지금 열심히 짓고 있어요.</p>
        <a href="/find/early" onClick={() => track("landing_cta", { entry, where: "find-end" })}>달그락 대장간 기다리기 →</a>
      </section>}
    </main>
  );
}
