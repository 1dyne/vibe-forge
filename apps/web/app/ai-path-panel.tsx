"use client";
import { useEffect, useState } from "react";
import { tokensText, type TokenUse } from "../lib/web-ai/pricing";
import { whoAnswers } from "../lib/ai-providers";
import { USAGE_KEYS, USAGE_LABEL, USAGE_NONE_LABEL, type UsageKey, type UsageReport } from "../lib/web-ai/usage-report";

// 내 계정 → AI 연결의 맨 위: 지금 누가 답하는지, 왜 그런지, 연결 앱이 꺼져 있을 때 누가 답할지 고르기, 남은 잔액.
// 정하는 순서는 하나다: ① 연결 앱이 켜져 있으면 언제나 연결 앱(사람이 바꿀 것이 없다) ② 꺼져 있으면 여기서 고른 쪽.
// 그래서 고르는 단추는 "연결 앱이 꺼져 있을 때"에만 뜻이 있고, 화면도 그렇게 말한다.

type Line = { at: string; kind: "start" | "turn" | "topup" | "adjust"; what: string; usd: number; balanceUsd: number; tokens?: TokenUse };
type View = { path: "helper" | "server" | "own"; model?: string | null; webAi: { allowed: boolean; chosen: boolean; balanceUsd: number; balanceKrw: number; usdKrw?: number; spentUsd: number; startUsd: number; mock: boolean } | null; lines: Line[]; usage?: UsageReport };

// 환율은 서버가 준다(요금 화면과 같은 값. lib/web-ai/pricing.ts의 usdKrwRate). 받기 전에는 어림 기본값.
let RATE = 1400;
const won = (usd: number) => { const krw = Math.round(Math.abs(usd) * RATE); return usd !== 0 && krw < 10 ? "10원 미만" : `약 ${krw.toLocaleString("ko-KR")}원`; };
const usdText = (usd: number) => `${usd < 0 ? "−" : ""}$${Math.abs(usd).toFixed(usd !== 0 && Math.abs(usd) < 0.01 ? 4 : 2)}`;
const USAGE_COLOR: Record<UsageKey | "none", string> = { cacheWrite: "#c2553d", cacheRead: "#e0a458", input: "#4f86c6", output: "#2e6b5c", web: "#8a63b8", research: "#3aa6a0", other: "#9aa5a0", none: "#d5dbd8" };
const dateText = (at: string) => new Date(at).toLocaleString("ko-KR", { month: "numeric", day: "numeric", hour: "2-digit", minute: "2-digit" });

/** 쓴 돈이 어디에 들었는지: 막대 하나와 범례, 접어 둔 최근 턴 목록 */
export function UsageBreakdown({ usage }: { usage: UsageReport }) {
  if (!usage.turns || usage.totalUsd <= 0) return null;
  const rows: Array<{ key: UsageKey | "none"; label: string; usd: number }> = [
    ...USAGE_KEYS.map((key) => ({ key, label: USAGE_LABEL[key], usd: usage.parts[key] })),
    { key: "none" as const, label: USAGE_NONE_LABEL, usd: usage.noneUsd }
  ].filter((row) => Math.abs(row.usd) >= 0.000001);
  const shown = rows.reduce((sum, row) => sum + Math.max(0, row.usd), 0) || 1;
  const percent = (usd: number) => Math.round(Math.max(0, usd) / shown * 100);
  return <div className="ai-usage">
    <p><b>어디에 썼나요</b> <span className="muted">{usage.turns}번 답하는 데 {usdText(usage.totalUsd)} ({won(usage.totalUsd)}) · 한 번에 평균 {usdText(usage.avgUsd)} ({won(usage.avgUsd)})</span></p>
    <div className="ai-usage-bar" role="img" aria-label={rows.map((row) => `${row.label} ${percent(row.usd)}%`).join(", ")}>
      {rows.filter((row) => row.usd > 0).map((row) => <span key={row.key} style={{ flexGrow: row.usd, background: USAGE_COLOR[row.key] }} />)}
    </div>
    <ul className="ai-usage-legend">
      {rows.map((row) => <li key={row.key}><i style={{ background: USAGE_COLOR[row.key] }} /><span>{row.label}</span><b>{usdText(row.usd)}</b><small className="muted">{won(row.usd)} · {percent(row.usd)}%</small></li>)}
    </ul>
    <p className="muted"><small>
      지침·도구는 AI가 답할 때마다 읽는 달그락의 규칙과 도구 설명이에요. 한동안 쉬었다가 다시 말을 걸면 이것을 처음부터 새로 읽어서 값이 더 들어요.
      {usage.writeTurns > 0 && ` 새로 읽는 값이 든 답은 ${usage.writeTurns}번이고, 그 가운데 ${usage.writeBiggestTurns}번은 새로 읽기가 가장 큰 몫이었어요.`}
      {usage.parts.web > 0 && " 링크에서 읽어 온 글은 새 입력에 들어 있어요."}
      {usage.noneTurns > 0 && ` 기록이 남지 않은 답 ${usage.noneTurns}번은 나누지 않고 ${USAGE_NONE_LABEL}으로 두었어요.`}
      {Math.abs(usage.parts.other) >= 0.01 && " 기타가 큰 것은 그때와 지금의 값표가 달라서일 수 있어요."}
    </small></p>
    <details className="ai-lines ai-usage-turns"><summary>최근 답 {usage.recent.length}번 보기</summary>
      <ul>
        {usage.recent.map((turn, i) => <li key={i}>
          <span className="ai-usage-when">{dateText(turn.at)}</span>
          <b>{usdText(turn.usd)}</b> <small className="muted">({won(turn.usd)})</small>
          <span className="ai-usage-top"><i style={{ background: USAGE_COLOR[turn.biggest ?? "none"] }} />{turn.biggest && turn.parts ? `${USAGE_LABEL[turn.biggest]} ${usdText(turn.parts[turn.biggest])}` : USAGE_NONE_LABEL}</span>
        </li>)}
      </ul>
    </details>
  </div>;
}

export default function AiPathPanel() {
  const [view, setView] = useState<View | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [hidden, setHidden] = useState(false);
  // 운영자 로그인(참여자 계정이 아님)에는 보이지 않는다
  useEffect(() => { void fetch("/api/me/ai-path", { cache: "no-store" }).then(async (r) => { if (r.status === 403) { setHidden(true); return; } const b = await r.json(); if (!r.ok) throw new Error(b.error); setView(b); }).catch((e) => setError(e instanceof Error ? e.message : "불러오지 못했어요.")); }, []);
  // 연결 앱은 이 화면을 보는 동안에도 켜지고 꺼진다. "지금 누가 답하나요"가 묵은 말이 되지 않게 몇 초마다 다시 본다
  useEffect(() => {
    let alive = true;
    const timer = setInterval(() => { void fetch("/api/helper/status", { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b) => { if (alive && b?.path) setView((v) => v ? { ...v, path: b.path, model: b.online ? b.model ?? null : null } : v); }).catch(() => {}); }, 8000);
    return () => { alive = false; clearInterval(timer); };
  }, []);
  async function choose(path: "web" | "own") {
    setBusy(true); setError("");
    try { const r = await fetch("/api/me/ai-path", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ path }) }); const b = await r.json(); if (!r.ok) throw new Error(b.error); setView(b); }
    catch (e) { setError(e instanceof Error ? e.message : "바꾸지 못했어요."); }
    finally { setBusy(false); }
  }
  if (hidden) return null;
  if (!view) return error ? <p className="login-error" role="alert">{error}</p> : <p className="muted">쓰는 길을 확인하고 있어요…</p>;
  const ai = view.webAi;
  if (ai?.usdKrw) RATE = ai.usdKrw;
  const who = whoAnswers(view.path, { webAllowed: !!ai?.allowed, webChosen: !!ai?.chosen, model: view.model });
  return <section className="ai-path" aria-label="누가 답하나요">
    <h3 className="connect-subtitle">지금 누가 답하나요</h3>
    <p className="ai-path-now" aria-live="polite"><b>{who.now}</b><small>{who.why}</small></p>
    <ol className="ai-path-rule">
      <li><b>연결 앱이 켜져 있으면</b> 언제나 연결 앱이 답해요. 켜기만 하면 되고, 여기서 바꿀 것은 없어요.</li>
      <li><b>연결 앱이 꺼져 있으면</b> {ai?.allowed ? "아래에서 고른 쪽이 답해요." : "이 화면에서는 답이 오지 않아요. 이 계정은 운영자가 “웹에서 바로”를 꺼 두었어요. 커넥터를 붙인 AI 앱에서 대화할 수 있어요."}</li>
    </ol>
    {ai?.allowed && <>
      <p className="ai-path-ask">연결 앱이 꺼져 있을 때는{view.path === "helper" && <small> · 지금은 연결 앱이 켜져 있어서, 고른 것은 연결 앱을 끈 뒤부터 쓰여요</small>}</p>
      <div className="ai-path-options" role="radiogroup" aria-label="연결 앱이 꺼져 있을 때 누가 답할지 고르기">
        <label className={ai.chosen ? "on" : ""}><input type="radio" name="ai-path" checked={ai.chosen} disabled={busy} onChange={() => void choose("web")} />
          <span><b>웹에서 바로 (달그락 AI)</b><small>따로 준비할 것이 없어요. 달그락이 AI 비용을 먼저 내고, 실제로 쓴 만큼 잔액에서 빠져요.</small></span></label>
        <label className={!ai.chosen ? "on" : ""}><input type="radio" name="ai-path" checked={!ai.chosen} disabled={busy} onChange={() => void choose("own")} />
          <span><b>내 AI만 쓸게요 (잔액을 쓰지 않기)</b><small>연결 앱이 꺼져 있으면 이 화면의 입력창이 닫혀요. 잔액이 모르는 새 줄어드는 일이 없어요. 대화는 연결 앱을 켜거나, 커넥터를 붙인 Claude·ChatGPT 앱에서 해요.</small></span></label>
      </div>
    </>}
    {error && <p className="login-error" role="alert">{error}</p>}
    {ai?.allowed && <div className="ai-balance">
      <p><b>남은 잔액 {usdText(ai.balanceUsd)}</b> <span className="muted">({won(ai.balanceUsd)})</span>{ai.mock && <small className="muted"> · 지금은 연습 모드라 비용이 들지 않아요</small>}</p>
      <p className="muted"><small>가입할 때 시작 한도 ${ai.startUsd.toFixed(2)}를 한 번 넣어 드려요. 첫 설계와 몇 번의 대화에 쓸 수 있는 만큼이에요. 충전은 요금에서 봐요. 원 금액은 1달러 {RATE.toLocaleString("ko-KR")}원으로 어림한 값이에요.</small></p>
      {view.usage && <UsageBreakdown usage={view.usage} />}
      {view.lines.length > 0 && <details className="ai-lines"><summary>쓴 기록 보기</summary>
        <table><thead><tr><th>언제</th><th>무엇에</th><th>얼마</th><th>남은 잔액</th></tr></thead><tbody>
          {view.lines.map((l, i) => <tr key={i}><td>{dateText(l.at)}</td><td title={tokensText(l.tokens) || undefined}>{l.what}</td><td>{usdText(l.usd)} <small className="muted">({won(l.usd)})</small></td><td>{usdText(l.balanceUsd)}</td></tr>)}
        </tbody></table></details>}
    </div>}
  </section>;
}
