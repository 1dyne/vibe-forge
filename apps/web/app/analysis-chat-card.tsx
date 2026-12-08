"use client";
import type { AnalysisCard } from "../lib/analysis-card";
import { Flames } from "./analysis-view";

// 아이디어 분석 그림: 전체 난이도 → 전체 비율 막대 → 영역마다 한 줄(이름·약어, 비율 막대, 난이도 불꽃, 대표 항목).
// 예전에는 대화 안의 카드였다. 지금은 '설계 정리' 문서의 분석 구역에 그린다(app/design-doc-view.tsx). 대화에는 칩만 남는다.
// 저장된 분석(lib/analysis-card.ts)으로만 그린다. 그림은 CSS와 작은 SVG(불꽃)뿐이다.

export default function AnalysisGraph({ card }: { card: AnalysisCard }) {
  return <div className="an-chat an-doc">
    <div className="anc-body">
      <p className="anc-overall"><span>전체 난이도</span><Flames n={card.overall} /><b aria-hidden="true">{card.overall} / 5</b></p>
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
      <p className="anc-note">불꽃이 많을수록 어려워요.</p>
    </div>
  </div>;
}
