import BetaForm from "./beta-form";
import IntroVideo from "./intro-video";
import Poke from "./poke";
import { PROFILE } from "./profile";
import Sprite from "./sprite";
import Works from "./works";
import styles from "./hi.module.css";

const TEAM = [
  { img: "hw", name: "전자회로 달그락", does: "부품을 고르고 회로도를 그려요" },
  { img: "me", name: "기구설계 달그락", does: "부품이 들어갈 자리와 케이스를 잡아요" },
  { img: "sw", name: "소프트웨어 달그락", does: "움직이게 할 코드를 짜요" },
  { img: "id", name: "제품 디자인 달그락", does: "매일 보고 싶은 모양으로 다듬어요" }
];

export default function HiView() {
  const { photo, video, poster, instagram, email } = PROFILE;
  return <main className={styles.page}>
    <header className={styles.hero}>
      <p className={styles.brand}>달그락 대장간</p>
      <h1>만들고 싶은 걸 말하면,<br /><mark>나만의 조립 설명서</mark>가 나와요</h1>
      <div className={styles.talk}>
        <div className={styles.chief}><Sprite motion="dalgrak-wave" size={140} label="손을 흔드는 대장 달그락" /><p>만들고 싶은 게 있어요?</p></div>
        <div className={styles.jo}><p>잠깐! 제가 자료 좀 찾아올게요!</p><span className={styles.hop}><Sprite motion="jo-bob" size={132} label="통통 뛰는 까치 조" /></span></div>
      </div>
      <a className={styles.main} href="#beta">베타테스트 참여하고 싶어요</a>
    </header>

    {video && <section className={styles.video}><IntroVideo src={video} poster={poster} /></section>}

    <Works />

    <section>
      <h2>달그락들이 나눠서 도와요</h2>
      <ul className={styles.team}>{TEAM.map((t, i) => <li key={t.img}><span className={styles.think} style={{ animationDelay: `${i * -0.7}s` }} aria-hidden>{["idle", "thinking_1", "thinking_2"].map((f) => <img key={f} src={`/characters/${t.img}/${f}.png`} alt="" width={64} height={64} loading="lazy" />)}</span><p><b>{t.name}</b>{t.does}</p></li>)}</ul>
    </section>

    <section className={styles.maker}>
      <h2>만드는 사람, 다인</h2>
      {photo && <img className={styles.photo} src={photo} alt="메이커 다인" />}
      <p className={styles.role} role="img" aria-label="1dyne, Independent Maker에서 Imagination Manager로"><span>1dyne · </span><span className={styles.swap}><i>Independent Maker</i><b>Imagination Manager</b></span></p>
      <p>같이 사부작거리실래요?</p>
      <div className={styles.contact}>
        <a href={`mailto:${email}`}>메일 보내기</a>
        <a href="/hi/contact">연락처 저장</a>
      </div>
      <p className={styles.email}>{email}</p>
      <Poke instagram={instagram} />
    </section>

    <section id="beta" className={styles.beta}>
      <BetaForm />
    </section>
    <footer className={styles.foot}><a href="/privacy">개인정보 처리방침</a></footer>
  </main>;
}
