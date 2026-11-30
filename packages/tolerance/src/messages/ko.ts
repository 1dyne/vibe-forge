import type { Messages, Ctx } from "./types.js";
import type { StackAnalysis } from "../types.js";
import { n2, pct, perBase } from "./format.js";
import { josa } from "./particle.js";
import { findPreset, THERMAL_MATERIALS } from "../presets.js";

const reqText = (a: StackAnalysis) => {
  const q = a.requirement;
  if (!q) return "요구 조건 없음";
  if (q.min != null && q.max != null) return `${n2(q.min)}~${n2(q.max)}mm`;
  if (q.min != null) return `${n2(q.min)}mm 이상`;
  return `${n2(q.max!)}mm 이하`;
};

const q = (s: string) => `‘${s}’`;
const b = (s: string) => `「${s}」`;

/** "틈이 모자라요" / "틈이 너무 커요" for the violated side(s). */
const gapWord = (c: Ctx) => {
  const s = new Set((c.sides ?? []).map((x) => x.side));
  return s.has("min") && s.has("max") ? "틈이 모자라거나 너무 커요" : s.has("max") ? "틈이 너무 커요" : "틈이 모자라요";
};
const firstLabel = (c: Ctx) => c.sides?.[0]?.label ?? c.reqLabel;
/** The requirement's own everyday failure sentence (without full stop), or the generic gap word. */
const sentence1 = (c: Ctx) => c.a.requirement?.failText?.replace(/\.$/, "") ?? gapWord(c);
/** "100개를 만들면 약 10개는 ‘…’을 못 지켜요." or null without a simulation result. */
const howOften = (c: Ctx): string | null => {
  const p = c.a.monteCarlo?.outOfSpec;
  if (p == null || p === 0) return null;
  const { n, base } = perBase(p);
  const count = `${base === 10000 ? "1만 " : base}개를 만들면 약 ${n}개`;
  if (c.a.requirement?.failText) return `${count}가 그래요.`;
  const label = (c.sides?.length ?? 0) > 1 ? null : firstLabel(c);
  return `${count}는 ${label ? `${josa(q(label), "을/를")} 못 지켜요` : "맞지 않아요"}.`;
};

export const ko: Messages = {
  glossary: {
    worstCase: "최악의 경우: 모든 부품이 하필 가장 나쁜 쪽 끝 치수로 만들어졌다고 보고 계산한 값이에요.",
    statistical: "통계로 보면: 실제로는 오차가 서로 조금씩 상쇄되기 때문에, 대부분(약 99.7%)의 조합이 들어오는 범위로 계산한 값이에요.",
    monteCarlo: "시뮬레이션: 컴퓨터로 부품 수만 개를 무작위로 만들어 조립해 보고, 맞지 않는 비율을 센 값이에요."
  },
  evidence(c) {
    const a = c.a; const mc = a.monteCarlo;
    return [
      b(c.title),
      c.reqLabel ? `${q(c.reqLabel)}: 필요 ${reqText(a)}` : `필요 ${reqText(a)}`,
      `설계 치수 그대로 ${n2(a.nominal)}mm`,
      `최악의 경우 ${n2(a.worstCase.min)}~${n2(a.worstCase.max)}mm`,
      `통계(RSS ${a.rss.sigma}σ) ${n2(a.rss.min)}~${n2(a.rss.max)}mm`,
      `수정 RSS(×${a.mrss.factor.toFixed(2)}) ${n2(a.mrss.min)}~${n2(a.mrss.max)}mm`,
      mc ? `시뮬레이션 ${mc.samples}회(시드 ${mc.seed})${mc.outOfSpec != null ? `: ${pct(mc.outOfSpec)} 범위 밖` : ""}` : null
    ].filter(Boolean).join(" · ");
  },
  nominalFails: (c: Ctx) => {
    const t = c.a.requirement?.failText;
    return t ? `설계한 크기 그대로 만들어도 ${t.replace(/\.$/, "")}. 부품을 아무리 정확하게 만들어도 그래요.` : `설계한 크기 그대로 만들어도 ${gapWord(c)}. 이대로는 ${josa(q(firstLabel(c)), "을/를")} 지킬 수 없어요.`;
  },
  fitFails: (c: Ctx) => `${sentence1(c)}. ${howOften(c) ?? "꽤 자주 생기는 문제예요."}`,
  fitFailsSometimes: (c: Ctx) => {
    const p = c.a.monteCarlo?.outOfSpec;
    return `대부분은 괜찮지만, 가끔 ${sentence1(c)}. ${p ? howOften(c) : "부품이 모두 하필 나쁜 쪽으로 만들어질 때만 생기는, 아주 드문 일이에요."}`;
  },
  fix(c) {
    const p = c.plan; const opts: string[] = [];
    const locate = p.handPlaced ? "테이프로 붙이는 대신, 자리를 잡아 주는 턱이나 홈을 출력해 넣어요" : "두 부품이 서로 직접 맞물리게 턱이나 맞춤 핀을 만들어요";
    if (p.suggestAdjustable && p.handPlaced) opts.push(locate);
    if (p.shiftForAll != null && p.shiftForAll !== 0) opts.push(`틈을 ${n2(Math.abs(p.shiftForAll))}mm ${p.shiftForAll > 0 ? "넓히면" : "좁히면"} 모두 맞아요`);
    else if (p.shiftForMost != null && p.shiftForMost !== 0) opts.push(`틈을 ${n2(Math.abs(p.shiftForMost))}mm ${p.shiftForMost > 0 ? "넓히면" : "좁히면"} 대부분 맞아요`);
    if (p.tighten?.feasible) opts.push(`${josa(b(p.tighten.label), "을/를")} 더 정확하게 만들어요(±${n2(p.tighten.fromHalf)} → ±${n2(p.tighten.toHalf)}mm)`);
    if (p.suggestAdjustable && !p.handPlaced) opts.push(locate);
    return opts.slice(0, 2).map((o, i) => (i ? `또는 ${o}` : o) + ".").join(" ");
  },
  suggestedFix(c) {
    const parts = (c.sides ?? []).map((s) => `${n2(s.worstCaseViolation)}mm ${s.side === "min" ? "모자라" : "커"}`);
    const narrow = c.plan.windowTooNarrow ? " 치수 하나만 바꿔서는 해결되지 않아요." : "";
    return `가장 나쁜 경우 틈이 ${parts.join("거나 ")}요.${narrow}`;
  },
  suggestedFixEvidence(c) {
    const p = c.plan;
    return [
      b(c.title),
      ...(c.sides ?? []).map((s) => `${q(s.label)}: 최악의 경우 ${n2(s.worstCaseViolation)}mm ${s.side === "min" ? "모자람" : "넘침"}, 통계(RSS) ${s.rssViolation > 1e-9 ? `${n2(s.rssViolation)}mm ${s.side === "min" ? "모자람" : "넘침"}` : `${n2(-s.rssViolation)}mm 여유`}`),
      p.shiftForAll != null ? `모두 맞게 하려면 틈 ${p.shiftForAll >= 0 ? "+" : ""}${n2(p.shiftForAll)}mm` : "틈을 옮겨서는 모두 맞출 수 없음",
      p.shiftForMost != null ? `대부분 맞게 하려면 틈 ${p.shiftForMost >= 0 ? "+" : ""}${n2(p.shiftForMost)}mm` : null,
      p.tighten ? `${b(p.tighten.label)} ±${n2(p.tighten.fromHalf)} → ±${n2(p.tighten.toHalf)}mm${p.tighten.feasible ? "" : " (이것만으로는 부족)"}` : null,
      p.windowTooNarrow ? "허용 범위가 부품 오차의 합보다 좁음" : null
    ].filter(Boolean).join(" · ");
  },
  topContributor: (c) => {
    const t = c.a.contributions[0]!;
    return `${b(c.title)}에서 틈을 가장 많이 흔드는 것은 ${josa(b(t.label), "이에요/예요")}(오차 합의 ${Math.round(t.worstCaseShare * 100)}%). 여기를 정밀하게 하거나 조절할 수 있게 하면 효과가 가장 커요.`;
  },
  topContributorEvidence: (c) => c.a.contributions.slice(0, 4).map((x) => `${x.label} ±${n2(x.worstCaseMm)}mm (${Math.round(x.worstCaseShare * 100)}%)`).join(" · "),
  assumed: (c, count, notes) => {
    const parts: string[] = [];
    if (count) parts.push(`공차 ${count}개는 확인된 자료가 아니라 가정값이에요`);
    if (notes.length) parts.push(`치수를 만들 때 ${notes.length}가지를 가정했어요`);
    return `${b(c.title)}: ${parts.join(". 또 ")}. 실물을 재거나 자료를 확인하면 결과가 바뀔 수 있어요.`;
  },
  assumedEvidence: (_c, items, notes) => [...items.map((i) => `${i.label}: ${i.basis}`), ...notes].join(" · "),
  basisName: (basis) => {
    if (basis.startsWith("thermal:")) {
      const m = THERMAL_MATERIALS.find((x) => `thermal:${x.id}` === basis);
      return m ? `${m.titleKo} 열팽창 계수` : "입력한 열팽창 계수";
    }
    return findPreset(basis)?.titleKo ?? basis;
  }
};
