"use client";
import { useState } from "react";
import Sprite from "./sprite";
import styles from "./hi.module.css";

export default function BetaForm() {
  const [idea, setIdea] = useState("");
  const [email, setEmail] = useState("");
  const [consent, setConsent] = useState(false);
  const [trap, setTrap] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [done, setDone] = useState(false);

  async function join() {
    if (busy) return;
    if (!consent) { setError("개인정보 수집·이용에 동의해야 신청할 수 있어요."); return; }
    setBusy(true); setError("");
    try {
      const res = await fetch("/api/hi/beta", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ email, idea, privacyConsent: true, website: trap }) });
      if (res.ok) setDone(true);
      else setError((await res.json().catch(() => null))?.error ?? "지금은 신청을 받지 못했어요. 잠시 후 다시 눌러 주세요.");
    } catch {
      setError("인터넷 연결을 확인하고 다시 눌러 주세요.");
    } finally {
      setBusy(false);
    }
  }

  if (done) return <div role="status" className={styles.done}>
    <Sprite motion="dalgrak-dance" size={132} />
    <h2>접수됐어요!</h2>
    <p>준비되면 <b>{email.trim()}</b>로 순서대로 초대할게요.</p>
  </div>;
  return <>
    <h2>첫 손님을 찾고 있어요</h2>
    <p className={styles.lead}>달그락은 아직 덜그럭거려요. 먼저 써보고 같이 고쳐주실 분을 기다려요.</p>
    <form noValidate onSubmit={(e) => { e.preventDefault(); void join(); }}>
      <label htmlFor="hi-idea">만들고 싶은 게 있나요? <small>(선택)</small></label>
      <textarea id="hi-idea" rows={2} maxLength={300} value={idea} onChange={(e) => setIdea(e.target.value)} />
      <label htmlFor="hi-email">이메일</label>
      <input id="hi-email" type="email" autoComplete="email" inputMode="email" maxLength={254} placeholder="name@example.com" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input className={styles.trap} tabIndex={-1} autoComplete="off" aria-hidden name="website" value={trap} onChange={(e) => setTrap(e.target.value)} />
      <label className={styles.check}><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} /><span>개인정보 수집·이용에 동의해요</span></label>
      <p className={styles.fine}>이메일과 만들고 싶은 것(선택)을 베타테스트 초대와 안내에만 써요. 베타테스트가 끝난 뒤 6개월까지, 또는 지워 달라고 하면 바로 지워요. 동의하지 않아도 되지만 그러면 초대를 보낼 수 없어요.</p>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <button className={styles.main} type="submit" disabled={busy}>{busy ? "보내는 중…" : "베타테스트 참여하고 싶어요"}</button>
    </form>
  </>;
}
