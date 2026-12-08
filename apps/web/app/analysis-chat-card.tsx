"use client";
import type { IdeaAnalysis } from "../lib/analysis";
import { analysisCard } from "../lib/analysis-card";
import { Flames } from "./analysis-view";

// 대화 안의 아이디어 분석 카드. 대장이 분석을 저장한 말 바로 아래에 붙는다.
// 저장된 분석(lib/analysis-card.ts)으로만 그린다: 전체 비율 막대 → 영역마다 한 줄(이름·약어, 비율 막대, 난이도 불꽃, 대표 항목) → 전체 난이도와 총평 한 줄.
// 가장 최근 카드만 펼쳐 두고, 앞의 것은 한 줄로 접는다. 그림은 CSS와 작은 SVG(불꽃)뿐이다.

export default function AnalysisChatCard({ analysis, latest, canStart = false, busy = false, onStart, onOpen }: {
  analysis: IdeaAnalysis; latest: boolean;
  /** 사람이 '빌드 시작'을 누를 차례인가(가장 최근 카드에만 단추를 둔다) */
  canStart?: boolean; busy?: boolean; onStart?: () => void;
  /** 작업대의 '첫 대화'(항목 전체)를 연다 */
  onOpen?: () => void;
}) {
  const card = analysisCard(analysis);
  return <details className="an-chat" open={latest}>
    <summary>
      <b>{latest ? "아이디어 분석" : "앞서 본 아이디어 분석"}</b>
      <span className="anc-mini" aria-hidden="true">{card.shown.map((a) => <i key={a.area} className={`an-seg an-${a.area}`} style={{ flexGrow: a.percent }} />)}</span>
      <Flames n={card.overall} />
    </summary>
    <div className="anc-body">
      <p className="anc-overall"><span>전체 난이도</span><Flames n={card.overall} /><b aria-hidden="true">{card.overall} / 5</b></p>
      {card.comment && <p className="anc-comment">{card.comment}</p>}
      <div className="an-bar anc-bar" role="img" aria-label={card.summary}>
        {card.shown.map((a) => <span key={a.area} className={`an-seg an-${a.area}`} style={{ flexGrow: a.percent }}>{a.percent >= 14 ? <em>{a.percent}%</em> : null}</span>)}
      </div>
      <ul className="anc-rows">
        {card.areas.map((a) => <li key={a.area} className={a.percent ? "" : "zero"}>
          <div className="anc-head">
            <i className={`an-dot an-${a.area}`} aria-hidden="true" />
            <span className="anc-name"><b>{a.label}</b> <small>{a.code}</small></span>
            {a.flames > 0 && <Flames n={a.flames} />}
            <strong>{a.percent}%</strong>
          </div>
          <div className="anc-track" aria-hidden="true"><span className={`an-${a.area}`} style={{ width: `${a.percent}%` }} /></div>
          {a.items.length > 0 && <p className="anc-items">{a.items.map((i) => i.name).join(" · ")}{a.more ? ` 외 ${a.more}개` : ""}</p>}
        </li>)}
      </ul>
      <p className="anc-note">불꽃이 많을수록 어려워요. 영역의 불꽃은 그 안에서 가장 어려운 항목 기준이에요.</p>
      {latest && (canStart || onOpen) && <div className="anc-actions">
        {canStart && onStart && <button type="button" className="primary" disabled={busy} onClick={onStart}>빌드 시작</button>}
        {onOpen && <button type="button" className="link-button" onClick={onOpen}>항목 전체 보기</button>}
      </div>}
      {latest && canStart && <p className="anc-note">바꾸고 싶은 것이 있으면 누르기 전에 말해 주세요. 누르면 영역별로 나눠 작업을 시작해요.</p>}
    </div>
  </details>;
}
