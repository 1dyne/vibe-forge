"use client";
import { useMemo } from "react";
import { designChecks, SEV_PLAIN, summaryLine, type CheckerReport, type DesignFinding } from "../lib/checkers";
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
  return <section className={s.wrap} aria-label="설계 검사">
    <div className={`${s.summary} ${blocked ? s.summaryBad : ""}`}>
      <b>설계 검사</b>
      <span>{summaryLine(dc, which)}</span>
    </div>
    {reports.map((r) => <CheckerBlock key={r.checker} report={r} />)}
  </section>;
}

function CheckerBlock({ report }: { report: CheckerReport }) {
  const must = report.findings.filter((f) => f.severity === "blocked");
  const look = report.findings.filter((f) => f.severity === "warning");
  const info = report.findings.filter((f) => f.severity === "info");
  const unchecked = report.unchecked ?? 0;
  return <div className={s.block}>
    <h4>{TITLE[report.checker]}</h4>
    {!must.length && !look.length && <p className={s.ok}>고칠 곳을 찾지 못했어요.{unchecked ? " 아래 '확인하지 못한 것'은 자료가 없어 보지 못한 것이라, 괜찮다는 뜻은 아니에요." : ""}</p>}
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
        <p>{f.text ?? f.message}{f.assumption && <i className={s.star} title="출처를 확인하지 못한 기준이에요"> ✱</i>}</p>
        {(f.fixText ?? f.fix) && <p className={s.fix}>이렇게 고쳐요: {f.fixText ?? f.fix}</p>}
        <details className={s.numbers}><summary>숫자로 보기</summary><small>{f.evidence}</small></details>
      </div>
    </div>)}</div>
  </div>;
}
