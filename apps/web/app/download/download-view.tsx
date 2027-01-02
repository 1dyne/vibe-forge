"use client";
import { useEffect, useState } from "react";
import { DOWNLOAD_PATH, HELPER_INSTALL, SETUP_ABOUT, SETUP_FILE_NAME, SETUP_FILE_URL, SETUP_NEEDS, SETUP_RESUME_PATH, SETUP_TITLES, type SetupOs } from "../../lib/helper-setup";
import { OpenFile, OpenFileHelp, PasteLine, PasteLineHelp } from "../setup-parts";
import { CopyLine, detect, isHandheld } from "../terminal-parts";
import styles from "./download.module.css";

export default function DownloadView({ startOs, startHandheld }: { startOs: SetupOs; startHandheld: boolean }) {
  const [os, setOs] = useState<SetupOs>(startOs);
  const [handheld, setHandheld] = useState(startHandheld);
  const [origin, setOrigin] = useState("https://dalgrak.app");
  /** 받기를 눌렀다: 다음 할 일(열기)을 짚어 준다 */
  const [got, setGot] = useState(false);
  const [copied, setCopied] = useState(false);
  // 요즘 아이패드는 맥이라고 알려 와서, 손가락 수는 화면에서만 볼 수 있다
  useEffect(() => { setOs(detect()); setHandheld(isHandheld()); setOrigin(window.location.origin); }, []);

  // 휴대폰에서는 어느 컴퓨터에 설치할지 모른다. 순서는 단추 하나인 윈도우 길로 보인다
  const win = handheld || os === "windows", titles = SETUP_TITLES[win ? "windows" : "mac"];
  const copy = () => { void (navigator.clipboard?.writeText(HELPER_INSTALL.mac) ?? Promise.reject()).then(() => setCopied(true), () => setCopied(false)).finally(() => setGot(true)); };

  return <main className={styles.page}>
    <header className={styles.top}><a href="/landing"><img src="/characters/idle.png" alt="" width={30} height={30} />달그락 대장간</a><a href="/login">로그인</a></header>
    <section className={`${styles.card} setup-wizard`}>
      <div className={styles.hero}>
        <img src="/characters/idle.png" alt="대장 달그락" width={96} height={96} />
        <h1>내 AI로 쓰기</h1>
        <p>{SETUP_ABOUT}</p>
        {handheld ? <div className={styles.phone}>
          <h2>컴퓨터에서 열어 주세요</h2>
          <p>연결 앱은 컴퓨터에만 설치할 수 있어요.</p>
          <CopyLine text={origin + DOWNLOAD_PATH} />
        </div>
          : win ? <a className={styles.go} href={SETUP_FILE_URL} download={SETUP_FILE_NAME} onClick={() => setGot(true)}>설치 파일 받기</a>
          : <button type="button" className={styles.go} onClick={copy}>설치 줄 복사</button>}
        <p className={styles.needs}><b>필요한 것</b> {SETUP_NEEDS}</p>
        {!handheld && <p className="sw-os">{win ? "맥을 쓰고 있나요?" : "윈도우를 쓰고 있나요?"} <button type="button" className="term-link" onClick={() => { setOs(win ? "mac" : "windows"); setGot(false); }}>{win ? "맥 안내 보기" : "윈도우 안내 보기"}</button></p>}
      </div>

      <ol className={styles.steps} aria-label="설치 순서">
        <li className={got ? styles.done : undefined}><h2>{titles.get}</h2>{!handheld && <p>{win ? "위의 단추를 눌러요." : "위의 단추를 누르면 설치할 한 줄이 복사돼요."}</p>}</li>
        <li className={got ? styles.now : undefined}>
          <h2>{titles.run}</h2>
          {got && <p className={styles.next} role="status">{win ? "받고 있어요. 다 받으면 파일을 열어 주세요." : copied ? "복사했어요. 이제 붙여넣어 주세요." : "아래 줄을 복사해 붙여넣어 주세요."}</p>}
          {!handheld && <>
            {win ? <OpenFile /> : <PasteLine copied={copied} />}
            <details className="sw-help"><summary>잘 안 돼요</summary><ul>{win ? <OpenFileHelp /> : <PasteLineHelp />}</ul></details>
          </>}
        </li>
        <li><h2>{titles.login}</h2><p>저절로 열린 달그락 화면에서 로그인하고 <b>허용</b>을 눌러요.</p></li>
        <li><h2>{titles.ai}</h2><p>쓸 AI를 1개 이상 골라 로그인하면 끝나요.</p></li>
      </ol>

      {!handheld && <p className={styles.after}>이미 설치했나요? <a href={SETUP_RESUME_PATH}>달그락 열기</a></p>}
      <p className="sw-safe">비밀번호는 설치 창에 치지 않아요. 로그인은 브라우저에서만 해요.</p>
    </section>
  </main>;
}
