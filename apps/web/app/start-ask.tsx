"use client";
import { useMemo } from "react";
import { designFixes, fixText, severeFixes } from "../lib/design-fixes";
import type { LocalProject } from "../lib/project-types";

/** 빌드 시작을 누른 순간, 심한 고칠 곳이 남았으면 한 번 보여 준다. 그래도 시작할 수 있다 */
export default function StartAsk({ project, onStart, onFix, onClose }: { project: LocalProject; onStart: () => void; /** 대장에게 보낼 말을 입력창에 채운다 */ onFix: (text: string) => void; onClose: () => void }) {
  const fixes = useMemo(() => designFixes(project), [project]), severe = severeFixes(fixes).slice(0, 3), rest = fixes.list.length - severe.length; // 가장 급한 셋만. 모두는 고칠 곳 카드에 있다
  return <div className="modal-backdrop" onClick={onClose}>
    <section className="profile-modal delete-modal start-ask" role="alertdialog" aria-modal="true" aria-labelledby="start-ask-title" onClick={(e) => e.stopPropagation()}>
      <header><h2 id="start-ask-title">고칠 곳 {fixes.list.length}</h2><button type="button" aria-label="닫기" onClick={onClose}>×</button></header>
      <ul className="order-ask-list">{severe.map((f) => <li key={f.id}><b>{f.plain}</b><small>{f.then}</small></li>)}{rest > 0 && <li><small>그 밖에 {rest}곳</small></li>}</ul>
      <div className="delete-actions"><button type="button" onClick={onStart}>그래도 시작</button><button type="button" className="strong" onClick={() => onFix(fixText(fixes))}>먼저 고치기</button></div>
    </section>
  </div>;
}
