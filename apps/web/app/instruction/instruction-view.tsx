"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { LocalProject } from "../../lib/project-types";
import { workflowFor } from "../../lib/workflow";
import { guideToKit } from "../../lib/bench/from-guide";
import { designChecks, SEV_PLAIN } from "../../lib/checkers";
import { MockupView } from "../artifact-views";
import GuideBench from "../bench/guide-bench";
import { currentEntry, track } from "../find/track";
import { INSTRUCTION_TEXT } from "../instruction-card";
import { instructionState, type InstructionState } from "../../lib/web-ai/instruction";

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
  for (const s of (p.safety?.items ?? []).filter((i) => i.status === "risk" && !i.ackAt)) out.push(`안전: ${s.text} (대장간의 '안전'에서 확인해 주세요)`);
  return [...new Set(out)];
}

export default function InstructionView({ projectId }: { projectId: string | null }) {
  const [project, setProject] = useState<LocalProject | null>(null);
  const [ai, setAi] = useState<AiStatus | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [startError, setStartError] = useState("");
  const [startedAt, setStartedAt] = useState<number | null>(null);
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
  useEffect(() => { fetch("/api/helper/status", { cache: "no-store" }).then((r) => r.json()).then((b) => setAi({ path: b.path ?? null, webAi: b.webAi ?? null })).catch(() => setAi({ path: null, webAi: null })); }, []);
  // 이 브라우저에서 시작을 눌렀는지(새로 고쳐도 기다림 화면을 이어 보여 주려고)
  useEffect(() => { if (!projectId) return; try { const v = Number(localStorage.getItem(STARTED_KEY(projectId))); if (v && Date.now() - v < RUN_LIMIT_MS) setStartedAt(v); } catch { /* 없어도 된다 */ } }, [projectId]);

  const state = project ? instructionState(project) : null;
  // 끝났다: 서버가 끝나며 진행 표시를 시작 뒤에 새로 적었거나, 다섯 조각이 다 찼다
  // (만드는 도중의 진행 알림도 liveStatus를 고치므로, 아직 "doing"인 줄이 있으면 끝난 것이 아니다)
  const live = project?.liveStatus;
  const finished = !!project && !!state && (state.complete || (!!startedAt && !!live && Date.parse(live.updatedAt) >= startedAt - 1000 && !live.plan.some((x) => x.status === "doing")));
  const running = !!startedAt && !finished && Date.now() - startedAt < RUN_LIMIT_MS;
  useEffect(() => { if (!project || (!running && !(startedAt && !finished))) return; const t = setInterval(() => void load(), 4000); return () => clearInterval(t); }, [project, running, startedAt, finished, load]);
  useEffect(() => { if (project && viewable(project) && !running) track("instruction_view", { entry: currentEntry("main"), complete: !!state?.complete }); }, [project?.id, project && viewable(project), running]); // eslint-disable-line react-hooks/exhaustive-deps

  // 시작: 대장간의 "내 조립 설명서 받기" 카드와 같은 요청(instruction:true). 사람이 눌러야만 시작한다(저절로 돈을 쓰지 않는다).
  async function start() {
    if (!project || busy) return;
    setBusy("시작하는 중이에요"); setStartError("");
    try {
      const r = await fetch("/api/helper/chat", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project.id, text: INSTRUCTION_TEXT, channel: "main", instruction: true }) });
      const b = await r.json().catch(() => ({}));
      if (!r.ok) { setStartError(b.error ?? "시작하지 못했어요. 잠시 뒤 다시 눌러 주세요."); return; }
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
  if (untouched(project)) return <Start project={project} ai={ai} busy={busy} error={startError} onStart={() => void start()} />;
  if (!viewable(project)) return <Partial project={project} state={state} />;
  return <Sheet project={project} state={state} busy={busy} setBusy={setBusy} reload={load} />;
}

/** 아직 시작 전: 대장간의 카드와 같은 이름("내 조립 설명서 받기")으로, 누가 만들고 얼마가 드는지 먼저 말한다 */
function Start({ project, ai, busy, error, onStart }: { project: LocalProject; ai: AiStatus | null; busy: string; error: string; onStart: () => void }) {
  const path = ai?.path ?? null;
  return <main className="instruction"><section className="ins-wait">
    <img src="/characters/idle.png" alt="" width={110} height={110} />
    <p className="ins-eyebrow">내 조립 설명서</p>
    <h1>“{project.name}”<br />조립 설명서를 받아 볼까요?</h1>
    <p className="ins-muted">한 번 누르면 달그락이 묻지 않고 <b>완성품 모양 → 설계도와 어림 비용 → 회로 → 하우징 → 조립 순서</b>까지 만들어요. 모르는 것은 처음 만드는 사람 기준으로 정하고 “가정했어요”라고 표시해요. 몇 분 걸려요.</p>
    <p className="ins-muted small">{path === "server" ? <>달그락 AI가 만들고, 쓴 만큼 잔액에서 빠져요. 보통 0.5달러(약 700원) 안팎이에요(어림값).{ai?.webAi ? ` 지금 잔액 약 ${ai.webAi.balanceKrw.toLocaleString("ko-KR")}원.` : ""}</> : path === "helper" ? "내 컴퓨터의 연결 앱이 만들어요. 잔액은 줄지 않아요." : path === "own" ? "지금은 웹 안의 AI를 쓸 수 없어요. 대장간에서 내 AI(커넥터·연결 앱)를 연결하면 시작할 수 있어요." : "누가 만들지 확인하는 중이에요."}</p>
    <button className="ins-btn primary" disabled={!!busy || path === "own" || path === null} onClick={onStart}>{busy || "내 조립 설명서 받기 →"}</button>
    {error && <p className="ins-error" role="alert" style={{ whiteSpace: "pre-line" }}>{error}</p>}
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
  const modules = plan?.modules ?? [];
  const parts = modules.length ? modules.map((m) => ({ name: m.part, role: m.function, price: m.estPriceKRW }))
    : (blueprint?.components ?? []).map((c) => ({ name: c.valueOrModel || c.type, role: c.type, price: null as number | null }));
  const knownSum = parts.reduce((a, p) => a + (p.price ?? 0), 0);
  const unknownPrices = parts.filter((p) => p.price == null).length;

  // 회로 승인 → 3D 승인 → 대장간 입장. 지금 있는 워크플로 동작을 지금 단계부터 차례로 부른다.
  async function buildAsIs() {
    if (busy || stop.length) return;
    const order: Array<"approve_circuit" | "approve_mockup" | "enter_workshop"> = ["approve_circuit", "approve_mockup", "enter_workshop"];
    const from = w.phase === "circuit" ? 0 : w.phase === "mockup" ? 1 : w.phase === "handoff" ? 2 : -1;
    if (from < 0) { setMessage(w.phase === "brainstorm" ? "아직 회로 초안이 없어요." : ""); return; }
    track("instruction_build", { entry: currentEntry("main"), from: order[from] });
    setMessage("");
    for (const action of order.slice(from)) {
      setBusy({ approve_circuit: "회로를 승인하는 중이에요", approve_mockup: "3D를 승인하는 중이에요", enter_workshop: "대장간을 준비하는 중이에요" }[action]);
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
      <p className="ins-honest"><b>아직 실물로 확인되지 않은 설계예요.</b> 부품 값과 치수는 사기 전에 한 번 더 확인해요. 따라 만들며 다른 점이 보이면 대장간에서 문제로 적어 주세요.</p>
      {!state.complete && <p className="ins-partial"><b>여기까지 만들었어요.</b> 아직 안 된 조각: {state.pieces.filter((x) => !x.done).map((x) => x.label).join(" · ")}. 대장간에서 “이어서 해 주세요”라고 보내면 이어서 만들어요.</p>}
      {state.assumptions.length > 0 && <details className="ins-assume"><summary>달그락이 가정한 것 {state.assumptions.length}개 · 사기 전에 확인해요</summary><ul>{state.assumptions.map((a) => <li key={a}>{a}</li>)}</ul></details>}
    </header>

    <div className="ins-grid">
    <section className="ins-card">
      <h2><span>1</span>완성품 모습</h2>
      {blueprint ? <MockupView blueprint={blueprint} form={project.productForm} /> : <p className="ins-muted">회로가 나오면 3D로 보여 드려요.</p>}
    </section>

    <section className="ins-card">
      <h2><span>2</span>이렇게 만들어져요</h2>
      {kit ? <AssemblyPreview kit={kit} /> : <p className="ins-muted">따라 할 조립 순서를 만들고 있어요. 다 되면 이 자리에 3D로 단계가 넘어가요.</p>}
    </section>

    <section className="ins-card">
      <h2><span>3</span>부품 목록과 어림 비용</h2>
      {plan?.board && <p className="ins-muted">보드: <b>{plan.board.model}</b> · 연결: {{ solder: "납땜", qwiic: "Qwiic 꽂기", grove: "Grove 꽂기", breadboard: "브레드보드", perfboard: "만능기판", pcb: "기판 주문", socket: "소켓", mixed: "섞어서" }[plan.connection.method]}</p>}
      <table className="ins-bom"><thead><tr><th>부품</th><th>하는 일</th><th>어림값</th></tr></thead>
        <tbody>{parts.map((p, i) => <tr key={`${p.name}-${i}`}><td>{p.name}</td><td>{p.role}</td><td>{p.price != null ? won(p.price) : "확인 필요"}</td></tr>)}</tbody></table>
      <p className="ins-total">{plan?.cost?.totalKRW ? <>어림 합계 <b>{won(plan.cost.totalKRW)}</b>{plan.cost.setupKRW ? ` (처음 한 번 사는 도구·소모품 ${won(plan.cost.setupKRW)} 포함)` : ""}</> : knownSum ? <>값을 아는 부품 합계 <b>{won(knownSum)}</b></> : "아직 값을 찾아보지 않았어요"}{unknownPrices ? ` · 값 확인이 필요한 부품 ${unknownPrices}개` : ""}</p>
      <p className="ins-muted small">가격은 찾아본 때 기준이에요. 사기 전에 판매처에서 확인해요.</p>
    </section>

    <section className="ins-card">
      <h2><span>4</span>설계 검사</h2>
      <p>{SEV_PLAIN.blocked} <b>{dc.blocked}</b> · {SEV_PLAIN.warning} <b>{dc.warning}</b> · 회로 규칙 통과 {(project.build?.checks ?? []).filter((c) => c.verdict === "pass").length}/{project.build?.checks.length ?? 0}</p>
      <p className="ins-muted small">서버가 전압·핀·치수·끼움을 숫자로 검사한 결과예요. 출처를 확인하지 못한 기준은 ‘확인 필요’로 낮춰 보여요.</p>
    </section>
    </div>

    <section className="ins-choose">
      {inWorkshop ? <>
        <p>이미 대장간에서 따라 만들고 있어요.</p>
        <a className="ins-btn primary" href={`/?p=${project.id}`}>대장간으로 가기</a>
      </> : <>
        <div className="ins-choice">
          <button className="ins-btn primary" disabled={!!busy || stop.length > 0} onClick={() => void buildAsIs()}>{busy || "이대로 만들게요"}</button>
          <p className="ins-muted small">회로와 3D 목업을 이대로 승인하고, 따라 만드는 대장간으로 들어가요. 승인해도 실물 검증은 아니에요.</p>
          {stop.length > 0 && <div className="ins-stop" role="status"><b>먼저 고쳐야 할 것이 있어서 지금은 고를 수 없어요</b><ul>{stop.slice(0, 5).map((s) => <li key={s}>{s}</li>)}</ul></div>}
          {message && <p className="ins-error" role="alert">{message}</p>}
        </div>
        <div className="ins-choice">
          <a className="ins-btn" href={`/?p=${project.id}`} onClick={() => track("instruction_change", { entry: currentEntry("main") })}>바꾸고 싶어요</a>
          <p className="ins-muted small">대장간에서 달그락들과 대화하며 고치고, 회로와 3D를 직접 승인해요.</p>
        </div>
      </>}
    </section>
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
      <button onClick={() => { setAuto(false); setStep((step - 1 + n) % n); }} aria-label="이전 단계">◀</button>
      <button onClick={() => setAuto(!auto)} aria-pressed={auto}>{auto ? "멈추기" : "저절로 넘기기"}</button>
      <button onClick={() => { setAuto(false); setStep((step + 1) % n); }} aria-label="다음 단계">▶</button>
    </div>
  </div>;
}
