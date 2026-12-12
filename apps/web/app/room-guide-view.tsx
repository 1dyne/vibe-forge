"use client";
import type { ReactNode } from "react";
import type { RoomGuide } from "../lib/room-guide";
import type { AgentId } from "../lib/project-types";

// 대장간의 안내 (lib/room-guide.ts). 맨 위에는 달그락의 자기소개, 맨 아래에는 지금 사람에게 필요한 것:
// 달그락이 묻는 것, 가야 할 곳, 기다리는 동안 할 수 있는 일. 맡긴 일의 목록은 접어 둔다.

type Names = (room: AgentId) => string;

/** 대화 맨 위: 이 달그락이 누구이고, 여기서 무슨 일을 하고, 무엇을 보면 되는지 */
export function RoomIntro({ guide, name, avatar, onOpenItem, onGo, busy }: { guide: RoomGuide; name: Names; avatar: ReactNode; onOpenItem: (itemId: string) => void; onGo: (room: AgentId) => void; busy: boolean }) {
  const { intro } = guide;
  return <article className={"chat-message assistant room-intro agent-" + guide.room} aria-label={name(guide.room) + "의 소개"}>
    {avatar}
    <div className="message-body">
      <div className="message-meta"><strong>{name(guide.room)}</strong><small className="room-intro-tag">소개</small></div>
      <p>{intro.who}</p>
      <p>{intro.does}</p>
      {intro.files.length > 0 && <p className="room-intro-files"><span>먼저 보면 좋은 파일</span>{intro.files.map((f) => <button key={f.itemId} type="button" onClick={() => onOpenItem(f.itemId)}>{f.label}</button>)}</p>}
      <p className="room-intro-now">{intro.now}{guide.next && <button type="button" className="go-room" disabled={busy} onClick={() => onGo(guide.next!.room)}><span className={"agent-dot dot-" + guide.next.room} />{name(guide.next.room)}에게 가기 →</button>}</p>
    </div>
  </article>;
}

/** 대화 맨 아래: 지금 사람에게 필요한 것 */
export function RoomNow({ guide, name, busy, live, askCard, onGo, onStart }: {
  guide: RoomGuide; name: Names; busy: boolean; live: AgentId[];
  /** 이 대장간의 '내 차례' 카드 하나를 답하는 칸과 함께 그린다 */
  askCard: (cardId: string) => ReactNode;
  onGo: (room: AgentId) => void;
  /** 그 달그락에게 그 일을 시작하라고 보낸다(다른 대장간이면 거기로 옮겨서) */
  onStart: (room: AgentId, title: string) => void;
}) {
  const here = guide.room;
  const hasAny = guide.asks.length || guide.elsewhere.length || guide.next || guide.meanwhile.length || guide.assigned.length;
  if (!hasAny) return null;
  const shown = guide.meanwhile.slice(0, 5);
  return <section className="room-now" aria-label="지금 할 것">
    {guide.asks.length > 0 && <div className="room-now-block"><h4>{name(here)}이 물어봐요</h4>{guide.asks.map((id) => askCard(id))}</div>}
    {guide.elsewhere.length > 0 && <div className="room-now-block"><h4>다른 달그락이 물어봐요</h4><ul className="room-now-list">{guide.elsewhere.map((e) => <li key={e.room}>
      <span className={"agent-dot dot-" + e.room} /><div><b>{name(e.room)}{e.count > 1 ? ` · ${e.count}개` : ""}</b><p>{e.ask}</p></div>
      <button type="button" className="go-room" disabled={busy} onClick={() => onGo(e.room)}>답하러 가기 →</button></li>)}</ul></div>}
    {!guide.asks.length && !guide.elsewhere.length && guide.next && <div className="room-now-block"><h4>다음은 여기예요</h4><ul className="room-now-list"><li>
      <span className={"agent-dot dot-" + guide.next.room} /><div><b>{name(guide.next.room)}</b><p>{guide.next.why}</p></div>
      <button type="button" className="go-room" disabled={busy} onClick={() => onGo(guide.next!.room)}>가기 →</button></li></ul></div>}
    {guide.meanwhile.length > 0 && <div className="room-now-block meanwhile"><h4>기다리는 동안 먼저 할 수 있어요</h4>
      <p className="room-now-wait">기다리는 것: {guide.waitingFor.slice(0, 3).map((w) => w.label + (w.expectedAt ? ` (${w.expectedAt} 예정)` : "")).join(", ")}{guide.waitingFor.length > 3 ? ` 외 ${guide.waitingFor.length - 3}개` : ""}</p>
      <ul className="room-now-list">{shown.map((c) => <li key={c.cardId}>
        <span className={"agent-dot dot-" + c.room} /><div><b>{c.title}</b><p>{name(c.room)}{live.includes(c.room) ? " · 작업 중" : ""}</p></div>
        <button type="button" className="go-room" disabled={busy || live.includes(c.room)} onClick={() => onStart(c.room, c.title)}>{c.room === here ? "시작시키기" : "가서 시작시키기 →"}</button></li>)}</ul></div>}
    {guide.assigned.length > 0 && <details className="room-now-assigned"><summary>{name(here)}이 맡은 일 {guide.assigned.length}개</summary><ul className="room-now-list">{guide.assigned.map((c) => <li key={c.cardId}>
      <div><b>{c.title}</b><p>{live.includes(here) && c.startable ? "달그락 작업 중" : c.state}</p></div>
      {c.startable && !shown.some((m) => m.cardId === c.cardId) && <button type="button" className="go-room" disabled={busy || live.includes(here)} onClick={() => onStart(here, c.title)}>시작시키기</button>}</li>)}</ul></details>}
  </section>;
}
