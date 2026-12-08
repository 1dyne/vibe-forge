"use client";
import { useEffect, useState, type ReactNode } from "react";
import { FOLD_NARROW_PX, foldKey, foldOpen, readFold, writeFold, type FoldChoice, type FoldKind } from "../lib/fold-card";

// 안내 카드를 한 줄로 접었다 펴는 틀. 접으면 작은 줄 하나만 남아 대화와 입력칸을 밀어내지 않는다.
// 접고 편 것은 프로젝트마다 기억한다. 규칙은 lib/fold-card.ts.
export default function FoldCard({ projectId, kind, label, hasMessages, children }: { projectId: string; kind: FoldKind; label: string; hasMessages: boolean; children: ReactNode }) {
  const key = foldKey(projectId, kind);
  const [choice, setChoice] = useState<FoldChoice>(() => readFold(key));
  const [narrow, setNarrow] = useState(() => typeof window !== "undefined" && window.matchMedia(`(max-width:${FOLD_NARROW_PX}px)`).matches);
  useEffect(() => { setChoice(readFold(key)); }, [key]);
  useEffect(() => {
    const query = window.matchMedia(`(max-width:${FOLD_NARROW_PX}px)`);
    const sync = () => setNarrow(query.matches);
    sync();
    query.addEventListener("change", sync);
    return () => query.removeEventListener("change", sync);
  }, []);
  const set = (next: "open" | "closed") => { writeFold(key, next); setChoice(next); };
  if (!foldOpen({ choice, narrow, hasMessages })) {
    return <button type="button" className={`fold-chip fold-${kind}`} aria-expanded={false} onClick={() => set("open")}><span>{label}</span><em>펼치기</em></button>;
  }
  return <div className={`fold-card fold-${kind}`}>
    <button type="button" className="fold-close" aria-expanded={true} aria-label={`${label} 안내 접기`} onClick={() => set("closed")}>접기 ✕</button>
    {children}
  </div>;
}
