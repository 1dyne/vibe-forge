"use client";
import { useState } from "react";
import styles from "../early/early.module.css";

export default function UnsubscribeButton({ query }: { query: string }) {
  const [state, setState] = useState<"ask" | "busy" | "done" | "error">("ask");
  if (state === "done") return <div role="status" className={styles.done}><h1>이제 보내지 않을게요</h1><p>마음이 바뀌면 언제든 다시 신청해 주세요.</p></div>;
  return <>
    <h1>메일을 그만 받을까요?</h1>
    <p>대장간 오픈 알림과 새 소식을 모두 보내지 않아요.</p>
    {state === "error" && <p className={styles.error} role="alert">처리하지 못했어요. 다시 눌러 주세요.</p>}
    <button type="button" style={{ padding: "0 24px" }} disabled={state === "busy"} onClick={async () => {
      setState("busy");
      const ok = await fetch(`/api/find/unsubscribe?${query}`, { method: "POST" }).then((r) => r.ok, () => false);
      setState(ok ? "done" : "error");
    }}>그만 받기</button>
  </>;
}
