"use client";
import { useCallback, useEffect, useState } from "react";
import type { PublishView } from "../lib/web-publish/service";

// 웹 화면을 내 Cloudflare 주소에 올리고 휴대폰에 앱으로 설치하는 자리. 미리보기 위에 선다.
type Reply = Partial<PublishView> & { error?: string; pick?: Array<{ id: string; name: string }>; live?: boolean };

export function PhoneApp({ projectId, entry, stamp }: { projectId: string; entry: string; /** 코드가 바뀐 때 */ stamp: string }) {
  const [view, setView] = useState<PublishView | null>(null);
  const [busy, setBusy] = useState(""), [error, setError] = useState(""), [said, setSaid] = useState("");
  const [open, setOpen] = useState(false), [token, setToken] = useState(""), [pick, setPick] = useState<Reply["pick"]>(undefined);
  const [name, setName] = useState<string | null>(null);
  const url = `/api/code/${projectId}/publish`;
  const ask = useCallback(async (body?: Record<string, unknown>): Promise<Reply | null> => {
    try {
      const r = await fetch(url, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
      const data = await r.json().catch(() => ({})) as Reply;
      if (!r.ok) { if (body) setError(data.error ?? "하지 못했어요. 다시 눌러 주세요."); return null; }
      if (data.apps) setView(data as PublishView);
      return data;
    } catch { if (body) setError("인터넷 연결을 확인하고 다시 눌러 주세요."); return null; }
  }, [url]);
  useEffect(() => { void ask(); }, [ask, stamp]);
  const act = async (label: string, body: Record<string, unknown>) => { setBusy(label); setError(""); setSaid(""); const r = await ask(body); setBusy(""); return r; };
  const app = view?.apps.find((a) => a.entry === entry);
  if (!view || !app) return null;
  const done = app.published;

  async function connect(accountId?: string) {
    const r = await act("연결하는 중", { action: "connect", token: token.trim(), ...(accountId ? { accountId } : {}) });
    if (!r) return;
    setPick(r.pick); if (!r.pick) { setToken(""); setOpen(false); }
  }
  async function upload() {
    const r = await act("올리는 중", { action: "publish", entry, ...(done ? {} : { name: (name ?? app!.suggested).trim() }) });
    if (r) setSaid(r.live ? "올렸어요" : "올렸어요 · 주소가 열리기까지 몇 분 걸려요");
  }
  async function copy() { try { await navigator.clipboard.writeText(done!.url); setSaid("복사했어요"); } catch { setSaid("주소를 길게 눌러 복사해 주세요"); } }
  const canShare = typeof navigator !== "undefined" && !!navigator.share;

  return <section className="phone-app" aria-label="휴대폰 앱">
    <header><h5>휴대폰 앱</h5>{view.account && <small>Cloudflare · {view.account} <button type="button" className="link-btn" disabled={!!busy} onClick={() => { if (window.confirm("Cloudflare 연결을 끊을까요? 올린 주소는 그대로 열려요.")) void act("끊는 중", { action: "disconnect" }); }}>연결 끊기</button></small>}</header>

    {done && <>
      <a className="phone-app-url" href={done.url} target="_blank" rel="noreferrer">{done.url.replace(/^https:\/\//, "").replace(/\/$/, "")}</a>
      <div className="phone-app-row">
        <button type="button" onClick={() => void copy()}>주소 복사</button>
        {canShare && <button type="button" onClick={() => void navigator.share({ url: done.url }).catch(() => {})}>공유</button>}
        {view.account && <button type="button" className={done.changed ? "primary" : ""} disabled={!!busy || !!app.problem || !done.changed} onClick={() => void upload()}>{done.changed ? "새로 올리기" : "최신"}</button>}
        {view.account && <button type="button" className="link-btn" disabled={!!busy} onClick={() => { if (window.confirm("이 주소를 내릴까요? 설치한 앱도 새로 열리지 않아요.")) void act("내리는 중", { action: "remove", entry }); }}>내리기</button>}
      </div>
      <ul className="phone-app-how"><li><b>아이폰·아이패드</b> 사파리 → 공유 → 홈 화면에 추가</li><li><b>안드로이드</b> 크롬 → ⋮ → 앱 설치</li></ul>
    </>}

    {!view.account && !open && <div className="phone-app-row"><button type="button" className={done ? "" : "primary"} onClick={() => setOpen(true)}>Cloudflare 연결</button>{!done && <small>내 계정에 올려 휴대폰에 설치 · 무료</small>}</div>}
    {!view.account && open && <ol className="phone-app-steps">
      <li><a href={view.tokenPage} target="_blank" rel="noreferrer">열쇠 만들기</a><small>권한은 채워져 있어요. 맨 아래 파란 단추를 두 번 누르고, 나온 글자를 복사해요.</small></li>
      <li><form onSubmit={(e) => { e.preventDefault(); void connect(); }}><input type="password" autoComplete="off" aria-label="Cloudflare 열쇠" placeholder="복사한 열쇠 붙여 넣기" value={token} onChange={(e) => { setToken(e.target.value); setPick(undefined); }} /><button className="primary" disabled={!!busy || token.trim().length < 20}>연결</button></form>
        {pick && <div className="phone-app-row" role="group" aria-label="계정 고르기">{pick.map((a) => <button key={a.id} type="button" disabled={!!busy} onClick={() => void connect(a.id)}>{a.name}</button>)}</div>}</li>
    </ol>}

    {view.account && !done && <form className="phone-app-row" onSubmit={(e) => { e.preventDefault(); void upload(); }}>
      <input aria-label="주소 이름" value={name ?? app.suggested} spellCheck={false} autoCapitalize="none" onChange={(e) => setName(e.target.value.toLowerCase())} />
      <button className="primary" disabled={!!busy || !!app.problem}>올리기</button><small>주소를 아는 사람은 누구나 열 수 있어요</small>
    </form>}

    {app.problem && <p className="code-alert">{app.problem}</p>}
    {(done || view.account) && app.notes.map((n) => <p key={n} className="code-note">{n}</p>)}
    {(busy || said) && <p role="status" className="phone-app-said">{busy || said}</p>}
    {error && <p role="alert" className="code-alert">{error}</p>}
  </section>;
}
