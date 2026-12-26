"use client";
import { ReferenceImages } from "./reference-gallery";
import { useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { costLabel, costNote, costSplit, handsOnLabel, powerLabel, projectNumbers, weeksLabel, type ProjectNumbers } from "../lib/project-numbers";
import { AnalysisView, Flames } from "./analysis-view";
import { ResearchView } from "./research-view";
import { PartScoutView } from "./part-scout-view";
import { BLOCK_KEYS, BRAIN, MOTION, MOTION_ORDER, PRICE_BAND, RECEIPT_KINDS, betterIfBuying, chosenOption, receiptTotals, referenceFindings, type ProjectReference } from "../lib/scope";

// 첫 대화: 이건 어떤 급의 물건인지 → 무엇으로 이루어지는지(기능 블록, 사람이 고름) → 따라 해 보고 싶은 링크 → 왜 최소 이만큼 드는지(영수증).
// 데이터는 달그락이 도구(set_project_scope·record_reference·set_build_plan)로 넣고, 사람은 고르기·링크 넣기만 한다.
type Act = (input: Record<string, unknown>) => void;
const won = (v: number | null | undefined) => v == null ? "가격 미정" : `${v.toLocaleString("ko-KR")}원`;
const stars = (n: number) => "●".repeat(n) + "○".repeat(5 - n);
const MODE = { as_is: "그대로 따라 하기", modify: "이 부분을 바꿔서", undecided: "아직 안 정했어요" } as const;

export function ScopeView({ project, onAction, busy, connectorOnly = false }: { project: LocalProject; onAction: Act; busy: boolean; connectorOnly?: boolean }) {
  const scope = project.scope;
  const plan = project.buildPlan;
  const numbers = projectNumbers(project);
  const receipt = plan?.cost.receipt ?? [];
  const talk = connectorOnly ? "쓰고 계신 AI(Claude·ChatGPT) 대화창에" : "왼쪽 대화창에";
  return <div className="plan-view scope-view">
    <div className="artifact-title"><span className="pill">첫 대화</span><h3>무엇을 만들려는지 자리 잡기</h3></div>
    {scope?.analysis && <AnalysisView project={project} analysis={scope.analysis} onAction={onAction} busy={busy} talk={talk} />}
    <ol className="scope-steps" aria-label="첫 대화 순서">
      <li className={scope ? "done" : "now"}>어떤 급의 물건인지</li>
      <li className={scope ? (scope.blocks.some((b) => b.chosen == null) ? "now" : "done") : ""}>무엇으로 이루어지는지</li>
      <li className={project.references?.length ? "done" : ""}>따라 할 링크 (있으면)</li>
      <li className={receipt.length ? "done" : plan ? "" : ""}>얼마가 드는지</li>
    </ol>

    {!scope && <div className="scope-empty">
      <p><b>아직 아이디어 분석이 없어요.</b></p>
      <p>{talk} 만들고 싶은 것을 한두 문장으로 적어 주세요. 달그락이 어떤 개발이 얼마나 들어가는지(전자 회로 · 기구 · 소프트웨어 · 디자인의 비율과 항목별 난이도)를 먼저 정리해 드려요. 정리를 보고 '설계 받기'를 누르면 그때부터 영역별로 만들어요.</p>
      <p className="muted">예: "책상 위에서 내 얼굴을 보면 인사하는 작은 로봇", "화분 흙이 마르면 알려 주는 장치"</p>
    </div>}

    {scope && <section className="scope-tier" aria-labelledby="scope-tier-title">
      <h4 id="scope-tier-title">이건 <b>{scope.label}</b> 급이에요</h4>
      <p>{scope.why}</p>
      <TierGrid motion={scope.motion} brain={scope.brain} />
      <p className={`scope-territory ${scope.territory.verified ? "verified" : ""}`}>{scope.territory.verified ? "✓ " : "ⓘ "}{scope.territory.note}</p>
      <dl className="scope-facts">
        {/* 설계가 나온 뒤에는 실제 살 것의 합을 보인다(다른 화면과 같은 값). 아이디어 때의 어림 범위는 설계 전에만 */}
        {costLabel(numbers) ? <div><dt>살 것</dt><dd>{costLabel(numbers)}{costNote(numbers) && <small> {costNote(numbers)}</small>}</dd></div> : <div><dt>대략의 비용</dt><dd>{scope.estimate.minKRW == null && scope.estimate.maxKRW == null ? "아직 몰라요" : `${won(scope.estimate.minKRW)} ~ ${won(scope.estimate.maxKRW)}`}{scope.estimate.basis === "assumed" && <span className="pill unknown">어림</span>}</dd></div>}
        {weeksLabel(numbers) ? <div><dt>전체 기간</dt><dd>{weeksLabel(numbers)} <small>배송·기다림 포함</small></dd></div> : <div><dt>기간</dt><dd>{scope.estimate.weeks} <small>어림</small></dd></div>}
        {handsOnLabel(numbers) && <div><dt>손작업</dt><dd>{handsOnLabel(numbers)}</dd></div>}
        <div><dt>난이도</dt><dd>{scope.analysis ? <Flames n={scope.estimate.difficulty} /> : <span aria-label={`5 중 ${scope.estimate.difficulty}`}>{stars(scope.estimate.difficulty)}</span>}</dd></div>
      </dl>
      {scope.risks.length > 0 && <><h5>조심할 것</h5><ul>{scope.risks.map((r, i) => <li key={i}>{r}</li>)}</ul></>}
      {scope.checkAt.length > 0 && <div className="scope-law"><h5>공식 기준을 확인하세요</h5><p className="muted">달그락은 법규를 대신 판단하지 않아요. 만들기 전에 아래에서 확인해 주세요. 안전 검토에도 같은 항목이 들어갔어요.</p>
        <ul>{scope.checkAt.map((c) => <li key={c.domain}><b>{c.label}</b><ul>{c.where.map((w, i) => <li key={i}>{w}</li>)}</ul></li>)}</ul></div>}
      {scope.nextTier && <div className="scope-next"><h5>한 칸 더 가면: {scope.nextTier.label}</h5><ul>{scope.nextTier.needs.map((n, i) => <li key={i}>{n}</li>)}</ul>{scope.nextTier.addedKRW != null && <p className="muted">더 드는 비용 약 {won(scope.nextTier.addedKRW)}</p>}</div>}
    </section>}

    {scope && <section aria-labelledby="scope-blocks-title">
      <h4 id="scope-blocks-title">무엇으로 이루어지나요</h4>
      <p className="muted">블록마다 기술을 하나 골라 주세요. 고르지 않으면 달그락의 권고(★)대로 가요.</p>
      {scope.blocks.map((block) => {
        const current = chosenOption(block);
        return <fieldset className="scope-block" key={block.key}>
          <legend><b>{BLOCK_KEYS[block.key]}</b> <span className="muted">— {block.need}</span></legend>
          <div className="scope-options" role="radiogroup" aria-label={BLOCK_KEYS[block.key]}>
            {block.options.map((o, i) => {
              const on = (block.chosen ?? block.recommended) === i;
              return <button type="button" role="radio" aria-checked={on} key={i} className={`scope-option${on ? " on" : ""}`} disabled={busy} onClick={() => onAction({ action: "scope_choose", blockKey: block.key, option: i })}>
                <span className="so-head"><b>{o.name}</b>{block.recommended === i && <span className="pill">★ 권고</span>}{o.usesOwned && <span className="pill owned">가진 부품</span>}{block.bestFit === i && block.bestFit !== block.recommended && <span className="pill fit">재고가 없다면 이것</span>}</span>
                <span className="so-meta">{won(o.costKRW)} · 난이도 {stars(o.difficulty)}</span>
                <span className="so-good">좋은 점: {o.good}</span>
                <span className="so-lose">포기: {o.tradeoff}</span>
              </button>;
            })}
          </div>
          {betterIfBuying(block) && <p className="scope-stock-note">권고(★)는 가진 부품을 쓰려고 고른 것이에요. 재고를 생각하지 않으면 <b>{betterIfBuying(block)!.name}</b>가 이 일에 더 맞아요. 둘의 차이를 보고 골라 주세요.</p>}
          {!betterIfBuying(block) && block.options[block.recommended]?.usesOwned && block.bestFit === block.recommended && <p className="muted">권고(★)는 가진 부품이에요. 재고가 없었어도 같은 것을 권했을 선택이에요.</p>}
          {block.key === "power" && powerLabel(project) && <p className="muted">설계에서 정한 전원: <b>{powerLabel(project)}</b></p>}
          {!(block.key === "power" && powerLabel(project)) && <p className="muted">{block.chosen == null ? `아직 안 골랐어요 → 권고대로 '${current.name}'로 가요. 이유: ${block.why}` : `골랐어요: ${current.name}`}</p>}
        </fieldset>;
      })}
    </section>}

    <ResearchView project={project} />
    <PartScoutView project={project} />

    <References project={project} onAction={onAction} busy={busy} talk={talk} />

    <section aria-labelledby="scope-receipt-title">
      <h4 id="scope-receipt-title">얼마가 드나요</h4>
      {!plan && <p className="muted">설계도가 나오면 여기에 부품별 금액과 합계가 보여요. 예산이 모자라면 왜 최소 그만큼 드는지 영수증으로 보여 드려요.</p>}
      {plan && <Receipt plan={plan} numbers={numbers} />}
    </section>
  </div>;
}

function TierGrid({ motion, brain }: { motion: keyof typeof MOTION; brain: keyof typeof BRAIN }) {
  const short = { none: "안 움직임", little: "조금 움직임", mobile: "돌아다님·물건 다룸", learned: "배워서 움직임" } as const;
  return <div className="tier-grid" role="table" aria-label="급을 나누는 기준: 움직임과 두뇌 위치">
    <div role="row" className="tier-row head"><span role="columnheader" /><span role="columnheader">두뇌가 바깥</span><span role="columnheader">두뇌가 몸 안</span></div>
    {MOTION_ORDER.map((m) => <div role="row" className="tier-row" key={m}><span role="rowheader">{short[m]}</span>
      {(["external", "onboard"] as const).map((b) => <span role="cell" key={b} className={m === motion && b === brain ? "here" : ""}>{m === motion && b === brain ? "← 여기" : ""}</span>)}
    </div>)}
    <p className="muted">{MOTION[motion]} · {BRAIN[brain]}</p>
  </div>;
}

function References({ project, onAction, busy, talk }: { project: LocalProject; onAction: Act; busy: boolean; talk: string }) {
  const refs = project.references ?? [];
  const [url, setUrl] = useState("");
  const [mode, setMode] = useState<ProjectReference["mode"]>("as_is");
  const [changes, setChanges] = useState("");
  const valid = /^https:\/\/\S+\.\S+/.test(url.trim());
  return <section aria-labelledby="scope-refs-title">
    <h4 id="scope-refs-title">따라 해 보고 싶은 것</h4>
    <p className="muted">GitHub 저장소, 튜토리얼, 영상, 공개 프로젝트 주소를 넣으면 달그락이 그것을 출발점으로 삼아요. 달그락 서버는 링크를 열지 않아요 — 내용은 AI가 읽거나, 못 읽으면 부품 목록을 {talk} 붙여 달라고 해요.</p>
    {refs.map((r) => <article className="scope-ref" key={r.id}>
      <header><a href={r.url} target="_blank" rel="noopener noreferrer">{r.title}</a>{r.addedBy === "onboarding" && <span className="pill">온보딩 추천</span>}</header>
      <p className="muted">출처 {new URL(r.url).hostname.replace(/^www\./, "")} · 원작자 {r.author ?? "모름"} · 라이선스 {r.license ?? "모름"} · {r.readStatus === "read" ? "내용 읽음" : r.readStatus === "pasted" ? "붙여 준 내용" : "아직 안 읽음"}</p>
      <ReferenceImages reference={r} />
      {r.summary && <p>{r.summary}</p>}
      {r.parts.length > 0 && <p className="muted">부품: {r.parts.slice(0, 8).join(", ")}{r.parts.length > 8 ? ` 외 ${r.parts.length - 8}개` : ""}</p>}
      <div className="scope-ref-mode" role="radiogroup" aria-label={`${r.title}: 어떻게 따라 할지`}>
        {(["as_is", "modify"] as const).map((m) => <button type="button" role="radio" aria-checked={r.mode === m} key={m} className={r.mode === m ? "on" : ""} disabled={busy} onClick={() => onAction({ action: "reference_mode", referenceId: r.id, mode: m, changes: r.changes })}>{MODE[m]}</button>)}
        <button type="button" className="ref-remove" disabled={busy} onClick={() => { if (confirm("이 참고 링크를 지울까요?")) onAction({ action: "reference_remove", referenceId: r.id }); }}>지우기</button>
      </div>
      {r.mode === "modify" && <ChangeNote reference={r} onAction={onAction} busy={busy} />}
      {referenceFindings(r).length > 0 && <ul className="scope-findings">{referenceFindings(r).map((f, i) => <li key={i}>{f}</li>)}</ul>}
    </article>)}
    <form className="scope-ref-add" onSubmit={(e) => { e.preventDefault(); if (!valid) return; onAction({ action: "reference_add", url: url.trim(), mode, changes: mode === "modify" ? changes : "" }); setUrl(""); setChanges(""); }}>
      <label>링크 주소<input type="url" inputMode="url" placeholder="https://github.com/…" value={url} onChange={(e) => setUrl(e.target.value)} /></label>
      <div className="scope-ref-mode" role="radiogroup" aria-label="어떻게 따라 할지">{(["as_is", "modify", "undecided"] as const).map((m) => <button type="button" role="radio" aria-checked={mode === m} key={m} className={mode === m ? "on" : ""} onClick={() => setMode(m)}>{MODE[m]}</button>)}</div>
      {mode === "modify" && <label>무엇을 바꿀까요<textarea rows={2} placeholder="예: 화면 대신 휴대폰으로 보기, 더 작게" value={changes} onChange={(e) => setChanges(e.target.value)} /></label>}
      <button className="primary" type="submit" disabled={busy || !valid}>참고 링크 넣기</button>
      {url && !valid && <small className="muted">https로 시작하는 주소를 넣어 주세요.</small>}
    </form>
  </section>;
}

function ChangeNote({ reference, onAction, busy }: { reference: ProjectReference; onAction: Act; busy: boolean }) {
  const [text, setText] = useState(reference.changes);
  return <div className="scope-change"><label>바꿀 부분<textarea rows={2} value={text} onChange={(e) => setText(e.target.value)} placeholder="예: 버튼 대신 터치 센서" /></label>
    <button type="button" disabled={busy || text === reference.changes} onClick={() => onAction({ action: "reference_mode", referenceId: reference.id, mode: "modify", changes: text })}>저장</button></div>;
}

function Receipt({ plan, numbers }: { plan: NonNullable<LocalProject["buildPlan"]>; numbers: ProjectNumbers }) {
  const c = plan.cost;
  const lines = c.receipt ?? [];
  const t = lines.length ? receiptTotals(lines) : null;
  const verdict = { within: "예산 안", tight: "예산 빠듯함", over: "예산보다 많아요", unknown: "예산 미정" }[c.verdict];
  return <>
    <p className="scope-total"><b>살 것 {costLabel(numbers) ?? won(c.toBuyKRW ?? c.totalKRW)}</b>{costSplit(numbers) && <span className="muted"> {costSplit(numbers)} </span>}{c.ownedKRW ? <span className="muted">(전체 {won(c.totalKRW)} − 가지고 계신 것 {won(c.ownedKRW)})</span> : null}{c.budgetKRW != null && <> / 넣은 예산 {won(c.budgetKRW)}</>} <span className={`pill ${c.verdict === "over" ? "fail" : c.verdict === "tight" ? "unknown" : ""}`}>{verdict}</span>{c.priceBand && <span className="pill">부품 가격대: {PRICE_BAND[c.priceBand]}</span>}</p>
    {lines.length > 0 ? <div className="receipt" role="table" aria-label="최소 비용 영수증">
      <div className="receipt-head" role="row"><span role="columnheader">무엇</span><span role="columnheader">얼마</span></div>
      {lines.map((l, i) => <div className={`receipt-line${l.required ? "" : " optional"}${l.owned ? " owned" : ""}`} role="row" key={i}>
        <span role="cell"><b>{l.item}</b> <small className="muted">{RECEIPT_KINDS[l.kind]}</small>{l.owned && <span className={`pill ${l.owned === "name" ? "unknown" : "pass"}`}>{l.owned === "card" ? "가지고 있어요" : "가진 것 같아요 · 값 확인"}</span>}<br /><small>{l.required ? "빼면 안 되는 이유: " : "꼭은 아니에요: "}{l.why}</small>{l.swap && <><br /><small className="swap">바꿀 수 있어요: {l.swap.to} · −{l.swap.saveKRW.toLocaleString("ko-KR")}원 · 대신 {l.swap.lose}</small></>}</span>
        <span role="cell" className="amount">{l.owned ? <><s>{won(l.amountKRW)}</s><br /><b>0원</b></> : won(l.amountKRW)}</span>
      </div>)}
      {t!.ownedKRW > 0 && <div className="receipt-sum" role="row"><span role="cell">가지고 계신 것 (안 사도 돼요)</span><span role="cell" className="amount">−{won(t!.ownedKRW)}</span></div>}
      <div className="receipt-sum" role="row"><span role="cell">꼭 사야 하는 줄 합계</span><span role="cell" className="amount">{won(t!.requiredKRW)}</span></div>
      {t!.possibleSaveKRW > 0 && <div className="receipt-sum" role="row"><span role="cell">바꾸면 줄일 수 있는 만큼</span><span role="cell" className="amount">−{won(t!.possibleSaveKRW)}</span></div>}
      {t!.unpriced > 0 && <p className="muted">가격을 아직 모르는 줄 {t!.unpriced}개는 합계에 없어요.</p>}
    </div> : <p className="muted">{c.verdict === "over" || c.verdict === "tight" ? "아직 영수증이 없어요. 대화창에서 \"왜 이만큼 드는지 영수증으로 보여 줘\"라고 해 보세요." : "예산 안이라 따로 영수증을 만들지 않았어요. 부품별 금액은 작업대의 '설계도'에 있어요."}</p>}
    {c.options.length > 0 && <><h5>예산을 맞추는 길</h5><ul>{c.options.map((o, i) => <li key={i}>{o}</li>)}</ul></>}
    {c.receiptCheck && c.receiptCheck.length > 0 && <div className="notice"><b>달그락이 고칠 것</b><ul>{c.receiptCheck.map((x, i) => <li key={i}>{x}</li>)}</ul></div>}
    <p className="muted">예산은 정하신 대로 따라가요. 더 크게 가고 싶으면 그에 맞는 방향도 보여 드려요. 가격은 어림이에요.</p>
  </>;
}
