"use client";
import { useMemo, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { PROPOSAL_APPROVE, PROPOSAL_CALL, PROPOSAL_TALK, liveProposals, proposalCard } from "../lib/revision";
import { approveNextLine, type CostStatus } from "../lib/turn-cost";
import { IconBuild, IconCheck, IconPrepare, IconSwap, IconTry } from "./icons";

// 수정안 확인: 대장이 낸 수정안 하나를 짧은 카드 한 장으로 보인다.
// 바뀌는 것 / 살 것 / 다시 할 것 / 시험할 것, 그리고 '승인'과 '다시 얘기하기'.
// 지금 보고 있는 탭의 맨 위에 뜬다. '내 차례'를 누르면 이 카드에 닿는다(lib/calls.ts의 proposal).

export default function ProposalCards({ project, busy, cost, onProject, onApproved, onTalk }: {
  /** 누가 답하는지와 잔액·어림 (승인 뒤의 예상 비용 한 줄에 쓴다) */ cost: CostStatus | null;
  project: LocalProject; busy: boolean; onProject: (p: LocalProject) => void;
  /** 승인이 적용된 뒤. follow가 true면 대장이 새 코드를 쓰는 턴을 이어서 돌린다(카드에 미리 알린 대로) */ onApproved: (title: string, follow: boolean) => void;
  /** 승인하지 않고 대장과 더 이야기한다 */ onTalk: (title: string) => void;
}) {
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const pending = useMemo(() => liveProposals(project).filter((p) => p.status === "proposed"), [project]);
  if (!pending.length) return null;
  async function approve(id: string, title: string, follow: boolean) {
    if (sending) return;
    setSending(true); setError("");
    try {
      const r = await fetch(`/api/projects/${project.id}/revision`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "approve", proposalId: id }) });
      if (r.status === 401) { window.location.assign("/login"); return; }
      const b = await r.json().catch(() => null);
      if (!r.ok || !b?.project) throw new Error(b?.error ?? "승인하지 못했어요. 잠시 뒤 다시 눌러 주세요.");
      onProject(b.project); onApproved(title, follow);
    } catch (e) { setError(e instanceof Error ? e.message : "승인하지 못했어요."); }
    finally { setSending(false); }
  }
  return <>{pending.map((p) => { const card = proposalCard(p); const next = approveNextLine(cost, card.needsCode); return <section key={p.id} className="tab-card ask-card proposal-card" aria-label={PROPOSAL_CALL} data-call="proposal">
    <header><IconSwap size={18} /><b>{PROPOSAL_CALL}</b></header>
    <p className="proposal-title">{card.title}</p>
    <dl className="proposal-rows">
      <div><dt><IconSwap size={15} /> 바뀌는 것</dt><dd>{card.changes.length ? <ul>{card.changes.map((t, i) => <li key={`${i}:${t}`}>{t}</li>)}</ul> : "없음"}</dd></div>
      <div><dt><IconPrepare size={15} /> 살 것</dt><dd>{card.buy.length ? <ul>{card.buy.map((t, i) => <li key={`${i}:${t}`}>{t}</li>)}{card.cost && <li className="is-note">{card.cost}</li>}</ul> : "없음 · 가진 것 그대로"}</dd></div>
      <div><dt><IconBuild size={15} /> 다시 할 것</dt><dd>{card.redo.length ? <ul>{card.redo.map((t, i) => <li key={`${i}:${t}`}>{t}</li>)}</ul> : "없음"}</dd></div>
      <div><dt><IconTry size={15} /> 시험할 것</dt><dd>{card.test.length ? <ul>{card.test.map((t, i) => <li key={`${i}:${t}`}>{t}</li>)}</ul> : "없음"}</dd></div>
    </dl>
    {/* 승인하면 무엇이 일어나고 얼마가 드는지: 누르기 전에 보인다 */}
    <p className="proposal-next">{next.line}</p>
    <div className="proposal-actions">
      <button type="button" className="tab-primary" disabled={busy || sending} onClick={() => void approve(p.id, card.title, next.follow)}><IconCheck /> {sending ? "승인하는 중" : <>{PROPOSAL_APPROVE}</>}</button>
      <button type="button" className="tab-button" disabled={sending} onClick={() => onTalk(card.title)}>{PROPOSAL_TALK}</button>
    </div>
    {error && <p className="tab-error" role="alert">{error}</p>}
  </section>; })}</>;
}
