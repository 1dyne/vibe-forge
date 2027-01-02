"use client";
import { useEffect, useState } from "react";
import dynamic from "next/dynamic";
import type { MockSolid } from "../mockup-3d";
import { Reveal, StickyCta } from "../intro-kit";
import { rememberEntry, track } from "../find/track";
import { BizInfo } from "../biz-info";
import { FAQ } from "./faq";

const LandingDemo = dynamic(() => import("./landing-demo"), { ssr: false, loading: () => <p className="l-demo-wait">예시를 불러오는 중이에요…</p> });

// dalgrak.app 첫 화면. 읽는 순서가 이야기다:
// 이런 거 어디 안 파나(첫 화면) → 누구나 한 번쯤은 발명가 → 대장간이 생긴 까닭 → 이용 방법 다섯 걸음 → 대장간 식구들
// → 대장장이 노트(준비 중) → 기술과 신뢰 → 자주 묻는 질문 → 마지막 화면.
// '하드웨어'라는 말을 모르는 사람에게 먼저 말을 건다. 검색·AI가 읽을 정의와 범위·요금은 자주 묻는 질문(faq.ts)과 public/llms.txt가 맡는다.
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

const WISHES = [
  "화분이 목마르면 스스로 알려줬으면 좋겠다.",
  "택배가 도착하면 내 책상 위에 작은 불이 켜졌으면 좋겠다.",
  "내가 좋아하는 캐릭터가 책상 위에서 살아 움직였으면 좋겠다.",
  "영화 속 주인공처럼, 팔을 들어 올리면 손목부터 어깨까지 빛이 차오르는 옷을 입어 보고 싶다."
];

const STEPS: Array<{ title: string; body: string[] }> = [
  { title: "만들고 싶은 걸 말해주세요.", body: ["그림도, 설계도도 필요 없습니다.", "어디에 쓰고 싶은지, 어떻게 움직였으면 좋겠는지 이야기하다 보면 막연했던 아이디어가 조금씩 구체적인 모양을 갖춥니다."] },
  { title: "부품을 사기 전에 완성품을 만나보세요.", body: ["3D로 이리저리 돌려보고, 예상 비용도 확인하세요.", "너무 크거나 비싸다면 지금 바꾸면 됩니다. 아직 아무것도 사지 않았으니까요."] },
  { title: "필요한 것만 준비하세요.", body: ["어떤 부품을 몇 개 사야 하는지, 어디에서 구할 수 있는지, 이미 가지고 있는 부품을 다시 쓸 수 있는지 달그락들이 확인합니다."] },
  { title: "한 단계씩, 직접 만들어 보세요.", body: ["어느 선을 어디에 꽂아야 하는지, 나사는 어디에 조여야 하는지, 제대로 작동하면 무엇이 보이는지.", "당신의 물건을 위한 조립 설명서가 준비됩니다."] },
  { title: "써보니까, 또 다른 생각이 떠올랐나요?", body: ["버튼의 위치가 조금 불편할 수도 있고, 생각보다 배터리가 빨리 닳을 수도 있습니다. 아니면 만들다 보니 더 재미있는 기능이 떠올랐을지도 모르죠.", "첫 번째 완성품의 기록을 남기고, 다음 버전을 만들어 보세요. 발명은 그렇게 계속됩니다."] }
];

const TEAM: Array<{ img: string; color: string; name: string; says: string; role: string }> = [
  { img: "/characters/idle.png", color: "#9DD2C8", name: "대장 달그락", says: "잠깐, 그래서 이걸 어디에 쓰고 싶다고요?", role: "당신의 아이디어를 가장 먼저 듣습니다. 필요한 기능을 함께 정리하고, 어떤 달그락들이 힘을 합쳐야 할지 결정합니다." },
  { img: "/characters/hw/idle.png", color: "#9DA2DF", name: "전자회로 달그락", says: "이 부품이면 되겠어요. 전원도 확인해 볼게요.", role: "필요한 부품을 고르고 회로를 설계합니다. 부품들이 서로 잘 맞는지 살피고, 실제로 작동하는 데 필요한 프로그램도 준비합니다." },
  { img: "/characters/me/idle.png", color: "#DCB2D2", name: "기구설계 달그락", says: "잠깐만요. 그 크기에는 배터리가 안 들어가는데요?", role: "부품이 들어갈 자리부터 케이스의 구조, 나사를 조일 위치까지 설계합니다. 손으로 만질 수 있는 물건의 형태를 만듭니다." },
  { img: "/characters/sw/idle.png", color: "#AAC8DF", name: "소프트웨어 달그락", says: "휴대폰에서도 조작할 수 있게 해드릴까요?", role: "당신이 만든 물건과 연결되는 웹사이트나 앱의 설계와 제작을 돕습니다. 멀리서 불을 켜거나, 센서가 기록한 정보를 화면으로 확인할 수도 있습니다." },
  { img: "/characters/id/idle.png", color: "#F0DFA7", name: "제품 디자인 달그락", says: "매일 보는 물건인데, 예뻐야죠.", role: "어떤 모양과 색이 어울릴지, 손에 쥐었을 때 편안할지, 실제로 사용할 때 불편한 점은 없을지 살펴봅니다." },
  { img: "/characters/jo/side.webp", color: "#182321", name: "조수 까치 조", says: "잠시만요! 어디서 비슷한 걸 본 적이 있어요!", role: "대장간 안팎을 부지런히 날아다니며 참고할 만한 프로젝트와 기술 자료를 찾아옵니다. 필요한 내용을 알아보기 쉽게 정리하고, 새로운 정보가 생기면 기록을 업데이트합니다." }
];

const CHECKS = ["부품 간 전압과 연결 호환성", "회로와 핀 연결", "부품의 치수와 배치", "조립 순서와 고정 방법"];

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
        <div className="l-sheet-act"><span className="go">이대로 만들게요</span><span>바꾸고 싶어요</span></div>
      </div>
    </div>
    <figcaption>예시 화면</figcaption>
  </figure>;
}

export default function LandingView() {
  useEffect(() => { rememberEntry("main"); track("entry_view", { entry: "main", page: "landing" }); }, []);
  const start = (where: string) => () => { rememberEntry("main"); track("landing_cta", { entry: "main", where }); };
  return <main className="intro landing">
    <header className="l-top">
      <a className="l-brand" href="/landing"><img src="/characters/idle.png" alt="" width={30} height={30} />달그락 대장간<em>베타</em></a>
      <nav><a className="l-top-ai" href="/download">내 AI로 쓰기</a><a href="/login">로그인</a><a className="l-top-go" href="/find" onClick={start("top")}>시작하기</a></nav>
    </header>

    <section className="hero l-hero">
      <div className="l-hero-text">
        <h1>이런 거 어디 안 파나?<br /><mark>없으면, 만들어 볼까요?</mark></h1>
        <p className="l-sub"><b>머릿속에만 있던 물건을 직접 만들어 보세요.</b>어떤 부품이 필요한지, 얼마가 드는지, 어떻게 조립하는지. 당신의 아이디어를 들은 도깨비들이 설계부터 조립까지 함께합니다.</p>
        <div className="l-cta">
          <a className="btn-main" href="/find" onClick={start("hero")}>내 아이디어로 시작하기 →</a>
          <span className="btn-sub">가입 없이 먼저 둘러볼 수 있어요.</span>
        </div>
      </div>
      <HeroScene />
    </section>

    <section>
      <Reveal><span className="l-eyebrow">누구나 한 번쯤은</span><h2>살면서 한 번쯤은,<br />발명가가 되어 본 적이 있을 거예요.</h2></Reveal>
      <div className="l-wishes">{WISHES.map((w, i) => <Reveal as="article" key={w} delay={i * 80}><p>{w}</p></Reveal>)}</div>
      <Reveal className="l-story">
        <p>누군가는 이미 비슷한 물건을 만들어 팔고 있을지도 모릅니다.</p>
        <p>그런데 크기가 조금 더 작았으면 좋겠고, 색깔도 달랐으면 좋겠고, 기왕이면 이런 기능도 하나 더 있었으면 좋겠어요.</p>
        <p>그렇게 세상에 하나쯤 있었으면 하는 물건이 생깁니다.</p>
        <p><strong>그런데 이걸, 내가 만들 수 있을까요?</strong></p>
      </Reveal>
    </section>

    <section>
      <Reveal><span className="l-eyebrow">달그락 대장간의 탄생</span><h2>아이디어와 완성품 사이에는<br />모르는 것이 너무 많았습니다.</h2></Reveal>
      <Reveal className="l-story">
        <p>만들고 싶은 물건은 분명했습니다. 그런데 무엇을 검색해야 하는지조차 알 수 없었습니다.</p>
        <p>겨우 찾아낸 부품은 종류가 수십 가지였고, 영상을 보고 따라 하려니 같은 부품을 구할 수 없었습니다.</p>
        <p>AI에게 물어보면 그럴듯한 답변이 돌아왔지만, 그걸 믿고 부품을 주문해도 되는지는 또 다른 문제였습니다.</p>
        <p>그러다 문득 이런 생각이 들었습니다.</p>
        <blockquote>레고는 설명서 하나만 있으면 처음 보는 물건도 조립할 수 있는데, 내가 상상한 물건에는 왜 그런 설명서가 없을까?</blockquote>
        <p>그래서 달그락 대장간을 만들었습니다.</p>
        <p><strong>당신이 만들고 싶은 물건에 맞춰, 세상에 하나뿐인 조립 설명서를 만드는 곳입니다.</strong></p>
      </Reveal>
    </section>

    <section>
      <Reveal><span className="l-eyebrow">대장간 이용 방법</span><h2>이제, 대장간에<br />아이디어를 맡겨 보세요.</h2><p className="lead">대장간에 들어서면 도깨비 하나가 당신을 맞이합니다.</p></Reveal>
      <Reveal className="l-greet"><img src="/characters/idle.png" alt="" width={56} height={56} loading="lazy" /><p><b>대장 달그락</b>어서 오세요! 오늘은 뭘 만들어 볼까요?</p></Reveal>
      <ol className="l-flow">{STEPS.map((f, i) => <Reveal as="li" key={f.title} delay={i * 70}>
        <span className="l-num">{String(i + 1).padStart(2, "0")}</span><div><b>{f.title}</b>{f.body.map((line) => <p key={line}>{line}</p>)}</div>
      </Reveal>)}</ol>
    </section>

    <section>
      <Reveal><span className="l-eyebrow">조립 설명서 미리 보기</span><h2>회로도는 그려 드리고,<br />조립은 3D로 함께 따라 합니다.</h2><p className="lead">글로만 된 설명서가 아닙니다. 어디에 무엇을 잇는지 그림으로 보고, 한 단계씩 화면과 똑같이 따라 하면 됩니다. 아래는 “화분 흙이 마르면 불빛으로 알려 주는 것”의 예시입니다.</p></Reveal>
      <Reveal><LandingDemo /></Reveal>
    </section>

    <section>
      <Reveal><span className="l-eyebrow">대장간 식구들</span><h2>당신의 첫 번째 제작팀을<br />소개합니다.</h2><p className="lead">혼자서 전자회로도 배우고, 코딩도 배우고, 3D 설계까지 공부하려면 꽤 오랜 시간이 걸립니다. 달그락 대장간에는 각자의 분야를 맡은 도깨비들이 살고 있습니다.</p></Reveal>
      <div className="l-team">{TEAM.map((t, i) => <Reveal as="article" key={t.name} delay={(i % 3) * 70}>
        <img src={t.img} alt="" width={72} height={72} loading="lazy" /><b><i style={{ background: t.color }} />{t.name}</b><em>“{t.says}”</em><p>{t.role}</p>
      </Reveal>)}</div>
      <Reveal><p className="l-next">그리고 조에게는 요즘 한 가지 일이 더 생겼습니다.</p></Reveal>
    </section>

    <section>
      <Reveal><span className="l-eyebrow">대장장이 노트<i>준비 중</i></span><h2>만들다 보니,<br />어느새 아는 것이 늘었습니다.</h2></Reveal>
      <Reveal className="l-story">
        <p>처음에는 그저 설명서에 나온 대로 선을 꽂았을 뿐입니다. 그런데 몇 번 만들다 보면 궁금해집니다.</p>
        <blockquote>이 작은 부품은 어떻게 거리를 알아내는 걸까?<br />저항은 왜 필요하지?<br />펌웨어랑 소프트웨어는 무슨 차이일까?<br />내가 만든 물건은 어떻게 휴대폰과 대화하는 걸까?</blockquote>
        <p>까치 조가 당신의 제작 과정에서 마주친 용어와 원리를 대장장이 노트에 하나씩 모아 둡니다.</p>
        <p>하드웨어부터 소프트웨어까지, 내가 직접 사용해 본 부품과 기술을 통해 배워보세요.</p>
        <p>처음에는 이름조차 몰랐던 부품이, 다음 아이디어를 떠올리는 재료가 될지도 모릅니다.</p>
      </Reveal>
    </section>

    <section>
      <Reveal><span className="l-eyebrow">기술과 신뢰</span><h2>상상은 자유롭게,<br />설계는 꼼꼼하게.</h2><p className="lead">도깨비들이 아무리 자신 있게 이야기해도, 부품에는 지켜야 할 규격이 있습니다.</p></Reveal>
      <Reveal className="l-check">
        <p>각자의 전문 분야를 가진 AI 에이전트들이 하나의 프로젝트를 함께 설계하고, 별도의 검증 시스템이 설계에 필요한 수치를 확인합니다.</p>
        <ul>{CHECKS.map((c) => <li key={c}>{c}</li>)}</ul>
        <p>근거를 확인하지 못한 정보는 ‘확인 필요’로 표시합니다.</p>
      </Reveal>
      <Reveal><p className="l-next">당신의 시간과 부품값은 소중하니까요.</p></Reveal>
    </section>

    <section>
      <Reveal><span className="l-eyebrow">자주 묻는 질문</span><h2>시작하기 전에<br />궁금한 것들</h2></Reveal>
      <div className="l-faq">{FAQ.map((f, i) => <Reveal as="article" key={f.q} delay={(i % 2) * 90}>
        <h3>{f.q}</h3><p>{f.a}</p>
      </Reveal>)}</div>
    </section>

    <section className="cta">
      <Reveal kind="pop"><img src="/characters/idle.png" alt="" width={96} height={96} loading="lazy" /><h2>그러고 보니,<br />만들고 싶었던 게 하나 있지 않나요?</h2>
        <div className="l-last">
          <p>몇 년 전에 생각만 해보고 잊어버린 물건도, 어젯밤 잠들기 전에 떠오른 엉뚱한 발명품도 좋습니다.</p>
          <p>거창한 발명일 필요도, 세상에 꼭 필요한 물건일 필요도 없습니다.<br /><strong>그냥, 당신이 갖고 싶다는 이유만으로도 충분합니다.</strong></p>
          <p>대장간에 불을 지펴 두었습니다.</p>
        </div>
        <a className="btn-main" href="/find" onClick={start("bottom")}>내 대장간 열기 →</a></Reveal>
      <p className="l-foot"><a href="/login">로그인</a> · <a href="/download">내 AI로 쓰기</a> · <a href="/terms">이용약관</a> · <a href="/privacy">개인정보 처리방침</a></p>
      <BizInfo />
    </section>
    <StickyCta><span>상상한 물건을, 내 손으로.</span><a className="btn-main" href="/find" onClick={start("sticky")}>시작하기</a></StickyCta>
  </main>;
}
