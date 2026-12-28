"use client";
import type { ReactNode } from "react";
import type { ChatMessage } from "../lib/project-types";
import { recordsLine } from "../lib/jo";
import MessageText from "./message-text";

// 조(대장 달그락의 조수 까치)의 한 줄. 사람이 입력칸에 쓴 말이 아닌 기록(체크리스트·단추로 넣은 값, 도구가 남긴 요약)은
// 대화에 말풍선으로 끼어들지 않고 여기에 접힌다. 펼치면 받아 적은 내용이 보인다. 설계 정리를 바꾼 기록이면 바뀐 것을 보러 가는 단추가 붙는다.

export function JoMark({ size = 20 }: { size?: number }) {
  return <img className="jo-mark" src="/characters/jo/side.webp" alt="" width={size} height={size} />;
}

export default function JoRecords({ records, changed, go, files }: {
  records: ChatMessage[]; /** 설계 정리를 바꾼 기록이 있는지 */ changed: boolean; /** 바뀐 것을 보러 가는 단추. 바로 뒤에 대장의 답이 있으면 그 답 아래에 두므로 비어 있다 */ go?: ReactNode; files: Parameters<typeof MessageText>[0]["files"];
}) {
  const time = (at: string) => new Date(at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" });
  return <div className="jo-row">
    <details className="jo-records">
      <summary><JoMark /><b>{changed ? "조가 설계 정리를 고쳤어요" : "조가 받아 적었어요"}</b><span>{recordsLine(records)}</span><time>{time(records[records.length - 1].createdAt)}</time></summary>
      <ul>{records.map((r) => <li key={r.id}><small>{r.role === "user" ? "내가 넣은 것" : "저장하며 남긴 기록"} · {time(r.createdAt)}</small><MessageText files={files} text={r.text} /></li>)}</ul>
    </details>
    {go}
  </div>;
}

/** 맡긴 일 하나가 끝난 한 줄. 펼치면 그 달그락이 한 말이 있다 */
export function BehindRow({ last, items, files, go }: { last: ChatMessage; items: ChatMessage[]; files: Parameters<typeof MessageText>[0]["files"]; go?: ReactNode }) {
  const said = items.filter((m) => !m.auto && m.text.trim());
  return <div className="jo-row behind-row">
    <details className="jo-records">
      <summary><i className={`team-dot is-working dot-${last.agent ?? "chief"}`} aria-hidden="true" /><b>{last.outcome}</b><span /><time>{new Date(last.createdAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}</time></summary>
      {last.cut && <p className="cut-note">{last.cut}</p>}
      <ul>{said.map((m) => <li key={m.id}><MessageText files={files} text={m.text} /></li>)}</ul>
    </details>
    {go}
  </div>;
}
