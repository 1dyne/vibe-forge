"use client";
import type { LocalProject } from "../lib/project-types";
import { isOverseasUrl } from "../lib/cart-shops";
import { PART_STATUS_LABEL, deliveryLabel, partsList, partsSummaryText, type PartRow } from "../lib/parts-list";

// 부품 한눈에 보기: 무엇을 · 몇 개 · 어디서. 사러 가기 전에 보는 화면이라, 서랍에 있는 것을
// 또 사게 하지 않고(가진 것 표시), 링크는 달그락이 실제로 확인해 적어 둔 것만 보인다.
// 회로가 있으면 구매 상태를 회로 부품에 적고(workflow.purchases), 회로 전이면 배송 기록에 적는다
// (board.real.deliveries). 어느 쪽이든 달그락들이 다음 대화에서 읽는다.

const won = (n: number) => `${n.toLocaleString("ko-KR")}원`;

export default function PartsView({ project, busy, onAction, onBoard, compact = false, onOpen }: {
  project: LocalProject; busy: boolean;
  onAction: (input: Record<string, unknown>) => void;
  onBoard?: (body: Record<string, unknown>) => Promise<void> | void;
  /** true = 작업대 첫 화면에 얹는 짧은 표(부품 · 수량 · 살 곳만) */
  compact?: boolean;
  onOpen?: () => void;
}) {
  const list = partsList(project);
  const s = list.summary;
  if (!list.rows.length && !list.otherSources.length) return null;

  const mark = (row: PartRow, status: "ordered" | "received" | "problem" | "needed") => {
    if (row.ref) { onAction({ action: "purchase", ref: row.ref, status }); return; }
    if (status === "needed") return;
    void onBoard?.({ action: "delivery", label: deliveryLabel(row.name), status: status === "received" ? "arrived" : status });
  };
  const qty = (row: PartRow) => row.builtInto ? "사지 않아요" : row.status === "owned" ? `${row.need}개 · 가진 것` : row.have > 0 ? `${row.buy}개 사기 (${row.need}개 중 ${row.have}개 있음)` : `${row.need}개`;
  const shop = (row: PartRow) => row.sources[0]
    ? <><a href={row.sources[0].url} target="_blank" rel="noreferrer noopener">{row.sources[0].title}</a>{!row.sources[0].doc && isOverseasUrl(row.sources[0].url) && <small> 해외</small>}</>
    : row.where || "아직 못 찾았어요";

  if (compact) return <section className="status-block parts-block" aria-label="부품">
    <h3>부품 <small>{partsSummaryText(s)}</small></h3>
    <table className="parts-mini"><thead><tr><th>부품</th><th>수량</th><th>살 곳</th></tr></thead><tbody>
      {list.rows.map((row) => <tr key={row.key} className={"part-" + row.status}>
        <td>{row.name}</td>
        <td>{row.status === "owned" ? "있음" : `${row.buy}개`}{row.status !== "needed" && row.status !== "owned" && <em>{PART_STATUS_LABEL[row.status]}</em>}</td>
        <td>{row.status === "owned" ? "-" : shop(row)}{row.status !== "owned" && row.sources[0]?.price && <small>{row.sources[0].price}</small>}</td>
      </tr>)}
    </tbody></table>
    {onOpen && <button className="parts-open" onClick={onOpen}>가격 · 구매처 전체 보기{list.otherSources.length ? ` (찾아 둔 다른 후보 ${list.otherSources.reduce((n, o) => n + o.sources.length, 0)}개)` : ""}</button>}
  </section>;

  return <div className="parts-view">
    <h3>부품목록</h3>
    <p className="notice">{partsSummaryText(s)}{s.toBuy > 0 && (s.buyKRW > 0 || s.unpriced > 0) ? ` · 살 것 어림 ${won(s.buyKRW)}${s.unpriced ? ` + 값을 모르는 것 ${s.unpriced}종` : ""}` : ""}</p>
    {list.stage === "plan" && <p className="muted">회로를 그리기 전의 목록이에요. 회로가 정해지면 바뀔 수 있어요. 한 개 값은 달그락의 어림값이고, 링크 옆의 값은 찾아본 날의 값이에요. 사기 전에 다시 확인해 주세요.</p>}
    <table className="bom-table parts-table"><thead><tr><th>부품 / 하는 일</th><th>수량</th><th>어디서</th><th>상태</th></tr></thead><tbody>
      {list.rows.map((row) => <tr key={row.key} className={row.status === "owned" ? "bom-owned" : ""}>
        <td>
          {row.ref && <small>{row.ref}</small>}
          <strong>{row.name}</strong>
          <p>{row.use}</p>
          {row.builtInto && <small className="owned-maybe">{row.builtInto}에 들어 있어요 · 따로 사지 않아요</small>}
          {row.ownedMaybe && <small className="owned-maybe">가진 것 같아요 · ‘{row.ownedMaybe}’이 같은 것인지 확인해 주세요</small>}
        </td>
        <td className="parts-qty">
          <b>{qty(row)}</b>
          {row.unitKRW != null && row.status !== "owned" && <small>한 개 약 {won(row.unitKRW)}{row.buy > 1 ? ` · 합 ${won(row.unitKRW * row.buy)}` : ""}</small>}
        </td>
        <td>
          {row.where && <p className="parts-where">{row.where}</p>}
          {row.sources.map((src) => <div className="part-source" key={src.url}>
            <a href={src.url} target="_blank" rel="noreferrer noopener">{src.title}</a>{!src.doc && isOverseasUrl(src.url) && <> · 해외</>}{src.price && <> · {src.price}</>} <small>{src.checkedAt.slice(0, 10)} 확인</small>
            {src.note && <details className="parts-note"><summary>달그락의 메모</summary>{src.note}</details>}
          </div>)}
          {!row.sources.length && row.search && row.status !== "owned" && <small className="parts-search">찾을 때: {row.search}</small>}
        </td>
        <td>
          {row.when && row.when.verdict !== "owned" && <span className={`buy-when buy-${row.when.verdict}`} title={row.when.reason}>{row.when.label}</span>}
          {row.builtInto ? <span className="owned-yes">들어 있어요</span> : row.status === "owned" ? <span className="owned-yes">가지고 있어요</span>
            : row.ref
              ? <select aria-label={`${row.name} 구매 상태`} value={row.status} disabled={busy} onChange={(e) => mark(row, e.target.value as "needed")}>
                  <option value="needed">살 것</option><option value="ordered">주문함</option><option value="received">받았어요</option><option value="problem">문제 있음</option>
                </select>
              : <span className="parts-mark">
                  <b className={"parts-state parts-state-" + row.status}>{PART_STATUS_LABEL[row.status]}{row.expectedAt ? ` · ${row.expectedAt.slice(5, 10).replace("-", "/")} 예정` : ""}</b>
                  {row.status === "needed" && <button className="mini" disabled={busy || !onBoard} onClick={() => mark(row, "ordered")}>주문했어요</button>}
                  {row.status !== "received" && <button className="mini" disabled={busy || !onBoard} onClick={() => mark(row, "received")}>{row.status === "needed" ? "이미 받았어요" : "도착했어요"}</button>}
                </span>}
        </td>
      </tr>)}
    </tbody></table>
    {(list.tools.length > 0 || list.maybe.length > 0) && <section className="parts-others">
      {list.tools.length > 0 && <><h4>도구 · 처음 한 번 드는 것</h4>
        <ul>{list.tools.map((t) => <li key={t.name}><strong>{t.name}</strong>{t.unitKRW != null && <> · 약 {won(t.unitKRW)}</>} <small>{t.why}</small></li>)}</ul>
        <p className="muted">가지고 있으면 준비하기의 ‘도구’에서 ‘있어요’를 눌러 주세요. 합계에서 빠져요.</p></>}
      {list.maybe.length > 0 && <><h4>따로 사야 할 수 있음</h4>
        <ul>{list.maybe.map((m) => <li key={m.item}><strong>{m.item}</strong> <small>{m.claim}</small></li>)}</ul></>}
    </section>}
    {list.otherSources.length > 0 && <section className="parts-others">
      <h4>그 밖에 찾아 둔 구매처</h4>
      <p className="muted">위 표의 어느 줄과 같은 물건인지 확인되지 않은 것들이에요(견줘 본 다른 후보 포함).</p>
      <ul>{list.otherSources.map((o) => <li key={o.ref}><small>{o.ref}</small>{o.sources.map((src) => <div className="part-source" key={src.url}>
        <a href={src.url} target="_blank" rel="noreferrer noopener">{src.title}</a>{!src.doc && isOverseasUrl(src.url) && <> · 해외</>}{src.price && <> · {src.price}</>} <small>{src.checkedAt.slice(0, 10)} 확인</small>
        {src.note && <details className="parts-note"><summary>달그락의 메모</summary>{src.note}</details>}
      </div>)}</li>)}</ul>
    </section>}
  </div>;
}
