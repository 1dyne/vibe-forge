import type { HousingRegion, LocalProject, ProductForm, ShapePart } from "./project-types";
import { freeShape, regionBox, shapeBox } from "./housing-geom";

// 주형 틀과 속 빈 두 쪽 껍데기를 "어떤 값으로 만들지" 정하는 곳(계산만, node 모듈 없음. 화면도 읽는다).
// 실제 도형을 깎아 STL로 내는 일은 서버 전용 lib/housing-solid.ts가 한다.
//
// 값을 지어내지 않는다:
// - 벽 두께는 부위의 material.thicknessMm, 끼움 여유는 부위의 toleranceMm(없으면 프린터 오차)에서만 온다.
// - 틀 벽 여유는 주형 계획 글이 이미 쓰던 10mm다(부위의 mold.marginMm으로 바꿀 수 있다).
// - 빼기 기울기는 달그락에 정해 둔 규칙 값이 없다. 사람이 정하기 전에는 묻는 자리로 둔다.
// - 핀 지름·공기 구멍 지름은 프린트 검사 규칙의 하한(핀 5mm, 구멍 2mm)을 그대로 쓴다.

/** 틀 벽 여유 mm: 주형 계획(moldPlanMd)이 쓰던 "사방 10mm 여유"와 같은 값 */
export const MOLD_MARGIN_MM = 10;
/** 맞춤 핀 지름 mm: 프린트 검사 규칙에서 "5mm보다 가는 핀은 약하다"의 경계 값 (print-check FDM_PIN_WARN_MM) */
export const MOLD_PIN_MM = 5;
/** 공기 구멍 지름 mm: 프린트 검사 규칙의 FDM 구멍 지름 하한 (print-check FDM_HOLE_WARN_MM) */
export const MOLD_VENT_MM = 2;
/** 어림 양에 더하는 여유: 주형 계획 글이 쓰던 10% */
export const CAST_SPARE = 1.1;

/** 프린터 오차 mm: 하우징의 프린터 값이 먼저, 없으면 등록한 메이커스페이스 값 (checkers/print의 printerFacts와 같은 순서). 없으면 null */
export function printToleranceOf(project: Partial<Pick<LocalProject, "housing" | "workflow">>): number | null {
  const spaces = project.workflow?.profile?.makerspaces ?? [];
  const sized = spaces.filter((m) => m.maxPrintMm);
  const pick = sized.length ? [...sized].sort((a, b) => a.maxPrintMm!.reduce((x, y) => x * y, 1) - b.maxPrintMm!.reduce((x, y) => x * y, 1))[0] : spaces[0];
  return project.housing?.printer?.printToleranceMm ?? pick?.printToleranceMm ?? null;
}

export const isCast = (method: HousingRegion["method"]) => method === "resin_cast" || method === "soft_cast";
export const isPrint = (method: HousingRegion["method"]) => method === "print_fdm" || method === "print_resin" || method === "print_flex";

const shapesOf = (region: HousingRegion, form: ProductForm): Array<{ index: number; shape: ShapePart }> => region.shapeRefs.map((index) => ({ index, shape: form.shape[index] })).filter((x): x is { index: number; shape: ShapePart } => !!x.shape);

/** 도형 하나가 벽 두께 t로 속을 비울 만큼 큰지 (위가 열린 그릇 모양 기준. regionStl과 같은 조건) */
export function canHollowOpen(s: ShapePart, t: number): boolean {
  const [sx, sy, sz] = s.size;
  if (s.primitive === "box") return sx > 2 * t + 1 && sy > 2 * t + 1 && sz > t + 1;
  if (s.primitive === "cylinder") return Math.min(sx, sy) / 2 > t + 1 && sz > t + 1;
  return false;
}

/** 공 모양의 속을 비울 때 입구(속심의 목)의 반지름: 그 도형 안에 놓인 안 부품이 지나갈 만큼. 안 부품이 없으면 null(지어내지 않는다) */
export function neckRadiusFor(s: ShapePart, form: ProductForm, clearance: number): number | null {
  const b = shapeBox(s);
  const inside = form.internals.filter((p) => p.position[0] >= b.min[0] && p.position[0] <= b.max[0] && p.position[1] >= b.min[1] && p.position[1] <= b.max[1] && p.position[2] >= b.min[2] - 0.01 && p.position[2] <= b.max[2]);
  if (!inside.length) return null;
  // 부품의 가장 좁은 단면(작은 두 변)의 대각선이 지나가는 원
  return Math.max(...inside.map((p) => { const [a, c] = [...p.size].sort((x, y) => x - y); return Math.hypot(a, c) / 2; })) + clearance;
}

export type CoreKind = "open" | "neck" | "none";
export type MoldSpec = {
  /** 말랑한 재료(늘어나서 빠진다)인지 */
  soft: boolean;
  /** 부을 부품의 벽 두께. null이면 속을 채운 모양으로 붓는다 */
  wallMm: number | null;
  marginMm: number;
  /** 속심에 주는 빼기 기울기(도). 정하지 않았으면 0 */
  draftDeg: number;
  /** 맞춤 핀과 구멍 사이 여유. null이면 핀을 넣지 않는다 */
  pinClearanceMm: number | null;
  pinMm: number;
  pourMm: number;
  ventMm: number;
  /** 도형마다 속심을 어떻게 두는지 (shapeRefs 순서) */
  cores: Array<{ index: number; kind: CoreKind; neckRadiusMm?: number }>;
  /** 사람에게 물어 정해야 하는 것 (틀은 만들지만 이 값이 빠져 있다) */
  questions: string[];
  /** 틀을 만들지 못하는 이유. 있으면 틀 파일을 내놓지 않는다 */
  blocked: string | null;
  notes: string[];
};

/** 주형 부위의 틀을 어떤 값으로 만들지. printToleranceMm: 프린터 오차(있으면 끼움 여유가 없을 때 대신 쓴다) */
export function moldSpec(region: HousingRegion, form: ProductForm, printToleranceMm?: number | null): MoldSpec {
  const soft = region.method === "soft_cast";
  const box = regionBox(region, form);
  const shapes = shapesOf(region, form);
  const wall = region.material.thicknessMm ?? null;
  const margin = region.mold?.marginMm ?? MOLD_MARGIN_MM;
  const draft = region.mold?.draftDeg ?? null;
  const clearance = region.toleranceMm ?? printToleranceMm ?? null;
  const questions: string[] = [], notes: string[] = [];
  let blocked: string | null = null;
  if (!box || !shapes.length) return { soft, wallMm: wall, marginMm: margin, draftDeg: 0, pinClearanceMm: clearance, pinMm: MOLD_PIN_MM, pourMm: 0, ventMm: MOLD_VENT_MM, cores: [], questions, blocked: "이 부위가 가리키는 도형이 없어요.", notes };
  const free = shapes.find((s) => freeShape(s.shape));
  if (free) return { soft, wallMm: wall, marginMm: margin, draftDeg: 0, pinClearanceMm: clearance, pinMm: MOLD_PIN_MM, pourMm: 0, ventMm: MOLD_VENT_MM, cores: [], questions, notes, blocked: `${free.shape.name}: 돌려 놓았거나 파일로 된 모양이라 틀을 저절로 만들지 못했어요. 달그락에게 틀 모양을 직접 만들어 달라고 해 주세요.` };
  const top = box.max[2];
  const cores = shapes.map(({ index, shape }): MoldSpec["cores"][number] => {
    if (wall == null) return { index, kind: "none" };
    // 속심은 틀의 덮개판에 붙어 위에서 내려온다. 그래서 부위의 맨 위까지 올라온 도형만 속을 비울 수 있다
    const reachesTop = Math.abs(shape.position[2] + shape.size[2] - top) < 0.01;
    if ((shape.primitive === "box" || shape.primitive === "cylinder") && canHollowOpen(shape, wall)) {
      if (!reachesTop) { notes.push(`${shape.name}: 위에 다른 도형이 얹혀 있어 속심을 넣을 수 없어요. 속을 채운 모양으로 부어요.`); return { index, kind: "none" }; }
      return { index, kind: "open" };
    }
    if (shape.primitive === "sphere") {
      const [a, b, c] = shape.size.map((v) => v / 2);
      const neck = neckRadiusFor(shape, form, clearance ?? 0);
      if (neck == null) { notes.push(`${shape.name}: 이 도형 안에 놓인 부품이 없어서 속을 채운 모양으로 부어요. 속을 비우려면 완성품 형태(set_product_form)의 안 부품을 이 도형 안에 놓아 주세요. 입구 크기를 그 부품에서 정해요.`); return { index, kind: "none" }; }
      if (!soft) { notes.push(`${shape.name}: 딱딱한 레진은 공 모양 속심에서 빠지지 않아요. 속을 채운 모양으로 부어요. 속을 비우려면 말랑한 주형(soft_cast)으로 바꾸거나, 3D 프린트의 두 쪽 껍데기로 만들어 주세요.`); return { index, kind: "none" }; }
      if (!reachesTop) { notes.push(`${shape.name}: 위에 다른 도형이 얹혀 있어 속심을 넣을 수 없어요. 속을 채운 모양으로 부어요.`); return { index, kind: "none" }; }
      // 안쪽 면을 벽 두께만큼 들이려면 곡면이 그보다 완만해야 한다 (가장 급한 곳의 곡률 반지름 = 짧은 반지름² ÷ 긴 반지름)
      if (wall >= (Math.min(a, b, c) ** 2) / Math.max(a, b, c) - 0.5) { notes.push(`${shape.name}: 벽 두께 ${wall}mm로 속을 비우기에는 너무 납작하거나 작아요. 속을 채운 모양으로 부어요.`); return { index, kind: "none" }; }
      const most = Math.min(a, b) - wall;
      notes.push(`${shape.name}: 입구 지름 ${Math.round(2 * Math.min(neck, most) * 10) / 10}mm는 안에 넣을 가장 큰 부품의 가장 좁은 단면이 지나가는 크기예요. 말랑한 재료라 늘려서 넣고 빼요.`);
      return { index, kind: "neck", neckRadiusMm: Math.min(neck, most) };
    }
    if (shape.primitive === "cone") notes.push(`${shape.name}: 원뿔은 속을 채운 모양으로 부어요.`);
    else notes.push(`${shape.name}: 벽 두께 ${wall}mm로 속을 비우기에는 작아서 속을 채운 모양으로 부어요.`);
    return { index, kind: "none" };
  });
  const hasCore = cores.some((c) => c.kind !== "none");
  if (wall == null) questions.push("벽 두께(material.thicknessMm)를 정해 주세요. 정하기 전에는 속을 채운 모양의 틀만 만들어요. 안에 부품을 넣는 케이스라면 벽 두께가 꼭 필요해요.");
  if (draft == null && hasCore) {
    if (soft) questions.push("빼기 기울기(mold.draftDeg, 도)는 정하지 않았어요. 달그락에는 정해 둔 기울기 값이 없어요. 말랑한 재료는 늘어나서 빠지므로 기울기 없이 만들었어요. 속심에서 잘 안 빠지면 재료 설명서의 권장 값을 넣어 다시 만들어 주세요.");
    else blocked = "딱딱한 레진은 속심에서 빠지려면 빼기 기울기가 필요해요. 달그락에는 정해 둔 기울기 값이 없어요. 쓰려는 레진의 설명서나 주형을 해 본 분에게 물어 기울기(mold.draftDeg, 도)를 정해 주세요. 정하기 전에는 틀 파일을 만들지 않아요.";
  }
  if (clearance == null) questions.push("맞춤 핀과 구멍 사이 여유(끼움 공차 toleranceMm, 또는 프린터 오차 printer.printToleranceMm)를 정해 주세요. 정하기 전에는 핀 없이 만들어요. 그때는 고무줄이나 집게로 두 쪽을 맞춰 잡아 주세요.");
  const pin = Math.min(MOLD_PIN_MM, margin - 4);
  if (pin < MOLD_PIN_MM) notes.push(`틀 벽 여유가 ${margin}mm라 맞춤 핀을 ${pin}mm로 줄였어요. 5mm보다 가는 핀은 약해요.`);
  // 붓는 구멍: 틀 벽 여유에서 2mm를 뺀 지름. 가장 아래 도형보다 넓어지지 않게 줄인다
  const lowest = [...shapes].sort((p, q) => p.shape.position[2] - q.shape.position[2] || q.shape.size[0] * q.shape.size[1] - p.shape.size[0] * p.shape.size[1])[0].shape;
  const pour = Math.max(MOLD_VENT_MM, Math.min(margin - 2, Math.min(lowest.size[0], lowest.size[1]) - 1));
  if (shapes.length > 1) notes.push("도형이 여러 개인 부위예요. 붓는 구멍과 공기 구멍은 가장 아래 도형에만 냈어요. 부어 보고 공기가 갇히는 곳이 있으면 그 자리에 2mm 구멍을 더 뚫어 주세요.");
  return { soft, wallMm: wall, marginMm: margin, draftDeg: draft ?? 0, pinClearanceMm: clearance, pinMm: pin, pourMm: pour, ventMm: MOLD_VENT_MM, cores, questions, blocked, notes };
}

/** 도형 하나의 부피 mm³ (꽉 찬 모양) */
function solidMm3(s: ShapePart): number {
  const [a, b, c] = s.size;
  if (s.primitive === "box") return a * b * c;
  const r = Math.min(a, b) / 2;
  if (s.primitive === "cylinder") return Math.PI * r * r * c;
  if (s.primitive === "cone") return (Math.PI * r * r * c) / 3;
  return (4 / 3) * Math.PI * (a / 2) * (b / 2) * (c / 2);
}

/**
 * 부을 재료의 부피 어림 mm³: 속심이 들어가는 도형은 속 빈 모양(위가 열린 그릇)으로, 나머지는 꽉 찬 모양으로 센다.
 * 겹치는 도형, 빼기 기울기, 공 모양의 속은 세지 않은 어림이다. 정확한 값은 서버가 틀을 만들 때 다시 잰다(housing-solid).
 */
export function castVolumeMm3(region: HousingRegion, form: ProductForm, spec = moldSpec(region, form)): { mm3: number; hollow: boolean } {
  let mm3 = 0, hollow = false;
  for (const { index, shape } of shapesOf(region, form)) {
    const core = spec.cores.find((c) => c.index === index);
    const t = spec.wallMm ?? 0;
    const [a, b, c] = shape.size;
    if (core?.kind === "open" && shape.primitive === "box") { mm3 += a * b * c - (a - 2 * t) * (b - 2 * t) * (c - t); hollow = true; }
    else if (core?.kind === "open" && shape.primitive === "cylinder") { const r = Math.min(a, b) / 2; mm3 += Math.PI * (r * r * c - (r - t) * (r - t) * (c - t)); hollow = true; }
    else if (core?.kind === "neck") { mm3 += solidMm3(shape) - (4 / 3) * Math.PI * (a / 2 - t) * (b / 2 - t) * (c / 2 - t); hollow = true; }
    else mm3 += solidMm3(shape);
  }
  return { mm3, hollow };
}

// ───────────── 속 빈 두 쪽 껍데기 (3D 프린트) ─────────────

export type SplitAxis = "x" | "y" | "z";
export const AXIS_INDEX: Record<SplitAxis, 0 | 1 | 2> = { x: 0, y: 1, z: 2 };
export const HALF_NAMES: Record<SplitAxis, [string, string]> = { x: ["왼쪽", "오른쪽"], y: ["앞쪽", "뒤쪽"], z: ["아래쪽", "위쪽"] };

/** 가르는 면 제안: 가장 짧은 방향에 수직으로, 가운데에서 자르면 입구가 가장 넓다 */
export function proposeSplit(sizeMm: [number, number, number], min: [number, number, number]): { axis: SplitAxis; atMm: number; openingMm: [number, number]; why: string } {
  const k = sizeMm.indexOf(Math.min(...sizeMm)) as 0 | 1 | 2;
  const axis = (["x", "y", "z"] as const)[k];
  const opening = sizeMm.filter((_, i) => i !== k) as [number, number];
  return { axis, atMm: Math.round((min[k] + sizeMm[k] / 2) * 10) / 10, openingMm: opening, why: `가장 짧은 방향(${{ x: "가로", y: "세로", z: "높이" }[axis]} ${Math.round(sizeMm[k] * 10) / 10}mm)의 가운데에서 가르면 입구가 ${opening.map((v) => Math.round(v * 10) / 10).join(" × ")}mm로 가장 넓어 부품을 넣기 쉬워요.` };
}

export type ShellSpec = {
  applies: boolean;
  /** 왜 두 쪽 껍데기를 내는지 (사람이 정했는지, 공·원뿔이 있어서인지) */
  reason: string;
  wallMm: number;
  axis: SplitAxis;
  atMm: number;
  /** 두 쪽을 맞추는 턱의 끼움 여유. null이면 턱을 넣지 않는다 */
  clearanceMm: number | null;
  questions: string[];
  notes: string[];
};

/** 프린트 부위를 속이 빈 두 쪽 껍데기로 낼지와 그 값. 사람이 split을 정했거나, 공·원뿔이 들어 있으면(위가 열린 그릇으로 낼 수 없다) 낸다 */
export function shellSpec(region: HousingRegion, form: ProductForm, printToleranceMm?: number | null): ShellSpec {
  const shapes = shapesOf(region, form);
  const box = regionBox(region, form);
  const curved = shapes.some((s) => s.shape.primitive === "sphere" || s.shape.primitive === "cone");
  const wall = Math.max(1.2, region.material.thicknessMm ?? 2);
  const none: ShellSpec = { applies: false, reason: "", wallMm: wall, axis: "z", atMm: 0, clearanceMm: null, questions: [], notes: [] };
  if (!isPrint(region.method) || !box || !shapes.length || (!region.split && !curved) || shapes.some((s) => freeShape(s.shape))) return none;
  const size = [0, 1, 2].map((i) => box.max[i] - box.min[i]) as [number, number, number];
  const proposal = proposeSplit(size, box.min);
  const axis = region.split?.axis ?? proposal.axis;
  const k = AXIS_INDEX[axis];
  const mid = Math.round((box.min[k] + size[k] / 2) * 10) / 10;
  const asked = region.split?.atMm;
  const notes: string[] = [], questions: string[] = [];
  let at = asked ?? mid;
  if (at <= box.min[k] + wall + 0.5 || at >= box.max[k] - wall - 0.5) { notes.push(`가르는 자리(${at}mm)가 벽에 너무 가까워 가운데(${mid}mm)로 옮겼어요.`); at = mid; }
  if (!region.split) notes.push(`가르는 면은 달그락이 골랐어요: ${proposal.why} 다른 면이 좋으면 부위의 split(axis, atMm)을 정해 주세요.`);
  notes.push("파일은 뽑는 방향으로 놓여 있어요. 첫째 쪽은 가른 면이 위로, 둘째 쪽은 가른 면이 바닥으로 가요. 바닥이 둥근 쪽은 서포트가 필요해요.");
  const clearance = region.toleranceMm ?? printToleranceMm ?? null;
  if (clearance == null) questions.push("두 쪽을 맞추는 턱의 끼움 여유(toleranceMm)를 정해 주세요. 정하기 전에는 턱 없이 만들어요. 그때는 테이프나 접착제로 맞춰 붙여야 해요.");
  return { applies: true, reason: region.split ? "부위에 가르는 면(split)을 정해서" : "공·원뿔 모양은 위가 열린 그릇으로 낼 수 없어서", wallMm: wall, axis, atMm: at, clearanceMm: clearance, questions, notes };
}

/** 이 부위에서 서버가 만들어 내는 입체 파일 (STL). 작업대 목록과 내려받기 경로가 같은 목록을 쓴다 */
export type SolidFile = { piece: "mold-a" | "mold-b" | "mold-core" | "shell-a" | "shell-b" | "body-a" | "body-b" | `body-${number}`; label: string; suffix: string };
export function solidFiles(region: HousingRegion, form: ProductForm, printToleranceMm?: number | null): { files: SolidFile[]; questions: string[]; blocked: string | null; notes: string[] } {
  if (isCast(region.method)) {
    const spec = moldSpec(region, form, printToleranceMm);
    if (spec.blocked) return { files: [], questions: spec.questions, blocked: spec.blocked, notes: spec.notes };
    const hasCore = spec.cores.some((c) => c.kind !== "none");
    return { questions: spec.questions, blocked: null, notes: spec.notes, files: [
      { piece: "mold-a", label: "틀 왼쪽 (핀 있는 쪽)", suffix: "틀-왼쪽" }, { piece: "mold-b", label: "틀 오른쪽 (구멍 있는 쪽)", suffix: "틀-오른쪽" },
      { piece: "mold-core", label: hasCore ? "틀 밑판과 속심" : "틀 밑판", suffix: hasCore ? "틀-밑판과속심" : "틀-밑판" }
    ] };
  }
  const shell = shellSpec(region, form, printToleranceMm);
  if (!shell.applies) return { files: [], questions: [], blocked: null, notes: [] };
  const [a, b] = HALF_NAMES[shell.axis];
  return { questions: shell.questions, blocked: null, notes: shell.notes, files: [
    { piece: "shell-a", label: `속 빈 껍데기 ${a}`, suffix: `껍데기-${a}` }, { piece: "shell-b", label: `속 빈 껍데기 ${b}`, suffix: `껍데기-${b}` }
  ] };
}
