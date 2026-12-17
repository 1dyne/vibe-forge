"use client";
import { useEffect, useState } from "react";
import { REASON_LABEL, type ReportReason } from "../../../lib/village/types";

// 운영자의 마을 화면: 숫자, 신고된 글(가리기·되살리기·지우기), 사람(글쓰기 막기, 부품사 표시).
type Item = { target: "post" | "comment" | "wish"; targetId: string; title: string; body: string; author: string; authorId: string; hidden: boolean; reports: Array<{ reason: ReportReason; at: string }>; open: boolean };
type Person = { id: string; nickname: string; role: "maker" | "vendor"; vendorName: string | null; blockedAt: string | null };
type Data = { counts: Record<string, number>; items: Item[]; profiles: Person[] };
const TARGET = { post: "글", comment: "댓글", wish: "연등" };
const COUNT: Array<[string, string]> = [["profiles", "마을 사람"], ["posts", "글"], ["comments", "댓글"], ["wishes", "연등"], ["wishesDone", "이뤄진 연등"], ["openReports", "안 본 신고"]];

export default function AdminVillage() {
  const [data, setData] = useState<Data | null>(null); const [error, setError] = useState(""); const [names, setNames] = useState<Record<string, string>>({});
  const load = () => fetch("/api/admin/village", { cache: "no-store" }).then(async (r) => { const b = await r.json(); if (!r.ok) throw new Error(b.error); setData(b); }).catch((e) => setError(e instanceof Error && e.message ? e.message : "불러오지 못했어요. 운영자로 로그인했는지 확인해 주세요."));
  useEffect(() => { void load(); }, []);
  async function act(body: unknown) {
    setError("");
    const r = await fetch("/api/admin/village", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    if (!r.ok) setError((await r.json().catch(() => ({}))).error ?? "바꾸지 못했어요.");
    await load();
  }
  return <main className="admin-shell">
    <header><h1>달그락 마을 운영</h1><p className="muted"><a href="/admin">← 운영 화면</a> · <a href="/village">마을 보기(참여자 계정)</a></p></header>
    {error && <div role="alert" className="error-banner">{error}</div>}
    {!data ? <p className="muted">불러오는 중…</p> : <>
      <section className="admin-card"><h2>지금 마을</h2><table className="user-table"><tbody><tr>{COUNT.map(([k, label]) => <td key={k}><small>{label}</small><br /><b>{data.counts[k] ?? 0}</b></td>)}</tr></tbody></table></section>
      <section className="admin-card">
        <h2>신고된 것 {data.items.length}건</h2>
        <p className="muted">서로 다른 사람의 신고가 3건 쌓이면 자동으로 가려요. 가린 글은 글쓴이에게만 보여요. 대장장이 노트는 봉인되어 있어 운영자도 읽지 못해요.</p>
        {data.items.length === 0 && <p className="muted">신고된 것이 없어요.</p>}
        <div className="suggest-list">{data.items.map((it) => <article className="suggest-item" key={`${it.target}:${it.targetId}`}>
          <header><b>{it.title}</b><span className="pill">{TARGET[it.target]}</span>{it.hidden && <span className="pill unknown">가려짐</span>}{it.open && <span className="pill">확인 전</span>}</header>
          <small className="muted">{it.author} · 신고 {it.reports.length}건: {it.reports.map((r) => REASON_LABEL[r.reason]).join(", ")}</small>
          <p className="suggest-body">{it.body}</p>
          <div className="upload-actions">
            {it.hidden ? <button type="button" onClick={() => act({ act: "show", target: it.target, targetId: it.targetId })}>문제없음 · 되살리기</button> : <><button type="button" onClick={() => act({ act: "hide", target: it.target, targetId: it.targetId })}>가리기</button><button type="button" onClick={() => act({ act: "show", target: it.target, targetId: it.targetId })}>문제없음</button></>}
            <button type="button" onClick={() => { if (window.confirm("지우면 되돌릴 수 없어요. 지울까요?")) void act({ act: "delete", target: it.target, targetId: it.targetId }); }}>지우기</button>
            <button type="button" onClick={() => act({ act: "block", userId: it.authorId })}>글쓴이 글쓰기 막기</button>
          </div>
        </article>)}</div>
      </section>
      <section className="admin-card">
        <h2>마을 사람 {data.profiles.length}명</h2>
        <p className="muted">보드·부품을 만드는 곳이 확인되면 이름을 적어 ‘부품사’로 표시해요. 표시된 계정만 ‘부품 소식’을 올릴 수 있어요. 이름을 비우고 저장하면 표시를 떼요.</p>
        <table className="user-table"><thead><tr><th>마을 이름</th><th>부품사 표시</th><th>글쓰기</th></tr></thead><tbody>
          {data.profiles.map((p) => <tr key={p.id}>
            <td>{p.nickname}{p.role === "vendor" && <> <span className="pill">{p.vendorName}</span></>}</td>
            <td><input aria-label={`${p.nickname} 부품사 이름`} maxLength={30} placeholder="회사·브랜드 이름" value={names[p.id] ?? p.vendorName ?? ""} onChange={(e) => setNames({ ...names, [p.id]: e.target.value })} /> <button type="button" disabled={(names[p.id] ?? p.vendorName ?? "") === (p.vendorName ?? "")} onClick={() => act({ act: "vendor", userId: p.id, vendorName: names[p.id] ?? "" })}>저장</button></td>
            <td>{p.blockedAt ? <button type="button" onClick={() => act({ act: "unblock", userId: p.id })}>막힘 · 풀기</button> : <button type="button" onClick={() => act({ act: "block", userId: p.id })}>막기</button>}</td>
          </tr>)}
        </tbody></table>
      </section>
    </>}
  </main>;
}
