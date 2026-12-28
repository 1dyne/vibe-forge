import type { ProductForm, ProductInternal } from "./project-types";
import { findCard } from "./parts/catalog";

// 완성품 형태의 부품 배치를 서버가 직접 잰다. 모델이 좌표를 암산으로 내기 때문에
// "말로는 맞는데 숫자로는 겹치는" 배치가 흔하다. 여기서 잡은 것은 도구 결과와
// 화면에 그대로 나가서, 모델이 고치고 사람이 눈으로 확인한다.
//
// 좌표계: x는 왼쪽(-)→오른쪽(+), y는 뒤(-)→앞(+), z는 바닥 높이. 부품 position은 바닥 중심.

export type FormFinding = { severity: "blocked" | "warning" | "info"; code: "overlap" | "card_size" | "unknown_card" | "unmeasured" | "outside" | "stack_gap"; refs: string[]; message: string };

const TOUCH = 0.3; // 이보다 얕게 닿는 것은 맞닿은 것으로 본다(mm)
const CARD_TOLERANCE = 1; // 카드 치수와 이만큼까지는 같은 것으로 본다(mm)

/** 회전을 반영한 실제 차지 크기 [x, y, z] */
export function footprint(part: ProductInternal): [number, number, number] {
  const [x, y, z] = part.size;
  return part.rotation === 90 || part.rotation === 270 ? [y, x, z] : [x, y, z];
}

type Box = { min: [number, number, number]; max: [number, number, number] };
function boxOf(part: ProductInternal): Box {
  const [sx, sy, sz] = footprint(part);
  const [px, py, pz] = part.position;
  return { min: [px - sx / 2, py - sy / 2, pz], max: [px + sx / 2, py + sy / 2, pz + sz] };
}
const depth = (a: Box, b: Box) => [0, 1, 2].map((i) => Math.min(a.max[i], b.max[i]) - Math.max(a.min[i], b.min[i])) as [number, number, number];
const mm = (value: number) => `${Math.round(value * 10) / 10}mm`;
const stacked = (a: ProductInternal, b: ProductInternal) => !!a.stackedWith?.includes(b.ref) || !!b.stackedWith?.includes(a.ref);

export function checkProductForm(form: Pick<ProductForm, "shape" | "internals">): FormFinding[] {
  const out: FormFinding[] = [];
  const parts = form.internals;

  for (const part of parts) {
    const card = findCard(part.catalogId);
    if (part.catalogId && !card) out.push({ severity: "warning", code: "unknown_card", refs: [part.ref], message: `${part.ref}: 부품 카드 '${part.catalogId}'를 찾을 수 없어요. find_part_cards로 다시 찾아주세요.` });
    const dims = card?.dimensionsMm;
    if (dims) {
      // 가로·세로는 어느 쪽으로 놓았는지 알 수 없으니 큰 쪽끼리, 작은 쪽끼리 견준다.
      const [cardLong, cardShort] = [Math.max(dims[0], dims[1]), Math.min(dims[0], dims[1])];
      const [long, short] = [Math.max(part.size[0], part.size[1]), Math.min(part.size[0], part.size[1])];
      const heightOff = dims[2] != null && Math.abs(part.size[2] - dims[2]) > CARD_TOLERANCE;
      if (Math.abs(long - cardLong) > CARD_TOLERANCE || Math.abs(short - cardShort) > CARD_TOLERANCE || heightOff) {
        const own = part.sizeBasis === "measured" || part.sizeBasis === "datasheet"; // 손에 있는 부품을 잰 값이 카드보다 앞선다
        if (own) out.push({ severity: "warning", code: "card_size", refs: [part.ref], message: `${part.ref}: ${part.sizeBasis === "measured" ? "잰 크기" : "데이터시트 크기"} ${part.size.join("×")}mm로 설계해요. 부품 카드는 ${dims[0]}×${dims[1]}×${dims[2] ?? "?"}mm라서 달라요. 같은 부품인지만 한 번 봐 주세요.` });
        else out.push({ severity: "blocked", code: "card_size", refs: [part.ref], message: `${part.ref}: 크기가 부품 카드와 달라요. 카드는 ${dims[0]}×${dims[1]}×${dims[2] ?? "높이 확인 필요"}mm인데 ${part.size.join("×")}mm로 넣었어요. 카드 치수로 고치거나, 직접 잰 값이면 sizeBasis를 measured로 적어 주세요.` });
      }
    }
    const measured = part.sizeBasis === "measured" || part.sizeBasis === "datasheet" || (part.sizeBasis === "card" && !!dims) || (!part.sizeBasis && !!dims);
    if (!measured) out.push({ severity: "warning", code: "unmeasured", refs: [part.ref], message: `${part.ref} (${part.label}): 크기가 확인되지 않은 값이에요. 출력 전에 실제 부품을 재거나 판매 페이지·데이터시트로 확인해야 해요.` });
  }

  for (let i = 0; i < parts.length; i++) {
    for (let j = i + 1; j < parts.length; j++) {
      const [a, b] = [parts[i], parts[j]];
      const d = depth(boxOf(a), boxOf(b));
      const declared = stacked(a, b);
      if (d.every((v) => v > TOUCH)) {
        const text = `${a.ref}와 ${b.ref}가 겹쳐요 (좌우 ${mm(d[0])}, 앞뒤 ${mm(d[1])}, 높이 ${mm(d[2])}).`;
        if (declared) out.push({ severity: "info", code: "overlap", refs: [a.ref, b.ref], message: `${text} 서로 꽂히는 부품으로 표시돼 있어 허용했어요. 실제로 꽂았을 때의 전체 크기를 재서 확인해주세요.` });
        else out.push({ severity: "blocked", code: "overlap", refs: [a.ref, b.ref], message: `${text} 같은 자리에 두 부품이 들어갈 수 없어요. 위치를 옮기거나, 헤더로 서로 꽂히는 부품이면 stackedWith에 적어주세요.` });
      } else if (declared) {
        const gap = Math.max(...d.map((v) => -v));
        if (gap > 3) out.push({ severity: "warning", code: "stack_gap", refs: [a.ref, b.ref], message: `${a.ref}와 ${b.ref}는 서로 꽂힌다고 했는데 ${mm(gap)} 떨어져 있어요. 꽂힌 상태의 위치로 고쳐주세요.` });
      }
    }
  }

  // 외형 밖으로 나가는 부품. 외형은 여러 도형의 합이므로 가장 바깥 범위와 견준다.
  // 몸체가 여럿(손에 쥐는 것과 받침)이면 그 부품이 들어 있는 몸체하고만 견준다: 옆 몸체가 커도 이 몸체에 들어가는 것은 아니다.
  if (form.shape.length) {
    const names = ["좌우", "앞뒤", "높이"], groups = bodyBoxes(form.shape);
    for (const part of parts) {
      const b = boxOf(part), outOf = (g: Box) => [0, 1, 2].map((i) => Math.max(g.min[i] - b.min[i], b.max[i] - g.max[i]));
      // 부품의 가운데에서 가장 가까운 몸체(평면에서)
      const away = (g: Box) => Math.hypot(...[0, 1].map((i) => { const c = (b.min[i] + b.max[i]) / 2; return Math.max(g.min[i] - c, 0, c - g.max[i]); }));
      const home = groups.reduce((best, g) => (away(g) < away(best) - 0.01 ? g : best)), over = outOf(home), worst = Math.max(...over);
      if (worst <= 1) continue;
      const own = [...part.size].sort((x, y) => y - x), room = [0, 1, 2].map((i) => home.max[i] - home.min[i]).sort((x, y) => y - x), long = own.findIndex((v, i) => v > room[i]);
      const never = long >= 0 ? ` ${mm(own[0])}×${mm(own[1])}×${mm(own[2])} 부품이라 돌려 놓아도 이 외형(${room.map((v) => mm(v)).join("×")})에는 들어가지 않아요. 외형을 키우거나 더 작은 부품으로 바꿔야 해요.` : " 외형을 키우거나 부품을 안쪽으로 옮겨주세요.";
      out.push({ severity: "blocked", code: "outside", refs: [part.ref], message: `${part.ref}가 외형 밖으로 ${mm(worst)} 나가요 (${names[over.indexOf(worst)]} 방향).${never}` });
    }
  }
  return out;
}

/** 서로 닿은(2mm 안) 도형끼리 묶은 몸체의 범위. 떨어져 있는 몸체는 따로 센다 */
function bodyBoxes(shape: ProductForm["shape"]): Box[] {
  const boxes = shape.map((s): Box => ({ min: [s.position[0] - s.size[0] / 2, s.position[1] - s.size[1] / 2, s.position[2]], max: [s.position[0] + s.size[0] / 2, s.position[1] + s.size[1] / 2, s.position[2] + s.size[2]] }));
  const near = (a: Box, b: Box) => [0, 1, 2].every((i) => a.min[i] <= b.max[i] + 2 && b.min[i] <= a.max[i] + 2);
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (near(boxes[i], boxes[j])) {
    boxes[i] = { min: [0, 1, 2].map((k) => Math.min(boxes[i].min[k], boxes[j].min[k])) as Box["min"], max: [0, 1, 2].map((k) => Math.max(boxes[i].max[k], boxes[j].max[k])) as Box["max"] };
    boxes.splice(j, 1); i = -1; break;
  }
  return boxes;
}

/** 모델과 사람이 "내가 생각한 자리가 맞나"를 말로 되읽을 수 있게 한 줄씩 푼다. 좌우가 뒤집힌 배치를 잡는 용도. */
export function placementReadback(form: Pick<ProductForm, "internals">): string[] {
  const side = (v: number, minus: string, plus: string) => Math.abs(v) < 2 ? "가운데" : v < 0 ? `${minus} ${mm(-v)}` : `${plus} ${mm(v)}`;
  return form.internals.map((part) => {
    const [sx, sy, sz] = footprint(part);
    const [x, y, z] = part.position;
    return `${part.ref}: 앞에서 볼 때 ${side(x, "왼쪽", "오른쪽")}, ${side(y, "뒤쪽", "앞쪽")}, 바닥에서 ${mm(z)}~${mm(z + sz)} · 차지하는 크기 좌우 ${mm(sx)} × 앞뒤 ${mm(sy)} × 높이 ${mm(sz)}`;
  });
}
