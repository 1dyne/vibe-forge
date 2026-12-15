"use client";
import { useEffect } from "react";
import { Reveal, StickyCta } from "../intro-kit";
import { rememberEntry, track } from "../find/track";
import { BizInfo } from "../biz-info";
import { FAQ, START_CREDIT } from "./faq";

// dalgrak.app 첫 화면. 읽는 순서가 이야기다:
// 하고 싶은 것(첫 화면) → 어디서 막히나 → AI에게 물어 봤지만 흩어진다 → 그래서 하나로 묶었다(한 장) → 믿어도 되나 → 손으로 만드는 순서 → 범위 → 시작 → 자주 묻는 질문.
// 칸 제목은 사람들이 실제로 묻는 말로 쓰고, 바로 아래 첫 문장이 그 답이다(검색·AI가 한 칸만 떼어 읽어도 뜻이 통하게).
// 색과 말풍선은 대장간 안(css/mint.css)과 같다.

const STUCK: Array<{ q: string; body: string; a: string }> = [
  { q: "무슨 부품을 사야 하지?", body: "보드와 센서는 종류가 너무 많습니다.", a: "꼭 필요한 것만 담은 부품 목록과 예상 비용" },
  { q: "이 보드와 센서는 호환되나?", body: "전압과 핀이 맞지 않으면 작동하지 않거나 부품이 상합니다.", a: "전압과 핀을 서버가 숫자로 검사" },
  { q: "회로는 어떻게 연결하지?", body: "영상마다 부품이 달라 그대로 따라 하기 어렵습니다.", a: "내 부품에 맞춘 핀 연결 그림과 조립 순서" },
  { q: "설계는 했는데, 이제 뭘 하지?", body: "케이스, 조립, 프로그램 올리기, 확인까지 남은 일이 많습니다.", a: "케이스 파일, 3D 작업대, 확인 체크리스트" }
];

const TEAM: Array<{ img: string; color: string; name: string; role: string }> = [
  { img: "/characters/idle.png", color: "#9DD2C8", name: "대장", role: "아이디어를 되물어 정리하고 일을 나눕니다" },
  { img: "/characters/hw/idle.png", color: "#9DA2DF", name: "전자회로", role: "보드와 센서를 고르고 회로와 펌웨어를 만듭니다" },
  { img: "/characters/me/idle.png", color: "#DCB2D2", name: "기구설계", role: "부품이 들어갈 자리와 케이스 구조를 잡습니다" },
  { img: "/characters/sw/idle.png", color: "#AAC8DF", name: "소프트웨어", role: "필요한 앱을 만들고 결과를 검사합니다" },
  { img: "/characters/id/idle.png", color: "#F0DFA7", name: "제품 디자인", role: "모양과 사용감, 안전을 살핍니다" }
];

const FLOW: Array<{ title: string; body: string }> = [
  { title: "아이디어 말하기", body: "만들고 싶은 것이나 요즘 불편한 일을 한 줄로 적습니다. 대장 달그락이 몇 가지를 되물어 방향을 정합니다." },
  { title: "설명서 받기", body: "달그락들이 보드·센서·전원을 골라 한 장으로 만듭니다. 살펴본 뒤 ‘이대로 만들게요’와 ‘바꾸고 싶어요’ 중에서 고릅니다." },
  { title: "사서 따라 만들기", body: "목록대로 구매하고, 3D 작업대에서 한 단계씩 따라 조립합니다. 체크리스트로 확인하면 완성(v1)입니다. 써 보며 불편했던 점은 적어 두었다가 v2에서 고칩니다." }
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
    <figcaption>예시 화면</figcaption>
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
        <h1>아이디어를 넣으면<br /><mark>조립 설명서</mark>가 나옵니다</h1>
        <p className="l-sub">불편한 일을 한 줄로 적으면, 달그락 대장간이 무엇을 사서 어떤 순서로 조립하면 되는지 한 장으로 정리해 드립니다. ‘하드웨어’라는 말을 몰라도 됩니다.</p>
        <div className="l-cta">
          <a className="btn-main" href="/find" onClick={start("hero")}>내 아이디어로 시작하기</a>
          <span className="btn-sub">가입 없이 1분. 몇 가지만 고르면 비슷한 공개 프로젝트를 보여 드립니다. 설명서는 가입 후 받을 수 있습니다.</span>
        </div>
      </div>
      <HeroScene />
    </section>

    <section>
      <Reveal><h2>앱으로는 해결되지 않는<br />불편이 있나요?</h2><p className="lead">화면 안에서 끝나지 않는 일이 있습니다. 흙이 말랐는지, 문이 열렸는지, 방 공기가 탁한지처럼 현실을 직접 읽어야 하는 일입니다. 그런 물건은 직접 만들 수 있지만, 막상 시작하면 질문이 꼬리를 뭅니다.</p></Reveal>
      <div className="l-stuck">{STUCK.map((s, i) => <Reveal as="article" key={s.q} delay={i * 90}>
        <b>{s.q}</b><p>{s.body}</p><span>{s.a}</span>
      </Reveal>)}</div>
    </section>

    <section>
      <Reveal><h2>ChatGPT나 Claude에게<br />물어보면 되지 않나요?</h2></Reveal>
      <Reveal className="l-story">
        <p>됩니다. 달그락을 만든 사람도 그렇게 시작했습니다. 불편한 일이 있었는데 화면 안에서 해결되는 일이 아니었고, 하드웨어를 배운 적은 없었습니다. 모르는 것이 생길 때마다 AI 채팅을 오가며 질문하고, 부품 정보를 찾고, 코드를 고치고, 설계를 다시 그렸습니다.</p>
        <p>AI 덕분에 비전공자도 많은 것을 할 수 있게 됐습니다. 다만 답은 대화 여기저기에 흩어지고, 부품이 서로 맞는지와 지난번에 무엇을 정했는지는 결국 사람이 직접 이어 붙여야 했습니다.</p>
        <p>‘아이디어를 넣으면 조립 설명서가 나오면 좋겠다.’</p>
        <p><strong>그래서 이 과정을 하나로 묶었습니다. 그것이 달그락 대장간입니다.</strong></p>
      </Reveal>
    </section>

    <section>
      <Reveal><h2>아이디어를 말하면<br />무엇을 받나요?</h2><p className="lead">조립 설명서 한 장을 받습니다. 대화로 정한 내용이 옆의 문서에 차례로 정리됩니다.</p></Reveal>
      <div className="l-gets">
        <Reveal as="article" delay={0}><svg viewBox="0 0 120 80" role="presentation"><path d="M24 54 60 66 96 54 96 34 60 22 24 34Z" fill="#eaf5f2" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /><path d="M24 34 60 46 96 34M60 46v20" fill="none" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /><circle cx="78" cy="33" r="4" fill="#9DD2C8" stroke="#182321" strokeWidth="1.2" /></svg><b>3D 완성품 모습</b><p>완성하면 어떤 모양인지 돌려 보며 미리 확인합니다.</p></Reveal>
        <Reveal as="article" delay={90}><svg viewBox="0 0 120 80" role="presentation"><rect x="14" y="22" width="38" height="36" rx="4" fill="#9DA2DF" stroke="#182321" strokeWidth="1.6" /><rect x="78" y="14" width="28" height="18" rx="3" fill="#eaf5f2" stroke="#182321" strokeWidth="1.6" /><rect x="78" y="48" width="28" height="18" rx="3" fill="#F0DFA7" stroke="#182321" strokeWidth="1.6" /><path d="M52 32h14v-9h12M52 48h14v9h12" fill="none" stroke="#182321" strokeWidth="1.6" strokeLinejoin="round" /></svg><b>회로와 핀 연결</b><p>어느 선을 어느 핀에 꽂는지 그림으로 보여 드립니다.</p></Reveal>
        <Reveal as="article" delay={180}><svg viewBox="0 0 120 80" role="presentation"><circle cx="24" cy="20" r="8" fill="#9DD2C8" stroke="#182321" strokeWidth="1.6" /><circle cx="24" cy="42" r="8" fill="#fcfefd" stroke="#182321" strokeWidth="1.6" /><circle cx="24" cy="64" r="8" fill="#fcfefd" stroke="#182321" strokeWidth="1.6" /><path d="m20 20 3 3 5-6M42 20h60M42 42h46M42 64h54" fill="none" stroke="#182321" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" /></svg><b>조립 순서</b><p>한 단계에 한 가지만 합니다. 제대로 됐는지 확인할 기준도 함께 적혀 있습니다.</p></Reveal>
        <Reveal as="article" delay={270}><svg viewBox="0 0 120 80" role="presentation"><rect x="22" y="10" width="76" height="60" rx="6" fill="#fcfefd" stroke="#182321" strokeWidth="1.6" /><path d="M34 26h34M34 40h28M34 54h38M82 26h6M82 40h6M82 54h6" stroke="#182321" strokeWidth="1.8" strokeLinecap="round" /><rect x="76" y="48" width="18" height="12" rx="3" fill="#DCB2D2" stroke="#182321" strokeWidth="1.2" /></svg><b>부품 목록과 예상 비용</b><p>무엇을 사야 하고 대략 얼마가 드는지 구매 전에 알 수 있습니다.</p></Reveal>
      </div>
    </section>

    <section>
      <Reveal><h2>AI가 설계한 회로,<br />믿어도 되나요?</h2><p className="lead">AI의 답을 그대로 믿지 않아도 되게 만들었습니다. 숫자는 서버가 검사하고, 설계는 분야별 달그락 다섯이 나눠 맡아 서로 맞는지 확인합니다.</p></Reveal>
      <Reveal className="l-check l-check-top"><b>숫자는 서버가 검사합니다</b><span>전압·핀·치수, 조립 순서와 고정 방법은 AI의 답에 맡기지 않고 서버가 직접 계산해 확인합니다. 출처를 확인하지 못한 기준값은 ‘확인 필요’로 표시합니다.</span></Reveal>
      <div className="l-team">{TEAM.map((t, i) => <Reveal as="article" key={t.name} delay={i * 70}>
        <img src={t.img} alt="" width={72} height={72} loading="lazy" /><b><i style={{ background: t.color }} />{t.name}</b><p>{t.role}</p>
      </Reveal>)}</div>
      <Reveal className="l-jo"><img src="/characters/jo/side.webp" alt="" width={64} height={64} loading="lazy" /><p><b>조수 까치 조</b>재활이나 음향처럼 전문 분야가 걸린 물건은 설계 전에 자료를 찾아 출처와 함께 보여 드립니다.</p></Reveal>
    </section>

    <section>
      <Reveal><h2>실제로는 어떤 순서로<br />만드나요?</h2><p className="lead">말하고, 받고, 따라 만듭니다. 하드웨어는 결국 손으로 만드는 일이어서, 화면은 손이 할 일을 한 단계씩 보여 줍니다.</p></Reveal>
      <ol className="l-flow">{FLOW.map((f, i) => <Reveal as="li" key={f.title} delay={i * 110}>
        <span className="l-num">{i + 1}</span><b>{f.title}</b><p>{f.body}</p>
      </Reveal>)}</ol>
    </section>

    <section>
      <Reveal><h2>어떤 물건까지<br />만들 수 있나요?</h2><p className="lead">USB나 작은 배터리로 작동하는 저전압 기기라면 아이디어 한 줄에서 완성까지 함께합니다.</p></Reveal>
      <div className="l-honest">
        <Reveal as="article" className="yes"><b>설계할 때</b><ul>
          <li>아이디어 한 줄로 3D 모습, 회로와 핀 연결, 조립 순서, 부품 목록과 예상 비용을 받습니다.</li>
          <li>사진이나 스케치, 참고하고 싶은 공개 프로젝트 링크에서 시작할 수 있습니다.</li>
          <li>가진 부품은 빼고 계산합니다. 예산이 빠듯하면 어디에 왜 드는지 항목별로 보여 드립니다.</li>
          <li>전압·핀·치수는 서버가 숫자로 검사합니다.</li>
        </ul></Reveal>
        <Reveal as="article" delay={90}><b>만들 때</b><ul>
          <li>3D 작업대에서 한 단계씩 따라 조립합니다. 단계마다 확인할 기준이 적혀 있습니다.</li>
          <li>케이스는 3D 프린트, 말랑한 주형, 접어 만드는 판, 기성품 통 중에서 고르고, 출력 파일과 전개도를 받습니다.</li>
          <li>펌웨어와 앱 코드도 같은 화면에서 만듭니다. 화면에서 보드로 바로 올리는 기능은 실제 보드 검증을 넓혀 가고 있습니다.</li>
          <li>체크리스트로 확인해 완성(v1)을 기록하고, 불편한 점은 v2에서 고칩니다.</li>
        </ul></Reveal>
        <Reveal as="article" delay={180}><b>다루는 범위</b><ul>
          <li>USB나 작은 배터리로 작동하는 저전압 기기가 중심입니다. 센서, LED, 버저, 작은 모터, 블루투스·와이파이 보드를 다룹니다.</li>
          <li>로봇이나 드론처럼 큰 프로젝트는 어떤 급인지, 예상 비용과 안전을 위해 확인할 것부터 정리해 드립니다. 기판(PCB) 설계는 준비 중입니다.</li>
          <li>몸에 착용하는 기기도 만들 수 있지만 의료 기기는 아닙니다. 진단이나 치료에는 쓰지 않습니다.</li>
          <li>220V 콘센트 전기를 직접 다루는 것, 뜨거워지는 장치, 의료 판단이 필요한 것은 설계하지 않습니다.</li>
        </ul></Reveal>
      </div>
    </section>

    <section>
      <Reveal><h2>어떻게 시작하나요?</h2><p className="lead">처음이라면 웹에서 바로 시작하시길 권합니다. 나중에 다른 방법으로 옮겨도 프로젝트는 그대로 이어집니다.</p></Reveal>
      <div className="l-ways">
        <Reveal as="article" className="first"><span className="l-pill">처음이라면</span><b>웹에서 바로</b><p>가입하면 웹 안의 AI가 첫 설명서를 만들고, 같은 화면에서 달그락과 대화합니다. 처음 {START_CREDIT} 상당의 AI 사용료는 달그락이 부담합니다. 첫 설명서를 받고 몇 차례 대화해 볼 수 있습니다.</p><a className="btn-main" href="/find" onClick={start("ways")}>시작하기</a></Reveal>
        <Reveal as="article" delay={90}><b>내 Claude·ChatGPT에 연결</b><p>새 AI 서비스를 또 구독할 필요 없이, 이미 쓰는 AI 채팅에 달그락을 커넥터로 연결합니다. 대화는 내 구독으로 하고, 설계 기록은 달그락에 쌓입니다.</p></Reveal>
        <Reveal as="article" delay={180}><b>터미널</b><p>달그락 연결 앱이나 Claude Code 플러그인으로 사용합니다. 명령어 창이 익숙한 분께 가장 자유로운 방법입니다.</p></Reveal>
      </div>
    </section>

    <section>
      <Reveal><h2>자주 묻는 질문</h2></Reveal>
      <div className="l-faq">{FAQ.map((f, i) => <Reveal as="article" key={f.q} delay={(i % 2) * 90}>
        <h3>{f.q}</h3><p>{f.a}</p>
      </Reveal>)}</div>
    </section>

    <section className="cta">
      <Reveal kind="pop"><img src="/characters/idle.png" alt="" width={96} height={96} loading="lazy" /><h2>내 아이디어는<br />어떤 물건이 될까요?</h2><p className="lead" style={{ margin: "0 auto 26px" }}>고통받아야 하는 건 부품 불량과 아이디어 피봇뿐.<br />바이브 코딩 다음은 바이브 메이킹입니다.</p>
        <a className="btn-main" href="/find" onClick={start("bottom")}>내 아이디어로 시작하기</a><br />
        <span className="btn-sub">가입은 마지막에, 구글 계정으로 합니다.</span></Reveal>
      <p className="l-foot"><a href="/login">로그인</a> · <a href="/terms">이용약관</a> · <a href="/privacy">개인정보 처리방침</a></p>
      <BizInfo />
    </section>
    <StickyCta><span>아이디어를 넣으면 조립 설명서가 나옵니다</span><a className="btn-main" href="/find" onClick={start("sticky")}>시작하기</a></StickyCta>
  </main>;
}
