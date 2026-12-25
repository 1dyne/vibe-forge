"use client";
import { useEffect, useMemo, useState, type ReactNode } from "react";
import type { LocalProject } from "../lib/project-types";
import { TAB_NAME, TAB_ORDER, hoursText, imagineState, printInfo, shopGroups, sizeText, stepNow, todayGoal, PRINT_LABEL, type Primary, type TabId } from "../lib/forge-tabs";
import { partsList } from "../lib/parts-list";
import { blockingChecks } from "../lib/build-pipeline";
import { fabricationBlockers } from "../lib/housing-fit";
import { unackedRisks } from "../lib/safety";
import { boardOf, viewBoard } from "../lib/board";
import { qaNeeds, qaOf, qaProgress, rangeText, type QaItem } from "../lib/qa";
import { releaseOf } from "../lib/release";
import { ASSEMBLY_START_TEXT } from "../lib/analysis";
import { guideToKit } from "../lib/bench/from-guide";
import Mockup3D from "./mockup-3d";
import { mockSolids } from "./artifact-views";
import GuideBench from "./bench/guide-bench";
import { PartsBoard, placeParts } from "./parts-board";
import CardPrompt from "./card-prompt";
import UploadCard from "./upload-card";
import { IconAddCircle, IconBuild, IconCalendar, IconCheck, IconClock, IconCube, IconFlag, IconGoOut, IconImagine, IconNext, IconPlug, IconPrepare, IconPrinter, IconSeed, IconStuck, IconSwap, IconThumb, IconTry, IconWarn, IconWon } from "./icons";

// 네 탭의 화면. 탭마다 지금 할 것 하나와 주 버튼 하나만 둔다.
// 달그락이 만든 문서(회로·설계도·검사·파일)는 여기에 펼치지 않고 자세히 보기(작업대)로 보낸다.
// 글은 짧은 명사로, 그림으로 되는 것은 그림으로 둔다.

const TAB_ICON: Record<TabId, (p: { size?: number }) => ReactNode> = { imagine: (p) => <IconImagine {...p} />, prepare: (p) => <IconPrepare {...p} />, build: (p) => <IconBuild {...p} />, try: (p) => <IconTry {...p} /> };
/** 달그락이 **굵게** 적은 곳만 굵게 보인다 */
const rich = (text: string) => text.split(/\*\*(.+?)\*\*/g).map((part, i) => i % 2 ? <b key={i}>{part}</b> : part);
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
  return <button type="button" className="tab-primary" disabled={busy || primary.disabled} onClick={onClick}>{primary.label}</button>;
}

function Empty({ icon, text }: { icon: ReactNode; text: string }) {
  return <div className="tab-empty">{icon}<p>{text}</p></div>;
}

/** 달그락이 사람에게 넘긴 질문 한 장(작업 카드의 내 차례). 방을 돌아다니지 않고 여기서 답한다 */
export function AskCard({ project, busy, onBoard }: { project: LocalProject; busy: boolean; onBoard: (body: Record<string, unknown>) => Promise<unknown> | void }) {
  const card = viewBoard(boardOf(project)).cards.find((c) => c.active && c.turn === "person");
  if (!card) return null;
  return <section className="tab-card ask-card" aria-label="대장의 질문"><header><IconStuck size={18} /><b>{card.title}</b></header>{card.ask && <p>{card.ask}</p>}<CardPrompt card={card} busy={busy} onAnswer={(body) => onBoard({ action: "answer", ...body })} /></section>;
}

// ── 상상하기 ────────────────────────────────────────────────────────────────
function MiniMockup({ project }: { project: LocalProject }) {
  const [ok, setOk] = useState(true);
  const form = project.productForm;
  const solids = useMemo(() => form ? mockSolids(project.build?.blueprint ?? { title: project.name, board: "", supplyVoltage: 5, components: [], nets: [], enclosure: { widthMm: 40, depthMm: 40, heightMm: 40, wallMm: 2 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] }, form) : [], [project.build?.blueprint, form, project.name]);
  const sketch = [...(project.concepts ?? [])].reverse().find((c) => c.kind === "image" && c.image);
  if (form && ok) return <div className="mini-mock" aria-label="3D 목업"><Mockup3D solids={solids} inside={false} zoom={1} resetKey={0} onFail={() => setOk(false)} /></div>;
  if (sketch?.image) return <div className="mini-mock is-image"><img src={sketch.image.dataUrl} alt={sketch.title} /></div>;
  return <Empty icon={<IconCube size={30} />} text="3D 목업 자리" />;
}

export function ImagineSurface({ project, onDetail }: { project: LocalProject; onDetail: (itemId?: string) => void }) {
  const parts = partsList(project).rows;
  const plan = project.buildPlan;
  const buy = plan ? plan.cost.toBuyKRW ?? plan.cost.totalKRW : null;
  const weeks = plan?.timeline?.totalWeeks ?? null;
  const state = imagineState(project);
  const warns = state === "started" ? [] : [
    blockingChecks(project.build).length ? { text: `회로 문제 ${blockingChecks(project.build).length}`, item: "circuit" } : null,
    project.productForm && fabricationBlockers(project).length ? { text: "형태 확인", item: "document:product" } : null,
    unackedRisks(project).length ? { text: `안전 확인 ${unackedRisks(project).length}`, item: "document:safety" } : null
  ].filter((w): w is { text: string; item: string } => !!w);
  const verdict = plan ? { within: "예산 안", tight: "빠듯", over: "예산 초과", unknown: "" }[plan.cost.verdict] : "";
  return <div className="tab-surface">
    <MiniMockup project={project} />
    {(parts.length > 0 || plan) && <details className="tab-card sheet">
      <summary aria-label="부품·예산·일정">
        <span title="부품"><IconPlug size={17} /><b>{parts.length}종</b></span>
        <span title="예산" className={plan?.cost.verdict === "over" ? "is-warn" : ""}><IconWon size={17} /><b>{buy == null || (!buy && parts.some((r) => r.buy > 0 && r.unitKRW == null)) ? "미정" : won(buy)}</b>{verdict && <small>{verdict}</small>}</span>
        <span title="일정"><IconCalendar size={17} /><b>{weeks == null ? "미정" : `${weeks}주`}</b></span>
      </summary>
      <ul className="sheet-parts">{parts.map((r) => <li key={r.key}><span>{r.name}</span><em>{r.buy > 0 ? `${r.buy}개` : "보유"}</em></li>)}</ul>
      {plan?.cost.budgetKRW != null && <p className="sheet-note">예산 {won(plan.cost.budgetKRW)}</p>}
    </details>}
    {warns.length > 0 && <div className="tab-row warn-chips">{warns.map((w) => <button key={w.text} type="button" onClick={() => onDetail(w.item)}><IconWarn /> {w.text}</button>)}</div>}
  </div>;
}

// ── 준비하기 ────────────────────────────────────────────────────────────────
export function PrepareSurface({ project, started, visitDate, onVisitDate, onBoard }: {
  project: LocalProject; started: boolean;
  /** 현장 구매하러 갈 날짜 (다 주문했어요를 누를 때 함께 적는다) */ visitDate: string; onVisitDate: (date: string) => void;
  onBoard: (body: Record<string, unknown>) => Promise<unknown> | void;
}) {
  const groups = shopGroups(project);
  const print = printInfo(project);
  if (!started) return <div className="tab-surface"><Empty icon={<IconPrepare size={30} />} text="살 것 자리" /></div>;
  return <div className="tab-surface">
    {!groups.length && <Empty icon={<IconCheck size={30} />} text="살 것 없음" />}
    {groups.map((g) => <section key={g.id} className={"tab-card shop" + (g.ordered ? " is-done" : "")} aria-label={g.name}>
      <header><b>{g.name}</b><span className="count">{g.subtotalKRW ? won(g.subtotalKRW) : ""}{g.unpriced ? `${g.subtotalKRW ? " + " : ""}미정 ${g.unpriced}` : ""}</span>{g.ordered && <em className="done-mark"><IconCheck /> 주문함</em>}</header>
      <ul className="chips">{g.lines.map((l) => <li key={l.key}>{l.url ? <a href={l.url} target="_blank" rel="noreferrer">{l.name}</a> : l.name}<em>×{l.qty}</em></li>)}</ul>
      {g.onsite
        ? <label className="date-field"><IconCalendar size={17} /><span>갈 날짜</span><input type="date" value={g.ordered ? g.expectedAt ?? "" : visitDate} disabled={g.ordered} onChange={(e) => onVisitDate(e.target.value)} /></label>
        : !g.ordered && g.url && <a className="tab-button" href={g.url} target="_blank" rel="noreferrer" aria-label={`${g.name}에서 결제`}><IconPrepare /> 결제</a>}
    </section>)}
    {print.needed && <section className="tab-card print" aria-label="3D 출력">
      <header><IconPrinter size={18} /><b>3D 출력</b></header>
      <div className="stats"><span title="출력 시간"><IconClock /> {hoursText(print.hours)}</span><span title="크기"><IconCube /> {sizeText(print.sizeMm)}</span></div>
      <label className="date-field"><IconCalendar size={17} /><span>출력일</span><input type="date" value={print.date ?? ""} onChange={(e) => void onBoard({ action: "delivery", label: PRINT_LABEL, status: "ordered", expectedAt: e.target.value || null })} /></label>
    </section>}
  </div>;
}

// ── 만들기 ──────────────────────────────────────────────────────────────────
function StepPicture({ project, step }: { project: LocalProject; step: number }) {
  const guide = project.assembly!;
  const [flat, setFlat] = useState(false);
  const kit = useMemo(() => guideToKit(project), [project.assembly, project.build, project.buildPlan]); // eslint-disable-line react-hooks/exhaustive-deps
  const components = project.build?.blueprint.components ?? [];
  const placedAll = useMemo(() => placeParts(guide.parts.map((part) => ({ ...part, catalogId: part.catalogId ?? components.find((c) => c.ref === part.ref)?.catalogId }))), [guide.parts, components]);
  if (kit && !flat) return <GuideBench kit={kit} step={step} replayKey={0} onFail={() => setFlat(true)} />;
  const placedAt = new Map<string, number>();
  guide.steps.forEach((s, i) => s.place.forEach((ref) => { if (!placedAt.has(ref)) placedAt.set(ref, i); }));
  const visible = placedAll.filter((p) => (placedAt.get(p.ref) ?? 0) <= step);
  const wires = guide.steps.slice(0, step + 1).flatMap((s, i) => s.wires.map((w) => ({ from: w.from, to: w.to, stroke: w.color, fresh: i === step })));
  return <PartsBoard base={guide.base} placed={visible} label={guide.base.name} replayKey={String(step)} wires={wires}
    freshRefs={new Set(visible.filter((p) => placedAt.get(p.ref) === step).map((p) => p.ref))} pastRefs={new Set(visible.filter((p) => (placedAt.get(p.ref) ?? 0) < step).map((p) => p.ref))} activePins={new Set(guide.steps[step].wires.flatMap((w) => [w.from, w.to]))} />;
}

export function BuildSurface({ project, started, busy, onStep, onAsk, onDetail, onProject, onBoard }: {
  project: LocalProject; started: boolean; busy: boolean;
  /** 이 단계를 했다고 적는다 */ onStep: (step: number) => void;
  onAsk: (text: string) => void; onDetail: (itemId?: string) => void; onProject: (p: LocalProject) => void;
  onBoard: (body: Record<string, unknown>) => Promise<unknown> | void;
}) {
  if (!started) return <div className="tab-surface"><Empty icon={<IconBuild size={30} />} text="조립 자리" /></div>;
  const now = stepNow(project);
  const step = now && now.index < now.total ? project.assembly!.steps[now.index] : null;
  const print = printInfo(project);
  const release = releaseOf(project);
  const fixes = release.current > 1 ? qaOf(project).issues.filter((i) => i.status === "open") : [];
  return <div className="tab-surface">
    <div className="goal" role="note"><IconFlag size={18} /><small>작업 목표</small><b>{todayGoal(project)}</b></div>
    {print.needed && <div className="print-line" aria-label="3D 출력"><IconPrinter size={17} /><span>{print.date ? dday(print.date) : "출력일 미정"}</span><span><IconClock /> {hoursText(print.hours)}</span><span><IconCube /> {sizeText(print.sizeMm)}</span></div>}
    <AskCard project={project} busy={busy} onBoard={onBoard} />
    {fixes.length > 0 && <section className="tab-card" aria-label="고칠 것"><header><IconSwap size={18} /><b>고칠 것</b><span className="count">{fixes.length}</span></header><ul className="sheet-parts">{fixes.map((i) => <li key={i.id}><span>{i.title}</span></li>)}</ul></section>}
    {!now && <section className="tab-card step-card"><header><b>조립 순서 준비 중</b></header><div className="tab-row"><button type="button" disabled={busy} onClick={() => onAsk(ASSEMBLY_START_TEXT)}>순서 받기</button></div></section>}
    {now && !step && <section className="tab-card step-card is-done"><header><IconCheck size={18} /><b>조립 완료</b><span className="count">{now.total}/{now.total}</span></header></section>}
    {now && step && <section className="tab-card step-card" aria-label="지금 단계">
      <header><span className="count">{now.index + 1}/{now.total}</span><b>{step.title}</b><button type="button" className="ghost" onClick={() => onDetail("document:assembly")} aria-label="조립 가이드 전체" title="조립 가이드 전체"><IconGoOut /></button></header>
      <div className="step-picture"><StepPicture key={now.index} project={project} step={now.index} /></div>
      <p className="step-action">{rich(step.action)}</p>
      {step.check && <p className="step-check"><IconCheck /> {rich(step.check)}</p>}
      <div className="tab-row"><button type="button" disabled={busy} onClick={() => onAsk(`조립 ${now.index + 1}단계 ‘${step.title}’에서 막혔어요.`)}><IconStuck /> 막혔어요</button><button type="button" className="strong" disabled={busy} onClick={() => onStep(now.index + 1)}>다음 <IconNext /></button></div>
    </section>}
    {(project.build || project.codeSpace) && <UploadCard project={project} onProject={onProject} onAsk={onAsk} onDetail={() => onDetail(project.testPlan ? "document:tests" : "document:code")} />}
  </div>;
}

// ── 써 보기 ─────────────────────────────────────────────────────────────────
type Answer = "good" | "change" | "more";
const MORE = "더하고 싶어요: ";
const ANSWERS: Array<{ id: Answer; label: string; icon: ReactNode; ask: string }> = [
  { id: "good", label: "좋아요", icon: <IconThumb />, ask: "본 것 한 줄" },
  { id: "change", label: "바꿔요", icon: <IconSwap />, ask: "바꿀 점" },
  { id: "more", label: "더하고 싶어요", icon: <IconAddCircle />, ask: "더할 것" }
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
  if (!started || !qa.enabled) return <div className="tab-surface"><Empty icon={<IconTry size={30} />} text="써 보기 자리" /></div>;
  const done = release.status === "complete";
  return <div className="tab-surface">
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
      {!done && <button type="button" className="tab-primary" disabled={busy || !ready} onClick={() => void run(["complete"])}><IconFlag /> 완성</button>}
      <button type="button" disabled={busy || (!done && !ready)} onClick={() => void run(done ? ["next_version"] : ["complete", "next_version"], onNext)}><IconNext /> 다음 버전</button>
      <button type="button" disabled={busy} onClick={() => onNewProject(`${project.name}에 더하고 싶은 것으로 새로 만들고 싶어요.${wishes.length ? ` ${wishes.join(", ")}` : ""}`)}><IconSeed /> 새 프로젝트로</button>
    </div>
  </>;
}
