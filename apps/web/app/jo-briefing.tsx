"use client";
import { useMemo, useState } from "react";
import { briefing, type BriefGo, type BriefLine } from "../lib/briefing";
import type { LocalProject } from "../lib/project-types";
import PushToggle from "./push-toggle";

// 조의 브리핑(내 공방의 맨 위). 조가 프로젝트마다 물어 온 것을 읽어 주고, 줄을 누르면 그 대장간으로 간다.
// 조에게 말을 맡기면 조가 그 프로젝트의 대장에게 들고 간다: 대장의 입력창에 내 말이 적힌 채로 열린다.

const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const STATE = { me: "내 차례", world: "기다리는 중", dalgrak: "달그락 차례", idle: "쉬는 중", done: "끝남" } as const;
const MARK: Record<BriefLine["kind"], string> = { me: "내 차례", late: "늦음", coming: "오는 중", dalgrak: "달그락", idle: "", done: "" };

export default function JoBriefing({ projects, currentId, onGo, onTell }: {
  projects: LocalProject[]; currentId: string | null;
  onGo: (go: BriefGo) => void;
  /** 조에게 맡긴 말: 그 프로젝트의 대장 대화로 가서 입력창에 적어 둔다 */
  onTell: (projectId: string, text: string) => void;
}) {
  const brief = useMemo(() => briefing(projects), [projects]);
  const [text, setText] = useState("");
  const [target, setTarget] = useState<string>(currentId ?? brief.projects[0]?.id ?? "");
  const [open, setOpen] = useState<string | null>(brief.projects.find((p) => p.state === "me")?.id ?? brief.projects[0]?.id ?? null);

  return <section className="jo-brief" aria-label="조의 브리핑">
    <header className="jo-say">
      <img src="/characters/jo/side.webp" alt="" width={44} height={44} />
      <div><b>조</b><p>{brief.greeting}</p></div>
    </header>

    {brief.arrivals.length > 0 && <ul className="jo-arrivals" aria-label="오는 중인 주문">{brief.arrivals.slice(0, 4).map((a, i) => <li key={i} className={a.late ? "late" : ""}>
      <button type="button" onClick={() => onGo({ projectId: a.projectId, room: "main", panel: "ledger" })}><b>{a.expectedAt ? md(a.expectedAt) : "날짜 모름"}</b><span>{a.shop}<small>{a.project}{a.late ? ` · ${a.late}일 지남` : ""}</small></span></button>
    </li>)}</ul>}

    <ul className="jo-projects">{brief.projects.map((p) => { const on = open === p.id; return <li key={p.id} className={"jo-p jo-" + p.state}>
      <button type="button" className="jo-p-head" aria-expanded={on} onClick={() => setOpen(on ? null : p.id)}>
        <span><b>{p.name}</b><small>{p.headline}</small></span>
        <em>{STATE[p.state]}{p.mine > 1 ? ` ${p.mine}` : ""}</em>
      </button>
      {on && <div className="jo-p-body">
        <ul>{p.lines.map((line, i) => <li key={i} className={"jo-l jo-l-" + line.kind}>
          <button type="button" onClick={() => onGo(line.go)}>
            {line.from ? <span className={"agent-dot dot-" + line.from} /> : <span className="jo-dot" />}
            <span><b>{line.text}</b>{line.detail && <small>{line.detail}</small>}</span>
            <em>{MARK[line.kind] ? `${MARK[line.kind]} · ` : ""}{line.go.panel === "ledger" ? "장부" : line.go.panel === "status" ? "작업대" : "대화"} →</em>
          </button>
        </li>)}</ul>
        <p className="jo-foot">{p.finish ? `지금 적힌 일은 ${md(p.finish)}쯤 끝나요.` : "끝나는 날은 아직 셀 수 없어요(날짜가 안 적힌 일이 있어요)."}
          <button type="button" className="jo-chat" onClick={() => onGo({ projectId: p.id, room: "main" })}>대장과 이야기하기</button></p>
      </div>}
    </li>; })}</ul>

    {projects.length > 0 && <form className="jo-tell" onSubmit={(e) => { e.preventDefault(); if (text.trim() && target) { onTell(target, text.trim()); setText(""); } }}>
      <label htmlFor="jo-tell-text">조에게 맡기기 <small>조가 그 프로젝트의 대장에게 전해요</small></label>
      <div className="jo-tell-row">
        {projects.length > 1 && <select aria-label="어느 프로젝트" value={target} onChange={(e) => setTarget(e.target.value)}>{projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}</select>}
        <input id="jo-tell-text" value={text} maxLength={400} placeholder="예: 로드셀이 금요일에 온대" onChange={(e) => setText(e.target.value)} />
        <button className="primary" disabled={!text.trim() || !target}>전하기</button>
      </div>
    </form>}
    <PushToggle compact />
  </section>;
}
