"use client";
import type { LocalProject } from "../lib/project-types";
import { PCB_WORDS, VILLAGE_DESIGNER_PATH, pcbHandoff } from "../lib/pcb-handoff";
import { IconDetail, IconPeople, IconUpload } from "./icons";

/** 기판(PCB·PCBA) 제안. 꺼낼 까닭이 있는 프로젝트에만 보인다 (lib/pcb-handoff.ts). 접어 두고, 막는 것은 없다 */
export default function PcbCard({ project, open = false }: { project: LocalProject; /** 펼친 채로 둔다 (완성한 뒤) */ open?: boolean }) {
  const h = pcbHandoff(project);
  if (!h.suggest) return null;
  const url = `/api/projects/${project.id}/pcb`;
  return <details className="tab-card pcb-card" open={open} aria-label={PCB_WORDS.title} data-pcb-card>
    <summary><b>{PCB_WORDS.title}</b><small>{h.reasons[0]!.text}</small></summary>
    {h.reasons.length > 1 && <ul className="pcb-why" aria-label="제안 까닭">{h.reasons.slice(1).map((r) => <li key={r.id}>{r.text}</li>)}</ul>}
    <dl>{PCB_WORDS.what.map((w) => <div key={w.name}><dt>{w.name}</dt><dd>{w.text}</dd></div>)}
      <div><dt>순서</dt><dd>{PCB_WORDS.first}</dd></div>
      <div><dt>기간</dt><dd>{PCB_WORDS.time}</dd></div>
      {PCB_WORDS.next.map((n) => <div key={n.name}><dt>{n.name}</dt><dd>{n.text}</dd></div>)}
    </dl>
    <p className="pcb-limit">{PCB_WORDS.limit}</p>
    {h.ready ? <div className="tab-row"><a href={`${url}?view=brief`} target="_blank" rel="noopener"><IconDetail /> 의뢰서</a><a href={url} download><span className="flip"><IconUpload /></span> 자료 묶음</a></div> : <p className="pcb-limit">{PCB_WORDS.waiting}</p>}
    {VILLAGE_DESIGNER_PATH && <div className="tab-row"><a href={VILLAGE_DESIGNER_PATH}><IconPeople /> 설계자 찾기</a></div>}
  </details>;
}
