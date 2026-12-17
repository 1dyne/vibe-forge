"use client";
import { useState } from "react";

// 달그락의 말 아래에 붙는 단추: 복사, 그리고 그 대장간의 마지막 답이면 '다시 응답 받기'.
// 복사는 화면에 보이는 꾸밈이 아니라 원래 글(마크다운)을 그대로 옮긴다.
async function copy(text: string): Promise<boolean> {
  try { await navigator.clipboard.writeText(text); return true; } catch { /* 권한이 없으면 옛 방법으로 */ }
  try {
    const area = document.createElement("textarea");
    area.value = text; area.setAttribute("readonly", ""); area.style.position = "fixed"; area.style.opacity = "0";
    document.body.appendChild(area); area.select();
    const ok = document.execCommand("copy");
    area.remove();
    return ok;
  } catch { return false; }
}

export default function MessageActions({ text, onRegenerate, busy }: { text: string; /** 이 답을 다시 받을 수 있을 때만 준다 */ onRegenerate?: (() => void) | null; busy: boolean }) {
  const [state, setState] = useState<"idle" | "copied" | "failed">("idle");
  return <div className="msg-actions">
    <button type="button" aria-label="이 말 복사하기" title="복사" onClick={async () => { const ok = await copy(text); setState(ok ? "copied" : "failed"); setTimeout(() => setState("idle"), 1800); }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><rect x="9" y="9" width="12" height="12" rx="2" /><path d="M5 15V5a2 2 0 0 1 2-2h10" /></svg>
      <span aria-live="polite">{state === "copied" ? "복사했어요" : state === "failed" ? "복사하지 못했어요" : "복사"}</span>
    </button>
    {onRegenerate && <button type="button" aria-label="이 답을 다시 받기" title="같은 말로 답을 다시 받아요. 지금 답은 새 답으로 바뀌어요." disabled={busy} onClick={() => { if (!busy) onRegenerate(); }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M3 12a9 9 0 0 1 15.5-6.2L21 8" /><path d="M21 3v5h-5" /><path d="M21 12a9 9 0 0 1-15.5 6.2L3 16" /><path d="M3 21v-5h5" /></svg>
      <span>다시 응답 받기</span>
    </button>}
    <button type="button" aria-label="이 말을 대장장이 노트에 담기" title="이해가 안 된 말을 대장장이 노트에 담아 조에게 물어봐요. 글을 긁어 고른 뒤 누르면 고른 부분만 담겨요." onClick={clipToNote(text)}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M6 3h12a1 1 0 0 1 1 1v17l-7-4-7 4V4a1 1 0 0 1 1-1z" /></svg>
      <span>노트에 담기</span>
    </button>
  </div>;
}

/** 달그락의 말(고른 부분이 있으면 그 부분)을 대장장이 노트의 '들은 말'로 넘긴다. 이 기기 안에서만 넘기고, 노트 화면이 받아 지운다 */
function clipToNote(text: string) {
  return () => {
    const picked = window.getSelection()?.toString().trim() ?? "";
    try { window.localStorage.setItem("dalgrak-note-clip", (picked.length > 1 ? picked : text).slice(0, 3000)); } catch { /* 저장이 막힌 브라우저에서는 빈 노트로 연다 */ }
    window.open("/village/me?new=dalgrak", "_blank", "noopener");
  };
}
