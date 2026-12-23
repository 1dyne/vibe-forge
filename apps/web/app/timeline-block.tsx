"use client";
import type { AgentId, LocalProject } from "../lib/project-types";
import { timeline } from "../lib/schedule";
import { agentName } from "../lib/workflow";

// 일정: 남은 일을 순서대로, 누가 움직여야 하는지와 끝날 것으로 보는 날.
// 날짜는 사람이 적은 도착·출력 예정일과 달그락이 카드에 적은 걸리는 날로만 센다. 모르면 '날짜 미정'.
const md = (date: string) => `${Number(date.slice(5, 7))}/${Number(date.slice(8, 10))}`;
const WHO = { me: "내 차례", dalgrak: "달그락", world: "기다림", done: "끝" } as const;

export default function TimelineBlock({ project, shortNames, onRoom }: { project: LocalProject; shortNames: boolean; onRoom: (room: AgentId) => void }) {
  const plan = timeline(project);
  const open = plan.rows.filter((r) => r.turn !== "done");
  if (!open.length) return null;
  return <section className="status-block tl-block" aria-label="일정">
    <h3>일정 <small>{plan.finish ? `적힌 일은 ${md(plan.finish)}쯤 끝나요` : plan.unknown ? `날짜 미정 ${plan.unknown}개` : ""}</small></h3>
    <ol className="tl-list">{open.map((row) => <li key={row.cardId} className={`tl-${row.who}${row.held ? " held" : ""}${row.late ? " late" : ""}`}>
      <button type="button" onClick={() => onRoom(row.owner)} title={`${agentName(row.owner, shortNames)}에게 가기`}>
        <span className={"agent-dot dot-" + row.owner} />
        <span><b>{row.title}</b><small>{row.held ? "앞 일이 끝나면 시작해요" : row.what}</small></span>
        <em>{row.late ? "예정일 지남" : row.end ? `~${md(row.end)}` : WHO[row.who]}</em>
      </button>
    </li>)}</ol>
  </section>;
}
