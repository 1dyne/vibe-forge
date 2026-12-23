import { isOperator } from "../../../lib/find/admin-auth";
import { allWaitlist, entryFunnel, eventCounts, recentEvents, storageKind } from "../../../lib/find/store";
import { ENTRIES, ENTRY_LABEL, type EntryFunnel } from "../../../lib/find/entry-funnel";
import { notFound } from "next/navigation";
import { ClearEvents, DeleteEntry } from "./admin-actions";
import { MailRow, NoticeForm, PlanAdmin, ReportRow, SyncButton } from "./village-admin";
import { latestNotices, listMail, listPlans, listReports } from "../../../lib/find/village-store";
import { notionEnabled } from "../../../lib/find/notion";
import { listBroadcasts, recipientsFor } from "../../../lib/find/broadcast";
import { mailConfigured } from "../../../lib/mailer";
import { BroadcastForm } from "./broadcast-form";
import CouponToggle from "./coupon-toggle";

export const dynamic = "force-dynamic";

// 도깨비불 찾기 운영 화면 (로그인한 사람만). HANDOFF §8 핵심 지표 + 대기열.
export default async function FindAdmin() {
  if (!(await isOperator())) notFound();
  const [counts, waitlist, mails, notices, plans, reports, fps, funnel, broadcasts] = await Promise.all([eventCounts(), allWaitlist(), listMail(), latestNotices(10), listPlans(null), listReports(), recentEvents("world_fps", 40), entryFunnel(), listBroadcasts()]);
  const n = (k: string) => counts[k] ?? 0;
  const referred = waitlist.filter((w) => w.referredBy).length;
  const rate = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)}%` : "-");
  const metrics: Array<[string, string, string]> = [
    ["아이디어 입력", String(n("idea_submit")), "시작 화면에서 '나와라, 뚝딱!'"],
    ["불 확정", `${n("fire_locked")} (${rate(n("fire_locked"), n("idea_submit"))})`, "입력 → '이 불로 할래!'"],
    ["평균 장작 수", n("fire_locked") ? (n("chip_pick") / n("fire_locked")).toFixed(1) : "-", "chip_pick ÷ fire_locked"],
    ["공유", `${n("share_done")} (${rate(n("share_done"), n("fire_locked"))})`, "share_done ÷ fire_locked"],
    ["대기 신청", `${waitlist.length} (${rate(n("waitlist_join"), n("fire_locked"))})`, "waitlist_join ÷ fire_locked"],
    ["추천 계수", waitlist.length ? (referred / waitlist.length).toFixed(2) : "-", "추천으로 들어온 가입 ÷ 전체 가입"]
  ];
  return (
    <main style={{ maxWidth: 1100, margin: "0 auto", padding: 24, fontSize: 13 }}>
      <h1 style={{ fontSize: 22 }}>도깨비불 찾기 운영</h1>
      <p className="muted">저장소: {storageKind() === "postgres" ? "Postgres" : "로컬 파일(.data/find.json) — 배포 전 DATABASE_URL 필요"} · <a href="/api/admin/find/export">대기 명단 CSV 내려받기</a> · <a href="/find">페이지 열기</a></p>
      <section style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(160px,1fr))", gap: 10, margin: "16px 0 24px" }}>
        {metrics.map(([label, value, hint]) => (
          <div key={label} style={{ background: "#fafbf9", border: "1px solid var(--line)", borderRadius: 10, padding: 12 }}>
            <div className="muted" style={{ fontSize: 11 }}>{label}</div>
            <div style={{ fontSize: 22, fontWeight: 700, margin: "4px 0" }}>{value}</div>
            <div className="muted" style={{ fontSize: 10 }}>{hint}</div>
          </div>
        ))}
      </section>
      <EntryFunnelView funnel={funnel} />
      <h2 id="mail" style={{ fontSize: 16 }}>기다리는 사람들에게 메일 보내기</h2>
      <BroadcastForm counts={{ open: recipientsFor("open", waitlist).length, news: recipientsFor("news", waitlist).length }} configured={mailConfigured()} past={broadcasts} />
      <h2 style={{ fontSize: 16 }}>대기 명단 ({waitlist.length})</h2>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%", background: "white" }}>
          <thead><tr>{["신청", "이메일", "처음 문장", "화력", "초대 코드", "추천인", "소식 동의", "쿠폰", ""].map((h) => <th key={h} style={{ textAlign: "left", borderBottom: "1px solid var(--line)", padding: 6 }}>{h}</th>)}</tr></thead>
          <tbody>
            {waitlist.slice().reverse().map((w) => (
              <tr key={w.id}>
                <td style={{ padding: 6, whiteSpace: "nowrap" }}>{w.createdAt.slice(0, 16).replace("T", " ")}</td>
                <td style={{ padding: 6 }}>{w.email}</td>
                <td style={{ padding: 6, maxWidth: 280 }}>{w.idea ?? "-"}</td>
                <td style={{ padding: 6 }}>{w.peakFire ?? "-"}</td>
                <td style={{ padding: 6 }}>{w.referralCode}</td>
                <td style={{ padding: 6 }}>{w.referredBy ?? "-"}</td>
                <td style={{ padding: 6 }}>{w.unsubscribedAt ? "그만 받기" : w.marketingConsent ? "예" : "아니오"}</td>
                <td style={{ padding: 6 }}><CouponToggle id={w.id} sentAt={w.couponSentAt} /></td>
                <td style={{ padding: 6 }}><DeleteEntry id={w.id} email={w.email} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <h2 style={{ fontSize: 16, marginTop: 24 }}>만든 사람에게 온 편지 ({mails.length})</h2>
      <p><SyncButton enabled={notionEnabled()} /></p>
      <div style={{ overflowX: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%", background: "white" }}>
          <tbody>{mails.map((m) => <MailRow key={m.id} mail={{ id: m.id, kind: m.kind, body: m.body, status: m.status, reply: m.reply, forgeId: m.forgeId, screen: m.context.screen ?? "", createdAt: m.createdAt, notionSynced: m.notionSynced }} />)}</tbody>
        </table>
      </div>
      <h2 style={{ fontSize: 16, marginTop: 24 }}>마을 소식판</h2>
      <NoticeForm />
      <ul>{notices.map((n) => <li key={n.id}><b>{n.title}</b> — {n.body} <small>({n.publishedAt.slice(0, 10)})</small></li>)}</ul>
      <h2 style={{ fontSize: 16, marginTop: 24 }}>공사 계획판</h2>
      <PlanAdmin plans={plans.map((p) => ({ id: p.id, title: p.title, status: p.status, fuel: p.fuel }))} />
      <h2 style={{ fontSize: 16, marginTop: 24 }}>신고된 집 ({reports.filter((r) => !r.resolved).length})</h2>
      <table style={{ borderCollapse: "collapse", width: "100%", background: "white" }}><tbody>{reports.map((r) => <ReportRow key={r.id} report={r} />)}</tbody></table>
      <h2 style={{ fontSize: 16, marginTop: 24 }}>3D 마을 실제 기기 성능 (최근 {fps.length})</h2>
      <p className="muted small">마을에 들어와 12초 뒤 한 번 기록. fps 30 이상이면 부드러움, 20 이하면 버벅임(20 아래는 20으로 찍힘). 가벼운 모드가 켜져도 낮으면 기기 한계.</p>
      <table className="small" style={{ width: "100%", borderCollapse: "collapse" }}><thead><tr><th align="left">때</th><th>fps</th><th>가볍게</th><th>메모리</th><th>코어</th><th>배율</th></tr></thead><tbody>
        {fps.map((e, i) => <tr key={i}><td>{e.createdAt.slice(5, 16).replace("T", " ")}</td><td align="center" style={{ color: Number(e.props.fps) < 25 ? "#C23B2F" : undefined }}>{String(e.props.fps ?? "")}</td><td align="center">{String(e.props.light ?? "")}</td><td align="center">{String(e.props.mem ?? "")}</td><td align="center">{String(e.props.cores ?? "")}</td><td align="center">{String(e.props.dpr ?? "")}</td></tr>)}
      </tbody></table>
      <h2 style={{ fontSize: 16, marginTop: 24 }}>이벤트 수</h2>
      <p><ClearEvents /></p>
      <p className="muted">{Object.entries(counts).map(([k, v]) => `${k} ${v}`).join(" · ") || "아직 없음"}</p>
    </main>
  );
}

const cell = { padding: "6px 8px", borderBottom: "1px solid var(--line)" } as const;
// 세션이 주소를 넘을 때 새로 생겨서 뒤 단계가 방문보다 많을 수 있다. 그때는 비율을 보이지 않는다(오해를 부른다).
const pct = (a: number, b: number) => (b && a <= b ? `${Math.round((a / b) * 100)}%` : "-");

/** 두 입구 비교: 방문 → 온보딩 끝 → 가입 화면 → 가입 → 첫 프로젝트. 칸마다 그 단계까지 온 세션 수와, 방문 대비 비율 */
function EntryFunnelView({ funnel }: { funnel: EntryFunnel }) {
  const first = funnel.steps[0].byEntry;
  return <section id="entries" style={{ margin: "8px 0 28px" }}>
    <h2 style={{ fontSize: 16 }}>입구별 흐름</h2>
    <p className="muted" style={{ fontSize: 12 }}>익명 세션 수예요(이메일·아이디어는 쓰지 않아요). 세션은 탭마다, 그리고 온보딩 주소에서 대장간 주소로 넘어갈 때 새로 생겨서 한 사람을 끝까지 잇는 숫자는 아니에요. 단계마다 그 입구에서 몇 번의 방문이 거기까지 왔는지를 봐요. 가입은 가입 화면의 구글 버튼을 누른 브라우저가 가입 뒤 처음 들어올 때, 첫 프로젝트는 온보딩 아이디어가 프로젝트로 만들어질 때 세요.</p>
    <div style={{ overflowX: "auto" }}><table style={{ borderCollapse: "collapse", width: "100%", background: "white" }}>
      <thead><tr><th style={{ ...cell, textAlign: "left" }}>단계</th>{ENTRIES.map((e) => <th key={e} style={{ ...cell, textAlign: "right" }}>{ENTRY_LABEL[e]}</th>)}<th style={{ ...cell, textAlign: "right" }}>입구 모름</th></tr></thead>
      <tbody>{funnel.steps.map((s) => <tr key={s.name}>
        <td style={cell}><b>{s.label}</b><div className="muted" style={{ fontSize: 10 }}>{s.hint}</div></td>
        {ENTRIES.map((e) => <td key={e} style={{ ...cell, textAlign: "right" }}><b>{s.byEntry[e]}</b> <span className="muted">(방문 대비 {pct(s.byEntry[e], first[e])})</span></td>)}
        <td style={{ ...cell, textAlign: "right" }}>{s.byEntry.unknown}</td>
      </tr>)}</tbody>
    </table></div>
    <h3 style={{ fontSize: 14, marginTop: 16 }}>앱 속 브라우저(카카오톡 등)에서 막힌 수</h3>
    <p className="muted" style={{ fontSize: 12 }}>구글은 앱 속 브라우저의 가입을 막아요. 다른 가입 방식을 열지 정할 때 보는 숫자예요.</p>
    <table style={{ borderCollapse: "collapse", width: "100%", background: "white" }}><tbody>
      {funnel.inApp.map((s) => <tr key={s.name}><td style={cell}>{s.label}</td>{ENTRIES.map((e) => <td key={e} style={{ ...cell, textAlign: "right" }}>{ENTRY_LABEL[e].split(" ")[0]} <b>{s.byEntry[e]}</b></td>)}<td style={{ ...cell, textAlign: "right" }}>모름 {s.byEntry.unknown}</td></tr>)}
    </tbody></table>
    {funnel.inAppApps.length > 0 && <p className="muted" style={{ fontSize: 12 }}>앱별: {funnel.inAppApps.map((a) => `${a.app} ${a.sessions}`).join(" · ")}</p>}
  </section>;
}
