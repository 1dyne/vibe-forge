"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { LocalProject } from "../lib/project-types";
import { TAB_NAME, TAB_ORDER, imagineState, printInfo, shopGroups, shopsLeft, PRINT_LABEL, type Primary, type TabId } from "../lib/forge-tabs";
import { partsList } from "../lib/parts-list";
import { blockingChecks } from "../lib/build-pipeline";
import { fabricationBlockers } from "../lib/housing-fit";
import { unackedRisks } from "../lib/safety";
import { boardOf, viewBoard } from "../lib/board";
import { qaNeeds, qaOf, qaProgress, rangeText, type QaItem } from "../lib/qa";
import { releaseOf } from "../lib/release";
import { CONCEPT_ITEM_ID } from "../lib/concept";
import type { JoEntry } from "../lib/jo-chat";
import { durationText } from "../lib/shape/print-estimate";
import BuildTab from "./build-guide/build-tab";
import CardPrompt from "./card-prompt";
import JoCartCard from "./jo-cart-card";
import { MockupView } from "./mockup-view";
import UploadCard from "./upload-card";
import { bedLine, type ShapeData, type ShapeState } from "./use-shape";
import { IconAddCircle, IconBuild, IconCalendar, IconCheck, IconClock, IconCube, IconFlag, IconImagine, IconNext, IconPlug, IconPrepare, IconPrinter, IconSeed, IconStuck, IconSwap, IconThumb, IconTry, IconWarn, IconWon } from "./icons";

// 네 탭의 화면. 탭마다 지금 할 것 하나와 주 버튼 하나만 둔다.
// 달그락이 만든 문서(회로·설계도·검사·파일)는 여기에 펼치지 않고 자세히 보기(작업대)로 보낸다.
// 글은 짧은 명사로, 그림으로 되는 것은 그림으로 둔다.

const TAB_ICON: Record<TabId, (p: { size?: number }) => ReactNode> = { imagine: (p) => <IconImagine {...p} />, prepare: (p) => <IconPrepare {...p} />, build: (p) => <IconBuild {...p} />, try: (p) => <IconTry {...p} /> };
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
const dday = (date: string) => { const d = Math.ceil((new Date(`${date}T00:00:00`).getTime() - Date.now()) / 86_400_000); return d > 0 ? `D-${d}` : d === 0 ? "오늘" : `${-d}일 지남`; };

/** 그림만 있는 탭 줄. 이름은 읽어 주는 글(aria-label)과 풍선말(title)에만 있다 */
export function TabBar({ tab, now, onTab }: { tab: TabId; /** 지금 사람이 있어야 할 탭 */ now: TabId; onTab: (tab: TabId) => void }) {
  return <nav className="tab-bar" role="tablist" aria-label="단계">
    {TAB_ORDER.map((t) => <button key={t} type="button" role="tab" aria-selected={t === tab} aria-label={TAB_NAME[t]} title={TAB_NAME[t]}
      className={(t === tab ? "is-on" : "") + (t === now ? " is-now" : "") + (TAB_ORDER.indexOf(t) < TAB_ORDER.indexOf(now) ? " is-done" : "")} onClick={() => onTab(t)}>{TAB_ICON[t]({ size: 21 })}</button>)}
  </nav>;
}

/** 지금 탭의 이름과 어디까지 왔는지 한 줄 */
export function TabHead({ tab, line }: { tab: TabId; line: string }) {
  return <header className="tab-head"><h2>{TAB_NAME[tab]}</h2><p>{line}</p></header>;
}

/** 탭 아래의 주 버튼 한 개 */
export function PrimaryButton({ primary, busy, onClick }: { primary: Primary; busy: boolean; onClick: () => void }) {
  return <button type="button" className={"tab-primary" + (primary.quiet ? " is-quiet" : "")} data-call="primary" disabled={busy || primary.disabled} onClick={onClick}>{primary.label}</button>;
}

function Empty({ icon, text }: { icon: ReactNode; text: string }) {
  return <div className="tab-empty">{icon}<p>{text}</p></div>;
}

/** 달그락이 사람에게 넘긴 질문·부탁(작업 카드의 내 차례). 방을 돌아다니지 않고 여기서 답한다. 여러 장이면 한 장씩 쌓인다 */
export function AskCard({ project, busy, onBoard }: { project: LocalProject; busy: boolean; onBoard: (body: Record<string, unknown>) => Promise<unknown> | void }) {
  const cards = viewBoard(boardOf(project)).cards.filter((c) => c.active && c.turn === "person");
  if (!cards.length) return null;
  return <>{cards.map((card) => <section key={card.id} className="tab-card ask-card" aria-label={card.title} data-call={`ask:${card.id}`}><header><IconStuck size={18} /><b>{card.title}</b></header>{card.ask && <p>{card.ask}</p>}<CardPrompt card={card} busy={busy} onAnswer={(body) => onBoard({ action: "answer", ...body })} /></section>)}</>;
}

// ── 상상하기 ────────────────────────────────────────────────────────────────
/** 3D 목업 자리. 외형 기록이 있으면 목업(app/mockup-view.tsx), 없으면 스케치 그림이나 빈 자리 */
function MockupSlot({ project, shape, onDetail }: { project: LocalProject; shape: ShapeState; onDetail: (itemId?: string) => void }) {
  const concepts = project.concepts ?? [];
  const liveConcept = [...concepts].reverse().find((c) => c.kind === "live" && c.html);
  const live = useMemo(() => liveConcept?.html ? { title: liveConcept.title, html: liveConcept.html } : null, [liveConcept?.id, liveConcept?.html]); // eslint-disable-line react-hooks/exhaustive-deps
  const sketch = [...concepts].reverse().find((c) => c.kind === "image" && c.image);
  const data = shape.data;
  if (data?.record) return <div data-call="mockup"><MockupView className="tab-mock" record={data.record} source={data.source} fit={data.fit ?? undefined} facts={data.facts.length ? data.facts : undefined} ownBed={data.ownBed} live={live} theme="light" /></div>;
  if (!data && !shape.failed && (project.productForm || project.shapeRecord || project.preciseMockup)) return <div className="tab-empty is-loading" aria-busy="true" aria-label="목업 불러오는 중"><IconCube size={30} /></div>;
  if (sketch?.image) return <button type="button" className="mini-mock is-image" aria-label={`${sketch.title} 크게 보기`} onClick={() => onDetail(CONCEPT_ITEM_ID)}><img src={sketch.image.dataUrl} alt={sketch.title} /></button>;
  if (concepts.length) return <button type="button" className="tab-empty is-link" onClick={() => onDetail(CONCEPT_ITEM_ID)}><IconCube size={30} /><p>스케치 보기</p></button>;
  return <Empty icon={<IconCube size={30} />} text="3D 목업" />;
}

/** 이미 만든 기기: 달그락이 적어 둔 부품·배선을 사람이 확인하고 v1으로 남긴다. 사람만 누른다 */
function DeclareCard({ project }: { project: LocalProject }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const parts = project.build?.blueprint.components ?? [];
  const unknowns = project.existingDevice?.unknowns ?? [];
  async function declare() {
    if (busy) return;
    setBusy(true); setError("");
    try {
      const r = await fetch(`/api/projects/${project.id}/release`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "declare_built" }) });
      if (r.status === 401) { window.location.assign("/login"); return; }
      const b = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(b.error ?? "반영하지 못했어요. 잠시 뒤 다시 해 주세요.");
      // 이 화면은 프로젝트를 위에서 받는다. 바뀐 상태로 다시 읽는다
      window.location.reload();
    } catch (e) { setError(e instanceof Error ? e.message : "반영하지 못했어요."); setBusy(false); }
  }
  return <section className="tab-card ask-card" aria-label="기기 확인" data-call="declare">
    <header><IconPlug size={18} /><b>기기 확인</b></header>
    <p>부품 {parts.length}개{unknowns.length ? ` · 미확인 ${unknowns.length}` : ""}</p>
    <ul className="sheet-parts">{parts.map((c) => <li key={c.ref}><span>{c.valueOrModel}</span><em>{c.ref}</em></li>)}</ul>
    {unknowns.length > 0 && <p className="sheet-note">미확인: {unknowns.join(", ")}</p>}
    <button type="button" className="tab-primary" disabled={busy} onClick={() => void declare()}>이미 만든 기기예요</button>
    {error && <p className="qa-error" role="alert">{error}</p>}
  </section>;
}

export function ImagineSurface({ project, shape, onDetail }: { project: LocalProject; /** 외형·출력 정보 (app/use-shape.ts) */ shape: ShapeState; onDetail: (itemId?: string) => void }) {
  const parts = partsList(project).rows;
  const plan = project.buildPlan;
  const buy = plan ? plan.cost.toBuyKRW ?? plan.cost.totalKRW : null;
  const weeks = plan?.timeline?.totalWeeks ?? null;
  const state = imagineState(project);
  const warns = state === "started" ? [] : [
    blockingChecks(project.build).length ? { text: `회로 ${blockingChecks(project.build).length}`, item: "circuit" } : null,
    project.productForm && fabricationBlockers(project).length ? { text: "형태", item: "document:product" } : null,
    unackedRisks(project).length ? { text: `안전 ${unackedRisks(project).length}`, item: "document:safety" } : null
  ].filter((w): w is { text: string; item: string } => !!w);
  const verdict = plan ? { within: "예산 안", tight: "빠듯", over: "초과", unknown: "" }[plan.cost.verdict] : "";
  const print = shape.data?.totals ? shape.data : null;
  const bed = print ? bedLine(print) : null;
  return <div className="tab-surface">
    {state === "declare" && <DeclareCard project={project} />}
    <MockupSlot project={project} shape={shape} onDetail={onDetail} />
    {(parts.length > 0 || plan) && <details className="tab-card sheet">
      <summary aria-label="부품·예산·일정">
        <span title="부품"><IconPlug size={17} /><b>{parts.length}종</b></span>
        <span title="예산" className={plan?.cost.verdict === "over" ? "is-warn" : ""}><IconWon size={17} /><b>{buy == null || (!buy && parts.some((r) => r.buy > 0 && r.unitKRW == null)) ? "미정" : won(buy)}</b>{verdict && <small>{verdict}</small>}</span>
        <span title="일정"><IconCalendar size={17} /><b>{weeks == null ? "미정" : `${weeks}주`}</b></span>
      </summary>
      {print && <PrintFacts data={print} bed={bed} className="sheet-print" />}
      <ul className="sheet-parts">{parts.map((r) => <li key={r.key}><span>{r.name}</span><em>{r.buy > 0 ? `${r.buy}개` : "보유"}</em></li>)}</ul>
      {plan?.cost.budgetKRW != null && <p className="sheet-note">예산 {won(plan.cost.budgetKRW)}</p>}
    </details>}
    {warns.length > 0 && <div className="tab-row warn-chips" role="group" aria-label="고칠 것">{warns.map((w) => <button key={w.text} type="button" onClick={() => onDetail(w.item)}><IconWarn /> {w.text}</button>)}</div>}
  </div>;
}

/** 출력 정보 한 줄: 가장 큰 조각의 크기 · 판에 올라가는지 · 시간 범위. 서버가 제작 파일에서 잰 값이다 */
function PrintFacts({ data, bed, className }: { data: ShapeData; bed: ReturnType<typeof bedLine>; className?: string }) {
  const totals = data.totals!;
  const biggest = [...data.facts].sort((x, y) => Math.max(...y.sizeMm) - Math.max(...x.sizeMm))[0];
  return <div className={"stats " + (className ?? "")} aria-label="3D 출력">
    {biggest && <span title="가장 큰 조각"><IconCube /> {biggest.sizeMm.map((v) => Math.round(v)).join("×")}mm</span>}
    {bed && <span title="프린터 판" className={bed.fit === "no" ? "is-warn" : ""}><IconPrinter /> {bed.text}</span>}
    <span title="출력 시간"><IconClock /> {durationText(totals.minutes.low)}~{durationText(totals.minutes.high)}</span>
  </div>;
}

// ── 준비하기 ────────────────────────────────────────────────────────────────
export function PrepareSurface({ project, started, shape, visitDate, onVisitDate, onBoard, onReload }: {
  project: LocalProject; started: boolean; shape: ShapeState;
  /** 현장 구매하러 갈 날짜 (다 주문했어요를 누를 때 함께 적는다) */ visitDate: string; onVisitDate: (date: string) => void;
  onBoard: (body: Record<string, unknown>) => Promise<unknown> | void;
  /** 장바구니에서 상품을 바꾼 뒤 프로젝트를 다시 읽는다 */ onReload: () => void;
}) {
  const groups = shopGroups(project);
  const left = shopsLeft(groups);
  const onsite = groups.find((g) => g.onsite);
  const print = printInfo(project);
  const facts = shape.data?.totals ? shape.data : null;
  if (!started) return <div className="tab-surface"><Empty icon={<IconPrepare size={30} />} text="살 것" /></div>;
  return <div className="tab-surface">
    {!groups.length && <Empty icon={<IconCheck size={30} />} text="살 것 없음" />}
    {groups.length > 0 && !left.length && <div className="goal is-done" role="status"><IconCheck size={18} /><small>주문 완료</small><b>{groups.reduce((n, g) => n + g.lines.length, 0)}종</b></div>}
    {/* 살 것 목록은 하나다: 가게별 장바구니(app/jo-cart-card.tsx). 확장 프로그램이 없으면 가게별 링크로 보인다 */}
    {left.length > 0 && <div data-call="cart"><JoCartCard projectId={project.id} revision={project.updatedAt} onChange={onReload} /></div>}
    {onsite && <section className="tab-card" aria-label="현장 구매" data-call="visit-date">
      <header><IconPrepare size={18} /><b>현장 구매</b><span className="count">{onsite.lines.length}종</span>{onsite.ordered && <em className="done-mark"><IconCheck /> 적음</em>}</header>
      <label className="date-field"><IconCalendar size={17} /><span>갈 날</span><input type="date" value={onsite.ordered ? onsite.expectedAt ?? "" : visitDate} disabled={onsite.ordered} onChange={(e) => onVisitDate(e.target.value)} /></label>
    </section>}
    {print.needed && <section className={"tab-card print" + (print.done ? " is-done" : "")} aria-label="3D 출력" data-call="print-date">
      <header><IconPrinter size={18} /><b>3D 출력</b>{print.date && <span className="count">{dday(print.date)}</span>}</header>
      {facts ? <PrintFacts data={facts} bed={bedLine(facts)} /> : <p className="upload-line">{shape.data || shape.failed ? "크기 미정" : "재는 중"}</p>}
      <label className="date-field"><IconCalendar size={17} /><span>출력일</span><input type="date" value={print.date ?? ""} onChange={(e) => void onBoard({ action: "delivery", label: PRINT_LABEL, status: "ordered", expectedAt: e.target.value || null })} /></label>
    </section>}
  </div>;
}

// ── 만들기 ──────────────────────────────────────────────────────────────────
export function BuildSurface({ project, started, busy, onAsk, onDetail, onProject, onBoard, onJo }: {
  project: LocalProject; started: boolean; busy: boolean;
  /** 대장에게 말을 보낸다 (막혔어요, 아직이에요). 사진을 붙일 수 있다 */ onAsk: (text: string, photo?: { name: string; dataUrl: string }) => void;
  onDetail: (itemId?: string) => void; onProject: (p: LocalProject) => void;
  onBoard: (body: Record<string, unknown>) => Promise<unknown> | void;
  /** 조에게 묻는다 */ onJo: (entry: JoEntry) => void;
}) {
  if (!started) return <div className="tab-surface"><Empty icon={<IconBuild size={30} />} text="조립" /></div>;
  const release = releaseOf(project);
  const fixes = release.current > 1 ? qaOf(project).issues.filter((i) => i.status === "open") : [];
  return <div className="tab-surface">
    <AskCard project={project} busy={busy} onBoard={onBoard} />
    {fixes.length > 0 && <section className="tab-card" aria-label="고칠 것"><header><IconSwap size={18} /><b>v{release.current} 고칠 것</b><span className="count">{fixes.length}</span></header><ul className="sheet-parts">{fixes.map((i) => <li key={i.id}><span>{i.title}</span></li>)}</ul></section>}
    {/* 작업 목표 · 지금 단계 · 자리 목록 (app/build-guide). 가이드는 서버가 설계에서 바로 만든다 */}
    <BuildTab projectId={project.id} revision={project.updatedAt} theme="light" onProject={onProject} onAsk={onAsk} />
    {(project.build || project.codeSpace) && <UploadCard project={project} onProject={onProject} onAsk={onAsk} onJo={onJo} onDetail={() => onDetail(project.testPlan ? "document:tests" : "document:code")} />}
  </div>;
}

// ── 써 보기 ─────────────────────────────────────────────────────────────────
type Answer = "good" | "change" | "more";
const MORE = "더하고 싶어요: ";
const ANSWERS: Array<{ id: Answer; label: string; icon: ReactNode; ask: string }> = [
  { id: "good", label: "좋아요", icon: <IconThumb />, ask: "본 것" },
  { id: "change", label: "바꿔요", icon: <IconSwap />, ask: "바꿀 점" },
  { id: "more", label: "더해요", icon: <IconAddCircle />, ask: "더할 것" }
];
const answerOf = (item: QaItem): Answer | null => !item.result || item.result.status === "skipped" ? null : item.result.status === "fail" ? "change" : item.result.note.startsWith(MORE) ? "more" : "good";

function TryItem({ item, project, locked, onProject }: { item: QaItem; project: LocalProject; locked: boolean; onProject: (p: LocalProject) => void }) {
  const saved = answerOf(item);
  const [pick, setPick] = useState<Answer | null>(null);
  const [note, setNote] = useState("");
  const [value, setValue] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const needsValue = qaNeeds(item).kind === "value";
  const post = async (body: Record<string, unknown>) => {
    const r = await fetch(`/api/projects/${project.id}/qa`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.project) throw new Error(j?.error ?? "적지 못했어요.");
    return j.project as LocalProject;
  };
  async function save() {
    if (!pick) return;
    setBusy(true); setError("");
    try {
      const text = note.trim();
      let p = await post({ action: "result", itemId: item.id, status: pick === "change" ? "fail" : "pass", ...(needsValue && value !== "" ? { value: Number(value) } : {}), note: pick === "more" ? MORE + text : text });
      // 더하고 싶은 것은 고칠 문제가 아니라 다음에 넣을 것으로 따로 적어 둔다
      if (pick === "more" && text) p = await post({ action: "issue", itemId: item.id, kind: "usability", severity: "nice", title: `더하기: ${text}`.slice(0, 60), detail: text });
      onProject(p); setPick(null); setNote(""); setValue("");
    } catch (e) { setError(e instanceof Error ? e.message : "적지 못했어요."); }
    finally { setBusy(false); }
  }
  return <article className={"tab-card try-item" + (saved ? " is-" + saved : "")}>
    <header><b>{item.title}</b>{item.measure && <span className="count">{rangeText(item.measure)}</span>}</header>
    <p>{item.expect}</p>
    <div className="answers" role="group" aria-label={item.title}>{ANSWERS.map((a) => <button key={a.id} type="button" aria-pressed={(pick ?? saved) === a.id} disabled={locked || busy} onClick={() => setPick(pick === a.id ? null : a.id)}>{a.icon}<span>{a.label}</span></button>)}</div>
    {pick && <div className="answer-form">
      {needsValue && <input type="number" inputMode="decimal" value={value} placeholder={item.measure ? `${item.measure.what} (${item.measure.unit})` : "값"} aria-label="잰 값" onChange={(e) => setValue(e.target.value)} />}
      <input value={note} placeholder={ANSWERS.find((a) => a.id === pick)!.ask} aria-label={ANSWERS.find((a) => a.id === pick)!.ask} onChange={(e) => setNote(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") void save(); }} />
      <button type="button" className="strong" disabled={busy} onClick={() => void save()}>적기</button>
    </div>}
    {error && <p className="tab-error" role="alert">{error}</p>}
    {!pick && item.result?.note && <p className="try-note">{item.result.note}</p>}
  </article>;
}

export function TrySurface({ project, started, onProject }: { project: LocalProject; started: boolean; onProject: (p: LocalProject) => void }) {
  const qa = qaOf(project);
  const release = releaseOf(project);
  if (!started || !qa.enabled) return <div className="tab-surface"><Empty icon={<IconTry size={30} />} text="써 보기" /></div>;
  const done = release.status === "complete";
  return <div className="tab-surface" data-call="try">
    {done && <div className="goal is-done" role="status"><IconFlag size={18} /><small>완성</small><b>v{release.current}</b></div>}
    {qa.items.map((item) => <TryItem key={item.id} item={item} project={project} locked={done} onProject={onProject} />)}
  </div>;
}

/** 써 보기에서 나가는 길 셋: 완성 / 다음 버전 / 새 프로젝트로 */
export function TryExits({ project, started, onProject, onNewProject, onNext }: { project: LocalProject; started: boolean; onProject: (p: LocalProject) => void; /** 더하고 싶은 것을 들고 새 프로젝트로 */ onNewProject: (idea: string) => void; /** 다음 버전을 시작한 뒤 */ onNext: () => void }) {
  const qa = qaOf(project);
  const progress = qaProgress(qa);
  const release = releaseOf(project);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  useEffect(() => setError(""), [project.id]);
  if (!started || !qa.enabled) return null;
  const done = release.status === "complete";
  const ready = progress.unanswered === 0;
  const post = async (action: string) => {
    const r = await fetch(`/api/projects/${project.id}/release`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
    const j = await r.json().catch(() => null);
    if (!r.ok || !j?.project) throw new Error(j?.error ?? "반영하지 못했어요.");
    onProject(j.project);
  };
  const run = async (actions: string[], after?: () => void) => { setBusy(true); setError(""); try { for (const a of actions) await post(a); after?.(); } catch (e) { setError(e instanceof Error ? e.message : "반영하지 못했어요."); } finally { setBusy(false); } };
  const wishes = qa.items.filter((i) => i.result?.note.startsWith(MORE)).map((i) => i.result!.note.slice(MORE.length)).filter(Boolean);
  return <>
    {error && <p className="tab-error" role="alert">{error}</p>}
    <div className="exits">
      {!done && <button type="button" className="tab-primary" data-call="primary" disabled={busy || !ready} onClick={() => void run(["complete"])}><IconFlag /> 완성</button>}
      <button type="button" disabled={busy || (!done && !ready)} onClick={() => void run(done ? ["next_version"] : ["complete", "next_version"], onNext)}><IconNext /> 다음 버전</button>
      <button type="button" disabled={busy} onClick={() => onNewProject(`${project.name}에 더하고 싶은 것으로 새로 만들고 싶어요.${wishes.length ? ` ${wishes.join(", ")}` : ""}`)}><IconSeed /> 새 프로젝트</button>
    </div>
  </>;
}
