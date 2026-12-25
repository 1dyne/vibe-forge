"use client";
import { useEffect, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { qaOf, QA_AREA_LABEL, QA_ISSUE_KIND_LABEL, rangeText, type QaIssue } from "../lib/qa";
import { DECLARED_LINE, releaseOf, releaseSummary, type ReleaseDesign } from "../lib/release";
import { FAB_LABEL } from "../lib/housing";
import { agentName } from "../lib/workflow";
import { openQa, usePersonPost } from "./person-post";
import { SEVERITY_LABEL } from "./issue-dialog";

// 완성과 버전 화면.
// - ReleaseBadge: 프로젝트 목록과 머리말의 "v1 완성" 표시
// - ReleaseBar: 대화 위의 한 줄 — 잠겨 있다는 것과 이유, v2라면 앞 버전에서 나온 할 일
// - ReleasePanel: QA 탭 아래의 완성 버튼, v2 시작, 되돌리기
// - VersionView: 앞 버전의 얼린 설계를 읽기 전용으로

const JOIN_LABEL: Record<string, string> = { screw: "나사", heat_insert: "열 인서트", snap: "똑딱 끼움", magnet: "자석", tape: "양면테이프", glue: "접착제", slot: "끼움", sew: "바느질", velcro: "벨크로", none: "고정 없음" };
const day = (iso: string) => new Date(iso).toLocaleDateString("ko-KR", { month: "long", day: "numeric" });
export const LOCK_LINE = (v: number) => `v${v}로 완성해서 설계가 잠겨 있어요. 책상 위에 만든 물건과 기록이 달라지지 않게 달그락이 설계를 바꾸지 않아요.`;

/** 이전 버전들에서 나왔는데 아직 열려 있는 문제 = 이번 버전의 할 일 */
export const carriedIssues = (project: LocalProject) => { const v = releaseOf(project).current; return qaOf(project).issues.filter((x) => x.status === "open" && x.foundInVersion < v); };

export function ReleaseBadge({ project, compact = false }: { project: LocalProject; compact?: boolean }) {
  const r = releaseOf(project);
  if (r.status === "complete") return <span className="release-badge done" title={LOCK_LINE(r.current)}>v{r.current} 완성</span>;
  if (r.current > 1) return <span className="release-badge" title={`v${r.current - 1}까지 완성했고, 지금은 v${r.current}을 만드는 중이에요.`}>v{r.current}{compact ? "" : " 만드는 중"}</span>;
  return null;
}

export function ReleaseBar({ project }: { project: LocalProject }) {
  const r = releaseOf(project);
  const carried = carriedIssues(project);
  if (r.status === "complete") return <div className="release-bar locked" role="status">
    <span className="release-badge done">v{r.current} 완성</span>
    <p>{LOCK_LINE(r.current)} 고칠 것이 있으면 문제로 적고 v{r.current + 1}을 시작해요.</p>
    <button type="button" className="vf-link" onClick={() => openQa()}>완성 기록 보기</button>
  </div>;
  if (r.current > 1) return <div className="release-bar" role="status">
    <span className="release-badge">v{r.current} 만드는 중</span>
    <p>{carried.length ? <>v{r.current - 1}에서 나온 문제 <b>{carried.length}개</b>가 이번 버전의 할 일이에요.</> : `v${r.current - 1}에서 나온 문제는 모두 닫았어요.`}</p>
    <button type="button" className="vf-link" onClick={() => openQa()}>{carried.length ? "할 일 보기" : "QA 보기"}</button>
    <button type="button" className="vf-link" onClick={() => openQa(r.current - 1)}>v{r.current - 1} 보기</button>
  </div>;
  return null;
}

export function ReleasePanel({ project, onProject }: { project: LocalProject; onProject: (p: LocalProject) => void }) {
  const s = releaseSummary(project);
  const { post, busy, error } = usePersonPost(project.id, onProject);
  const [step, setStep] = useState<"idle" | "note" | "next">("idle");
  const [note, setNote] = useState("");
  const open = qaOf(project).issues.filter((x) => x.status === "open");
  const must = open.filter((x) => x.severity === "must").length;
  const failed = qaOf(project).items.filter((i) => i.result?.status === "fail").length;
  const record = s.history.find((h) => h.version === s.version);
  if (s.status === "complete") return <section className="release-panel done" aria-label="완성">
    <h4><span className="release-badge done">v{s.version} 완성</span>{record && <small>{day(record.completedAt)}</small>}</h4>
    {record?.note && <p className="release-note">“{record.note}”</p>}
    {record?.declared && <p className="muted">{DECLARED_LINE}</p>}
    {record && (record.qa.openIssues > 0 || record.qa.fail > 0) && <p className="muted">완성할 때 남긴 것: 열린 문제 {record.qa.openIssues}개{record.qa.openMust ? `(고치지 않으면 못 쓰는 것 ${record.qa.openMust}개)` : ""}{record.qa.fail ? ` · QA 기대와 다름 ${record.qa.fail}개` : ""}</p>}
    <p className="release-lock">{LOCK_LINE(s.version)}</p>
    {step === "next" ? <div className="release-confirm">
      <b>v{s.version + 1}을 시작하면</b>
      <ul>
        <li>설계 잠금이 풀려서 달그락들이 다시 고칠 수 있어요.</li>
        <li>QA 체크리스트의 결과가 비워져요. 고친 뒤에 다시 확인해요. 항목은 그대로 남아요.</li>
        <li>열려 있는 문제 {open.length}개는 그대로 이어져서 v{s.version + 1}의 할 일이 돼요.</li>
        <li>v{s.version}의 설계는 얼린 채로 남아서 언제든 다시 볼 수 있어요.</li>
      </ul>
      <div className="qa-actions"><button className="vf-primary" disabled={busy} onClick={async () => { if (await post("release", { action: "next_version" })) setStep("idle"); }}>v{s.version + 1} 시작하기</button><button className="vf-link" onClick={() => setStep("idle")}>그만두기</button></div>
    </div> : <div className="qa-actions"><button className="vf-primary" onClick={() => setStep("next")}>v{s.version + 1} 시작</button><span className="muted">고칠 것이 생겼을 때 눌러요. 누르기 전에 무엇이 바뀌는지 먼저 보여 드려요.</span></div>}
    {error && <p className="qa-error" role="alert">{error}</p>}
    <button type="button" className="vf-link release-undo" disabled={busy} onClick={() => { if (confirm(`v${s.version} 완성을 되돌릴까요? 얼려 둔 v${s.version} 기록이 지워지고 다시 만드는 중으로 돌아가요.`)) void post("release", { action: "reopen" }); }}>잘못 눌렀어요 · 완성 되돌리기</button>
  </section>;
  return <section className="release-panel" aria-label="완성">
    <h4>완성 <small>v{s.version}</small></h4>
    {s.canComplete ? <p className="muted">다 만들었다면 완성을 눌러 주세요. 지금의 설계를 v{s.version}로 얼려 두고, 달그락들도 다 만든 것을 알게 돼요.</p>
      : <div className="release-blocked"><b>완성하려면 남은 것</b><ul>{s.completeBlockedBy.map((r, i) => <li key={i}>{r}</li>)}</ul></div>}
    {step === "note" ? <div className="release-confirm">
      <label className="issue-field"><span>남길 한마디 <small>(없어도 돼요)</small></span><textarea rows={2} maxLength={300} value={note} placeholder="예: 밋업에서 실제로 써 본 버전이에요." onChange={(e) => setNote(e.target.value)} /></label>
      {/* 막지 않고 경고한다: 열린 문제·실패한 QA가 있어도 v1으로 남길 수 있다. 수는 완성 기록(qa.openIssues·openMust·fail)에 남는다 */}
      {open.length > 0 || failed > 0 ? <div className="release-warn" role="alert">
        <b>{open.length > 0 ? <>열린 문제 {open.length}개{must > 0 ? <>(그중 고치지 않으면 못 쓰는 것 {must}개)</> : null}가 v{s.version + 1}의 할 일로 넘어가요.</> : null}{failed > 0 ? <> QA에서 기대와 다른 항목도 {failed}개 있어요.</> : null}</b>
        <span>그래도 v{s.version}으로 남길까요? 남겨도 문제는 지우지 않고, v{s.version + 1}을 시작하면 그대로 이어져요.</span>
      </div> : <p className="muted">열려 있는 문제는 없어요.</p>}
      <p className="muted">완성하면 설계가 잠겨서 달그락이 설계를 바꾸지 않아요. 문제 적기는 계속 할 수 있어요.</p>
      <div className="qa-actions"><button className="vf-primary" disabled={busy} onClick={async () => { if (await post("release", { action: "complete", note: note.trim() })) { setStep("idle"); setNote(""); } }}>{open.length > 0 || failed > 0 ? `그래도 v${s.version}으로 남기기` : `v${s.version} 완성하기`}</button><button className="vf-link" onClick={() => setStep("idle")}>그만두기</button></div>
    </div> : <div className="qa-actions"><button className="vf-primary" disabled={!s.canComplete} onClick={() => setStep("note")}>완성</button></div>}
    {s.canDeclareBuilt && <div className="release-confirm">
      <b>이미 만든 기기</b>
      <p className="muted">달그락이 적은 부품과 배선을 v{s.version}로 남겨요. 단계와 QA는 건너뛰고, 직접 알려 준 것으로 표시돼요.</p>
      <div className="qa-actions"><button className="vf-primary" disabled={busy} onClick={() => { if (confirm("지금 적힌 부품과 배선이 가지고 있는 기기와 같나요? v1로 남기면 설계가 잠기고, v2를 시작해서 고쳐요.")) void post("release", { action: "declare_built", note: note.trim() }); }}>이미 만든 기기예요</button></div>
    </div>}
    {error && <p className="qa-error" role="alert">{error}</p>}
  </section>;
}

const STATUS_TEXT = { pass: "통과", fail: "실패", skipped: "건너뜀" } as const;
const ISSUE_STATUS = (x: QaIssue) => x.status === "open" ? "아직 열려 있어요" : x.status === "fixed" ? `v${x.fixedInVersion ?? "?"}에서 고쳤어요` : "고치지 않기로 했어요";

/** 앞 버전의 얼린 설계. 읽기만 한다 */
export function VersionView({ project, version }: { project: LocalProject; version: number }) {
  const [design, setDesign] = useState<ReleaseDesign | null | "loading" | "missing">("loading");
  useEffect(() => {
    let stop = false;
    setDesign("loading");
    fetch(`/api/projects/${project.id}/release?version=${version}`, { cache: "no-store" }).then((r) => r.ok ? r.json() : null).then((b) => { if (!stop) setDesign(b?.design ?? "missing"); }).catch(() => { if (!stop) setDesign("missing"); });
    return () => { stop = true; };
  }, [project.id, version]);
  const record = releaseOf(project).history.find((h) => h.version === version);
  // 문제는 지금 상태로 보여 준다(그 뒤에 고쳐졌는지까지)
  const issues = qaOf(project).issues.filter((x) => x.foundInVersion === version);
  if (design === "loading") return <p className="muted">v{version} 기록을 불러오고 있어요…</p>;
  if (design === "missing" || !design) return <p className="qa-error">v{version} 기록을 읽지 못했어요.</p>;
  const bp = design.blueprint;
  const answered = design.qa.items.filter((i) => i.result);
  return <div className="version-view">
    <p className="version-ro">읽기 전용 · v{version}을 완성한 그때의 모습이에요{record ? ` (${day(record.completedAt)})` : ""}. 지금 설계는 바뀌었을 수 있어요.</p>
    {record?.note && <p className="release-note">“{record.note}”</p>}
    {record?.declared && <p className="muted">{DECLARED_LINE}</p>}
    {record && (record.qa.openIssues > 0 || record.qa.fail > 0) && <p className="muted">완성할 때 남긴 것: 열린 문제 {record.qa.openIssues}개{record.qa.openMust ? `(고치지 않으면 못 쓰는 것 ${record.qa.openMust}개)` : ""}{record.qa.fail ? ` · QA 기대와 다름 ${record.qa.fail}개` : ""}</p>}
    {record && <p className="muted">{record.qa.enabled ? `QA ${record.qa.total}개 중 통과 ${record.qa.pass} · 실패 ${record.qa.fail} · 건너뜀 ${record.qa.skipped}` : "QA 체크리스트 없이 완성했어요."}{record.firmwareVersion ? ` · 펌웨어 ${record.firmwareVersion}` : ""}</p>}
    <section><h5>회로</h5>{bp ? <><p><b>{bp.board}</b> · {bp.supplyVoltage}V</p><ul className="version-chips">{bp.components.map((c) => <li key={c.ref}><small>{c.ref}</small> {c.valueOrModel}</li>)}</ul></> : <p className="muted">회로 기록이 없어요.</p>}</section>
    <section><h5>하우징</h5>{design.housing ? <ul>{design.housing.regions.map((r) => <li key={r.id}><b>{r.name}</b> · {FAB_LABEL[r.method] ?? r.method}{r.join.length > 0 && <> · {r.join.map((j) => `${design.housing!.regions.find((x) => x.id === j.to)?.name ?? (j.to === "internal" ? "안쪽 부품" : j.to)}에 ${JOIN_LABEL[j.method] ?? j.method}`).join(", ")}</>}</li>)}</ul> : <p className="muted">하우징 기록이 없어요.</p>}</section>
    <section><h5>조립 단계</h5>{design.assembly ? <ol>{design.assembly.steps.map((s, i) => <li key={i}>{s.title}</li>)}</ol> : <p className="muted">조립 가이드가 없어요.</p>}</section>
    <section><h5>QA 결과</h5>{answered.length ? <ul className="version-qa">{answered.map((i) => <li key={i.id} className={`qa-st-${i.result!.status}`}><span className="vf-pill">{STATUS_TEXT[i.result!.status]}</span><span><b>{i.title}</b> <small>{QA_AREA_LABEL[i.area]}</small>{i.result!.value != null && <> · {i.result!.value}{i.measure?.unit}{i.measure && <small> (기준 {rangeText(i.measure)})</small>}</>}{i.result!.note && <> · {i.result!.note}</>}</span></li>)}</ul> : <p className="muted">적힌 QA 결과가 없어요.</p>}</section>
    <section><h5>그때 나온 문제</h5>{issues.length ? <ul className="version-qa">{issues.map((x) => <li key={x.id} className={`issue-${x.status}`}><span className={`vf-pill sev-${x.severity}`}>{SEVERITY_LABEL[x.severity]}</span><span><b>{x.title}</b> <small>{QA_ISSUE_KIND_LABEL[x.kind]} · {agentName(x.owner)} · {ISSUE_STATUS(x)}</small>{x.resolution && <><br /><small>어떻게: {x.resolution}</small></>}</span></li>)}</ul> : <p className="muted">이 버전에서 적힌 문제는 없어요.</p>}</section>
  </div>;
}
