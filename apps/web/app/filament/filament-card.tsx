"use client";
import { useEffect, useMemo, useState } from "react";
import { allFilaments, filamentsOf, filamentTitle, hasPrinted, projectOwned, seeThrough, shownColor } from "../../lib/filament/filament";
import { plateUrl, pieceUrl } from "../../lib/filament/names";
import { basisLine, filamentReport, gramSpan, SLOT_WORD, timeSpan, type ColorGroup, type FilamentReport } from "../../lib/filament/report";
import { fabricationBlockers } from "../../lib/housing-fit";
import type { LocalProject } from "../../lib/project-types";
import { durationText } from "../../lib/shape/print-estimate";
import { IconCheck, IconChevron, IconClock, IconSpool, IconSwap, IconWarn } from "../icons";
import { useProjectShape, type ShapeState } from "../use-shape";
import { FilamentList, Swatch } from "./filament-list";

// 필라멘트 카드: 가진 것 확인 → 조각마다의 색 → 색별 시간·무게·파일 → 예약 나누기.
// 상상하기·준비하기에서는 모두, 만들기의 출력 단계에서는 색 차례대로 받을 것만 보인다.

type Props = { project: LocalProject; shape: ShapeState; onReload?: () => void; mode?: "plan" | "print" };

export default function FilamentCard({ project, shape, onReload, mode = "plan" }: Props) {
  const now = filamentsOf(project), owned = projectOwned(project), all = allFilaments(project), data = shape.data, print = mode === "print";
  const report = useMemo(() => (data?.facts.length ? filamentReport(project, data.facts, data.ownBed?.size ?? null) : null), [project, data]);
  const [busy, setBusy] = useState(false), [error, setError] = useState(""), [list, setList] = useState(false);
  const blocked = useMemo(() => fabricationBlockers(project).length > 0, [project]);
  if (!hasPrinted(project)) return null;

  async function post(body: Record<string, unknown>) {
    if (busy) return; setBusy(true); setError("");
    try {
      const r = await fetch(`/api/projects/${encodeURIComponent(project.id)}/filament`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) }), b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? "저장하지 못했어요. 잠시 뒤 다시 해 주세요."); onReload?.();
    } catch (e) { setError(e instanceof Error ? e.message : "저장하지 못했어요."); } finally { setBusy(false); }
  }
  const pick = (piece: string, filament: string | null) => void post({ use: [{ piece, filament }] });
  const colored = !!report?.groups.some((g) => g.filament), choices = all.map((f) => ({ id: f.id, title: `${filamentTitle(f)}${f.owned ? "" : " (살 것)"}` }));

  if (print) return report ? <section className="tab-card filament" aria-label="색별 출력" data-call="filament" data-mode="print">
    <header><IconSpool size={18} /><b>색별 출력</b>{colored && <span className="count">{report.groups.length}색 · 교체 {report.swaps}번</span>}</header>
    <ColorGroups project={project} report={report} blocked={blocked} order choices={choices} busy={busy} onPick={pick} />
    <Findings report={report} /><Visits report={report} /><p className="upload-line">{totalLine(report)}</p>
    {error && <p className="tab-error" role="alert">{error}</p>}
  </section> : null;

  return <section className="tab-card filament" aria-label="필라멘트" data-call="filament" aria-busy={busy}>
    <header><IconSpool size={18} /><b>필라멘트</b>{colored && report && <span className="count">{report.groups.length}색 · 교체 {report.swaps}번</span>}</header>
    {/* 색을 정하기 전에 가진 것부터 확인한다 */}
    {!now.asked && <div className="filament-ask"><p>{owned.length ? "이 필라멘트로 만들까요?" : "가진 필라멘트가 있나요?"}</p>
      <div className="have">{owned.length > 0 && <button type="button" disabled={busy} onClick={() => void post({ asked: "known" })}>맞아요</button>}<button type="button" disabled={busy} onClick={() => void post({ asked: "unknown" })}>모름</button></div></div>}
    {now.asked?.state === "unknown" && <div className="filament-ask"><p>모름 <small>색을 정하지 않은 조각은 회색으로 보여요.</small></p><div className="have"><button type="button" disabled={busy} onClick={() => void post({ asked: null })}>다시 정하기</button></div></div>}
    {now.asked?.state === "known" && owned.length > 0
      ? <><button type="button" className="filament-toggle" aria-expanded={list} onClick={() => setList((v) => !v)}><span className="swatches">{owned.slice(0, 6).map((f) => <Swatch key={f.id} hex={shownColor(f).hex} clear={seeThrough(f)} size={18} />)}</span>가진 것 {owned.length}<IconChevron open={list} /></button>{list && <FilamentList list={owned} onChange={() => onReload?.()} />}</>
      : <FilamentList list={owned} onChange={() => { if (now.asked?.state === "unknown") void post({ asked: null }); else onReload?.(); }} />}
    {report ? <>
      <ColorGroups project={project} report={report} blocked={blocked} choices={choices} busy={busy} onPick={pick} />
      <Findings report={report} />
      <div className="filament-total"><span><IconClock size={16} /> 전체 <b>{timeSpan(report.minutes)}</b></span><span>{gramSpan(report.grams)}</span><span><IconSwap size={16} /> 교체 {report.swaps}번</span></div>
      <div className="filament-setup">
        {!report.planned && <div className="have" role="group" aria-label="프린터 빠르기"><button type="button" disabled={busy} aria-pressed={!report.fast} onClick={() => void post({ fast: false })}>보통 프린터</button><button type="button" disabled={busy} aria-pressed={report.fast} onClick={() => void post({ fast: true })}>빠른 프린터</button></div>}
        <SlotField minutes={report.slotMinutes} busy={busy} onSave={(slotMinutes) => void post({ slotMinutes })} />
      </div>
      <Visits report={report} />
      <p className="upload-line">{basisLine(report)}. 슬라이서를 돌린 값이 아니라 어림이에요(무게 ±20% · 시간 −25~+40%). 색 교체와 준비 시간은 따로예요.</p>
    </> : <p className="upload-line">{data || shape.failed ? "조각의 크기가 정해지면 색별 시간이 나와요." : "재는 중"}</p>}
    {error && <p className="tab-error" role="alert">{error}</p>}
  </section>;
}

const totalLine = (r: FilamentReport) => `전체 ${timeSpan(r.minutes)} · ${gramSpan(r.grams)} · ${basisLine(r)}`;

function ColorGroups({ project, report, blocked, order, choices, busy, onPick }: { project: LocalProject; report: FilamentReport; blocked: boolean; /** 뽑는 차례 번호를 붙인다 */ order?: boolean; choices: Array<{ id: string; title: string }>; busy: boolean; onPick: (piece: string, filament: string | null) => void }) {
  return <ol className="filament-groups">{report.groups.map((g, i) => <GroupRow key={g.key} project={project} group={g} blocked={blocked} number={order ? i + 1 : null} choices={choices} busy={busy} onPick={onPick} startOpen={!!order || !g.filament} />)}</ol>;
}
function GroupRow({ project, group: g, blocked, number, choices, busy, onPick, startOpen }: { project: LocalProject; group: ColorGroup; blocked: boolean; number: number | null; choices: Array<{ id: string; title: string }>; busy: boolean; onPick: (piece: string, filament: string | null) => void; startOpen: boolean }) {
  const [open, setOpen] = useState(startOpen), many = g.plan.plates.length > 1;
  return <li>
    <button type="button" className="filament-group" aria-expanded={open} onClick={() => setOpen((v) => !v)}>
      {number != null && <em>{number}</em>}<Swatch hex={g.hex} clear={g.clear} />
      <span><b>{g.title} · {g.pieceCount}조각</b><small>{gramSpan(g.grams)}{g.filament && !g.filament.owned ? " · 살 것" : ""}{g.left === "short" ? " · 모자람" : ""}</small></span>
      <strong>{timeSpan(g.minutes)}{g.slot && <small data-slot={g.slot}>{SLOT_WORD[g.slot]}</small>}</strong><IconChevron open={open} />
    </button>
    {open && <div className="filament-open">
      <ul>{g.pieces.map((p) => <li key={p.id}>
        <span><b>{p.name}{p.count > 1 ? ` ×${p.count}` : ""}</b><small>{timeSpan(p.minutes)} · {gramSpan(p.grams)}</small></span>
        <select aria-label={`${p.name} 필라멘트`} value={g.filament?.id ?? ""} disabled={busy} onChange={(e) => onPick(p.id, e.target.value || null)}><option value="">미정</option>{choices.map((c) => <option key={c.id} value={c.id}>{c.title}</option>)}</select>
        {p.file && !blocked && <a href={pieceUrl(project.id, p.id)} download aria-label={`${p.name} STL 받기`}>STL</a>}
      </li>)}</ul>
      {!blocked && g.plan.plates.length > 0 && <div className="filament-files">{g.plan.plates.map((plate, i) => <a key={i} className="tab-button" href={plateUrl(project.id, g.key, i + 1)} download>↓ 판{many ? ` ${i + 1}` : ""} · {plate.length}조각 (3MF)</a>)}</div>}
      {g.plan.left.length > 0 && <p className="upload-line">{g.plan.left.map((p) => p.name).join(", ")}: {g.plan.left.every((p) => p.fit === "turn") ? "눕혀야 판에 올라가요. STL로 받아 돌려 놓아요." : "판보다 커서 나눠 뽑아야 해요."}</p>}
      {blocked && <p className="upload-line">하우징을 다시 확인하면 파일을 받을 수 있어요.</p>}
    </div>}
  </li>;
}
function Findings({ report }: { report: FilamentReport }) {
  return report.findings.length ? <ul className="filament-warn">{report.findings.map((f, i) => <li key={i}><IconWarn size={16} /><span>{f.text} <small>{f.fix}</small></span></li>)}</ul> : null;
}
/** 예약 한 번에 뽑을 것 */
function Visits({ report }: { report: FilamentReport }) {
  if (!report.slotMinutes) return null;
  return <div className="filament-visits"><b>예약 {report.visits.length}번</b><ol>{report.visits.map((v, i) => <li key={i} data-long={v.tooLong || undefined}><em>{i + 1}</em><span>{v.items.map((x) => <span key={x.key}><Swatch hex={x.hex} size={14} /> {x.names.join(", ")}</span>)}</span><small>최대 {durationText(v.minutes)}{v.tooLong ? " · 예약보다 길어요" : ""}</small></li>)}</ol>{report.visits.every((v) => !v.tooLong) && <p className="upload-line"><IconCheck size={14} /> 오래 걸리는 쪽 시간으로 나눴어요.</p>}</div>;
}
function SlotField({ minutes, busy, onSave }: { minutes: number | null; busy: boolean; onSave: (m: number | null) => void }) {
  const text = minutes ? String(Math.round((minutes / 60) * 100) / 100) : "", [value, setValue] = useState(text);
  useEffect(() => setValue(text), [text]);
  const save = () => { const h = Number(value.replace(",", ".")); const next = value.trim() && Number.isFinite(h) && h > 0 ? Math.round(h * 60) : null; if (value.trim() && next == null) { setValue(text); return; } if (next !== minutes) onSave(next); };
  return <label className="filament-slot"><span>예약 시간</span><input value={value} inputMode="decimal" placeholder="없음" disabled={busy} aria-label="한 번 예약하는 시간" onChange={(e) => setValue(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); }} /><small>시간</small></label>;
}

/** 만들기의 출력 단계에 끼우는 것: 출력 정보를 스스로 읽는다 */
export function ColorPrint({ project, onReload }: { project: LocalProject; onReload?: () => void }) {
  const shape = useProjectShape(project.id, `${project.updatedAt}:${JSON.stringify(project.filaments ?? null)}`);
  return <FilamentCard project={project} shape={shape} onReload={onReload} mode="print" />;
}
