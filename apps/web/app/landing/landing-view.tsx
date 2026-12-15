"use client";
import { useEffect } from "react";
import { Reveal, StickyCta } from "../intro-kit";
import { rememberEntry, track } from "../find/track";
import { BizInfo } from "../biz-info";

// dalgrak.app 첫 화면. 읽는 순서는 설득 순서다:
// 무엇이 나오나(첫 화면) → 어디서 막혔나 → 한 장에 무엇이 담기나 → 누가 만드나 → 어떻게 흘러가나 → 하는 일과 범위 → 시작하는 길.
// 색과 말풍선은 대장간 안(css/mint.css)과 같다. 같은 내용을 두 번 적지 않는다.

// 가입하면 받는 시작 한도. 웹 안의 AI(P1)의 시작 한도 값이 바뀌면 여기만 고친다.
const START_CREDIT = "1달러";

const STUCK: Array<{ q: string; body: string; a: string }> = [
  { q: "무엇을 사야 하나요?", body: "보드와 센서는 종류가 너무 많고, 서로 맞는지도 알기 어려워요.", a: "살 것만 추린 부품 목록과 어림 비용" },
  { q: "어떤 순서로 하나요?", body: "영상마다 부품이 달라서 내 것에는 그대로 따라 할 수 없어요.", a: "내 부품 그대로, 한 단계씩 보는 조립 순서" },
  { q: "맞게 한 건가요?", body: "꽂고 나서도 이대로 전기를 넣어도 되는지 확신이 없어요.", a: "전압·핀·치수 검사와 확인 체크리스트" }
];

const TEAM: Array<{ img: string; color: string; name: string; role: string }> = [
  { img: "/characters/idle.png", color: "#9DD2C8", name: "대장", role: "아이디어를 되물어 정리하고 팀의 일을 나눠요" },
  { img: "/characters/hw/idle.png", color: "#9DA2DF", name: "전자회로", role: "보드와 센서를 고르고 회로와 펌웨어를 만들어요" },
  { img: "/characters/me/idle.png", color: "#DCB2D2", name: "기구설계", role: "부품이 들어갈 자리와 케이스 구조를 잡아요" },
  { img: "/characters/sw/idle.png", color: "#AAC8DF", name: "소프트웨어", role: "필요한 앱을 만들고 완성된 결과를 검사해요" },
  { img: "/characters/id/idle.png", color: "#F0DFA7", name: "제품 디자인", role: "모양과 쓰는 느낌, 안전을 살펴요" }
];

const FLOW: Array<{ title: string; body: string }> = [
  { title: "아이디어를 말해요", body: "만들고 싶은 것이나 요즘 귀찮은 일을 한 줄로 적어요. 대장 달그락이 몇 가지를 되물어 정해요." },
  { title: "설명서를 받아요", body: "달그락들이 보드·센서·전원을 골라 한 장으로 만들어요. 보고 ‘이대로 만들게요’ 또는 ‘바꾸고 싶어요’를 골라요." },
  { title: "사서 따라 만들어요", body: "목록대로 사고, 3D 작업대에서 한 단계씩 보며 꽂고 조여요. 체크리스트로 확인하면 완성(v1)이고, 써 보다 불편한 점은 적어 두면 v2에서 고쳐요." }
];

/** 첫 화면의 예시 장면. 대장간 안의 화면과 같은 모양이고, 말풍선이 차례로 뜬 뒤 설명서가 채워진다 */
function HeroScene() {
  return <figure className="l-scene" aria-label="예시 화면: 대화로 아이디어를 말하면 옆에 조립 설명서가 채워져요">
    <div className="l-scene-bar"><i /><i /><i /><span>화분 물 알림</span><em className="l-dots"><b style={{ background: "#9DD2C8" }} /><b style={{ background: "#9DA2DF" }} /><b /><b /></em></div>
    <div className="l-scene-body">
      <div className="l-chat" aria-hidden="true">
        <p className="me s1">화분 흙이 마르면 알려 주는 걸 만들고 싶어요</p>
        <p className="dal s2"><img src="/characters/idle.png" alt="" width={30} height={30} /><span>좋아요. 어디에 두고 쓰나요? 알림은 불빛이 좋을까요, 휴대폰이 좋을까요?</span></p>
        <p className="me s3">창가에 두고, 불빛이면 돼요</p>
        <p className="dal s4"><img src="/characters/idle.png" alt="" width={30} height={30} /><span>정리했어요. 옆의 조립 설명서를 보고 골라 주세요.</span></p>
      </div>
      <div className="l-sheet s5" aria-hidden="true">
        <b>조립 설명서</b>
        <div className="l-sheet-3d"><svg viewBox="0 0 220 110" role="presentation"><path d="M40 78 110 98 180 78 180 50 110 30 40 50Z" fill="#eaf5f2" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /><path d="M40 50 110 70 180 50M110 70v28" fill="none" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /><rect x="66" y="45" width="34" height="14" rx="2" transform="skewY(16) translate(0 -22)" fill="#9DA2DF" stroke="#182321" strokeWidth="1.3" /><circle cx="146" cy="50" r="6" fill="#9DD2C8" stroke="#182321" strokeWidth="1.3" /><path d="M110 30V12" stroke="#182321" strokeWidth="1.6" strokeLinecap="round" /><path d="M110 16c-9-1-13-7-12-13 8 0 12 5 12 13zm0 4c8-1 12-6 11-12-7 0-11 5-11 12z" fill="#9DD2C8" stroke="#182321" strokeWidth="1.3" strokeLinejoin="round" /></svg><small>3D 완성품 모습</small></div>
        <ul>
          <li className="r1"><i />보드 1개<em>확인</em></li>
          <li className="r2"><i />흙 습도 센서 1개<em>확인</em></li>
          <li className="r3"><i />LED와 저항<em>확인</em></li>
        </ul>
        <div className="l-sheet-foot"><span>조립 5단계</span><span>전압·핀 검사 통과</span></div>
        <div className="l-sheet-act"><span className="go">이대로 만들게요</span><span>바꾸고 싶어요</span></div>
      </div>
    </div>
    <figcaption>예시 화면이에요</figcaption>
  </figure>;
}

export default function LandingView() {
  useEffect(() => { rememberEntry("main"); track("entry_view", { entry: "main", page: "landing" }); }, []);
  const start = (where: string) => () => { rememberEntry("main"); track("landing_cta", { entry: "main", where }); };
  return <main className="intro landing">
    <header className="l-top">
      <a className="l-brand" href="/landing"><img src="/characters/idle.png" alt="" width={30} height={30} />달그락 대장간<em>베타</em></a>
      <nav><a href="/login">로그인</a><a className="l-top-go" href="/find" onClick={start("top")}>시작하기</a></nav>
    </header>

    <section className="hero l-hero">
      <div className="l-hero-text">
        <h1>만들고 싶은 걸 말하면<br /><mark>조립 설명서</mark>가 나와요</h1>
        <p className="l-sub">무엇을 사서 어떤 순서로 꽂아야 하는지, 달그락들이 한 장으로 정리해요. 하드웨어가 처음이어도 부품을 사서 순서대로 따라 하면 물건이 돼요.</p>
        <div className="l-cta">
          <a className="btn-main" href="/find" onClick={start("hero")}>내 아이디어로 시작하기</a>
          <span className="btn-sub">가입 없이 1분. 몇 가지를 고르면 닮은 공개 프로젝트를 보여 드려요. 설명서는 가입하면 받아요.</span>
        </div>
      </div>
      <HeroScene />
    </section>

    <section>
      <Reveal><h2>만들고 싶은 건 있는데,<br />늘 여기서 막혔다면</h2><p className="lead">회로나 납땜을 몰라도 괜찮아요. 앱은 만들어 봤지만 기기는 처음인 사람도요.</p></Reveal>
      <div className="l-stuck">{STUCK.map((s, i) => <Reveal as="article" key={s.q} delay={i * 90}>
        <b>{s.q}</b><p>{s.body}</p><span>{s.a}</span>
      </Reveal>)}</div>
    </section>

    <section>
      <Reveal><h2>한 장에 다 들어 있어요</h2><p className="lead">대화는 이야기만 하고, 정해진 것은 옆의 문서 한 장에 쌓여요.</p></Reveal>
      <div className="l-gets">
        <Reveal as="article" delay={0}><svg viewBox="0 0 120 80" role="presentation"><path d="M24 54 60 66 96 54 96 34 60 22 24 34Z" fill="#eaf5f2" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /><path d="M24 34 60 46 96 34M60 46v20" fill="none" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /><circle cx="78" cy="33" r="4" fill="#9DD2C8" stroke="#182321" strokeWidth="1.2" /></svg><b>3D 완성품 모습</b><p>다 만들면 어떤 모양인지 돌려 보며 먼저 확인해요.</p></Reveal>
        <Reveal as="article" delay={90}><svg viewBox="0 0 120 80" role="presentation"><rect x="14" y="22" width="38" height="36" rx="4" fill="#9DA2DF" stroke="#182321" strokeWidth="1.6" /><rect x="78" y="14" width="28" height="18" rx="3" fill="#eaf5f2" stroke="#182321" strokeWidth="1.6" /><rect x="78" y="48" width="28" height="18" rx="3" fill="#F0DFA7" stroke="#182321" strokeWidth="1.6" /><path d="M52 32h14v-9h12M52 48h14v9h12" fill="none" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /></svg><b>회로와 핀 연결</b><p>어느 선을 어느 핀에 꽂는지 그림으로 보여요.</p></Reveal>
        <Reveal as="article" delay={180}><svg viewBox="0 0 120 80" role="presentation"><circle cx="24" cy="20" r="8" fill="#9DD2C8" stroke="#182321" strokeWidth="1.6" /><circle cx="24" cy="42" r="8" fill="#fcfefd" stroke="#182321" strokeWidth="1.6" /><circle cx="24" cy="64" r="8" fill="#fcfefd" stroke="#182321" strokeWidth="1.6" /><path d="m20 20 3 3 5-6M42 20h60M42 42h46M42 64h54" fill="none" stroke="#182321" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg><b>조립 순서</b><p>한 단계에 한 가지만 해요. 무엇이 보여야 맞는지도 적혀 있어요.</p></Reveal>
        <Reveal as="article" delay={270}><svg viewBox="0 0 120 80" role="presentation"><rect x="22" y="10" width="76" height="60" rx="6" fill="#fcfefd" stroke="#182321" strokeWidth="1.6" /><path d="M34 26h34M34 40h28M34 54h38M82 26h6M82 40h6M82 54h6" stroke="#182321" strokeWidth="1.8" strokeLinecap="round" /><rect x="76" y="48" width="18" height="12" rx="3" fill="#DCB2D2" stroke="#182321" strokeWidth="1.2" /></svg><b>부품 목록과 어림 비용</b><p>살 것과 대략 얼마가 드는지 사기 전에 알아요.</p></Reveal>
      </div>
      <Reveal className="l-check"><b>숫자는 서버가 검사해요</b><span>전압·핀·치수, 조립 순서와 고정 방법은 AI의 말에 맡기지 않고 서버가 숫자로 따져요. 출처를 확인하지 못한 기준값은 ‘확인 필요’로 표시해요.</span></Reveal>
    </section>

    <section>
      <Reveal><h2>달그락들이 나눠서 만들어요</h2><p className="lead">한 AI가 전부 답하지 않아요. 맡은 일이 다른 달그락이 각자 설계하고 서로 맞는지 맞춰 봐요.</p></Reveal>
      <div className="l-team">{TEAM.map((t, i) => <Reveal as="article" key={t.name} delay={i * 70}>
        <img src={t.img} alt="" width={72} height={72} loading="lazy" /><b><i style={{ background: t.color }} />{t.name}</b><p>{t.role}</p>
      </Reveal>)}</div>
      <Reveal className="l-jo"><img src="/characters/jo/side.webp" alt="" width={64} height={64} loading="lazy" /><p><b>조수 까치 조</b>재활이나 음향처럼 전문 분야가 걸린 물건이면, 조가 설계 전에 자료를 찾아 와 출처와 함께 보여 줘요.</p></Reveal>
    </section>

    <section>
      <Reveal><h2>말하고, 받고, 따라 만들어요</h2></Reveal>
      <ol className="l-flow">{FLOW.map((f, i) => <Reveal as="li" key={f.title} delay={i * 110}>
        <span className="l-num">{i + 1}</span><b>{f.title}</b><p>{f.body}</p>
      </Reveal>)}</ol>
    </section>

    <section>
      <Reveal><h2>말 한 줄에서 완성까지,<br />여기까지 해요</h2></Reveal>
      <div className="l-honest">
        <Reveal as="article" className="yes"><b>설계할 때</b><ul>
          <li>아이디어 한 줄에서 3D 모습, 회로와 핀 연결, 조립 순서, 부품 목록과 어림 비용까지 나와요.</li>
          <li>사진이나 스케치, 따라 만들고 싶은 공개 프로젝트 링크를 주면 그것을 출발점으로 삼아요.</li>
          <li>가진 부품은 빼고 계산해요. 예산이 빠듯하면 어디에 왜 드는지 영수증으로 보여 줘요.</li>
          <li>전압·핀·치수는 AI의 말에 맡기지 않고 서버가 숫자로 검사해요.</li>
        </ul></Reveal>
        <Reveal as="article" delay={90}><b>만들 때</b><ul>
          <li>3D 작업대에서 한 단계씩 따라 꽂고 조여요. 단계마다 무엇이 보여야 맞는지 적혀 있어요.</li>
          <li>케이스는 3D 프린트, 말랑한 주형, 접어 만드는 판, 기성품 통 중에서 고르고, 출력 파일과 전개도를 받아요.</li>
          <li>펌웨어와 앱 코드도 같은 화면에서 만들어요. 화면에서 바로 보드에 올리기는 실제 보드 검증을 넓혀가는 중이에요.</li>
          <li>체크리스트로 확인해 완성(v1)을 기록하고, 써 보다 불편한 점은 v2에서 고쳐요.</li>
        </ul></Reveal>
        <Reveal as="article" delay={180}><b>다루는 범위</b><ul>
          <li>USB나 작은 배터리로 도는 저전압 기기가 중심이에요. 센서, LED, 버저, 작은 모터, 블루투스·와이파이 보드예요.</li>
          <li>로봇이나 드론처럼 큰 물건은 어떤 급인지, 대략 얼마가 드는지, 안전을 위해 확인할 것부터 잡아 드려요. 기판(PCB) 설계는 준비하고 있어요.</li>
          <li>몸에 차는 기기는 만들 수 있지만 의료 기기가 아니에요. 진단하거나 치료하는 데 쓰지 않아요.</li>
          <li>220V 콘센트 전기를 직접 다루는 것, 뜨거워지는 장치, 의료 판단이 필요한 것은 설계하지 않아요.</li>
        </ul></Reveal>
      </div>
    </section>

    <section>
      <Reveal><h2>시작하는 길</h2><p className="lead">처음이라면 웹에서 바로 시작하는 것을 권해요. 나중에 다른 길로 옮겨도 프로젝트는 그대로예요.</p></Reveal>
      <div className="l-ways">
        <Reveal as="article" className="first"><span className="l-pill">처음이라면</span><b>웹에서 바로</b><p>가입하면 웹 안의 AI가 첫 설명서를 만들고, 그 화면에서 달그락과 대화해요. 처음 {START_CREDIT} 상당의 AI 사용은 달그락이 내요. 첫 설명서와 몇 번의 대화를 해 볼 수 있어요.</p><a className="btn-main" href="/find" onClick={start("ways")}>시작하기</a></Reveal>
        <Reveal as="article" delay={90}><b>내 Claude·ChatGPT에 연결</b><p>이미 쓰는 AI 채팅에 달그락을 커넥터로 붙여요. 대화는 내 구독으로 하고, 설계 기록은 달그락에 쌓여요.</p></Reveal>
        <Reveal as="article" delay={180}><b>터미널</b><p>컴퓨터에서 달그락 연결 앱이나 Claude Code 플러그인으로 써요. 명령어 창이 익숙하다면 이 길이 가장 자유로워요.</p></Reveal>
      </div>
    </section>

    <section className="cta">
      <Reveal kind="pop"><img src="/characters/idle.png" alt="" width={96} height={96} loading="lazy" /><h2>내 아이디어는<br />어떤 물건이 될까요?</h2>
        <a className="btn-main" href="/find" onClick={start("bottom")}>내 아이디어로 시작하기</a><br />
        <span className="btn-sub">가입은 마지막에, 구글 계정으로 해요.</span></Reveal>
      <p className="l-foot"><a href="/login">로그인</a> · <a href="/terms">이용약관</a> · <a href="/privacy">개인정보 처리방침</a></p>
      <BizInfo />
    </section>
    <StickyCta><span>말하면 조립 설명서가 나와요</span><a className="btn-main" href="/find" onClick={start("sticky")}>시작하기</a></StickyCta>
  </main>;
}
