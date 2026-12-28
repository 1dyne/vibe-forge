"use client";
import { useEffect, useRef, useState } from "react";
import type { HelperAsk } from "../lib/helper-asks";

// 연결 앱이 묻는 일을 화면에서 허락하는 카드. 터미널을 보지 않아도 된다.
// 어느 탭에 있든 떠야 하므로 작업 화면에 하나만 둔다. 물음이 없으면 아무것도 그리지 않는다.
const TITLE: Record<string, string> = { coding: "코드 작업", command: "명령 실행", upload: "보드에 올리기", library: "내려받기", device: "기기에 설치", network: "인터넷 연결", other: "확인" };

export const askTitle = (ask: Pick<HelperAsk, "kind">) => TITLE[ask.kind] ?? TITLE.other;

export function HelperAsks({ onAsks, show = 0 }: { /** 답을 기다리는 물음이 바뀌었다(내 차례의 수와 목록이 쓴다) */ onAsks?: (asks: HelperAsk[]) => void; /** 바뀔 때마다 나중으로 접어 둔 물음을 다시 띄운다 */ show?: number }) {
  const [asks, setAsks] = useState<HelperAsk[]>([]);
  const [sending, setSending] = useState(false);
  const [error, setError] = useState("");
  const done = useRef(new Set<string>());
  useEffect(() => {
    let alive = true;
    const stop = new AbortController();
    void (async () => {
      let known: string | null = null;
      while (alive) {
        const r: Response | null = await fetch("/api/helper/asks" + (known === null ? "" : "?known=" + encodeURIComponent(known)), { cache: "no-store", signal: stop.signal }).catch(() => null);
        if (r?.status === 401) return;
        const body: { asks: HelperAsk[] } | null = r?.ok ? await r.json().catch(() => null) : null;
        if (!alive) return;
        if (!body) { await new Promise((ok) => setTimeout(ok, 4000)); continue; }
        known = body.asks.map((a) => a.id).join(",");
        setAsks(body.asks.filter((a) => !done.current.has(a.id)));
      }
    })();
    return () => { alive = false; stop.abort(); };
  }, []);
  // 나중에: 띄운 카드만 접는다. 물음은 그대로 남아 '내 차례'에 있다
  const [later, setLater] = useState<string[]>([]);
  useEffect(() => { onAsks?.(asks); }, [asks]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { setLater([]); }, [show]);
  const open = asks.filter((a) => !later.includes(a.id)), ask = open[0];
  if (!ask) return null;
  async function answer(value: "once" | "always" | "no") {
    setSending(true); setError("");
    const r = await fetch(`/api/helper/asks/${ask.id}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ answer: value }) }).catch(() => null);
    setSending(false);
    if (r?.ok || r?.status === 409) { done.current.add(ask.id); setAsks((all) => all.filter((a) => a.id !== ask.id)); }
    else setError("전하지 못했어요. 다시 눌러 주세요.");
  }
  return <section className="helper-ask" role="alertdialog" aria-label={`허락: ${askTitle(ask)}`}>
    <header><b>{askTitle(ask)}</b>{ask.projectName && <span>{ask.projectName}</span>}{open.length > 1 && <em>1/{open.length}</em>}<button type="button" className="helper-ask-later" onClick={() => setLater((l) => [...l, ask.id])}>나중에</button></header>
    <div className="helper-ask-body">{ask.kind === "command" ? <code>{ask.label}</code> : <p>{ask.label}</p>}{ask.detail && <small>{ask.detail}</small>}</div>
    {error && <p className="helper-ask-error" role="alert">{error}</p>}
    <div className="helper-ask-actions">
      <button type="button" className="primary" disabled={sending} onClick={() => void answer("once")}>허락</button>
      {ask.always && <button type="button" disabled={sending} onClick={() => void answer("always")}>항상 허락</button>}
      <button type="button" disabled={sending} onClick={() => void answer("no")}>안 돼요</button>
    </div>
  </section>;
}
