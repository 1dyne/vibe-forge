"use client";
import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { LIMITS as L, type PublicComment, type PublicPost, type PublicWish } from "../../lib/village/types";
import { Empty, Name, ReportButton, Sprite, api, messageOf, timeAgo } from "./kit";
import PostCard from "./post-card";
import { Comments } from "./post-view";

// 소원 연등: 만들 줄 몰라도 "이런 게 필요해요"를 건다. 같은 필요가 있는 사람은 '나도 필요해요'로 모이고,
// 메이커는 '풀어 볼 방법'을 적거나 '만들어 볼게요'로 손을 든다. 만든 것이 광장에 올라오면 연등에 이어진다.
type Detail = { wish: PublicWish; comments: PublicComment[]; posts: PublicPost[] };
const sentence = (w: Pick<PublicWish, "forWhom" | "wish">) => `${w.forWhom ? `${w.forWhom}에게 ` : ""}${w.wish}`;

function Lantern({ wish, onOpen }: { wish: PublicWish; onOpen: () => void }) {
  return <li className={`v-lantern${wish.status === "done" ? " is-done" : ""}${wish.hidden ? " is-hidden" : ""}`}>
    <button type="button" className="v-lantern-body" onClick={onOpen}>
      {wish.forWhom && <small>{wish.forWhom}에게</small>}
      <strong>{wish.wish}</strong>
      {wish.status === "done" && <em>이뤄졌어요</em>}
    </button>
    <p className="v-lantern-foot"><span>나도 필요해요 <b>{wish.needs}</b></span><span>만들어 볼게요 <b>{wish.makers.length}</b></span><span>방법 <b>{wish.comments}</b></span></p>
  </li>;
}

function HangForm({ onClose, onDone }: { onClose: () => void; onDone: (id: string) => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [forWhom, setForWhom] = useState(""); const [wish, setWish] = useState(""); const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  useEffect(() => { dialog.current?.showModal(); }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); setBusy(true); setError("");
    try { onDone((await api<{ wish: PublicWish }>("/api/village/wishes", { body: { forWhom, wish, detail } })).wish.id); }
    catch (e) { setError(messageOf(e)); setBusy(false); }
  }
  return <dialog ref={dialog} className="v-dialog is-narrow" onClose={onClose}>
    <form className="v-form" onSubmit={submit}>
      <header><h2>소원 연등 걸기</h2><button type="button" className="v-text" onClick={onClose}>닫기</button></header>
      <p className="v-quiet">만드는 방법은 몰라도 돼요. 누구에게 무엇이 필요한지만 적어 주세요.</p>
      <label>누구에게 <span className="v-quiet">(비워도 돼요)</span><input value={forWhom} onChange={(e) => setForWhom(e.target.value)} maxLength={L.wishFor} placeholder="예: 물을 자꾸 잊는 나, 혼자 사시는 할머니" /><small>이름 대신 “어떤 사람”인지 적어 주세요.</small></label>
      <label>이런 게 있으면 좋겠어요<input value={wish} onChange={(e) => setWish(e.target.value)} maxLength={L.wish} required placeholder="예: 물 마실 때를 알려 주는 컵 받침" /></label>
      <label>조금 더 <span className="v-quiet">(비워도 돼요)</span><textarea value={detail} onChange={(e) => setDetail(e.target.value)} maxLength={L.wishDetail} rows={4} placeholder="언제, 어디서, 왜 필요한지 적으면 풀어 볼 방법이 더 잘 모여요." /></label>
      <p className="v-note">연등은 마을에 들어온 사람 누구나 볼 수 있어요. 실명·연락처·주소처럼 누구인지 알 수 있는 것은 적지 말아 주세요.</p>
      {error && <p className="v-error" role="alert">{error}</p>}
      <footer><button type="button" className="v-btn is-ghost" onClick={onClose} disabled={busy}>그만두기</button><button className="v-btn" disabled={busy || !wish.trim()}>{busy ? "거는 중…" : "연등 걸기"}</button></footer>
    </form>
  </dialog>;
}

function WishDetail({ id, onClose, onChange }: { id: string; onClose: () => void; onChange: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [data, setData] = useState<Detail | null>(null); const [error, setError] = useState(""); const [copied, setCopied] = useState(false);
  const load = useCallback(async () => { try { setData(await api<Detail>(`/api/village/wishes/${id}`)); setError(""); } catch (e) { setError(messageOf(e)); } }, [id]);
  useEffect(() => { dialog.current?.showModal(); void load(); }, [load]);
  async function act(body: Record<string, boolean>) { try { const out = await api<{ wish: PublicWish }>(`/api/village/wishes/${id}`, { method: "PATCH", body }); setData((d) => d && { ...d, wish: out.wish }); onChange(); } catch (e) { setError(messageOf(e)); } }
  const wish = data?.wish;
  function startInForge() {
    if (!wish) return;
    const text = `${sentence(wish)}${wish.detail ? `\n${wish.detail}` : ""}`;
    void (navigator.clipboard?.writeText(text) ?? Promise.resolve()).catch(() => {}).then(() => { setCopied(true); setTimeout(() => { window.location.href = "/"; }, 900); });
  }
  function sharePost() { if (!wish) return; window.localStorage.setItem("dalgrak-compose", JSON.stringify({ kind: "work", wishId: wish.id, wishText: wish.wish })); window.location.href = "/village?compose=1"; }
  return <dialog ref={dialog} className="v-dialog v-wish-detail" onClose={onClose}>
    <header className="v-dialog-head"><span className="v-quiet">소원 연등</span><button type="button" className="v-text" onClick={onClose}>닫기</button></header>
    {!wish ? <p className={error ? "v-error" : "v-quiet v-loading"}>{error || "연등을 가져오는 중이에요…"}</p> : <>
      <div className={`v-wish-top${wish.status === "done" ? " is-done" : ""}`}>
        {wish.forWhom && <small>{wish.forWhom}에게</small>}
        <h2>{wish.wish}</h2>
        {wish.detail && <p>{wish.detail}</p>}
        <p className="v-byline"><Name author={wish.author} /><span className="v-quiet">{timeAgo(wish.createdAt)}</span>{wish.status === "done" && <em className="v-badge is-done">이뤄졌어요</em>}</p>
      </div>
      {wish.hidden && <p className="v-note">신고가 쌓여 지금은 나에게만 보여요. 운영자가 확인하고 있어요.</p>}
      <div className="v-actions">
        {!wish.mine && <button type="button" className="v-toggle" aria-pressed={wish.iNeed} onClick={() => act({ need: !wish.iNeed })}>나도 필요해요 {wish.needs}</button>}
        {wish.mine && <span className="v-quiet">나도 필요해요 {wish.needs}명</span>}
        <button type="button" className="v-toggle" aria-pressed={wish.iMake} onClick={() => act({ make: !wish.iMake })}>{wish.iMake ? "만들어 보는 중" : "만들어 볼게요"} {wish.makers.length}</button>
        <span className="v-grow" />
        {wish.mine ? <button type="button" className="v-text" onClick={async () => { if (window.confirm("이 연등을 내릴까요? 달린 글도 함께 지워져요.")) { await api(`/api/village/wishes/${id}`, { method: "DELETE" }).catch(() => {}); onChange(); onClose(); } }}>연등 내리기</button> : <ReportButton target="wish" targetId={wish.id} onHidden={() => { onChange(); onClose(); }} />}
      </div>
      {wish.makers.length > 0 && <p className="v-quiet">만들어 보는 사람: {wish.makers.map((m, i) => <span key={m.id}>{i > 0 && ", "}<Name author={m} /></span>)}</p>}
      <section className="v-card v-make">
        <h3>이 소원, 만들어 볼까요?</h3>
        <p className="v-quiet">대장간에서 달그락에게 이 소원을 그대로 말하면 설계부터 같이 시작해요. 만든 것은 광장에 올려 이 연등에 이어 주세요.</p>
        <p><button type="button" className="v-btn is-small" onClick={startInForge}>{copied ? "문장을 복사했어요. 대장간으로 가요…" : "문장 복사하고 대장간으로"}</button> <button type="button" className="v-btn is-ghost is-small" onClick={sharePost}>만든 것 이어 올리기</button></p>
        {wish.mine && <p><button type="button" className="v-text" onClick={() => act({ done: wish.status !== "done" })}>{wish.status === "done" ? "아직 이뤄지지 않았어요로 되돌리기" : "이 소원은 이뤄졌어요"}</button></p>}
      </section>
      {data.posts.length > 0 && <><h3 className="v-sub">이 연등에서 시작한 작업물 {data.posts.length}</h3><div className="v-feed is-one">{data.posts.map((p) => <PostCard key={p.id} post={p} />)}</div></>}
      <h3 className="v-sub">풀어 볼 방법과 이야기 {data.comments.length}</h3>
      {error && <p className="v-error" role="alert">{error}</p>}
      <Comments target="wish" targetId={wish.id} comments={data.comments} ideaMode onChange={() => { void load(); onChange(); }} />
    </>}
  </dialog>;
}

export default function Wishes() {
  const [wishes, setWishes] = useState<PublicWish[] | null>(null);
  const [error, setError] = useState(""); const [filter, setFilter] = useState<"lit" | "need" | "done">("lit");
  const [hang, setHang] = useState(false); const [openId, setOpenId] = useState<string | null>(null);
  const load = useCallback(async () => { try { setWishes((await api<{ wishes: PublicWish[] }>("/api/village/wishes")).wishes); setError(""); } catch (e) { setError(messageOf(e)); } }, []);
  useEffect(() => { void load(); const w = new URLSearchParams(window.location.search).get("w"); if (w) setOpenId(w); }, [load]);
  const open = (id: string | null) => { setOpenId(id); window.history.replaceState(null, "", id ? `/village/wish?w=${id}` : "/village/wish"); };
  const shown = (wishes ?? []).filter((w) => filter === "done" ? w.status === "done" : w.status === "lit").sort((a, b) => filter === "need" ? b.needs - a.needs : 0);
  return <div className="v-col v-wishes">
    <header className="v-head v-sky">
      <Sprite motion="dalgrak-sway" size={104} />
      <div><h1>소원 연등</h1><p>“이런 게 있으면 좋겠다”를 걸어 두는 곳이에요. 만들 줄 몰라도 돼요. 같은 필요가 있는 사람이 모이고, 만드는 사람이 풀어 볼 방법을 적어요.</p></div>
      <button type="button" className="v-btn" onClick={() => setHang(true)}>연등 걸기</button>
    </header>
    <div className="v-chips" role="group" aria-label="연등 보기">
      <button type="button" aria-pressed={filter === "lit"} onClick={() => setFilter("lit")}>새로 걸린</button>
      <button type="button" aria-pressed={filter === "need"} onClick={() => setFilter("need")}>많이 필요한</button>
      <button type="button" aria-pressed={filter === "done"} onClick={() => setFilter("done")}>이뤄진</button>
    </div>
    {error && <p className="v-error" role="alert">{error}</p>}
    {wishes === null ? !error && <p className="v-quiet v-loading">연등을 가져오는 중이에요…</p>
      : shown.length === 0 ? <Empty motion="dalgrak-sway" title={filter === "done" ? "아직 이뤄진 연등이 없어요" : "아직 걸린 연등이 없어요"}>{filter === "done" ? "누군가 만든 것이 연등에 이어지면 여기에 모여요." : "첫 연등을 걸어 보세요. 사소해 보이는 불편함일수록 좋아요."}</Empty>
      : <ul className="v-lanterns">{shown.map((w) => <Lantern key={w.id} wish={w} onOpen={() => open(w.id)} />)}</ul>}
    {hang && <HangForm onClose={() => setHang(false)} onDone={(id) => { setHang(false); void load(); open(id); }} />}
    {openId && <WishDetail key={openId} id={openId} onClose={() => open(null)} onChange={load} />}
  </div>;
}
