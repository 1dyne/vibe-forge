"use client";
import { useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { imagineState } from "../lib/forge-tabs";
import { pendingSafety, safetyGroups } from "../lib/safety";
import css from "./safety-confirm.module.css";

// 빌드 시작 앞의 안전 확인. 서버가 넣은 필수 항목과 위험 항목 가운데 사람이 아직 확인하지 않은 것을
// 한 번에 세 개까지만 보이고(같은 주제끼리), 사람이 하나씩 표시한 뒤 그 묶음을 확인한다. 확인은 화면에 보이고 표시한 항목만 보낸다.
// 남은 것이 있으면 '빌드 시작'은 눌리지 않는다(lib/forge-tabs.ts의 primaryFor, 서버의 대장간 문).
export default function SafetyConfirm({ project, busy, onAction }: { project: LocalProject; busy: boolean; onAction: (input: Record<string, unknown>) => void }) {
  const [ticked, setTicked] = useState<string[]>([]);
  if (imagineState(project) !== "ready") return null;
  const items = pendingSafety(project);
  if (!items.length) return null;
  const groups = safetyGroups(items);
  const now = groups[0];
  const all = now.items.every((i) => ticked.includes(i.id));
  const toggle = (id: string) => setTicked((old) => old.includes(id) ? old.filter((x) => x !== id) : [...old, id]);
  return <section className={css.box} aria-label="안전 확인">
    <h3>안전 확인 <span>{now.topic}</span><em>남은 {items.length}개</em></h3>
    <ul className={css.list}>{now.items.map((i) => <li key={i.id}><label><input type="checkbox" checked={ticked.includes(i.id)} onChange={() => toggle(i.id)} /><span>{i.text}</span></label></li>)}</ul>
    <button type="button" disabled={busy || !all} onClick={() => onAction({ action: "safety_confirm", itemIds: now.items.map((i) => i.id) })}>확인했어요 {now.items.filter((i) => ticked.includes(i.id)).length}/{now.items.length}</button>
  </section>;
}
