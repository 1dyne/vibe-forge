"use client";
import { useEffect, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { workflowFor } from "../lib/workflow";
import { ideaBuildingDone } from "../lib/analysis";

// 투어로 가르치는 것보다 '남은 게 보이는' 쪽이 끝까지 가는 비율이 높다는 게, 찾아본
// 자료 중 유일하게 숫자가 붙은 주장이었다. 그래서 둘러보기는 둘러보기로 끝내고,
// 실제로 하게 만드는 일은 이 세 줄이 맡는다. 셋 다 끝나면 조용히 사라진다.
// 세 번째 줄은 쓰는 길에 따라 다르다: 웹에서 바로 쓰는 사람(path "server")에게는 다음 행동인 "조립 설명서 받기",
// 내 AI(커넥터·연결 앱)를 고른 사람에게만 "내 AI에 연결하기". 길을 아직 모르면(null) 연결 안내를 둔다.
// 조립 설명서는 아이디어 정리가 끝난 뒤(분석이 있고 사람이 설계 받기를 누른 뒤)에만 권한다. 그 전에는 같은 자리에 "아이디어 정리하기"를 둔다.
export default function StartChecklist({ projects, onIdea, onProfile, onConnect, path = null, onInstruction, onAnalysis }: {
  projects: LocalProject[];
  onIdea: () => void; onProfile: () => void; onConnect: () => void;
  path?: "helper" | "server" | "own" | null; onInstruction?: () => void; onAnalysis?: () => void;
}) {
  const [connected, setConnected] = useState<boolean | null>(null);
  useEffect(() => {
    let alive = true;
    fetch("/api/me", { cache: "no-store" }).then(r => r.ok ? r.json() : null)
      .then(body => { if (alive) setConnected(((body?.clients?.length ?? 0) as number) > 0); })
      .catch(() => { if (alive) setConnected(false); });
    return () => { alive = false; };
  }, [projects.length]);

  const instructionDone = projects.some(p => !!p.buildPlan || !!p.productForm);
  const items = [
    { key: "idea", label: "아이디어 적기", done: projects.length > 0, act: onIdea },
    { key: "tools", label: "가진 장비 알려주기", done: projects.some(p => workflowFor(p).profile.toolsConfirmed), act: onProfile },
    (path === "server" || path === null) && onInstruction
      ? (instructionDone || projects.some(ideaBuildingDone)
        ? { key: "instruction", label: "조립 설명서 받기", done: instructionDone, act: onInstruction }
        : { key: "analysis", label: "아이디어 정리하기", done: false, act: onAnalysis ?? onIdea })
      : { key: "ai", label: "내 AI에 연결하기", done: connected === true || path === "helper", act: onConnect }
  ];
  const done = items.filter(item => item.done).length;
  // 아직 모르는 동안에는 띄우지 않는다. 깜빡였다 사라지면 더 거슬린다.
  // 이미 만드는 중이거나(대장간) 만든 기기를 들여왔거나 한 번 완성한 사람에게 '시작하기'는 맞지 않는다.
  if (connected === null || done === items.length || projects.some(p => !!p.existingDevice || (p.release?.history.length ?? 0) > 0 || workflowFor(p).phase === "workshop")) return null;

  return <section className="start-checklist" aria-label="시작하기">
    <strong>시작하기 <span>{done}/{items.length}</span></strong>
    <ul>{items.map(item => <li key={item.key} className={item.done ? "done" : ""}>
      <span className="start-mark" aria-hidden="true">{item.done ? "✓" : "○"}</span>
      {item.done ? <span>{item.label}</span> : <button onClick={item.act}>{item.label}</button>}
    </li>)}</ul>
  </section>;
}
