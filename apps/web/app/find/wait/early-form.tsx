"use client";
import { useEffect, useState } from "react";
import { track } from "../track";
import Cheer from "./cheer";
import styles from "./early.module.css";

export default function EarlyForm() {
  const [email, setEmail] = useState("");
  const [privacy, setPrivacy] = useState(false);
  const [marketing, setMarketing] = useState(false);
  const [honeypot, setHoneypot] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);
  useEffect(() => { track("screen_view", { screen: "early" }); }, []);

  async function join() {
    setBusy(true); setError("");
    try {
      const response = await fetch("/api/find/waitlist", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, fireId: null, privacyConsent: privacy, marketingConsent: marketing, ref: null, website: honeypot }) });
      if (!response.ok) {
        setError(response.status === 400 ? "이메일 주소를 확인해 주세요." : response.status === 429 ? "신청이 몰리고 있어요. 1분 뒤에 다시 눌러 주세요." : "지금은 신청을 받지 못했어요. 잠시 후 다시 눌러 주세요.");
        return;
      }
      setDone(true);
      track("waitlist_join", { from: "early" });
    } catch {
      setError("인터넷 연결을 확인하고 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <section className={styles.card}>
        <img src="/characters/idle.png" alt="대장 달그락" width={120} height={120} />
        {done ? (
          <div role="status" className={styles.done}>
            <h1>기다려 줘서 고마워요!</h1>
            <p>대장간이 다 지어지면 <b>{email.trim()}</b>로 가장 먼저 알려줄게요!</p>
          </div>
        ) : (
          <>
            <h1>열심히 고치고 있어요!<br />대장간이 다 지어지면<br />가장 먼저 알려줄게요!</h1>
            <p>달그락 대장간은 만들고 싶은 물건을 말하면 부품 목록, 회로도, 조립 설명서를 만들어 주는 곳이에요. <a href="/landing">더 알아보기</a></p>
            <form onSubmit={(e) => { e.preventDefault(); if (privacy && !busy) void join(); }}>
              <label htmlFor="early-email">이메일</label>
              <input id="early-email" className={styles.email} type="email" required maxLength={254} autoComplete="email" inputMode="email" placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
              <input className={styles.trap} tabIndex={-1} autoComplete="off" aria-hidden name="website" value={honeypot} onChange={(e) => setHoneypot(e.target.value)} />
              <label className={styles.check}><input type="checkbox" required checked={privacy} onChange={(e) => setPrivacy(e.target.checked)} /><span><b>[필수]</b> 개인정보 수집·이용 동의</span></label>
              <p className={styles.fine}>수집 항목: 이메일 · 목적: 대장간 오픈 알림 · 보관: 오픈 안내 후 6개월 또는 삭제 요청 시까지. 동의하지 않아도 되지만, 그러면 알림을 보낼 수 없어요. <a href="/privacy" target="_blank">개인정보 처리방침</a></p>
              <label className={styles.check}><input type="checkbox" checked={marketing} onChange={(e) => setMarketing(e.target.checked)} /><span><b>[선택]</b> 오픈 이후 새 소식·이벤트 받기</span></label>
              {error && <p className={styles.error} role="alert">{error}</p>}
              <button type="submit" disabled={busy || !privacy || !email}>{busy ? "신청하는 중…" : "메일 남기고 기다리기"}</button>
            </form>
          </>
        )}
        <Cheer />
        <section className={styles.dain}>
          <h2>‘다인’은 누구인가요?</h2>
          <p>“이대로는 재활 탈출 못하겠다!” 싶어 시작한 첫 프로젝트가 웨어러블 보행 장치였던 바람에, 나에게 필요한 것을 내가 만들기 시작한 메이커.</p>
          <p><b>누구든지 자기의 상상을 꿈꾸며 살 수 있기를!</b></p>
        </section>
      </section>
    </main>
  );
}
