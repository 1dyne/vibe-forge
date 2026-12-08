"use client";
import { useEffect } from "react";
import { Reveal, StickyCta } from "../intro-kit";
import { rememberEntry, track } from "../find/track";
import { BizInfo } from "../biz-info";

// 가입하면 받는 시작 한도. 웹 안의 AI(P1)의 시작 한도 값이 바뀌면 여기만 고친다.
const START_CREDIT = "1달러";

const FLOW: Array<{ img: string; color: string; title: string; body: string }> = [
  { img: "/characters/idle.png", color: "#9DD2C8", title: "아이디어를 넣어요", body: "만들고 싶은 것이나 요즘 귀찮은 일을 한 줄로 적어요. 대장 달그락이 몇 가지를 되물어 정해요." },
  { img: "/characters/hw/idle.png", color: "#9DA2DF", title: "조립 설명서를 받아요", body: "달그락들이 보드·센서·전원을 골라 3D 완성품 모습, 조립 순서, 부품 목록과 어림 비용을 한 장에 만들어요. 전압·핀·치수는 서버가 숫자로 검사해요. 보고 ‘이대로 만들게요’ 또는 ‘바꾸고 싶어요’를 골라요." },
  { img: "/characters/me/idle.png", color: "#DCB2D2", title: "부품을 사서 따라 해요", body: "부품 목록대로 사고, 3D 작업대에서 한 단계씩 보며 꽂고 조여요. 펌웨어를 올리는 법과 시리얼 창에 무엇이 떠야 하는지도 알려 줘요." },
  { img: "/characters/sw/idle.png", color: "#AAC8DF", title: "확인하고 완성해요", body: "체크리스트로 하나씩 확인해요. 다 답하면 완성(v1)을 누르고, 그때의 설계가 그대로 보관돼요." },
  { img: "/characters/id/idle.png", color: "#F0DFA7", title: "고칠 것은 v2로", body: "써 보다 불편한 점을 문제로 적어 두면, 다음 버전에서 달그락이 그 기록을 보고 고쳐요." }
];

export default function LandingView() {
  useEffect(() => { rememberEntry("main"); track("entry_view", { entry: "main", page: "landing" }); }, []);
  const start = (where: string) => () => { rememberEntry("main"); track("landing_cta", { entry: "main", where }); };
  return <main className="intro landing">
    <section className="hero l-hero">
      <div className="l-hero-text">
        <p className="l-eyebrow"><img src="/characters/idle.png" alt="" width={34} height={34} />달그락 대장간 <em>베타</em></p>
        <h1>아이디어를 넣으면<br />내 물건의 <mark>조립 설명서</mark>가<br />나와요</h1>
        <p className="l-sub">3D 완성품 모습, 따라 할 조립 순서, 부품 목록과 어림 비용을 한 장에 받아요. 하드웨어를 몰라도 부품을 사서 순서대로 따라 하면 물건이 돼요.</p>
        <div className="l-cta">
          <a className="btn-main" href="/find" onClick={start("hero")}>내 아이디어의 조립 설명서 받아 보기</a>
          <span className="btn-sub">먼저 가입 없이 1분 · 몇 가지를 고르면 닮은 공개 프로젝트를 보여 드리고, 조립 설명서는 가입하면 받아요</span>
          <a className="l-login" href="/login">이미 계정이 있어요 · 로그인</a>
        </div>
      </div>
    </section>

    <section>
      <Reveal><span className="tag">어떻게 진행되나</span><h2>넣고, 받고, 따라 해요</h2></Reveal>
      <div className="l-flow">{FLOW.map((f, i) => <Reveal as="article" key={f.title} delay={(i % 3) * 90}>
        <img src={f.img} alt="" width={64} height={64} /><span className="l-num" style={{ background: f.color }}>{i + 1}</span><b>{f.title}</b><p>{f.body}</p>
      </Reveal>)}</div>
    </section>

    <section>
      <Reveal><span className="tag">누구를 위한 것인가</span><h2>하드웨어는 처음인데,<br />만들고 싶은 게 있는 사람</h2></Reveal>
      <div className="l-two">
        <Reveal kind="left"><div className="l-box yes"><b>이런 분께 맞아요</b><ul>
          <li>회로나 납땜은 몰라도 손에 잡히는 물건을 만들어 보고 싶은 사람</li>
          <li>바이브 코딩으로 앱은 만들어 봤고, 이제 기기도 만들어 보고 싶은 사람</li>
          <li>무엇을 사서 어떤 순서로 해야 하는지가 막막했던 사람</li>
        </ul></div></Reveal>
        <Reveal kind="right"><div className="l-box"><b>지금 다루는 범위</b><ul>
          <li>USB나 작은 배터리로 도는 저전압 기기: 센서, LED, 버저, 작은 모터, 블루투스·와이파이 보드</li>
          <li>220V 콘센트 전기를 직접 다루는 것, 뜨거워지는 장치, 의료 판단이 필요한 것은 설계하지 않아요</li>
          <li>몸에 차는 기기(동작 추적기 등)도 만들 수 있어요. 다만 의료 기기가 아니에요. 진단하거나 치료하는 데 쓰지 않아요</li>
        </ul></div></Reveal>
      </div>
    </section>

    <section>
      <Reveal><span className="tag">솔직하게</span><h2>무엇이 되고,<br />무엇이 아직인가</h2></Reveal>
      <div className="l-two">
        <Reveal kind="left"><div className="l-box yes"><b>지금 되는 것</b><ul>
          <li>아이디어 한 줄에서 3D 완성품 모습, 회로, 조립 순서, 부품 목록과 어림 비용까지 한 장으로 나와요.</li>
          <li>전압·핀·치수, 조립 순서와 고정 방법은 서버가 숫자로 검사해요.</li>
          <li>만든 뒤 확인(체크리스트), 완성(v1) 기록, 고칠 것을 v2로 넘기는 흐름이 있어요.</li>
        </ul></div></Reveal>
        <Reveal kind="right"><div className="l-box not"><b>아직 아무도 실물로 만들어 보지 않은 것</b><ul>
          <li>이 화면에서 바로 펌웨어 올리기: 만들어 두었지만 실제 보드로는 아직 확인하지 못했어요.</li>
          <li>기판(PCB) 주문, 로봇, 드론: 아직 설계 전이에요.</li>
          <li>공개할 수 있는 실물 완성 예시는 아직 없어요. 설계까지는 나오지만, 실제로 맞는지는 만들어 보며 확인해야 해요.</li>
          <li>설계 검사의 일부 기준값은 출처를 확인하지 못해 ‘확인 필요’로 표시돼요. 실제 모양이 없는 부품은 사각형으로 보여요.</li>
        </ul></div></Reveal>
      </div>
    </section>

    <section>
      <Reveal><span className="tag">어떻게 쓰나</span><h2>세 가지 길이 있어요</h2><p className="lead">처음이라면 웹에서 바로 시작하는 것을 권해요. 나중에 다른 길로 옮겨도 프로젝트는 그대로예요.</p></Reveal>
      <div className="l-ways">
        <Reveal as="article" delay={0}><span className="l-pill">처음이라면</span><b>웹에서 바로</b><p>가입하면 웹 안의 AI가 첫 조립 설명서를 만들고, 이 화면에서 달그락과 대화해요. 처음 {START_CREDIT} 상당의 AI 사용은 달그락이 내요. 첫 설명서와 몇 번의 대화를 해 볼 수 있어요.</p></Reveal>
        <Reveal as="article" delay={90}><b>내 Claude·ChatGPT에 연결</b><p>이미 쓰는 AI 채팅에 달그락을 커넥터로 붙여요. 대화는 내 구독으로 하고, 설계 기록은 달그락에 쌓여요.</p></Reveal>
        <Reveal as="article" delay={180}><b>터미널</b><p>컴퓨터에서 달그락 연결 앱이나 Claude Code 플러그인으로 써요. 명령어 창이 익숙하다면 이 길이 가장 자유로워요.</p></Reveal>
      </div>
    </section>

    <section className="cta">
      <Reveal kind="pop"><img src="/characters/idle.png" alt="" width={96} height={96} /><h2>내 아이디어는<br />어떤 물건이 될까요?</h2>
        <a className="btn-main" href="/find" onClick={start("bottom")}>내 아이디어의 조립 설명서 받아 보기</a><br />
        <span className="btn-sub">가입은 마지막에, 구글 계정으로 해요.</span></Reveal>
      <p className="l-foot"><a href="/login">로그인</a> · <a href="/terms">이용약관</a> · <a href="/privacy">개인정보 처리방침</a></p>
      <BizInfo />
    </section>
    <StickyCta><span>아이디어를 넣으면 조립 설명서가 나와요</span><a className="btn-main" href="/find" onClick={start("sticky")}>조립 설명서 받아 보기</a></StickyCta>
  </main>;
}
