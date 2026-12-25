"use client";
import { useEffect, useState } from "react";
import { ver } from "../lib/josa";
import type { LocalProject } from "../lib/project-types";
import { qaOf, QA_ISSUE_KIND_LABEL, type QaIssue, type QaIssueKind } from "../lib/qa";
import { releaseOf } from "../lib/release";
import { ISSUE_EVENT, openQa, usePersonPost, type IssueContext } from "./person-post";

// 문제 적기: 어느 화면에서든 연다. "되긴 하는데 불편하다", "값이 흔들린다"처럼 통과·실패로 적기
// 어려운 것을 적는 곳이다. 종류는 사람이 고르기 어려우므로 쉬운 말과 예시를 붙인다.
// QA 항목이나 조립 단계에서 열면 그 자리가 붙어 온다.

export const KIND_HELP: Record<QaIssueKind, { plain: string; example: string }> = {
  design: { plain: "안내대로 만들었는데 구조가 안 맞거나 안 돼요.", example: "케이스에 보드가 안 들어가요." },
  guide: { plain: "안내에 적힌 것과 실제 해야 하는 것이 달라요.", example: "‘끼우세요’라고 했는데 실제로는 양면테이프로 붙여야 했어요." },
  part: { plain: "받은 부품이 설계에 적힌 것과 달라요.", example: "핀 순서가 그림과 달라요." },
  firmware: { plain: "기기 안의 프로그램이 이상하게 동작해요.", example: "가만히 둬도 숫자가 계속 흔들려요." },
  software: { plain: "휴대폰·컴퓨터 앱이 이상해요.", example: "앱이 기기를 찾지 못해요." },
  usability: { plain: "되긴 하는데 쓰기 불편해요.", example: "무게 화면으로 가는 길을 못 찾았어요." }
};
export const SEVERITY_LABEL: Record<QaIssue["severity"], string> = { must: "고치지 않으면 못 써요", should: "고치면 좋아요", nice: "여유 있을 때" };
const KINDS = Object.keys(QA_ISSUE_KIND_LABEL) as QaIssueKind[];

export function IssueButton() {
  return <button type="button" className="workbench-toggle issue-open" onClick={() => window.dispatchEvent(new CustomEvent<IssueContext>(ISSUE_EVENT, { detail: {} }))} aria-label="문제 적기" title="만들거나 써 보다가 이상한 점을 적어요">문제<i className="issue-open-more"> 적기</i></button>;
}

export default function IssueDialog({ project, onProject }: { project: LocalProject; onProject: (p: LocalProject) => void }) {
  const [context, setContext] = useState<IssueContext | null>(null);
  useEffect(() => {
    const on = (e: Event) => setContext((e as CustomEvent<IssueContext>).detail ?? {});
    window.addEventListener(ISSUE_EVENT, on);
    return () => window.removeEventListener(ISSUE_EVENT, on);
  }, []);
  useEffect(() => { setContext(null); }, [project.id]);
  if (!context) return null;
  return <IssueForm key={JSON.stringify(context)} project={project} context={context} onProject={onProject} onClose={() => setContext(null)} />;
}

function IssueForm({ project, context, onProject, onClose }: { project: LocalProject; context: IssueContext; onProject: (p: LocalProject) => void; onClose: () => void }) {
  const qa = qaOf(project);
  const steps = project.assembly?.steps ?? [];
  const [itemId, setItemId] = useState<string | null>(context.itemId && qa.items.some((i) => i.id === context.itemId) ? context.itemId : null);
  const [step, setStep] = useState<number | null>(context.step ?? null);
  const [kind, setKind] = useState<QaIssueKind | null>(null);
  const [severity, setSeverity] = useState<QaIssue["severity"] | null>(null);
  const [title, setTitle] = useState("");
  const [detail, setDetail] = useState("");
  const [done, setDone] = useState(false);
  const { post, busy, error } = usePersonPost(project.id, onProject);
  const item = qa.items.find((i) => i.id === itemId);
  const version = releaseOf(project).current;
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", k); return () => window.removeEventListener("keydown", k); }, [onClose]);
  const ready = !!kind && !!severity && !!title.trim() && !!detail.trim();
  async function submit() {
    if (!ready) return;
    // 단계는 따로도 보내고(step), 읽는 사람을 위해 내용 앞에도 붙인다
    const where = step ? `[조립 ${step}단계${steps[step - 1] ? `: ${steps[step - 1].title}` : ""}] ` : "";
    const b = await post("qa", { action: "issue", itemId, ...(step ? { step } : {}), kind, severity, title: title.trim(), detail: `${where}${detail.trim()}`.slice(0, 800) });
    if (b) setDone(true);
  }
  return <div className="modal-backdrop" onClick={onClose}><section className="profile-modal issue-modal" role="dialog" aria-modal="true" aria-labelledby="issue-title" onClick={(e) => e.stopPropagation()}>
    <header><h2 id="issue-title">문제 적기</h2><button aria-label="닫기" onClick={onClose}>×</button></header>
    {done ? <div className="issue-done">
      <p><b>적었어요.</b> 이 문제는 v{version}에서 나온 것으로 남고, 고칠 때까지 열린 문제 목록에 있어요.</p>
      <p className="muted">지금 고치지 않아도 괜찮아요. 완성한 뒤 {ver(version + 1, "을를")} 시작하면 달그락들이 이 목록부터 봐요.</p>
      <div className="qa-actions"><button className="vf-primary" onClick={onClose}>닫기</button><button className="vf-link" onClick={() => { onClose(); openQa(); }}>문제 목록 보기</button></div>
    </div> : <>
      <p className="issue-lead">통과·실패로 적기 어려운 것도 괜찮아요. “되긴 하는데 불편해요”, “값이 조금 흔들려요” 같은 것을 적어 두면 다음 버전의 할 일이 돼요.</p>
      {item && <p className="issue-attached"><span>확인하던 항목</span><b>{item.title}</b><button type="button" className="vf-link" onClick={() => setItemId(null)}>떼기</button></p>}
      {steps.length > 0 && <label className="issue-field"><span>조립하다 나온 문제라면, 어느 단계였나요? <small>(고르지 않아도 돼요)</small></span>
        <select value={step ?? ""} onChange={(e) => setStep(e.target.value ? Number(e.target.value) : null)}><option value="">단계와 상관없어요</option>{steps.map((s, i) => <option key={i} value={i + 1}>{i + 1}단계 · {s.title}</option>)}</select></label>}
      <fieldset className="issue-field"><legend>어떤 문제인가요?</legend>
        <div className="issue-kinds">{KINDS.map((k) => <label key={k} className={kind === k ? "on" : ""}><input type="radio" name="issue-kind" checked={kind === k} onChange={() => setKind(k)} /><b>{QA_ISSUE_KIND_LABEL[k]}</b><span>{KIND_HELP[k].plain}</span><small>예: {KIND_HELP[k].example}</small></label>)}</div>
      </fieldset>
      <fieldset className="issue-field"><legend>얼마나 급한가요?</legend>
        <div className="issue-sev">{(["must", "should", "nice"] as const).map((s) => <label key={s} className={`sev-${s}${severity === s ? " on" : ""}`}><input type="radio" name="issue-sev" checked={severity === s} onChange={() => setSeverity(s)} />{SEVERITY_LABEL[s]}</label>)}</div>
      </fieldset>
      <label className="issue-field"><span>한 줄로 적으면</span><input value={title} maxLength={100} placeholder={kind ? `예: ${KIND_HELP[kind].example}` : "예: 가만히 둬도 0.1g 자리가 계속 바뀌어요"} onChange={(e) => setTitle(e.target.value)} /></label>
      <label className="issue-field"><span>무슨 일이 있었나요? <small>언제, 무엇을 했을 때, 무엇이 보였는지</small></span><textarea rows={4} value={detail} maxLength={760} placeholder="예: 빈 저울을 책상에 두고 10초 봤는데 0.0g과 0.3g 사이를 계속 오갔어요." onChange={(e) => setDetail(e.target.value)} /></label>
      {error && <p className="qa-error" role="alert">{error}</p>}
      <div className="qa-actions"><button className="vf-primary" disabled={busy || !ready} onClick={() => void submit()}>문제 적기</button><button type="button" className="vf-link" onClick={onClose}>그만두기</button>{!ready && <small className="muted">종류·급한 정도·한 줄·있었던 일을 모두 적으면 보낼 수 있어요.</small>}</div>
    </>}
  </section></div>;
}
