import { unfoldNet, type Net } from "../apps/web/lib/housing-unfold";
import type { HousingRegion, ProductForm } from "../apps/web/lib/project-types";

// 전개도 견본: 글 라벨이 겹치기 쉬운 모양을 모았다(작은 면에 구멍 여럿, 긴 이름, 아주 작은 상자).
// tests/unfold-labels.test.ts 가 쓰고, 눈으로 볼 그림을 꺼낼 때도 쓴다.

type Feature = ProductForm["features"][number];
const hole = (name: string, facing: Feature["facing"], position: [number, number, number], size: [number, number], kind: Feature["kind"] = "port"): Feature => ({ name, kind, facing, position, size });

/** 도형 0: 작은 상자(60×40×24), 1: 통(지름 40, 높이 50), 2: 아주 작은 상자(22×16×9), 3: 큰 상자(180×120×70), 4: 손목 띠(70×56×22) */
export const sampleForm: ProductForm = {
  summary: "견본", answers: [{ question: "크기", answer: "손바닥" }],
  shape: [
    { name: "케이스", primitive: "box", size: [60, 40, 24], position: [0, 0, 0] },
    { name: "통", primitive: "cylinder", size: [40, 40, 50], position: [200, 0, 0] },
    { name: "꼬마", primitive: "box", size: [22, 16, 9], position: [400, 0, 0] },
    { name: "큰 상자", primitive: "box", size: [180, 120, 70], position: [700, 0, 0] },
    { name: "띠", primitive: "box", size: [70, 56, 22], position: [1000, 0, 0] }
  ],
  features: [
    // 작은 상자: 앞면(60×24)에 구멍 넷, 그중 둘은 가운데(면 이름 자리)에 있다
    hole("충전 구멍", "front", [0, -20, 12], [10, 4]),
    hole("전원 단추", "front", [-16, -20, 12], [6, 6], "button"),
    hole("이어폰 구멍", "front", [16, -20, 13], [5, 5]),
    hole("상태 알림 등", "front", [0, -20, 20], [3, 3], "led"),
    hole("단추", "top", [-10, 5, 24], [8, 8], "button"),
    hole("화면", "top", [8, 0, 24], [22, 14], "screen"),
    hole("바람 구멍", "left", [-30, 0, 12], [12, 6]),
    hole("메모리 카드 넣는 긴 구멍", "right", [30, 0, 12], [14, 3]),
    hole("나사 자리", "bottom", [0, 0, 0], [4, 4]),
    hole("끈 구멍", "back", [20, 20, 12], [4, 4]),
    // 통
    hole("충전 구멍", "front", [200, -20, 10], [10, 4]),
    hole("단추", "front", [200, -20, 25], [8, 8], "button"),
    hole("소리 구멍", "right", [220, 0, 25], [6, 6]),
    hole("화면", "top", [200, 0, 50], [16, 10], "screen"),
    hole("나사 자리", "bottom", [200, 0, 0], [4, 4]),
    // 아주 작은 상자: 면이 글보다 작다
    hole("충전 구멍", "front", [400, -8, 4.5], [9, 3.5]),
    hole("단추", "top", [396, 0, 9], [5, 5], "button"),
    hole("등", "top", [405, 0, 9], [2, 2], "led"),
    hole("끈 구멍", "left", [389, 0, 4.5], [3, 3]),
    // 큰 상자
    hole("전원 구멍", "back", [740, 60, 20], [12, 9]),
    hole("화면", "front", [700, -60, 40], [80, 40], "screen"),
    hole("단추 하나", "front", [640, -60, 12], [10, 10], "button"),
    hole("단추 둘", "front", [655, -60, 12], [10, 10], "button"),
    hole("단추 셋", "front", [670, -60, 12], [10, 10], "button"),
    // 띠
    hole("감지기 창", "front", [1000, -28, 11], [12, 8]),
    hole("충전 구멍", "front", [1015, -28, 11], [9, 4]),
    hole("단추", "right", [1035, 0, 11], [6, 6], "button")
  ],
  internals: [], material: "PP", updatedAt: ""
};

export const sampleRegion = (o: Partial<HousingRegion> = {}): HousingRegion => ({ id: "wrap", name: "감싸개", role: "부품을 감싼다", shapeRefs: [0], method: "pp_sheet", why: "가벼워서", material: { name: "PP", thicknessMm: 0.75 }, join: [], toleranceMm: null, outputs: [], process: ["자르기", "접기", "붙이기"], costKRW: null, timeHours: null, feasible: "unknown", ...o });
const thick = { method: "plastic_form" as const, material: { name: "PP 판", thicknessMm: 3 } };

/** 견본 부위들: 모양(각진 상자·둥근 상자·감는 통·띠) × 뚜껑(붙음·따로) × 판(얇은 시트·두꺼운 판) */
export const sampleRegions: Record<string, HousingRegion> = {
  "각진-상자-얇은": sampleRegion(),
  "각진-상자-두꺼운": sampleRegion(thick),
  "각진-상자-뚜껑-따로-얇은": sampleRegion({ unfold: { style: "box", lid: "separate" } }),
  "각진-상자-뚜껑-따로-두꺼운": sampleRegion({ ...thick, unfold: { style: "box", lid: "separate" } }),
  "둥근-상자-얇은": sampleRegion({ unfold: { style: "rounded_box", lid: "separate", cornerRadiusMm: 6 } }),
  "둥근-상자-두꺼운": sampleRegion({ ...thick, unfold: { style: "rounded_box", lid: "separate", cornerRadiusMm: 6 } }),
  "감는-통-얇은": sampleRegion({ shapeRefs: [1] }),
  "감는-통-두꺼운": sampleRegion({ ...thick, shapeRefs: [1] }),
  "띠-얇은": sampleRegion({ shapeRefs: [4], unfold: { style: "band" } }),
  "띠-두꺼운": sampleRegion({ ...thick, shapeRefs: [4], unfold: { style: "band", cornerRadiusMm: 10 } }),
  "꼬마-상자-얇은": sampleRegion({ shapeRefs: [2] }),
  "꼬마-상자-두꺼운": sampleRegion({ ...thick, shapeRefs: [2], material: { name: "PP 판", thicknessMm: 2 } }),
  "꼬마-둥근-상자-얇은": sampleRegion({ shapeRefs: [2], unfold: { style: "rounded_box", lid: "separate", cornerRadiusMm: 3 } }),
  "큰-상자-얇은": sampleRegion({ shapeRefs: [3] })
};

export function sampleNets(): Record<string, Net> {
  return Object.fromEntries(Object.entries(sampleRegions).map(([name, region]) => {
    const net = unfoldNet(region, sampleForm).net;
    if (!net) throw new Error(`견본 ${name}의 전개도를 만들지 못했어요.`);
    return [name, net];
  }));
}
