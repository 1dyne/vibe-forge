import { costLabel, projectNumbers, weeksLabel } from "./project-numbers";
import type { LocalProject } from "./project-types";
import { researchMarkdown } from "./research";
import { scoutMarkdown } from "./part-scout";
import { AREAS, ITEM_KINDS } from "./analysis";
import { BLOCK_KEYS, BRAIN, MOTION, RECEIPT_KINDS, betterIfBuying, chosenOption, receiptTotals, referenceFindings } from "./scope";

const won = (v: number | null | undefined) => v == null ? "가격 미정" : `${v.toLocaleString("ko-KR")}원`;

/** 작업대 '첫 대화'의 내려받기 파일. 참고 링크의 출처·라이선스는 나중에 공유할 때 그대로 쓴다 */
export function scopeMarkdown(project: LocalProject): string {
  const s = project.scope;
  const numbers = projectNumbers(project);
  const out = [`# ${project.name} · 첫 대화`];
  const a = s?.analysis;
  if (a) {
    out.push(`## 대장 달그락의 총평 · 난이도 5 중 ${a.chief.flames}`, a.chief.comment, `### 이게 채워지면 더 쉬워져요\n${a.chief.easierIf.map((x) => `- ${x}`).join("\n")}`,
      `## 개발 비율\n${a.areas.map((x) => `- ${AREAS[x.area].short} ${AREAS[x.area].label}: ${x.percent}%`).join("\n")}`,
      ...a.areas.filter((x) => x.items.length).map((x) => `### ${AREAS[x.area].short} ${AREAS[x.area].label} (${x.percent}%)\n${x.items.map((i) => `- **${i.name}**${i.kind ? ` (${ITEM_KINDS[i.kind]})` : ""} · 난이도 ${i.flames}/5: ${i.desc}${i.whyHard ? `\n  - 어려운 점: ${i.whyHard}` : ""}${i.easierIf ? `\n  - 이게 채워지면 쉬워져요: ${i.easierIf}` : ""}`).join("\n")}`));
  }
  if (s) {
    out.push(`## 이건 '${s.label}' 급이에요`, s.why, `- ${MOTION[s.motion]}\n- ${BRAIN[s.brain]}\n- ${s.territory.note}`,
      costLabel(numbers) ? `살 것 ${costLabel(numbers)}${weeksLabel(numbers) ? ` · 전체 ${weeksLabel(numbers)}` : ""} · 난이도 ${s.estimate.difficulty}/5` : `대략 ${won(s.estimate.minKRW)} ~ ${won(s.estimate.maxKRW)} · ${s.estimate.weeks} · 난이도 ${s.estimate.difficulty}/5${s.estimate.basis === "assumed" ? " (어림)" : ""}`);
    if (s.risks.length) out.push(`### 조심할 것\n${s.risks.map((r) => `- ${r}`).join("\n")}`);
    if (s.checkAt.length) out.push(`### 공식 기준을 확인할 곳\n${s.checkAt.map((c) => `- ${c.label}: ${c.where.join(" / ")}`).join("\n")}`);
    if (s.nextTier) out.push(`### 한 칸 더 가면: ${s.nextTier.label}\n${s.nextTier.needs.map((n) => `- ${n}`).join("\n")}${s.nextTier.addedKRW != null ? `\n- 더 드는 비용 약 ${won(s.nextTier.addedKRW)}` : ""}`);
    out.push(`## 기능 블록\n${s.blocks.map((b) => `- **${BLOCK_KEYS[b.key]}** (${b.need}): ${chosenOption(b).name}${b.chosen == null ? " — 권고대로" : " — 직접 고름"}${chosenOption(b).usesOwned ? " (가진 부품)" : ""}${betterIfBuying(b) ? ` · 재고가 없다면 권할 것: ${betterIfBuying(b)!.name}` : ""}`).join("\n")}`);
  }
  const research = researchMarkdown(project);
  if (research) out.push(research);
  const scouts = scoutMarkdown(project);
  if (scouts) out.push(scouts);
  const refs = project.references ?? [];
  if (refs.length) out.push(`## 참고 링크 (출처)\n${refs.map((r) => `- [${r.title}](${r.url}) · 원작자 ${r.author ?? "모름"} · 라이선스 ${r.license ?? "모름"} · ${{ as_is: "그대로", modify: `바꿔서: ${r.changes}`, undecided: "방향 미정" }[r.mode]}${referenceFindings(r).length ? `\n  - 확인: ${referenceFindings(r).join(" / ")}` : ""}`).join("\n")}`);
  const receipt = project.buildPlan?.cost.receipt;
  if (receipt?.length) {
    const t = receiptTotals(receipt);
    out.push(`## 최소 비용 영수증\n| 무엇 | 종류 | 얼마 | 왜 / 바꾸면 |\n|---|---|---|---|\n${receipt.map((l) => `| ${l.item}${l.owned ? (l.owned === "card" ? " (가지고 있어요)" : " (가진 것 같아요 · 값 확인)") : ""} | ${RECEIPT_KINDS[l.kind]} | ${l.owned ? `0원 (${won(l.amountKRW)})` : won(l.amountKRW)} | ${l.why}${l.swap ? ` · 바꿀 수 있어요: ${l.swap.to} (−${l.swap.saveKRW.toLocaleString("ko-KR")}원, 대신 ${l.swap.lose})` : ""} |`).join("\n")}\n\n꼭 사야 하는 줄 합계 ${won(t.requiredKRW)}${t.ownedKRW ? ` · 가지고 계신 것 −${won(t.ownedKRW)}` : ""}${t.possibleSaveKRW ? ` · 바꾸면 최대 −${won(t.possibleSaveKRW)}` : ""}`);
  }
  return out.join("\n\n") + "\n";
}
