"use client";
import type { LocalProject } from "../lib/project-types";
import { AREAS, ITEM_KINDS, gateState, type IdeaAnalysis } from "../lib/analysis";

// 아이디어 분석: 대장 총평 → 영역별 비율 그래프 → 영역별 항목(불꽃 난이도) → 빌드 시작.
// '첫 대화' 화면 맨 위에 놓인다(app/scope-view.tsx). 데이터는 달그락이 set_project_scope의 analysis로 넣는다.
type Act = (input: Record<string, unknown>) => void;

/** 불꽃 다섯 칸 가운데 n개를 채운다. 읽는 프로그램에는 "난이도 5 중 n"으로 읽힌다 */
export function Flames({ n }: { n: number }) {
  return <span className="flames" role="img" aria-label={`난이도 5 중 ${n}`}>
    {[1, 2, 3, 4, 5].map((i) => <svg key={i} className={i <= n ? "on" : ""} viewBox="0 0 16 16" width="14" height="14" aria-hidden="true" focusable="false">
      <path d="M8.3 1.2c.4 2.2-.6 3.3-1.7 4.5C5.4 7 4 8.400 4 10.600A4 4 0 0 0 8 14.800a4 4 0 0 0 4-4.200c0-1.500-.7-2.700-1.500-3.600-.2 1-.7 1.700-1.400 2 .5-2.600-.1-5.700-.8-7.800Z" />
    </svg>)}
  </span>;
}

export function AnalysisView({ project, analysis, onAction, busy, talk }: { project: LocalProject; analysis: IdeaAnalysis; onAction: Act; busy: boolean; talk: string }) {
  const gate = gateState(project);
  const shown = analysis.areas.filter((a) => a.percent > 0);
  const summary = analysis.areas.map((a) => `${AREAS[a.area].short} ${AREAS[a.area].label} ${a.percent}%`).join(", ");
  return <div className="analysis">
    <section className="an-chief" aria-labelledby="an-chief-title">
      <h4 id="an-chief-title">대장 달그락의 총평</h4>
      <p className="an-level"><span>프로젝트 난이도</span><Flames n={analysis.chief.flames} /><b aria-hidden="true">{analysis.chief.flames} / 5</b></p>
      <p>{analysis.chief.comment}</p>
      <h5>이게 채워지면 더 쉬워져요</h5>
      <ul>{analysis.chief.easierIf.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </section>

    <section aria-labelledby="an-ratio-title">
      <h4 id="an-ratio-title">어떤 개발이 얼마나 들어가나요</h4>
      <p className="muted">전체 개발을 100%로 놓고 영역별로 나눴어요.</p>
      <div className="an-bar" role="img" aria-label={`개발 비율: ${summary}`}>
        {shown.map((a) => <span key={a.area} className={`an-seg an-${a.area}`} style={{ flexGrow: a.percent }} title={`${AREAS[a.area].short} ${AREAS[a.area].label} ${a.percent}%`} />)}
      </div>
      <ul className="an-legend" aria-label="영역별 비율">
        {analysis.areas.map((a) => <li key={a.area} className={a.percent ? "" : "zero"}>
          <i className={`an-dot an-${a.area}`} aria-hidden="true" />
          <span><b>{AREAS[a.area].short}</b> {AREAS[a.area].label}</span>
          <strong>{a.percent}%</strong>
        </li>)}
      </ul>
    </section>

    <section aria-labelledby="an-items-title">
      <h4 id="an-items-title">영역마다 들어가는 것</h4>
      <p className="muted">불꽃이 많을수록 어려운 항목이에요.</p>
      {shown.map((a) => <div className="an-area" key={a.area}>
        <h5><i className={`an-dot an-${a.area}`} aria-hidden="true" /><span><b>{AREAS[a.area].short}</b> {AREAS[a.area].label}</span><strong>{a.percent}%</strong></h5>
        <ul className="an-items">
          {a.items.map((item, i) => <li key={i}>
            <div className="an-item-head"><b>{item.name}</b>{item.kind && <span className="pill">{ITEM_KINDS[item.kind]}</span>}<Flames n={item.flames} /></div>
            <p>{item.desc}</p>
            {item.whyHard && <p className="an-hard">어려운 점: {item.whyHard}</p>}
            {item.easierIf && <p className="an-easier">이게 채워지면 쉬워져요: {item.easierIf}</p>}
          </li>)}
        </ul>
      </div>)}
    </section>

    {gate === "need_person" && <section className="an-start" aria-labelledby="an-start-title">
      <h4 id="an-start-title">이대로 만들기 시작할까요?</h4>
      <p>누르면 위 항목들이 영역별 방(전자회로 · 기구설계 · 소프트웨어 · 제품 디자인)에 작업 카드로 나뉘어 들어가고, 그때부터 달그락이 영역별로 작업해요.</p>
      <p className="muted">바꾸고 싶은 것이 있으면 누르기 전에 {talk} 말해 주세요. 정리를 다시 해 드려요.</p>
      <button className="primary" type="button" disabled={busy} onClick={() => onAction({ action: "build_start" })}>빌드 시작</button>
    </section>}
    {gate === "started" && <p className="an-started">✓ 빌드를 시작했어요. 위 항목들은 영역별 방의 작업 카드로 들어가 있어요.</p>}
  </div>;
}
