"use client";
import { useEffect, useRef, useState } from "react";
import { Reveal, StickyCta } from "../intro-kit";
import { currentEntry, track } from "../find/track";
import { SIGNUP_PENDING_KEY } from "../join/join-form";
import { ideaInSeed, saveIdeaDraft } from "../seed-draft";

export const SEED_KEY = "dalgrak_seed";
type Claimed = { projectId: string; name: string; created: boolean } | null;

const TOWN: Array<{ color: string; title: string; body: string }> = [
  { color: "#9DD2C8", title: "내 대장간", body: "마을에 내 방이 하나 생겨요. 아이디어를 떠올리고 프로젝트를 진행할수록 선반에 초롱이 늘고 방이 넓어져요." },
  { color: "#EDB69A", title: "이웃 구경", body: "다른 사람들이 무엇을 구상하고 있는지 대장간에 놀러 가서 봐요. 마음에 들면 장작을 넣어 응원하고 이웃을 맺어요." },
  { color: "#F0DFA7", title: "소원 등불", body: "“이런 게 있으면 좋겠다”를 등불로 걸어 둬요. 같은 소원을 가진 사람이 모이면 함께 만들 사람을 찾을 수 있어요." },
  { color: "#AAC8DF", title: "연습장", body: "납땜이 처음이라면 3D 작업대에서 먼저 손으로 해 봐요. 실제 부품을 사기 전에 순서를 익혀요." },
  { color: "#DCB2D2", title: "마을 게시판", body: "마을에 새로 생긴 것, 다음에 지을 것을 보고 투표해요. 받은 장작이 많을수록 표가 늘어요." },
  { color: "#B7B3D7", title: "쪽지와 편지함", body: "놀러 온 사람이 남긴 응원이 편지함에 쌓여요. 운영자에게 바라는 것도 여기로 보내요." }
];

export default function WelcomeView() {
  const [claimed, setClaimed] = useState<Claimed>(null);
  const [state, setState] = useState<"checking" | "none" | "done" | "failed">("checking");

  // 가입을 마치고 처음 온 것이면 입구별로 "가입"을 한 번 센다(가입 화면에서 구글 버튼을 누를 때 적어 둔 표시).
  // 온보딩에서 들고 온 아이디어가 있으면 내 첫 프로젝트로 만들고, 그 프로젝트로 바로 간다(거기서 첫 설계가 시작된다).
  // 한 번만: 개발 모드에서 효과가 두 번 돌면 같은 쪽지로 프로젝트를 두 번 만들려 하고 가입도 두 번 센다.
  const once = useRef(false);
  useEffect(() => { if (once.current) return; once.current = true; void (async () => {
    const entry = currentEntry("main");
    try { if (localStorage.getItem(SIGNUP_PENDING_KEY)) { localStorage.removeItem(SIGNUP_PENDING_KEY); track("signup_done", { entry }); } } catch { /* 못 세도 가입은 됐다 */ }
    let seed: string | null = null;
    try { seed = localStorage.getItem(SEED_KEY); } catch { /* 저장소 없이도 된다 */ }
    if (!seed) { setState("none"); return; }
    try {
      const response = await fetch("/api/me/seed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ seed }) });
      if (response.status === 401) { window.location.assign("/login?next=/welcome"); return; }
      const body = await response.json();
      if (!response.ok) throw new Error(body.error);
      setClaimed(body); setState("done");
      try { localStorage.removeItem(SEED_KEY); } catch { /* 다음에 지워진다 */ }
      if (body.created) track("first_project", { entry, kind: String(body.kind ?? "") });
      // 이벤트가 나갈 틈을 조금 준 뒤 그 프로젝트로 간다. 뒤로 가기로 이 화면에 다시 오지 않게 replace.
      // 대장간의 그 프로젝트가 열린다: 아이디어는 이미 대장에게 가 있다.
      setTimeout(() => window.location.replace(`/?p=${encodeURIComponent(body.projectId)}&from=join`), 900);
    } catch {
      // 프로젝트로 옮기지 못했으면 글만이라도 새 아이디어 칸에 채워지게 적어 둔다.
      saveIdeaDraft(ideaInSeed(seed));
      try { localStorage.removeItem(SEED_KEY); } catch { /* 다음에 지워진다 */ }
      setState("failed");
    }
  })(); }, []);

  const startUrl = claimed ? `/?p=${claimed.projectId}&from=join` : state === "failed" ? "/?new=1" : "/";
  const startLabel = claimed ? "내 아이디어로 시작하기" : "달그락 대장간으로 가기";
  if (state === "checking" || state === "done") return <main className="intro">
    <section className="hero" aria-live="polite">
      <img src="/characters/thinking_1.png" alt="" width={120} height={120} />
      <h1 style={{ fontSize: "clamp(26px,5vw,40px)" }}>{state === "done" && claimed ? <>“{claimed.name}”<br />내 첫 프로젝트가 됐어요</> : "잠깐만요"}</h1>
      <p>{state === "done" ? "대장 달그락이 아이디어를 받았어요." : "가입을 확인하고 있어요."}</p>
      {state === "done" && claimed && <a className="btn-main" href={startUrl}>바로 가기</a>}
    </section>
  </main>;
  return <main className="intro">
    <section className="hero">
      <Reveal kind="pop"><img src="/characters/idle.png" alt="" width={120} height={120} /></Reveal>
      <Reveal delay={80}><h1>어서 와요!<br />이제 내 대장간이 생겼어요</h1></Reveal>
      <Reveal delay={200}><p>{state === "failed" ? "아까의 아이디어는 대장간 입력 칸에 적어 뒀어요. 보내기만 누르면 돼요." : "대장 달그락에게 만들고 싶은 것을 들려주면 거기서부터 시작해요."}</p></Reveal>
      <Reveal delay={320}><a className="btn-main" href={startUrl}>{startLabel}</a></Reveal>
      <div className="scroll-hint">대장간을 더 알아봐요 ↓</div>
    </section>

    <section>
      <Reveal><span className="tag">두 곳이 있어요</span><h2>만드는 곳과 모이는 곳</h2></Reveal>
      <div className="needs" style={{ marginTop: 0 }}>
        <Reveal kind="left"><div style={{ background: "#e3f2ee", borderStyle: "solid" }}><b>달그락 대장간 · 만드는 곳</b>달그락들과 대화하며 설계하고, 3D로 미리 보고, 파일을 받아 조립해요. 지금 가입한 곳이에요.</div></Reveal>
        <Reveal kind="right"><div style={{ background: "#fdeee3", borderStyle: "solid" }}><b>달그락 마을 · 준비 중</b>내 대장간을 꾸미고, 다른 사람의 대장간에 놀러 가고, 소원을 거는 곳이에요. 지금 단장하고 있고, 문을 열면 알려 드릴게요.</div></Reveal>
      </div>
    </section>

    <section>
      <Reveal><span className="tag">달그락 마을 · 준비 중</span><h2>곧 이런 걸 할 수 있어요</h2></Reveal>
      <div className="town-grid">{TOWN.map((t, i) => <Reveal as="article" key={t.title} delay={(i % 2) * 110} kind={i % 2 ? "right" : "left"}><b><i style={{ background: t.color }} />{t.title}</b>{t.body}</Reveal>)}</div>
      <Reveal><p style={{ textAlign: "center", marginTop: 26 }}>마을은 지금 준비 중이에요. 문을 열면 알려 드릴게요.</p></Reveal>
    </section>

    <section>
      <Reveal><span className="tag">시작하기 전에</span><h2>이것만 알고 가요</h2></Reveal>
      <div className="needs" style={{ marginTop: 0 }}>
        <Reveal><div><b>웹에서 바로 대화할 수 있어요</b>가입하면 처음 약 28,000원 상당의 AI 사용은 달그락이 내요. 첫 설계와 몇 번의 대화를 해 볼 수 있어요.</div></Reveal>
        <Reveal delay={120}><div><b>내 AI에 연결해도 돼요</b>이미 쓰는 Claude·ChatGPT에 달그락을 커넥터로 붙이거나, 컴퓨터의 연결 앱·Claude Code로 써도 돼요. 이때는 내 구독으로 대화해요.</div></Reveal>
      </div>
    </section>

    <section className="cta"><Reveal kind="pop"><h2>그럼, 만들러 가요</h2><a className="btn-main" href={startUrl}>{startLabel}</a></Reveal></section>
    <StickyCta><span>{claimed ? `“${claimed.name}” 이어 만들기` : "대장 달그락이 기다려요"}</span><a className="btn-main" href={startUrl}>{claimed ? "시작하기" : "대장간으로"}</a></StickyCta>
  </main>;
}
