import { optionTimeText } from "./print-time";
import type { BodyFeel, BuildBlueprint, FabMethod, HousingChoice, HousingOption, HousingPath, HousingPlan, LocalProject, MakerProfile, ProductFeature, ProductForm, ReadyMadeCandidate, Recheck, RecheckReason } from "./project-types";
import { footprint } from "./form-check";
import { frontOf, outsideUV, regionBox } from "./housing-geom";
import { fabLabel, joinLabel, knownFab, opensBattery, pathLabel } from "./housing-words";
import { findCard } from "./parts/catalog";

// 하우징 흐름: 재질 먼저 · 부품만 보기 · 방식이 바뀌면 다시 확인 · 기성품 제안.
//
// 이 파일은 계산만 한다(Node 모듈 없음, 화면에서도 쓴다).
//  - 부품 배치에서 "이 부품들이 들어가려면 필요한 안쪽 치수"와 뚫어야 할 구멍을 계산한다.
//  - 사용자가 잰 기성품 안쪽 치수와 견줘 들어가는지 판정한다. 잰 값이 없으면 판정하지 않는다.
//  - 하우징 방식이나 부품이 바뀌어 서로 맞지 않게 됐을 때 "다시 확인 필요"의 이유를 만든다.
//  - 출력·제작으로 넘어가는 문(목업 승인, 제작 파일, 조립 가이드의 하우징 단계)이 열려 있는지 본다.
//
// 치수는 모두 mm. 좌표계는 form-check.ts와 같다: x 왼쪽(-)→오른쪽(+), y 뒤(-)→앞(+), z 바닥 높이.

const r1 = (v: number) => Math.round(v * 10) / 10;
const mm = (v: number) => `${r1(v)}mm`;
const dims = (v: readonly number[]) => v.map(r1).join(" × ");

export const BODY_FEEL_LABEL: Record<BodyFeel, string> = { rigid: "딱딱함", soft: "말랑함", fabric: "천·밴드", ready_made: "기성품에 넣기", undecided: "아직 모름" };
export const ACCESS_LABEL: Record<HousingOption["access"], string> = { ready: "지금 할 수 있어요", needs_tool: "도구가 더 필요해요", needs_service: "대행·메이커스페이스가 필요해요", unknown: "할 수 있는지 아직 몰라요" };

/** 몸의 느낌에서 출발하는 방식 제안. 정답이 아니라 출발점이다 */
export const FEEL_START: Record<BodyFeel, string> = {
  rigid: "딱딱한 몸이에요. 기성품 통(밀폐 용기·수납함·틴 케이스), 폼보드·PP 시트, 3D 프린트(print_fdm) 순서로 견줘 보세요.",
  soft: "말랑한 몸이에요. 딱딱한 프린트(print_fdm)만으로는 맞지 않아요. 말랑한 TPU 프린트(print_flex), 말랑한 주형(soft_cast), 천(fabric_sew), 말랑한 기성품(실리콘 케이스·파우치)에서 출발하세요.",
  fabric: "천·밴드예요. 원단·봉제(fabric_sew)와 기성품 파우치·밴드·필통에서 출발하세요. 딱딱한 부품은 안쪽에 얇은 속틀로 잡아요.",
  ready_made: "기성품에 넣어요. 아래 '필요한 안쪽 치수'를 들고 매장에서 재 보고, 잰 값을 record_ready_made로 기록하세요.",
  undecided: "몸의 느낌을 아직 못 정했어요. 부품 배치만 먼저 보고(임시), 세 갈래 비교(set_housing_options)를 보여 준 뒤 정해도 돼요."
};

/** 사람에게 보이는 같은 안내. 도구 이름이나 방식의 기호를 넣지 않는다(화면과 내려받는 문서에 쓴다) */
export const FEEL_START_PLAIN: Record<BodyFeel, string> = {
  rigid: "기성품 통, 폼보드·PP 시트, 3D 프린트 순서로 견줘 봐요.",
  soft: "말랑한 프린트, 말랑한 주형, 천, 말랑한 기성품(실리콘 케이스·파우치)에서 골라요.",
  fabric: "원단·봉제나 기성품 파우치·밴드에서 골라요. 딱딱한 부품은 안쪽에 얇은 속틀로 잡아요.",
  ready_made: "아래 '필요한 안쪽 치수'를 들고 매장에서 재 보고, 잰 값을 대장에게 알려 주세요.",
  undecided: "부품 배치만 먼저 보고, 방식 몇 가지를 견줘 본 뒤 정해도 돼요."
};
/** 사람이 읽는 화면·문서에 쓰는 말: 도구 이름과 방식 기호(record_ready_made, print_fdm)를 뺀다 */
export const plainStart = (text: string): string => text.replace(/잰 값을 record_ready_made로 기록하세요/, "잰 값을 대장에게 알려 주세요").replace(/\s*\((?:[a-z]+_[a-z_]+)(?:\s*·\s*[a-z_]+)*\)/g, "").replace(/\b[a-z]+_[a-z_]+\b/g, "").replace(/\s{2,}/g, " ").trim();

// ───────────── 필요한 안쪽 치수 ─────────────

/** 여유 값. 달그락이 정한 어림 기준이고 실물로 확인한 값이 아니다. 화면과 도구 결과에 값과 근거를 그대로 보여 준다 */
export const CLEARANCE = {
  sideMm: 2, sideWhy: "부품을 손으로 넣고 빼는 틈과, 부품·통의 치수 오차를 받아 주는 여유예요 (한쪽에 2mm씩)",
  topMm: 3, topWhy: "전선과 커넥터가 부품 위로 올라오는 자리예요 (위로 3mm)",
  holeMm: 1, holeWhy: "플러그나 버튼이 걸리지 않게 구멍을 사방 1mm씩 크게 잡았어요"
};

export type RequiredInner = {
  /** 부품들만 딱 감싸는 최소 상자 [가로, 세로(앞뒤), 높이] */
  partsMm: [number, number, number];
  /** 여유를 더한 필요한 안쪽 치수 */
  innerMm: [number, number, number];
  clearance: Array<{ axis: string; addMm: number; why: string }>;
  basis: string;
  /** 값이 바뀔 수 있는 까닭 (크기가 확인되지 않은 부품 등) */
  notes: string[];
  /** 부품 상자의 범위. 구멍 위치의 기준 */
  box: { min: [number, number, number]; max: [number, number, number] };
};

type FormParts = Pick<ProductForm, "internals" | "features">;

/** 안 부품들을 감싸는 최소 상자와, 여유를 더한 필요한 안쪽 치수. 부품이 없으면 null(지어내지 않는다) */
export function requiredInner(form: FormParts | null | undefined): RequiredInner | null {
  const parts = form?.internals ?? [];
  if (!parts.length) return null;
  const lo: [number, number, number] = [Infinity, Infinity, Infinity], hi: [number, number, number] = [-Infinity, -Infinity, -Infinity];
  for (const p of parts) {
    const [sx, sy, sz] = footprint(p), [px, py, pz] = p.position;
    const b = { min: [px - sx / 2, py - sy / 2, pz], max: [px + sx / 2, py + sy / 2, pz + sz] };
    for (const i of [0, 1, 2]) { lo[i] = Math.min(lo[i], b.min[i]); hi[i] = Math.max(hi[i], b.max[i]); }
  }
  const partsMm = [0, 1, 2].map((i) => r1(hi[i] - lo[i])) as [number, number, number];
  const innerMm: [number, number, number] = [r1(partsMm[0] + 2 * CLEARANCE.sideMm), r1(partsMm[1] + 2 * CLEARANCE.sideMm), r1(partsMm[2] + CLEARANCE.topMm)];
  const unsure = parts.filter((p) => { const card = findCard(p.catalogId); return !(p.sizeBasis === "measured" || p.sizeBasis === "datasheet" || ((p.sizeBasis === "card" || !p.sizeBasis) && !!card?.dimensionsMm)); }).map((p) => p.ref);
  const notes = [
    unsure.length ? `크기가 확인되지 않은 부품이 있어요(${unsure.join(", ")}). 실물을 재면 이 치수가 바뀔 수 있어요.` : "",
    "전선 다발, 튀어나온 단자, 플러그를 꽂은 길이는 들어 있지 않아요. 실물을 대 보고 더 필요하면 알려 주세요."
  ].filter(Boolean);
  return {
    partsMm, innerMm,
    clearance: [
      { axis: "가로·세로", addMm: 2 * CLEARANCE.sideMm, why: CLEARANCE.sideWhy },
      { axis: "높이", addMm: CLEARANCE.topMm, why: CLEARANCE.topWhy }
    ],
    basis: "여유 값은 달그락이 정한 어림 기준이에요. 실물로 확인한 값이 아니에요.",
    notes,
    box: { min: lo.map(r1) as [number, number, number], max: hi.map(r1) as [number, number, number] }
  };
}

export type Opening = { name: string; kind: ProductFeature["kind"]; face: ProductFeature["facing"]; faceLabel: string; sizeMm: [number, number]; fromLeftMm: number; fromBottomMm: number; linkedRef?: string; where: string };
const FACE_LABEL: Record<ProductFeature["facing"], string> = { front: "앞면", back: "뒷면", left: "왼쪽 면", right: "오른쪽 면", top: "윗면(뚜껑)", bottom: "바닥" };

/** 뚫어야 할 구멍: 겉 기능(features)마다 어느 면에 얼마 크기로, 필요한 안쪽 상자의 모서리에서 얼마 떨어져 있는지 */
export function requiredOpenings(form: FormParts | null | undefined): Opening[] {
  const need = requiredInner(form);
  if (!need || !form) return [];
  const x0 = need.box.min[0] - CLEARANCE.sideMm, x1 = need.box.max[0] + CLEARANCE.sideMm, y0 = need.box.min[1] - CLEARANCE.sideMm, y1 = need.box.max[1] + CLEARANCE.sideMm, z0 = need.box.min[2];
  const front = frontOf("shape" in form ? (form as ProductForm) : undefined);
  return form.features.map((f) => {
    // 윗면은 뒤쪽 벽에서, 바닥은 앞쪽 벽에서 잰다(밖에서 본 그림의 위쪽 끝)
    const [ou, ov] = outsideUV({ min: [x0, y0, z0], max: [x1, y1, need.box.max[2]] }, front, f.facing, f.position), flatFace = f.facing === "top" || f.facing === "bottom";
    const [u, v] = [ou, flatFace ? y1 - y0 - ov : ov].map((n) => r1(Math.max(0, n)));
    const sizeMm: [number, number] = [r1(f.size[0] + 2 * CLEARANCE.holeMm), r1(f.size[1] + 2 * CLEARANCE.holeMm)];
    const where = flatFace
      ? `${FACE_LABEL[f.facing]}: 앞에서 볼 때 왼쪽 벽에서 ${mm(u)}, ${f.facing === "top" ? "뒤쪽" : "앞쪽"} 벽에서 ${mm(v)} 자리가 구멍의 가운데예요`
      : `${FACE_LABEL[f.facing]}: 그 면을 밖에서 마주 볼 때 왼쪽 안벽에서 ${mm(u)}, 안쪽 바닥에서 ${mm(v)} 자리가 구멍의 가운데예요`;
    return { name: f.name, kind: f.kind, face: f.facing, faceLabel: FACE_LABEL[f.facing], sizeMm, fromLeftMm: u, fromBottomMm: v, ...(f.linkedRef ? { linkedRef: f.linkedRef } : {}), where };
  });
}

// ───────────── 기성품 판정 ─────────────

export type FitVerdict = { verdict: "fits" | "short" | "unmeasured" | "no_parts"; message: string; shortMm?: [number, number, number]; spareMm?: [number, number, number]; otherWay?: boolean };

/**
 * 잰 안쪽 치수 [가로, 세로, 높이]에 부품이 들어가는지. 가로·세로는 통을 돌려 놓을 수 있으니 긴 쪽끼리 견준다.
 * 잰 값이 없으면 판정하지 않는다(들어간다고도, 안 들어간다고도 하지 않는다).
 */
export function judgeFit(need: RequiredInner | null, measured: [number, number, number] | null | undefined): FitVerdict {
  if (!measured) return { verdict: "unmeasured", message: "안쪽 가로·세로·높이를 자로 재 주세요. 재기 전에는 들어가는지 판정하지 않아요." };
  if (!need) return { verdict: "no_parts", message: "안에 들어갈 부품 배치가 아직 없어서 판정하지 못했어요. set_product_form으로 부품 배치(internals)를 먼저 저장해 주세요." };
  const [nl, ns] = [Math.max(need.innerMm[0], need.innerMm[1]), Math.min(need.innerMm[0], need.innerMm[1])];
  const [ml, ms] = [Math.max(measured[0], measured[1]), Math.min(measured[0], measured[1])];
  const gap: [number, number, number] = [r1(ml - nl), r1(ms - ns), r1(measured[2] - need.innerMm[2])];
  if (gap.every((g) => g >= 0)) return { verdict: "fits", spareMm: gap, message: `들어가요. 긴 쪽 ${mm(gap[0])}, 짧은 쪽 ${mm(gap[1])}, 높이 ${mm(gap[2])}가 남아요 (필요한 안쪽 ${dims(need.innerMm)}mm, 잰 값 ${dims(measured)}mm).` };
  const short = gap.map((g) => (g < 0 ? r1(-g) : 0)) as [number, number, number];
  const names = ["긴 쪽", "짧은 쪽", "높이"];
  // 부품을 세우거나 눕히면 들어가는 통인지 (배치를 바꿔야 하므로 '들어간다'가 아니라 귀띔으로만)
  const a = [...need.innerMm].sort((p, q) => q - p), b = [...measured].sort((p, q) => q - p);
  const otherWay = a.every((v, i) => b[i] >= v);
  return { verdict: "short", shortMm: short, otherWay, message: `모자라요: ${short.map((s, i) => (s > 0 ? `${names[i]} ${mm(s)}` : "")).filter(Boolean).join(", ")} (필요한 안쪽 ${dims(need.innerMm)}mm, 잰 값 ${dims(measured)}mm).${otherWay ? " 부품을 세우거나 눕혀 다시 배치하면 들어갈 수도 있어요. 배치를 바꿔 다시 저장하면 다시 판정해요." : ""}` };
}

/** 구멍이 이미 나 있거나 가공할 것이 없다고 적은 말 */
const HOLES_READY = /(구멍|포트|단자)[^.\n]{0,20}(이미|미리)[^.\n]{0,12}(뚫|나 있|있)|이미 뚫(린|려)|뚫을 (곳|것|구멍)[이은]? ?(따로 )?없|가공(은|이|·| )[^.\n]{0,10}(없|필요 ?없|하지 않)|(공식|전용|순정) ?케이스|official case/i;
/** 그 보드에 맞춰 나온 케이스라고 적은 말 */
const DEDICATED = /전용|공식|official|맞춤|순정|(용|for)\s*케이스/i;
/**
 * 사람이 손으로 뚫어야 할 구멍. 구멍 이야기는 여기 한 곳에서만 정한다(안전 확인, 하우징 화면과 문서, 조립 순서 검사가 모두 이것을 본다).
 *  - 기성품에 넣는 길이 아니면 뚫을 것이 없다(프린트·손으로 만들기는 만들 때 구멍이 난다).
 *  - 그 보드에 맞춰 나온 전용 케이스(공식 케이스 등)나 구멍이 이미 났다고 적힌 기성품은 뚫을 것이 없다. AI가 holesReady로 적었으면 글보다 그 값이 먼저다.
 *  - 조립 순서에 가공(cut) 동작이 있으면 말과 상관없이 뚫는 것으로 본다(안전한 쪽). 다른 방식으로 만드는 부위를 자르는 동작(천 자르기)은 세지 않는다.
 */
export function cutWork(project: Pick<LocalProject, "housing" | "housingChoice" | "productForm" | "assembly">): { /** 기성품에 넣는 길인가 */ readyMade: boolean; needed: boolean; holes: Opening[]; /** 구멍이 이미 뚫려 나오는 전용 케이스 */ preCut: boolean } {
  const regions = project.housing?.regions ?? [];
  const shelf = regions.filter((r) => r.method === "off_the_shelf");
  const readyMade = shelf.length > 0 || project.housingChoice?.chosen === "ready_made";
  if (!readyMade) return { readyMade, needed: false, holes: [], preCut: false };
  const elsewhere = new Set(regions.filter((r) => r.method !== "off_the_shelf").map((r) => r.id));
  const cutSteps = (project.assembly?.steps ?? []).some((st) => (st.actions ?? []).some((a) => a.kind === "cut" && !elsewhere.has(a.target)));
  const holesReady = (r: (typeof shelf)[number]) => r.holesReady ?? (DEDICATED.test([r.name, r.role, r.why, ...(r.outputs ?? []).map((o) => o.note ?? "")].join(" ")) || HOLES_READY.test([r.name, r.role, r.why, r.material?.name ?? "", ...(r.process ?? []), ...(r.easy ?? [])].join("\n")));
  const preCut = shelf.length > 0 && shelf.every(holesReady) && !cutSteps;
  const holes = preCut ? [] : requiredOpenings(project.productForm);
  return { readyMade, needed: !preCut && (holes.length > 0 || cutSteps), holes, preCut };
}

/** 기성품에 구멍을 내는 순서. 구멍 크기·자리는 서버 계산값만 쓴다 */
export function readyMadeSteps(openings: Opening[]): string[] {
  // 뚫을 구멍이 없으면 칼·드릴 이야기를 하지 않는다(구멍의 근거는 requiredOpenings 하나다)
  if (!openings.length) return ["뚫을 구멍이 없어요. 부품을 넣고 뚜껑이 닫히는지, 선이 눌리지 않는지 확인해요.", "USB·충전·버튼·화면처럼 밖에서 닿아야 하는 것이 생기면 대장에게 알려 주세요. 그때 구멍 자리를 계산해 드려요."];
  return [
    "부품을 통 안에 넣어 보고(붙이지 않고) 뚜껑이 닫히는지 먼저 확인해요.",
    ...openings.map((o) => `${o.name} 구멍 자리 표시: ${o.where}. 크기는 가로 ${mm(o.sizeMm[0])} × 세로 ${mm(o.sizeMm[1])}예요. 유성펜으로 그려요.`),
    "부품을 다시 꺼내요. 부품이 든 채로 뚫지 않아요.",
    "통을 바닥에 고정하고(손으로 잡지 않아요) 표시한 자리를 뚫어요. 얇은 플라스틱은 칼로 여러 번 얕게, 두꺼운 통은 송곳이나 드릴로 작은 구멍부터 내고 넓혀요.",
    "구멍 가장자리의 부스러기를 사포나 줄로 다듬어요.",
    "부품을 넣고 플러그·버튼이 구멍에 걸리지 않는지 확인해요. 걸리면 조금씩 넓혀요."
  ];
}

// ───────────── 세 갈래 비교 ─────────────

const normTool = (s: string) => s.replace(/\s+/g, "").replace(/\(.*?\)/g, "").toLowerCase();
const ownsTool = (owned: string[], tool: string) => { const t = normTool(tool); return owned.some((o) => { const n = normTool(o); return n === t || n.includes(t) || t.includes(n); }); };
const ACCESS_RANK: Record<HousingOption["access"], number> = { ready: 0, needs_tool: 1, needs_service: 2, unknown: 3 };
const PATH_ORDER: HousingPath[] = ["ready_made", "hand_made", "print_cast"], orderOf = (path: HousingPath) => { const i = PATH_ORDER.indexOf(path); return i < 0 ? PATH_ORDER.length : i; };

/** 사용자의 도구·프린터 접근성으로 갈래마다 지금 할 수 있는지 다시 계산하고 순서를 정한다 */
export function rankOptions(input: Array<Omit<HousingOption, "access" | "missingTools">>, profile: MakerProfile | undefined): { options: HousingOption[]; order: HousingPath[] } {
  const printer = profile?.printerAccess ?? "unanswered";
  const options = input.map((o): HousingOption => {
    const missingTools = profile?.toolsConfirmed ? o.tools.filter((t) => t.trim() && !ownsTool(profile.tools, t)) : [];
    let access: HousingOption["access"] = !profile?.toolsConfirmed ? "unknown" : missingTools.length ? "needs_tool" : "ready";
    if (o.path === "print_cast") access = printer === "own" || printer === "makerspace_have" || printer === "makerspace" ? (missingTools.length ? "needs_tool" : "ready") : printer === "service" || printer === "none" ? "needs_service" : "unknown";
    return { ...o, access, missingTools };
  });
  // 같은 갈래를 두 번 적으면(프린터가 다른 두 길 등) 뒤의 것에 번호를 붙여 둘 다 남긴다
  const seen = new Set<string>();
  for (const o of options) { const path = o.path, name = pathLabel(o); for (let n = 2; seen.has(o.path); n++) { o.path = `${path}_${n}`; o.label = o.label ?? `${name} ${n}`; } seen.add(o.path); }
  const order = [...options].sort((a, b) => ACCESS_RANK[a.access] - ACCESS_RANK[b.access] || (a.costKRW ?? Infinity) - (b.costKRW ?? Infinity) || orderOf(a.path) - orderOf(b.path)).map((o) => o.path);
  return { options, order };
}

export const orderedOptions = (choice: HousingChoice | null | undefined): HousingOption[] => (choice?.order ?? []).map((p) => choice!.options.find((o) => o.path === p)).filter((o): o is HousingOption => !!o);

// ───────────── 다시 확인 필요 ─────────────


/** 안 부품이 들어 있는 부위 안에 벽·공차를 빼고 들어가는지. 모자라면 얼마나 모자란지 */
export function fitShortages(form: ProductForm | undefined, plan: Pick<HousingPlan, "regions"> | undefined): RecheckReason[] {
  if (!form || !plan) return [];
  const out: RecheckReason[] = [];
  for (const r of plan.regions) for (const i of r.shapeRefs) if (!form.shape[i]) out.push({ code: "shape_missing", message: `${r.name}: 이 부위가 가리키는 ${i}번 외형이 완성품 형태에 없어요. 외형을 다시 정하고 하우징 부위를 맞춰 주세요.` });
  for (const part of form.internals) {
    const [sx, sy, sz] = footprint(part), [px, py, pz] = part.position;
    const holder = plan.regions.find((r) => { const b = regionBox(r, form); return b && px >= b.min[0] && px <= b.max[0] && py >= b.min[1] && py <= b.max[1]; });
    if (!holder) continue;
    const b = regionBox(holder, form)!, wall = holder.material.thicknessMm ?? 0, tol = holder.toleranceMm ?? 0;
    const short = [
      ["좌우", Math.max(b.min[0] + wall + tol - (px - sx / 2), px + sx / 2 - (b.max[0] - wall - tol))],
      ["앞뒤", Math.max(b.min[1] + wall + tol - (py - sy / 2), py + sy / 2 - (b.max[1] - wall - tol))],
      ["높이", Math.max(b.min[2] + wall - pz, pz + sz - (b.max[2] - (holder.method === "none" ? 0 : wall)))]
    ].filter(([, v]) => (v as number) > 0.05) as Array<[string, number]>;
    if (short.length) out.push({ code: "size_short", message: `${part.ref}(${part.label})가 ${holder.name} 안에 들어가지 않아요. 벽 ${wall}mm·공차 ${tol}mm를 빼면 ${short.map(([n, v]) => `${n} ${mm(v)}`).join(", ")} 모자라요.` });
  }
  return out;
}

/** 하우징 계획이 바뀌었을 때: 만드는 방식이 바뀐 부위가 있으면 무엇이 달라졌는지(방식·벽 두께·결합 방법) */
export function housingChangeReasons(prev: HousingPlan | undefined, next: HousingPlan): RecheckReason[] {
  if (!prev) return [];
  const out: RecheckReason[] = [];
  const old = new Map(prev.regions.map((r) => [r.id, r]));
  let methodChanged = false;
  for (const r of next.regions) {
    const o = old.get(r.id);
    if (!o) { methodChanged = true; out.push({ code: "method_changed", message: `부위 '${r.name}'(${fabLabel(r.method)})가 새로 생겼어요. 부품 자리와 조립 순서를 다시 확인해 주세요.` }); continue; }
    if (o.method === r.method) continue;
    methodChanged = true;
    out.push({ code: "method_changed", message: `${r.name}: 만드는 방식이 ${fabLabel(o.method)}에서 ${fabLabel(r.method)}(으)로 바뀌었어요.` });
    if ((o.material.thicknessMm ?? null) !== (r.material.thicknessMm ?? null)) out.push({ code: "wall_changed", message: `${r.name}: 벽 두께가 ${o.material.thicknessMm ?? "미정"}mm에서 ${r.material.thicknessMm ?? "미정"}mm로 바뀌어요. 안쪽 공간과 바깥 크기가 달라져요.` });
    const joins = (x: typeof r) => x.join.map((j) => `${j.to}에 ${joinLabel(j.method)}`).sort().join(", ") || "없음";
    if (joins(o) !== joins(r)) out.push({ code: "join_changed", message: `${r.name}: 결합 방법이 '${joins(o)}'에서 '${joins(r)}'(으)로 바뀌어요. 조립 순서와 준비물을 다시 확인해 주세요.` });
  }
  for (const o of prev.regions) if (!next.regions.some((r) => r.id === o.id)) { methodChanged = true; out.push({ code: "method_changed", message: `부위 '${o.name}'가 없어졌어요. 그 부위에 있던 부품과 결합을 다시 확인해 주세요.` }); }
  return methodChanged ? out : [];
}

const BATTERY = /BAT|배터리|전지|LiPo|리튬|18650|cell/i;

/** 형태가 다시 저장됐을 때: 하우징 계획과 맞지 않게 된 것만 (맞으면 빈 배열) */
export function formChangeReasons(prev: ProductForm | undefined, next: ProductForm, housing: HousingPlan | undefined): RecheckReason[] {
  if (!housing) return [];
  const out: RecheckReason[] = [];
  if (next.partsOnly) {
    if (housing.regions.some((r) => r.shapeRefs.length)) out.push({ code: "shape_missing", message: "형태를 임시(부품만)로 돌려서, 하우징 계획의 부위가 가리키던 외형이 없어졌어요. 부품 설계가 끝나면 형태와 하우징을 다시 정해 주세요." });
    return out;
  }
  out.push(...fitShortages(next, housing));
  const before = new Map((prev?.internals ?? []).map((p) => [p.ref, p]));
  for (const p of next.internals) {
    if (prev && !before.has(p.ref)) {
      const inAny = housing.regions.some((r) => { const b = regionBox(r, next); return b && p.position[0] >= b.min[0] && p.position[0] <= b.max[0] && p.position[1] >= b.min[1] && p.position[1] <= b.max[1]; });
      if (!inAny) out.push({ code: "parts_changed", message: `새 부품 ${p.ref}(${p.label})가 어느 하우징 부위 안에도 있지 않아요. 어디에 넣을지 정해 주세요.` });
      if ((BATTERY.test(p.ref) || BATTERY.test(p.label)) && !housing.regions.some(opensBattery)) out.push({ code: "parts_changed", message: `배터리(${p.ref})가 새로 들어왔는데 하우징에 배터리를 갈거나 충전할 곳이 없어요.` });
    }
  }
  return out;
}

/** 회로가 다시 제출됐을 때: 형태의 안 부품과 맞지 않게 된 것 */
export function circuitChangeReasons(prev: BuildBlueprint | undefined, next: BuildBlueprint, form: ProductForm | undefined): RecheckReason[] {
  if (!prev || !form || form.partsOnly) return [];
  const out: RecheckReason[] = [];
  const inside = new Map(form.internals.map((p) => [p.ref, p]));
  const old = new Map(prev.components.map((c) => [c.ref, c]));
  for (const c of next.components) {
    const o = old.get(c.ref), part = inside.get(c.ref);
    if (!o) {
      if (c.connection !== "builtin" && !part) out.push({ code: "circuit_parts_changed", message: `회로에 새 부품 ${c.ref}(${c.valueOrModel})가 들어왔어요. 완성품 형태의 안 부품에 없어서 들어갈 자리가 있는지 확인하지 못했어요.` });
      continue;
    }
    if (!part || (o.valueOrModel === c.valueOrModel && (o.catalogId ?? "") === (c.catalogId ?? ""))) continue;
    const d = findCard(c.catalogId)?.dimensionsMm;
    if (!d) { out.push({ code: "circuit_parts_changed", message: `${c.ref}이(가) ${o.valueOrModel}에서 ${c.valueOrModel}(으)로 바뀌었어요. 새 부품의 크기를 확인하지 못했어요. 재거나 판매 페이지로 확인해 형태를 다시 저장해 주세요.` }); continue; }
    const [cl, cs] = [Math.max(d[0], d[1]), Math.min(d[0], d[1])], [pl, ps] = [Math.max(part.size[0], part.size[1]), Math.min(part.size[0], part.size[1])];
    if (Math.abs(cl - pl) > 1 || Math.abs(cs - ps) > 1 || (d[2] != null && Math.abs(d[2] - part.size[2]) > 1)) out.push({ code: "circuit_parts_changed", message: `${c.ref}이(가) ${c.valueOrModel}(으)로 바뀌었어요. 부품 카드 크기는 ${d[0]}×${d[1]}×${d[2] ?? "?"}mm인데 완성품 형태에는 ${part.size.join("×")}mm로 들어 있어요.` });
  }
  for (const o of prev.components) if (!next.components.some((c) => c.ref === o.ref) && inside.has(o.ref)) out.push({ code: "circuit_parts_changed", message: `회로에서 빠진 ${o.ref}(${o.valueOrModel})가 완성품 형태에는 남아 있어요. 자리와 구멍을 다시 확인해 주세요.` });
  return out;
}

export const recheckOf = (reasons: RecheckReason[], from: string): Recheck | undefined => (reasons.length ? { reasons: reasons.slice(0, 12), since: new Date().toISOString(), from } : undefined);

/** 회로·수정안으로 부품이 바뀐 뒤 형태와 하우징에 '다시 확인 필요'를 붙인다 (프로젝트를 직접 고친다) */
export function flagAfterCircuitChange(p: LocalProject, prevBlueprint: BuildBlueprint | undefined, from: string) {
  if (!p.build || !p.productForm) return;
  const reasons = circuitChangeReasons(prevBlueprint, p.build.blueprint, p.productForm);
  if (!reasons.length) return;
  p.productForm = { ...p.productForm, recheck: recheckOf([...(p.productForm.recheck?.reasons ?? []).filter((r) => r.code !== "circuit_parts_changed"), ...reasons], from) };
  if (p.housing) p.housing = { ...p.housing, recheck: recheckOf([...(p.housing.recheck?.reasons ?? []).filter((r) => r.code !== "circuit_parts_changed"), ...reasons], from) };
}

/** 사람이 승인한 수정안이 적용된 뒤: 한쪽만 바뀌어 서로 맞지 않게 된 것에 '다시 확인 필요'를 붙인다 (프로젝트를 직접 고친다) */
export function flagAfterRevision(p: Pick<LocalProject, "build" | "productForm" | "housing">, previous: { build?: { blueprint: BuildBlueprint } | null; productForm?: ProductForm; housing?: HousingPlan }, changed: { build: boolean; productForm: boolean; housing: boolean }) {
  const from = "propose_design_change";
  if (changed.build && !changed.productForm) flagAfterCircuitChange(p as LocalProject, previous.build?.blueprint, from);
  if (changed.housing && !changed.productForm && p.housing && p.productForm) {
    const reasons = housingChangeReasons(previous.housing, p.housing);
    if (reasons.length) p.productForm = { ...p.productForm, recheck: recheckOf([...reasons, ...fitShortages(p.productForm, p.housing)], from) };
  }
  if (changed.productForm && p.productForm && p.housing) {
    const reasons = changed.housing ? fitShortages(p.productForm, p.housing) : formChangeReasons(previous.productForm, p.productForm, p.housing);
    if (reasons.length) p.housing = { ...p.housing, recheck: recheckOf(reasons, from) };
  }
}

// ───────────── 출력·제작으로 넘어가는 문 ─────────────

/** 목업 승인과 제작 파일을 막는 이유. 비어 있으면 열려 있다. 형태가 아예 없는 예전 프로젝트는 막지 않는다 */
export function fabricationBlockers(project: Pick<LocalProject, "productForm" | "housing" | "bodyDesign">): string[] {
  const out: string[] = [];
  const form = project.productForm;
  // 모양을 직접 만들었으면 형태가 임시(부품만)여도 뽑을 모양은 정해져 있다
  if (form?.partsOnly && !project.bodyDesign) out.push("완성품 형태가 아직 임시(부품만)예요. 하우징을 정하고 외형을 넣어 set_product_form으로 형태를 확정해 주세요.");
  if (form?.recheck) out.push(`완성품 형태에 다시 확인할 것이 ${form.recheck.reasons.length}개 있어요: ${form.recheck.reasons.slice(0, 3).map((r) => r.message).join(" / ")}`);
  if (project.housing?.recheck) out.push(`하우징 계획에 다시 확인할 것이 ${project.housing.recheck.reasons.length}개 있어요: ${project.housing.recheck.reasons.slice(0, 3).map((r) => r.message).join(" / ")}`);
  return out;
}
/** 막혔을 때의 다음 할 일 (사람에게 그대로 보인다) */
export function fabricationNext(project: Pick<LocalProject, "productForm" | "housing">): string {
  const parts: string[] = [];
  if (project.productForm?.partsOnly) parts.push("연결한 AI에게 \"하우징 정하자\"라고 말해 주세요. 기성품·손으로 만들기·3D 프린트 세 갈래를 견줘 고르면 형태와 하우징이 확정돼요.");
  if (project.productForm?.recheck || project.housing?.recheck) parts.push("다시 확인할 것은 AI에게 고쳐 달라고 하거나, 직접 확인했다면 작업대의 '완성품 미리보기'에서 '확인했어요'를 눌러 주세요.");
  return parts.length ? `다음 할 일: ${parts.join(" ")}` : "";
}

/** 조립 가이드의 하우징 단계(씌우기·닫기·가공)를 막는 이유. 형태와 하우징 계획이 확정되어야 한다 */
export function housingStepBlockers(project: Pick<LocalProject, "productForm" | "housing">): string[] {
  const out = fabricationBlockers(project);
  if (project.productForm?.partsOnly && !project.housing) out.push("하우징 계획(set_housing_plan)이 아직 없어요.");
  return out;
}

// ───────────── 한눈에: get_project와 화면이 같이 쓴다 ─────────────

export type CandidateView = ReadyMadeCandidate & { fit: FitVerdict };
export type HousingStatus = {
  state: "no_form" | "parts_only" | "form_only" | "planned";
  stateLabel: string;
  bodyFeel: BodyFeel | null;
  bodyFeelLabel: string | null;
  start: string | null;
  /** 같은 안내의 사람용 글(도구 이름 없이) */
  startPlain: string | null;
  required: Omit<RequiredInner, "box"> | null;
  openings: Opening[]; /** 구멍이 이미 뚫려 나오는 전용 케이스라 뚫을 것이 없다 */ preCut: boolean;
  options: HousingOption[];
  recommended: HousingPath | null;
  why: string;
  chosen: HousingPath | null;
  candidates: CandidateView[];
  recheck: { form: RecheckReason[]; housing: RecheckReason[] };
  blockers: string[];
  next: string[];
};

export function housingStatus(project: LocalProject): HousingStatus {
  const form = project.productForm, choice = project.housingChoice, housing = project.housing;
  const need = requiredInner(form);
  const state: HousingStatus["state"] = !form ? "no_form" : form.partsOnly ? "parts_only" : housing ? "planned" : "form_only";
  const feel = form?.bodyFeel ?? null;
  const candidates = (choice?.candidates ?? []).map((c) => ({ ...c, fit: judgeFit(need, c.measuredInnerMm) }));
  const blockers = fabricationBlockers(project);
  const cut = cutWork(project);
  const next: string[] = [];
  if (form && !feel) next.push("몸의 느낌(딱딱함·말랑함·천·밴드·기성품에 넣기·아직 모름)을 물어 set_product_form의 bodyFeel로 저장하세요.");
  if (state === "parts_only") next.push("하우징은 아직 안 정했어요. 회로(submit_circuit)는 먼저 진행해도 돼요. 부품 설계가 끝나면 세 갈래 비교(set_housing_options)를 보여 주고, 고른 방식으로 외형을 넣어 set_product_form을 다시 저장한 뒤 set_housing_plan으로 확정하세요.");
  if (form && !choice?.options.length && !housing) next.push("하우징 방식을 제안할 때는 '기성품 / 손으로 만들기 / 3D 프린트·주형' 세 갈래를 비용(원)·시간·필요 도구와 함께 set_housing_options로 저장해 보여 주세요.");
  for (const c of candidates) if (c.fit.verdict === "unmeasured") next.push(`기성품 후보 '${c.kind}'의 안쪽 치수를 아직 재지 않았어요. 사용자에게 안쪽 가로·세로·높이를 재 달라고 하세요(필요한 안쪽 ${need ? dims(need.innerMm) : "?"}mm).`);
  if (form?.recheck) next.push(`완성품 형태를 다시 확인해야 해요: ${form.recheck.reasons.map((r) => r.message).join(" / ")} 고쳐서 set_product_form으로 다시 저장하거나, 사용자가 작업대에서 '확인했어요'를 누르면 풀려요.`);
  if (housing?.recheck) next.push(`하우징 계획을 다시 확인해야 해요: ${housing.recheck.reasons.map((r) => r.message).join(" / ")} 고쳐서 set_housing_plan으로 다시 저장하거나, 사용자가 작업대에서 '확인했어요'를 누르면 풀려요.`);
  return {
    state, stateLabel: { no_form: "형태 없음", parts_only: "임시 (부품만) · 하우징은 아직 안 정했어요", form_only: "형태는 정했고 하우징 계획은 아직이에요", planned: "형태와 하우징 계획이 있어요" }[state],
    bodyFeel: feel, bodyFeelLabel: feel ? BODY_FEEL_LABEL[feel] : null, start: feel ? FEEL_START[feel] : null, // 그 보드의 전용 케이스를 정했으면 매장에서 재 볼 것이 없다
    startPlain: feel && !(feel === "ready_made" && cutWork(project).preCut) ? FEEL_START_PLAIN[feel] : null,
    required: need ? (({ box: _box, ...rest }) => rest)(need) : null,
    openings: cut.preCut ? [] : requiredOpenings(form), preCut: cut.preCut,
    options: orderedOptions(choice), recommended: choice?.recommended ?? null, why: choice?.why ?? "", chosen: choice?.chosen ?? null,
    candidates,
    recheck: { form: form?.recheck?.reasons ?? [], housing: housing?.recheck?.reasons ?? [] },
    blockers, next
  };
}

/** 내려받는 하우징 문서에 붙는 '하우징 정하기' 부분 */
export function housingDecideMarkdown(project: LocalProject): string {
  const s = housingStatus(project);
  const won = (n: number | null) => (n == null ? "확인 필요" : `${n.toLocaleString("ko-KR")}원`);
  const lines: string[] = [];
  if (s.required) lines.push(`## 필요한 안쪽 치수\n\n- 부품만: ${dims(s.required.partsMm)} mm\n- 여유 포함: **${dims(s.required.innerMm)} mm** (가로 × 세로 × 높이)\n${s.required.clearance.map((c) => `- 여유 ${c.axis} +${c.addMm}mm: ${c.why}`).join("\n")}\n- ${s.required.basis}\n${s.required.notes.map((n) => `- ${n}`).join("\n")}\n`);
  if (s.openings.length) lines.push(`## 뚫어야 할 구멍\n\n${s.openings.map((o) => `- ${o.name}: ${o.sizeMm[0]} × ${o.sizeMm[1]} mm · ${o.where}`).join("\n")}\n`);
  if (s.options.length) lines.push(`## 갈래 비교\n\n${s.options.map((o, i) => `${i + 1}. **${pathLabel(o)}**${s.chosen === o.path ? " ← 고른 길" : ""}${s.recommended === o.path ? " (추천)" : ""} · ${won(o.costKRW)} · ${optionTimeText(project, o)} · ${ACCESS_LABEL[o.access]}\n   - ${o.what}\n   - 도구: ${o.tools.join(", ") || "없음"}${o.missingTools.length ? ` (없는 것: ${o.missingTools.join(", ")})` : ""}\n   - ${o.tradeoff}`).join("\n")}\n`);
  if (s.candidates.length) lines.push(`## 기성품 후보\n\n${s.candidates.map((c) => `- ${c.kind}${c.where ? ` (${c.where})` : ""}: ${c.measuredInnerMm ? `안쪽 ${dims(c.measuredInnerMm)} mm (${c.basis === "listing" ? "판매 페이지 값" : "잰 값"})` : "아직 재지 않음"} → ${c.fit.message}`).join("\n")}\n`);
  const work = cutWork(project);
  if (work.preCut) lines.push("## 구멍\n\n이 케이스는 구멍이 이미 뚫려 나와서 뚫을 구멍이 없어요. 부품을 넣고 뚜껑이 닫히는지만 확인해요.\n");
  else if (work.readyMade) lines.push(`## 기성품 가공 순서\n\n${readyMadeSteps(s.openings).map((x, i) => `${i + 1}. ${x}`).join("\n")}\n${work.needed ? "\n칼·드릴을 쓸 때는 통을 바닥에 고정하고, 자르는 방향에 손을 두지 않아요.\n" : ""}`);
  return lines.join("\n");
}

/** 형태나 회로에 전지가 있는가 */
export const holdsBattery = (project: Pick<LocalProject, "productForm" | "build">): boolean => (project.productForm?.internals ?? []).some((i) => BATTERY.test(i.ref) || BATTERY.test(i.label)) || (project.build?.blueprint.components ?? []).some((c) => BATTERY.test(c.ref) || BATTERY.test(c.type) || BATTERY.test(c.valueOrModel));
/** 전지가 든 하우징인데 전지를 갈거나 충전하려고 여는 곳이 없다 */
export const batteryClosed = (project: Pick<LocalProject, "productForm" | "build" | "housing">): boolean => !!project.housing?.regions?.length && holdsBattery(project) && !project.housing.regions.some(opensBattery);
export const BATTERY_CLOSED = "배터리 안전: 배터리를 갈거나 충전할 곳이 없어요. 전지가 부풀거나 뜨거워지면 바로 꺼낼 수 있어야 해요. 어느 부위로 여는지 access(battery 또는 charging)에 적어 주세요.";

/** 몸의 느낌과 고른 방식이 어긋나는지. 어긋나면 경고 문장 (housing.ts의 checkHousing이 쓴다) */
export function feelMismatch(feel: BodyFeel | undefined, methods: FabMethod[]): string[] {
  const used = methods.filter((m) => m !== "none");
  if (!feel || feel === "undecided" || !used.length) return [];
  const SOFT: FabMethod[] = ["print_flex", "soft_cast", "fabric_sew"];
  const list = [...new Set(used)].map((m) => fabLabel(m)).join(", ");
  if (used.some((m) => !knownFab(m))) return []; // 모르는 방식은 딱딱한지 말랑한지 모른다
  if (feel === "soft" && !used.some((m) => SOFT.includes(m) || m === "off_the_shelf")) return [`몸의 느낌을 '말랑함'이라고 하셨는데 고른 방식(${list})은 모두 딱딱해요. 말랑한 TPU 프린트(print_flex)·말랑한 주형(soft_cast)·천(fabric_sew)을 넣거나, 느낌이 바뀌었으면 set_product_form의 bodyFeel을 고쳐 주세요.`];
  if (feel === "fabric" && !used.some((m) => m === "fabric_sew" || m === "off_the_shelf")) return [`몸의 느낌을 '천·밴드'라고 하셨는데 고른 방식(${list})에 원단·봉제(fabric_sew)나 기성품 파우치·밴드가 없어요.`];
  if (feel === "ready_made" && !used.includes("off_the_shelf")) return [`'기성품에 넣기'로 하셨는데 고른 방식(${list})에 기성 케이스(off_the_shelf)가 없어요. 직접 만들기로 바뀌었으면 bodyFeel을 고쳐 주세요.`];
  if (feel === "rigid" && used.every((m) => SOFT.includes(m))) return [`몸의 느낌을 '딱딱함'이라고 하셨는데 고른 방식(${list})은 모두 말랑해요.`];
  return [];
}
