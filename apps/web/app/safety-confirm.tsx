"use client";
import { useEffect, useRef, useState } from "react";
import type { LocalProject } from "../lib/project-types";
import { imagineState } from "../lib/forge-tabs";
import { pendingSafety, safetyGroups } from "../lib/safety";
import { polite } from "../lib/polite";
import css from "./safety-confirm.module.css";

// 빌드 시작 앞의 안전 확인. 서버가 넣은 필수 항목과 위험 항목 가운데 사람이 아직 확인하지 않은 것을
// 한 번에 세 개까지만 보이고(같은 주제끼리), 사람이 하나씩 표시한 뒤 그 묶음을 확인한다. 확인은 화면에 보이고 표시한 항목만 보낸다.
// 남은 것이 있으면 '빌드 시작'은 눌리지 않는다(lib/forge-tabs.ts의 primaryFor, 서버의 대장간 문).
export default function SafetyConfirm({ project, busy, onAction, openAt }: { /** 아래의 '안전 확인' 단추를 누른 때: 목록을 펼치고 그 자리로 간다 */ openAt?: number; project: LocalProject; busy: boolean; onAction: (input: Record<string, unknown>) => void }) {
  const [ticked, setTicked] = useState<string[]>([]);
  // 처음에는 한 줄로 접어 둔다: 펼친 카드가 3D를 거의 다 가렸다(휴대폰에서도, 세 칸으로 나뉜 넓은 화면에서도). 누르면 펼쳐진다.
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLElement>(null);
  useEffect(() => { if (!openAt) return; setOpen(true); const timer = setTimeout(() => box.current?.scrollIntoView({ behavior: "smooth", block: "center" }), 30); return () => clearTimeout(timer); }, [openAt]);
  if (imagineState(project) !== "ready") return null;
  const items = pendingSafety(project);
  if (!items.length) return null;
  const groups = safetyGroups(items);
  const now = groups[0];
  const all = now.items.every((i) => ticked.includes(i.id));
  const toggle = (id: string) => setTicked((old) => old.includes(id) ? old.filter((x) => x !== id) : [...old, id]);
  if (!open) return <section ref={box} data-call="safety" className={css.box + " " + css.folded} aria-label="안전 확인">
    <button type="button" className={css.fold} aria-expanded={false} onClick={() => setOpen(true)}><b>안전 확인</b><em>남은 {items.length}개</em><span aria-hidden="true">펼치기</span></button>
  </section>;
  return <section ref={box} data-call="safety" className={css.box} aria-label="안전 확인">
    <h3>안전 확인 <span>{now.topic}</span><em>남은 {items.length}개</em><button type="button" className={css.foldUp} aria-expanded={true} aria-label="안전 확인 접기" onClick={() => setOpen(false)}>접기</button></h3>
    <ul className={css.list}>{now.items.map((i) => <li key={i.id}><label><input type="checkbox" checked={ticked.includes(i.id)} onChange={() => toggle(i.id)} /><span>{polite(i.text)}</span></label></li>)}</ul>
    <button type="button" disabled={busy || !all} onClick={() => onAction({ action: "safety_confirm", itemIds: now.items.map((i) => i.id) })}>확인했어요 {now.items.filter((i) => ticked.includes(i.id)).length}/{now.items.length}</button>
  </section>;
}
