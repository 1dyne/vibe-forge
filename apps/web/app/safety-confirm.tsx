"use client";
import type { LocalProject } from "../lib/project-types";
import { imagineState } from "../lib/forge-tabs";
import { pendingSafety } from "../lib/safety";
import css from "./safety-confirm.module.css";

// 빌드 시작 앞의 안전 확인. 서버가 넣은 필수 항목과 위험 항목 가운데 사람이 아직 확인하지 않은 것을
// 한 목록으로 보이고, 사람이 여기서 한 번에 확인한다. 확인은 화면에 보인 항목만 보낸다.
// 남은 것이 있으면 '빌드 시작'은 눌리지 않는다(lib/forge-tabs.ts의 primaryFor, 서버의 대장간 문).
export default function SafetyConfirm({ project, busy, onAction }: { project: LocalProject; busy: boolean; onAction: (input: Record<string, unknown>) => void }) {
  if (imagineState(project) !== "ready") return null;
  const items = pendingSafety(project);
  if (!items.length) return null;
  return <section className={css.box} aria-label="안전 확인">
    <h3>안전 확인 {items.length}개</h3>
    <ul className={css.list}>{items.map((i) => <li key={i.id}><b>{i.topic}</b>{i.text}</li>)}</ul>
    <button type="button" disabled={busy} onClick={() => onAction({ action: "safety_confirm", itemIds: items.map((i) => i.id) })}>확인했어요</button>
  </section>;
}
