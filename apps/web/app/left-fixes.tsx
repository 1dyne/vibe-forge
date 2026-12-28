"use client";
import { useMemo } from "react";
import { designFixes, fixText, leftFixes } from "../lib/design-fixes";
import type { LocalProject } from "../lib/project-types";
import { IconChevron, IconSwap, IconWarn } from "./icons";

/** 빌드를 시작한 뒤에도 남은 고칠 곳: 한 줄로 접혀 있고, 누르면 무엇이 남았는지 보인다. 아무것도 막지 않는다 */
export default function LeftFixes({ project, onFix }: { project: LocalProject; /** 대장에게 보낼 말을 입력창에 채운다(보내는 것은 사람이 한다) */ onFix?: (text: string) => void }) {
  const fixes = useMemo(() => designFixes(project), [project]);
  if (!leftFixes(project, fixes)) return null;
  return <details className="left-fixes" data-left-fixes>
    <summary><IconWarn size={16} /><span><b>고칠 곳 {fixes.list.length}</b> 남음</span><IconChevron /></summary>
    <ul>{fixes.list.map((f) => <li key={f.id}><b>{f.plain}</b><small>{f.then}</small></li>)}</ul>
    {onFix && <button type="button" className="tab-button" onClick={() => onFix(fixText(fixes))}><IconSwap size={17} /> 대장에게 말하기</button>}
  </details>;
}
