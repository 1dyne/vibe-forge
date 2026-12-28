"use client";
import type { ReactNode } from "react";
import { focusRow, RESULT_NAME, type ResultId, type ResultRow } from "../lib/results";
import { hasPrinted } from "../lib/filament/filament";
import type { LocalProject } from "../lib/project-types";
import { currentMockup } from "../lib/shape/current";
import FirmwareShelf from "./firmware-shelf";
import type { FirmwareProps } from "./device-firmware";
import FilamentCard from "./filament/filament-card";
import { useProjectShape } from "./use-shape";
import { PrintFiles } from "./workbench-panel";
import { WorkScreen } from "./code-view";
import { ConceptView } from "./concept-view";
import { IconChevron, IconClose, IconCube, IconDetail, IconPrinter, IconUpload } from "./icons";

// 결과 넷. 문서를 늘어놓는 곳마다 맨 앞에 같은 모양으로 선다.
const ICON: Record<ResultId, ReactNode> = { firmware: <IconUpload />, mockup: <IconCube />, screen: <IconDetail />, print: <IconPrinter /> };

export function ResultsList({ rows, onOpen }: { rows: ResultRow[]; onOpen: (id: ResultId) => void }) {
  return <ul className="results-list" aria-label="결과">{rows.map((r) => <li key={r.id}><button type="button" data-result={r.id} data-there={r.there} onClick={() => onOpen(r.id)}>{ICON[r.id]}<span><b>{r.name}</b><small>{r.line}</small></span><IconChevron /></button></li>)}</ul>;
}

/** 뽑을 조각: 조각·수·색·시간과 받기는 준비하기의 출력 카드와 같은 것을 쓴다 */
function PrintPlace({ project, onReload }: { project: LocalProject; onReload?: () => void }) {
  const shape = useProjectShape(project.id, `${project.updatedAt}:${JSON.stringify(project.filaments ?? null)}`);
  if (hasPrinted(project) && !shape.data && !shape.failed) return <p className="result-none" role="status">여는 중</p>;
  if (hasPrinted(project) && shape.data?.record) return <FilamentCard project={project} shape={shape} onReload={onReload} mode="print" />;
  if (currentMockup(project)) return <PrintFiles project={project} />;
  return <p className="result-none">{shape.failed ? "불러오지 못했어요. 다시 열어 주세요." : "아직 없음"}</p>;
}

export function ResultPage({ id, focus = "", onBack, onClose, onReload, ...p }: FirmwareProps & { id: ResultId; /** 처음에 펼 한 대의 이름 */ focus?: string; onBack: () => void; onClose: () => void; onReload?: () => void }) {
  const pictures = p.project.concepts?.length ? <ConceptView project={p.project} /> : null;
  return <aside className="artifact-panel status-panel docs-panel" id="workbench-panel" data-tour="workbench" data-place={id} aria-label={RESULT_NAME[id]}>
    <header className="artifact-header"><div><button className="back-to-status" onClick={onBack}>← 문서</button><h2 className="viewer-title">{RESULT_NAME[id]}</h2></div><div className="workbench-header-actions"><button className="icon-button" onClick={onClose} aria-label="닫기"><IconClose /></button></div></header>
    <div className="status-scroll result-page">
      {id === "firmware" && <FirmwareShelf {...p} focus={focusRow(p.project, focus)} />}
      {id === "print" && <PrintPlace project={p.project} onReload={onReload} />}
      {id === "screen" && <><WorkScreen project={p.project} empty={pictures ?? <p className="result-none">아직 없음</p>} />{!!p.project.codeSpace?.pages && pictures}</>}
      {id === "mockup" && <p className="result-none">아직 없음</p>}
    </div>
  </aside>;
}
