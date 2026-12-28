"use client";
import { tintForm } from "../lib/filament/filament";
import { currentMockup } from "../lib/shape/current";
import { docName } from "./docs-panel";
import { plainChecks } from "../lib/check-plain";
import { checkMockup } from "../lib/mockup";
import { housingParts, printNotes } from "../lib/mockup-export";
import { FINISH_ROUTES } from "../lib/tools/finish-labels";
import { useEffect, useRef, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import type { WorkbenchItem } from "../lib/workbench";
import { workbenchDownloadUrl } from "../lib/workbench";
import { AGENTS, agentName, workflowFor } from "../lib/workflow";
import { CircuitView, MockupView, TaskView } from "./artifact-views";
import { AssemblyView } from "./assembly-view";
import { wholeByShape } from "../lib/body/plan";
import { printUrl } from "../lib/shape-mesh";
import { mockupItem, type ResultId, type ResultRow } from "../lib/results";
import PreciseMockup from "./precise-mockup";
import CircuitReading from "./circuit-reading";
import { HousingView } from "./housing-view";
import { HousingBanner, HousingDecide } from "./housing-decide";
import { ChangeSticker } from "./change-sticker";
import { HistoryList, PowerView, SafetyView, TestView } from "./plan-views";
import { ContractView } from "./contract-view";
import { DesignChecksView } from "./design-checks-view";
import { provisionalReasons } from "../lib/provisional";
import PartsView from "./parts-view";
import QaView from "./qa-view";
import AssemblyCheck, { ComputerAssembly } from "./assembly-check";
import { assemblyDocSteps } from "../lib/build-guide/computer";
import { ScopeView } from "./scope-view";
import CodeView from "./code-view";
import { OriginPill, ReferenceView } from "./reference-view";
import { UploadsView } from "./uploads-view";
import { HandFilesView } from "./hand-files-view";
import { originMarks } from "../lib/reference-build/core";
import DeviceView from "./device-view";
import { DesignDocView, type DocFocus } from "./design-doc-view";
import { ConceptView } from "./concept-view";

/**
 * '글로 보기'에 보일 글. 표로 만들어 둔 문서(부품목록 등)는 태그를 벗겨 줄글로 보인다:
 * 사람이 읽는 화면에 <tr>, <td> 같은 기호를 그대로 내보이지 않는다.
 */
export function plainSource(content: string): string {
  if (!/<!doctype html|<\/?(table|tr|td|th|p|div|h[1-6]|ul|ol|li|small|strong|b|br|span|section|a)\b[^>]*>/i.test(content)) return content;
  return content
    .replace(/<!--[\s\S]*?-->/g, "").replace(/<(style|script|title|head)\b[^>]*>[\s\S]*?<\/\1>/gi, "")
    .replace(/<(br|hr)\s*\/?>/gi, "\n").replace(/<\/(td|th)>\s*(?=<(td|th))/gi, " · ").replace(/<\/(tr|p|div|h[1-6]|li|table|section|ul|ol|thead|tbody)>/gi, "\n").replace(/<li[^>]*>/gi, "- ")
    .replace(/<[^>]+>/g, "").replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&#39;/g, "'")
    .replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").replace(/[ \t]{2,}/g, " ").trim();
}

export default function WorkbenchPanel({ project, items, selected, busy, onSelect, onClose, onAction, ownerName, newMarks = [], shortNames = false, connectorOnly = false, onProject, onHide, docChanged, docFocus = null, onBoard, results, onResult }: {
  /** 결과 넷: 문서를 보는 동안에도 맨 앞에 있다 */ results?: ResultRow[]; onResult?: (id: ResultId) => void;
  /** 설계 정리: 가장 최근 턴에 바뀐 구역과, 대화의 칩이 가리킨 구역 */ docChanged?: Set<string>; docFocus?: DocFocus;
  /** 휴대폰: 파일을 보다가 바로 대화(승인 단추가 있는 곳)로 돌아간다 */ onHide?: () => void;
  project: LocalProject; items: WorkbenchItem[]; selected: string; busy: boolean; connectorOnly?: boolean; ownerName: string; newMarks?: string[]; shortNames?: boolean;
  /** 사람이 직접 한 일(QA·문제·완성)로 바뀐 프로젝트를 화면에 반영한다 */ onProject?: (project: LocalProject) => void;
  onSelect: (id: string) => void; onClose: () => void; onAction: (input: Record<string, unknown>) => void;
  /** 작업 카드·배송 기록처럼 작업대(board)에 사람이 직접 적는 일 */ onBoard?: (body: Record<string, unknown>) => Promise<void> | void;
}) {
  const item = items.find(i => i.id === selected) ?? items[0];
  const mockup = project ? currentMockup(project) : undefined;
  const [sourceItem, setSourceItem] = useState<string | null>(null);
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => { tabs.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [item?.id]);
  if (!item) return null;
  const source = sourceItem === item.id;
  const workflow = workflowFor(project);
  const hasPreview = ["design", "concept", "scope", "reference", "uploads", "files", "mockup", "finish", "product", "assembly", "housing", "power", "tests", "qa", "safety", "contract", "device", "circuit", "cad", "bom", "tasks", "record", "code"].includes(item.kind) || item.mimeType.startsWith("text/html");
  const downloadUrl = workbenchDownloadUrl(project.id, item.id);
  function select(id: string) { setSourceItem(null); onSelect(id); }
  return <aside className="artifact-panel" id="workbench-panel" data-tour="workbench" aria-label="문서">
    <header className="artifact-header"><div><button className="back-to-status" onClick={onClose}>← 문서</button><h2 className="viewer-title">{docName(item)}</h2></div><div className="workbench-header-actions">{onHide && <button className="to-chat" onClick={onHide}>닫기</button>}<span className="revision" title="설계가 바뀐 횟수">{project.designRevision}번째 고침</span></div></header>
    {/* 파일이 하나뿐이면 탭 줄은 파일명을 한 번 더 보여줄 뿐이라, 아래 도구줄에만 이름을 둔다. */}
    {results && onResult && <nav className="result-strip" aria-label="결과">{results.map((r) => <button key={r.id} type="button" data-there={r.there} aria-pressed={r.id === "mockup" && item.id === mockupItem(items)} onClick={() => onResult(r.id)}>{r.name}</button>)}</nav>}
    {items.length > 1 && <div ref={tabs} className="artifact-tabs" role="tablist" aria-label="작업물 파일" onKeyDown={e => {
      const index = items.findIndex(i => i.id === item.id);
      let next = index;
      if (e.key === "ArrowRight") next = (index + 1) % items.length;
      else if (e.key === "ArrowLeft") next = (index - 1 + items.length) % items.length;
      else if (e.key === "Home") next = 0;
      else if (e.key === "End") next = items.length - 1;
      else return;
      e.preventDefault(); select(items[next].id);
      (e.currentTarget.querySelectorAll<HTMLButtonElement>("[role=tab]")[next])?.focus();
    }}>{items.map(i => <button key={i.id} id={`workbench-tab-${i.id}`} role="tab" aria-controls="workbench-content" tabIndex={item.id === i.id ? 0 : -1} aria-selected={item.id === i.id} className={(item.id === i.id ? "active" : "") + (newMarks.includes("item:" + i.id) ? " is-new" : "")} title={i.filename} onClick={() => select(i.id)}>{i.label}</button>)}</div>}
    {/* 탭이 보일 때는 그 탭이 곧 파일명이라 여기서는 비운다(자리는 지켜 버튼 정렬을 유지). */}
    {item.kind !== "code" && <div className="file-toolbar"><span>{items.length > 1 ? "" : item.label}</span>{hasPreview && <button aria-pressed={source} onClick={() => setSourceItem(source ? null : item.id)}>{source ? "보기 좋게" : "글로 보기"}</button>}<a href={downloadUrl} download={item.filename} title="이 문서를 파일로 저장해요">내려받기 ↓</a></div>}
    <div className="artifact-content" id="workbench-content" role="tabpanel" tabIndex={0} aria-labelledby={`workbench-tab-${item.id}`}>
      {["product", "plan", "circuit", "cad", "assembly", "bom"].includes(item.kind) && <ChangeSticker reasons={provisionalReasons(project)} />}
      {source || !hasPreview ? <pre className="file-source">{plainSource(item.content)}</pre> : <>
        {item.kind === "circuit" && project.build && <><div className="artifact-title"><span className="pill">회로 초안</span><h3>{project.build.blueprint.title}</h3></div><CircuitView blueprint={project.build.blueprint} />{(() => { const { open, passed } = plainChecks(project.build.checks, project.build.blueprint.components.map(c => `${c.type} ${c.valueOrModel}`).join(" ")); const VERDICT = { pass: "문제없음", unknown: "확인 필요", fail: "고칠 것" } as const; return <>
          {open.length > 0 && <div className="check-list">{open.map(c => <div key={c.id} className={c.verdict}><span>{c.verdict === "unknown" ? "?" : "!"}</span><p>{c.line}</p></div>)}</div>}
          <p className="check-passed"><span>✓</span> 확인 {passed.length}개 통과{open.length ? ` · 볼 것 ${open.length}개` : ""}</p>
          <details className="check-raw"><summary>자세히</summary>
            <ul>{[...open, ...passed].map(c => <li key={c.id}><b>{VERDICT[c.verdict]}</b> {c.raw} <code>{c.id}</code></li>)}</ul>
            <p>{project.build.evaluator.summary}</p>{[project.build.evaluator.hw, project.build.evaluator.sw].map((v, i) => v.findings.length ? <p key={i}><span className={`pill ${v.verdict}`}>{i ? "코드" : "회로"} · {VERDICT[v.verdict as keyof typeof VERDICT] ?? "확인 필요"}</span> {v.findings.join(" ")}</p> : null)}
          </details></>; })()}</>}
        {item.kind === "circuit" && project.build && <CircuitReading blueprint={project.build.blueprint} />}
        {item.kind === "circuit" && project.build && <DesignChecksView project={project} which={["wiring"]} />}
        {item.kind === "mockup" && mockup && <><div className="artifact-title"><span className="pill">정밀 목업</span><h3>{mockup.title}</h3></div><p className="pm-summary">{mockup.summary}</p><PreciseMockup spec={mockup} projectId={project.id} /><PrintFiles project={project} /><DesignChecksView project={project} which={["print"]} /></>}
        {item.kind === "finish" && project.designFinish && <FinishView project={project} onAction={onAction} busy={busy} />}
        {item.kind === "product" && project.productForm && <><div className="artifact-title"><span className="pill">{project.productForm.partsOnly ? "부품 배치 (임시)" : "완성품 미리보기"}</span><h3>{project.name}</h3></div><HousingBanner project={project} onAction={onAction} busy={busy} /><MockupView projectId={project.id} blueprint={project.build?.blueprint ?? { title: project.name, board: "", supplyVoltage: 5, components: [], nets: [], enclosure: { widthMm: 40, depthMm: 40, heightMm: 40, wallMm: 2 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] }} form={project.productForm && tintForm(project, project.productForm)} /><HousingDecide project={project} /></>}
        {item.kind === "reference" && <ReferenceView project={project} onProject={onProject} connectorOnly={connectorOnly} />}
        {item.kind === "files" && <HandFilesView project={project} onProject={onProject} />}
        {item.kind === "uploads" && <UploadsView project={project} onProject={onProject} connectorOnly={connectorOnly} />}
        {(item.kind === "circuit" || item.kind === "plan" || item.kind === "product") && project.referenceBuild?.applied && <p className="origin-line"><OriginPill on={originMarks(project)[item.kind === "circuit" ? "circuit" : item.kind === "plan" ? "buildPlan" : "productForm"]} />{originMarks(project)[item.kind === "circuit" ? "circuit" : item.kind === "plan" ? "buildPlan" : "productForm"] ? " 공개된 원작에서 들여온 그대로예요. 달그락이 새로 설계하지 않았어요. 자세한 것은 '원작과출처'에 있어요." : " 원작에서 들여온 뒤 바뀌었어요. 달라진 곳은 '원작과출처'에 있어요."}</p>}
        {item.kind === "design" && <DesignDocView project={project} items={items} changed={docChanged ?? new Set()} focus={docFocus} busy={busy} onOpenItem={select} onAction={onAction} />}
        {item.kind === "concept" && <ConceptView project={project} />}
        {item.kind === "scope" && <ScopeView project={project} onAction={onAction} busy={busy} connectorOnly={connectorOnly} />}
        {item.kind === "code" && <CodeView project={project} onProject={onProject} connectorOnly={connectorOnly} />}
        {item.kind === "contract" && <ContractView project={project} onAction={onAction} busy={busy} />}
        {item.kind === "device" && <DeviceView project={project} onProject={onProject} />}
        {item.kind === "power" && project.power && <PowerView project={project} />}
        {item.kind === "tests" && project.testPlan && <TestView project={project} onAction={onAction} busy={busy} />}
        {item.kind === "safety" && project.safety && <SafetyView project={project} onAction={onAction} busy={busy} />}
        {item.kind === "housing" && project.housing && project.productForm && <><HousingBanner project={project} onAction={onAction} busy={busy} /><HousingView project={project} /><HousingDecide project={project} /><DesignChecksView project={project} which={["print", "tolerance"]} /></>}
        {item.kind === "qa" && onProject && <QaView project={project} onProject={onProject} connectorOnly={connectorOnly} />}
        {item.kind === "assembly" && project.assembly && assemblyDocSteps(project) && <ComputerAssembly project={project} />}
        {item.kind === "assembly" && project.assembly && !assemblyDocSteps(project) && <AssemblyCheck project={project} />}
        {item.kind === "assembly" && project.assembly && !assemblyDocSteps(project) && <AssemblyView project={project} busy={busy} onAction={onAction} connectorOnly={connectorOnly} />}
        {item.kind === "cad" && project.build && <><div className="artifact-title"><span className="pill">치수 기반 3D</span><h3>{project.name}</h3></div><MockupView projectId={project.id} blueprint={project.build.blueprint} /></>}
        {item.kind === "bom" && <PartsView project={project} busy={busy} onAction={onAction} onBoard={onBoard} />}
        {item.kind === "tasks" && <TaskView project={project} onAction={onAction} busy={busy} ownerName={ownerName} newMarks={newMarks} shortNames={shortNames} />}
        {item.kind === "record" && <><h3>팀 공통 기록</h3>{workflow.sharedUpdates.map(u => <article className="shared-record" key={u.id}><span className="pill">{agentName(u.agent,shortNames)}</span><p>{u.text}</p><small>{new Date(u.createdAt).toLocaleString("ko-KR")}</small></article>)}<HistoryList project={project} onAction={onAction} busy={busy} /></>}
        {(item.kind === "file" || item.kind === "plan") && item.mimeType.startsWith("text/html") && <iframe title={item.filename} className="file-preview" sandbox="" referrerPolicy="no-referrer" srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">${item.content}`} />}
      </>}
    </div>
    <footer className="artifact-footer"><span>● 저장됨</span><button disabled={busy} onClick={() => onAction({ action: "reopen" })}>설계 다시 논의</button></footer>
  </aside>;
}

// 정밀 목업에서 바로 나오는 출력용 파일. 검사에 실패한 채로 뽑지 않게 먼저 알린다.
export function PrintFiles({ project }: { project: LocalProject }) {
  const spec = currentMockup(project);
  if (!spec) return null;
  const parts = housingParts(spec);
  if (!parts.length || wholeByShape(project)) return null; // 몸체를 직접 만든 조각으로 뽑으면 상자로 셈한 파일은 내주지 않는다(lib/workbench.ts)
  const report = checkMockup(spec);
  const notes = printNotes(spec);
  const stem = project.name.replace(/[\\/:*?"<>|\r\n]/g, "-").slice(0, 80) || "project";
  const href = (id: string) => `/api/projects/${project.id}/workbench/${encodeURIComponent(id)}`;
  return <section className="print-files" aria-label="출력용 파일">
    <h4>출력용 파일</h4>
    {report.failed.length > 0 && <p className="print-warn">검사에서 고칠 것이 {report.failed.length}개 남아 있어요. 그대로 뽑으면 안 맞을 수 있어요.</p>}
    <p className="muted">위 목업 그대로, 구멍까지 뚫린 한 덩어리로 나와요. 받은 STL을 슬라이서(Bambu Studio, Cura 등)에 그대로 올리면 돼요.</p>
    <ul>{parts.map((part) => { const file = part.solids.find((x) => x.shape === "mesh"); /* 파일로 된 부위는 그 파일을 그대로 준다 */ return <li key={part.id}><a href={file?.shape === "mesh" ? printUrl(project.id, file) : href(`mockup:${part.id}:stl`)} download>{part.name}{file?.shape === "mesh" && file.from === "upload" ? "" : " · STL"}</a></li>; })}</ul>
    <p className="muted">직접 다듬고 싶다면: <a href={href("mockup:scad")} download>OpenSCAD 파일</a> · <a href={href("mockup:cadquery")} download>CadQuery 파일</a> <small>({stem})</small></p>
    {notes.length > 0 && <><h5>뽑기 전에 확인할 것</h5><ul className="print-notes">{notes.map((note, i) => <li key={i}>{note}</li>)}</ul></>}
    <p className="muted"><small>첫 출력은 맞춤 확인용이에요. 안 맞는 곳을 재서 알려주면 달그락이 치수를 고쳐 다시 만들어요.</small></p>
  </section>;
}

// ID 초안 뒤에 사람이 마무리할 길을 고르는 자리.
function FinishView({ project, onAction, busy }: { project: LocalProject; onAction: (body: Record<string, unknown>) => void; busy: boolean }) {
  const f = project.designFinish!;
  return <section className="finish-view">
    <div className="artifact-title"><span className="pill">디자인 마무리</span><h3>초안까지 만들었어요</h3></div>
    <p>{f.draft}</p>
    <h4>사람 손이 필요한 곳</h4>
    <ul className="finish-limits">{f.limits.map((l, i) => <li key={i}><b>{l.what}</b><span>{l.why}</span></li>)}</ul>
    {f.toolsOnHand.length > 0 && <p className="muted">다룰 수 있는 도구: {f.toolsOnHand.join(", ")}</p>}
    <h4>마무리할 길을 골라주세요</h4>
    <div className="finish-routes">{f.routes.map((r, i) => <article key={r.route} className={f.chosen === r.route ? "chosen" : ""}>
      <header><b>{FINISH_ROUTES[r.route]}</b>{i === 0 && <span className="pill">추천</span>}</header>
      <p>{r.why}</p>
      <p className="muted">{[r.tool && `도구: ${r.tool}`, r.costKRW != null && `약 ${r.costKRW.toLocaleString("ko-KR")}원`, r.time].filter(Boolean).join(" · ")}</p>
      <ol>{r.steps.map((step, k) => <li key={k}>{step}</li>)}</ol>
      <button type="button" disabled={busy || f.chosen === r.route} onClick={() => onAction({ action: "choose_finish", route: r.route })}>{f.chosen === r.route ? "이 길로 가는 중" : "이 길로 할게요"}</button>
    </article>)}</div>
    {f.brief && <details><summary>가져갈 의뢰서</summary><pre className="finish-brief">{f.brief}</pre></details>}
  </section>;
}
