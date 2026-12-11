import type { LocalProject } from "../lib/project-types";
import { SCOUT_DISCLAIMER, SCOUT_MEETS, SCOUT_STATUS, SCOUT_STOCK, claimExpired, type PartScout } from "../lib/part-scout";

// '첫 대화' 화면의 부품 조사 목록. 대장이 올린 요청과, 조사하는 쪽(사용자의 다른 AI 비서 등)이 돌려준 결과를 보여 준다.
// 데이터는 request_part_scout·claim_part_scout·submit_part_scout 도구가 넣는다(lib/part-scout.ts). 주문은 사람이 한다.
const safeHref = (url: string) => /^https?:\/\//i.test(url) ? url : undefined;
const when = (iso: string) => iso.slice(0, 16).replace("T", " ").replaceAll("-", ".");
const won = (value: number | null) => value == null ? "가격 모름" : `${value.toLocaleString("ko-KR")}원`;
const shown = (s: PartScout) => claimExpired(s) ? "pending" as const : s.status;

export function PartScoutView({ project }: { project: LocalProject }) {
  const scouts = (project.partScouts ?? []).filter((s) => s.status !== "cancelled");
  if (!scouts.length) return null;
  return <section className="scout-view" aria-labelledby="scout-title">
    <h4 id="scout-title">부품 조사</h4>
    <p className="research-warn" role="note">ⓘ {SCOUT_DISCLAIMER}</p>
    {[...scouts].reverse().map((scout) => { const status = shown(scout); return <article className="research-brief scout" key={scout.id}>
      <header>
        <b><span className={`pill scout-${status}`}>{SCOUT_STATUS[status]}</span> {scout.items.map((item) => `${item.name} ×${item.qty}`).join(", ")}</b>
        <span className="muted">{when(scout.createdAt)}에 올림{status === "processing" && scout.claimedBy ? ` · ${scout.claimedBy}이(가) 조사하고 있어요` : ""}{status === "pending" ? " · 조사하는 비서가 가져가기를 기다려요" : ""}{scout.result ? ` · ${scout.result.by}이(가) ${when(scout.result.checkedAt)}(UTC)에 조사` : ""}</span>
      </header>
      {scout.items.some((item) => item.specs.length) && <ul className="scout-specs">{scout.items.filter((item) => item.specs.length).map((item) => <li key={item.name}><b>{item.name}</b>: {item.specs.join(" · ")}</li>)}</ul>}
      {status === "failed" && <p className="research-health">조사하지 못했어요: {scout.failedReason ?? "이유가 적히지 않았어요"}</p>}
      {scout.result && (scout.result.candidates.length
        ? <div className="scout-table-wrap"><table className="scout-table">
          <thead><tr><th>부품</th><th>상품</th><th>판매처</th><th>개당</th><th>재고</th><th>조건</th></tr></thead>
          <tbody>{scout.result.candidates.map((c, i) => <tr key={i}>
            <td>{c.item}</td>
            <td>{safeHref(c.url) ? <a href={safeHref(c.url)} target="_blank" rel="noopener noreferrer nofollow">{c.product}</a> : c.product}{c.note && <span className="muted scout-note">{c.note}</span>}</td>
            <td>{c.merchant}{c.shipping && <span className="muted scout-note">{c.shipping}</span>}</td>
            <td>{won(c.priceKRW)}</td>
            <td>{SCOUT_STOCK[c.stock]}</td>
            <td>{SCOUT_MEETS[c.meets]}</td>
          </tr>)}</tbody>
        </table></div>
        : <p className="muted">찾은 후보가 없어요.</p>)}
      {scout.result && scout.result.notFound.length > 0 && <div className="research-missing"><h5>찾지 못한 것</h5><ul>{scout.result.notFound.map((line, i) => <li key={i}>{line}</li>)}</ul></div>}
      {scout.result?.notes && <p className="muted research-note">{scout.result.notes}</p>}
    </article>; })}
  </section>;
}
