"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CATS, FIRE, ROOT_VISIBLE, compose, fireGain, fireLabel, fireName, lookup, reactKinds, type Chip, type ChipTree } from "../../lib/find/chips";
import { CHIEF_COLOR, MAKER, fireReacts, type FindAnalysis, type MakerKind } from "../../lib/find/classify";
import type { Maturity } from "../../lib/find/maturity";
import type { ProjectMatch } from "../../lib/find/projects";
import Dokkaebi from "./dokkaebi";
import FireCardView, { Roast } from "./fire-card";
import type { FireCard } from "../../lib/find/card";
import Opening from "./opening";
import ForgeSignup from "./waitlist";
import Mailbox from "./mailbox";
import VillageNews from "./village-news";
import { currentEntry, rememberEntry, track, type Entry } from "./track";
import { productSolids } from "./product-shape";

// 장작 화면 질문: 각 질문은 한 갈래의 장작만 보여준다
const QUESTIONS: Array<{ cat: Chip["cat"]; q: string }> = [
  { cat: "형태", q: "어디에 두는 물건이면 좋겠어?" },
  { cat: "감지", q: "언제 알려주면 돼?" },
  { cat: "반응", q: "어떻게 알려줄까?" },
  { cat: "누구", q: "누구를 위한 거야?" }
];

const EXAMPLES = ["재고를 하나씩 세는 게 너무 오래 걸려", "물 마시는 걸 자꾸 까먹어", "고양이가 밥 먹었는지 모르겠어", "책상에서 집중 시간을 재고 싶어"];
const DICE = ["현관문 잠갔는지 매번 불안해", "화분에 물 줄 때를 모르겠어", "밤에 불 끄러 일어나기 귀찮아", "택배 왔는지 자꾸 나가봐", "스트레칭을 자꾸 까먹어", "방이 건조한지 모르겠어", "공부할 때 폰을 자꾸 만져", "강아지가 물을 얼마나 마셨는지 궁금해"];
const PH = [...EXAMPLES, ...DICE];
const WORDS_BASE = 12; // 칩 하나(6)의 두 배부터
const CAT_COLOR: Record<string, string> = { 형태: "var(--cat-form)", 반응: "var(--cat-react)", 감지: "var(--cat-sense)", 누구: "var(--cat-who)" };
const STEP: Record<Screen, string> = { opening: "", intro: "1 / 4", thinking: "1 / 4", software: "1 / 4", unsafe: "1 / 4", stoke: "2 / 4", reveal: "3 / 4", forge: "4 / 4" };
const VIBE_PROMPT = (idea: string) => `나는 개발자가 아니야. "${idea.trim().slice(0, 200)}" 이걸 해결하는 걸 만들고 싶어.\n1) 하루 만에 써볼 수 있는 가장 작은 버전을 기능 3개 이내로 제안해줘.\n2) 모르는 용어는 풀어서 설명하고, 정할 건 선택지로 물어봐줘.\n3) 동작하는 첫 화면부터 만들고 하나씩 붙여가자.`;

type Screen = "opening" | "intro" | "thinking" | "software" | "unsafe" | "stoke" | "reveal" | "forge";
type Fire = { id: string; name: string; nickname?: string; sentence: string; color: string; reactKind: string; peak: number; labels: string[]; card: FireCard | null };
type ForgeSummary = { id: string; isNew: boolean; alley: string; plotNo: number; line: string };
type Result = { fire: Fire; matches: ProjectMatch[]; unique: string[]; maturity: Maturity; forge: ForgeSummary | null };

const EMPTY_TREE: ChipTree = { root: [], follow: {} };

export default function FindFlow({ couponText, findHost = false, joinBase = "" }: { couponText: string | null; /** 온보딩 전용 주소로 들어왔는지 */ findHost?: boolean; /** 가입 화면이 있는 대장간 주소 */ joinBase?: string }) {
  const [screen, setScreen] = useState<Screen>("opening");
  // 어느 입구로 왔는지: 대장간 첫 화면(설명)에서 "내 아이디어로 해 보기"를 눌렀으면 main, 온보딩 주소로 바로 왔으면 find.
  const [entry, setEntry] = useState<Entry>("find");
  useEffect(() => {
    const e: Entry = findHost ? "find" : currentEntry("find");
    rememberEntry(e); setEntry(e);
    // 설명형 첫 화면에서 온 방문은 거기서 이미 셌다.
    if (e === "find") track("entry_view", { entry: "find", page: "find" });
  }, [findHost]);
  const [nickname, setNickname] = useState("");
  // 이미 대장간이 있는 사람이 실수로 새 불 피우기에 들어왔을 때 돌아갈 수 있게
  const [myForge, setMyForge] = useState<string | null>(null);
  useEffect(() => { fetch("/api/find/me", { cache: "no-store" }).then((r) => r.json()).then((j) => setMyForge(j?.forge?.id ?? null)).catch(() => undefined); }, []);
  // 입력칸 예시는 몇 초마다 바뀐다 (비워두고 누르면 그때 보이던 예시로 시작)
  const [ph, setPh] = useState(0);
  useEffect(() => { const t = setInterval(() => setPh((n) => (n + 1) % PH.length), 3200); return () => clearInterval(t); }, []);
  const [idea, setIdea] = useState("");
  const [analysis, setAnalysis] = useState<FindAnalysis | null>(null);
  const [tree, setTree] = useState<ChipTree>(EMPTY_TREE);
  const [picked, setPicked] = useState<string[]>([]);
  const [fire, setFire] = useState<number>(FIRE.start);
  const [peak, setPeak] = useState<number>(FIRE.start);
  const [shown, setShown] = useState("");
  const [gulp, setGulp] = useState(0);
  // 내 말로 넣은 장작: 칩 말고 직접 쓴 한 줄. 처음 쓴 문장처럼 본인만 본다.
  const [words, setWords] = useState<string[]>([]);
  const [draft, setDraft] = useState("");
  const writingRef = useRef(false);
  // 장작 화면: 질문 하나씩 (어디에 → 언제 → 어떻게 → 누구)
  const [qi, setQi] = useState(0);
  const [result, setResult] = useState<Result | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [shareOpen, setShareOpen] = useState(false);
  const [ref, setRef] = useState<string | null>(null);
  const fireRef = useRef(fire);
  fireRef.current = fire;

  const find = useMemo(() => lookup(tree), [tree]);
  // 불 색과 도깨비 몸 색은 이 아이디어를 맡는 달그락의 색. 반응(빛·소리·움직임)은 도깨비 옆 작은 도형으로 보인다.
  const maker: MakerKind | null = analysis?.kind ?? null;
  const color = maker ? MAKER[maker].color : CHIEF_COLOR;
  const reacts = reactKinds(picked, find);
  const scrollText = useMemo(() => {
    const body = compose(picked, find);
    return `“${idea.trim()}”` + (body ? `\n${body}` : "") + words.map((w) => `\n+ ${w}`).join("");
  }, [picked, find, idea, words]);

  useEffect(() => {
    try {
      const fromUrl = new URLSearchParams(window.location.search).get("ref")?.toUpperCase();
      if (fromUrl && /^[A-Z0-9]{6}$/.test(fromUrl)) sessionStorage.setItem("find_ref", fromUrl);
      setRef(sessionStorage.getItem("find_ref"));
    } catch { /* 저장소를 못 쓰면 초대 코드 없이 진행 */ }
    // 한 번 인사한 사람은 오프닝을 건너뛴다
    try {
      const saved = localStorage.getItem("find_name");
      if (saved) { setNickname(saved); setScreen("intro"); }
    } catch { /* 저장소를 못 쓰면 매번 인사 */ }
  }, []);

  const go = useCallback((next: Screen) => {
    setScreen(next);
    window.scrollTo(0, 0);
    track("screen_view", { screen: next });
  }, []);
  useEffect(() => { track("screen_view", { screen: "opening" }); }, []);

  function finishOpening(name: string) {
    setNickname(name);
    try { localStorage.setItem("find_name", name); } catch { /* 저장 못 해도 진행 */ }
    track("name_set", { skipped: name === "이름 없는 도깨비" });
    go("intro");
  }

  // 장작 화면은 질문을 하나씩 고르는 흐름이라 불이 저절로 줄지 않는다 (시간 압박 없이 생각하게)

  // 받아 적기: 바뀐 지점까지 빠르게 지우고(2글자/틱) 한 글자씩 다시 쓴다
  useEffect(() => {
    if (screen !== "stoke") return;
    const t = setInterval(() => setShown((s) => {
      let p = 0;
      while (p < s.length && s[p] === scrollText[p]) p++;
      if (s.length > p) return s.slice(0, Math.max(p, s.length - 2));
      if (s.length < scrollText.length) return scrollText.slice(0, s.length + 1);
      return s;
    }), FIRE.typeMs);
    return () => clearInterval(t);
  }, [screen, scrollText]);

  function resetFire() {
    setPicked([]); setWords([]); setDraft(""); setQi(0); setFire(FIRE.start); setPeak(FIRE.start); setShown(""); setResult(null);
  }

  // 온보딩의 끝: 아이디어를 쪽지에 담아 가입 화면으로 간다. 가입하면 그 쪽지가 첫 프로젝트가 되고, 거기서 첫 설계가 시작된다.
  // 가입 화면은 대장간 주소에 있다(온보딩이 다른 주소여도). 입구 이름도 같이 넘겨 가입까지 센다.
  // 화면에 보여 준 닮은 공개 프로젝트(refs)도 쪽지에 싣는다: 가입 뒤 첫 프로젝트의 참고 링크가 된다(불을 만들지 않았어도)
  async function goJoin(fireId: string | null, where: string) {
    track("signup_cta", { entry, where, kind: analysis?.kind ?? "hardware" });
    let seed = "";
    try {
      const response = await fetch("/api/find/seed", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idea: [idea.trim(), ...words].join(" / ").slice(0, 300), kind: analysis?.kind ?? "hardware", fireId, refs: (result?.matches ?? []).slice(0, 3).map((m) => m.id) }) });
      if (response.ok) seed = (await response.json()).seed ?? "";
    } catch { /* 쪽지가 없어도 가입은 된다 */ }
    const params = new URLSearchParams({ entry });
    const text = [idea.trim(), ...words].join(" / ").slice(0, 300);
    // 쪽지를 못 만들었으면 글만이라도 들고 간다: 가입 뒤 새 아이디어 칸에 미리 채워진다.
    if (seed) params.set("seed", seed); else if (text) params.set("idea", text);
    // 여기서 지은 이름을 가입 화면의 별명 칸에 미리 넣는다(두 번 묻지 않는다).
    const who = nickname.trim();
    if (who && who !== "이름 없는 도깨비") params.set("name", who.slice(0, 30));
    window.location.assign(`${joinBase}/join?${params}`);
  }

  async function submitIdea(forceHardware = false) {
    // 비워두고 누르면 입력칸에 보이던 예시를 그대로 내 아이디어로 쓴다
    const text = idea.trim() || PH[ph];
    if (!idea.trim()) setIdea(text);
    setError("");
    if (!forceHardware) track("idea_submit", { length: text.length, example: String(!idea.trim()) });
    go("thinking");
    const started = Date.now();
    try {
      const response = await fetch("/api/find/analyze", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idea: text, forceHardware }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "다시 해줘.");
      // 판별 중 연출(갸웃)을 최소 1.4초는 보여준다
      await new Promise((r) => setTimeout(r, Math.max(0, 1400 - (Date.now() - started))));
      const a = body as FindAnalysis;
      setAnalysis(a);
      setTree(a.chips);
      resetFire();
      go(!a.safety.ok ? "unsafe" : a.kind === "software" ? "software" : "stoke");
    } catch (e) {
      setError(e instanceof Error ? e.message : "다시 해줘.");
      go("intro");
    }
  }

  function pick(chip: Chip) {
    if (picked.includes(chip.id)) return;
    const isFollow = !tree.root.some((r) => r.id === chip.id);
    const add = fireGain(chip, picked, find, isFollow);
    const next = Math.min(FIRE.max, fireRef.current + add);
    setPicked((p) => [...p, chip.id]);
    setFire(next);
    setPeak((p) => Math.max(p, next));
    setGulp((g) => g + 1);
    track("chip_pick", { id: chip.id, fire: Math.round(next) });
  }

  // 직접 쓴 장작은 칩보다 크게 탄다. 길게 쓸수록 조금 더 (최대 +22)
  function addWords() {
    const w = draft.trim().replace(/\s+/g, " ");
    if (w.length < 2) return;
    const add = WORDS_BASE + Math.min(10, Math.floor(w.length / 4));
    const next = Math.min(FIRE.max, fireRef.current + add);
    setWords((ws) => [...ws, w]);
    setDraft("");
    setFire(next);
    setPeak((p) => Math.max(p, next));
    setGulp((g) => g + 1);
    track("words_add", { length: w.length, fire: Math.round(next) });
  }

  async function lockFire() {
    if (!picked.length || busy) return;
    setBusy(true);
    setError("");
    track("fire_locked", { peak: Math.round(peak), picked });
    try {
      const response = await fetch("/api/find/fires", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ idea: [idea.trim(), ...words].join(" / ").slice(0, 300), picked: picked.map((id) => find(id)), peak, nickname, ...(maker ? { maker } : {}) }) });
      const body = await response.json();
      if (!response.ok) throw new Error(body.error ?? "불을 저장하지 못했어.");
      setResult(body as Result);
      go("reveal");
      track("onboard_done", { entry, matches: (body as Result).matches.length });
    } catch (e) {
      setError(e instanceof Error ? e.message : "불을 저장하지 못했어.");
    } finally {
      setBusy(false);
    }
  }

  // 방금 고른 장작의 후속(더 구체적인 것)을 앞에, 그 뒤로 아직 안 고른 뿌리 장작을 채운다.
  // 뿌리 장작은 첫 입력과 관련 있는 순서라서, 하나를 고르면 다음으로 관련 있는 장작이 빈자리에 들어온다.
  const follows = [...picked].reverse().flatMap((id) => tree.follow[id] ?? []).filter((c) => !picked.includes(c.id));
  const roots = tree.root.filter((c) => !picked.includes(c.id)).slice(0, Math.max(4, ROOT_VISIBLE - Math.min(follows.length, 6)));
  const visible = [...new Map([...follows, ...roots].map((c) => [c.id, c])).values()];
  const freshIds = new Set(picked.length ? (tree.follow[picked[picked.length - 1]] ?? []).map((c) => c.id) : []);
  const filledCats = CATS.filter((c) => picked.some((id) => find(id)?.cat === c)).length;
  const stokeMotion = fire <= FIRE.floor + 0.01 ? "fallen" : fire >= 55 ? "blaze" : "stoke";
  // 질문마다 그 갈래의 뿌리 장작을 첫 입력과 관련 있는 순서로 4개까지
  const optionsFor = (cat: Chip["cat"]) => tree.root.filter((c) => c.cat === cat && !picked.includes(c.id)).slice(0, 4);
  const more = follows.slice(0, 6);

  return (
    <main className="find" style={{ ["--fire" as string]: result?.fire.color ?? color }}>
      <header className="top">
        <a className="brand" href="/find">달그락 대장간</a>
        {myForge && screen !== "opening" && screen !== "reveal" && screen !== "forge" ? <a className="step back-forge" href={`/f/${myForge}`} onClick={() => track("forge_open", { via: "back-from-find" })}>← 내 대장간</a> : <div className="step">{STEP[screen]}</div>}
      </header>

      {screen === "opening" && <Opening onDone={finishOpening} />}

      {screen === "intro" && (
        <section className="screen">
          <VillageNews />
          <div className="intro-head">
            <Dokkaebi motion="idle" fire={30} width={112} />
            <div className="bubble">좋아, {nickname || "인간"}!<br />만들고 싶은 거, 아니면<br />요즘 귀찮은 거 하나만 말해줘.</div>
          </div>
          <h1>내 도깨비불 찾기</h1>
          <div className="field">
            <label htmlFor="idea">뭘 만들고 싶어?</label>
            <textarea id="idea" rows={3} maxLength={300} placeholder={`예: ${PH[ph]}`} value={idea} onChange={(e) => setIdea(e.target.value)}
              onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing && !(typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches)) { e.preventDefault(); submitIdea(); } }} />
          </div>
          <div className="chips">
            {EXAMPLES.map((t) => <button key={t} type="button" className="chip example" onClick={() => setIdea(t)}>{t}</button>)}
            <button type="button" className="chip dice" onClick={() => { setIdea(DICE[Math.floor(Math.random() * DICE.length)]); track("dice"); }}>
              <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" aria-hidden><rect x="3" y="3" width="18" height="18" rx="4" /><circle cx="8.5" cy="8.5" r="1.2" fill="currentColor" /><circle cx="12" cy="12" r="1.2" fill="currentColor" /><circle cx="15.5" cy="15.5" r="1.2" fill="currentColor" /></svg>
              아무거나 던져줘
            </button>
          </div>
          {error && <p className="error" role="alert">{error}</p>}
          <div className="spacer" />
          <button className="btn" type="button" onClick={() => submitIdea()}>나와라, 뚝딱!</button>
          {!idea.trim() && <div className="muted small" style={{ textAlign: "center" }}>비워두고 누르면 예시로 해볼게</div>}
        </section>
      )}

      {screen === "thinking" && (
        <section className="screen center">
          <Dokkaebi motion="tilt" fire={35} width={170} />
          <h2>음… 손이 가는 일인가?</h2>
          <div className="muted small">달그락 달그락</div>
        </section>
      )}

      {screen === "software" && (
        <section className="screen">
          <div className="muted small">“{idea}”</div>
          <h2>이건 소프트웨어 달그락이<br />맡을 일이야.</h2>
          <div className="maker-card" style={{ borderColor: MAKER.software.color }}><Dokkaebi motion="blaze" fire={60} width={150} maker="software" /><b style={{ background: MAKER.software.color }}>{MAKER.software.name}</b><p>{MAKER.software.line}</p></div>
          <p className="lead">달그락 대장간에서는 앱·웹도 같은 방식으로 만들어. 무엇을 만들지 정리하고, 화면을 설계하고, 네가 쓰는 AI 코딩 도구에 그대로 넘길 수 있게 준비해 줘.</p>
          <button className="btn btn-fire" type="button" onClick={() => { track("software_next"); void goJoin(null, "software"); }}>다음</button>
          <div className="note row">
            <div style={{ width: 76, flexShrink: 0 }}><Dokkaebi motion="idle" fire={50} width={76} /></div>
            <div>
              <div className="display" style={{ fontSize: 18 }}>근데 손을 대면?</div>
              <div className="small body">책상 위에 버튼 하나, 불빛 하나로 만들면 화면을 안 봐도 돼.</div>
            </div>
          </div>
          <div className="spacer" />
          <button className="btn btn-ghost" type="button" onClick={() => submitIdea(true)}>물건도 같이 만들어 보기 (쌍둥이 달그락)</button>
        </section>
      )}

      {screen === "unsafe" && (
        <section className="screen center">
          <Dokkaebi motion="fallen" fire={10} width={180} once />
          <h2>앗, 이건 만들지 않아.</h2>
          <p className="lead" style={{ textAlign: "center" }}>{analysis?.safety.note}</p>
          <p className="muted small" style={{ textAlign: "center" }}>다른 아이디어는 뭐든 좋아. 다시 들려줄래?</p>
          <button className="btn" type="button" onClick={() => go("intro")}>다른 걸로 해볼래</button>
        </section>
      )}

      {screen === "stoke" && (
        <section className="screen stoke2">
          <div className="s2-head">
            <div className="s2-title">네 아이디어에 장작을 넣어 불을 키워 보자</div>
            <div className="muted small s2-idea">“{idea.trim()}”</div>
            {analysis?.caution && <div className="s2-caution">{analysis.caution}</div>}
          </div>
          <div className="s2-stage">
            <div className="stage"><Dokkaebi key={gulp} motion={stokeMotion} fire={fire} maker={maker ?? "hardware"} reacts={reacts} once={stokeMotion === "fallen"} /></div>
            <div className="s2-fire" aria-label={`도깨비불 ${fireLabel(fire)} ${Math.round(fire)}`}>
              <div className="s2-fire-dk"><Dokkaebi key={gulp} motion={stokeMotion} fire={fire} maker={maker ?? "hardware"} width={44} className={gulp ? "gulp" : ""} /></div>
              <div className="s2-fire-bar"><span>도깨비불 · {fireLabel(fire)}</span><div className="bar"><i style={{ width: `${fire}%` }} /></div></div>
            </div>
          </div>
          {qi < QUESTIONS.length ? (
            <div className="s2-q" key={qi}>
              <div className="s2-step">질문 {qi + 1} / {QUESTIONS.length} · 고를수록 불이 커져</div>
              <h2>{QUESTIONS[qi].q}</h2>
              <div className="s2-opts">
                {optionsFor(QUESTIONS[qi].cat).map((c) => (
                  <button key={c.id} type="button" className="s2-opt" onClick={() => { pick(c); setQi(qi + 1); }}>{c.label}</button>
                ))}
              </div>
              <button className="link" type="button" onClick={() => setQi(qi + 1)}>잘 모르겠어, 다음 질문</button>
            </div>
          ) : (
            <div className="s2-q">
              <h2>이런 물건이 될 거야!</h2>
              <p className="s2-spec">{compose(picked, find) || "아직 정한 게 없어. 처음부터 다시 골라 볼래?"}{words.map((w) => ` ${w}`).join("")}</p>
              {more.length > 0 && <>
                <div className="muted small">더 다듬고 싶으면 골라 (안 골라도 돼)</div>
                <div className="chips">{more.map((c) => <button key={c.id} type="button" className="chip" onClick={() => pick(c)}>{c.label}</button>)}</div>
              </>}
              <form className="words-in" onSubmit={(e) => { e.preventDefault(); addWords(); }}>
                <input aria-label="내 말로 더하기" value={draft} maxLength={80} placeholder="내 말로 더하기 (예: 밤엔 조용히)"
                  onChange={(e) => setDraft(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && e.nativeEvent.isComposing) e.preventDefault(); }} />
                <button type="submit" className="btn btn-fire" disabled={draft.trim().length < 2} onMouseDown={(e) => e.preventDefault()}>더하기</button>
              </form>
              <button className="link" type="button" onClick={() => { resetFire(); setQi(0); }}>처음부터 다시 고르기</button>
            </div>
          )}
          {error && <p className="error" role="alert">{error}</p>}
          <div className="spacer" />
          <button className="btn btn-fire lock" type="button" disabled={!picked.length || busy} onClick={lockFire}>{busy ? "물건 설계 담는 중…" : picked.length ? "이 물건으로 할래!" : "질문에 하나 이상 골라 줘"}</button>
        </section>
      )}

      {screen === "reveal" && result && (
        <Reveal result={result} picked={picked} find={find} idea={idea} maker={analysis?.kind ?? "hardware"} nickname={nickname} onShare={() => { setShareOpen(true); track("share_open"); }}
          onAgain={() => { resetFire(); go("stoke"); }} onMore={() => { setResult(null); go("stoke"); }} onJoin={(where) => void goJoin(result.fire.id, where)} />
      )}

      {screen === "forge" && (
        <ForgeSignup explain fire={result?.fire ?? null} forgeId={result?.forge?.id ?? null} refCode={ref} couponText={couponText} onRestart={() => { setIdea(""); setAnalysis(null); setTree(EMPTY_TREE); resetFire(); go("intro"); }} />
      )}

      {shareOpen && result && <ShareSheet fire={result.fire} onClose={() => setShareOpen(false)} />}
      {screen !== "opening" && screen !== "stoke" && <Mailbox screen={`find:${screen}`} />}
    </main>
  );
}

function Embers() {
  return (
    <div className="embers" aria-hidden>
      {[0, 1, 2, 3].map((i) => <i key={i} className="ember" style={{ ["--dx" as string]: `${Math.round(Math.random() * 80 - 40)}px`, animationDelay: `${i * 60}ms`, left: `calc(50% + ${Math.round(Math.random() * 30 - 15)}px)` }} />)}
    </div>
  );
}

function VibeGuide({ idea }: { idea: string }) {
  const [copied, setCopied] = useState(false);
  const prompt = VIBE_PROMPT(idea);
  return (
    <div className="note">
      <div className="display" style={{ fontSize: 18 }}>바이브코딩 3분 시작법</div>
      <ol className="steps">
        <li>쓰고 있는 AI(Claude 등)를 열어.</li>
        <li>아래 문장을 그대로 붙여넣어.</li>
        <li>첫 화면이 뜨면 절반은 온 거야. 막히면 에러를 그대로 붙여넣고 “쉽게 설명해줘”.</li>
      </ol>
      <pre className="prompt">{prompt}</pre>
      <button className="btn btn-ghost" type="button" onClick={async () => { try { await navigator.clipboard.writeText(prompt); setCopied(true); setTimeout(() => setCopied(false), 1500); } catch { /* 직접 선택해서 복사 */ } }}>{copied ? "복사했어!" : "시작 문장 복사"}</button>
    </div>
  );
}

/** 속성마다 실제로 달게 되는 부품. '빛 속성'이 무슨 말인지 모르는 사람에게는 이 한 줄이 설명의 전부다. */
const ATTR_PART: Record<string, string> = {
  light: "불빛을 내는 LED",
  sound: "소리를 내는 버저",
  move: "움직이는 모터",
  none: "폰으로 보내는 무선 부품"
};

/** 어느 달그락이 맡는지 먼저 말해 준다. 카드의 이름표만으로는 처음 보는 사람이 읽고 넘어간다. */
function MakerSay({ maker, card, nickname }: { maker: MakerKind; card: FireCard | null; nickname: string }) {
  const who = nickname.trim();
  const attr = card?.attr;
  return (
    <div className="maker-say">
      <p className="tiny muted">이 아이디어를 맡을 달그락이에요</p>
      <h2>{MAKER[maker].name}이<br />맡을 거예요.</h2>
      <p className="body">{MAKER[maker].line}</p>
      {maker === "design" && <p className="body hand">디자인이 들어가야 해서 {who ? `${who}님의` : "직접"} 손이 더 많이 필요해요!</p>}
      {attr && <p className="small muted">카드에 붙은 <b>{attr.label}</b>은 고른 반응이에요. {ATTR_PART[attr.kind] ?? "알맞은 부품"} 같은 걸 달게 되고, 무엇을 보고 알려 줄지는 ‘감지’에서 고른 센서가 정해요.</p>}
    </div>
  );
}

/** 가입하면 무엇을 받는지. 온보딩의 끝에서 "그래서 내 회로도는?"에 답하는 자리 */
function CircuitOffer({ onJoin, where, compact = false }: { onJoin: (where: string) => void; where: string; compact?: boolean }) {
  return (
    <div className={`circuit-offer${compact ? " compact" : ""}`}>
      {!compact && <>
        <b>이 아이디어의 조립 설명서는 가입하면 받아요</b>
        <ol>
          <li>방금 적은 아이디어가 내 첫 프로젝트로 들어가요.</li>
          <li>달그락들이 보드·센서·전원을 골라 3D 완성품 모습, 따라 할 조립 순서, 부품 목록과 어림 비용을 한 장에 만들어요.</li>
          <li>보고 마음에 들면 ‘이대로 만들게요’, 고치고 싶으면 ‘바꾸고 싶어요’를 골라요.</li>
        </ol>
      </>}
      <button className="btn btn-fire" type="button" onClick={() => onJoin(where)}>내 아이디어의 조립 설명서 받아 보기 →</button>
      {!compact && <span className="muted tiny">가입해요. 처음 쓰는 AI 비용은 달그락이 내요.</span>}
    </div>
  );
}

function Reveal({ result, idea, maker, nickname, onShare, onAgain, onMore, onJoin }: {
  maker: MakerKind; result: Result; picked: string[]; find: (id: string) => Chip | undefined; idea: string; nickname: string; onShare: () => void; onAgain: () => void; onMore: () => void; onJoin: (where: string) => void;
}) {
  const { fire, matches, unique, maturity, forge } = result;
  return (
    <section className="screen">
      <MakerSay maker={maker} card={fire.card} nickname={nickname} />
      {fire.card ? (
        <>
          <FireCardView name={fire.name} owner={fire.nickname} peak={fire.peak} card={fire.card} maker={maker} />
          <Roast head={fire.card.roast.head} body={fire.card.roast.body} maker={maker} />
        </>
      ) : (
        <div className="card">
          <Dokkaebi motion="blaze" fire={fire.peak} width={160} maker={maker} reacts={fireReacts(fire)} />
          <div className="display" style={{ fontSize: 26, textAlign: "center" }}>{fire.name}</div>
          <div className="muted small">최고 화력 <span className="display ink" style={{ fontSize: 20 }}>{fire.peak}</span> · {fireLabel(fire.peak)}</div>
        </div>
      )}
      <div className="note">
        <div className="tiny muted">받아 적은 설계 한 줄</div>
        <div className="sentence">“{idea.trim()}”{"\n"}{fire.sentence}</div>
      </div>
      {forge && <div className="forge-made"><span className="tiny muted">{forge.isNew ? "달그락 마을에 내 대장간이 생겼어요" : "내 대장간 선반에 불이 하나 더 생겼어요"}</span><b>{forge.line}</b></div>}

      <div className="made-like">
        <h2>이런 식으로 만들어져요</h2>
        <p className="small body">{matches.length ? "이 아이디어와 닮은 공개 프로젝트예요. 다른 사람들이 어떤 부품으로 만들었는지 볼 수 있어요." : "아직 닮은 공개 프로젝트를 찾지 못했어요. 처음부터 같이 설계해야 하는 아이디어예요."}</p>
        {matches.length > 0 && <>
          <span className="badge" style={{ alignSelf: "flex-start" }}>일치율 = 갈래별로 겹친 특징</span>
          <div className="rail" aria-label="닮은 공개 프로젝트 목록">
            {matches.map((p) => (
              <a className="proj" key={p.id} href={p.source_url} target="_blank" rel="noopener noreferrer">
                <div className="img">{p.image ? <img src={p.image.url} alt={`${p.title_ko} 작품 사진`} loading="lazy" /> : <span>사진은 원문에서 볼 수 있어요 ↗</span>}</div>
                <div className="meta">
                  <div style={{ flex: 1, minWidth: 0 }}>
                    <div className="proj-title">{p.title_ko}</div>
                    <div className="muted tiny" style={{ marginTop: 3 }}>닮은 점: {p.shared.slice(0, 3).join(" · ")}</div>
                  </div>
                  <div className="pct">{p.match}%</div>
                </div>
                {p.parts.length > 0 && <div className="proj-parts"><span className="tiny muted">쓴 부품</span>{p.parts.slice(0, 4).map((part) => <i key={part}>{part}</i>)}</div>}
                <div className="credit">{p.source}{p.author ? ` · ${p.author}` : ""}{p.license ? ` · ${p.license}` : " · 라이선스 표기 없음(링크만)"}</div>
              </a>
            ))}
          </div>
        </>}
        <div className="note">
          <div className="small" style={{ fontWeight: 700, color: "#B5591A" }}>내 아이디어에만 있는 것</div>
          <div className="body">{unique.length ? unique.join(", ") : "질문에 한 단계 더 답하면 여기에 이 아이디어만의 특징이 나타나요."}</div>
          <div className="muted tiny">→ 위의 프로젝트 어디에도 없는 부분이라 따로 설계해야 해요. 가입하면 달그락이 이 부분까지 넣어 설계해요.</div>
        </div>
      </div>

      <CircuitOffer onJoin={onJoin} where="reveal" />

      <details className="fold">
        <summary>지금 더 해 보면 좋은 것 · {maturity.label}</summary>
        <div className="fold-body">
          <div className="growth">
            <div className="growth-head">
              <div><div className="tiny muted">지금 이 아이디어는</div><div className="display" style={{ fontSize: 21 }}>{maturity.label}</div></div>
              <div className="growth-steps" aria-label={`4단계 중 ${maturity.level}단계`}>{[1, 2, 3, 4].map((n) => <i key={n} className={n <= maturity.level ? "on" : ""} />)}</div>
            </div>
            <div className="body">{maturity.summary}</div>
            <ol className="growth-next">
              {maturity.next.map((n) => (
                <li key={n.title}><b>{n.title}</b><span>{n.body}</span>{n.href && <a href={n.href} target="_blank" rel="noopener noreferrer">원문 열기 ↗</a>}</li>
              ))}
            </ol>
            {maturity.level <= 2 && <button className="btn btn-ghost" type="button" onClick={onMore}>고른 것 그대로, 더 답하러 가기</button>}
          </div>
        </div>
      </details>
      <div className="two">
        <button className="btn btn-ghost" type="button" onClick={onShare}>카드 저장·공유</button>
        <button className="btn btn-ghost" type="button" onClick={onAgain}>다시 해 보기</button>
      </div>
      <div className="next-bar"><span>가입하면 이 아이디어의 조립 설명서를 받아요</span><CircuitOffer onJoin={onJoin} where="bar" compact /></div>
    </section>
  );
}

function ShareSheet({ fire, onClose }: { fire: Fire; onClose: () => void }) {
  const [status, setStatus] = useState("");
  const link = typeof window === "undefined" ? "" : `${window.location.origin}/f/${fire.id}`;
  const text = `내 도깨비불은 “${fire.name}” (화력 ${fire.peak}). 너의 도깨비불은?`;
  async function share() {
    try {
      const blob = await (await fetch(`/f/${fire.id}/card.png`)).blob();
      const file = new File([blob], `dokkaebi-${fire.id}.png`, { type: "image/png" });
      if (navigator.canShare?.({ files: [file] })) {
        await navigator.share({ files: [file], text: `${text}\n${link}` });
        track("share_done", { method: "file" });
        return;
      }
      if (navigator.share) {
        await navigator.share({ title: "내 도깨비불", text, url: link });
        track("share_done", { method: "link" });
        return;
      }
      const a = document.createElement("a");
      a.href = URL.createObjectURL(blob);
      a.download = file.name;
      a.click();
      track("share_done", { method: "download" });
      setStatus("카드를 저장했어!");
    } catch { /* 공유 창을 닫은 경우 */ }
  }
  async function copy() {
    try { await navigator.clipboard.writeText(`${text}\n${link}`); setStatus("링크를 복사했어!"); track("share_done", { method: "copy" }); } catch { setStatus(link); }
  }
  return (
    <div className="overlay" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} role="dialog" aria-label="공유 카드">
      <div className="sheet">
        <img className="share-img" src={`/f/${fire.id}/card.png`} alt={`${fire.name} 공유 카드`} />
        <div className="two">
          <button className="btn" type="button" onClick={share}>저장·공유</button>
          <button className="btn btn-ghost" type="button" onClick={copy}>링크 복사</button>
        </div>
        {status && <div className="muted small" style={{ textAlign: "center" }}>{status}</div>}
        <button className="link" type="button" onClick={onClose}>닫기</button>
      </div>
    </div>
  );
}
