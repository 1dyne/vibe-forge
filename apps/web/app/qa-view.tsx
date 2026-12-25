"use client";
import { useEffect, useState, type FormEvent } from "react";
import { ver } from "../lib/josa";
import type { LocalProject } from "../lib/project-types";
import { qaNeeds, qaOf, qaProgress, QA_AREA_LABEL, QA_AREAS, QA_ISSUE_KIND_LABEL, rangeText, type QaArea, type QaIssue, type QaItem } from "../lib/qa";
import { releaseOf } from "../lib/release";
import { agentName } from "../lib/workflow";
import { openIssue, OPEN_QA_EVENT, qaRequest, usePersonPost } from "./person-post";
import { SEVERITY_LABEL } from "./issue-dialog";
import { carriedIssues, ReleasePanel, VersionView } from "./release-bar";

// 제작 후 QA 탭. "책상에서 한 번 켜졌다"와 "써도 된다" 사이를 확인한다.
// 처음 만드는 사람은 무엇을 확인해야 하는지 모르므로, 한 번에 한 항목("다음에 확인할 것")을 크게 보여 주고
// 나머지는 영역별로 접어 둔다. 판정은 서버가 한다(범위가 있는 항목은 값으로). 여기서는 받아 적기만 한다.

type Post = ReturnType<typeof usePersonPost>["post"];
const BY_LABEL: Record<QaItem["by"], string> = { server: "기본", agent: "달그락", person: "내가 더함" };
const STATUS_LABEL = { pass: "통과", fail: "실패", skipped: "건너뜀" } as const;
const bounded = (i: QaItem) => !!i.measure && (i.measure.min != null || i.measure.max != null);

function ResultLine({ item }: { item: QaItem }) {
  const r = item.result!;
  return <div className={`vf-result vf-${r.status === "fail" ? "fail" : r.status === "pass" ? "pass" : "unknown"}`}>
    <b>{STATUS_LABEL[r.status]}{r.by === "agent" ? " · 달그락이 적음" : ""}</b>
    {(r.value != null || r.note) && <span>{r.value != null && <>{r.value}{item.measure?.unit ?? ""}</>}{r.value != null && r.note ? " · " : ""}{r.note}</span>}
    {r.status === "skipped" && <p>건너뛴 항목은 통과로 세지 않아요.</p>}
    {r.status === "fail" && <p>문제가 하나 열렸어요. 아래 문제 목록에서 볼 수 있어요.</p>}
  </div>;
}

function AnswerForm({ item, busy, post, onDone }: { item: QaItem; busy: boolean; post: Post; onDone?: () => void }) {
  const [value, setValue] = useState("");
  const [mode, setMode] = useState<"answer" | "fail" | "skip">("answer");
  const [note, setNote] = useState("");
  const m = item.measure;
  const send = async (body: Record<string, unknown>) => { if (await post("qa", { action: "result", itemId: item.id, ...body })) { setValue(""); setNote(""); setMode("answer"); onDone?.(); } };
  const number = Number(value.replace(",", "."));
  const valueOk = value.trim() !== "" && Number.isFinite(number);
  if (mode === "skip") return <form className="vf-form" onSubmit={(e) => { e.preventDefault(); if (note.trim()) void send({ status: "skipped", note: note.trim() }); }}>
    <label className="vf-label" htmlFor={`qa-skip-${item.id}`}>건너뛰는 이유를 적어 주세요. 건너뛴 항목은 통과로 세지 않아요.</label>
    <div className="vf-row"><input id={`qa-skip-${item.id}`} value={note} maxLength={300} placeholder="예: 처음 보는 사람을 다음 주에 만나요" onChange={(e) => setNote(e.target.value)} /><button className="vf-primary" disabled={busy || !note.trim()}>건너뛰기</button></div>
    <button type="button" className="vf-link" onClick={() => { setMode("answer"); setNote(""); }}>돌아가기</button>
  </form>;
  if (mode === "fail") return <form className="vf-form" onSubmit={(e) => { e.preventDefault(); if (note.trim()) void send({ status: "fail", note: note.trim(), ...(valueOk ? { value: number } : {}) }); }}>
    <label className="vf-label" htmlFor={`qa-fail-${item.id}`}>무엇이 기대와 달랐나요? 본 그대로 적어 주세요.</label>
    <div className="vf-row"><textarea id={`qa-fail-${item.id}`} rows={2} value={note} maxLength={600} placeholder="예: 세 번째에 화면이 멈췄어요" onChange={(e) => setNote(e.target.value)} /><button className="vf-primary" disabled={busy || !note.trim()}>실패로 적기</button></div>
    <button type="button" className="vf-link" onClick={() => { setMode("answer"); setNote(""); }}>돌아가기</button>
  </form>;
  if (bounded(item)) return <form className="vf-form" onSubmit={(e: FormEvent) => { e.preventDefault(); if (valueOk) void send({ value: number, note: note.trim() || null }); }}>
    <label className="vf-label" htmlFor={`qa-in-${item.id}`}>잰 값을 넣어 주세요 · {m!.what}</label>
    <div className="vf-row"><input id={`qa-in-${item.id}`} inputMode="decimal" value={value} placeholder="예: 0.4" onChange={(e) => setValue(e.target.value)} /><span className="vf-unit">{m!.unit}</span><button className="vf-primary" disabled={busy || !valueOk}>보내기</button></div>
    <input className="qa-note" value={note} maxLength={600} aria-label="같이 적을 말" placeholder="같이 적을 말이 있으면 (없어도 돼요)" onChange={(e) => setNote(e.target.value)} />
    <p className="vf-label">기준 안이면 통과, 벗어나면 실패로 달그락이 판정해요. 값 없이 통과로 적을 수는 없어요.</p>
    <div className="qa-links"><button type="button" className="vf-link" onClick={() => setMode("skip")}>지금은 확인할 수 없어요</button><button type="button" className="vf-link" onClick={() => openIssue({ itemId: item.id })}>되긴 하는데 이상해요 · 문제 적기</button></div>
  </form>;
  // 범위가 없는 항목도 그 항목이 요구하는 것(잰 값, 사진, 본 것 한 줄)이 있어야 통과로 적힌다. 서버도 같은 이유로 거절한다
  const need = qaNeeds(item);
  const proofOk = need.kind === "value" ? valueOk : note.trim() !== "";
  return <div className="vf-form">
    {m ? <><label className="vf-label" htmlFor={`qa-in-${item.id}`}>잰 값을 넣어 주세요 · {m.what}</label>
      <div className="vf-row"><input id={`qa-in-${item.id}`} inputMode="decimal" value={value} placeholder="예: 0.4" onChange={(e) => setValue(e.target.value)} /><span className="vf-unit">{m.unit}</span></div>
      <input className="qa-note" value={note} maxLength={600} aria-label="같이 적을 말" placeholder="같이 적을 말이 있으면 (없어도 돼요)" onChange={(e) => setNote(e.target.value)} /></>
      : <><label className="vf-label" htmlFor={`qa-seen-${item.id}`}>{need.kind === "photo" ? "사진을 찍어 두고, 사진에 무엇이 보이는지와 어디에 뒀는지 적어 주세요." : "무엇을 보았는지 한 줄로 적어 주세요."}</label>
      <input id={`qa-seen-${item.id}`} className="qa-note" value={note} maxLength={600} placeholder={need.kind === "photo" ? "예: 납땜한 곳 사진, 휴대폰 사진첩에 있어요" : "예: 세 번 모두 불이 켜졌어요"} onChange={(e) => setNote(e.target.value)} /></>}
    <div className="vf-row"><button type="button" className="vf-primary" disabled={busy || !proofOk} onClick={() => void send({ status: "pass", ...(valueOk ? { value: number } : {}), note: note.trim() || null })}>예, 기대대로예요</button><button type="button" className="vf-secondary" disabled={busy} onClick={() => setMode("fail")}>아니요, 달라요</button></div>
    <p className="vf-label">{need.kind === "value" ? "잰 값 없이 통과로 적을 수는 없어요." : "본 것을 적어야 통과로 적을 수 있어요."}</p>
    <div className="qa-links"><button type="button" className="vf-link" onClick={() => setMode("skip")}>지금은 확인할 수 없어요</button><button type="button" className="vf-link" onClick={() => openIssue({ itemId: item.id })}>되긴 하는데 이상해요 · 문제 적기</button></div>
  </div>;
}

function ItemBody({ item, locked, busy, post, onDone }: { item: QaItem; locked: boolean; busy: boolean; post: Post; onDone?: () => void }) {
  const [again, setAgain] = useState(false);
  return <div className="vf-body">
    <p className="qa-how"><b>할 일</b> {item.how}</p>
    <p className="vf-expect"><b>정상이면</b> {item.expect}</p>
    {item.measure && <p className="vf-meter"><span><b>잴 것</b> {item.measure.what}</span><span><b>기준</b> {bounded(item) ? rangeText(item.measure) : `${item.measure.unit} · 범위는 아직 정하지 않았어요`}</span></p>}
    {item.result && <ResultLine item={item} />}
    {!locked && (!item.result || again) && <AnswerForm key={item.result?.at ?? "new"} item={item} busy={busy} post={post} onDone={() => { setAgain(false); onDone?.(); }} />}
    {!locked && item.result && !again && <button type="button" className="vf-link" onClick={() => setAgain(true)}>{item.result.status === "pass" ? "다시 적기" : "고친 뒤 다시 확인하기"}</button>}
  </div>;
}

function AddItem({ busy, post }: { busy: boolean; post: Post }) {
  const [open, setOpen] = useState(false);
  const [area, setArea] = useState<QaArea>("usability");
  const [title, setTitle] = useState(""), [how, setHow] = useState(""), [expect, setExpect] = useState("");
  if (!open) return <button type="button" className="qa-add-open" onClick={() => setOpen(true)}>＋ 확인할 것 직접 더하기</button>;
  const ready = title.trim() && how.trim() && expect.trim();
  return <form className="qa-add" onSubmit={async (e) => { e.preventDefault(); if (!ready) return; if (await post("qa", { action: "add_item", area, title: title.trim(), how: how.trim(), expect: expect.trim() })) { setTitle(""); setHow(""); setExpect(""); setOpen(false); } }}>
    <h5>확인할 것 더하기</h5>
    <label className="issue-field"><span>영역</span><select value={area} onChange={(e) => setArea(e.target.value as QaArea)}>{QA_AREAS.map((a) => <option key={a} value={a}>{QA_AREA_LABEL[a]}</option>)}</select></label>
    <label className="issue-field"><span>제목</span><input value={title} maxLength={60} placeholder="예: 앱 화면 사이 이동이 불편해요" onChange={(e) => setTitle(e.target.value)} /></label>
    <label className="issue-field"><span>할 일 <small>한 번에 동작 하나</small></span><input value={how} maxLength={300} placeholder="예: 개수 화면에서 무게 화면으로 가 봐요." onChange={(e) => setHow(e.target.value)} /></label>
    <label className="issue-field"><span>정상이면 보이는 것</span><input value={expect} maxLength={300} placeholder="예: 두 번 안에 가요." onChange={(e) => setExpect(e.target.value)} /></label>
    <div className="qa-actions"><button className="vf-primary" disabled={busy || !ready}>더하기</button><button type="button" className="vf-link" onClick={() => setOpen(false)}>그만두기</button></div>
  </form>;
}

function IssueRow({ issue, items, version, busy, post }: { issue: QaIssue; items: QaItem[]; version: number; busy: boolean; post: Post }) {
  const [closing, setClosing] = useState<"fixed" | "wontfix" | null>(null);
  const [text, setText] = useState("");
  const item = items.find((i) => i.id === issue.itemId);
  return <li className={`qa-issue issue-${issue.status}`} id={`issue-${issue.id}`}>
    <div className="qa-issue-head"><span className={`vf-pill sev-${issue.severity}`}>{SEVERITY_LABEL[issue.severity]}</span><b>{issue.title}</b></div>
    <p className="qa-issue-detail">{issue.detail}</p>
    <p className="qa-issue-meta">{QA_ISSUE_KIND_LABEL[issue.kind]} · v{issue.foundInVersion}에서 발견{issue.foundInVersion < version && issue.status === "open" ? " (앞 버전에서 이어짐)" : ""} · 맡은 달그락 {agentName(issue.owner)}{item ? ` · 항목 “${item.title}”` : ""}{issue.by === "agent" ? " · 달그락이 적음" : ""}</p>
    {issue.status !== "open" && issue.resolution && <p className="vf-result vf-pass"><b>{issue.status === "fixed" ? `v${issue.fixedInVersion}에서 고쳤어요` : "고치지 않기로 했어요"}</b><span>{issue.resolution}</span></p>}
    {issue.status === "open" ? (closing ? <form className="vf-form" onSubmit={async (e) => { e.preventDefault(); if (text.trim() && await post("qa", { action: "resolve", issueId: issue.id, status: closing, resolution: text.trim() })) { setClosing(null); setText(""); } }}>
      <label className="vf-label" htmlFor={`res-${issue.id}`}>{closing === "fixed" ? "어떻게 고쳤는지 적어 주세요. 고친 뒤 실물로 다시 확인했을 때 닫아요." : "왜 고치지 않는지 적어 주세요."}</label>
      <div className="vf-row"><textarea id={`res-${issue.id}`} rows={2} maxLength={600} value={text} placeholder={closing === "fixed" ? "예: 받침대를 양면테이프로 다시 붙였어요." : "예: 쓰는 데 지장이 없어서 그대로 둘게요."} onChange={(e) => setText(e.target.value)} /><button className="vf-primary" disabled={busy || !text.trim()}>닫기</button></div>
      <button type="button" className="vf-link" onClick={() => setClosing(null)}>돌아가기</button>
    </form> : <div className="qa-links"><button type="button" className="vf-link" onClick={() => setClosing("fixed")}>고쳤어요</button><button type="button" className="vf-link" onClick={() => setClosing("wontfix")}>고치지 않을게요</button></div>)
      : <button type="button" className="vf-link" disabled={busy} onClick={() => void post("qa", { action: "resolve", issueId: issue.id, status: "open" })}>다시 열기</button>}
  </li>;
}

function Issues({ project, busy, post }: { project: LocalProject; busy: boolean; post: Post }) {
  const qa = qaOf(project);
  const [tab, setTab] = useState<QaIssue["status"]>("open");
  const version = releaseOf(project).current;
  const count = (s: QaIssue["status"]) => qa.issues.filter((x) => x.status === s).length;
  const shown = qa.issues.filter((x) => x.status === tab).sort((a, b) => ["must", "should", "nice"].indexOf(a.severity) - ["must", "should", "nice"].indexOf(b.severity));
  return <section className="qa-issues" id="qa-issues" aria-label="문제 목록">
    <div className="qa-section-head"><h4>문제 목록</h4><button type="button" className="vf-secondary" onClick={() => openIssue()}>문제 적기</button></div>
    <div className="qa-tabs" role="tablist">{(["open", "fixed", "wontfix"] as const).map((s) => <button key={s} role="tab" aria-selected={tab === s} className={tab === s ? "on" : ""} onClick={() => setTab(s)}>{{ open: "열린 것", fixed: "고친 것", wontfix: "고치지 않기로 한 것" }[s]} {count(s)}</button>)}</div>
    {shown.length ? <ul className="qa-issue-list">{shown.map((x) => <IssueRow key={x.id} issue={x} items={qa.items} version={version} busy={busy} post={post} />)}</ul>
      : <p className="muted">{tab === "open" ? "열린 문제가 없어요. 써 보다가 불편하거나 이상한 점이 있으면 ‘문제 적기’로 남겨 주세요." : "아직 없어요."}</p>}
  </section>;
}

function AskAi({ project }: { project: LocalProject }) {
  const qa = qaOf(project);
  const r = releaseOf(project);
  const lines = [
    !qa.enabled ? null : `달그락 대장간의 “${project.name}” 프로젝트 QA 체크리스트를 이 물건에 맞게 채워 줘. 기준 범위는 근거가 있는 값만 써 줘.`,
    qa.enabled ? `“${project.name}” QA 체크리스트에서 다음에 확인할 것 하나를 쉬운 말로 같이 해 보자.` : null,
    qa.issues.some((x) => x.status === "open") ? `“${project.name}”의 열린 문제를 보고, 무엇부터 고치면 좋을지 정리해 줘.` : null,
    r.current > 1 ? `“${project.name}” ${ver(r.current - 1, "을를")} 완성할 때 남긴 기록(설계·조립 결과·QA·문제)을 읽고, v${r.current}에서 고칠 것을 정리해 줘.` : null
  ].filter((x): x is string => !!x);
  if (!lines.length) return null;
  return <section className="qa-ask"><h5>대장에게 물어볼 말</h5><p className="muted">복사해서 대장과의 대화에 붙여 넣으면 이어서 도와줘요.</p>
    {lines.map((l) => <CopyLine key={l} text={l} />)}</section>;
}
function CopyLine({ text }: { text: string }) {
  const [done, setDone] = useState(false);
  return <div className="copy-row qa-copy"><code>{text}</code><button type="button" className="copy-button" onClick={() => { void navigator.clipboard?.writeText(text).then(() => { setDone(true); setTimeout(() => setDone(false), 1500); }); }}>{done ? "복사됨" : "복사"}</button></div>;
}

export default function QaView({ project, onProject, connectorOnly = false }: { project: LocalProject; onProject: (p: LocalProject) => void; connectorOnly?: boolean }) {
  const qa = qaOf(project);
  const release = releaseOf(project);
  const { post, busy, error } = usePersonPost(project.id, onProject);
  const [opened, setOpened] = useState<string | null>(null);
  const [viewVersion, setViewVersion] = useState<number | null>(() => { const v = qaRequest.version; qaRequest.version = null; return v; });
  useEffect(() => {
    const on = (e: Event) => { const v = (e as CustomEvent<{ version?: number }>).detail?.version; qaRequest.version = null; setViewVersion(v ?? null); };
    window.addEventListener(OPEN_QA_EVENT, on);
    return () => window.removeEventListener(OPEN_QA_EVENT, on);
  }, []);
  const locked = release.status === "complete";
  const p = qaProgress(qa);
  const next = qa.items.find((i) => !i.result);
  const carried = carriedIssues(project);
  const pastVersions = release.history.map((h) => h.version).sort((a, b) => b - a);
  const picker = pastVersions.length > 0 && <label className="qa-version"><span>보는 버전</span><select value={viewVersion ?? "now"} onChange={(e) => setViewVersion(e.target.value === "now" ? null : Number(e.target.value))}>
    <option value="now">지금 · v{release.current} {locked ? "완성" : "만드는 중"}</option>
    {pastVersions.filter((v) => !(locked && v === release.current)).map((v) => <option key={v} value={v}>v{v} 완성 기록 (읽기 전용)</option>)}
    {locked && <option value={release.current}>v{release.current} 얼린 설계 (읽기 전용)</option>}
  </select></label>;

  if (viewVersion != null) return <div className="vf-wrap qa-wrap"><div className="artifact-title"><span className="pill">v{viewVersion}</span><h3>v{viewVersion}의 기록</h3></div>{picker}<VersionView project={project} version={viewVersion} /></div>;

  return <div className="vf-wrap qa-wrap">
    <div className="artifact-title"><span className="pill">써 보기</span><h3>다 만든 뒤 확인하기</h3></div>
    {picker}
    {error && <p className="qa-error" role="alert">{error}</p>}
    {carried.length > 0 && <section className="qa-carried"><h4>v{release.current - 1}에서 나온 문제 {carried.length}개</h4><p className="muted">이번 버전에서 고칠 것이에요. 고친 뒤 실물로 확인하면 ‘고쳤어요’로 닫아 주세요.</p>
      <ul>{carried.map((x) => <li key={x.id}><span className={`vf-pill sev-${x.severity}`}>{SEVERITY_LABEL[x.severity]}</span><a href={`#issue-${x.id}`}>{x.title}</a><small>{agentName(x.owner)}</small></li>)}</ul></section>}

    {!qa.enabled ? <section className="qa-off">
      <p><b>써 보기 확인은 “책상에서 한 번 켜졌다”와 “써도 된다” 사이를 확인하는 거예요.</b></p>
      <p>오래 켜 둬도 괜찮은지, 값이 흔들리지 않는지, 선이 빠지면 어떻게 되는지, 처음 보는 사람도 쓸 수 있는지를 하나씩 해 봐요. 무엇을 해 볼지는 달그락이 이 물건에 맞게 골라 드려요.</p>
      <button className="vf-primary" disabled={busy || locked} onClick={() => void post("qa", { action: "toggle", enabled: true })}>써 보기 확인 켜기</button>
      {locked && <p className="muted">완성된 동안에는 켤 수 없어요. {ver(release.current + 1, "을를")} 시작한 뒤에 켜 주세요.</p>}
      <p className="muted">켜지 않아도 완성할 수 있어요. 켜면 모든 항목에 답한 뒤에 완성할 수 있어요.</p>
    </section> : <>
      <header className="vf-head">
        <strong>{p.total}개 중 {p.total - p.unanswered}개 답함</strong>
        <span className="qa-counts"><i className="c-pass">통과 {p.pass}</i><i className="c-fail">실패 {p.fail}</i><i className="c-skip">건너뜀 {p.skipped}</i><i>남음 {p.unanswered}</i></span>
        <div className="vf-bar qa-bar" aria-hidden="true">{p.total > 0 && <><i className="b-pass" style={{ width: `${(p.pass / p.total) * 100}%` }} /><i className="b-fail" style={{ width: `${(p.fail / p.total) * 100}%` }} /><i className="b-skip" style={{ width: `${(p.skipped / p.total) * 100}%` }} /></>}</div>
      </header>
      {locked && <p className="vf-note">{ver(release.current, "으로")} 완성해서 결과를 고칠 수 없어요. {ver(release.current + 1, "을를")} 시작하면 결과가 비워지고 다시 확인해요.</p>}
      {next && !locked ? <section className="qa-next" aria-label="다음에 확인할 것">
        <p className="qa-next-label">다음에 확인할 것 <small>{QA_AREA_LABEL[next.area]} · <span className={`qa-by by-${next.by}`}>{BY_LABEL[next.by]}</span></small></p>
        <h4>{next.title}</h4>
        <ItemBody key={next.id} item={next} locked={false} busy={busy} post={post} />
      </section> : !locked && <p className="vf-note qa-all-done">모든 항목에 답했어요. 아래에서 완성할 수 있어요.</p>}
      {QA_AREAS.map((area) => {
        const list = qa.items.filter((i) => i.area === area);
        if (!list.length) return null;
        return <section key={area} className="vf-stage">
          <h4>{QA_AREA_LABEL[area]}<small>{list.filter((i) => i.result).length}/{list.length}</small></h4>
          <ol className="vf-rungs">{list.map((item) => {
            const st = item.result?.status;
            const open = opened === item.id;
            return <li key={item.id} className={`vf-rung qa-item ${st ? `vf-${st === "skipped" ? "skipped" : st}` : "vf-todo"}${next?.id === item.id ? " vf-now" : ""}`}>
              <div className="qa-item-head">
                <button type="button" className="vf-rung-head" aria-expanded={open} onClick={() => setOpened(open ? null : item.id)}>
                  <span className="vf-pill">{st ? STATUS_LABEL[st] : next?.id === item.id ? "다음" : "아직"}</span>
                  <span className="vf-title">{item.title}</span>
                  <span className={`qa-by by-${item.by}`}>{BY_LABEL[item.by]}</span>
                </button>
                {item.by === "person" && !locked && <button type="button" className="qa-remove" aria-label={`${item.title} 지우기`} title="내가 더한 항목 지우기" disabled={busy} onClick={() => { if (confirm(`“${item.title}” 항목을 지울까요?`)) void post("qa", { action: "remove_item", itemId: item.id }); }}>지우기</button>}
              </div>
              {item.result && !open && <p className="vf-got">{item.result.value != null ? `${item.result.value}${item.measure?.unit ?? ""}` : ""}{item.result.value != null && item.result.note ? " · " : ""}{item.result.note}</p>}
              {open && <ItemBody item={item} locked={locked} busy={busy} post={post} onDone={() => setOpened(null)} />}
            </li>;
          })}</ol>
        </section>;
      })}
      {!locked && <AddItem busy={busy} post={post} />}
    </>}
    {connectorOnly && <AskAi project={project} />}
    <Issues project={project} busy={busy} post={post} />
    {(project.workflow?.phase === "workshop" || release.history.length > 0) && <ReleasePanel project={project} onProject={onProject} />}
    {qa.enabled && !locked && <button type="button" className="vf-link qa-off-link" disabled={busy} onClick={() => { if (confirm("써 보기 확인을 끌까요? 적은 결과는 지우지 않고 남겨 둬요.")) void post("qa", { action: "toggle", enabled: false }); }}>QA 체크리스트 끄기</button>}
  </div>;
}

/** 작업대(status-panel)의 한 칸: QA가 어디까지 왔는지와, QA 탭을 여는 단추 */
export function QaStatusBlock({ project, onOpen }: { project: LocalProject; onOpen: () => void }) {
  const qa = qaOf(project);
  const release = releaseOf(project);
  if (project.workflow?.phase !== "workshop" && !project.qa && !project.release) return null;
  const p = qaProgress(qa);
  const open = qa.issues.filter((x) => x.status === "open").length;
  const line = release.status === "complete" ? `v${release.current} 완성 · 설계가 잠겨 있어요`
    : !qa.enabled ? "다 만들었으면 무엇을 확인할지 알려 드려요"
    : `${p.total}개 중 ${p.total - p.unanswered}개 답함${p.fail ? ` · 실패 ${p.fail}` : ""}`;
  return <section className="status-block"><h3>써 보기 · 완성{release.current > 1 && <small>v{release.current}</small>}</h3>
    <button className="next-card qa-status-card" onClick={onOpen}><small>{release.status === "complete" ? "완성" : qa.enabled ? "확인하는 중" : "다 만든 뒤 확인하기"}</small><strong>{line}</strong><span>{open ? `열린 문제 ${open}개` : "열린 문제 없음"}</span></button>
  </section>;
}
