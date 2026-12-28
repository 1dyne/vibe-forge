"use client";
import { LINK_VIEW, type HelperLink } from "../lib/helper-link";
import HelperStart from "./helper-power";
import { IconLaptop } from "./icons";

// 달그락 터미널(연결 앱)의 상태 표시. 작은 점 하나와 짧은 이름, 사람이 할 일이 있을 때만 단추 하나.
// 저절로 풀리는 상태(다시 연결 중·업데이트 중)는 점이 돈다. 다시 연결 중은 컴퓨터를 껐다 켠 것일 수도 있어 켜기 단추를 함께 둔다. 규칙은 lib/helper-link.ts.

export default function HelperLinkChip({ link, onSetup, hideWhenNone = false, name = null, version = null }: { /** 어느 컴퓨터인가 */ name?: string | null; version?: string | null; link: HelperLink | null | undefined; onSetup?: () => void; hideWhenNone?: boolean }) {
  if (!link || (hideWhenNone && link === "none")) return null;
  const view = LINK_VIEW[link];
  return <span className={`link-chip tone-${view.tone}`} role="status" data-link={link} title={view.fix ?? undefined}>
    <IconLaptop size={14} />
    <i aria-hidden="true" />
    <b>{view.label}</b>
    {view.fix && <span className="link-fix">{view.fix}</span>}
    {name && <span className="link-name">{name}</span>}
    {onSetup && (link === "off" || link === "reconnecting") ? <HelperStart version={version} name={name} onSetup={onSetup} /> : view.action && onSetup && <button type="button" onClick={onSetup}>{view.action.label}</button>}
  </span>;
}
