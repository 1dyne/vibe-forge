import type { BuildPlan, MakerProfile } from "./project-types";
import { ownedCounts, ownedHits } from "./owned-parts";
import type { ReceiptLine } from "./scope";

// 설계도 비용을 "전체 / 이미 가진 것 / 살 것"으로 나눈다. 달그락 규칙은 "가진 부품은 사라고 하지 않고
// 비용에서 뺀다"인데, 예전 서버 합계(totalKRW)와 예산 판정은 가진 부품을 빼지 않았다.
// - totalKRW: 설계에 드는 전체(부품 + 처음 한 번 드는 도구). 예전과 같은 뜻.
// - ownedKRW: 그중 이미 가진 것의 금액. owned에 줄마다(부품 카드로 확실 card / 이름만 겹쳐 확인 필요 name).
// - toBuyKRW: 살 것 = totalKRW − ownedKRW. 예산 판정(verdict)은 이것으로 한다.
// 가진 수량을 앞 줄부터 써 나간다(ownedHits) — LED 하나를 가진 사람에게 LED 두 줄이 모두 '가짐'이 되지 않게.

/** estPriceKRW: 가진 만큼의 금액(한 개 값 × 가진 수). needQty·ownedQty·buyQty: 여러 개 드는 줄에서 필요한 수·가진 수·사야 하는 수 (예전 기록에는 없고, 없으면 다 가진 것으로 읽는다) */
export type OwnedLine = { item: string; estPriceKRW: number | null; certainty: "card" | "name"; ownedName: string; needQty?: number; ownedQty?: number; buyQty?: number };

/** 설계도 한 줄의 금액: estPriceKRW는 한 개 값이고, 같은 것을 여러 개 쓰면 qty를 곱한다(센서 노드 6개 등). 값을 모르면 null 그대로 */
export const moduleLineKRW = (m: { estPriceKRW: number | null; qty?: number }): number | null => m.estPriceKRW == null ? null : m.estPriceKRW * (m.qty ?? 1);

export function splitPlanCost(plan: Pick<BuildPlan, "modules" | "setupItems" | "board">, profile: Pick<MakerProfile, "ownedParts"> | null | undefined) {
  const items = [
    ...plan.modules.map((m) => ({ item: m.part, price: moduleLineKRW(m), unit: m.estPriceKRW, qty: m.qty ?? 1, catalogId: plan.board.catalogId && m.part === plan.board.model ? plan.board.catalogId : null })),
    ...(plan.setupItems ?? []).map((s) => ({ item: s.item, price: s.estPriceKRW, unit: s.estPriceKRW, qty: 1, catalogId: null }))
  ];
  // 여러 개 쓰는 줄은 가진 수만큼만 빼고, 모자란 개수는 사는 것으로 센다(6개 필요한데 2개 있으면 4개 값이 살 것에 남는다)
  const counts = ownedCounts(profile, items.map((x) => ({ catalogId: x.catalogId, model: x.item, qty: x.qty })));
  const owned: OwnedLine[] = [];
  items.forEach((x, i) => { const c = counts[i]; if (c.hit && c.have > 0) owned.push({ item: x.item, estPriceKRW: x.unit == null ? null : x.unit * c.have, certainty: c.hit.certainty, ownedName: c.hit.part.name, ...(x.qty > 1 ? { needQty: c.need, ownedQty: c.have, buyQty: c.buy } : {}) }); });
  const totalKRW = items.reduce((sum, x) => sum + (x.price ?? 0), 0);
  const ownedKRW = owned.reduce((sum, x) => sum + (x.estPriceKRW ?? 0), 0);
  return { totalKRW, ownedKRW, toBuyKRW: totalKRW - ownedKRW, owned };
}

export function verdictFor(toBuyKRW: number, budgetKRW: number | null): BuildPlan["cost"]["verdict"] {
  return budgetKRW == null ? "unknown" : toBuyKRW > budgetKRW ? "over" : toBuyKRW > budgetKRW * 0.85 ? "tight" : "within";
}

/** 영수증의 부품·도구 줄 가운데 이미 가진 것에 표시를 단다(화면은 "가지고 있어요 · 0원"으로 보인다) */
export function markOwnedReceipt(receipt: ReceiptLine[], profile: Pick<MakerProfile, "ownedParts"> | null | undefined): ReceiptLine[] {
  const buyable = receipt.map((line) => ["part", "setup", "tool"].includes(line.kind));
  const hits = ownedHits(profile, receipt.map((line, i) => ({ model: buyable[i] ? line.item : "" })));
  return receipt.map((line, i) => {
    const { owned: _old, ...rest } = line;
    return buyable[i] && hits[i] ? { ...rest, owned: hits[i]!.certainty } : rest;
  });
}

/** 저장된 설계도의 비용을 지금 가진 부품으로 다시 나눈다(가진 부품 목록이 바뀌었을 때) */
export function recostPlan(plan: BuildPlan, profile: Pick<MakerProfile, "ownedParts" | "budgetKRW"> & { budgetOff?: boolean }): BuildPlan["cost"] {
  const split = splitPlanCost(plan, profile);
  const budgetKRW = profile.budgetKRW ?? null;
  return { ...plan.cost, ...split, budgetKRW, verdict: verdictFor(split.toBuyKRW, budgetKRW), ...(plan.cost.receipt?.length ? { receipt: markOwnedReceipt(plan.cost.receipt, profile) } : {}) };
}
