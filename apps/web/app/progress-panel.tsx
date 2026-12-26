"use client";
import { liveStatusWorking } from "../lib/live-rooms";
import { useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { projectProgress, projectStages, type Status } from "../lib/progress";
import { IconUndo } from "./icons";

// 사이드바 프로젝트 줄에 들어가는 작은 고리. 숫자는 옆의 글자가 말하므로 여기서는 숨긴다.
export function ProgressRing({ percent, blocked = false }: { percent: number; blocked?: boolean }) {
  const radius = 6, circumference = 2 * Math.PI * radius;
  return <svg className={"progress-ring" + (blocked ? " blocked" : "")} viewBox="0 0 16 16" width="16" height="16" aria-hidden="true" focusable="false">
    <circle cx="8" cy="8" r={radius} fill="none" strokeWidth="2.5" className="ring-track" />
    <circle cx="8" cy="8" r={radius} fill="none" strokeWidth="2.5" strokeLinecap="round" className="ring-value"
      strokeDasharray={`${(circumference * percent) / 100} ${circumference}`} transform="rotate(-90 8 8)" />
  </svg>;
}

const icon: Record<Status, string> = { done: "✓", current: "●", blocked: "!", todo: "○" };

export default function ProgressPanel({ project, onAction, busy }: { project: LocalProject; onAction: (input: Record<string, unknown>) => void; busy: boolean }) {
  const [open, setOpen] = useState(false);
  const [showThinking, setShowThinking] = useState(true);
  const stages = projectStages(project);
  const progress = projectProgress(project);
  const current = progress.current;
  const live = project.liveStatus && Date.now() - new Date(project.liveStatus.updatedAt).getTime() < 15 * 60_000 ? project.liveStatus : null;
  // 끝나지 않은 단계가 남아 있다고 일하는 중은 아니다: 대장이 답을 마치고 사람을 기다릴 수도 있다 (lib/live-rooms.ts)
  const unfinished = !!live?.plan.some((item) => item.status !== "done");
  const working = liveStatusWorking(project, Date.now(), 15 * 60_000);
  const paused = unfinished && !working;
  const activity = (project.activity ?? []).slice(-6).reverse();
  return <section className="progress-panel" data-tour="progress" aria-label="진행 단계">
    <button className="progress-head" aria-expanded={open} onClick={() => setOpen(!open)}>
      <span>{open ? "⌄" : "›"} 진행 단계</span>
      <span className={"progress-now" + (progress.blocked ? " blocked" : "")}>{current ? `${progress.blocked ? "꼭 고칠 것 · " : ""}${progress.percent}% · ${current.label}` : "다 끝냈어요 · 100%"}</span>
    </button>
    {live && <div className={"live-card " + (working ? "working" : "")} role="status">
      <div className="live-title">{working ? <span className="live-dot" /> : paused ? "‖" : "✓"} 대장 달그락 · {live.title}{paused ? " · 여기까지 하고 기다리는 중" : ""}<small>{new Date(live.updatedAt).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}</small></div>
      {live.plan.length > 0 && <ol className="live-plan">{live.plan.map((item, i) => <li key={i} className={item.status}>{item.status === "done" ? "✓" : item.status === "doing" && working ? "◐" : "○"} {item.label}</li>)}</ol>}
      {live.thinking && <><button className="thinking-toggle" aria-expanded={showThinking} onClick={() => setShowThinking(!showThinking)}>{showThinking ? "⌄" : "›"} 생각 요약</button>{showThinking && <p className="live-thinking">{live.thinking}</p>}</>}
    </div>}
    {open && <ol className="stage-list">{stages.map((stage, i) => <li key={stage.key} className={stage.status}>
      <span className="stage-icon">{icon[stage.status]}</span>
      <div><strong>{i + 1}. {stage.label}</strong><small>{stage.note}</small>
        {stage.sub && (stage.status === "current" || stage.status === "done") && <ul className="stage-sub">{stage.sub.map((sub) => <li key={sub.label} className={sub.status}>{icon[sub.status]} {sub.label}{sub.note ? <small> · {sub.note}</small> : null}</li>)}</ul>}
      </div>
    </li>)}</ol>}
    {/* 되돌리기는 사이드바에 상시 노출돼 있었다. 되돌릴 수 없는 동작이라 늘 보일 자리가
        아니고, 무엇을 되돌리는지도 '진행 단계' 옆에서 봐야 뜻이 통한다. */}
    {open && <details className="reset-menu"><summary><IconUndo /> 이 단계부터 다시 하기</summary>
      <button disabled={busy} onClick={() => { if (confirm("체크리스트와 설계도는 두고 완성품 형태·회로·3D·조립 가이드와 빌드 시작을 지울까요? 되돌릴 수 없어요.")) onAction({ action: "reset_stage", stage: "product_form" }); }}>완성품 형태부터 다시</button>
      <button disabled={busy} onClick={() => { if (confirm("체크리스트만 두고 설계도·완성품 형태·회로·3D·조립 가이드와 빌드 시작을 지울까요? 되돌릴 수 없어요.")) onAction({ action: "reset_stage", stage: "plan" }); }}>설계도부터 다시</button>
    </details>}
    {open && activity.length > 0 && <details className="activity-log"><summary>최근 활동 {activity.length}</summary><ul>{activity.map((a) => <li key={a.id}><time>{new Date(a.at).toLocaleTimeString("ko-KR", { hour: "2-digit", minute: "2-digit" })}</time> <b>{a.source === "person" ? "나" : a.source === "claude" ? "대장" : "기록"}</b> {a.title}{a.detail ? ` — ${a.detail}` : ""}</li>)}</ul></details>}
  </section>;
}
