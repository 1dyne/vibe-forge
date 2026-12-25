"use client";
import { useState } from "react";
import { choiceAnswer, replyChoices } from "../lib/reply-choices";

// 대장의 마지막 답에 선택지가 있으면 누르는 칩으로 보여 준다. 누르면 그 답이 대장에게 간다(번호를 타자로 치지 않는다).
// 묻는 것이 하나면 누르는 즉시, 여럿이면 다 고른 뒤 '보내기'.
export default function ReplyChoices({ text, disabled, onSend }: { text: string; disabled?: boolean; onSend: (answer: string) => void }) {
  const groups = replyChoices(text);
  const [picked, setPicked] = useState<Record<number, string>>({});
  if (!groups.length) return null;
  const single = groups.length === 1;
  const all = groups.every((_, i) => picked[i]);
  return <div className="reply-choices" aria-label="답 고르기">
    {groups.map((g, gi) => <div key={gi} className="reply-choice" role="group" aria-label={g.question}>
      {!single && <small>{g.question}</small>}
      <div className="chips">{g.options.map((o) => <button key={o} type="button" disabled={disabled} aria-pressed={picked[gi] === o} className={picked[gi] === o ? "is-picked" : ""} onClick={() => { if (single) onSend(o); else setPicked((p) => ({ ...p, [gi]: o })); }}>{o}</button>)}</div>
    </div>)}
    {!single && <button type="button" className="tab-primary" disabled={disabled || !all} onClick={() => onSend(choiceAnswer(groups, picked))}>보내기</button>}
  </div>;
}
