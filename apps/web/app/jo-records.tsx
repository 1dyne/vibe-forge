"use client";
import type { ChatMessage } from "../lib/project-types";
import type { DocChange } from "../lib/design-doc";
import { recordsLine } from "../lib/jo";
import MessageText from "./message-text";

// 조(대장 달그락의 조수 까치)의 한 줄. 사람이 입력칸에 쓴 말이 아닌 기록(체크리스트·단추로 넣은 값, 도구가 남긴 요약)은
// 대화에 말풍선으로 끼어들지 않고 여기에 접힌다. 펼치면 받아 적은 내용이 보인다. 설계 정리를 바꾼 기록이면 바뀐 구역으로 가는 칩이 붙는다.

export function JoMark({ size = 20 }: { size?: number }) {
  return <img className="jo-mark" src="/characters/jo/side.webp" alt="" width={size} height={size} />;
}

export default function JoRecords({ records, chips, onOpenDoc, files }: {
  records: ChatMessage[]; chips: DocChange[]; onOpenDoc: ((section?: string) => void) | null; files: Parameters<typeof MessageText>[0]["files"];
}) {
  const time = (at: string) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  return <div className="jo-row">
    <details className="jo-records">
      <summary><JoMark /><b>{chips.length ? "조가 설계 정리를 고쳤어요" : "조가 받아 적었어요"}</b><span>{recordsLine(records)}</span><time>{time(records[records.length - 1].createdAt)}</time></summary>
      <ul>{records.map((r) => <li key={r.id}><small>{r.role === "user" ? "내가 넣은 것" : "저장하며 남긴 기록"} · {time(r.createdAt)}</small><MessageText files={files} text={r.text} /></li>)}</ul>
    </details>
    {onOpenDoc && chips.length > 0 && <div className="doc-chips" role="group" aria-label="설계 정리에서 바뀐 곳"><span>바뀐 곳</span>{chips.map((c) => <button type="button" key={c.section} onClick={() => onOpenDoc(c.section)}>{c.label}</button>)}</div>}
  </div>;
}
