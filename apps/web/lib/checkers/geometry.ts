import { regionBox, type Box3 } from "../housing";
import type { HousingRegion, LocalProject, ProductForm, ProductInternal } from "../project-types";

// 하우징 결합과 완성품 형태에서 "끼움"의 치수를 꺼낸다. 값은 모두 달그락 데이터에 이미 있는 것이다:
// 부위 도형(productForm.shape), 벽 두께(material.thicknessMm), 내부 부품의 위치·크기(productForm.internals).
// 없으면 만들지 않고 이유를 돌려준다.

export const PRINT_METHODS = new Set<HousingRegion["method"]>(["print_fdm", "print_resin"]);

/** 회전을 반영한 내부 부품의 바닥 상자 */
export function internalBox(part: ProductInternal): Box3 {
  const swap = part.rotation === 90 || part.rotation === 270;
  const [sx, sy, sz] = swap ? [part.size[1], part.size[0], part.size[2]] : part.size;
  const [px, py, pz] = part.position;
  return { min: [px - sx / 2, py - sy / 2, pz], max: [px + sx / 2, py + sy / 2, pz + sz] };
}

const overlapXY = (a: Box3, b: Box3) => a.min[0] < b.max[0] && b.min[0] < a.max[0] && a.min[1] < b.max[1] && b.min[1] < a.max[1];

export type SlotFit = {
  id: string;
  /** 끼워지는 쪽 부위(받침대 등)와 받아 주는 쪽 부위(몸통 등) */
  shaft: HousingRegion;
  hole: HousingRegion;
  /** 받는 쪽 바닥 윗면에서 위에 놓인 부품 밑면까지 (mm) */
  gapMm: number;
  /** 끼워지는 부위의 높이 (mm) */
  heightMm: number;
  /** 위에서 누르는 부품 */
  above: ProductInternal;
  /** 같은 두 부위를 잡아 주는 다른 결합 (테이프·나사…). 없으면 none */
  retention: "none" | "screw" | "tape" | "glue" | "snap";
  detail: string;
};

/**
 * slot(끼움) 결합 가운데 "부위가 받는 쪽 바닥에 서 있고, 그 위에 내부 부품이 얹혀 사이에 끼워지는" 경우.
  * (처음 만든 저울 설계: 받침대가 몸통 바닥과 보드 사이 6.8mm에 끼워졌다.) 그 밖의 slot은 치수를 알 수 없다.
 */
/** 치수는 없지만 부위의 설계 여유(toleranceMm)는 있는 끼움 (예: 앞쪽 띠의 핀을 몸통 구멍에 끼움) */
export type LooseSlot = { id: string; shaft: HousingRegion; hole: HousingRegion; retention: SlotFit["retention"]; detail: string; name: string };

export const fitName = (shaft: HousingRegion, hole: HousingRegion) => `${eulReul(shaft.name)} ${hole.name}에 끼우는 자리`;

export function slotFits(project: LocalProject): { fits: SlotFit[]; loose: LooseSlot[]; notBuilt: string[] } {
  const fits: SlotFit[] = [], loose: LooseSlot[] = [], notBuilt: string[] = [];
  const form = project.productForm, housing = project.housing;
  if (!form || !housing) return { fits, loose, notBuilt };
  for (const r of housing.regions) for (const j of r.join) {
    if (j.method !== "slot") continue;
    const target = housing.regions.find((x) => x.id === j.to);
    if (!target) { notBuilt.push(`${r.name}의 끼움: 받는 부위(${j.to})가 하우징 계획에 없어요.`); continue; }
    const other = r.join.filter((x) => x.to === j.to && x !== j).map((x) => x.method).concat(target.join.filter((x) => x.to === r.id).map((x) => x.method));
    const retention = other.includes("screw") || other.includes("heat_insert") ? "screw" : other.includes("tape") ? "tape" : other.includes("glue") ? "glue" : other.includes("snap") ? "snap" : "none";
    const fit = slotUnderPart(r, target, form);
    if (fit) { fits.push({ ...fit, retention, detail: j.detail }); continue; }
    loose.push({ id: `${r.id}-in-${target.id}`, shaft: r, hole: target, retention, detail: j.detail, name: fitName(r, target) });
    notBuilt.push(`${fitName(r, target)}: 구멍·핀·홈의 치수가 설계에 없어서${r.toleranceMm != null ? `, 부위에 적은 끼움 여유 ${r.toleranceMm}mm로만 봤어요.` : " 여유를 계산하지 못했어요."}`);
  }
  return { fits, loose, notBuilt };
}

function slotUnderPart(shaft: HousingRegion, hole: HousingRegion, form: ProductForm): Omit<SlotFit, "retention" | "detail"> | null {
  const sb = regionBox(shaft, form), hb = regionBox(hole, form);
  if (!sb || !hb) return null;
  const floorTop = hb.min[2] + (hole.material.thicknessMm ?? NaN);
  if (!Number.isFinite(floorTop) || Math.abs(sb.min[2] - floorTop) > 0.5) return null;
  const above = form.internals
    .map((p) => ({ p, b: internalBox(p) }))
    .filter(({ b }) => overlapXY(b, sb) && b.min[2] >= sb.min[2] + 0.5)
    .sort((a, b) => a.b.min[2] - b.b.min[2])[0];
  if (!above) return null;
  return { id: `${shaft.id}-in-${hole.id}`, shaft, hole, gapMm: round(above.b.min[2] - floorTop), heightMm: round(sb.max[2] - sb.min[2]), above: above.p };
}

const round = (x: number) => Math.round(x * 1000) / 1000;

/** 받침이 있으면 을, 없으면 를 (한글이 아닌 글자로 끝나면 을(를)) */
export function eulReul(word: string): string {
  const c = word.trim().charCodeAt(word.trim().length - 1);
  if (c < 0xac00 || c > 0xd7a3) return `${word}을(를)`;
  return `${word}${(c - 0xac00) % 28 ? "을" : "를"}`;
}

/** 내부 부품을 담는 부위 (checkHousing과 같은 기준: 부품 중심이 부위 상자 안) */
export function holderOf(part: ProductInternal, housing: LocalProject["housing"], form: ProductForm): HousingRegion | null {
  const [px, py, pz] = part.position;
  const hits = (housing?.regions ?? []).map((r) => ({ r, b: regionBox(r, form) }))
    .filter((x): x is { r: HousingRegion; b: Box3 } => !!x.b && x.r.method !== "none" && px >= x.b.min[0] && px <= x.b.max[0] && py >= x.b.min[1] && py <= x.b.max[1] && pz >= x.b.min[2] && pz <= x.b.max[2]);
  // 여럿이면 가장 넓은 부위(받침대가 아니라 몸통)
  hits.sort((a, b) => (b.b.max[0] - b.b.min[0]) * (b.b.max[1] - b.b.min[1]) - (a.b.max[0] - a.b.min[0]) * (a.b.max[1] - a.b.min[1]));
  return hits[0]?.r ?? null;
}
