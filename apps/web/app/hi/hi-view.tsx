import BetaForm from "./beta-form";
import IntroVideo from "./intro-video";
import Poke from "./poke";
import { PROFILE } from "./profile";
import Sprite from "./sprite";
import { Assembly } from "./lighter";
import SkyScene from "./sky-scene";
import { Talk, Team } from "./story";
import styles from "./hi.module.css";

export default function HiView() {
  const { photo, video, poster, instagram, email } = PROFILE;
  return <main className={styles.page}>
    <SkyScene />
    <Talk />
    <Team />
    <Assembly />

    <section className={styles.intro}>
      <Sprite motion="dalgrak-wave" size={150} label="손을 흔드는 대장 달그락" />
      <p className={styles.brand}>달그락 대장간</p>
      <h2>만들고 싶은 걸 말하면,<br /><mark>나만의 조립 설명서</mark>가 나와요</h2>
      <p>이제 당신이 떠올린 걸 들려주세요.</p>
      <a className={styles.main} href="#beta">베타테스트 참여하고 싶어요</a>
    </section>

    {video && <section className={styles.video}><IntroVideo src={video} poster={poster} /></section>}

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
