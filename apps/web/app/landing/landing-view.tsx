"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { MockSolid } from "../mockup-3d";
import { Reveal } from "../intro-kit";
import { rememberEntry, track } from "../find/track";
import { BizInfo } from "../biz-info";
import { FAQ } from "./faq";

const LandingDemo = dynamic(() => import("./landing-demo"), { ssr: false, loading: () => <p className="l-demo-wait">예시를 불러오는 중이에요…</p> });

// dalgrak.app 첫 화면. 달그락이 무엇인지 한 번에 알게 하고, 할 일은 두 가지만 둔다: 대장간 기다리기(메일) / 비슷한 작품 찾아보기(/find).
// 순서: 한 줄 설명과 두 버튼 → 세 걸음 → 받는 것(회로도·3D 조립 예시) → 되는 것/안 되는 것 → 자주 묻는 질문 셋 → 같은 두 버튼 한 번 더.
// '하드웨어'라는 말을 모르는 사람에게 먼저 말을 건다. 검색·AI가 읽을 자세한 글은 public/llms.txt가 맡는다.
// 색과 말풍선은 대장간 안(css/mint.css)과 같다.

// 첫 화면 예시의 3D 완성품. 대장간 안에서 완성품을 그리는 것과 같은 그리개(app/mockup-3d.tsx)를 쓴다. 치수는 mm.
const Mockup3D = dynamic(() => import("../mockup-3d"), { ssr: false, loading: () => <PlantSketch /> });
const PLANT_ALERT: MockSolid[] = [
  { primitive: "cylinder", size: [120, 120, 14], base: [0, 0, 0], color: "#B9714C", role: "feature", label: "화분 받침" },
  { primitive: "cylinder", size: [104, 104, 86], base: [0, 0, 8], color: "#CF8A63", role: "feature", label: "화분" },
  { primitive: "cylinder", size: [94, 94, 4], base: [0, 0, 92], color: "#5A4636", role: "feature", label: "흙" },
  { primitive: "cylinder", size: [5, 5, 78], base: [-14, -8, 94], color: "#4F8F5B", role: "feature", label: "줄기" },
  { primitive: "sphere", size: [46, 22, 9], base: [-34, -8, 150], rotation: [0, -28, 0], color: "#6FB37A", role: "feature", label: "잎" },
  { primitive: "sphere", size: [44, 22, 9], base: [6, -10, 164], rotation: [0, 30, 0], color: "#7CC088", role: "feature", label: "잎" },
  { primitive: "sphere", size: [34, 18, 8], base: [-18, 6, 176], rotation: [20, 0, 40], color: "#8BCB95", role: "feature", label: "새잎" },
  { primitive: "box", size: [16, 2.4, 62], base: [26, 22, 62], color: "#2F5D50", role: "feature", label: "흙 습도 센서" },
  { primitive: "box", size: [44, 20, 34], base: [26, 22, 122], color: "#F4F1EA", role: "shell", label: "케이스" },
  { primitive: "box", size: [34, 10, 24], base: [26, 22, 127], color: "#9DA2DF", role: "internal", label: "보드" },
  { primitive: "sphere", size: [11, 11, 11], base: [36, 33, 139], color: "#7EE0C6", role: "feature", label: "불빛 LED" },
  { primitive: "cylinder", size: [7, 7, 3], base: [14, 32, 140], rotation: [90, 0, 0], color: "#DCB2D2", role: "feature", label: "버튼" }
];

function PlantSketch() {
  return <svg viewBox="0 0 220 110" role="presentation"><path d="M40 78 110 98 180 78 180 50 110 30 40 50Z" fill="#eaf5f2" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /><path d="M40 50 110 70 180 50M110 70v28" fill="none" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /><rect x="66" y="45" width="34" height="14" rx="2" transform="skewY(16) translate(0 -22)" fill="#9DA2DF" stroke="#182321" strokeWidth="1.3" /><circle cx="146" cy="50" r="6" fill="#9DD2C8" stroke="#182321" strokeWidth="1.3" /><path d="M110 30V12" stroke="#182321" strokeWidth="1.6" strokeLinecap="round" /><path d="M110 16c-9-1-13-7-12-13 8 0 12 5 12 13zm0 4c8-1 12-6 11-12-7 0-11 5-11 12z" fill="#9DD2C8" stroke="#182321" strokeWidth="1.3" strokeLinejoin="round" /></svg>;
}

const STEPS: Array<{ title: string; body: string }> = [
  { title: "만들고 싶은 걸 말해요", body: "“화분이 목마르면 알려 줬으면” 정도면 충분해요. 어디에 두고 어떻게 쓸지는 대장 달그락이 물어보며 같이 정해요." },
  { title: "나만의 조립 설명서를 받아요", body: "살 부품과 예상 비용, 회로도, 3D 완성품 모습이 한 장에 모여요. 부품을 사기 전에 먼저 보고 바꿀 수 있어요." },
  { title: "보면서 직접 만들어요", body: "레고 설명서처럼 한 단계씩 따라 꽂고 조여요. 써 보고 불편한 점은 다음 버전에서 고쳐요." }
];

/** 첫 화면의 예시 장면. 대장간 안의 화면과 같은 모양이고, 말풍선이 차례로 뜬 뒤 설명서가 채워진다 */
function HeroScene() {
  const [webgl, setWebgl] = useState(true);
  const [inside, setInside] = useState(false);
  return <figure className="l-scene" aria-label="예시 화면: 대화로 아이디어를 말하면 옆에 조립 설명서가 채워져요">
    <div className="l-scene-bar"><i /><i /><i /><span>화분 물 알림</span><em className="l-dots"><b style={{ background: "#9DD2C8" }} /><b style={{ background: "#9DA2DF" }} /><b /><b /></em></div>
    <div className="l-scene-body">
      <div className="l-chat" aria-hidden="true">
        <p className="me s1">화분 흙이 마르면 알려 주는 걸 만들고 싶어요</p>
        <p className="dal s2"><img src="/characters/idle.png" alt="" width={30} height={30} /><span>좋아요. 어디에 두고 쓰나요? 알림은 불빛이 좋을까요, 휴대폰이 좋을까요?</span></p>
        <p className="me s3">창가에 두고, 불빛이면 돼요</p>
        <p className="dal s4"><img src="/characters/idle.png" alt="" width={30} height={30} /><span>정리했어요. 옆의 조립 설명서를 보고 골라 주세요.</span></p>
      </div>
      <div className="l-sheet s5">
        <b>조립 설명서</b>
        <div className="l-sheet-3d">{webgl ? <Mockup3D solids={PLANT_ALERT} inside={inside} zoom={1.15} resetKey={0} onFail={() => setWebgl(false)} /> : <PlantSketch />}<small>3D 완성품 모습 · 드래그로 돌려 보세요 {webgl && <button type="button" aria-pressed={inside} onClick={() => setInside(!inside)}>{inside ? "겉 보기" : "속 보기"}</button>}</small></div>
        <ul>
          <li className="r1"><i />보드 1개<em>확인</em></li>
          <li className="r2"><i />흙 습도 센서 1개<em>확인</em></li>
          <li className="r3"><i />LED와 저항<em>확인</em></li>
        </ul>
        <div className="l-sheet-foot"><span>조립 5단계</span><span>전압·핀 검사 통과</span></div>
      </div>
    </div>
    <figcaption>예시 화면</figcaption>
  </figure>;
}

/** 이 화면에서 할 수 있는 두 가지. 단추마다 누르면 무엇이 되는지 한 줄로 적는다 */
function Choices({ go, where }: { go: (where: string) => () => void; where: string }) {
  return <div className="l-cta">
    <a className="l-btn l-btn-main" href="/find/early" onClick={go(`wait-${where}`)}>
      <svg viewBox="0 0 24 24" aria-hidden><path d="M6 10a6 6 0 0 1 12 0v4l2 3H4l2-3zM10 20h4" /></svg>
      <span><b>달그락 대장간 기다리기</b><small>다 지어지면 메일로 가장 먼저 알려 줘요</small></span><i aria-hidden>→</i>
    </a>
    <a className="l-btn" href="/find" onClick={go(`find-${where}`)}>
      <svg viewBox="0 0 24 24" aria-hidden><circle cx="10.5" cy="10.5" r="6.5" /><path d="M15.5 15.5 21 21" /></svg>
      <span><b>비슷한 작품 찾아보기</b><small>내 아이디어, 누가 이미 만들었을까?</small></span><i aria-hidden>→</i>
    </a>
  </div>;
}

export default function LandingView() {
  useEffect(() => { rememberEntry("main"); track("entry_view", { entry: "main", page: "landing" }); }, []);
  const go = (where: string) => () => { rememberEntry("main"); track("landing_cta", { entry: "main", where }); };
  return <main className="intro landing">
    <header className="l-top">
      <a className="l-brand" href="/landing"><img src="/characters/idle.png" alt="" width={30} height={30} />달그락 대장간<em>베타</em></a>
      <nav><a href="/login">로그인</a></nav>
    </header>

    <section className="hero l-hero">
      <div className="l-hero-text">
        <h1>이런 거 어디 안 파나?<br /><mark>없으면, 만들어 볼까요?</mark></h1>
        <p className="l-sub"><b>달그락 대장간은 만들고 싶은 물건을 말하면, 나만의 조립 설명서를 만들어 주는 곳이에요.</b>어떤 부품을 사서, 어디에 꽂고, 어떤 순서로 조립하는지. 전자회로와 코딩이 처음이어도 AI 도깨비들이 처음부터 같이 설계해요.</p>
        <Choices go={go} where="hero" />
      </div>
      <HeroScene />
    </section>

    <section>
      <Reveal><h2>말하고, 받고, 만들어요</h2></Reveal>
      <ol className="l-flow">{STEPS.map((f, i) => <Reveal as="li" key={f.title} delay={i * 70}>
        <span className="l-num">{i + 1}</span><div><b>{f.title}</b><p>{f.body}</p></div>
      </Reveal>)}</ol>
    </section>

    <section>
      <Reveal><h2>이런 설명서를 받아요</h2><p className="lead">“화분 흙이 마르면 불빛으로 알려 주는 것”의 예시예요.</p></Reveal>
      <Reveal><LandingDemo /></Reveal>
    </section>

    <section>
      <Reveal><h2>어떤 걸 만들 수 있나요?</h2></Reveal>
      <div className="l-range">
        <Reveal as="article"><b>만들 수 있어요</b><p>USB나 작은 배터리로 움직이는 물건. 흙이 마르면 켜지는 불빛, 택배가 오면 울리는 알림, 책상 위에서 움직이는 캐릭터처럼 센서·불빛·소리·작은 모터를 쓰는 것들이에요.</p></Reveal>
        <Reveal as="article" delay={70}><b>설계하지 않아요</b><p>220V 콘센트 전기를 직접 다루는 것, 뜨거워지는 장치, 의료 판단이 필요한 것은 안전을 위해 다루지 않아요.</p></Reveal>
      </div>
    </section>

    <section>
      <Reveal><h2>자주 묻는 질문</h2></Reveal>
      <div className="l-faq">{FAQ.map((f) => <details key={f.q}><summary>{f.q}</summary><p>{f.a}</p></details>)}</div>
    </section>

    <section className="l-end">
      <img src="/characters/idle.png" alt="" width={96} height={96} loading="lazy" />
      <h2>만들고 싶은 게 떠올랐나요?</h2>
      <Choices go={go} where="end" />
      <p className="l-foot"><a href="/terms">이용약관</a> · <a href="/privacy">개인정보 처리방침</a></p>
      <BizInfo />
    </section>
  </main>;
}
