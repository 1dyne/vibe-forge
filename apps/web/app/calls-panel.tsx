"use client";
import { useEffect, useRef, useState } from "react";
import type { HelperAsk } from "../lib/helper-asks";
import { newCalls, noticeFrom, type Call } from "../lib/calls";
import { TAB_NAME, type TabId } from "../lib/forge-tabs";
import type { LocalProject } from "../lib/project-types";
import { askTitle } from "./helper-asks";
import { IconChevron, IconClose, IconHand } from "./icons";

// '내 차례' 한곳: 달그락이 사람의 확인을 기다리는 것 전부(lib/calls.ts)와, 연결 앱이 묻는 허락.
// 한 줄에 하나. 막는 것부터. 누르면 그 자리로 가거나, 그 자리에서 답한다. 소식은 여기에 두지 않는다.
export type ProjectCalls = { project: LocalProject; calls: Call[] };

export function CallsPanel({ groups, asks, onGo, onAsk, onClose }: { groups: ProjectCalls[]; asks: HelperAsk[]; onGo: (project: LocalProject, call: Call) => void; /** 접어 둔 허락 물음을 다시 띄운다 */ onAsk: () => void; onClose: () => void }) {
  const count = groups.reduce((n, g) => n + g.calls.length, 0) + asks.length;
  return <div className="modal-backdrop" onClick={onClose}><section className="profile-modal workshop-modal calls-modal" role="dialog" aria-modal="true" aria-label="내 차례" onClick={(e) => e.stopPropagation()}><header><h2>내 차례{count > 0 && <em className="turn-badge">{count}</em>}</h2><button className="icon-button" aria-label="닫기" onClick={onClose}><IconClose /></button></header>
    {count === 0 && <p className="muted calls-empty">확인할 것 없음</p>}
    {asks.length > 0 && <div className="workshop-group"><h3>내 컴퓨터</h3><ul className="calls-list">{asks.map((a) => <li key={a.id}><button onClick={onAsk}><span><b>{askTitle(a)} 허락</b></span>{a.projectName && <em>{a.projectName}</em>}<IconChevron /></button></li>)}</ul></div>}
    {groups.map(({ project, calls }) => <div key={project.id} className="workshop-group"><h3>{project.name}</h3><ul className="calls-list">{calls.map((call) => <li key={call.id}><button onClick={() => onGo(project, call)}><span><b>{call.label}</b>{call.detail && <small>{call.detail}</small>}</span><em>{call.target === "reply" ? "대화" : TAB_NAME[call.tab]}</em><IconChevron /></button></li>)}</ul></div>)}
  </section></div>;
}

const NOTICE_MS = 12_000;
/** 다른 것을 보는 동안 새로 온 확인: 위에 한 줄로 잠깐. 누르면 그 자리로 간다. 이미 보이는 것은 알리지 않는다 */
export function CallNotice({ ready, groups, here, quiet, onGo }: { /** 바뀔 때마다 떠 있는 알림을 거둔다(목록을 열었거나 그 자리로 갔다) */ quiet?: string; /** 프로젝트를 다 읽었다. 처음 있던 것은 새로 온 것이 아니다 */ ready: boolean; groups: ProjectCalls[]; here: { projectId: string | null; tab: TabId; tabShown: boolean; chatShown: boolean }; onGo: (project: LocalProject, call: Call) => void }) {
  const known = useRef<Set<string> | null>(null), [shown, setShown] = useState<string | null>(null);
  const all = groups.flatMap((g) => g.calls.map((call) => ({ key: `${g.project.id}/${call.id}`, project: g.project, call })));
  const stamp = all.map((x) => x.key).join("|");
  useEffect(() => {
    if (!ready) return;
    const fresh = newCalls(known.current, all, here);
    known.current = new Set(all.map((x) => x.key));
    if (fresh[0]) setShown(fresh[0].key);
  }, [ready, stamp]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setShown(null); }, [quiet]);
  useEffect(() => { if (!shown) return; const timer = setTimeout(() => setShown(null), NOTICE_MS); return () => clearTimeout(timer); }, [shown]);
  const now = all.find((x) => x.key === shown);
  return <div className="call-notice-slot" aria-live="polite">{now && <div className="call-notice" role="status">
    <button type="button" className="call-notice-go" onClick={() => { setShown(null); onGo(now.project, now.call); }}><IconHand size={18} /><b>{now.call.label}</b>{now.project.id !== here.projectId && <small>{noticeFrom(now.project.name)}</small>}<span>보기</span></button>
    <button type="button" className="call-notice-shut" aria-label="알림 닫기" onClick={() => setShown(null)}><IconClose /></button>
  </div>}</div>;
}
