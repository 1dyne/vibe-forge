"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import type { LocalProject } from "../../lib/project-types";
import { workflowFor } from "../../lib/workflow";
import { guideToKit } from "../../lib/bench/from-guide";
import { designChecks, SEV_PLAIN } from "../../lib/checkers";
import { MockupView } from "../artifact-views";
import GuideBench from "../bench/guide-bench";
import { currentEntry, track } from "../find/track";

// "내 조립 설명서"(Instruction): 가입 직후 받는 한 장.
// 대장간 전체 화면 대신 (1) 3D 완성품 (2) 조립 미리보기 (3) 부품 목록과 어림 비용 (4) 두 갈래 버튼만 보여 준다.
// 보는 것은 승인 전에도 열어 준다. "이대로 만들게요"는 회로·3D 승인과 대장간 입장을 한 번에 하는 사람의 명시적 선택이다.
// 설계(첫 설계)는 웹 안의 AI가 가입 직후 만든다(P1). 아직이면 기다림 화면을 보여 주고 몇 초마다 다시 읽는다.

type Step = { label: string; done: boolean };
const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

/** 설계가 어디까지 왔는지: 기다림 화면의 단계 */
function readiness(p: LocalProject): Step[] {
  return [
    { label: "아이디어를 정리해요", done: true },
    { label: "완성품 모양을 정해요", done: !!p.productForm },
    { label: "보드와 부품을 골라요", done: !!p.buildPlan },
    { label: "회로를 그리고 검사해요", done: !!p.build },
    { label: "따라 할 조립 순서를 만들어요", done: !!p.assembly?.steps.length }
  ];
}
/** 한 장을 보여 줄 수 있을 만큼 왔는지 (3D와 부품 목록이 있으면 보여 주고, 조립 순서는 나중에 채워진다) */
const viewable = (p: LocalProject) => !!(p.build || p.productForm) && !!(p.buildPlan || p.build);

/** "이대로 만들게요"를 막는 이유: 회로의 꼭 고칠 것, 설계 검사의 막힘, 확인 안 한 안전 위험 */
function blockers(p: LocalProject): string[] {
  const out: string[] = [];
  if (!p.build) out.push("회로가 아직 없어요. 달그락들이 회로를 그리면 고를 수 있어요.");
  for (const c of (p.build?.checks ?? []).filter((c) => c.severity === "blocked")) out.push(`회로: ${c.message}`);
  const dc = designChecks(p);
  for (const r of [dc.wiring, dc.print, dc.tolerance]) for (const f of r?.findings ?? []) if (f.severity === "blocked") out.push(f.text ?? f.message);
  for (const s of (p.safety?.items ?? []).filter((i) => i.status === "risk" && !i.ackAt)) out.push(`안전: ${s.text} (대장간의 '안전'에서 확인해 주세요)`);
  return [...new Set(out)];
}

export default function InstructionView({ projectId }: { projectId: string | null }) {
  const [project, setProject] = useState<LocalProject | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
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
  // 설계가 아직이면 몇 초마다 다시 읽는다
  const ready = project ? viewable(project) && !!project.assembly?.steps.length : false;
  useEffect(() => { if (!project || ready) return; const t = setInterval(() => void load(), 4000); return () => clearInterval(t); }, [project, ready, load]);
  useEffect(() => { if (project && viewable(project)) track("instruction_view", { entry: currentEntry("main"), assembly: !!project.assembly?.steps.length }); }, [project?.id, project && viewable(project)]); // eslint-disable-line react-hooks/exhaustive-deps

  if (error) return <main className="instruction"><section className="ins-wait"><h1>내 조립 설명서</h1><p>{error}</p><a className="ins-btn" href="/">대장간으로 가기</a></section></main>;
  if (!project) return <main className="instruction"><section className="ins-wait"><img src="/characters/thinking_1.png" alt="" width={96} height={96} /><p>불러오는 중이에요…</p></section></main>;
  if (!viewable(project)) return <Waiting project={project} />;
  return <Sheet project={project} busy={busy} setBusy={setBusy} reload={load} />;
}

/** 설계가 만들어지는 동안: 무엇을 하는 중인지 단계로 */
function Waiting({ project }: { project: LocalProject }) {
  const steps = readiness(project);
  const live = project.liveStatus;
  const current = steps.findIndex((s) => !s.done);
  return <main className="instruction"><section className="ins-wait" aria-live="polite">
    <img src="/characters/thinking_1.png" alt="" width={110} height={110} className="ins-think" />
    <p className="ins-eyebrow">내 조립 설명서</p>
    <h1>“{project.name}”<br />조립 설명서를 만들고 있어요</h1>
    <p className="ins-muted">달그락들이 차례로 일하고 있어요. 이 화면을 열어 두면 다 되는 대로 바로 보여 드려요.</p>
    <ol className="ins-steps">{steps.map((s, i) => <li key={s.label} className={s.done ? "done" : i === current ? "doing" : ""}><i aria-hidden>{s.done ? "✓" : i === current ? "…" : ""}</i>{s.label}{i === current && live?.title ? <small>{live.title}</small> : null}</li>)}</ol>
    {live?.plan?.length ? <details className="ins-live"><summary>지금 하는 일 자세히</summary><ul>{live.plan.map((x) => <li key={x.label} className={x.status}>{x.label}</li>)}</ul></details> : null}
    <p className="ins-muted small">기다리기 싫으면 <a href={`/?p=${project.id}`}>대장간에서 대화하며 기다릴 수도 있어요</a>.</p>
  </section></main>;
}

function Sheet({ project, busy, setBusy, reload }: { project: LocalProject; busy: string; setBusy: (s: string) => void; reload: () => Promise<void> }) {
  const w = workflowFor(project);
  const blueprint = project.build?.blueprint;
  const kit = useMemo(() => guideToKit(project), [project.assembly, project.build, project.buildPlan]); // eslint-disable-line react-hooks/exhaustive-deps
  const stop = blockers(project);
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
