import "../fonts";
import { validUnsubscribe } from "../../../lib/find/broadcast";
import styles from "../early/early.module.css";
import UnsubscribeButton from "./unsubscribe-button";

export const metadata = { title: "메일 그만 받기 · 달그락 대장간", robots: { index: false } };

// 메일 검사 프로그램이 링크를 미리 열어 보기도 하므로, 여는 것만으로 끊지 않고 한 번 누르게 한다.
export default async function UnsubscribePage({ searchParams }: { searchParams: Promise<{ id?: string; t?: string }> }) {
  const { id, t } = await searchParams;
  const ok = typeof id === "string" && typeof t === "string" && validUnsubscribe(id, t);
  return <main className={styles.page}><section className={styles.card}>
    <img src="/characters/idle.png" alt="" width={100} height={100} />
    {ok ? <UnsubscribeButton query={new URLSearchParams({ id, t }).toString()} /> : <><h1>링크를 확인해 주세요</h1><p>메일에 있는 ‘메일 그만 받기’를 다시 눌러 주세요.</p></>}
  </section></main>;
}
