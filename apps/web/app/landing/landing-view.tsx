"use client";
import { useEffect } from "react";
import { Reveal, StickyCta } from "../intro-kit";
import { rememberEntry, track } from "../find/track";

// 가입하면 받는 시작 한도. 웹 안의 AI(P1)의 시작 한도 값이 바뀌면 여기만 고친다.
const START_CREDIT = "1달러";

// 사만다 재고 저울: 달그락이 실물로 만들어 본 예시. 그림은 모두 달그락 대장간의 실제 화면을 잘라 온 것이다
// (docs/landing-stills/README.md에 어떻게 찍었는지 적어 둠).
const SAM_IDEA = "나사·너트처럼 작고 많은 재고를 하나하나 세기 힘들어요. 통째로 올리면 무게로 개수를 알려 주는 작은 저울을 만들고 싶어요.";

const FLOW: Array<{ img: string; color: string; title: string; body: string }> = [
  { img: "/characters/idle.png", color: "#9DD2C8", title: "아이디어를 넣어요", body: "만들고 싶은 것이나 요즘 귀찮은 일을 한 줄로 적어요. 대장 달그락이 몇 가지를 되물어 정해요." },
  { img: "/characters/hw/idle.png", color: "#9DA2DF", title: "달그락들이 설계해요", body: "보드·센서·전원을 고르고 회로, 부품 목록, 3D 몸체, 조립 순서를 만들어요. 전압·핀·치수는 서버가 숫자로 검사해요." },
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
        <h1>아이디어를 넣으면<br />회로도와 <mark>따라 할 순서</mark>가 나와요</h1>
        <p className="l-sub">하드웨어를 몰라도 괜찮아요. 달그락들이 회로·부품 목록·3D 조립 순서를 설계하고, 나는 부품을 사서 순서대로 따라 하면 물건이 돼요.</p>
        <div className="l-cta">
          <a className="btn-main" href="/find" onClick={start("hero")}>내 아이디어로 해 보기</a>
          <span className="btn-sub">가입 없이 1분 · 내 아이디어와 닮은 공개 프로젝트를 먼저 보여 드려요</span>
          <a className="l-login" href="/login">이미 계정이 있어요 · 로그인</a>
        </div>
      </div>
      <figure className="l-hero-shot" aria-label="실제 예시: 사만다 재고 저울">
        <div className="l-hero-idea"><small>넣은 아이디어</small>“{SAM_IDEA.split(".")[0]}.”</div>
        <div className="l-hero-out">
          <span><i>회로</i><img src="/landing/sam-circuit.webp" alt="달그락이 그린 사만다 저울의 실제 부품 배치도와 연결선" width={420} height={510} /></span>
          <span><i>3D로 따라 하는 조립</i><img src="/landing/sam-assembly.webp" alt="3D 작업대에서 보드를 헤더에 꽂는 조립 단계" width={420} height={318} /><i>확인하고 완성 (v1)</i><img src="/landing/sam-done.webp" alt="v1 완성 표시가 있는 완성 화면" width={415} height={280} /></span>
        </div>
        <figcaption>나온 것 · 회로, 3D 조립 순서, 완성 확인 (실제 달그락 화면)</figcaption>
      </figure>
    </section>

    <section className="l-example">
      <Reveal><span className="tag">실제 예시 · 사만다 재고 저울</span><h2>한 줄에서 완성까지,<br />이렇게 나왔어요</h2>
        <p className="lead">달그락 운영자가 이 흐름으로 직접 만들어 써 본 저울이에요. 아래 그림은 모두 달그락 대장간의 실제 화면이에요.</p></Reveal>
      <ol className="l-steps">
        <Reveal as="li" kind="left"><b><i>1</i>아이디어 한 줄</b>
          <div className="l-quote">“{SAM_IDEA}”</div>
          <p>대장 달그락이 이렇게 정리했어요: 5kg 로드셀로 무게를 재고, 화면은 휴대폰 앱이 대신하고, 블루투스로 이어요.</p></Reveal>
        <Reveal as="li" kind="right"><b><i>2</i>회로</b>
          <figure className="shot"><img src="/landing/sam-circuit.webp" alt="보드 U1, 앰프 HX1, 로드셀 LC1 사이의 연결선과 핀 이름 목록" loading="lazy" width={420} height={510} /><figcaption>보드·앰프·로드셀을 어느 핀끼리 잇는지. 실제 모양이 아직 없는 부품은 사각형으로 보여요.</figcaption></figure></Reveal>
        <Reveal as="li" kind="left"><b><i>3</i>3D로 따라 하는 조립</b>
          <figure className="shot"><img src="/landing/sam-assembly.webp" alt="3D 작업대에서 ATOMS3 Lite 보드를 HX711 헤더에 꽂는 장면" loading="lazy" width={420} height={318} /><figcaption>조립 단계 중 하나: 보드를 헤더에 꽂기. 손대는 곳에 이름표가 붙고, 단계마다 확인할 것이 나와요.</figcaption></figure></Reveal>
        <Reveal as="li" kind="right"><b><i>4</i>확인하고 완성</b>
          <figure className="shot"><img src="/landing/sam-done.webp" alt="v1 완성 표시와 v2 시작 버튼이 있는 완성 화면" loading="lazy" width={415} height={280} /><figcaption>체크리스트에 다 답한 뒤 v1 완성. 설계가 잠기고, 고칠 것은 v2에서 이어 가요.</figcaption></figure></Reveal>
      </ol>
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
        </ul></div></Reveal>
      </div>
    </section>

    <section>
      <Reveal><span className="tag">솔직하게</span><h2>무엇이 되고,<br />무엇이 아직인가</h2></Reveal>
      <div className="l-two">
        <Reveal kind="left"><div className="l-box yes"><b>달그락이 실물로 확인한 것</b><ul>
          <li>사만다 재고 저울 v1: 회로, 3D 출력 몸체, 조립, 펌웨어, 휴대폰 앱 연결까지 실제로 만들어 썼어요.</li>
          <li>만들면서 조립 방법 두 곳(받침대 고정, 순서)은 사람이 고쳐야 했어요. 그 뒤로 조립 순서와 고정 방법을 서버가 검사해요.</li>
          <li>써 보며 찾은 문제(빈 저울의 무게 흔들림 등)는 v2의 할 일로 남아 있어요.</li>
        </ul></div>
          <figure className="shot l-issues"><img src="/landing/sam-issues.webp" alt="사만다 저울 v1에서 발견된 문제 기록: 빈 저울 흔들림, 앱 이동 불편" loading="lazy" width={415} height={340} /><figcaption>사만다 v1에 남은 문제 기록 (실제 화면)</figcaption></figure></Reveal>
        <Reveal kind="right"><div className="l-box not"><b>아직 아무도 실물로 만들어 보지 않은 것</b><ul>
          <li>이 화면에서 바로 펌웨어 올리기: 만들어 두었지만 실제 보드로는 아직 확인하지 못했어요.</li>
          <li>기판(PCB) 주문, 로봇, 드론: 아직 설계 전이에요.</li>
          <li>달그락이 실물로 확인한 완성작은 아직 사만다 저울 하나예요. 다른 아이디어는 설계까지 나오지만, 실제로 맞는지는 만들어 보며 확인해야 해요.</li>
          <li>설계 검사의 일부 기준값은 출처를 확인하지 못해 ‘확인 필요’로 표시돼요. 실제 모양이 없는 부품은 사각형으로 보여요.</li>
        </ul></div></Reveal>
      </div>
    </section>

    <section>
      <Reveal><span className="tag">어떻게 쓰나</span><h2>세 가지 길이 있어요</h2><p className="lead">처음이라면 웹에서 바로 시작하는 것을 권해요. 나중에 다른 길로 옮겨도 프로젝트는 그대로예요.</p></Reveal>
      <div className="l-ways">
        <Reveal as="article" delay={0}><span className="l-pill">처음이라면</span><b>웹에서 바로</b><p>가입하고 이 화면에서 달그락과 대화해요. 처음 {START_CREDIT} 상당의 AI 사용은 달그락이 내요. 첫 설계와 몇 번의 대화를 해 볼 수 있어요.</p></Reveal>
        <Reveal as="article" delay={90}><b>내 Claude·ChatGPT에 연결</b><p>이미 쓰는 AI 채팅에 달그락을 커넥터로 붙여요. 대화는 내 구독으로 하고, 설계 기록은 달그락에 쌓여요.</p></Reveal>
        <Reveal as="article" delay={180}><b>터미널</b><p>컴퓨터에서 달그락 연결 앱이나 Claude Code 플러그인으로 써요. 명령어 창이 익숙하다면 이 길이 가장 자유로워요.</p></Reveal>
      </div>
    </section>

    <section className="cta">
      <Reveal kind="pop"><img src="/characters/idle.png" alt="" width={96} height={96} /><h2>내 아이디어는<br />어떤 회로가 될까요?</h2>
        <a className="btn-main" href="/find" onClick={start("bottom")}>내 아이디어로 해 보기</a><br />
        <span className="btn-sub">가입은 마지막에, 구글 계정으로 해요.</span></Reveal>
      <p className="l-foot"><a href="/login">로그인</a> · <a href="/terms">이용약관</a> · <a href="/privacy">개인정보 처리방침</a></p>
    </section>
    <StickyCta><span>아이디어를 넣으면 회로도와 따라 할 순서가 나와요</span><a className="btn-main" href="/find" onClick={start("sticky")}>내 아이디어로 해 보기</a></StickyCta>
  </main>;
}
