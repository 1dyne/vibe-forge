import { AREAS, type AnalysisItem, type AreaKey, type Flames, type IdeaAnalysis } from "./analysis";
import type { ChatMessage } from "./project-types";

// 대화 안에 그리는 아이디어 분석 카드의 데이터. 글(모델이 쓴 답)을 읽어 내지 않고, 저장된 분석(set_project_scope의 analysis)만 쓴다.
// 화면은 app/analysis-chat-card.tsx. 여기는 계산만 한다(브라우저와 테스트가 같이 읽는다).
//
// 어느 말이 분석을 싣고 있나: set_project_scope가 분석을 저장할 때 대장의 말을 대화에 한 줄 남기고, 그 말에 분석의 사본을 붙인다
// (message.analysis). 도구가 직접 붙이므로 커넥터·연결 앱·웹 안의 AI 세 경로가 똑같이 된다.
// 사본이 없는 예전 기록은 "분석을 저장한 시각에 대장이 남긴 말"을 찾아 지금의 분석으로 그린다(가장 최근 분석 하나만).

export type CardArea = {
  area: AreaKey;
  /** 쉬운 이름과 약어: 전자 회로 · HW-EE */
  label: string; code: string;
  percent: number;
  /** 이 영역의 난이도: 들어가는 항목 중 가장 어려운 것의 불꽃 수. 항목이 없으면 0 */
  flames: 0 | Flames;
  /** 대표 항목(어려운 것부터 세 개까지)과 나머지 개수 */
  items: Array<{ name: string; flames: Flames }>;
  more: number;
};
export type AnalysisCard = {
  /** 네 영역 전부(0%인 영역도 순서대로) */
  areas: CardArea[];
  /** 그래프에 그릴 영역(0%는 뺀다) */
  shown: CardArea[];
  overall: Flames;
  comment: string;
  /** 읽는 프로그램에 들려줄 한 줄 */
  summary: string;
};

export const KEY_ITEMS = 3;

const hardestFirst = (items: AnalysisItem[]) => items.map((item, index) => ({ item, index })).sort((a, b) => b.item.flames - a.item.flames || a.index - b.index).map((x) => x.item);

/** 총평의 첫 문장(카드에는 한 줄만 싣는다). 문장이 너무 길면 자른다 */
export function oneLine(comment: string, max = 110): string {
  const text = comment.replace(/\s+/g, " ").trim();
  const first = text.match(/^.+?[.!?](?=\s|$)/)?.[0] ?? text;
  return first.length > max ? `${first.slice(0, max - 1)}…` : first;
}

export function analysisCard(analysis: IdeaAnalysis): AnalysisCard {
  const areas: CardArea[] = analysis.areas.map((a) => {
    const sorted = hardestFirst(a.items);
    return {
      area: a.area, label: AREAS[a.area].label, code: AREAS[a.area].short, percent: a.percent,
      flames: (sorted[0]?.flames ?? 0) as CardArea["flames"],
      items: sorted.slice(0, KEY_ITEMS).map((i) => ({ name: i.name, flames: i.flames })),
      more: Math.max(0, sorted.length - KEY_ITEMS)
    };
  });
  const shown = areas.filter((a) => a.percent > 0);
  return {
    areas, shown, overall: analysis.chief.flames, comment: oneLine(analysis.chief.comment),
    summary: `개발 비율: ${shown.map((a) => `${a.label} ${a.code} ${a.percent}%, 난이도 5 중 ${a.flames}`).join(" · ")}. 전체 난이도 5 중 ${analysis.chief.flames}.`
  };
}

type Carrier = Pick<ChatMessage, "id" | "role" | "createdAt" | "agent" | "channel" | "analysis">;

/**
 * 대화의 어느 말 아래에 분석 카드를 그릴지. 말의 id → { 그릴 분석, 가장 최근 것인가 }.
 * 가장 최근 카드만 펼치고 앞의 것은 접는다(긴 대화에서 같은 그래프가 화면을 채우지 않게).
 */
export function analysisCarriers(messages: Carrier[], current: IdeaAnalysis | null | undefined): Map<string, { analysis: IdeaAnalysis; latest: boolean }> {
  const found: Array<{ id: string; analysis: IdeaAnalysis }> = [];
  for (const m of messages) if (m.role === "assistant" && m.analysis?.areas?.length) found.push({ id: m.id, analysis: m.analysis });
  // 사본이 붙기 전에 저장된 분석: 저장한 시각에 대장이 메인 방에 남긴 말이 그 말이다
  if (current && !found.some((f) => f.analysis.updatedAt === current.updatedAt)) {
    const legacy = messages.find((m) => m.role === "assistant" && !m.analysis && (m.agent ?? "chief") === "chief" && (m.channel ?? "main") === "main" && m.createdAt === current.updatedAt);
    if (legacy) found.push({ id: legacy.id, analysis: current });
  }
  const order = new Map(messages.map((m, i) => [m.id, i]));
  found.sort((a, b) => (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));
  return new Map(found.map((f, i) => [f.id, { analysis: f.analysis, latest: i === found.length - 1 }]));
}
