"use client";

import { useEffect, useRef } from "react";
import type { StepTalk } from "../../lib/build-guide/step-talk";
import type { LiveStep } from "../../lib/turn-progress";
import MessageText from "../message-text";
import { IconCall, IconCamera, IconSend } from "./icons";
import s from "./build-guide.module.css";

export type LiveTalk = { /** 답하는 중인 물음 */ id: string; text: string; /** 지금 도는 일(온 그대로). 없으면 빈 글 */ step?: string; /** 이번 답에서 한 일 */ steps?: LiveStep[]; /** 사람이 허락해야 넘어간다 */ hold?: "app" | "web" | null };

/** 이 단계에서 물은 것과 대장의 답. 마지막 것만 펼치고 앞의 것은 접는다 */
export function TalkList({ talks, live, waitingId, onTalk }: { talks: StepTalk[]; live?: LiveTalk | null; /** 앞의 답이 끝나기를 기다리는 물음 */ waitingId?: string | null; onTalk?: () => void }) {
  const last = talks.at(-1), before = talks.slice(0, -1);
  // 물어 놓고 기다리던 답이 오면 그 자리가 보이게 한다(붙어 있는 단추 줄 밑에 가리지 않게)
  const box = useRef<HTMLDivElement>(null), asked = useRef<string | null>(null), answered = !!last?.answer;
  useEffect(() => {
    if (!last) return;
    if (!answered) { if (asked.current !== last.id) box.current?.scrollIntoView({ block: "center" }); asked.current = last.id; }
    else if (asked.current === last.id) { asked.current = null; box.current?.scrollIntoView({ block: "center" }); }
  }, [last?.id, answered]); // eslint-disable-line react-hooks/exhaustive-deps
  if (!last) return null;
  const streaming = live?.id === last.id ? live : null;
  return <div className={s.talks} data-talk="" ref={box}>
    {before.length > 0 && <details><summary>앞의 물음 {before.length}</summary>{before.map((t) => <div key={t.id} className={s.talk}><p className={s.talkAsk}>{t.question}</p>{t.answer && <div className={s.talkAnswer}><MessageText text={t.answer} /></div>}</div>)}</details>}
    <div className={s.talk} aria-live="polite">
      <p className={s.talkAsk}>{last.question}</p>
      {last.answer ? <div className={s.talkAnswer} data-answer=""><b>대장</b><MessageText text={last.answer} /></div>
        : <div className={s.talkAnswer} role="status">{streaming?.text ? <><b>대장</b><MessageText text={streaming.text} /></> : <p className={s.talkWait}><span className={s.talkDots} aria-hidden="true"><i /><i /><i /></span>{waitingId === last.id ? "앞의 답 다음에 보내요" : streaming ? "대장이 답하는 중" : "대장의 답을 기다려요"}{!streaming && onTalk && <button type="button" onClick={onTalk}>대화 보기</button>}</p>}</div>}
    </div>
  </div>;
}

/** 물어보기 칸: 글이나 사진. 문제의 종류를 고르지 않고 바로 보낸다 */
export function AskRow({ text, photo, busy, placeholder = "대장에게 물어보기", onText, onPhoto, onSend, onCall }: { /** 실시간 대화를 켠다 */ onCall?: () => void; text: string; photo: { name: string; dataUrl: string } | null; busy: boolean; placeholder?: string; onText: (value: string) => void; onPhoto: (file: File | null) => void; onSend: () => void }) {
  const empty = !text.trim() && !photo, box = useRef<HTMLTextAreaElement>(null);
  // 쓴 만큼만 자란다(세 줄까지)
  useEffect(() => { const el = box.current; if (!el) return; el.style.height = "auto"; if (el.value) el.style.height = `${Math.min(el.scrollHeight + 2, 96)}px`; else el.style.removeProperty("height"); }, [text]);
  return <form className={s.askRow} data-ask-row="" data-callable={!!onCall} onSubmit={(e) => { e.preventDefault(); if (!empty && !busy) onSend(); }}>
    <label className={s.photo} aria-label={photo ? "사진 바꾸기" : "사진"}>
      {photo ? <img src={photo.dataUrl} alt="보낼 사진" /> : <IconCamera size={20} />}
      <input type="file" accept="image/*" onChange={(e) => { onPhoto(e.target.files?.[0] ?? null); e.target.value = ""; }} />
    </label>
    <textarea ref={box} value={text} maxLength={600} rows={1} placeholder={placeholder} aria-label="물어보기" enterKeyHint="send"
      onChange={(e) => onText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); if (!empty && !busy) onSend(); } }} />
    {onCall && <button type="button" className={s.askCall} aria-label="실시간 대화" title="실시간 대화" onClick={onCall}><IconCall size={22} /></button>}
    <button type="submit" className={s.askSend} aria-label="보내기" disabled={empty || busy}><IconSend size={18} /></button>
  </form>;
}
