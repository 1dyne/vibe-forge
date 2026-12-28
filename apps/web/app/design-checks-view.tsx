"use client";
import { plainText } from "../lib/plain-words";
import { useMemo } from "react";
import { designChecks, SEV_PLAIN, summaryLine, type CheckerReport, type DesignFinding } from "../lib/checkers";
import { mergeSpots, type Spot } from "../lib/checkers/merge";
import { estimateNotes } from "../lib/checkers/plain";
import type { LocalProject } from "../lib/project-types";
import s from "./design-checks.module.css";

// 작업대의 회로·하우징·정밀 목업 화면 아래에 붙는 설계 검사 결과 (검사기 3종, lib/checkers).
// 하드웨어를 모르는 사람이 읽는다: 규칙 id·필드 이름은 보이지 않고(데이터에만), 부위는 한국어 이름으로 말한다.
// 기존 검사 목록(check-list)의 색을 따른다.

const TITLE = { wiring: "배선", print: "3D 프린트", tolerance: "끼움·공차" } as const;
type Which = keyof typeof TITLE;

export function DesignChecksView({ project, which }: { project: LocalProject; which: Which[] }) {
  // 몬테카를로를 포함해 계산이 있어서, 프로젝트가 바뀔 때만 다시 계산한다
  const dc = useMemo(() => designChecks(project), [project]);
  const reports = which.map((id) => dc[id]).filter((r): r is CheckerReport => !!r);
  if (!reports.length) return null;
  const blocked = reports.reduce((a, r) => a + r.summary.blocked, 0);
  // 같은 자리에 대한 결과는 검사기를 가로질러 한 묶음으로 (고치는 방법도 한 목록으로)
  const { spots, rest } = mergeSpots(reports.flatMap((r) => r.findings));
  return <section className={s.wrap} aria-label="설계 검사">
    <div className={`${s.summary} ${blocked ? s.summaryBad : ""}`}>
      <b>설계 검사</b>
      <span>{summaryLine(dc, which)}</span>
    </div>
    {spots.length > 0 && <div className={s.block}>
      <h4>같은 자리에서 나온 것</h4>
      {spots.some((x) => x.assumption) && <p className={s.assume}>✱ 표시는 출처를 확인하지 못한 기준이 섞여 있다는 뜻이에요.</p>}
      <div className="check-list">{spots.map((spot) => <SpotRow key={spot.key} spot={spot} title={plainText(project, spot.title)} />)}</div>
    </div>}
    {reports.map((r) => <CheckerBlock key={r.checker} report={r} findings={rest.filter((f) => f.checker === r.checker)} />)}
  </section>;
}

function SpotRow({ spot, title }: { spot: Spot; title: string }) {
  const cls = spot.severity === "blocked" ? "fail" : spot.severity === "warning" ? "unknown" : "pass";
  return <div className={cls}>
    <span>{spot.severity === "blocked" ? "!" : "?"}</span>
    <div className={s.rowBody}>
      <p><b className={s.spotTitle}>{title}</b> · {SEV_PLAIN[spot.severity]}{spot.assumption && <i className={s.star} title="출처를 확인하지 못한 기준이 섞여 있어요"> ✱</i>}</p>
      <ul className={s.problems}>{spot.problems.map((p, i) => <li key={i}>{short(p)}</li>)}</ul>
      {spot.steps.length > 0 && <><p className={s.fix}>이렇게 고쳐요</p><ol className={s.steps}>{spot.steps.slice(0, 3).map((t, i) => <li key={i}>{t}</li>)}</ol></>}
      {spot.steps.length > 3 && <details className={s.numbers}><summary>다른 방법 {spot.steps.length - 3}개</summary><ol className={s.steps} start={4}>{spot.steps.slice(3).map((t, i) => <li key={i}>{t}</li>)}</ol></details>}
      <Numbers findings={spot.findings} full={spot.problems} />
    </div>
  </div>;
}

/** 화면에는 첫 문장만(그리고 "100개를 만들면…" 같은 빈도). 전체 문장은 '자세히 보기'에 */
function short(text: string): string {
  const sentences = text.split(/(?<=[.요])\s+/);
  return [sentences[0], ...sentences.slice(1).filter((x) => /100개를 만들면|개가 그래요/.test(x))].join(" ");
}

/** '자세히 보기': 줄이지 않은 문장, 근거 숫자, 계산하려고 채워 넣은 가정 */
function Numbers({ findings, full = [] }: { findings: DesignFinding[]; full?: string[] }) {
  const lines = [...new Set(findings.map((f) => f.evidence))];
  const assumed = [...new Set(findings.flatMap((f) => f.assumed ?? []))];
  const longer = full.filter((p) => short(p) !== p);
  return <details className={s.numbers}><summary>자세히 보기</summary>
    {longer.map((l, i) => <small key={`t${i}`}>{l}</small>)}
    {[...new Set(findings.flatMap((f) => estimateNotes(f.evidence)))].map((l, i) => <small key={`e${i}`} className={s.estimate}>{l}</small>)}
    {lines.map((l, i) => <small key={i}>숫자: {l}</small>)}
    {assumed.length > 0 && <small>계산하려고 가정한 것: {assumed.join(" · ")}</small>}
  </details>;
}

function CheckerBlock({ report, findings }: { report: CheckerReport; findings: DesignFinding[] }) {
  const must = findings.filter((f) => f.severity === "blocked");
  const look = findings.filter((f) => f.severity === "warning");
  const info = findings.filter((f) => f.severity === "info");
  const unchecked = report.unchecked ?? 0;
  return <div className={s.block}>
    <h4>{TITLE[report.checker]}</h4>
    {!must.length && !look.length && !report.findings.some((f) => f.severity !== "info") && <p className={s.ok}>고칠 곳을 찾지 못했어요.{unchecked ? " 자료가 없어 보지 못한 것은 아래에 있어요." : ""}</p>}
    <Group list={must} label={SEV_PLAIN.blocked} cls="fail" mark="!" />
    <Group list={look} label={SEV_PLAIN.warning} cls="unknown" mark="?" />
    {info.length > 0 && <details className={s.fold}>
      <summary>{SEV_PLAIN.info} {info.length}개</summary>
      <Group list={info} label="" cls="pass" mark="i" />
    </details>}
    {(unchecked > 0 || report.notBuilt.length > 0) && <details className={s.fold}>
      <summary>{unchecked ? `확인하지 못한 것 ${unchecked}개` : `검사에 넣지 못한 것 ${report.notBuilt.length}개`}</summary>
      {(report.needs ?? []).length > 0 && <>
        <p className={s.foldLead}>자료가 없어서 보지 못했어요. 괜찮다는 뜻은 아니에요. 아래 값을 알려 주시면 더 확인해요.</p>
        <ul>{report.needs!.map((n) => <li key={n.key}>{n.line}</li>)}</ul>
      </>}
      {report.notBuilt.length > 0 && <>
        <p className={s.foldLead}>설계에 값이 없어 검사에 넣지 못한 것</p>
        <ul>{report.notBuilt.map((n, i) => <li key={i}>{n}</li>)}</ul>
      </>}
      <p className={s.version}>검사기 {report.version}</p>
    </details>}
  </div>;
}

function Group({ list, label, cls, mark }: { list: DesignFinding[]; label: string; cls: string; mark: string }) {
  if (!list.length) return null;
  const assumed = list.filter((f) => f.assumption).length;
  const lowered = list.some((f) => f.originalSeverity !== f.severity);
  return <div className={s.group}>
    {label && <p className={s.groupTitle}><b>{label} {list.length}</b></p>}
    {assumed > 0 && <p className={s.assume}>✱ 표시는 출처를 확인하지 못한 기준이에요.{lowered ? " 검사기가 '고쳐야 해요'로 본 것도 기준이 가정이라 여기서는 '한 번 봐 주세요'로 보여요." : ""}</p>}
    <div className="check-list">{list.map((f, i) => <div key={`${f.ruleId}-${i}`} className={cls}>
      <span>{mark}</span>
      <div className={s.rowBody}>
        <p>{short(f.text ?? f.message)}{f.assumption && <i className={s.star} title="출처를 확인하지 못한 기준이에요"> ✱</i>}</p>
        {(f.fixText ?? f.fix) && <p className={s.fix}>이렇게 고쳐요: {f.fixText ?? f.fix}</p>}
        <Numbers findings={[f]} full={[f.text ?? f.message]} />
      </div>
    </div>)}</div>
  </div>;
}
