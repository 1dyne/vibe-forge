"use client";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import type { LocalProject } from "../lib/project-types";
import type { WorkbenchItem } from "../lib/workbench";
import { designDoc, docAttention, SECTION_LABEL, type DocAsk, type DocSection, type SectionKey } from "../lib/design-doc";
import AnalysisGraph from "./analysis-chat-card";
import { JoMark } from "./jo-records";

// 설계 정리: 대화 옆에 놓이는 문서 한 장. 대장과는 이야기만 하고, 정리는 조(대장의 조수 까치)가 여기에 받아 적는다.
// 내용은 저장된 프로젝트 데이터로만 만든다(lib/design-doc.ts). 데이터가 없는 구역은 나오지 않는다.
// 기본은 '간단히 보기'다: 맨 위에 사람이 꼭 검토할 것(이번에 바뀐 곳·고칠 것)과 답해 줘야 하는 것(칸)만 두고,
// 구역은 한 줄 요약과 꼭 볼 값만 보인다. 긴 설명·항목·출처·확인하지 못한 것은 '자세히 보기' 스위치를 켜야 나온다.
// 대화의 칩을 누르면 그 구역으로 내려온다(focus).

export type DocFocus = { section: string; nonce: number } | null;
const DETAIL_KEY = "dalgrak_doc_detail";
const MAX_ASKS = 4;

export function DesignDocView({ project, items, changed, focus, busy, onOpenItem, onAction }: {
  project: LocalProject; items: WorkbenchItem[]; changed: Set<string>; focus: DocFocus; busy: boolean;
  onOpenItem: (id: string) => void; onAction: (input: Record<string, unknown>) => void;
}) {
  const sections = designDoc(project);
  const attention = docAttention(project);
  const root = useRef<HTMLDivElement>(null);
  const [detail, setDetail] = useState(false);
  const [allAsks, setAllAsks] = useState(false);
  useEffect(() => { try { setDetail(localStorage.getItem(DETAIL_KEY) === "1"); } catch { /* 저장소 없이도 된다 */ } }, []);
  const toggleDetail = (on: boolean) => { setDetail(on); try { localStorage.setItem(DETAIL_KEY, on ? "1" : "0"); } catch { /* 이번 화면에서만 기억 */ } };
  const go = (key: string, flash: boolean) => {
    const target = root.current?.querySelector<HTMLElement>(`[data-section="${key}"]`);
    if (!target) return;
    target.scrollIntoView({ block: "start", behavior: "auto" });
    if (flash) { target.classList.remove("dd-flash"); void target.offsetWidth; target.classList.add("dd-flash"); }
  };
  useEffect(() => { if (focus) go(focus.section, true); }, [focus?.section, focus?.nonce]);// eslint-disable-line react-hooks/exhaustive-deps
  const find = (target: string) => items.find((i) => i.id === target || i.kind === target);
  // '다음에 할 일'은 맨 위의 '답해 주세요'가 맡는다. '기록'은 자세히 보기에서만.
  const shown = sections.filter((s) => s.key !== "next" && (detail || s.key !== "log"));
  const changedHere = shown.filter((s) => changed.has(s.key));
  const asks = allAsks ? attention.asks : attention.asks.slice(0, MAX_ASKS);
  const nothing = !changedHere.length && !attention.review.length && !attention.asks.length;
  return <div className={`design-doc${detail ? " is-detail" : ""}`} ref={root}>
    <header className="dd-top">
      <div className="dd-by"><JoMark size={22} /><span>조가 받아 적은 설계 정리</span>
        <label className="dd-switch"><input type="checkbox" role="switch" checked={detail} onChange={(e) => toggleDetail(e.target.checked)} /><i aria-hidden="true" /><span>자세히 보기</span></label>
      </div>
      <h3>{project.name}</h3>
    </header>

    <section className="dd-attention" aria-label="확인하고 답할 것">
      {nothing && <p className="dd-clear">지금 확인하거나 답할 것은 없어요.</p>}
      {(changedHere.length > 0 || attention.review.length > 0) && <div className="dd-box dd-review">
        <h4>확인해 주세요</h4>
        {changedHere.length > 0 && <p className="dd-changed">방금 바뀐 곳 {changedHere.map((s) => <button type="button" key={s.key} onClick={() => go(s.key, true)}>{s.label}</button>)}</p>}
        {attention.review.length > 0 && <ul>{attention.review.map((r) => <li key={r.key}><b>{r.title}</b><span>{r.text}</span>{r.section && <button type="button" className="dd-jump" onClick={() => go(r.section!, true)}>{SECTION_LABEL[r.section as SectionKey]} 보기</button>}</li>)}</ul>}
      </div>}
      {attention.asks.length > 0 && <div className="dd-box dd-asks">
        <h4>답해 주세요 <em>{attention.asks.length}</em></h4>
        <ul>{asks.map((a) => <li key={a.key}><AskRow ask={a} busy={busy} onAction={onAction} /></li>)}</ul>
        {attention.asks.length > MAX_ASKS && <button type="button" className="dd-more" onClick={() => setAllAsks(!allAsks)}>{allAsks ? "접기" : `나머지 ${attention.asks.length - MAX_ASKS}개 더 보기`}</button>}
      </div>}
    </section>

    {shown.map((s) => <Section key={s.key} section={s} detail={detail} changed={changed.has(s.key)} find={find} onOpenItem={onOpenItem} />)}
    {!detail && <p className="dd-foot">항목 전체, 출처, 확인하지 못한 것은 위의 <b>자세히 보기</b>를 켜면 나와요.</p>}
  </div>;
}

/** 사람이 답해 줘야 하는 것 하나. 빌드 시작은 단추, 할 일은 답을 적는 칸 */
function AskRow({ ask, busy, onAction }: { ask: DocAsk; busy: boolean; onAction: (input: Record<string, unknown>) => void }) {
  const [text, setText] = useState("");
  if (ask.kind === "build_start") return <><b>{ask.title}</b><p>{ask.text}</p><div className="dd-ask-actions"><button type="button" className="primary" disabled={busy} onClick={() => onAction({ action: "build_start" })}>빌드 시작</button></div></>;
  if (ask.kind === "card") return <><b>{ask.title}</b><p>{ask.text}</p><p className="dd-hint">대화 위쪽의 '내 차례' 카드에서 답할 수 있어요.</p></>;
  return <><b>{ask.title}</b><p>{ask.text}</p>
    <div className="dd-ask-input"><textarea rows={1} aria-label={`${ask.title} 답`} placeholder="여기에 답을 적어요" value={text} maxLength={3000} onChange={(e) => setText(e.target.value)} />
      <button type="button" className="primary" disabled={busy || !text.trim()} onClick={() => { onAction({ action: "evidence", taskId: ask.taskId, text: text.trim() }); setText(""); }}>보내기</button>
      <button type="button" disabled={busy} title="답하지 않고 넘어가요. 기록에는 '건너뜀'으로 남아요" onClick={() => onAction({ action: "task_mark", taskId: ask.taskId, mark: "skipped", ...(text.trim() ? { note: text.trim() } : {}) })}>건너뛰기</button></div></>;
}

function Section({ section: s, detail, changed, find, onOpenItem, children }: { section: DocSection; detail: boolean; changed: boolean; find: (target: string) => WorkbenchItem | undefined; onOpenItem: (id: string) => void; children?: ReactNode }) {
  const links = s.links.map((l) => ({ label: l.label, item: find(l.target) })).filter((l) => l.item);
  const facts = detail ? s.facts : s.facts.filter((f) => !f.detail);
  // 간단히 보기: 한 줄 요약(brief)이 있으면 그것만, 없으면 lead. 자세히 보기: lead 전체
  const lead = detail ? s.lead : s.brief ?? s.lead;
  return <section className={`dd-section${changed ? " changed" : ""}`} id={`dd-${s.key}`} data-section={s.key} aria-labelledby={`dd-title-${s.key}`}>
    <h4 id={`dd-title-${s.key}`}>{s.title}{changed && <em className="dd-new">방금 바뀜</em>}</h4>
    {lead && <p className="dd-lead">{lead}</p>}
    {detail && s.brief && s.lead && <p className="dd-brief">{s.brief}</p>}
    {s.graph && <AnalysisGraph card={s.graph} />}
    {facts.length > 0 && <dl className="dd-facts">{facts.map((f, i) => <div key={i} className={f.flag ?? ""}><dt>{f.label}</dt><dd>{f.value}</dd></div>)}</dl>}
    {detail && <>
      {s.key === "analysis" && s.lines.length > 0 && <p className="dd-sub">이게 채워지면 더 쉬워져요</p>}
      {s.lines.length > 0 && <ul className="dd-lines">{s.lines.map((l, i) => <li key={i}>
        <div className="dd-line-head"><b>{l.title}</b>{l.meta && <span>{l.meta}</span>}</div>
        {l.text && <p>{l.text}</p>}
        {l.url && <a href={l.url} target="_blank" rel="noopener noreferrer nofollow">출처: {l.urlLabel}</a>}
      </li>)}</ul>}
      {s.unknowns.length > 0 && <details className="dd-unknowns"><summary>확인하지 못한 것 {s.unknowns.length}건</summary><ul>{s.unknowns.map((u, i) => <li key={i}>{u}</li>)}</ul></details>}
    </>}
    {s.notes.map((n, i) => <p className="dd-note" key={i}>{n}</p>)}
    {children}
    {links.length > 0 && <div className="dd-links">{links.map((l) => <button type="button" key={l.item!.id + l.label} onClick={() => onOpenItem(l.item!.id)}>{l.label}</button>)}</div>}
  </section>;
}
