"use client";
import { useState, type FormEvent } from "react";
import { DevicesPanel } from "../device-view";

// 운영자 키링: 운영자 계정의 기기. 사용자가 문제(QA)를 적으면 종류와 심각도만 알림으로 온다(글 원문·프로젝트 이름·누구인지는 오지 않는다).
// 운영자 공지는 끊기지 않은 모든 기기로 간다.
export default function Keyring() {
  const [title, setTitle] = useState("");
  const [level, setLevel] = useState("info");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  async function send(event: FormEvent) {
    event.preventDefault();
    if (!title.trim() || busy) return;
    setBusy(true); setNote("");
    try {
      const r = await fetch("/api/admin/device-notice", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ title: title.trim(), level }) });
      const b = await r.json();
      if (!r.ok) throw new Error(b.error);
      setNote(`기기 알림 ${b.sent}건으로 보냈어요.`); setTitle("");
    } catch (e) { setNote(e instanceof Error && e.message ? e.message : "보내지 못했어요."); } finally { setBusy(false); }
  }
  return <section className="admin-card">
    <h2>운영자 키링 · 기기 알림</h2>
    <p className="muted">사용자가 문제를 적으면 운영자 기기에 “문제 접수: 종류 · 심각도”만 와요. 사용자가 쓴 글, 프로젝트 이름, 누가 적었는지는 알림에 없어요.</p>
    <DevicesPanel projectId={null} />
    <form onSubmit={send} style={{ display: "grid", gap: 8, marginTop: 16, maxWidth: 520 }}>
      <label style={{ display: "grid", gap: 4, fontSize: 12 }}>모든 기기에 보낼 공지 (40자까지)
        <input value={title} maxLength={40} onChange={(e) => setTitle(e.target.value)} placeholder="예: 오늘 밤 10시에 10분 점검해요" />
      </label>
      <label style={{ display: "grid", gap: 4, fontSize: 12 }}>중요도
        <select value={level} onChange={(e) => setLevel(e.target.value)}><option value="info">보통</option><option value="warn">주의</option><option value="urgent">급함</option></select>
      </label>
      <button type="submit" className="primary" disabled={busy || !title.trim()} style={{ justifySelf: "start" }}>공지 보내기</button>
      {note && <p className="muted" role="status">{note}</p>}
    </form>
  </section>;
}
