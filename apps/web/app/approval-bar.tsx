"use client";
import { useEffect, useState } from "react";
import type { Approval, ApprovalAction, ApprovalBlock } from "../lib/approval-gate";

type Go = { onItem: (id: string) => void; /** 달그락에게 대신 말한다. 대화할 수 없는 화면이면 null */ onAsk: ((text: string) => void) | null };

/** 승인이 막힌 이유와 풀러 가는 단추. 승인 카드와 고정 줄이 같이 쓴다 */
export function ApprovalReason({ block, busy, onItem, onAsk }: { block: ApprovalBlock | null; busy: boolean } & Go) {
  if (!block) return null;
  const fix = block.fix;
  return <p className="approval-reason"><span>{block.reason}</span>{fix && ("item" in fix
    ? <button type="button" className="link-button" onClick={() => onItem(fix.item)}>{fix.label}</button>
    : onAsk && <button type="button" className="link-button" disabled={busy} onClick={() => onAsk(fix.ask)}>{fix.label}</button>)}</p>;
}

/**
 * 입력창 위에 고정된 승인 줄. 승인 카드는 대화 맨 아래에 있어서, 위로 올려 읽는 동안에는 승인할 것이 있는지 몰랐다.
 * 카드가 화면에 보이는 동안에는 같은 단추가 둘이 되지 않게 숨는다. 카드는 [data-approval-card]로 찾는다.
 */
export default function ApprovalBar({ approval, busy, watch, onApprove, onItem, onAsk }: { approval: Approval; busy: boolean; /** 카드가 다시 그려지는 때(프로젝트·말 수) */ watch: string; onApprove: (action: ApprovalAction) => void } & Go) {
  const [cardSeen, setCardSeen] = useState(true);
  useEffect(() => {
    const button = document.querySelector("[data-approval-card] button.primary");
    if (!button) { setCardSeen(false); return; }
    const seer = new IntersectionObserver(([entry]) => setCardSeen(entry.isIntersecting), { root: button.closest(".chat-scroll"), threshold: 0.6 });
    seer.observe(button);
    return () => seer.disconnect();
  }, [watch, approval.action]);
  if (cardSeen) return null;
  return <div className="approval-bar" role="region" aria-label="승인 기다림">
    <div><strong>{approval.title}</strong><ApprovalReason block={approval.block} busy={busy} onItem={onItem} onAsk={onAsk} /></div>
    <button type="button" className="primary" disabled={busy || !!approval.block} onClick={() => onApprove(approval.action)}>{approval.button}</button>
  </div>;
}
