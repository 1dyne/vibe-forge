"use client";
import { plainText } from "../lib/plain-words";
import { optionTimeText } from "../lib/print-time";
import { useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { pathLabel } from "../lib/housing-words";
import { ACCESS_LABEL, fabricationNext, housingStatus, readyMadeSteps } from "../lib/housing-fit";

// 하우징 정하기: 임시(부품만) 표시, 필요한 안쪽 치수와 구멍, 세 갈래 비교, 기성품 후보 판정, 다시 확인할 것.
// 숫자는 모두 서버 계산(lib/housing-fit.ts)이고 화면은 그대로 보여 주기만 한다.
type Act = (input: Record<string, unknown>) => void;
const won = (n: number | null) => (n == null ? "확인 필요" : `${n.toLocaleString("ko-KR")}원`);
const dims = (v: readonly number[]) => v.join(" × ");
const ACCESS_PILL: Record<string, string> = { ready: "pass", needs_tool: "unknown", needs_service: "unknown", unknown: "unknown" };
const FIT_PILL: Record<string, [string, string]> = { fits: ["pass", "들어가요"], short: ["fail", "모자라요"], unmeasured: ["unknown", "재 주세요"], no_parts: ["unknown", "판정 못 함"] };
const SAY = "하우징 정하자";

/** 완성품 미리보기 맨 위: 지금 상태와 '하우징 정하기'로 가는 길 */
export function HousingBanner({ project, onAction, busy }: { project: LocalProject; onAction?: Act; busy?: boolean }) {
  const s = housingStatus(project);
  const need = s.required;
  if (s.state !== "parts_only" && !s.recheck.form.length && !s.recheck.housing.length) return null;
  return <div className="hd-banner" data-testid="housing-banner">
    {s.state === "parts_only" && <div className="hd-undecided">
      <strong>하우징은 아직 안 정했어요</strong>
      <p>지금은 부품 배치만 보여 드려요.{need ? <> 이 부품들이 들어가려면 안쪽이 최소 <b>가로 {need.partsMm[0]} × 세로 {need.partsMm[1]} × 높이 {need.partsMm[2]}mm</b>는 되어야 해요.</> : null} 회로는 먼저 진행할 수 있고, 3D 승인과 제작 파일은 하우징을 정한 뒤에 열려요.</p>
      <a className="hd-go" href="#housing-decide">하우징 정하기 ↓</a>
    </div>}
    <Recheck title="완성품 형태를 다시 확인해 주세요" reasons={s.recheck.form.map((r) => r.message)} onConfirm={onAction ? () => onAction({ action: "recheck_confirm", target: "form" }) : undefined} busy={busy} />
    <Recheck title="하우징 계획을 다시 확인해 주세요" reasons={s.recheck.housing.map((r) => r.message)} onConfirm={onAction ? () => onAction({ action: "recheck_confirm", target: "housing" }) : undefined} busy={busy} />
  </div>;
}

function Recheck({ title, reasons, onConfirm, busy }: { title: string; reasons: string[]; onConfirm?: () => void; busy?: boolean }) {
  if (!reasons.length) return null;
  return <div className="hd-recheck" data-testid="housing-recheck">
    <strong>다시 확인 필요 · {title}</strong>
    <ul>{reasons.map((r, i) => <li key={i}>{r}</li>)}</ul>
    <p>연결한 AI에게 고쳐 달라고 하거나, 직접 확인했다면 아래를 눌러 주세요. 풀리기 전에는 빌드 시작과 제작 파일이 막혀요.</p>
    {onConfirm && <button disabled={busy} onClick={onConfirm}>확인했어요</button>}
  </div>;
}

export function HousingDecide({ project }: { project: LocalProject }) {
  const s = housingStatus(project);
  const [copied, setCopied] = useState(false);
  const need = s.required;
  if (s.state === "no_form") return null;
  const readyMade = s.chosen === "ready_made" || s.bodyFeel === "ready_made" || s.candidates.length > 0 || (project.housing?.regions ?? []).some((r) => r.method === "off_the_shelf");
  const copy = () => { try { void navigator.clipboard?.writeText(SAY); } catch { /* 복사가 안 되는 브라우저에서는 글자를 보고 직접 적는다 */ } setCopied(true); };
  return <section className="hd" id="housing-decide" data-testid="housing-decide">
    <div className="artifact-title"><span className="pill">하우징 정하기</span><h3>{s.stateLabel}</h3></div>
    <p className="hd-feel"><b>몸의 느낌</b> {s.bodyFeelLabel ?? "아직 안 물었어요"}{s.startPlain ? <span className="muted"> · {s.startPlain}</span> : null}</p>

    {s.state === "parts_only" && <div className="hd-say">
      <p>하우징을 정하려면 연결한 AI에게 이렇게 말해 주세요.</p>
      <div><code>{SAY}</code><button onClick={copy}>{copied ? "복사했어요" : "복사"}</button></div>
      <p className="muted">기성품·손으로 만들기·3D 프린트 같은 길을 비용·시간·도구와 함께 견줘 드려요. 고르면 겉모양을 넣어 형태를 확정해요.</p>
    </div>}

    {need && <div className="hd-size" data-testid="housing-required">
      <h4>필요한 안쪽 치수</h4>
      <p className="hd-num"><b>{dims(need.innerMm)} mm</b><small>가로 × 세로 × 높이 · 여유 포함</small></p>
      <ul>
        <li>부품만 딱 감싸면 {dims(need.partsMm)} mm예요.</li>
        {need.clearance.map((c, i) => <li key={i}>{c.axis}에 +{c.addMm}mm: {c.why}</li>)}
        <li>{need.basis}</li>
        {need.notes.map((n, i) => <li key={`n${i}`}>{plainText(project, n)}</li>)}
      </ul>
    </div>}

    {s.preCut && <div className="hd-holes" data-testid="housing-openings"><h4>뚫을 구멍 없음</h4><p className="muted">이 케이스는 구멍이 이미 뚫려 나와요.</p></div>}
    {s.openings.length > 0 && <div className="hd-holes" data-testid="housing-openings">
      <h4>뚫어야 할 구멍 {s.openings.length}개</h4>
      <ul>{s.openings.map((o, i) => <li key={i}><b>{o.name}</b> · {o.faceLabel} · {o.sizeMm[0]} × {o.sizeMm[1]} mm<br /><span className="muted">{o.where}</span></li>)}</ul>
    </div>}

    <div className="hd-options" data-testid="housing-options">
      <h4>갈래 비교</h4>
      {s.options.length === 0 ? <p className="notice">아직 비교가 없어요. 연결한 AI가 기성품 · 손으로 만들기 · 3D 프린트·주형을 비용·시간·필요 도구와 함께 견줘 여기에 보여 드려요.</p> : <>
        <p className="muted">가진 도구와 3D 프린터를 쓸 수 있는지에 맞춰 순서를 정했어요.{s.why ? ` 달그락의 권고: ${s.why}` : ""}</p>
        <div className="hd-cards">{s.options.map((o, i) => <article key={o.path} className={s.chosen === o.path ? "chosen" : ""}>
          <header><span className="hd-rank">{i + 1}</span><b>{pathLabel(o)}</b></header>
          <p className="hd-tags">{s.chosen === o.path && <span className="pill pass">고른 길</span>}{s.recommended === o.path && <span className="pill">추천</span>}<span className={`pill ${ACCESS_PILL[o.access]}`}>{ACCESS_LABEL[o.access]}</span></p>
          <p>{o.what}</p>
          <dl>
            <dt>비용</dt><dd>{won(o.costKRW)}</dd>
            <dt>시간</dt><dd>{optionTimeText(project, o)}</dd>
            <dt>도구</dt><dd>{o.tools.join(", ") || "없음"}{o.missingTools.length > 0 && <><br /><span className="hd-missing">없는 것: {o.missingTools.join(", ")}</span></>}</dd>
          </dl>
          <p className="muted">{o.tradeoff}</p>
        </article>)}</div>
      </>}
    </div>

    {readyMade && <div className="hd-ready" data-testid="housing-candidates">
      <h4>기성품 후보</h4>
      {s.candidates.length === 0 && <p className="muted">아직 기록한 물건이 없어요. 매장에서 안쪽 가로·세로·높이를 자로 재서 AI에게 알려 주세요{need ? ` (안쪽이 ${dims(need.innerMm)} mm보다 커야 해요)` : ""}.</p>}
      <ul>{s.candidates.map((c) => { const [cls, label] = FIT_PILL[c.fit.verdict]; return <li key={c.id}>
        <b>{c.kind}</b>{c.where ? ` · ${c.where}` : ""}{c.priceKRW != null ? ` · ${won(c.priceKRW)}` : ""} <span className={`pill ${cls}`}>{label}</span>
        <br />{c.measuredInnerMm ? <>안쪽 {dims(c.measuredInnerMm)} mm <span className="muted">({c.basis === "listing" ? "판매 페이지에 적힌 값" : "잰 값"})</span></> : <span className="muted">안쪽 치수를 아직 재지 않았어요</span>}
        <br /><span className="muted">{c.fit.message}</span>
        {c.url && <><br /><a href={c.url} target="_blank" rel="noreferrer noopener">상품 링크</a></>}
        {c.note && <><br /><span className="muted">{c.note}</span></>}
      </li>; })}</ul>
      {s.openings.length > 0 && <details><summary>기성품에 구멍 뚫는 순서</summary><ol>{readyMadeSteps(s.openings).map((x, i) => <li key={i}>{x}</li>)}</ol><p className="muted">칼·드릴을 쓸 때는 통을 바닥에 고정하고, 자르는 방향에 손을 두지 않아요.</p></details>}
    </div>}

    {s.blockers.length > 0 && <div className="hd-gate" data-testid="housing-gate"><strong>아직 열리지 않은 것: 빌드 시작 · 제작 파일 · 조립 가이드의 하우징 단계</strong><ul>{s.blockers.map((b, i) => <li key={i}>{b}</li>)}</ul><p>{fabricationNext(project)}</p></div>}
  </section>;
}
