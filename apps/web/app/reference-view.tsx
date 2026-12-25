"use client";
import { useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { NOT_READ, ORIGIN_MARK, referenceBrief } from "../lib/reference-build/core";
import { PART_ROLES } from "../lib/reference-build/types";
import { OriginalFirmware } from "./original-firmware";
import { generatedCredit, SHAPE3D_UNCONFIRMED } from "../lib/shape3d";

// 그대로 만들기: 원작과 출처. 달그락이 설계한 것이 아니라 원작에서 들여온 것임을 분명히 보여 준다.
// 순서: 사람이 고를 것(검사가 원작과 다르게 말한 곳) → 달라진 곳 → 라이선스 → 들여온 것 → 확인하지 못한 것.
const src = (s: string | null) => s ?? NOT_READ;

export function ReferenceView({ project, onProject, connectorOnly = false }: { project: LocalProject; onProject?: (p: LocalProject) => void; connectorOnly?: boolean }) {
  const brief = referenceBrief(project);
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [notes, setNotes] = useState<Record<string, string>>({});
  const generated = (project.uploads ?? []).filter((u) => u.origin);
  if (!brief) return generated.length ? <div className="plan-view ref-view"><div className="artifact-title"><span className="pill">출처</span><h3>원작과 출처</h3></div><GeneratedOrigins project={project} /></div> : null;
  const talk = connectorOnly ? "쓰고 계신 AI 대화창" : "왼쪽 대화창";
  async function decide(decisionId: string, choice: "keep_original" | "fix") {
    setBusy(decisionId); setError("");
    try {
      const res = await fetch(`/api/projects/${project.id}/reference`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "decide", decisionId, choice, note: notes[decisionId] ?? "" }) });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) setError(body.error ?? "저장하지 못했어요. 다시 해 주세요."); else onProject?.(body.project);
    } catch { setError("저장하지 못했어요. 연결을 확인하고 다시 해 주세요."); }
    setBusy(null);
  }
  const marks = brief.marks;
  const t = brief.licenses;
  return <div className="plan-view ref-view">
    <div className="artifact-title"><span className="pill">그대로 만들기</span><h3>원작과 출처</h3></div>
    <p><a href={brief.url} target="_blank" rel="noopener noreferrer">{brief.title}</a></p>
    <p className="muted">읽은 버전: {brief.commit ?? NOT_READ} · {brief.readFrom === "read" ? "AI가 링크를 직접 읽었어요" : "붙여 준 글에서 옮겼어요"} · 달그락 서버는 원작을 열거나 내려받지 않아요.</p>
    {brief.summary && <p>{brief.summary}</p>}
    {/* 지시처럼 읽혀서 가린 원작의 글. 원문은 사람만 여기서 본다(AI에게는 가지 않는다) */}
    {(project.referenceBuild?.held?.length ?? 0) > 0 && <details><summary>가린 글 {project.referenceBuild!.held!.length}개</summary><p className="muted">원작에 AI에게 시키는 말처럼 읽히는 글이 있어 가렸어요. 달그락은 이 글을 따르지 않아요.</p><ul>{project.referenceBuild!.held!.map((h, i) => <li key={i}>{h.text}</li>)}</ul></details>}
    <ul className="ref-marks" aria-label="설계 자리">
      {([["buildPlan", "설계도"], ["circuit", "회로"], ["productForm", "완성품 형태"], ["firmware", "펌웨어"]] as const).map(([k, label]) => <li key={k}><span className={`pill ${marks[k] ? "pass" : "unknown"}`}>{marks[k] ? ORIGIN_MARK : brief.applied?.[k] ? "원작과 달라졌어요" : "아직 안 넣었어요"}</span> {label}</li>)}
    </ul>
    {!brief.applied && <p className="notice">아직 설계 자리에 넣지 않았어요. '빌드 시작'을 누른 뒤 {talk}에 "원작을 설계에 넣어 줘"라고 말해 주세요.</p>}
    {brief.applied && brief.applied.skipped.length > 0 && <details><summary>넣지 못한 것 {brief.applied.skipped.length}개</summary><ul>{brief.applied.skipped.map((s, i) => <li key={i}>{s}</li>)}</ul></details>}

    <section aria-labelledby="ref-decide-title">
      <h4 id="ref-decide-title">검사가 원작과 다르게 말한 곳</h4>
      <p className="muted">달그락은 원작을 조용히 고치지 않아요. 원작대로 둘지, 고칠지 골라 주세요. 고른 것은 기록으로 남아요.</p>
      {error && <p className="notice" role="alert">{error}</p>}
      {brief.decisions.length === 0 && <p className="muted">{brief.applied?.circuit ? "지금은 없어요. 그래도 실물로 확인한 것은 아니에요." : "회로를 넣으면 검사 결과가 여기에 나와요."}</p>}
      {brief.decisions.map((d) => <article className={`ref-decision ${d.status}`} key={d.id}>
        <header><span className={`pill ${d.severity === "blocked" ? "fail" : "unknown"}`}>{d.severity === "blocked" ? "꼭 고칠 것" : "주의"}</span><span className="pill">{{ wiring: "배선", power: "전원", fit: "외형" }[d.topic]}</span>{d.status !== "open" && <span className="pill pass">{d.status === "keep_original" ? "원작대로 두기로 했어요" : "고치기로 했어요"}{d.decidedAt ? ` · ${d.decidedAt.slice(0, 10)}` : ""}</span>}</header>
        <dl><dt>원작은 이렇게 했어요</dt><dd>{d.original}</dd><dt>검사는 이렇게 말해요</dt><dd>{d.check}{d.fix && <><br /><span className="muted">고치는 방법: {d.fix}</span></>}</dd></dl>
        <p className="muted">{d.stays}</p>
        <label className="ref-note">이유 (적지 않아도 돼요)<input type="text" maxLength={400} value={notes[d.id] ?? d.note} onChange={(e) => setNotes({ ...notes, [d.id]: e.target.value })} /></label>
        <div className="ref-choices" role="group" aria-label="원작대로 둘까요, 고칠까요?">
          <button type="button" aria-pressed={d.status === "keep_original"} disabled={!!busy || !onProject} onClick={() => decide(d.id, "keep_original")}>원작대로 둘게요</button>
          <button type="button" aria-pressed={d.status === "fix"} disabled={!!busy || !onProject} onClick={() => decide(d.id, "fix")}>고칠게요</button>
        </div>
      </article>)}
      {brief.pastDecisions.length > 0 && <details><summary>지금은 검사에 나오지 않는 지난 선택 {brief.pastDecisions.length}개</summary><ul>{brief.pastDecisions.map((d) => <li key={d.id}><b>{d.choice === "keep_original" ? "원작대로" : "고치기"}</b> ({d.decidedAt.slice(0, 10)}) · 원작: {d.original} · 검사: {d.check}</li>)}</ul></details>}
    </section>

    <OriginalFirmware project={project} onProject={onProject} />

    <section aria-labelledby="ref-dev-title">
      <h4 id="ref-dev-title">원작과 달라진 곳</h4>
      {brief.deviations.length === 0 ? <p className="muted">{brief.applied ? "없어요. 들여온 그대로예요." : "아직 설계 자리에 넣지 않았어요."}</p>
        : <div className="ref-table" role="table" aria-label="원작과 달라진 곳"><div role="row" className="head"><span role="columnheader">무엇</span><span role="columnheader">원작</span><span role="columnheader">지금</span></div>
          {brief.deviations.map((d, i) => <div role="row" key={i}><span role="cell"><b>{d.what}</b><br /><small className="muted">{d.why}</small></span><span role="cell">{d.original}</span><span role="cell">{d.now}</span></div>)}</div>}
    </section>

    <section aria-labelledby="ref-license-title">
      <h4 id="ref-license-title">라이선스</h4>
      <p className="muted">달그락은 써도 되는지 판단하지 않아요. 원문의 조건을 자리마다 그대로 옮겼어요. 하드웨어 도면, 코드, 외형 파일의 라이선스는 서로 다를 수 있어요.</p>
      {t.rows.map((r) => <article className="ref-license" key={r.scope}>
        <header><b>{r.label}</b><span className={`pill ${r.status === "read" ? "" : "unknown"}`}>{r.name}</span></header>
        <p className="muted">원작자 표시: {r.holder ?? NOT_READ} · 읽은 곳: {src(r.source)}</p>
        {r.conditions.length > 0 && <><p className="ref-quote-label">원문 조건</p><ul className="ref-quote">{r.conditions.map((c, i) => <li key={i}>{c}</li>)}</ul></>}
        {r.note && <p className="notice">{r.note}</p>}
      </article>)}
      <div className="ref-uses" aria-label="쓰임별로 볼 것">{t.uses.map((u) => <div key={u.use}><strong>{u.label}</strong><p>{u.say}</p><ul>{u.conditions.map((c) => c.conditions.length ? c.conditions.map((x, i) => <li key={`${c.scope}-${i}`}><b>{c.scope}</b> ({c.name}): {x}</li>) : <li key={c.scope}><b>{c.scope}</b>: {c.note || c.name}</li>)}</ul></div>)}</div>
      {t.advice && <p className="notice">{t.advice}</p>}
      <details><summary>출처 표시 글 (내려받는 문서에 자동으로 들어가요)</summary><pre className="ref-credit">{brief.attribution}</pre></details>
    </section>

    <GeneratedOrigins project={project} />

    <section aria-labelledby="ref-in-title">
      <h4 id="ref-in-title">원작에서 들여온 것</h4>
      <p>보드: <b>{brief.board.model ?? NOT_READ}</b> · 공급 전압 {brief.board.supplyVoltage != null ? `${brief.board.supplyVoltage}V` : NOT_READ} <small className="muted">({src(brief.board.source)})</small></p>
      <h5>부품 {brief.parts.length}개</h5>
      {brief.parts.length === 0 ? <p className="muted">{NOT_READ}</p> : <ul className="ref-parts">{brief.parts.map((p) => <li key={p.ref}>
        <b>{p.ref}</b> {p.name} <span className="muted">· {PART_ROLES[p.role]} · {p.qty == null ? `수량 ${NOT_READ}` : `${p.qty}개`}</span> <span className={`pill ${p.card === "대조함" ? "pass" : p.card === "값 미검증" ? "unknown" : ""}`}>{p.card === "대조함" ? "부품 카드와 대조함" : p.card}</span>
        <br /><small className="muted">읽은 곳: {src(p.source)}{p.buyUrl ? <> · <a href={p.buyUrl} target="_blank" rel="noopener noreferrer">원작의 구매 링크</a></> : " · 원작에 구매 링크 없음"}</small>
      </li>)}</ul>}
      <h5>배선 {brief.wiring.length}묶음</h5>
      {brief.wiring.length === 0 ? <p className="muted">{NOT_READ}</p> : <ul className="ref-parts">{brief.wiring.map((n) => <li key={n.name}><b>{n.name}</b> <code>{n.pins.join(" - ")}</code><br /><small className="muted">읽은 곳: {src(n.source)}</small></li>)}</ul>}
      <h5>펌웨어</h5>
      {brief.firmware ? <dl className="ref-fw"><dt>방식</dt><dd>{brief.firmware.useOriginal ? "원작 펌웨어를 원작의 방법으로 빌드해 올려요. 달그락은 펌웨어를 새로 만들지 않고, 원작 코드를 가져오거나 보관하지도 않아요." : "원작 펌웨어의 자리만 적어 뒀어요."}</dd><dt>저장소 경로</dt><dd>{src(brief.firmware.repoPath)}</dd><dt>빌드 방법</dt><dd>{src(brief.firmware.buildMethod)}</dd><dt>버전</dt><dd>{src(brief.firmware.version)}</dd>{brief.firmware.settings.length > 0 && <><dt>넣을 값</dt><dd><ul>{brief.firmware.settings.map((s) => <li key={s.name}><code>{s.name}</code> {s.value ?? "직접 정해요"}{s.note ? ` · ${s.note}` : ""}</li>)}</ul></dd></>}<dt>읽은 곳</dt><dd>{src(brief.firmware.source)}</dd></dl> : <p className="muted">{NOT_READ}</p>}
      <h5>외형 파일 {brief.shapeFiles.length}개</h5>
      {brief.shapeFiles.length === 0 ? <p className="muted">{NOT_READ}</p> : <ul className="ref-parts">{brief.shapeFiles.map((f) => <li key={f.id}><b>{f.name}</b> <span className="muted">{f.format.toUpperCase()} · {f.what}</span> <span className={`pill ${f.uploaded.length ? "pass" : "unknown"}`}>{f.uploaded.length ? "올렸어요" : "아직 안 올렸어요"}</span>
        <br /><small className="muted">권장 출력 조건: {src(f.printNotes)}{f.url ? <> · <a href={f.url} target="_blank" rel="noopener noreferrer">받을 주소</a></> : ` · 받을 주소는 ${NOT_READ}`}</small></li>)}</ul>}
      {brief.shapeFiles.length > 0 && <p className="muted">달그락 서버는 원작의 파일을 대신 내려받지 않아요. 받을 주소에서 직접 받아 작업대의 '외형파일'에 올려 주세요.</p>}
      <h5>원작의 조립 순서 (요약)</h5>
      {brief.assembly.length === 0 ? <p className="muted">{NOT_READ}</p> : <ol>{brief.assembly.map((a, i) => <li key={i}>{a.text} <small className="muted">({src(a.source)})</small></li>)}</ol>}
      <h5>원작이 밝힌 주의점</h5>
      {brief.cautions.length === 0 ? <p className="muted">{NOT_READ}. 없다는 뜻이 아니에요.</p> : <ul>{brief.cautions.map((a, i) => <li key={i}>{a.text} <small className="muted">({src(a.source)})</small></li>)}</ul>}
    </section>

    <section aria-labelledby="ref-un-title">
      <h4 id="ref-un-title">원작에서 확인하지 못한 것</h4>
      {brief.unverified.length === 0 ? <p className="muted">없어요.</p> : <><p className="muted">비어 있는 것은 통과가 아니에요. 원작에서 직접 확인하거나 {talk}에 알려 주세요.</p><ul>{brief.unverified.map((u, i) => <li key={i}>{u}</li>)}</ul></>}
    </section>
  </div>;
}

/** 그림에서 만든 외형의 출처: 만든 도구, 라이선스, 원본 그림 이름, 확인하지 못한 라이선스 (lib/shape3d.ts) */
function GeneratedOrigins({ project }: { project: LocalProject }) {
  const generated = (project.uploads ?? []).filter((u) => u.origin);
  if (!generated.length) return null;
  return <section aria-labelledby="ref-generated-title">
    <h4 id="ref-generated-title">그림에서 만든 외형</h4>
    <p className="muted">내 컴퓨터의 연결 앱이 그림 한 장에서 만든 외형이에요. 달그락 서버는 원본 그림을 저장하지 않았어요.</p>
    {generated.map((u) => <article className="ref-license" key={u.id}>
      <header><b>{u.name}</b><span className="pill">{u.origin!.tool}</span></header>
      <p className="muted">원본 그림: {u.origin!.image} · 라이선스: {u.origin!.license}</p>
    </article>)}
    <p className="notice">{SHAPE3D_UNCONFIRMED}</p>
    <p className="muted">원본 그림의 저작권과 그 그림으로 만든 모양을 써도 되는지는 달그락이 판단하지 않아요. 직접 그린 그림이 아니면 그림 주인의 조건을 확인해 주세요.</p>
    <details><summary>출처 표시 글 (내려받는 문서에 자동으로 들어가요)</summary><pre className="ref-credit">{generated.map((u) => generatedCredit(u.name, u.origin!)).join("\n\n")}</pre></details>
  </section>;
}

/** 다른 화면(회로·설계도·완성품)의 제목 옆에 붙이는 '원작 그대로' 표시 */
export function OriginPill({ on }: { on: boolean }) {
  return on ? <span className="pill pass" title="공개된 원작에서 들여온 그대로예요. 달그락이 새로 설계하지 않았어요.">{ORIGIN_MARK}</span> : null;
}
