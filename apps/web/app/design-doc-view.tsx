"use client";
import { useEffect, useRef } from "react";
import type { ReactNode } from "react";
import type { LocalProject } from "../lib/project-types";
import type { WorkbenchItem } from "../lib/workbench";
import { designDoc, type DocSection } from "../lib/design-doc";
import { gateState } from "../lib/analysis";
import AnalysisGraph from "./analysis-chat-card";

// 설계 정리: 대화 옆에 놓이는 문서 한 장. 대화는 이야기만 하고, 바뀌는 설계는 여기서 제자리에서 고쳐진다.
// 내용은 저장된 프로젝트 데이터로만 만든다(lib/design-doc.ts). 데이터가 없는 구역은 나오지 않는다.
// 가장 최근 턴에 바뀐 구역에는 '방금 바뀜' 표시가 붙는다. 대화의 칩을 누르면 그 구역으로 내려온다(focus).

export type DocFocus = { section: string; nonce: number } | null;

export function DesignDocView({ project, items, changed, focus, busy, onOpenItem, onAction }: {
  project: LocalProject; items: WorkbenchItem[]; changed: Set<string>; focus: DocFocus; busy: boolean;
  onOpenItem: (id: string) => void; onAction: (input: Record<string, unknown>) => void;
}) {
  const sections = designDoc(project);
  const root = useRef<HTMLDivElement>(null);
  const go = (key: string, flash: boolean) => {
    const target = root.current?.querySelector<HTMLElement>(`[data-section="${key}"]`);
    if (!target) return;
    target.scrollIntoView({ block: "start", behavior: "auto" });
    if (flash) { target.classList.remove("dd-flash"); void target.offsetWidth; target.classList.add("dd-flash"); }
  };
  useEffect(() => { if (focus) go(focus.section, true); }, [focus?.section, focus?.nonce]);// eslint-disable-line react-hooks/exhaustive-deps
  const find = (target: string) => items.find((i) => i.id === target || i.kind === target);
  const canStart = gateState(project) === "need_person";
  return <div className="design-doc" ref={root}>
    <header className="dd-top">
      <h3>{project.name}</h3>
      {sections.length > 2 && <nav className="dd-nav" aria-label="구역으로 가기">{sections.map((s) => <button type="button" key={s.key} className={changed.has(s.key) ? "changed" : ""} onClick={() => go(s.key, false)}>{s.label}</button>)}</nav>}
    </header>
    {sections.map((s) => <Section key={s.key} section={s} changed={changed.has(s.key)} find={find} onOpenItem={onOpenItem}>
      {s.key === "analysis" && canStart && <div className="dd-start"><button type="button" className="primary" disabled={busy} onClick={() => onAction({ action: "build_start" })}>빌드 시작</button><span>바꿀 것이 있으면 누르기 전에 말해 주세요.</span></div>}
    </Section>)}
  </div>;
}

function Section({ section: s, changed, find, onOpenItem, children }: { section: DocSection; changed: boolean; find: (target: string) => WorkbenchItem | undefined; onOpenItem: (id: string) => void; children?: ReactNode }) {
  const links = s.links.map((l) => ({ label: l.label, item: find(l.target) })).filter((l) => l.item);
  return <section className={`dd-section${changed ? " changed" : ""}`} id={`dd-${s.key}`} data-section={s.key} aria-labelledby={`dd-title-${s.key}`}>
    <h4 id={`dd-title-${s.key}`}>{s.title}{changed && <em className="dd-new">방금 바뀜</em>}</h4>
    {s.lead && <p className="dd-lead">{s.lead}</p>}
    {s.graph && <AnalysisGraph card={s.graph} />}
    {s.facts.length > 0 && <dl className="dd-facts">{s.facts.map((f, i) => <div key={i} className={f.flag ?? ""}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
    {s.key === "analysis" && s.lines.length > 0 && <p className="dd-sub">이게 채워지면 더 쉬워져요</p>}
    {s.lines.length > 0 && <ul className="dd-lines">{s.lines.map((l, i) => <li key={i}>
      <div className="dd-line-head"><b>{l.title}</b>{l.meta && <span>{l.meta}</span>}</div>
      {l.text && <p>{l.text}</p>}
      {l.url && <a href={l.url} target="_blank" rel="noopener noreferrer nofollow">출처: {l.urlLabel} ↗</a>}
    </li>)}</ul>}
    {s.notes.map((n, i) => <p className="dd-note" key={i}>{n}</p>)}
    {children}
    {links.length > 0 && <div className="dd-links">{links.map((l) => <button type="button" key={l.item!.id + l.label} onClick={() => onOpenItem(l.item!.id)}>{l.label} →</button>)}</div>}
  </section>;
}
