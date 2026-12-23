"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import dynamic from "next/dynamic";
import { ACTS, SENSES, quickDesign, readIdea, type ActId, type SenseId } from "../../lib/find/quick-design";
import type { FoundProject } from "../../lib/find/search";
import LiveCharacter from "../live-character";
import { track } from "./track";
import styles from "./quick-maker.module.css";

const GuideBench = dynamic(() => import("../bench/guide-bench"), { ssr: false });
const CircuitPartsView = dynamic(() => import("../circuit-parts").then((m) => m.CircuitPartsView), { ssr: false });

const EXAMPLES = ["화분에 물 주는 걸 자꾸 까먹어", "나한테 인사하는 로봇", "냉장고 문 열어두면 혼내줘", "휴지가 얼마나 남았는지 보고 싶어"];
type Made = { sense: SenseId; act: ActId; beyond: string | null };
type State = { kind: "example" } | { kind: "made" } | { kind: "ask"; act: ActId; beyond: string | null } | { kind: "software" } | { kind: "unsafe" };
type Tab = "bench" | "circuit" | "buy";

// 한 줄을 적으면 그 자리에서 첫 설계도가 나오는 칸. 랜딩(/landing)과 /find가 같이 쓴다.
// 설계도는 이 브라우저에서 조합한다(lib/find/quick-design.ts). 적은 글은 서버로 보내지 않는다.
export default function QuickMaker({ title, sub, where }: { title: React.ReactNode; sub: React.ReactNode; where: string }) {
  const [idea, setIdea] = useState("");
  const [asked, setAsked] = useState("");
  const [state, setState] = useState<State>({ kind: "example" });
  const [pick, setPick] = useState<Made>({ sense: "soil", act: "light", beyond: null });
  const [tab, setTab] = useState<Tab>("bench");
  const [error, setError] = useState("");
  const stage = useRef<HTMLDivElement>(null);
  const design = useMemo(() => quickDesign(pick.sense, pick.act), [pick.sense, pick.act]);
  const mine = state.kind === "made";
  const showStage = state.kind === "example" || mine;

  const reveal = () => requestAnimationFrame(() => stage.current?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion:reduce)").matches ? "auto" : "smooth", block: "start" }));
  function make(text: string, example: boolean) {
    const line = text.trim();
    if (line.length < 2) { setError("두 글자 이상 적어 주세요."); return; }
    setError(""); setIdea(text); setAsked(line); setTab("bench");
    const answer = readIdea(line);
    track("idea_submit", { length: line.length, example: String(example), where });
    if (answer.kind === "design") { setPick(answer); setState({ kind: "made" }); track("onboard_done", { entry: where === "landing" ? "main" : "find", sense: answer.sense, act: answer.act }); }
    else { setState(answer); track("quick_miss", { kind: answer.kind }); }
    reveal();
  }
  function choose(next: Partial<Made>) {
    setPick((p) => ({ ...p, ...next })); setState({ kind: "made" });
    track("quick_pick", { sense: next.sense ?? pick.sense, act: next.act ?? pick.act });
  }

  return <div className={styles.maker}>
    <div className={styles.ask}>
      <div className={styles.duo}><LiveCharacter label="대장 달그락" /><img src="/characters/jo/side.webp" alt="조수 까치 조" width={92} height={92} /></div>
      <h1>{title}</h1>
      <p className={styles.sub}>{sub}</p>
      <form onSubmit={(e) => { e.preventDefault(); make(idea, false); }}>
        <input aria-label="만들고 싶은 것" maxLength={300} enterKeyHint="go" placeholder="만들고 싶은 걸 적어 보세요" value={idea} onChange={(e) => setIdea(e.target.value)} />
        <button type="submit">내 설계도 보기</button>
      </form>
      {error && <p className={styles.error} role="alert">{error}</p>}
      <div className={styles.examples} aria-label="예시">{EXAMPLES.map((t) => <button key={t} type="button" onClick={() => make(t, true)}>{t}</button>)}</div>
    </div>

    <div className={styles.stage} ref={stage}>
      <div aria-live="polite" className={styles.say}>
        <img src={mine ? "/characters/jo/side.webp" : "/characters/idle.png"} alt="" width={44} height={44} />
        <p>{state.kind === "example" ? <><b>예시 · “화분에 물 주는 걸 자꾸 까먹어”</b>이렇게 바로 나와요. 손가락으로 돌려 보세요.</>
          : mine ? <><b>{asked ? `“${asked}”` : "내 첫 설계도"}</b>{design.title}부터 만들어 봐요!</>
          : state.kind === "ask" ? <><b>“{asked}”</b>재밌겠는데요! 이 물건이 뭘 알아채면 좋을까요?</>
          : state.kind === "software" ? <><b>“{asked}”</b>이건 앱이나 웹으로 만드는 게 맞아 보여요. 달그락은 손에 잡히는 물건을 만들어요. 물건도 하나 적어 볼래요?</>
          : <><b>이건 도와드릴 수 없어요</b>남을 다치게 하거나 몰래 엿보는 물건은 만들지 않아요.</>}</p>
      </div>

      {state.kind === "ask" && <div className={styles.picks}>{(Object.keys(SENSES) as SenseId[]).map((id) => <button key={id} type="button" onClick={() => { choose({ sense: id, act: state.act, beyond: state.beyond }); reveal(); }}>{SENSES[id].label}</button>)}</div>}

      {showStage && <>
        <div className={styles.tabs} role="group" aria-label="설계도 보기">{([["bench", "3D 조립"], ["circuit", "회로도"], ["buy", "살 것"]] as const).map(([id, name]) => <button key={id} type="button" aria-pressed={tab === id} onClick={() => { setTab(id); track("quick_tab", { tab: id }); }}>{name}</button>)}</div>
        {tab === "bench" && <Bench key={design.kit.id} kit={design.kit} />}
        {tab === "circuit" && <div className={styles.circuit}><CircuitPartsView blueprint={design.blueprint} plain /></div>}
        {tab === "buy" && <ul className={styles.buy}>{design.shopping.map((x) => <li key={x}>{x}</li>)}</ul>}
      </>}

      {mine && <>
        <Chips label="무엇을 알아챌까요?" table={SENSES} now={pick.sense} onPick={(sense) => choose({ sense })} />
        <Chips label="어떻게 할까요?" table={ACTS} now={pick.act} onPick={(act) => choose({ act })} />
        <div className={styles.note}>
          {pick.beyond && <p><b>{pick.beyond}</b>는 여기서 아직 못 그려요. 가장 작은 첫 조각만 그렸어요.</p>}
          {design.notes.map((n) => <p key={n}>{n}</p>)}
          <p>핵심 동작만 담은 첫 설계도예요. 실물로 만들어 확인한 것은 아니에요. 모양, 크기, 코드는 대장간에서 내 물건에 맞게 정해요.</p>
        </div>
        {asked && <Similar key={asked} idea={asked} />}
      </>}

      {mine && <div className={styles.next}>
        <b>진짜로 만들고 싶어졌나요?</b>
        <a href="/find/wait" onClick={() => track("landing_cta", { entry: where === "landing" ? "main" : "find", where: `${where}-made` })}>달그락 대장간 기다리기 →</a>
        <small>다 지어지면 메일로 가장 먼저 알려 줘요</small>
      </div>}
    </div>
  </div>;
}

function Chips<K extends string>({ label, table, now, onPick }: { label: string; table: Record<K, { label: string }>; now: K; onPick: (id: K) => void }) {
  return <div className={styles.chips} role="group" aria-label={label}><b>{label}</b><div>{(Object.keys(table) as K[]).map((id) => <button key={id} type="button" aria-pressed={now === id} onClick={() => onPick(id)}>{table[id].label}</button>)}</div></div>;
}

/** 단계를 혼자 넘기며 보여 준다. 사람이 누르면 멈추고 그 단계를 따라간다 */
function Bench({ kit }: { kit: ReturnType<typeof quickDesign>["kit"] }) {
  // 완성된 모습을 먼저 보여 주고, 그다음 첫 단계부터 돈다
  const [step, setStep] = useState(kit.steps.length - 1);
  const [auto, setAuto] = useState(true);
  const [replay, setReplay] = useState(0);
  const [no3d, setNo3d] = useState(false);
  const [ready, setReady] = useState(false);
  const n = kit.steps.length;
  useEffect(() => { if (!auto || !(ready || no3d)) return; const t = setInterval(() => setStep((s) => (s + 1) % n), 6000); return () => clearInterval(t); }, [auto, n, ready, no3d]);
  const go = (to: number) => { setAuto(false); setStep((to + n) % n); };
  const s = kit.steps[step];
  return <div className={styles.bench}>
    {no3d ? <p className={styles.no3d}>이 기기에서는 3D를 보여 줄 수 없어 글로 보여 드려요.</p> : <GuideBench kit={kit} step={step} replayKey={replay} onFail={() => setNo3d(true)} onReady={() => setReady(true)} />}
    <div className={styles.step}><small>{step + 1} / {n}단계</small><b>{s.title}</b><p>{s.action.replace(/\*\*/g, "")}</p></div>
    <div className={styles.nav}>
      <button type="button" onClick={() => go(step - 1)}>← 이전</button>
      <button type="button" onClick={() => { if (auto) setAuto(false); else setReplay((r) => r + 1); }}>{auto ? "멈추기" : "다시 보기"}</button>
      <button type="button" onClick={() => go(step + 1)}>다음 →</button>
    </div>
  </div>;
}

/** 비슷한 공개 작품. 궁금한 사람만 펼친다. 펼칠 때만 서버에 묻고, 적은 글은 저장하지 않는다 */
function Similar({ idea }: { idea: string }) {
  const [found, setFound] = useState<FoundProject[] | null>(null);
  const [failed, setFailed] = useState(false);
  async function load() {
    if (found) return;
    setFailed(false);
    try {
      const r = await fetch("/api/find/search", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idea }) });
      if (!r.ok) throw new Error(String(r.status));
      setFound((await r.json()).projects);
    } catch { setFailed(true); }
  }
  return <details className={styles.similar} onToggle={(e) => { if (e.currentTarget.open) void load(); }}>
    <summary>비슷한 걸 먼저 만든 사람들 보기</summary>
    {failed ? <p>불러오지 못했어요. 접었다가 다시 펼쳐 주세요.</p> : !found ? <p>찾는 중…</p> : !found.length ? <p>모아 둔 작품 중에는 아직 비슷한 게 없어요.</p>
      : <ul>{found.slice(0, 4).map((p) => <li key={p.id}><a href={p.source_url} target="_blank" rel="noopener noreferrer" onClick={() => track("project_open", { id: p.id })}><b>{p.title_ko} ↗</b><span>{p.summary_ko}</span><small>{[p.author, p.source, p.license].filter(Boolean).join(" · ")}</small></a></li>)}</ul>}
  </details>;
}
