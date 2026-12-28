"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { CART_OUTCOME_LABEL, EXT, PAGE, REFUSED_TEXT, type CartItemResult, type CartJob, type CartOutcome, type ExtMessage, type ExtStatus, type PageMessage } from "../lib/cart-protocol";
import { jobForExtension, type CartPlan, type CartPlanItem, type CartPlanJob } from "../lib/cart-jobs";
import { IconCheck, IconClose, IconLink, IconPause, IconPencil, IconPlay, IconUndo, IconWarn } from "./icons";
import styles from "./jo-cart-card.module.css";

// 조 장바구니 카드. 혼자 서는 부품이라 어디에든 <JoCartCard projectId={id} /> 로 놓는다.
//   - 확장 프로그램 '조 장바구니'가 있으면: 가게별 목록을 보내 담게 하고, 부품마다 결과를 보여 준다.
//   - 없으면: 가게별 상품 링크로 내려간다(설치 안내와 함께).
//   - 사람이 다른 상품으로 바꿔 담았으면 주소를 받아 적는다. 달그락이 설계와 다시 견준다.
// 확장 프로그램과는 window.postMessage 로 말한다(lib/cart-protocol.ts). 서버는 가게에 접속하지 않는다.

/** 크롬 웹 스토어 주소. 스토어에 올린 뒤에 채운다. 비어 있으면 '준비 중'으로 보인다 */
const INSTALL_URL = process.env.NEXT_PUBLIC_JO_CART_INSTALL_URL ?? "";
const TONE: Record<CartOutcome, string> = { added: styles.good, opened: styles.good, needs_option: styles.ask, sold_out: styles.bad, failed: styles.bad };
const say = (message: PageMessage) => window.postMessage(message, window.location.origin);

export default function JoCartCard({ projectId, onChange, revision }: { projectId: string; /** 바꾼 상품을 적은 뒤 (프로젝트를 다시 읽게) */ onChange?: () => void; /** 바뀌면 목록을 다시 읽는다 (프로젝트의 updatedAt) */ revision?: string | number }) {
  const [plan, setPlan] = useState<CartPlan | null>(null);
  // undefined = 찾는 중, null = 없음
  const [ext, setExt] = useState<ExtStatus | null | undefined>(undefined);
  const [notice, setNotice] = useState("");
  const [editing, setEditing] = useState<string | null>(null);
  const saved = useRef("");

  const call = useCallback(async (body?: object): Promise<boolean> => {
    const res = await fetch(`/api/projects/${projectId}/cart`, body ? { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(body) } : { cache: "no-store" });
    const data = await res.json().catch(() => null) as { plan?: CartPlan; error?: string } | null;
    if (!res.ok || !data?.plan) { setNotice(data?.error ?? "불러오기 실패"); return false; }
    setPlan(data.plan); setNotice("");
    return true;
  }, [projectId]);

  useEffect(() => { void call(); }, [call, revision]);

  useEffect(() => {
    const onMessage = (event: MessageEvent) => {
      if (event.source !== window || event.origin !== window.location.origin) return;
      const message = event.data as ExtMessage | null;
      if (!message || message.from !== EXT) return;
      if (message.type === "status") setExt(message.status);
      else setNotice(REFUSED_TEXT[message.reason] ?? message.message);
    };
    window.addEventListener("message", onMessage);
    say({ from: PAGE, type: "hello" });
    // 답이 없으면 설치되지 않은 것이다
    const timer = window.setTimeout(() => setExt((now) => (now === undefined ? null : now)), 900);
    return () => { window.removeEventListener("message", onMessage); window.clearTimeout(timer); };
  }, []);

  // 조가 담은 결과를 프로젝트에 적는다(이 프로젝트의 것만, 새로 생긴 것만)
  const live = ext && ext.state.projectId === projectId ? ext.state : null;
  useEffect(() => {
    if (!live?.results.length) return;
    const mark = `${live.jobId}:${live.results.length}`;
    if (saved.current === mark) return;
    saved.current = mark;
    void call({ action: "results", results: live.results });
  }, [live, call]);

  if (!plan) return notice ? <section className={styles.card}><p className={styles.note}>{notice}</p></section> : null;
  if (!plan.jobs.length && !plan.unlinked.length) return null;

  const ready = Boolean(ext?.consent && ext.enabled);
  const busy = ext?.state.phase === "running" || ext?.state.phase === "paused";
  // 목록을 보냈고, 사람이 조의 창에서 '담기'를 누르기를 기다린다
  const asking = ext?.state.phase === "confirm" && live ? live.jobId : null;
  const resultOf = (item: CartPlanItem): CartItemResult | undefined => live?.results.find((r) => r.key === item.key && r.url === item.url) ?? item.result;
  const start = (job: CartPlanJob) => {
    const send: CartJob = jobForExtension(job);
    if (!send.items.length) { setNotice("주소 오류"); return; }
    setNotice("");
    say({ from: PAGE, type: "start", job: send });
  };

  return (
    <section className={styles.card} aria-label="조 장바구니">
      <header className={styles.head}>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/characters/jo/front.webp" alt="" width={36} height={36} />
        <h3>조 장바구니</h3>
        {/* 조가 담을 수 있을 때만 '담은 수/전체'를 센다. 링크로만 살 때는 살 것의 수만 보인다 */}
        <span className={styles.count}>{ready ? `${plan.summary.added}/${plan.summary.parts}` : `${plan.summary.parts}종`}</span>
      </header>

      {/* 설치할 곳이 아직 없으면 아무 말도 하지 않는다(할 수 있는 일이 없는 안내는 두지 않는다). 목록은 가게별 링크로 그대로 쓸 수 있다 */}
      {ext === null && INSTALL_URL && (
        <div className={styles.install}>
          <p>조가 대신 담아 둬요. 결제는 안 해요.</p>
          <a className={styles.main} href={INSTALL_URL} target="_blank" rel="noreferrer noopener">설치</a>
        </div>
      )}
      {ext && !ext.consent && <div className={styles.install}><p>처음 한 번 동의가 필요해요.</p><button className={styles.main} onClick={() => say({ from: PAGE, type: "consent" })}>동의</button></div>}
      {ext && ext.consent && !ext.enabled && <p className={styles.note}>꺼져 있음</p>}

      {live?.pause && (
        <div className={styles.pause} role="status">
          <IconWarn /><b>{live.pause.message}</b>
          <button onClick={() => say({ from: PAGE, type: "resume" })} aria-label="이어서"><IconPlay /></button>
          <button onClick={() => say({ from: PAGE, type: "stop" })} aria-label="그만"><IconClose /></button>
        </div>
      )}
      {notice && <p className={styles.note} role="alert">{notice}</p>}

      {plan.jobs.map((job) => {
        const running = busy && live?.jobId === job.id;
        return (
          <div key={job.id} className={styles.shop}>
            <div className={styles.shopHead}>
              <b>{job.shopName}</b>{job.overseas && <span className={styles.dim}>해외</span>}<span className={styles.dim}>{job.items.length}종</span>
              {job.mode === "cart" && ready && (running
                ? <button className={styles.ghost} onClick={() => say({ from: PAGE, type: "stop" })} aria-label="그만"><IconPause /> {live!.results.length}/{live!.total}</button>
                : asking === job.id ? <span className={styles.dim} role="status">조 창에서 확인</span>
                : <button className={styles.main} disabled={busy} onClick={() => start(job)}>담기</button>)}
            </div>
            {sellerGroups(job.items).map((group) => (
              <div key={group.seller ?? ""}>
                {/* 네이버는 판매자마다 배송이 따로라 판매자별로 묶어 보인다 */}
                {group.seller && <p className={styles.seller}>{group.seller}<span className={styles.dim}>{group.items.length}</span></p>}
                <ul className={styles.items}>
                  {group.items.map((item) => {
                const result = resultOf(item);
                const doing = running && live?.current === item.name && !live.pause;
                return (
                  <li key={item.key}>
                    <div className={styles.row}>
                      <span className={styles.what}>
                      <a href={item.url} target="_blank" rel="noreferrer noopener" className={styles.name} title={item.title}><IconLink /> {item.name}</a>
                      <span className={styles.dim}>{item.qty}개{item.price ? ` · ${item.price}` : item.estKRW != null ? ` · 약 ${(item.estKRW * item.qty).toLocaleString("ko-KR")}원` : ""}</span>
                      </span>
                      {doing ? <span className={`${styles.chip} ${styles.doing}`}>담는 중</span>
                        : result ? <span className={`${styles.chip} ${TONE[result.outcome]}`} title={result.reason}>{result.outcome === "added" && <IconCheck />}{result.outcome === "failed" && result.reason ? result.reason : CART_OUTCOME_LABEL[result.outcome]}</span> : null}
                      <button className={styles.icon} onClick={() => setEditing(editing === item.key ? null : item.key)} aria-label={`${item.name} 다른 상품으로`} title="다른 상품으로" aria-expanded={editing === item.key}><IconPencil /></button>
                    </div>
                    {/* 이 부품이 하는 일 (몇 낱말) */}
                    {item.use && <p className={`${styles.sub} ${styles.use}`}>{item.use}</p>}
                    {item.options.length > 0 && <p className={styles.sub}>{item.options.join(" · ")}</p>}
                    {item.swap && (
                      <p className={styles.sub}>
                        <span className={`${styles.chip} ${item.swap.recheck ? styles.ask : styles.good}`} title={item.swap.verdict?.note}>{item.swap.recheck ? "확인 중" : "확인됨"}</span>
                        <button className={styles.icon} onClick={async () => { if (await call({ action: "swap_undo", swapId: item.swap!.id })) onChange?.(); }} aria-label="되돌리기"><IconUndo /></button>
                      </p>
                    )}
                    {editing === item.key && <SwapForm onSave={async (url) => { const ok = await call({ action: "swap", key: item.key, url }); if (ok) { setEditing(null); onChange?.(); } }} />}
                  </li>
                );
              })}
                </ul>
              </div>
            ))}
          </div>
        );
      })}

      {plan.unlinked.length > 0 && (
        <div className={styles.shop}>
          <div className={styles.shopHead}><b>가게에서 찾기</b><span className={styles.dim}>{plan.unlinked.length}</span></div>
          <p className={styles.dim} data-find-note>상품 하나를 짚지 못한 것들이에요. 누르면 그 가게의 검색 결과가 열려요.</p>
          <ul className={styles.items}>{plan.unlinked.map((part) => <li key={part.key}><div className={styles.row}><span className={styles.what}><a className={styles.name} href={part.find.url} target="_blank" rel="noreferrer noopener" data-unfound title={`'${part.search || part.name}' ${part.find.label}`}><IconLink /> {part.name}</a><span className={styles.dim}>{part.qty}개{part.estKRW != null ? ` · 약 ${(part.estKRW * part.qty).toLocaleString("ko-KR")}원` : ""} · {part.find.label}</span></span></div></li>)}</ul>
        </div>
      )}
    </section>
  );
}

/** 한 가게 안에서 판매자별로 묶는다. 판매자가 없는 가게는 한 묶음이다 */
function sellerGroups(items: CartPlanItem[]): Array<{ seller: string | null; items: CartPlanItem[] }> {
  const groups: Array<{ seller: string | null; items: CartPlanItem[] }> = [];
  for (const item of items) { const seller = item.seller ?? null; const group = groups.find((g) => g.seller === seller); if (group) group.items.push(item); else groups.push({ seller, items: [item] }); }
  return groups.length > 1 || groups[0]?.seller ? groups : [{ seller: null, items }];
}

function SwapForm({ onSave }: { onSave: (url: string) => Promise<void> }) {
  const [url, setUrl] = useState("");
  const [saving, setSaving] = useState(false);
  return (
    <form className={styles.swap} onSubmit={async (event) => { event.preventDefault(); setSaving(true); await onSave(url.trim()); setSaving(false); }}>
      <input type="url" required inputMode="url" placeholder="다른 상품 주소 붙여 넣기" value={url} onChange={(event) => setUrl(event.target.value)} aria-label="다른 상품 주소 붙여 넣기" />
      <button className={styles.main} disabled={saving || !url.trim()}>저장</button>
    </form>
  );
}
