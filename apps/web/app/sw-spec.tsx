"use client";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import type { LocalProject } from "../lib/project-types";
import { isComplete } from "../lib/release";
import { DESIGN_MAX, SPEC_CARD, WAY_CARD, WAY_LABEL, WORDS_MAX, specOf, specState, type SwWay } from "../lib/sw-brief";
import { IconClose, IconDetail } from "./icons";

// 앱 맡기기와 명세서. 고르는 칸은 작업 카드(AskCard)와 명세서 창이 함께 쓰고, 명세서 창은 하나뿐이다:
// 대화의 한 줄, SW 채팅, 앱 카드, 코드 화면 어디서 열어도 같은 창이 열린다(SpecHost는 프로젝트 화면에 한 번만 둔다).

export type SwAct = { action: "sw_way"; way: SwWay; words: string; design: string } | { action: "sw_ok"; seen?: string } | { action: "sw_fix"; text: string };
/** 저장하지 못했으면 까닭. 됐으면 null */
export type SwSend = (body: SwAct) => Promise<string | null>;

const OPEN = "dalgeurak:spec";
export const openSpec = () => window.dispatchEvent(new CustomEvent(OPEN));

/** 명세서를 여는 단추. 읽을 명세서가 없으면 보이지 않는다 */
export function SpecButton({ project, className = "spec-open" }: { project: LocalProject; className?: string }) {
  if (!specOf(project)) return null;
  const wait = specState(project) === "confirm" && !isComplete(project);
  return <button type="button" className={className} data-spec-open onClick={openSpec}><IconDetail size={16} />명세서{wait && <em>확인</em>}</button>;
}

/** 갈래 고르기: '내 요청대로'를 고르면 바라는 것을 적는 칸이 열린다 */
export function WayForm({ project, busy, onSend, onDone }: { project: LocalProject; busy: boolean; onSend: SwSend; onDone?: () => void }) {
  const brief = project.swBrief;
  const [way, setWay] = useState<SwWay | null>(brief?.way ?? null), [words, setWords] = useState(brief?.words ?? ""), [design, setDesign] = useState(brief?.design ?? "");
  const [sending, setSending] = useState(false), [error, setError] = useState("");
  const ready = way === "auto" || (way === "mine" && !!(words.trim() || design.trim()));
  const send = async () => { if (!way || !ready || sending) return; setSending(true); setError(""); const no = await onSend({ action: "sw_way", way, words: way === "mine" ? words : "", design: way === "mine" ? design : "" }); setSending(false); if (no) setError(no); else onDone?.(); };
  return <form className="sw-way" onSubmit={(e) => { e.preventDefault(); void send(); }}>
    <div className="sw-ways" role="radiogroup" aria-label="앱 맡기기">{(["mine", "auto"] as const).map((w) => <button key={w} type="button" role="radio" aria-checked={way === w} className={way === w ? "on" : ""} onClick={() => setWay(w)}><b>{WAY_LABEL[w]}</b><span>{w === "mine" ? "명세서를 확인한 뒤 만들어요" : "바로 만들어요"}</span></button>)}</div>
    {way === "mine" && <>
      <label>바라는 것<textarea rows={4} value={words} maxLength={WORDS_MAX} placeholder="어디에 쓰는지, 꼭 있어야 할 것" onChange={(e) => setWords(e.target.value)} /></label>
      <label>디자인<textarea rows={2} value={design} maxLength={DESIGN_MAX} placeholder="색, 분위기, 참고할 앱" onChange={(e) => setDesign(e.target.value)} /></label>
    </>}
    {error && <p className="sw-error" role="alert">{error}</p>}
    <button className="sw-send" disabled={!ready || busy || sending}>{way === "mine" ? "보내기" : "정하기"}</button>
  </form>;
}

/** 작업 카드 속의 물음: 갈래 고르기, 명세서 확인 */
export function SwAsk({ project, cardId, busy, onSend }: { project: LocalProject; cardId: string; busy: boolean; onSend: SwSend }) {
  if (cardId === WAY_CARD) return <WayForm project={project} busy={busy} onSend={onSend} />;
  if (cardId === SPEC_CARD) return <button type="button" className="sw-send" data-spec-open onClick={openSpec}>명세서 읽기</button>;
  return null;
}

// ── 명세서 보이기 ───────────────────────────────────────────────────────────
// 서버가 쓴 SPEC.md에 나오는 모양만 그린다: 제목, 목록, 번호, 인용, 표, 굵은 글, 코드.

const inline = (text: string): ReactNode[] => text.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).filter(Boolean).map((t, i) => (t.startsWith("**") && t.length > 4 ? <b key={i}>{t.slice(2, -2)}</b> : t.startsWith("`") && t.length > 2 ? <code key={i}>{t.slice(1, -1)}</code> : t));
const cells = (line: string) => line.replace(/^\||\|$/g, "").split("|").map((c) => c.trim());
function SpecText({ text }: { text: string }) {
  const lines = text.split("\n"), out: ReactNode[] = [];
  for (let i = 0; i < lines.length;) {
    const take = (ok: (l: string) => boolean) => { const from = i; while (i < lines.length && ok(lines[i])) i++; return lines.slice(from, i); }, line = lines[i], key = i;
    if (!line.trim()) { i++; continue; }
    if (/^```/.test(line)) { i++; const code = take((l) => !/^```/.test(l)); i++; out.push(<pre key={key}>{code.join("\n")}</pre>); continue; }
    if (/^#{3,6} /.test(line)) { i++; out.push(<h4 key={key}>{inline(line.replace(/^#+ /, ""))}</h4>); continue; }
    if (/^>/.test(line)) { out.push(<blockquote key={key}>{take((l) => /^>/.test(l)).map((l) => l.replace(/^> ?/, "")).join("\n")}</blockquote>); continue; }
    if (/^\|/.test(line)) { const rows = take((l) => /^\|/.test(l)).filter((l) => !/^\|[\s:|-]+\|?$/.test(l)).map(cells); out.push(<div className="spec-table" key={key}><table><thead><tr>{rows[0]?.map((c, n) => <th key={n}>{inline(c)}</th>)}</tr></thead><tbody>{rows.slice(1).map((r, n) => <tr key={n}>{r.map((c, m) => <td key={m}>{inline(c)}</td>)}</tr>)}</tbody></table></div>); continue; }
    if (/^\s*([-*]|\d+\.) /.test(line)) { const ordered = /^\s*\d+\. /.test(line), items: string[] = []; for (const l of take((l) => /^\s*([-*]|\d+\.) /.test(l) || (/^\s{2,}\S/.test(l) && !!l.trim()))) { if (/^\s*([-*]|\d+\.) /.test(l)) items.push(l.replace(/^\s*([-*]|\d+\.) /, "")); else items[items.length - 1] += `\n${l.trim()}`; } const body = items.map((t, n) => <li key={n}>{inline(t)}</li>); out.push(ordered ? <ol key={key}>{body}</ol> : <ul key={key}>{body}</ul>); continue; }
    out.push(<p key={key}>{inline(take((l) => !!l.trim() && !/^(#{1,6} |>|\||```|\s*([-*]|\d+\.) )/.test(l)).join("\n") || lines[i++])}</p>);
  }
  return <>{out}</>;
}
/** 사용자가 읽을 구역. 나머지(핀 표, 기술, 데이터 형식)는 접어 둔다 */
const PLAIN = ["무엇을 만드나요", "사용자가 말한 것", "디자인", "AI가 정한 것", "기능", "완료 기준", "이번에 하지 않는 것"];
/** 명세서를 제목마다 나눈다. 인용한 말(>)과 코드 속의 제목은 제목이 아니다 */
export function specParts(content: string): { title: string; plain: Array<{ name: string; body: string }>; more: Array<{ name: string; body: string }> } {
  const parts: Array<{ name: string; body: string }> = [];
  let title = "", fence = false;
  for (const line of content.split("\n")) {
    if (/^```/.test(line)) fence = !fence;
    if (!fence && /^# /.test(line) && !title) title = line.slice(2).trim();
    else if (!fence && /^## /.test(line)) parts.push({ name: line.slice(3).trim(), body: "" });
    else if (parts.length) parts[parts.length - 1].body += `${line}\n`;
  }
  return { title, plain: PLAIN.flatMap((n) => parts.filter((p) => p.name === n)), more: parts.filter((p) => !PLAIN.includes(p.name)) };
}

export function SpecHost({ project, busy, onSend }: { project: LocalProject; busy: boolean; onSend: SwSend }) {
  const [open, setOpen] = useState(false);
  useEffect(() => { const show = () => setOpen(true); window.addEventListener(OPEN, show); return () => window.removeEventListener(OPEN, show); }, []);
  return open ? <SpecSheet project={project} busy={busy} onSend={onSend} onClose={() => setOpen(false)} /> : null;
}

function SpecSheet({ project, busy, onSend, onClose }: { project: LocalProject; busy: boolean; onSend: SwSend; onClose: () => void }) {
  const spec = specOf(project), state = specState(project), brief = project.swBrief, shut = isComplete(project);
  const [mode, setMode] = useState<"read" | "fix" | "way">("read"), [text, setText] = useState(""), [sending, setSending] = useState(false), [error, setError] = useState("");
  const parts = useMemo(() => (spec ? specParts(spec.content) : null), [spec?.content]), box = useRef<HTMLElement>(null);
  // 읽는 동안 새로 쓰였으면 처음부터 다시 읽게 맨 위로 올린다
  useEffect(() => { box.current?.querySelector(".spec-body")?.scrollTo(0, 0); }, [spec?.createdAt]);
  useEffect(() => { box.current?.focus(); const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); }; window.addEventListener("keydown", key); return () => window.removeEventListener("keydown", key); }, []); // eslint-disable-line react-hooks/exhaustive-deps
  const send = async (body: SwAct) => { if (sending) return; setSending(true); setError(""); const no = await onSend(body); setSending(false); if (no) { setError(no); return; } setText(""); setMode("read"); if (body.action === "sw_ok") onClose(); };
  const name = (n: string) => (n === "사용자가 말한 것" ? "내가 말한 것" : n);
  return <div className="modal-backdrop spec-layer" onClick={onClose}>
    <section ref={box} tabIndex={-1} className="spec-sheet" role="dialog" aria-modal="true" aria-label="명세서" onClick={(e) => e.stopPropagation()}>
      <header><div><h2>명세서</h2>{parts?.title && <small>{parts.title}</small>}</div><button type="button" aria-label="명세서 닫기" onClick={onClose}><IconClose /></button></header>
      {!shut && <div className="spec-way"><span>앱 맡기기</span><b>{brief ? WAY_LABEL[brief.way] : "정하지 않음"}</b><button type="button" aria-expanded={mode === "way"} onClick={() => setMode(mode === "way" ? "read" : "way")}>{mode === "way" ? "닫기" : "바꾸기"}</button></div>}
      <div className="spec-body">
        {mode === "way" ? <WayForm project={project} busy={busy} onSend={onSend} onDone={() => setMode("read")} /> : parts ? <>
          {state === "redo" && <p className="spec-note" role="status">고친 명세서를 준비하고 있어요</p>}
          {parts.plain.map((p) => <section key={p.name}><h3>{name(p.name)}</h3><SpecText text={p.body} /></section>)}
          {parts.more.length > 0 && <details><summary>기술 내용</summary>{parts.more.map((p) => <section key={p.name}><h3>{p.name}</h3><SpecText text={p.body} /></section>)}</details>}
        </> : <p className="spec-note">아직 명세서가 없어요</p>}
      </div>
      {mode !== "way" && parts && !shut && <footer>
        {error && <p className="sw-error" role="alert">{error}</p>}
        {mode === "fix" ? <form onSubmit={(e) => { e.preventDefault(); void send({ action: "sw_fix", text }); }}>
          <textarea autoFocus rows={3} value={text} maxLength={WORDS_MAX} aria-label="고칠 것" placeholder="고칠 것" onChange={(e) => setText(e.target.value)} />
          <button type="button" onClick={() => setMode("read")}>취소</button><button className="sw-send" disabled={!text.trim() || busy || sending}>보내기</button>
        </form> : <><button type="button" onClick={() => setMode("fix")}>고침 말하기</button>{state === "confirm" && <button type="button" className="sw-send" disabled={busy || sending} onClick={() => void send({ action: "sw_ok", seen: brief?.specAt })}>확인</button>}</>}
      </footer>}
    </section>
  </div>;
}
