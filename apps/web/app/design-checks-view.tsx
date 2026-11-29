"use client";
import { useMemo } from "react";
import { designChecks, type CheckerReport, type DesignFinding } from "../lib/checkers";
import type { LocalProject } from "../lib/project-types";
import s from "./design-checks.module.css";

// 작업대의 회로·하우징·정밀 목업 화면 아래에 붙는 설계 검사 결과 (검사기 3종, lib/checkers).
// 기존 검사 목록(check-list)의 모양을 따른다. 문구는 검사기의 한국어 문구를 그대로 쓴다.

const TITLE = { wiring: "배선 검사", print: "3D 프린트 검사", tolerance: "공차 검사" } as const;
const GROUPS = [
  { severity: "blocked", label: "막힘", note: "고치기 전에는 저장·승인이 안 돼요", cls: "fail", mark: "!" },
  { severity: "warning", label: "확인 필요", note: "저장은 됐지만 사람이 한 번 봐야 해요", cls: "unknown", mark: "?" },
  { severity: "info", label: "참고", note: "알아 두면 좋은 것이에요", cls: "pass", mark: "i" }
] as const;

type Which = keyof typeof TITLE;

export function DesignChecksView({ project, which }: { project: LocalProject; which: Which[] }) {
  // 몬테카를로를 포함해 계산이 있어서, 프로젝트가 바뀔 때만 다시 계산한다
  const dc = useMemo(() => designChecks(project), [project]);
  const reports = which.map((id) => dc[id]).filter((r): r is CheckerReport => !!r);
  if (!reports.length) return null;
  return <section className={s.wrap} aria-label="설계 검사">
    {reports.map((r) => <CheckerBlock key={r.checker} report={r} />)}
  </section>;
}

function CheckerBlock({ report }: { report: CheckerReport }) {
  const skipped = groupSkipped(report.skipped);
  return <div className={s.block}>
    <div className={s.head}>
      <h4>{TITLE[report.checker]}</h4>
      <span className={s.counts}>막힘 {report.summary.blocked} · 확인 필요 {report.summary.warning} · 참고 {report.summary.info} · 건너뜀 {report.skipped.length}</span>
      <small className={s.version}>{report.version}</small>
    </div>
    {!report.findings.length && <p className={s.empty}>찾은 문제가 없어요. 아래 '건너뛴 검사'는 자료가 없어 보지 못한 것이라 통과가 아니에요.</p>}
    {GROUPS.map((g) => {
      const list = report.findings.filter((f) => f.severity === g.severity);
      if (!list.length) return null;
      return <div key={g.severity} className={s.group}>
        <p className={s.groupTitle}><b>{g.label} {list.length}</b> <span>{g.note}</span></p>
        <div className="check-list">{list.map((f, i) => <FindingRow key={`${f.ruleId}-${i}`} f={f} cls={g.cls} mark={g.mark} />)}</div>
      </div>;
    })}
    <div className={s.skipped}>
      <p className={s.groupTitle}><b>건너뛴 검사(자료 없음) {report.skipped.length}</b> <span>값이 없어서 검사하지 못했어요. 통과한 것이 아니에요.</span></p>
      {skipped.length ? <ul>{skipped.map((x) => <li key={x.ruleId}><code>{x.ruleId}</code> {x.whys.slice(0, 3).join(" / ")}{x.whys.length > 3 ? ` 외 ${x.whys.length - 3}곳` : ""}</li>)}</ul> : <p className={s.muted}>없어요.</p>}
    </div>
    {report.notBuilt.length > 0 && <div className={s.skipped}>
      <p className={s.groupTitle}><b>검사에 넣지 못한 것 {report.notBuilt.length}</b> <span>달그락 설계에 그 값이 없어서 검사 입력을 만들지 않았어요.</span></p>
      <ul>{report.notBuilt.map((n, i) => <li key={i}>{n}</li>)}</ul>
    </div>}
  </div>;
}

function FindingRow({ f, cls, mark }: { f: DesignFinding; cls: string; mark: string }) {
  return <div className={cls}>
    <span>{mark}</span>
    <p>
      <b>{f.where ? `${f.where} · ` : ""}{f.ruleId}</b>
      {f.message}
      {f.fix && <span className={s.fix}>고치는 방법: {f.fix}</span>}
      {f.assumption && <span className={s.assume}>출처를 확인하지 못한 기준이에요{f.originalSeverity !== f.severity ? ` · 검사기는 '막힘'으로 봤지만 가정한 숫자라 '확인 필요'로 보여요` : ""}</span>}
      <small className={s.evidence}>근거: {f.evidence}</small>
    </p>
  </div>;
}

function groupSkipped(skipped: CheckerReport["skipped"]) {
  const by = new Map<string, string[]>();
  for (const x of skipped) by.set(x.ruleId, [...(by.get(x.ruleId) ?? []), x.where ? `${x.where}: ${x.why}` : x.why]);
  return [...by].map(([ruleId, whys]) => ({ ruleId, whys }));
}
