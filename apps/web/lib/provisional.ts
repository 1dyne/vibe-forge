import type { LocalProject } from "./project-types";
import { findCard, splitUnknowns } from "./parts/catalog";

// '바뀔 수 있어요' 스티커 (사용자 요청 2026-11-11): 정해지지 않은 것이 있어도 설계를 멈추지 않고,
// 그 대신 결과물에 스티커를 붙여 빌드하면서 바뀔 부분이 있다는 걸 바로 알게 한다.
// level "low"는 낮은 단계 표시다. 설계 판단은 되는데 실물을 재서 채워야 하는 것(치수)만 여기에 둔다.
export type Provisional = { key: "housing" | "parts" | "dimensions" | "power" | "tests"; label: string; detail: string; level?: "low" };

const BATTERY = /BAT|배터리|전지|LiPo|리튬|18650|cell/i;
const BATTERY_CARD = /배터리|전지|LiPo|리튬|18650|충전|PiSugar/i;
/**
 * 설계에 전지가 있는가. 전원 종류의 부품이 다 전지는 아니다: USB 어댑터, USB-C 전원 단자, 강압·승압 모듈은 콘센트로 쓰는 물건에도 있다.
 * 전지·충전 모듈일 때만 전지가 있다고 본다(전지가 없는 물건에 배터리 수명·충전 확인을 보이지 않게).
 */
export function hasBatteryPart(components: Array<{ ref: string; type: string; valueOrModel: string; catalogId?: string | null }>): boolean {
  return components.some((c) => {
    if (BATTERY.test(c.ref) || BATTERY.test(c.type) || BATTERY.test(c.valueOrModel)) return true;
    const card = findCard(c.catalogId);
    return card?.type === "power" && BATTERY_CARD.test(`${card.model} ${(card.aliases ?? []).join(" ")}`);
  });
}

export function provisionalReasons(project: LocalProject | null | undefined): Provisional[] {
  if (!project) return [];
  const out: Provisional[] = [];
  const comps = project.build?.blueprint.components ?? [];
  if ((project.productForm || project.buildPlan) && !project.housing)
    out.push({ key: "housing", label: "하우징 미정", detail: "하우징을 무엇으로 만들지 아직 안 정했어요. 부품 배치·치수·고정 방법이 바뀔 수 있어요." });
  const cards = comps.map((c) => findCard(c.catalogId));
  // 출처 원문을 열지 못한 카드: 카드 전체가 미검증이다.
  const unverified = cards.filter((card) => card && !card.verifiedAt).map((card) => card!.model);
  // 원문을 확인한 카드라도 못 읽은 칸이 있으면 그 칸만 미검증으로 알린다. 다 확인된 카드는 스티커를 만들지 않는다.
  // 설계 판단에 쓰이는 칸(전압·전류·핀·논리 레벨)과 치수만 빈 칸을 가른다. 치수는 낮은 단계 표시로 따로 보인다(없애지 않는다).
  const checked = [...new Map(cards.filter((card) => card?.verifiedAt).map((card) => [card!.id, { model: card!.model, ...splitUnknowns(card!) }])).values()];
  const partial = checked.filter((c) => c.design.length).map((c) => `${c.model}의 ${c.design.join("·")}`);
  const measure = checked.filter((c) => c.dimensions.length).map((c) => `${c.model}의 ${c.dimensions.join("·")}`);
  // 부품 카드가 아예 없는 부품도 값이 확인되지 않은 것이다. 카드가 없다고 조용히 넘어가지 않는다.
  // 보드에 들어 있는 기능(builtin)은 그 보드의 일부라 따로 세지 않는다.
  const noCard = comps.filter((c) => !findCard(c.catalogId) && c.connection !== "builtin").map((c) => c.valueOrModel);
  if (unverified.length || noCard.length || partial.length) {
    const some = (xs: string[]) => `${[...new Set(xs)].slice(0, 4).join(", ")}${new Set(xs).size > 4 ? " 외" : ""}`;
    out.push({ key: "parts", label: "부품 값 미검증", detail: [
      unverified.length ? `${some(unverified)}의 전압·핀 위치가 데이터시트로 확인되지 않았어요.` : "",
      noCard.length ? `${some(noCard)}${unverified.length ? "도" : "은(는)"} 달그락에 부품 카드가 없어 전압·핀·치수를 검사하지 못했어요. 사기 전에 공식 문서로 확인해 주세요.` : "",
      partial.length ? `카드에서 확인하지 못한 칸이 있어요: ${partial.slice(0, 6).join(" / ")}${partial.length > 6 ? ` 외 ${partial.length - 6}개` : ""}. 나머지 값은 공식 문서로 확인했어요.` : "",
      "실물을 보고 바뀔 수 있어요."
    ].filter(Boolean).join(" ") });
  }
  if (measure.length)
    out.push({ key: "dimensions", level: "low", label: "치수는 직접 재 주세요", detail: `치수만 문서에서 읽지 못한 것이 있어요: ${measure.slice(0, 6).join(" / ")}${measure.length > 6 ? ` 외 ${measure.length - 6}개` : ""}. 회로가 맞는지 판단하는 데는 영향이 없어요. 케이스를 만들기 전에 실물을 자로 재서 넣어 주세요.` });
  const hasBattery = hasBatteryPart(comps);
  if (hasBattery && !project.power)
    out.push({ key: "power", label: "전원 미계산", detail: "배터리로 몇 시간 가는지 아직 계산하지 않았어요. 전지 용량이 바뀔 수 있어요." });
  return out;
}

/** 내려받는 HTML 문서에 붙는 같은 스티커 */
export function stickerHtml(reasons: Provisional[]): string {
  if (!reasons.length) return "";
  const main = reasons.filter((r) => r.level !== "low"), low = reasons.filter((r) => r.level === "low");
  const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
  const big = main.length ? `<div style="display:inline-block;transform:rotate(-2.5deg);background:#ffd84d;color:#3b2a00;border:2px dashed #b88a00;border-radius:12px;padding:8px 14px;margin:6px 0 14px;box-shadow:0 3px 0 #e0b400;font-weight:700"><span style="font-size:18px">🔧 바뀔 수 있어요</span><ul style="margin:4px 0 0;padding-left:18px;font-weight:400;font-size:12.5px">${main.map((r) => `<li><b>${esc(r.label)}</b> · ${esc(r.detail)}</li>`).join("")}</ul></div>` : "";
  // 낮은 단계 표시: 기울이지 않은 옅은 쪽지로 따로 보인다.
  const small = low.map((r) => `<div style="background:#f3f1ea;color:#4a4636;border:1px solid #d8d3c2;border-radius:8px;padding:6px 12px;margin:4px 0 12px;font-size:12.5px"><b>📏 ${esc(r.label)}</b> · ${esc(r.detail)}</div>`).join("");
  return big + small;
}
