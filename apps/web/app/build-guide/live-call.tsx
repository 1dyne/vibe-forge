"use client";

import { useContext, useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Camera, sharpness, Snap, wantsLook, shotCommand, wholeAnswer, type CameraView, type Shot, type SnapView } from "../../lib/live-talk";
import { isTalkOf, type StepTalk } from "../../lib/build-guide/step-talk";
import { elapsedText } from "../../lib/turn-progress";
import { checkLine } from "../../lib/voice-talk";
import MessageText from "../message-text";
import { useVoice } from "../use-voice";
import { shrink, type AskInput } from "./current-step";
import { IconCall, IconCallOff, IconCamera, IconCheck, IconFlip, IconGrow, IconHangUp, IconMic, IconMicOff, IconRedo, IconSend, IconShrink } from "./icons";
import type { LiveTalk } from "./step-talk";
import TalkLink from "./talk-link";
import s from "./live-call.module.css";

// 만들기 화면의 실시간 대화. 통화처럼 보이지만 속은 차례로 주고받는 음성과, 사람이 보여 줄 때의 정지 화면 한 장이다.
// 묻고 답받는 길은 단계의 물어보기와 같다(onAsk). 영상은 이 화면에만 있고 어디에도 보내지 않는다.

const KNOWN = "forge-live-call-known";
const known = () => { try { return !!localStorage.getItem(KNOWN); } catch { return false; } };
const CAMERA_LINE = { off: "카메라 꺼짐", asking: "카메라 허락을 기다려요", denied: "카메라 허용 필요 · 주소창의 자물쇠에서 켜 주세요.", none: "카메라를 찾지 못했어요", busy: "카메라를 열지 못했어요", on: "" } as const;
const LONG_SIDE = 1280, FRAMES = 5;

/** 이어진 다섯 장 가운데 가장 또렷한 한 장. 모두 이 기기 안에서 견준다 */
async function grabFrom(video: HTMLVideoElement | null): Promise<Shot | null> {
  if (video?.paused) await video.play().catch(() => {});
  if (!video?.videoWidth) return null;
  const w = video.videoWidth, h = video.videoHeight, scale = Math.min(1, LONG_SIDE / Math.max(w, h));
  const probe = document.createElement("canvas"); probe.width = 240; probe.height = 240;
  const look = probe.getContext("2d", { willReadFrequently: true }), side = Math.min(w, h) / 2;
  const best = document.createElement("canvas"); best.width = Math.round(w * scale); best.height = Math.round(h * scale);
  const keep = best.getContext("2d"); if (!look || !keep) return null;
  let top = -1;
  for (let i = 0; i < FRAMES; i++) {
    if (i) await new Promise((r) => setTimeout(r, 90));
    look.drawImage(video, (w - side) / 2, (h - side) / 2, side, side, 0, 0, 240, 240);
    const score = sharpness(look.getImageData(0, 0, 240, 240).data, 240, 240);
    if (score > top) { top = score; keep.drawImage(video, 0, 0, best.width, best.height); }
  }
  return { name: "보여 준 사진.jpg", dataUrl: best.toDataURL("image/jpeg", 0.85) };
}

type Line = { text: string; photo?: Shot };
type Turn = { id: string; line: Line; at: number; seen: boolean; text: string; endedAt: number; held: string | null };

export default function LiveCall({ step, talks, live, waitingId, onAsk, onClose }: { step: { id: string; title: string; action: string }; talks: StepTalk[]; live?: LiveTalk | null; waitingId?: string | null; onAsk: (input: AskInput) => Promise<string | false>; onClose: () => void }) {
  const link = useContext(TalkLink);
  const [on, setOn] = useState(false), [small, setSmall] = useState(false), [began, setBegan] = useState(0), [now, setNow] = useState(0);
  const [camera, setCamera] = useState<CameraView<MediaStream>>({ state: "off", facing: "environment", stream: null });
  const [snap, setSnap] = useState<SnapView>({ state: "idle", n: 0, shot: null, question: "" });
  /** 카메라가 꺼진 채로 봐 달라고 했다: 어떻게 보여 줄지 고른다 */
  const [need, setNeed] = useState<string | null>(null);
  const [typed, setTyped] = useState(""), [asked, setAsked] = useState<Array<{ id: string; photo?: Shot }>>([]);
  const [turn, setTurn] = useState<Turn | null>(null), [failed, setFailed] = useState<{ why: string; line: Line } | null>(null);
  const [sending, setSending] = useState(false), [next, setNext] = useState("");
  const line = useRef<Line | null>(null), busy = useRef(false), cam = useRef<Camera<MediaStream> | null>(null), shooter = useRef<Snap | null>(null);
  const video = useRef<HTMLVideoElement>(null), log = useRef<HTMLDivElement>(null), stepId = useRef(step.id); stepId.current = step.id;

  const heard = (said: string) => {
    const shot = shooter.current!;
    if (shot.active) {
      const command = shotCommand(said);
      if (command === "retake") shot.retake(); else if (command === "send" && shot.view.state === "show") shot.send(); else if (command === "cancel") shot.cancel(); else shot.add(said);
    } else if (wantsLook(said)) show(said);
    else push({ text: said });
  };
  const voice = useVoice({ heard, draft: () => {} }, { call: true }), { view } = voice;
  const talkingNow = useRef(false); talkingNow.current = !!view.heard;

  // 켜고 끄기: 카메라는 사람이 켤 때만, 화면을 떠나면 그 자리에서 놓는다
  useEffect(() => {
    const get = navigator.mediaDevices?.getUserMedia ? (want: MediaStreamConstraints) => navigator.mediaDevices.getUserMedia(want) : null;
    const eye = new Camera<MediaStream>(get, setCamera); cam.current = eye;
    shooter.current = new Snap({ say: (lines, begin) => voice.talk.current?.beat(lines, begin), grab: () => grabFrom(video.current), talking: () => talkingNow.current, onView: setSnap, onSend: (text, photo) => pushRef.current({ text, photo }), onFail: (text) => { setNeed(text); voice.talk.current?.tell("사진을 찍지 못했어요. 다시 보여 주세요."); } });
    // 다른 앱으로 간 사이에는 카메라를 끈다. 돌아오면 켜 두었던 것만 다시 켠다
    let back = false;
    const away = () => { if (document.hidden) { back = eye.view.state === "on"; if (back) { shooter.current?.cancel(); eye.close(); } } else if (back) { back = false; void eye.open(); } };
    const leave = () => { voice.talk.current?.stop(); eye.close(); };
    document.addEventListener("visibilitychange", away); window.addEventListener("pagehide", leave);
    return () => { document.removeEventListener("visibilitychange", away); window.removeEventListener("pagehide", leave); shooter.current?.cancel(); eye.close(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const begin = () => {
    try { localStorage.setItem(KNOWN, "1"); } catch { /* 저장이 막힌 창 */ }
    voice.wake(); voice.talk.current?.start("talk"); void cam.current?.open();
    setOn(true); setBegan(Date.now()); setNow(Date.now());
  };
  // 두 번째부터는 누르면 바로 이어진다
  useEffect(() => { if (known()) begin(); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  // "통화 끝"이라고 말해도 끝난다
  useEffect(() => { if (on && view.mode === "off") onClose(); }, [on, view.mode]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { const el = video.current; if (el && el.srcObject !== camera.stream) el.srcObject = camera.stream; if (el && camera.stream) void el.play().catch(() => {}); }, [camera.stream, small, snap.state, view.state]); // view.state: 아이폰은 말하는 동안 영상을 멈춰 두므로 말이 끝나면 다시 튼다
  useEffect(() => { if (!on) return; const timer = setInterval(() => setNow(Date.now()), 1000); return () => clearInterval(timer); }, [on]);

  // ── 묻기: 한 번에 하나. 앞의 답이 끝나기 전에 한 말은 모아서 다음에 보낸다(사진은 마지막 한 장) ──
  const fail = (why: string, said: Line) => { setTurn(null); setFailed({ why, line: said }); voice.talk.current?.failTurn(`${/[.!?]$/.test(why) ? why : `${why}.`}`); };
  const pump = async () => {
    const said = line.current; if (!said || busy.current || turnRef.current) return;
    line.current = null; setNext(""); setFailed(null);
    if (link.path === "own") { fail("대장이 쉬는 중이에요. AI 연결을 확인해 주세요.", said); return; }
    busy.current = true; setSending(true);
    const id = await onAsk({ stepId: stepId.current, live: true, ...(said.text ? { text: said.text.slice(0, 600) } : {}), ...(said.photo ? { photo: said.photo } : {}) }).catch(() => false as const);
    busy.current = false; setSending(false);
    if (!id) { fail("보내지 못했어요. 다시 보내 주세요.", said); return; }
    setAsked((list) => [...list, { id, photo: said.photo }]);
    voice.talk.current?.feed(id, "", "");
    const made = { id, line: said, at: Date.now(), seen: false, text: "", endedAt: 0, held: null }; turnRef.current = made; setTurn(made);
  };
  const push = (said: Line) => {
    setNeed(null);
    const before = line.current; line.current = { text: [before?.text, said.text].filter(Boolean).join(" "), photo: said.photo ?? before?.photo }; setNext(line.current.text || "사진");
    void pump();
  };
  const pushRef = useRef(push); pushRef.current = push;
  const turnRef = useRef<Turn | null>(null); turnRef.current = turn;
  const show = (question = "") => { setSmall(false); setNeed(null); if (cam.current?.view.state === "on") shooter.current?.start(question); else { setNeed(question); voice.talk.current?.tell("카메라가 꺼져 있어요. 켜거나 사진을 골라 주세요."); } };

  // ── 답: 단계의 물어보기로 흘러오는 것을 그대로 읽는다 ──
  useEffect(() => {
    if (!turn) return;
    const mouth = voice.talk.current, mine = live?.id === turn.id ? live : null, kept = talks.find((t) => t.id === turn.id)?.answer;
    if (mine) {
      if (!turn.seen && turn.line.photo) mouth?.tell("사진 받았어요. 확인하고 있어요.");
      mouth?.feed(turn.id, mine.text, mine.step ?? "");
      const held = mine.hold ?? null;
      if (held && held !== turn.held) mouth?.tell(held === "app" ? "컴퓨터의 연결 앱 창에서 확인해 주세요." : "화면에서 허락해 주세요.");
      if (!turn.seen || turn.text !== mine.text || turn.held !== held || turn.endedAt) setTurn({ ...turn, seen: true, text: mine.text, held, endedAt: 0 });
      return;
    }
    const broke = link.failed && isTalkOf(turn, link.failed.text) ? link.failed : null;
    if (broke?.again) { if (turn.held !== "line") { mouth?.tell("자리가 나면 곧 다시 보내요."); setTurn({ ...turn, held: "line", seen: false }); } return; }
    if (broke) { fail(broke.line, turn.line); return; }
    const whole = wholeAnswer(turn.text, kept);
    if (whole && (turn.seen || kept)) { mouth?.finishTurn(turn.id, whole); setTurn(null); return; }
    // 답 없이 끝났다: 기록이 조금 늦게 올 수 있어 잠깐 기다린다. 아예 시작하지 못했으면 더 기다려 본다
    if (waitingId === turn.id || turn.held === "line") return;
    const timer = setTimeout(() => fail(turn.seen ? "답을 받지 못했어요. 다시 보내 주세요." : "대장에게 닿지 않았어요. AI 연결을 확인해 주세요.", turn.line), turn.seen ? 4000 : 40_000);
    return () => clearTimeout(timer);
  }, [turn, live, talks, waitingId, link.failed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!turn) void pump(); }, [turn]); // eslint-disable-line react-hooks/exhaustive-deps

  // 새 물음과 흘러오는 답이 보이게
  const mineTalks = talks.filter((t) => asked.some((a) => a.id === t.id));
  useEffect(() => { const el = log.current; if (el) el.scrollTop = el.scrollHeight; }, [mineTalks.length, turn?.text, view.heard, failed]);
  const root = useRef<HTMLDivElement>(null); useEffect(() => { root.current?.focus(); }, []);

  const checking = on && (sending || !!turn && view.state !== "speak" || view.state === "wait" || view.state === "away");
  const state = snap.state === "count" ? "count" : view.state === "speak" ? "speak" : checking ? "check" : view.muted ? "muted" : "listen";
  const word = { count: "가만히", speak: "말하는 중", check: "확인 중", muted: "마이크 꺼짐", listen: "듣는 중" }[state];
  const doing = turn && !turn.text ? (live?.id === turn.id && live.step ? checkLine(live.step) : "확인하고 있어요.") : turn && live?.id === turn.id && live.step ? checkLine(live.step) : null;
  const write = () => { const said = typed.trim(); if (!said) return; setTyped(""); heard(said); };
  const pick = (file: File | null) => { const question = need ?? ""; if (file) void shrink(file).then((photo) => push({ text: question, photo }), () => voice.talk.current?.tell("사진을 읽지 못했어요.")); };
  const end = () => { voice.talk.current?.stop(); cam.current?.close(); onClose(); };
  const cameraOn = camera.state === "on";

  if (typeof document === "undefined") return null;
  if (!on) return known() ? null : createPortal(<div className={s.lobby} role="dialog" aria-modal="true" aria-label="실시간 대화" ref={root} tabIndex={-1}>
    <div className={s.lobbyCard}>
      <img src="/characters/idle.png" alt="" width={120} height={120} />
      <h2>실시간 대화</h2>
      <p>손을 쓰면서 말로 묻고, 카메라로 보여 줘요.</p>
      <ul>
        <li><IconMic size={18} />말소리는 브라우저 회사의 서버에서 글로 바뀌어요.</li>
        <li><IconCamera size={18} />영상은 보내지 않아요. 보여 줄 때 찍은 한 장만 대장에게 가요.</li>
      </ul>
      <div><button type="button" onClick={onClose}>닫기</button><button type="button" className={s.start} onClick={begin}><IconCall size={20} />시작</button></div>
    </div>
  </div>, document.body);

  return createPortal(<div className={s.call} data-live-call={state} data-small={small} data-camera={camera.state} role="dialog" aria-modal={!small} aria-label="실시간 대화" ref={root} tabIndex={-1} onKeyDown={(e) => { if (e.key === "Escape") setSmall(true); }}>
    <header className={s.top}>
      <button type="button" className={s.stepBtn} onClick={() => setSmall(true)} aria-label={`단계 보기: ${step.title}`}><span><b>{step.title}</b><small>{step.action}</small></span><IconShrink size={20} /></button>
      <time>{elapsedText(now - began)}</time>
    </header>
    <div className={s.stage}>
      <section className={s.tile} data-who="dalgrak" data-state={state} aria-label="달그락">
        <span className={s.face} aria-hidden="true">{state === "check" ? <><img className={s.first} src="/characters/thinking_1.png" alt="" /><img className={s.second} src="/characters/thinking_2.png" alt="" /></> : <img src="/characters/idle.png" alt="" />}</span>
        <div className={s.state}><b role="status">{word}</b>{(state === "check" || state === "speak" && !!turn && !turn.text) && doing && <span data-doing="">{doing}</span>}{state === "listen" && view.heard && <span data-heard="">{view.heard}</span>}</div>
        <span className={s.name}>달그락</span>
        {view.state === "speak" && snap.state === "idle" && <button type="button" className={s.hush} onClick={() => voice.talk.current?.interrupt()}>그만 듣기</button>}
      </section>
      <section className={s.tile} data-who="me" aria-label="내 카메라">
        <video ref={video} muted playsInline autoPlay data-facing={camera.facing} hidden={!cameraOn} />
        {!cameraOn && <div className={s.noCamera}><IconCallOff size={28} /><p role={camera.state === "denied" ? "alert" : undefined}>{CAMERA_LINE[camera.state]}</p></div>}
        {snap.state === "count" && <div className={s.count} role="alert"><b>{snap.n}</b><span>가만히 있어 주세요</span></div>}
        {snap.state === "grab" && <div className={s.flash} />}
        {snap.state === "show" && snap.shot && <div className={s.shot}><img src={snap.shot.dataUrl} alt="찍은 사진" />
          {snap.question && <p>{snap.question}</p>}
          <div><button type="button" onClick={() => shooter.current?.cancel()}>취소</button><button type="button" onClick={() => shooter.current?.retake()}><IconRedo size={18} />다시 찍기</button><button type="button" className={s.start} onClick={() => shooter.current?.send()}><IconSend size={18} />보내기</button></div></div>}
        {snap.state !== "show" && <span className={s.name}>나</span>}
        {cameraOn && snap.state === "idle" && <button type="button" className={s.flip} aria-label="카메라 앞뒤 바꾸기" onClick={() => void cam.current?.flip()}><IconFlip size={20} /></button>}
      </section>
    </div>
    <div className={s.log} ref={log} aria-live="polite">
      {view.error && <p className={s.notice} role="alert">{view.error} 아래에 글로 물어도 돼요.</p>}
      {!mineTalks.length && !view.error && need === null && !failed && <p className={s.hint}>말로 물어보세요. 눈으로 봐야 하면 “이거 봐 줘”라고 해요.</p>}
      {mineTalks.map((t) => { const photo = asked.find((a) => a.id === t.id)?.photo, text = t.answer ?? (live?.id === t.id ? live.text : turn?.id === t.id ? turn.text : "");
        return <div key={t.id} className={s.talk}><p className={s.mine}>{photo && <img src={photo.dataUrl} alt="보낸 사진" />}<span>{t.question}</span></p>{text && <div className={s.answer} data-answer=""><MessageText text={text} /></div>}
          {turn?.id === t.id && (live?.steps?.length ?? 0) > 0 && <ul className={s.steps}>{live!.steps!.slice(-3).map((x) => <li key={x.key} data-state={x.state}>{x.state === "ok" ? <IconCheck size={13} /> : <i />}{x.label}</li>)}</ul>}</div>; })}
      {next && turn && <p className={s.mine} data-next=""><span>{next}</span><small>다음에 물어볼게요</small></p>}
      {failed && <p className={s.notice} role="alert">{failed.why}<button type="button" onClick={() => { const again = failed.line; setFailed(null); push(again); }}>다시 보내기</button></p>}
      {need !== null && <div className={s.need} role="group" aria-label="보여 주는 방법"><button type="button" onClick={() => { const question = need; void cam.current?.open().then((ok) => { if (ok) { setNeed(null); setTimeout(() => shooter.current?.start(question), 400); } }); }}>{cameraOn ? "다시 찍기" : "카메라 켜기"}</button><label>사진 고르기<input type="file" accept="image/*" onChange={(e) => { pick(e.target.files?.[0] ?? null); e.target.value = ""; }} /></label>{need ? <button type="button" onClick={() => push({ text: need })}>말만 보내기</button> : <button type="button" onClick={() => setNeed(null)}>닫기</button>}</div>}
    </div>
    {view.muted && <form className={s.write} onSubmit={(e) => { e.preventDefault(); write(); }}><input value={typed} maxLength={600} placeholder="글로 묻기" aria-label="글로 묻기" enterKeyHint="send" onChange={(e) => setTyped(e.target.value)} /><button type="submit" aria-label="보내기" disabled={!typed.trim()}><IconSend size={20} /></button></form>}
    <footer className={s.dock}>
      <button type="button" data-off={view.muted} aria-pressed={view.muted} aria-label={view.muted ? "마이크 켜기" : "마이크 끄기"} onClick={() => voice.talk.current?.mute()}><i>{view.muted ? <IconMicOff size={24} /> : <IconMic size={24} />}</i><span>마이크</span></button>
      <button type="button" data-off={!cameraOn} aria-pressed={!cameraOn} aria-label={cameraOn ? "카메라 끄기" : "카메라 켜기"} disabled={camera.state === "asking"} onClick={() => { if (cameraOn) { shooter.current?.cancel(); cam.current?.close(); } else void cam.current?.open(); }}><i>{cameraOn ? <IconCall size={24} /> : <IconCallOff size={24} />}</i><span>카메라</span></button>
      <button type="button" className={s.look} disabled={snap.state !== "idle"} onClick={() => show()}><i><IconCamera size={26} /></i><span>보여 주기</span></button>
      {small && <button type="button" className={s.grow} onClick={() => setSmall(false)} aria-label="대화 크게 보기"><i><IconGrow size={22} /></i></button>}
      <button type="button" className={s.end} onClick={end}><i><IconHangUp size={26} /></i><span>끝내기</span></button>
    </footer>
  </div>, document.body);
}
