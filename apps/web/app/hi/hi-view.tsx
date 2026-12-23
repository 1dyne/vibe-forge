import LiveCharacter from "../live-character";
import BetaForm from "./beta-form";
import IntroVideo from "./intro-video";
import Poke from "./poke";
import { PROFILE } from "./profile";
import SkyLighter from "./sky-lighter";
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
        <div className={styles.chief}><LiveCharacter label="대장 달그락" /><p>만들고 싶은 게 있어요?</p></div>
        <div className={styles.jo}><p>잠깐! 제가 자료 좀 찾아올게요!</p><img src="/characters/jo/side.webp" alt="조수 까치 조" width={104} height={104} /></div>
      </div>
      <a className={styles.main} href="#beta">베타테스트 참여하고 싶어요</a>
    </header>

    {video && <section className={styles.video}><IntroVideo src={video} poster={poster} /></section>}

    <section>
      <h2>요즘은 하늘색을 찍는<br />라이터를 만들고 있어요</h2>
      <p className={styles.lead}>단추를 누를 때마다 하늘색을 하나씩 담아요. 다섯 번 눌러 보세요.</p>
      <SkyLighter />
      <p className={styles.note}>누코드 NU40 보드로 만들어요. 실물로 색 찍기까지 확인했고, 지금은 조립을 마무리하는 중이에요. 담은 하늘을 무드등으로 보내는 게 다음 차례예요.</p>
    </section>

    <section>
      <h2>달그락들이 나눠서 도와요</h2>
      <ul className={styles.team}>{TEAM.map((t) => <li key={t.img}><img src={`/characters/${t.img}/idle.png`} alt="" width={64} height={64} loading="lazy" /><p><b>{t.name}</b>{t.does}</p></li>)}</ul>
    </section>

    <section className={styles.maker}>
      <h2>만드는 사람, 다인</h2>
      {photo && <img className={styles.photo} src={photo} alt="메이커 다인" />}
      <p className={styles.role}><span>Independent Maker</span><span aria-hidden> → </span><b>Imagination Manager</b></p>
      <p>같이 사부작거리실래요?</p>
      <div className={styles.contact}>
        <a href={`mailto:${email}`}>메일 보내기</a>
        <a href="/hi/contact">연락처 저장</a>
      </div>
      <p className={styles.email}>1dyne · {email}</p>
      <Poke instagram={instagram} />
    </section>

    <section id="beta" className={styles.beta}>
      <BetaForm />
    </section>
    <footer className={styles.foot}><a href="/privacy">개인정보 처리방침</a></footer>
  </main>;
}
