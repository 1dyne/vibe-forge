"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { AgentId, LocalProject } from "../lib/project-types";
import { CREW_STATE, crewMessages, openAsks, type CrewRoom } from "../lib/crew-rooms";
import { IconSend } from "./build-guide/icons";
import { IconCamera, IconClose } from "./icons";
import { shrinkPhoto } from "./photo-shrink";
import MessageText from "./message-text";
import { SpecButton } from "./sw-spec";

// 하위 달그락의 채팅. 프로젝트 아래의 줄(CrewRows)을 누르면 입력칸 위에 펼쳐진다(CrewChat).
// 새 창으로 대화를 덮지 않는다: 대장과의 대화와 입력칸은 그대로 있다. 이 채팅의 입력칸에 쓴 말은 대장을 거치지 않고 그 달그락에게 바로 간다(lib/crew-say.ts).

type Heard = { type: string; text?: string; id?: string };
type Photo = { name: string; dataUrl: string };
/** 아직 읽지 않은 말 아래에 적는 것 */
const READ = { now: "하던 일 도중에 읽어요", after: "하던 일을 마치면 읽어요", new: "" } as const;
type Face = (agent: AgentId, frame: "idle" | "thinking_1" | "thinking_2") => string;
export function CrewFace({ agent, working, src }: { agent: AgentId; working: boolean; src: Face }) {
  return <span className={`crew-face avatar-${agent}${working ? " is-working" : ""}`} aria-hidden="true">{working ? <><img className="thinking first" src={src(agent, "thinking_1")} alt="" /><img className="thinking second" src={src(agent, "thinking_2")} alt="" /></> : <img src={src(agent, "idle")} alt="" />}</span>;
}

export function CrewRows({ rooms, opened, onOpen, src, name }: { rooms: CrewRoom[]; opened: AgentId | null; onOpen: (agent: AgentId) => void; src: Face; name: (agent: AgentId) => string }) {
  if (!rooms.length) return null;
  return <ul className="crew-rows" aria-label="하위 달그락의 채팅">{rooms.map((r) => <li key={r.agent}><button type="button" className={`crew-row is-${r.state}`} data-crew={r.agent} aria-pressed={opened === r.agent} title={r.line ?? r.title} onClick={() => onOpen(r.agent)}>
    <CrewFace agent={r.agent} working={r.state === "working"} src={src} /><span><b>{name(r.agent)}</b><small>{r.title}</small></span><em>{CREW_STATE[r.state]}{r.more > 0 && <small>대기 {r.more}</small>}</em>
  </button></li>)}</ul>;
}

/** 돌고 있는 일이 지금까지 한 말과 하는 일을 이어 받는다. 턴을 멈추거나 바꾸지 않고 읽기만 한다 */
function useWatch(jobId: string | null, onEnd: () => void): { text: string; step: string; heard: string[] } {
  const [seen, setSeen] = useState<{ text: string; step: string; heard: string[] }>({ text: "", step: "", heard: [] }), end = useRef(onEnd); end.current = onEnd;
  useEffect(() => {
    setSeen({ text: "", step: "", heard: [] }); if (!jobId) return;
    const stop = new AbortController();
    void (async () => {
      let from = 0, text = "", step = ""; const heard: string[] = [];
      for (let misses = 0; !stop.signal.aborted;) {
        const r = await fetch(`/api/helper/jobs/${jobId}?from=${from}`, { cache: "no-store", signal: stop.signal }).catch(() => null);
        if (stop.signal.aborted) return;
        if (!r?.ok) { if (r?.status === 404 || ++misses > 5) return end.current(); await new Promise((done) => setTimeout(done, 1500)); continue; }
        misses = 0; const body = await r.json() as { events: Heard[]; next: number; finished: boolean }; from = body.next;
        for (const e of body.events) { if (e.type === "delta") text += e.text ?? ""; else if (e.type === "status") step = e.text ?? step; else if (e.type === "heard" && e.id) heard.push(e.id); else if (e.type === "done") text = e.text || text; }
        if (stop.signal.aborted) return; setSeen({ text, step, heard: [...heard] });
        if (body.finished || body.events.some((e) => e.type === "done" || e.type === "error")) return end.current();
      }
    })();
    return () => stop.abort();
  }, [jobId]);
  return seen;
}

export default function CrewChat({ project, room, onClose, onEnd, onProject, src, name, files }: { project: LocalProject; room: CrewRoom; onClose: () => void; onEnd: () => void; onProject: (project: LocalProject) => void; src: Face; name: string; files: Parameters<typeof MessageText>[0]["files"] }) {
  const messages = useMemo(() => crewMessages(project, room.agent), [project, room.agent]);
  const live = useWatch(room.state === "working" ? room.jobId : null, onEnd), box = useRef<HTMLDivElement>(null), stick = useRef(true);
  // 아래를 보고 있을 때만 따라 내려간다. 위로 올려 읽는 중이면 그대로 둔다
  useEffect(() => { stick.current = true; }, [room.agent]);
  useEffect(() => { const el = box.current; if (el && stick.current) el.scrollTop = el.scrollHeight; }, [messages.length, live.text, live.step, room.agent]);
  const asks = openAsks(project, room.agent), [text, setText] = useState(""), [photo, setPhoto] = useState<Photo | null>(null), [sending, setSending] = useState(false), [error, setError] = useState(""), [mine, setMine] = useState<{ id: string; jobId: string; read: keyof typeof READ }[]>([]);
  const field = useRef<HTMLTextAreaElement>(null), can = room.agent !== "chief", ready = !sending && (!!text.trim() || !!photo);
  useEffect(() => { const el = field.current; if (!el) return; el.style.height = "auto"; if (el.value) el.style.height = `${Math.min(el.scrollHeight + 2, 110)}px`; else el.style.removeProperty("height"); }, [text]);
  const send = async () => {
    if (!ready) return; setSending(true); setError("");
    const thumb = photo ? await shrinkPhoto(photo.dataUrl, 320, 0.6).catch(() => null) : null;
    const r = await fetch("/api/helper/say", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ projectId: project.id, agent: room.agent, text: text.trim(), ...(photo ? { image: photo, ...(thumb ? { thumb: { name: photo.name, dataUrl: thumb } } : {}) } : {}) }) }).catch(() => null);
    const body = await r?.json().catch(() => null) as { id: string; jobId: string; read: keyof typeof READ; project: LocalProject; error?: string } | null;
    setSending(false);
    // 보내지 못했으면 쓴 말을 그대로 둔다
    if (!r?.ok || !body?.project) { setError(body?.error ?? "보내지 못했어요. 연결을 확인해 주세요."); return; }
    stick.current = true; setMine((v) => [...v, { id: body.id, jobId: body.jobId, read: body.read }]); setText(""); setPhoto(null); onProject(body.project); field.current?.focus();
  };
  const pick = async (file?: File) => { if (!file) return; const url = URL.createObjectURL(file); try { setPhoto({ name: file.name || "사진.jpg", dataUrl: await shrinkPhoto(url, 1280, 0.82) }); } catch { setError("사진을 열지 못했어요."); } finally { URL.revokeObjectURL(url); } };
  /** 보낸 말을 아직 읽지 않았으면 언제 읽는지 */
  const wait = (id: string) => { const m = mine.find((x) => x.id === id); return m && m.jobId === room.jobId && room.state === "working" && !live.heard.includes(id) ? READ[m.read] : ""; };
  // 끝난 답이 기록에 들어왔으면 흘러온 말을 한 번 더 그리지 않는다
  const landed = messages.some((m) => m.behind === room.jobId && !!m.outcome);
  const time = (at: string) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  const bubble = (key: string, who: string, body: ReactNode, more = "") => <article key={key} className={`crew-said ${more}`}><small>{who}</small>{body}</article>;
  return <section className="crew-chat" aria-label={`${name}의 채팅`} data-crew-chat={room.agent}>
    <header><CrewFace agent={room.agent} working={room.state === "working"} src={src} /><div><b>{name}</b><small>{CREW_STATE[room.state]} · {room.title}</small></div>{room.agent === "sw" && <SpecButton project={project} />}<button type="button" aria-label={`${name}의 채팅 닫기`} onClick={onClose}><IconClose /></button></header>
    <div className="crew-log" ref={box} tabIndex={0} onScroll={(e) => { const el = e.currentTarget; stick.current = el.scrollHeight - el.scrollTop - el.clientHeight < 40; }}>
      {messages.map((m) => m.direct && m.role === "user" ? bubble(m.id, `나 · ${time(m.createdAt)}`, <>{m.attachments?.map((a, i) => <img key={i} className="crew-photo" src={a.dataUrl} alt={a.name} />)}<MessageText files={files} text={m.text} />{wait(m.id) && <small role="status">{wait(m.id)}</small>}</>, "is-mine") : m.role === "user" ? bubble(m.id, `대장 달그락의 전달 · ${time(m.createdAt)}`, <details><summary>{m.cardTitle ?? "맡긴 일"}</summary><MessageText files={files} text={m.text} /></details>, "is-order") : bubble(m.id, time(m.createdAt), <><MessageText files={files} text={m.text} />{m.cut && <p className="cut-note">{m.cut}</p>}</>))}
      {room.state === "queued" && <p className="crew-step">앞의 일이 끝나면 시작해요.</p>}
      {room.state === "working" && !landed && <>{live.text && bubble("live", "지금", <MessageText files={files} text={live.text} />)}<p className="crew-step" role="status">{live.step || room.line || "일하고 있어요"}<span className="loading-dots">…</span></p></>}
      {asks.map((a) => bubble(`ask:${a.id}`, `질문 · ${a.title}`, <MessageText files={files} text={a.ask} />, "is-ask"))}
    </div>
    {error && <p className="crew-error" role="alert">{error}</p>}
    {can && <form className="crew-write" onSubmit={(e) => { e.preventDefault(); void send(); }}>
      <label aria-label={photo ? "사진 바꾸기" : "사진"}>{photo ? <img src={photo.dataUrl} alt="보낼 사진" /> : <IconCamera size={19} />}<input type="file" accept="image/*" onChange={(e) => { void pick(e.target.files?.[0]); e.target.value = ""; }} /></label>
      <textarea ref={field} value={text} rows={1} maxLength={4000} placeholder={asks.length ? "답하기" : `${name}에게 말하기`} aria-label={`${name}에게 말하기`} enterKeyHint="send" onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); void send(); } }} />
      <button type="submit" aria-label="보내기" disabled={!ready}><IconSend size={18} /></button>
    </form>}
  </section>;
}
