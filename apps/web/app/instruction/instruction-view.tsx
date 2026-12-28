"use client";
import { tintForm } from "../../lib/filament/filament";
import { IconNext, IconPrev } from "../icons";
import { useCallback, useEffect, useMemo, useState } from "react";
import { pendingSafety } from "../../lib/safety";
import type { LocalProject } from "../../lib/project-types";
import { workflowFor } from "../../lib/workflow";
import { costLine } from "../../lib/forge-tabs";
import { samePartName } from "../../lib/owned-parts";
import { moduleLineKRW, splitPlanCost } from "../../lib/plan-cost";
import { guideToKit } from "../../lib/bench/from-guide";
import { designChecks, SEV_PLAIN } from "../../lib/checkers";
import { MockupView } from "../artifact-views";
import GuideBench from "../bench/guide-bench";
import { currentEntry, track } from "../find/track";
import { INSTRUCTION_TEXT } from "../instruction-card";
import { instructionState, type InstructionState } from "../../lib/web-ai/instruction";
import { gateState } from "../../lib/analysis";
import { AnalysisView } from "../analysis-view";
import { HELPER_COMMAND, HELPER_REPO_URL } from "../helper-composer";
import TerminalHelp from "../terminal-help";

// "내 조립 설명서"(Instruction): 가입 직후 받는 한 장.
// 대장간 전체 화면 대신 (1) 3D 완성품 (2) 조립 미리보기 (3) 부품 목록과 어림 비용 (4) 두 갈래 버튼만 보여 준다.
// 보는 것은 승인 전에도 열어 준다. "이대로 만들게요"는 회로·3D 승인과 대장간 입장을 한 번에 하는 사람의 명시적 선택이다.
// 설계(첫 설계)는 웹 안의 AI가 가입 직후 만든다(P1). 아직이면 기다림 화면을 보여 주고 몇 초마다 다시 읽는다.

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;
type AiPath = "helper" | "server" | "own" | null;
type AiStatus = { path: AiPath; webAi: { balanceUsd: number; balanceKrw: number; mock: boolean } | null };
const STARTED_KEY = (id: string) => `dalgrak_instruction_started:${id}`;
const RUN_LIMIT_MS = 15 * 60_000;

/** 한 장을 보여 줄 수 있을 만큼 왔는지 (3D를 그릴 회로가 있으면 보여 주고, 빠진 조각은 "아직"으로 보인다) */
const viewable = (p: LocalProject) => !!p.build && !!(p.buildPlan || p.productForm);
/** 아직 아무것도 없다: 시작 카드를 보여 준다 */
const untouched = (p: LocalProject) => !p.productForm && !p.build && !p.buildPlan;

/** "이대로 만들게요"를 막는 이유: P1의 instructionState(빠진 조각·회로의 꼭 고칠 것·끝내 저장 안 된 조각) + 설계 검사의 막힘 + 확인 안 한 안전 위험 */
function blockers(p: LocalProject, state: InstructionState): string[] {
  const out: string[] = [...state.blockers];
  const missing = state.pieces.filter((x) => !x.done).map((x) => x.label);
  if (missing.length) out.push(`아직 안 된 조각: ${missing.join(" · ")}`);
  // 서버가 끝날 때 남긴 "막힌 것"(도구가 끝내 거절된 이유)은 liveStatus에만 있다
  const told = p.liveStatus?.thinking?.split("\n").find((l) => l.startsWith("막힌 것: "));
  if (told) for (const x of told.slice("막힌 것: ".length).split(" / ")) out.push(x);
  const dc = designChecks(p);
  for (const r of [dc.wiring, dc.print, dc.tolerance]) for (const f of r?.findings ?? []) if (f.severity === "blocked") out.push(f.text ?? f.message);
  for (const s of pendingSafety(p)) out.push(`안전: ${s.text} (화면의 안전 목록에서 확인해 주세요)`);
  return [...new Set(out)];
}

export default function InstructionView({ projectId }: { projectId: string | null }) {
  const [project, setProject] = useState<LocalProject | null>(null);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [startError, setStartError] = useState("");
  const [startedAt, setStartedAt] = useState<number | null>(null);
  const [analysisAt, setAnalysisAt] = useState(0);
  const load = useCallback(async () => {
    if (!projectId) { setError("어느 프로젝트의 조립 설명서인지 모르겠어요."); return; }
    try {
      const r = await fetch("/api/projects", { cache: "no-store" });
      if (r.status === 401) { window.location.assign(`/login?next=${encodeURIComponent(`/instruction?p=${projectId}`)}`); return; }
      const body = await r.json();
      const found = (body.projects as LocalProject[]).find((x) => x.id === projectId) ?? null;
      if (!found) setError("이 프로젝트를 찾지 못했어요.");
      setProject(found);
    } catch { setError("불러오지 못했어요. 잠시 뒤 다시 열어 주세요."); }
  }, [projectId]);
  useEffect(() => { void load(); }, [load]);
  // 누가 만드나(연결 앱 · 웹 안의 AI · 내 AI를 연결해야 함)와 잔액
  // 누가 만들지는 계속 살핀다: 이 화면을 보다가 컴퓨터에서 연결 앱을 켜면, 새로 고치지 않아도 "내 AI로 만들기"로 바뀐다.
  useEffect(() => {
    let off = false;
    const read = () => fetch("/api/helper/status", { cache: "no-store" }).then((r) => r.json()).then((b) => { if (!off) setAi({ path: b.path ?? null, webAi: b.webAi ?? null }); }).catch(() => { if (!off) setAi((was) => was ?? { path: null, webAi: null }); });
    void read();
    const timer = setInterval(() => { if (document.visibilityState === "visible") void read(); }, 5000);
    return () => { off = true; clearInterval(timer); };
  }, []);
  // 이 브라우저에서 시작을 눌렀는지(새로 고쳐도 기다림 화면을 이어 보여 주려고)
  useEffect(() => { if (!projectId) return; try { const v = Number(localStorage.getItem(STARTED_KEY(projectId))); if (v && Date.now() - v < RUN_LIMIT_MS) setStartedAt(v); } catch { /* 없어도 된다 */ } }, [projectId]);

  const state = project ? instructionState(project) : null;
  // 분석 먼저: 설계 받기 전에는 이 단추가 아이디어 분석만 만든다. 사람이 분석을 보고 설계 받기를 눌러야 조립 설명서로 간다
  const gate = project ? gateState(project) : null;
  const analyzing = !!analysisAt && gate === "need_analysis" && Date.now() - analysisAt < 6 * 60_000;
  useEffect(() => { if (!analyzing) return; const t = setInterval(() => void load(), 4000); return () => clearInterval(t); }, [analyzing, load]);
  // 끝났다: 서버가 끝나며 진행 표시를 시작 뒤에 새로 적었거나, 다섯 조각이 다 찼다
  // (만드는 도중의 진행 알림도 liveStatus를 고치므로, 아직 "doing"인 줄이 있으면 끝난 것이 아니다)
  const live = project?.liveStatus;
  const finished = !!project && !!state && (state.complete || (!!startedAt && !!live && Date.parse(live.updatedAt) >= startedAt - 1000 && !live.plan.some((x) => x.status === "doing")));
  const running = !!startedAt && !finished && Date.now() - startedAt < RUN_LIMIT_MS;
  useEffect(() => { if (!project || (!running && !(startedAt && !finished))) return; const t = setInterval(() => void load(), 4000); return () => clearInterval(t); }, [project, running, startedAt, finished, load]);
  useEffect(() => { if (project && viewable(project) && !running) track("instruction_view", { entry: currentEntry("main"), complete: !!state?.complete }); }, [project?.id, project && viewable(project), running]); // eslint-disable-line react-hooks/exhaustive-deps

  // 시작: 대장간의 "내 조립 설명서 받기" 카드와 같은 요청(instruction:true). 사람이 눌러야만 시작한다(저절로 돈을 쓰지 않는다).
  // 사람이 분석을 보고 누르는 '설계 받기'. 작업대의 같은 단추와 같은 요청이다
  async function pressBuildStart(input: Record<string, unknown>) {
    if (!project || busy) return;
    setBusy("설계를 시작하는 중이에요"); setStartError("");
    try {
      const r = await fetch(`/api/projects/${project.id}/workflow`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(input) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) { setStartError(b.error ?? "시작하지 못했어요. 잠시 뒤 다시 눌러 주세요."); return; }
      setAnalysisAt(0); await load();
    } catch { setStartError("시작하지 못했어요. 연결을 확인하고 다시 눌러 주세요."); }
    finally { setBusy(""); }
  }
  async function start() {
    if (!project || busy) return;
    setBusy("시작하는 중이에요"); setStartError("");
    try {
      const r = await fetch("/api/helper/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project.id, text: INSTRUCTION_TEXT, channel: "main", instruction: true }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) { setStartError(b.error ?? "시작하지 못했어요. 잠시 뒤 다시 눌러 주세요."); return; }
      if (b.analysisFirst) { setAnalysisAt(Date.now()); track("instruction_analysis_start", { entry: currentEntry("main"), path: String(ai?.path ?? "") }); void load(); return; }
      const now = Date.now(); setStartedAt(now);
      try { localStorage.setItem(STARTED_KEY(project.id), String(now)); } catch { /* 없어도 된다 */ }
      track("instruction_start", { entry: currentEntry("main"), path: String(ai?.path ?? "") });
      void load();
    } catch { setStartError("시작하지 못했어요. 연결을 확인하고 다시 눌러 주세요."); }
    finally { setBusy(""); }
  }

  if (error) return <main className="instruction"><section className="ins-wait"><h1>내 조립 설명서</h1><p>{error}</p><a className="ins-btn" href="/">대장간으로 가기</a></section></main>;
  if (!project || !state) return <main className="instruction"><section className="ins-wait"><img src="/characters/thinking_1.png" alt="" width={96} height={96} /><p>불러오는 중이에요…</p></section></main>;
  if (running || (!viewable(project) && startedAt && !finished)) return <Waiting project={project} state={state} />;
  if (analyzing) return <main className="instruction"><section className="ins-wait" aria-live="polite"><img src="/characters/thinking_1.png" alt="" width={110} height={110} className="ins-think" /><p className="ins-eyebrow">내 조립 설명서</p><h1>“{project.name}”<br />아이디어를 정리하고 있어요</h1><p className="ins-muted">어떤 개발이 얼마나 들어가는지, 어디가 어려운지 먼저 보여 드려요. 1~2분 걸려요.</p></section></main>;
  if (gate === "need_person" && project.scope?.analysis) return <main className="instruction"><section className="ins-analysis scope-view">
    <p className="ins-eyebrow">내 조립 설명서</p>
    <h1>“{project.name}” 아이디어 정리</h1>
    <p className="ins-muted">조립 설명서를 만들기 전에 먼저 봐 주세요. 이대로 좋으면 아래 <b>설계 받기</b>를 누르고, 이어서 조립 설명서를 받으면 돼요.</p>
    {startError && <p className="ins-error" role="alert">{startError}</p>}
    <AnalysisView project={project} analysis={project.scope.analysis} busy={!!busy} talk="" onAction={(input) => void pressBuildStart(input)} />
  </section></main>;
  if (untouched(project)) return <Start analysisFirst={gate === "need_analysis"} project={project} ai={ai} busy={busy} error={startError} onStart={() => void start()} />;
  if (!viewable(project)) return <Partial project={project} state={state} />;
  return <Sheet project={project} state={state} busy={busy} setBusy={setBusy} reload={load} />;
}

/** 내 ChatGPT·Claude로 만드는 법. 연결 앱이 켜지면 이 화면이 알아서 바뀐다(위의 5초 살피기) */
function OwnAiHow() {
  const [guide, setGuide] = useState(false);
  return <><div className="ins-own">
    <b>내 ChatGPT·Claude로 만들고 싶다면</b>
    <p>컴퓨터에서 <strong>달그락 연결 앱</strong>을 한 번 켜 두면 돼요. 처음이어도 괜찮아요. 필요한 프로그램 설치부터 로그인까지 하나씩 알려 드려요. 연결 앱에 “준비됐어요”가 뜨면 이 화면이 알아서 바뀌고, 그때부터는 내 요금제로 만들어요.</p>
    <button type="button" className="ins-own-go" onClick={() => setGuide(true)}>연결 앱 처음 켜기 · 따라 하기</button>
    <p className="small">지금 휴대폰이라면, 컴퓨터에서 dalgrak.app에 같은 계정으로 들어와 이 단추를 눌러 주세요. <a href={HELPER_REPO_URL} target="_blank" rel="noreferrer noopener">연결 앱이 하는 일 보기 (공개 코드)</a></p>
  </div>
    {guide && <TerminalHelp command={HELPER_COMMAND} onClose={() => setGuide(false)} />}</>;
}

/** 아직 시작 전: 대장간의 카드와 같은 이름("내 조립 설명서 받기")으로, 누가 만들고 얼마가 드는지 먼저 말한다 */
function Start({ project, ai, busy, error, onStart, analysisFirst }: { analysisFirst?: boolean; project: LocalProject; ai: AiStatus | null; busy: string; error: string; onStart: () => void }) {
  const path = ai?.path ?? null;
  return <main className="instruction"><section className="ins-wait">
    <img src="/characters/idle.png" alt="" width={110} height={110} />
    <p className="ins-eyebrow">내 조립 설명서</p>
    <h1>“{project.name}”<br />조립 설명서를 받아 볼까요?</h1>
    {analysisFirst && <p className="ins-muted"><b>먼저 아이디어 정리부터 보여 드려요.</b> 어떤 개발이 얼마나 들어가는지와 어려운 곳을 보고, 이대로 좋으면 설계 받기를 누른 뒤 조립 설명서를 받아요.</p>}
    <p className="ins-muted">한 번 누르면 달그락이 묻지 않고 <b>완성품 모양 → 설계도와 어림 비용 → 회로 → 하우징 → 조립 순서</b>까지 만들어요. 모르는 것은 처음 만드는 사람 기준으로 정하고 “가정했어요”라고 표시해요. 몇 분 걸려요.</p>
    <p className="ins-muted small">{path === "server" ? <>달그락 AI가 만들고, 쓴 만큼 잔액에서 빠져요. 보통 0.5달러(약 700원) 안팎이에요(어림값).{ai?.webAi ? ` 지금 잔액 약 ${ai.webAi.balanceKrw.toLocaleString("ko-KR")}원.` : ""}</> : path === "helper" ? "내 컴퓨터의 연결 앱이 만들어요. 잔액은 줄지 않아요." : path === "own" ? "지금은 웹 안의 AI를 쓸 수 없어요. 아래 방법으로 내 AI를 연결하면 바로 시작할 수 있어요." : "누가 만들지 확인하는 중이에요."}</p>
    <button className="ins-btn primary" disabled={!!busy || path === "own" || path === null} onClick={onStart}>{busy || (analysisFirst ? "아이디어 정리 먼저 보기" : "내 조립 설명서 받기")}</button>
    {error && <p className="ins-error" role="alert" style={{ whiteSpace: "pre-line" }}>{error}</p>}
    {path !== "helper" && path !== null && <OwnAiHow />}
    <p className="ins-muted small"><a href={`/?p=${project.id}`}>대장간에서 직접 대화하며 만들 수도 있어요</a></p>
  </section></main>;
}

/** 만드는 동안: 다섯 조각이 차례로 차는 것을 보여 준다(조각은 도구가 저장할 때마다 바로 찬다) */
function Waiting({ project, state }: { project: LocalProject; state: InstructionState }) {
  const current = state.pieces.findIndex((s) => !s.done);
  return <main className="instruction"><section className="ins-wait" aria-live="polite">
    <img src="/characters/thinking_1.png" alt="" width={110} height={110} className="ins-think" />
    <p className="ins-eyebrow">내 조립 설명서</p>
    <h1>“{project.name}”<br />조립 설명서를 만들고 있어요</h1>
    <p className="ins-muted">달그락들이 차례로 일하고 있어요. 몇 분 걸려요. 이 화면을 열어 두면 다 되는 대로 바로 보여 드려요.</p>
    <ol className="ins-steps">{state.pieces.map((s, i) => <li key={s.key} className={s.done ? "done" : i === current ? "doing" : ""}><i aria-hidden>{s.done ? "✓" : i === current ? "…" : ""}</i>{s.label}{i === current ? <small>만드는 중이에요</small> : null}</li>)}</ol>
    <p className="ins-muted small">기다리기 싫으면 <a href={`/?p=${project.id}`}>대장간에서 대화를 보며 기다릴 수도 있어요</a>.</p>
  </section></main>;
}

/** 끝났는데 3D를 그릴 만큼은 안 됐다: 여기까지 만든 것과 남은 조각을 정직하게 */
function Partial({ project, state }: { project: LocalProject; state: InstructionState }) {
  const why = project.liveStatus?.thinking?.split("\n").filter(Boolean) ?? [];
  return <main className="instruction"><section className="ins-wait">
    <img src="/characters/thinking_2.png" alt="" width={110} height={110} />
    <p className="ins-eyebrow">내 조립 설명서</p>
    <h1>여기까지 만들었어요</h1>
    <ol className="ins-steps">{state.pieces.map((s) => <li key={s.key} className={s.done ? "done" : ""}><i aria-hidden>{s.done ? "✓" : ""}</i>{s.label}{!s.done ? <small>아직이에요</small> : null}</li>)}</ol>
    {why.length > 0 && <div className="ins-stop" style={{ maxWidth: 420, textAlign: "left" }}><b>멈춘 이유</b><ul>{why.map((w) => <li key={w}>{w}</li>)}</ul></div>}
    <p className="ins-muted">남은 조각은 대장간에서 달그락에게 “이어서 해 주세요”라고 보내면 이어서 만들어요. 웹 안의 AI 잔액이 모자라면 내 AI를 연결해 이어 갈 수 있어요.</p>
    <a className="ins-btn primary" href={`/?p=${project.id}`}>대장간에서 이어서 만들기</a>
  </section></main>;
}

function Sheet({ project, state, busy, setBusy, reload }: { project: LocalProject; state: InstructionState; busy: string; setBusy: (s: string) => void; reload: () => Promise<void> }) {
  const w = workflowFor(project);
  const blueprint = project.build?.blueprint;
  const kit = useMemo(() => guideToKit(project), [project.assembly, project.build, project.buildPlan]); // eslint-disable-line react-hooks/exhaustive-deps
  const stop = blockers(project, state);
  const dc = useMemo(() => designChecks(project), [project]);
  const [message, setMessage] = useState("");
  const inWorkshop = w.phase === "workshop";
  const plan = project.buildPlan;
  const owned = w.profile.ownedParts ?? [];
  const modules = plan?.modules ?? [];
  // 부품 목록: 가진 부품은 "가지고 있어요"로 표시하고 합계에서 뺀다(사라고 하지 않는다).
  // 무엇을 가졌는지와 살 것 합계는 서버가 나눈 값(buildPlan.cost.owned·toBuyKRW, lib/plan-cost.ts)을 그대로 쓴다.
  // 예전 설계도처럼 그 값이 없으면 같은 계산을 여기서 한 번 한다.
  const split = plan ? (plan.cost.toBuyKRW != null ? { owned: plan.cost.owned ?? [], toBuyKRW: plan.cost.toBuyKRW } : splitPlanCost(plan, w.profile)) : null;
  const left = [...(split?.owned ?? [])];
  const takeLine = (name: string) => { const i = left.findIndex((o) => o.item === name); return i < 0 ? null : left.splice(i, 1)[0]; };
  const take = (name: string) => takeLine(name)?.certainty ?? null;
  // 여러 개 드는 줄을 일부만 가졌으면 '가진 것'으로 지우지 않고, 모자란 개수와 그만큼의 값을 보여 준다
  const parts = (modules.length ? modules.map((m) => {
    const line = takeLine(m.part); const short = line?.buyQty ? line : null;
    return { name: (m.qty ?? 1) > 1 ? `${m.part} × ${m.qty}개` : m.part, role: short ? `${m.function} · ${short.needQty}개 중 ${short.ownedQty}개는 가지고 있어요. ${short.buyQty}개만 사요` : m.function, price: short ? (m.estPriceKRW == null ? null : m.estPriceKRW * short.buyQty!) : moduleLineKRW(m), owned: short ? null : line?.certainty ?? null };
  })
    : (blueprint?.components ?? []).map((c) => ({ name: c.valueOrModel || c.type, role: c.type, price: null as number | null, owned: owned.some((o) => samePartName(o.name, c.valueOrModel || c.type)) ? "name" as const : null })));
  const setup = (plan?.setupItems ?? []).map((x) => ({ name: x.item, role: x.why, price: x.estPriceKRW, owned: take(x.item) }));
  const anyPrice = [...parts, ...setup].some((p) => p.price != null);
  // 합계는 다른 화면과 같은 곳에서 읽는다(lib/project-numbers.ts)
  const oneCost = costLine(project);
  const knownSum = oneCost ? oneCost.knownKRW : split ? split.toBuyKRW : [...parts, ...setup].reduce((a, p) => a + (p.owned ? 0 : p.price ?? 0), 0);
  const unknownPrices = [...parts, ...setup].filter((p) => !p.owned && p.price == null).length;
  const ownedLabel = (o: "card" | "name" | null) => o === "name" ? "가진 것 같아요 · 값 확인" : "가지고 있어요 · 0원";
  const [confirm, setConfirm] = useState(false);

  // "바꾸고 싶어요": 승인은 하지 않는다. 대장간을 열 때 작업대의 완성품(3D 목업) 칸이 열린 채로 도착하게 하고
  // (대장간의 ?open= 열기 매개변수에 product를 더했다), 대장 방에 "어디를 바꾸고 싶은지" 첫 안내를 남긴다.
  async function wantChange() {
    if (busy) return;
    setBusy("대장간을 여는 중이에요");
    track("instruction_change", { entry: currentEntry("main") });
    await fetch(`/api/projects/${project.id}/instruction`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action: "change" }) }).catch(() => undefined);
    window.location.assign(`/?p=${project.id}${project.productForm ? "&open=product" : ""}`);
  }

  // 회로 승인 → 3D 승인 → 대장간 입장. 지금 있는 워크플로 동작을 지금 단계부터 차례로 부른다.
  async function buildAsIs() {
    if (busy || stop.length) return;
    const order: Array<"approve_circuit" | "approve_mockup" | "enter_workshop"> = ["approve_circuit", "approve_mockup", "enter_workshop"];
    const from = w.phase === "circuit" ? 0 : w.phase === "mockup" ? 1 : w.phase === "handoff" ? 2 : -1;
    if (from < 0) { setMessage(w.phase === "brainstorm" ? "아직 회로 초안이 없어요." : ""); return; }
    track("instruction_build", { entry: currentEntry("main"), from: order[from] });
    setMessage("");
    for (const action of order.slice(from)) {
      setBusy({ approve_circuit: "회로를 확정하는 중이에요", approve_mockup: "3D를 확정하는 중이에요", enter_workshop: "대장간을 준비하는 중이에요" }[action]);
      const r = await fetch(`/api/projects/${project.id}/workflow`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ action }) });
      if (!r.ok) { const b = await r.json().catch(() => ({})); setBusy(""); setMessage(b.error ?? "진행하지 못했어요. 대장간에서 이어 주세요."); await reload(); return; }
    }
    window.location.assign(`/?p=${project.id}`);
  }

  return <main className="instruction">
    <header className="ins-head">
      <a className="ins-brand" href={`/?p=${project.id}`}><img src="/characters/idle.png" alt="" width={30} height={30} />달그락 대장간</a>
      <p className="ins-eyebrow">내 조립 설명서</p>
      <h1>{project.name}</h1>
      {project.build?.blueprint.title && project.build.blueprint.title !== project.name && <p className="ins-muted">{project.build.blueprint.title}</p>}
      {/* 급 안내의 서버 판정(scope.territory)과 같은 말을 한다: 달그락이 실물로 만들어 본 기준 설계를 따른 것인지 */}
      {project.scope?.territory?.verified
        ? <p className="ins-honest"><b>달그락이 실물로 만들어 본 설계를 따른 조립 설명서예요.</b> 그래도 내 부품의 값과 치수는 사기 전에 한 번 더 확인해요. 따라 만들며 다른 점이 보이면 대장간에서 문제로 적어 주세요.</p>
        : <p className="ins-honest"><b>아직 실물로 확인되지 않은 설계예요.</b> 부품 값과 치수는 사기 전에 한 번 더 확인해요. 따라 만들며 다른 점이 보이면 대장간에서 문제로 적어 주세요.</p>}
      {!state.complete && <p className="ins-partial"><b>여기까지 만들었어요.</b> 아직 안 된 조각: {state.pieces.filter((x) => !x.done).map((x) => x.label).join(" · ")}. 대장간에서 “이어서 해 주세요”라고 보내면 이어서 만들어요.</p>}
    </header>

    <div className="ins-grid">
    <section className="ins-card">
      <h2><span>1</span>완성품 모습</h2>
      {blueprint ? <MockupView projectId={project.id} blueprint={blueprint} form={project.productForm && tintForm(project, project.productForm)} /> : <p className="ins-muted">회로가 나오면 3D로 보여 드려요.</p>}
    </section>

    <section className="ins-card">
      <h2><span>2</span>이렇게 만들어져요</h2>
      {kit ? <AssemblyPreview kit={kit} /> : <p className="ins-muted">따라 할 조립 순서를 만들고 있어요. 다 되면 이 자리에 3D로 단계가 넘어가요.</p>}
    </section>

    <section className="ins-card">
      <h2><span>3</span>부품 목록과 어림 비용</h2>
      {plan?.board && <p className="ins-muted">보드: <b>{plan.board.model}</b> · 연결: {({ solder: "납땜", qwiic: "Qwiic 꽂기", grove: "Grove 꽂기", breadboard: "브레드보드", perfboard: "만능기판", pcb: "기판 주문", socket: "소켓", mixed: "섞어서" } as Record<string, string>)[plan.connection.method] ?? plan.connection.method}</p>}
      {anyPrice ? <>
        <table className="ins-bom"><thead><tr><th>부품</th><th>하는 일</th><th>어림값</th></tr></thead>
          <tbody>
            {parts.map((p, i) => <tr key={`${p.name}-${i}`} className={p.owned ? "owned" : ""}><td>{p.name}</td><td>{p.role}</td><td>{p.owned ? ownedLabel(p.owned) : p.price != null ? won(p.price) : "확인 필요"}</td></tr>)}
            {setup.length > 0 && <tr className="ins-bom-sub"><td colSpan={3}>처음 한 번 사는 도구·소모품</td></tr>}
            {setup.map((p, i) => <tr key={`s-${p.name}-${i}`} className={p.owned ? "owned" : ""}><td>{p.name}</td><td>{p.role}</td><td>{p.owned ? ownedLabel(p.owned) : p.price != null ? won(p.price) : "확인 필요"}</td></tr>)}
          </tbody></table>
        <p className="ins-total">살 것 어림 합계 <b>{won(knownSum)}</b>{[...parts, ...setup].some((p) => p.owned) ? " · 가진 부품은 뺐어요" : ""}{unknownPrices ? ` · 값을 모르는 것 ${unknownPrices}개는 빠져 있어요` : ""}</p>
        {plan?.cost?.budgetKRW ? <p className="ins-muted small">넣은 예산 {won(plan.cost.budgetKRW)} · 살 것 합계가 {knownSum <= plan.cost.budgetKRW ? "예산 안에 들어와요" : `예산보다 ${won(knownSum - plan.cost.budgetKRW)} 많아요`}{unknownPrices ? "(값을 모르는 것은 빼고)" : ""}</p> : null}
      </> : <>
        <ul className="ins-bom-plain">{parts.map((p, i) => <li key={`${p.name}-${i}`}><b>{p.name}</b> · {p.role}{p.owned ? ` · ${ownedLabel(p.owned)}` : ""}</li>)}</ul>
        <p className="ins-total">어림값은 아직 없어요. 대장간에서 “부품 값을 찾아 주세요”라고 하거나, 사기 전에 판매처에서 확인해요.</p>
      </>}
      <p className="ins-muted small">가격은 찾아본 때 기준이에요. 사기 전에 판매처에서 확인해요.</p>
    </section>

    <section className="ins-card">
      <h2><span>4</span>설계 검사와 가정한 것</h2>
      <p>{SEV_PLAIN.blocked} <b>{dc.blocked}</b> · {SEV_PLAIN.warning} <b>{dc.warning}</b> · 회로 규칙 통과 {(project.build?.checks ?? []).filter((c) => c.verdict === "pass").length}/{project.build?.checks.length ?? 0}</p>
      <p className="ins-muted small">서버가 전압·핀·치수·끼움을 숫자로 검사한 결과예요. 출처를 확인하지 못한 기준은 ‘확인 필요’로 낮춰 보여요.</p>
      <div className="ins-assume-box">
        <b>달그락이 이렇게 가정했어요 — 다르면 ‘바꾸고 싶어요’</b>
        {state.assumptions.length ? <ul>{state.assumptions.map((a) => <li key={a}>{a}</li>)}</ul> : <p className="ins-muted small">따로 가정한 것은 없어요.</p>}
        <p className="ins-muted small">묻지 않고 처음 만드는 사람 기준으로 정한 설명서라, 내 상황과 다른 것이 있을 수 있어요.</p>
      </div>
    </section>
    </div>

    {!inWorkshop && stop.length > 0 && <section className="ins-stop ins-stop-block" role="status"><b>먼저 고쳐야 할 것이 있어서 지금은 ‘이대로 만들게요’를 고를 수 없어요</b><ul>{stop.slice(0, 6).map((x) => <li key={x}>{x}</li>)}</ul></section>}
    {message && <p className="ins-error" role="alert">{message}</p>}
    <section className="ins-choose" aria-label="이 조립 설명서로 무엇을 할까요">
      {inWorkshop ? <a className="ins-btn primary" href={`/?p=${project.id}`}>대장간으로 가기</a> : <>
        <button className="ins-btn primary" disabled={!!busy || stop.length > 0} onClick={() => setConfirm(true)}>{busy || "이대로 만들게요"}</button>
        <button className="ins-btn" disabled={!!busy} onClick={() => void wantChange()}>바꾸고 싶어요</button>
        <p className="ins-muted small ins-choose-note">{stop.length ? "먼저 고칠 것이 있어요(위)." : "누르면 무엇이 정해지는지 한 번 더 보여 드려요."} ‘바꾸고 싶어요’는 대장간에서 3D부터 보며 고쳐요.</p>
      </>}
    </section>
    {confirm && <div className="ins-modal" role="dialog" aria-modal="true" aria-labelledby="ins-confirm-title" onClick={() => setConfirm(false)}>
      <div className="ins-modal-card" onClick={(e) => e.stopPropagation()}>
        <h2 id="ins-confirm-title">이대로 만들까요?</h2>
        <p>누르면 이렇게 돼요.</p>
        <ol><li>회로 방향을 승인해요.</li><li>3D 목업을 승인해요.</li><li>대장간에 들어가 조립 순서를 따라 만들기 시작해요.</li></ol>
        <p className="ins-muted small">승인해도 실물로 검증된 것은 아니에요.{state.assumptions.length ? ` 달그락이 가정한 것 ${state.assumptions.length}개는 사기 전에 확인해요.` : ""} 나중에 고칠 것이 생기면 대장간에서 바꿀 수 있어요.</p>
        <div className="ins-modal-actions"><button className="ins-btn" onClick={() => setConfirm(false)}>다시 볼게요</button><button className="ins-btn primary" disabled={!!busy} onClick={() => { setConfirm(false); void buildAsIs(); }}>승인하고 시작하기</button></div>
      </div>
    </div>}
  </main>;
}

/** 조립 미리보기: 3D 작업대 장면을 읽기 전용으로 끼워, 단계가 저절로 넘어가게 한다(따라 하는 화면이 아니라 "이렇게 만들어져요"). */
function AssemblyPreview({ kit }: { kit: NonNullable<ReturnType<typeof guideToKit>> }) {
  const [step, setStep] = useState(0);
  const [auto, setAuto] = useState(true);
  const [no3d, setNo3d] = useState(false);
  const n = kit.steps.length;
  useEffect(() => { if (!auto || n < 2) return; const t = setInterval(() => setStep((s) => (s + 1) % n), 4500); return () => clearInterval(t); }, [auto, n]);
  const s = kit.steps[step];
  return <div className="ins-assembly">
    {!no3d ? <GuideBench kit={kit} step={step} replayKey={0} onFail={() => setNo3d(true)} /> : <p className="ins-muted">이 기기에서는 3D를 보여 줄 수 없어요. 단계 글로 볼게요.</p>}
    <div className="ins-step-text"><small>{step + 1} / {n} · {s.phase}</small><b>{s.title}</b><p>{s.action.replace(/\*\*/g, "")}</p></div>
    <div className="ins-step-nav">
      <button onClick={() => { setAuto(false); setStep((step - 1 + n) % n); }} aria-label="이전 단계"><IconPrev/></button>
      <button onClick={() => setAuto(!auto)} aria-pressed={auto}>{auto ? "멈추기" : "저절로 넘기기"}</button>
      <button onClick={() => { setAuto(false); setStep((step + 1) % n); }} aria-label="다음 단계"><IconNext/></button>
    </div>
  </div>;
}
