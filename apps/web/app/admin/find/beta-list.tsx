"use client";
import { useState } from "react";
import type { BetaRecord } from "../../../lib/find/hi-store";

/** /hi 에서 받은 베타테스트 신청 */
export default function BetaList({ rows }: { rows: BetaRecord[] }) {
  const [gone, setGone] = useState<string[]>([]);
  const cell = { padding: 6, textAlign: "left" } as const;
  const list = rows.filter((r) => !gone.includes(r.id));
  async function remove(r: BetaRecord) {
    if (!confirm(`${r.email} 베타 신청을 지울까요? 되돌릴 수 없어요.`)) return;
    const res = await fetch("/api/admin/find/beta", { method: "DELETE", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: r.id }) });
    if (res.ok) setGone((g) => [...g, r.id]);
  }
  return <>
    <h2 id="beta" style={{ fontSize: 16 }}>베타테스트 신청 ({list.length})</h2>
    <div style={{ overflowX: "auto", marginBottom: 24 }}>
      <table style={{ borderCollapse: "collapse", width: "100%", background: "white" }}>
        <thead><tr>{["신청", "이메일", "만들고 싶은 것", ""].map((h) => <th key={h} style={{ ...cell, borderBottom: "1px solid var(--line)" }}>{h}</th>)}</tr></thead>
        <tbody>{list.map((r) => <tr key={r.id}>
          <td style={{ ...cell, whiteSpace: "nowrap" }}>{r.createdAt.slice(0, 16).replace("T", " ")}</td>
          <td style={cell}>{r.email}</td>
          <td style={{ ...cell, maxWidth: 420 }}>{r.idea ?? "-"}</td>
          <td style={cell}><button type="button" style={{ fontSize: 12, padding: "3px 8px" }} onClick={() => void remove(r)}>삭제</button></td>
        </tr>)}</tbody>
      </table>
    </div>
  </>;
}
