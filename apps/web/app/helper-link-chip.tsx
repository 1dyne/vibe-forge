"use client";
import { LINK_VIEW, type HelperLink } from "../lib/helper-link";
import { IconLaptop } from "./icons";

// 달그락 터미널(연결 앱)의 상태 표시. 작은 점 하나와 짧은 이름, 사람이 할 일이 있을 때만 단추 하나.
// 저절로 풀리는 상태(다시 연결 중·업데이트 중)는 점이 돌 뿐 누를 것이 없다. 규칙은 lib/helper-link.ts.

export default function HelperLinkChip({ link, onSetup, hideWhenNone = false }: { link: HelperLink | null | undefined; onSetup?: () => void; hideWhenNone?: boolean }) {
  if (!link || (hideWhenNone && link === "none")) return null;
  const view = LINK_VIEW[link];
  return <span className={`link-chip tone-${view.tone}`} role="status" data-link={link} title={view.fix ?? undefined}>
    <IconLaptop size={14} />
    <i aria-hidden="true" />
    <b>{view.label}</b>
    {view.fix && <span className="link-fix">{view.fix}</span>}
    {view.action && onSetup && <button type="button" onClick={onSetup}>{view.action.label}</button>}
  </span>;
}
