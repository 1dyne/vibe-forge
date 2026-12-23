"use client";
import { useState } from "react";

type Kind = "open" | "news";
type Past = { id: string; kind: Kind; subject: string; total: number; sent: number; createdAt: string };

/** 기다리는 사람들에게 메일 보내기. 나에게 먼저 보내 보고, 확인하고, 모두에게 보낸다 */
export function BroadcastForm({ counts, configured, past }: { counts: Record<Kind, number>; configured: boolean; past: Past[] }) {
  const [id, setId] = useState<string | null>(null); // 보내기 시작하면 정해지고, 다 갈 때까지 같은 메일로 이어 보낸다
  const [kind, setKind] = useState<Kind>("open");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const locked = id !== null;

  async function send(test: boolean) {
    if (!test && !confirm(`"${subject}"\n\n${counts[kind]}명에게 보낼까요? 보내면 되돌릴 수 없어요.`)) return;
    const mailId = id ?? crypto.randomUUID();
    if (!test) setId(mailId);
    setBusy(true); setMsg("보내는 중…");
    try {
      const res = await fetch("/api/admin/find/broadcast", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: mailId, kind, subject, body, test }) });
      const out = await res.json();
      if (!res.ok) { setMsg(out.error ?? "보내지 못했어요."); return; }
      if (test) { setMsg(`${out.testTo}로 한 통 보냈어요. 받은 메일을 확인해 보세요.`); return; }
      if (out.error) { setMsg(`${out.sent}명에게 보냈고 ${out.remaining}명이 남았어요. (${out.error}) 다시 누르면 남은 사람에게만 보내요.`); if (!out.total) setId(null); return; }
      setMsg(`${out.sent}명에게 보냈어요.`); setSubject(""); setBody(""); setId(null);
    } catch {
      setMsg("연결이 끊겼어요. 다시 누르면 아직 안 간 사람에게만 이어서 보내요.");
    } finally { setBusy(false); }
  }

  const ready = configured && subject.trim() && body.trim() && !busy;
  return (
    <div style={{ display: "grid", gap: 8, maxWidth: 560, marginBottom: 20 }}>
      {!configured && <p style={{ color: "#996c22", margin: 0 }}>메일 발송 설정이 아직 없어요. Railway에 RESEND_API_KEY와 MAIL_FROM을 넣으면 켜져요.</p>}
      <label><input type="radio" name="bk" checked={kind === "open"} disabled={locked} onChange={() => setKind("open")} /> <b>오픈 알림</b> · 신청한 모두 ({counts.open}명)</label>
      <label><input type="radio" name="bk" checked={kind === "news"} disabled={locked} onChange={() => setKind("news")} /> <b>새 소식·이벤트</b> · 소식 받기에 동의한 사람만 ({counts.news}명), 제목 앞에 (광고)가 붙어요</label>
      <input aria-label="메일 제목" placeholder="제목" maxLength={100} value={subject} disabled={locked} onChange={(e) => setSubject(e.target.value)} />
      <textarea aria-label="메일 내용" placeholder="내용 (줄바꿈 그대로 보내지고, 적은 주소는 링크가 돼요)" rows={10} maxLength={10000} value={body} disabled={locked} onChange={(e) => setBody(e.target.value)} />
      <div style={{ display: "flex", gap: 8 }}>
        <button type="button" disabled={!ready} onClick={() => send(true)}>나에게 먼저 보내 보기</button>
        <button type="button" disabled={!ready || !counts[kind]} onClick={() => send(false)}><b>{counts[kind]}명에게 보내기</b></button>
      </div>
      <p role="status" style={{ margin: 0 }}>{msg}</p>
      {past.length > 0 && <ul style={{ margin: 0 }}>{past.map((p) => <li key={p.id}>{p.createdAt.slice(0, 16).replace("T", " ")} · {p.kind === "open" ? "오픈 알림" : "새 소식"} · {p.subject} · {p.sent}/{p.total}명</li>)}</ul>}
    </div>
  );
}
