"use client";
import { useEffect } from "react";
import { rememberEntry, track } from "../find/track";
import QuickMaker from "../find/quick-maker";
import { BizInfo } from "../biz-info";
import { FAQ } from "./faq";

// dalgrak.app 첫 화면(현장 QR도 여기로 온다). 달그락을 모르는 사람이 설명을 읽기 전에 먼저 써 보게 한다:
// 만들고 싶은 걸 한 줄 적으면 그 자리에서 첫 설계도(3D 조립·회로도·살 것)가 나온다(app/find/quick-maker.tsx).
// 그 아래는 세 줄 소개 → 대장간 기다리기 → 자주 묻는 질문 셋. 자세한 기능 설명은 두지 않는다(public/llms.txt가 맡는다).

const STEPS = [
  { title: "말하면", body: "“화분이 목마르면 알려 줬으면” 정도면 충분해요." },
  { title: "설계도가 나오고", body: "살 부품, 회로도, 3D 조립 순서를 내 물건에 맞게 정리해 줘요." },
  { title: "보면서 만들어요", body: "레고 설명서처럼 한 단계씩. 전자회로가 처음이어도 괜찮아요." }
];

export default function LandingView() {
  useEffect(() => {
    rememberEntry("main");
    track("entry_view", { entry: "main", page: "landing", from: new URLSearchParams(location.search).get("from") === "qr" ? "qr" : "web" });
  }, []);
  return <main className="intro landing">
    <header className="l-top">
      <a className="l-brand" href="/landing"><img src="/characters/idle.png" alt="" width={30} height={30} />달그락 대장간<em>짓는 중</em></a>
      <nav><a href="/login">로그인</a></nav>
    </header>

    <section className="l-hero">
      <QuickMaker where="landing" title={<>이런 거 어디 안 파나?<br /><mark>없으면, 만들어 볼까요?</mark></>} sub={<>만들고 싶은 걸 한 줄 적으면, <b>달그락과 조</b>가 바로 설계도를 그려 줘요.</>} />
    </section>

    <section>
      <h2>달그락 대장간은요</h2>
      <ol className="l-flow">{STEPS.map((f, i) => <li key={f.title}><span className="l-num">{i + 1}</span><div><b>{f.title}</b><p>{f.body}</p></div></li>)}</ol>
    </section>

    <section className="l-end">
      <h2>지금 열심히 짓고 있어요</h2>
      <a className="l-btn l-btn-main" href="/find/wait" onClick={() => track("landing_cta", { entry: "main", where: "wait-end" })}>
        <svg viewBox="0 0 24 24" aria-hidden><path d="M6 10a6 6 0 0 1 12 0v4l2 3H4l2-3zM10 20h4" /></svg>
        <span><b>달그락 대장간 기다리기</b><small>다 지어지면 메일로 가장 먼저 알려 줘요</small></span><i aria-hidden>→</i>
      </a>
      <div className="l-faq">{FAQ.map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
      <p className="l-foot"><a href="/terms">이용약관</a> · <a href="/privacy">개인정보 처리방침</a></p>
      <BizInfo />
    </section>
  </main>;
}
