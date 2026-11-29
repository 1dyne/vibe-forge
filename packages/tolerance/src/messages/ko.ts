import type { Messages, Ctx } from "./types.js";
import type { StackAnalysis } from "../types.js";
import { n2, pct, perBase } from "./format.js";

const reqText = (a: StackAnalysis) => {
  const q = a.requirement;
  if (!q) return "요구 조건 없음";
  if (q.min != null && q.max != null) return `${n2(q.min)}~${n2(q.max)}mm`;
  if (q.min != null) return `${n2(q.min)}mm 이상`;
  return `${n2(q.max!)}mm 이하`;
};

const mcSentence = (a: StackAnalysis) => {
  const p = a.monteCarlo?.outOfSpec;
  if (p == null) return "";
  return p === 0 ? " 시뮬레이션에서는 맞지 않는 경우가 나오지 않았어요." : (() => { const { n, base } = perBase(p); return ` 시뮬레이션으로 ${base === 10000 ? "1만 " : base}개를 만들면 약 ${n}개가 맞지 않아요.`; })();
};

export const ko: Messages = {
  glossary: {
    worstCase: "최악의 경우: 모든 부품이 하필 가장 나쁜 쪽 끝 치수로 만들어졌다고 보고 계산한 값이에요.",
    statistical: "통계로 보면: 실제로는 오차가 서로 조금씩 상쇄되기 때문에, 대부분(약 99.7%)의 조합이 들어오는 범위로 계산한 값이에요.",
    monteCarlo: "시뮬레이션: 컴퓨터로 부품 수만 개를 무작위로 만들어 조립해 보고, 맞지 않는 비율을 센 값이에요."
  },
  evidence(a) {
    const mc = a.monteCarlo;
    return [
      `공칭 틈 ${n2(a.nominal)}mm`,
      `최악의 경우 ${n2(a.worstCase.min)}~${n2(a.worstCase.max)}mm`,
      `통계(RSS ${a.rss.sigma}σ) ${n2(a.rss.min)}~${n2(a.rss.max)}mm`,
      `수정 RSS(×${a.mrss.factor.toFixed(2)}) ${n2(a.mrss.min)}~${n2(a.mrss.max)}mm`,
      mc ? `시뮬레이션 ${mc.samples}회(시드 ${mc.seed})${mc.outOfSpec != null ? `: ${pct(mc.outOfSpec)} 범위 밖` : ""}` : null,
      `필요 ${reqText(a)}`
    ].filter(Boolean).join(" · ");
  },
  fitFails: (c: Ctx) =>
    `「${c.title}」에서 ‘${c.reqLabel}’이(가) 지켜지지 않아요. 최악의 경우는 물론 통계로 봐도 틈이 ${n2(c.a.rss.min)}~${n2(c.a.rss.max)}mm라서 필요한 ${reqText(c.a)}를 벗어나요.${mcSentence(c.a)}`,
  fitFailsSometimes: (c: Ctx) =>
    `「${c.title}」: 대부분은 맞지만, 일부는 맞지 않아요. 통계로 보면 틈이 ${n2(c.a.rss.min)}~${n2(c.a.rss.max)}mm${c.rssOk === false ? "(측정 불확실성 안쪽)" : "라 괜찮은데"}, 최악의 경우에는 ${n2(c.a.worstCase.min)}~${n2(c.a.worstCase.max)}mm까지 가서 ‘${c.reqLabel}’(${reqText(c.a)})를 벗어나요.${mcSentence(c.a)}`,
  fix(c) {
    const p = c.plan; const out: string[] = []; let option = false;
    if (p.shiftForAll != null && p.shiftForAll !== 0) { out.push(p.shiftForAll > 0 ? `틈을 ${n2(p.shiftForAll)}mm 넓히면 모두 맞아요` : `틈을 ${n2(-p.shiftForAll)}mm 좁히면 모두 맞아요`); option = true; }
    if (p.shiftForMost != null && p.shiftForMost !== 0 && p.shiftForMost !== p.shiftForAll) { out.push(`${n2(Math.abs(p.shiftForMost))}mm만 ${p.shiftForMost > 0 ? "넓혀도" : "좁혀도"} 대부분 맞아요`); option = true; }
    if (p.windowTooNarrow) out.push("허용 범위가 부품 오차의 합보다 좁아서, 치수를 옮기는 것만으로는 해결되지 않아요");
    if (p.tighten?.feasible) { out.push(`${option ? "또는 " : ""}「${p.tighten.label}」의 오차를 ±${n2(p.tighten.fromHalf)}mm에서 ±${n2(p.tighten.toHalf)}mm로 줄여요`); option = true; }
    if (p.suggestAdjustable) out.push(p.handPlaced
      ? "손으로 붙이는 테이프 대신 자리를 잡아 주는 홈(슬롯)이나 턱을 출력해 넣거나, 긴 구멍과 나사처럼 조립할 때 위치를 맞출 수 있는 결합으로 바꾸는 것이 더 확실해요"
      : "오차가 여러 단계로 쌓이지 않게 두 부품을 서로 직접 맞추는 턱·맞춤 핀을 만들거나, 긴 구멍과 나사처럼 조립할 때 위치를 맞출 수 있는 결합으로 바꿔요");
    return out.join(". ") + (out.length ? "." : "");
  },
  topContributor: (c) => {
    const t = c.a.contributions[0]!;
    return `「${c.title}」에서 틈을 가장 많이 흔드는 것은 「${t.label}」이에요(오차 합의 ${Math.round(t.worstCaseShare * 100)}%). 여기를 정밀하게 하거나 조절할 수 있게 하면 효과가 가장 커요.`;
  },
  topContributorEvidence: (c) => c.a.contributions.slice(0, 4).map((x) => `${x.label} ±${n2(x.worstCaseMm)}mm (${Math.round(x.worstCaseShare * 100)}%)`).join(" · "),
  suggestedFix: (c) => `「${c.title}」을(를) 고치는 방법: ${ko.fix(c)}`,
  assumed: (c, ids) => `「${c.title}」의 공차 ${ids.length}개는 확인된 자료가 아니라 가정값이에요. 실물을 재거나 자료를 확인하면 결과가 바뀔 수 있어요.`,
  assumedEvidence: (_c, items) => items.map((i) => `${i.id}: ${i.basis}`).join(" · ")
};

