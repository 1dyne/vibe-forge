"use client";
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
import PreciseMockup from "./precise-mockup";
import CircuitReading from "./circuit-reading";
import { HousingView } from "./housing-view";
import { HousingBanner, HousingDecide } from "./housing-decide";
import { ChangeSticker } from "./change-sticker";
import { HistoryList, PowerView, SafetyView, TestView } from "./plan-views";
import { ContractView } from "./contract-view";
import { DesignChecksView } from "./design-checks-view";
import { provisionalReasons } from "../lib/provisional";
import { SOURCING_LABEL, sourcingLines, sourcingSummary } from "../lib/sourcing";
import QaView from "./qa-view";
import AssemblyCheck from "./assembly-check";
import { ScopeView } from "./scope-view";
import CodeView from "./code-view";
import { OriginPill, ReferenceView } from "./reference-view";
import { UploadsView } from "./uploads-view";
import { originMarks } from "../lib/reference-build/core";
import DeviceView from "./device-view";
import { DesignDocView, type DocFocus } from "./design-doc-view";
import { ConceptView } from "./concept-view";

export default function WorkbenchPanel({ project, items, selected, busy, onSelect, onClose, onAction, ownerName, newMarks = [], shortNames = false, connectorOnly = false, onProject, onHide, docChanged, docFocus = null }: {
  /** 설계 정리: 가장 최근 턴에 바뀐 구역과, 대화의 칩이 가리킨 구역 */ docChanged?: Set<string>; docFocus?: DocFocus;
  /** 휴대폰: 파일을 보다가 바로 대화(승인 단추가 있는 곳)로 돌아간다 */ onHide?: () => void;
  project: LocalProject; items: WorkbenchItem[]; selected: string; busy: boolean; connectorOnly?: boolean; ownerName: string; newMarks?: string[]; shortNames?: boolean;
  /** 사람이 직접 한 일(QA·문제·완성)로 바뀐 프로젝트를 화면에 반영한다 */ onProject?: (project: LocalProject) => void;
  onSelect: (id: string) => void; onClose: () => void; onAction: (input: Record<string, unknown>) => void;
}) {
  const item = items.find(i => i.id === selected) ?? items[0];
  const [sourceItem, setSourceItem] = useState<string | null>(null);
  const tabs = useRef<HTMLDivElement>(null);
  useEffect(() => { tabs.current?.querySelector('[aria-selected="true"]')?.scrollIntoView({ block: "nearest", inline: "nearest" }); }, [item?.id]);
  if (!item) return null;
  const source = sourceItem === item.id;
  const workflow = workflowFor(project);
  const hasPreview = ["design", "concept", "scope", "reference", "uploads", "mockup", "finish", "product", "assembly", "housing", "power", "tests", "qa", "safety", "contract", "device", "circuit", "cad", "bom", "tasks", "record", "code"].includes(item.kind) || item.mimeType.startsWith("text/html");
  const downloadUrl = workbenchDownloadUrl(project.id, item.id);
  function select(id: string) { setSourceItem(null); onSelect(id); }
  return <aside className="artifact-panel" id="workbench-panel" data-tour="workbench" aria-label="작업대">
    <header className="artifact-header"><div><button className="back-to-status" onClick={onClose}>← 작업대</button><h2 className="viewer-title">{item.label}</h2></div><div className="workbench-header-actions">{onHide && <button className="to-chat" onClick={onHide}>대화로</button>}<span className="revision">r{project.designRevision}</span></div></header>
    {/* 파일이 하나뿐이면 탭 줄은 파일명을 한 번 더 보여줄 뿐이라, 아래 도구줄에만 이름을 둔다. */}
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
    {item.kind !== "code" && <div className="file-toolbar"><span title={item.filename}>{items.length > 1 ? "" : item.label}</span>{hasPreview && <button aria-pressed={source} onClick={() => setSourceItem(source ? null : item.id)}>{source ? "미리보기" : "파일 원문"}</button>}<a href={downloadUrl} download={item.filename}>다운로드 ↓</a></div>}
    <div className="artifact-content" id="workbench-content" role="tabpanel" tabIndex={0} aria-labelledby={`workbench-tab-${item.id}`}>
      {["product", "plan", "circuit", "cad", "assembly", "bom"].includes(item.kind) && <ChangeSticker reasons={provisionalReasons(project)} />}
      {source || !hasPreview ? <pre className="file-source">{item.content}</pre> : <>
        {item.kind === "circuit" && project.build && <><div className="artifact-title"><span className="pill">회로 초안</span><h3>{project.build.blueprint.title}</h3></div><CircuitView blueprint={project.build.blueprint} /><div className="check-list">{project.build.checks.filter(c => !c.id.startsWith("wiring:")).map(c => <div key={c.id} className={c.verdict}><span>{c.verdict === "pass" ? "✓" : c.verdict === "unknown" ? "?" : "!"}</span><p><b>{c.id}</b>{c.message}</p></div>)}</div><details><summary>HW / SW 검토 결과</summary><p>{project.build.evaluator.summary}</p>{[project.build.evaluator.hw, project.build.evaluator.sw].map((v, i) => <p key={i}><span className={`pill ${v.verdict}`}>{i ? "SW" : "HW"} · {v.verdict}</span> {v.findings.join(" ")}</p>)}</details></>}
        {item.kind === "circuit" && project.build && <CircuitReading blueprint={project.build.blueprint} />}
        {item.kind === "circuit" && project.build && <DesignChecksView project={project} which={["wiring"]} />}
        {item.kind === "mockup" && project.preciseMockup && <><div className="artifact-title"><span className="pill">정밀 목업</span><h3>{project.preciseMockup.title}</h3></div><p className="pm-summary">{project.preciseMockup.summary}</p><PreciseMockup spec={project.preciseMockup} /><PrintFiles project={project} /><DesignChecksView project={project} which={["print"]} /></>}
        {item.kind === "finish" && project.designFinish && <FinishView project={project} onAction={onAction} busy={busy} />}
        {item.kind === "product" && project.productForm && <><div className="artifact-title"><span className="pill">{project.productForm.partsOnly ? "부품 배치 (임시)" : "완성품 미리보기"}</span><h3>{project.name}</h3></div><HousingBanner project={project} onAction={onAction} busy={busy} /><MockupView blueprint={project.build?.blueprint ?? { title: project.name, board: "", supplyVoltage: 5, components: [], nets: [], enclosure: { widthMm: 40, depthMm: 40, heightMm: 40, wallMm: 2 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] }} form={project.productForm} /><HousingDecide project={project} /></>}
        {item.kind === "reference" && <ReferenceView project={project} onProject={onProject} connectorOnly={connectorOnly} />}
        {item.kind === "uploads" && <UploadsView project={project} onProject={onProject} connectorOnly={connectorOnly} />}
        {(item.kind === "circuit" || item.kind === "plan" || item.kind === "product") && project.referenceBuild?.applied && <p className="origin-line"><OriginPill on={originMarks(project)[item.kind === "circuit" ? "circuit" : item.kind === "plan" ? "buildPlan" : "productForm"]} />{originMarks(project)[item.kind === "circuit" ? "circuit" : item.kind === "plan" ? "buildPlan" : "productForm"] ? " 공개된 원작에서 들여온 그대로예요. 달그락이 새로 설계하지 않았어요. 자세한 것은 '원작과출처'에 있어요." : " 원작에서 들여온 뒤 바뀌었어요. 달라진 곳은 '원작과출처'에 있어요."}</p>}
        {item.kind === "design" && <DesignDocView project={project} items={items} changed={docChanged ?? new Set()} focus={docFocus} busy={busy} onOpenItem={select} onAction={onAction} />}
        {item.kind === "concept" && <ConceptView project={project} />}
        {item.kind === "scope" && <ScopeView project={project} onAction={onAction} busy={busy} connectorOnly={connectorOnly} />}
        {item.kind === "code" && <CodeView project={project} onProject={onProject} connectorOnly={connectorOnly} />}
        {item.kind === "contract" && project.dataContract && <ContractView project={project} onAction={onAction} busy={busy} />}
        {item.kind === "device" && <DeviceView project={project} onProject={onProject} />}
        {item.kind === "power" && project.power && <PowerView project={project} />}
        {item.kind === "tests" && project.testPlan && <TestView project={project} onAction={onAction} busy={busy} />}
        {item.kind === "safety" && project.safety && <SafetyView project={project} onAction={onAction} busy={busy} />}
        {item.kind === "housing" && project.housing && project.productForm && <><HousingBanner project={project} onAction={onAction} busy={busy} /><HousingView project={project} /><HousingDecide project={project} /><DesignChecksView project={project} which={["print", "tolerance"]} /></>}
        {item.kind === "qa" && onProject && <QaView project={project} onProject={onProject} connectorOnly={connectorOnly} />}
        {item.kind === "assembly" && project.assembly && <AssemblyCheck project={project} />}
        {item.kind === "assembly" && project.assembly && <AssemblyView project={project} busy={busy} onAction={onAction} connectorOnly={connectorOnly} />}
        {item.kind === "cad" && project.build && <><div className="artifact-title"><span className="pill">치수 기반 3D</span><h3>{project.name}</h3></div><MockupView blueprint={project.build.blueprint} /></>}
        {item.kind === "bom" && project.build && <BomView project={project} workflow={workflow} busy={busy} onAction={onAction} />}
        {item.kind === "tasks" && <TaskView project={project} onAction={onAction} busy={busy} ownerName={ownerName} newMarks={newMarks} shortNames={shortNames} />}
        {item.kind === "record" && <><h3>팀 공통 기록</h3>{workflow.sharedUpdates.map(u => <article className="shared-record" key={u.id}><span className="pill">{agentName(u.agent,shortNames)}</span><p>{u.text}</p><small>{new Date(u.createdAt).toLocaleString("ko-KR")}</small></article>)}<HistoryList project={project} onAction={onAction} busy={busy} /></>}
        {(item.kind === "file" || item.kind === "plan") && item.mimeType.startsWith("text/html") && <iframe title={item.filename} className="file-preview" sandbox="" referrerPolicy="no-referrer" srcDoc={`<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; font-src data:">${item.content}`} />}
      </>}
    </div>
    <footer className="artifact-footer"><span>● 저장됨 · {item.filename}</span><button disabled={busy} onClick={() => onAction({ action: "reopen" })}>설계 다시 논의</button></footer>
  </aside>;
}

// 사러 가기 전에 보는 화면. 서랍에 있는 것을 또 사게 하지 않는 것이 여기서 할 일이다.
// '가지고 있어요'와 '가진 것 같아요'를 구분해 적는다. 부품 카드가 같으면 같은
// 부품이지만, 이름만 겹치는 것은 값이 다를 수 있어서(저항 220Ω / 10kΩ) 사람이 봐야 한다.
function BomView({ project, workflow, busy, onAction }: {
  project: LocalProject; workflow: ReturnType<typeof workflowFor>; busy: boolean; onAction: (input: Record<string, unknown>) => void;
}) {
  const components = project.build!.blueprint.components;
  // 언제 사야 하는지와 몇 개를 사야 하는지는 따로 센다(sourcing.ts). 여기서는 받아 적기만 한다.
  const lines = sourcingLines(project);
  const hits = lines.map((l) => l.owned);
  const sum = sourcingSummary(lines);
  const headline = [
    sum.ready && `지금 사도 되는 것 ${sum.ready}개`,
    sum.waiting && `기다릴 것 ${sum.waiting}개`,
    sum.verify && `확인할 것 ${sum.verify}개`,
    sum.owned && `이미 가진 것 ${sum.owned}개`
  ].filter(Boolean).join(" · ");
  return <>
    <h3>부품목록</h3>
    {headline && <p className="notice">{headline}</p>}
    <table className="bom-table"><thead><tr><th>부품 / 용도</th><th>진행 상태</th></tr></thead><tbody>
      {components.map((c, index) => {
        const hit = hits[index];
        const line = lines[index];
        return <tr key={c.ref} className={hit?.certainty === "card" && line.buy === 0 ? "bom-owned" : ""}>
          <td>
            <small>{c.ref}</small>
            <strong>{c.valueOrModel}</strong>
            {hit && (hit.certainty === "card"
              ? (line.buy > 0
                ? <small className="owned-maybe">{line.need}개 필요 · {hit.part.name} {line.have}개 가지고 있어요 · {line.buy}개만 사면 돼요</small>
                : <small className="owned-yes">가지고 있어요 · {hit.part.name} {hit.part.qty}개{line.need > 1 ? ` · ${line.need}개 필요` : ""}</small>)
              : <small className="owned-maybe">가진 것 같아요 · ‘{hit.part.name}’이 맞는 값인지 확인</small>)}
            <p>{c.reason}</p>
            {(workflow.partSources?.[c.ref] ?? []).map(s => <p className="part-source" key={s.url}>
              <a href={s.url} target="_blank" rel="noreferrer noopener">{s.title}</a>{s.price && <> · {s.price}</>} <small>{s.checkedAt.slice(0, 10)} 확인</small>
            </p>)}
          </td>
          <td>
            {line.verdict !== "owned" && <span className={`buy-when buy-${line.verdict}`} title={line.reason}>{SOURCING_LABEL[line.verdict]}</span>}
            <select aria-label={`${c.ref} 구매 상태`} value={workflow.purchases[c.ref] ?? "needed"} disabled={busy} onChange={e => onAction({ action: "purchase", ref: c.ref, status: e.target.value })}>
            <option value="needed">구매 예정</option><option value="ordered">주문 완료</option><option value="received">수령 완료</option><option value="problem">문제 발생</option>
          </select>
          </td>
        </tr>;
      })}
    </tbody></table>
  </>;
}

// 정밀 목업에서 바로 나오는 출력용 파일. 검사에 실패한 채로 뽑지 않게 먼저 알린다.
function PrintFiles({ project }: { project: LocalProject }) {
  const spec = project.preciseMockup;
  if (!spec) return null;
  const parts = housingParts(spec);
  if (!parts.length) return null;
  const report = checkMockup(spec);
  const notes = printNotes(spec);
  const stem = project.name.replace(/[\\/:*?"<>|\r\n]/g, "-").slice(0, 80) || "project";
  const href = (id: string) => `/api/projects/${project.id}/workbench/${encodeURIComponent(id)}`;
  return <section className="print-files" aria-label="출력용 파일">
    <h4>출력용 파일</h4>
    {report.failed.length > 0 && <p className="print-warn">검사에서 고칠 것이 {report.failed.length}개 남아 있어요. 그대로 뽑으면 안 맞을 수 있어요.</p>}
    <p className="muted">위 목업 그대로, 구멍까지 뚫린 한 덩어리로 나와요. 받은 STL을 슬라이서(Bambu Studio, Cura 등)에 그대로 올리면 돼요.</p>
    <ul>{parts.map((part) => <li key={part.id}><a href={href(`mockup:${part.id}:stl`)} download>{part.name} · STL</a></li>)}</ul>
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
