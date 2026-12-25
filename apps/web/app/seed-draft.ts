"use client";
// 온보딩에서 적은 아이디어를 쪽지(서명한 글자)로 옮기지 못했을 때 쓰는 두 번째 길:
// 글만 이 브라우저에 적어 두었다가, 대장간의 새 아이디어 칸에 미리 채워 준다(보내지는 않는다).
const KEY = "dalgrak_idea_draft";

export function saveIdeaDraft(text: string | null | undefined) {
  const value = (text ?? "").trim().slice(0, 300);
  if (!value) return;
  try { localStorage.setItem(KEY, value); } catch { /* 못 적으면 빈 칸에서 시작한다 */ }
}

/** 적어 둔 글을 꺼내고 지운다(한 번만 채운다) */
export function takeIdeaDraft(): string | null {
  try { const value = localStorage.getItem(KEY); if (value) localStorage.removeItem(KEY); return value; } catch { return null; }
}

/** 쪽지에 든 아이디어 글(서명은 서버가 본다. 여기서는 칸에 채울 글만 읽는다) */
export function ideaInSeed(token: string | null | undefined): string | null {
  try {
    const body = (token ?? "").split(".")[0];
    if (!body) return null;
    const bytes = Uint8Array.from(atob(body.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
    const idea = (JSON.parse(new TextDecoder().decode(bytes)) as { idea?: unknown }).idea;
    return typeof idea === "string" && idea.trim() ? idea.trim().slice(0, 300) : null;
  } catch { return null; }
}
