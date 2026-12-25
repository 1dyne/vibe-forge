"use client";
import { useEffect, useRef, useState } from "react";
import type { JoEntry } from "../lib/jo-chat";
import { JoChat, type JoTab } from "./jo-chat";
import JoMemos from "./jo-memos";

// 조의 서랍. 어느 탭에서든 까치 단추 하나로 연다. 휴대폰에서는 아래에서 올라오고, 넓은 화면에서는 오른쪽에 선다.
// 대장과의 대화와 따로다: 여기서 나눈 말은 설계를 바꾸지 않는다. 바꿔 달라는 말은 쪽지가 되어 대장에게 간다.
export type JoOpen = { entry?: JoEntry | null; tab?: JoTab; nonce: number };

export default function JoSheet({ projectId, open, revision, memoCount, onMemoCount, onClose }: {
  projectId: string; open: JoOpen;
  /** 프로젝트가 바뀐 때(쪽지를 다시 읽는다) */ revision?: string | number;
  memoCount: number; onMemoCount: (open: number) => void; onClose: () => void;
}) {
  const panel = useRef<HTMLDivElement>(null);
  const [memoStamp, setMemoStamp] = useState(0);
  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    const key = (e: KeyboardEvent) => { if (e.key === "Escape") onClose(); };
    document.addEventListener("keydown", key);
    return () => { document.removeEventListener("keydown", key); before?.focus?.(); };
  }, [onClose]);
  return <div className="jo-sheet-layer" onClick={onClose}>
    <div className="jo-sheet" role="dialog" aria-modal="true" aria-label="조" tabIndex={-1} ref={panel} onClick={(e) => e.stopPropagation()}>
      <span className="jo-sheet-grip" aria-hidden="true" />
      <JoChat key={`${projectId}:${open.nonce}`} projectId={projectId} entry={open.entry ?? null} initialTab={open.tab ?? "chat"} onClose={onClose} onHandOff={() => setMemoStamp((n) => n + 1)}
        memoCount={memoCount} memos={<JoMemos projectId={projectId} revision={`${revision ?? ""}:${memoStamp}`} onCount={onMemoCount} />} />
    </div>
  </div>;
}

/** 까치 단추: 원본 그림(public/characters/jo)을 그대로 쓴다. 열린 쪽지가 있으면 수를 보인다 */
export function JoButton({ count, onClick }: { count: number; onClick: () => void }) {
  return <button type="button" className="icon-button jo-button" aria-label={count ? `조 · 쪽지 ${count}개` : "조"} title="조" onClick={onClick}>
    {/* eslint-disable-next-line @next/next/no-img-element */}
    <img src="/characters/jo/side.webp" alt="" width={26} height={26} />
    {count > 0 && <em aria-hidden="true">{count > 9 ? "9+" : count}</em>}
  </button>;
}
