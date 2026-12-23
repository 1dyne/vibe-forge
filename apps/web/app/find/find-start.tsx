"use client";
import { useEffect } from "react";
import QuickMaker from "./quick-maker";
import { currentEntry, rememberEntry, track, type Entry } from "./track";
import styles from "./find-start.module.css";

/** /find: 랜딩의 '한 줄 적고 첫 설계도 보기' 칸만 있는 화면 */
export default function FindStart({ findHost, home }: { /** 온보딩 전용 주소로 들어왔는지 */ findHost: boolean; /** 소개 화면 주소 */ home: string }) {
  useEffect(() => {
    const e: Entry = findHost ? "find" : currentEntry("find");
    rememberEntry(e);
    if (e === "find") track("entry_view", { entry: "find", page: "find" });
    track("screen_view", { screen: "find" });
  }, [findHost]);
  return <main className={styles.page}>
    <header><a href={home}><img src="/characters/idle.png" alt="" width={30} height={30} />달그락 대장간</a></header>
    <QuickMaker where="find" title={<>만들고 싶은 거 있어요?<br />설계도부터 보여 줄게요</>} sub={<>한 줄만 적으면, <b>달그락과 조</b>가 바로 설계도를 그려 줘요.</>} />
  </main>;
}
