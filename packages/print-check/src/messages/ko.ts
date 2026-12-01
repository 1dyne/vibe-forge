// 한국어 문구 (기본). 하드웨어를 처음 하는 사람이 읽고 바로 움직일 수 있게, 존댓말 해요체로 써요.
// ref 자리에는 부품·기능의 이름(name)이 들어가요. 이름이 없으면 "몸통의 벽"처럼 종류로 불러요.
import { dims, n, pct, type Msg } from "./format.js";
import { j } from "./josa.js";
import type { Feature } from "../types.js";

type Ref = { ref: string };
const err = (tol: number, assumed: boolean) => `오차 ±${n(tol)}mm${assumed ? "(정해 주지 않아 안내서의 일반값을 썼어요)" : ""}`;

const FEATURE_WORD: Record<Feature["type"], string> = {
  wall: "벽", hole: "구멍", boss: "기둥", pin: "핀", overhang: "기울어진 아랫면", bridge: "다리(브리지)", text: "글자",
  snap: "스냅 고리", livingHinge: "얇은 경첩", slot: "홈", tab: "끼우는 부분", screw: "나사 자리", opening: "케이블 구멍"
};

/** 빠진 값을 사람이 알아들을 말로. 경로의 끝부분(가장 긴 것부터)으로 찾아요. */
const FIELDS: Record<string, string> = {
  "process.nozzleMm": "프린터 노즐 굵기(mm, 보통 0.4)",
  "process.layerHeightMm": "출력 층 높이(mm, 보통 0.2)",
  "process.bedMm": "프린터가 뽑을 수 있는 크기(가로×세로×높이 mm)",
  "process.supportsAllowed": "서포트(받침)를 써도 되는지",
  "process.dimensionalErrorMm": "프린터 치수 오차(± mm, 시험 조각을 뽑아 재 보면 알 수 있어요)",
  "dimensionalErrorMm": "프린터 치수 오차(± mm, 시험 조각을 뽑아 재 보면 알 수 있어요)",
  "material": "재료 이름(PLA, PETG 같은)",
  "sizeMm": "부품 전체 크기(가로×세로×높이 mm)",
  "thicknessMm": "두께(mm)",
  "heightMm": "높이(mm)",
  "freeStanding": "옆에서 받쳐 주는 것 없이 혼자 서 있는 벽인지",
  "diameterMm": "지름(mm)",
  "axis": "출력할 때 세워지는지 눕혀지는지",
  "outerDiameterMm": "바깥 지름(mm)",
  "angleDeg": "기울기(수직에서 몇 도인지)",
  "spanMm": "양 끝 사이 거리(mm)",
  "strokeWidthMm": "글자 획 굵기(mm)",
  "depthMm": "깊이(mm)",
  "lengthMm": "길이(mm)",
  "deflectionMm": "걸릴 때 휘는 양(mm)",
  "beamAxis": "고리가 세워져서 출력되는지 눕혀져서 출력되는지",
  "printedFlat": "경첩을 눕혀서 출력하는지",
  "screw": "나사 크기(M3 같은)",
  "holeDiameterMm": "구멍 지름(mm)",
  "engagementMm": "나사가 플라스틱에 물리는 길이(mm)",
  "wallAroundMm": "구멍 둘레의 살 두께(mm)",
  "insert.recommendedHoleMm": "인서트 제조사가 권하는 구멍 지름(데이터시트 값)",
  "insert.lengthMm": "인서트 길이(데이터시트 값)",
  "insert.outerDiameterMm": "인서트 바깥 지름(데이터시트 값)",
  "pocketAcrossFlatsMm": "너트 자리의 마주 보는 변 사이 거리(mm)",
  "pocketDepthMm": "너트 자리 깊이(mm)",
  "nut.acrossFlatsMm": "너트의 마주 보는 변 사이 거리(mm)",
  "nut.thicknessMm": "너트 두께(mm)",
  "widthMm": "폭(mm)",
  "connector.widthMm": "꽂을 플러그 몸통의 폭(mm, 금속 말고 플라스틱 부분)",
  "connector.heightMm": "꽂을 플러그 몸통의 높이(mm, 플라스틱 부분)",
  "clampsPrintedPart": "이 나사가 출력한 플라스틱을 눌러 조이는지",
  "loadPath": "이 나사가 센서(저울 같은)의 힘이 지나는 곳에 있는지",
  "retention": "끼운 뒤 무엇으로 고정하는지(테이프·나사·접착제·없음)",
  "hole.sizeMm": "구멍이나 홈의 안쪽 크기(mm)",
  "shaft.sizeMm": "들어가는 쪽의 바깥 크기(mm)",
  "designClearanceMm": "설계한 틈(mm)",
  "hollow.drainHoleDiameterMm": "레진이 빠질 구멍의 지름(mm, 없으면 0)"
};

export const ko = {
  field(path: string): string {
    const parts = path.split(".");
    for (let i = 0; i < parts.length; i++) {
      const key = parts.slice(i).join(".");
      if (FIELDS[key]) return FIELDS[key];
    }
    return parts[parts.length - 1] ?? path;
  },
  label: {
    part: (name: string) => name,
    feature: (part: string, type: Feature["type"], name?: string) => `${part}의 ${name ?? FEATURE_WORD[type]}`,
    fit: (hole: string, shaft: string) => `${hole}에 끼우는 ${shaft}`,
    process: "프린터 설정",
    perimeters: (k: number, nozzle: number) => `노즐 ${n(nozzle)}mm로 ${k}줄`,
    resin: "레진"
  },
  /** 빠진 값 때문에 못 한 검사 */
  skip: (subjects: string[], needs: string[]): string => `다음을 알려 주시면 확인할 수 있어요: ${needs.join(", ")} (대상: ${subjects.join(", ")})`,
  notClosed: (subjects: string[]): string => `메시가 닫혀 있지 않아서 부피를 정확히 셀 수 없어요. 메시를 먼저 고치면 확인할 수 있어요. (대상: ${subjects.join(", ")})`,
  unknownMaterial: (subjects: string[], material: string): string => `재료 "${material}"의 기준값을 몰라서 확인하지 못했어요. PLA·PETG·ABS·ASA·PA·PP·TPU 중 하나로 알려 주시면 확인할 수 있어요. (대상: ${subjects.join(", ")})`,
  unknownRef: (subjects: string[], ref: string): string => `"${ref}"라는 부품이나 기능을 찾지 못했어요. 이름(id)을 맞게 적어 주시면 확인할 수 있어요. (대상: ${subjects.join(", ")})`,

  "bed-size-exceeded": {
    tooBig: (p: Ref & { size: number[]; bed: number[] }): Msg => ({
      message: `${j(p.ref, "이가")} 프린터가 한 번에 뽑을 수 있는 크기보다 커요.`,
      evidence: `부품 ${dims(p.size)}mm, 출력 공간 ${dims(p.bed)}mm`,
      fix: "부품을 둘로 나눠 나사나 접착제로 잇거나, 더 큰 프린터(메이커스페이스·출력 대행)를 쓰세요."
    }),
    rotate: (p: Ref & { size: number[]; bed: number[] }): Msg => ({
      message: `${j(p.ref, "은는")} 출력판 위에서 90° 돌려 놓아야 들어가요.`,
      evidence: `부품 ${dims(p.size)}mm, 출력 공간 ${dims(p.bed)}mm`,
      fix: "슬라이서에서 부품을 위에서 보고 90° 돌려 놓으세요."
    })
  },
  "wall-too-thin": {
    thin: (p: Ref & { t: number; min: number; basis: string; blocked: boolean }): Msg => ({
      message: p.blocked
        ? `${j(p.ref, "이가")} 너무 얇아서 프린터가 아예 그리지 않거나 빠진 채로 나와요.`
        : `${j(p.ref, "이가")} 얇아서 약하고, 군데군데 비어 보일 수 있어요.`,
      evidence: `두께 ${n(p.t)}mm < 기준 ${n(p.min)}mm (${p.basis})`,
      fix: `두께를 ${n(p.min)}mm 이상으로 하세요.`
    }),
    enclosure: (p: Ref & { t: number; min: number }): Msg => ({
      message: `${j(p.ref, "은는")} 뽑을 수는 있지만, 하우징 겉벽으로는 얇은 편이에요. 떨어뜨리거나 누르면 금이 가기 쉬워요.`,
      evidence: `두께 ${n(p.t)}mm < 하우징 벽 권장 ${n(p.min)}mm`,
      fix: `튼튼해야 하면 ${n(p.min)}mm 이상으로 하거나, 안쪽에 리브를 넣으세요.`
    })
  },
  "wall-slender": {
    slender: (p: Ref & { h: number; t: number; max: number }): Msg => ({
      message: `${j(p.ref, "은는")} 혼자 서 있는 높고 얇은 벽이라 출력 중에 흔들리거나 쓰다가 부러지기 쉬워요.`,
      evidence: `높이 ${n(p.h)}mm ÷ 두께 ${n(p.t)}mm = ${n(p.h / p.t)} > ${p.max}`,
      fix: "벽을 두껍게 하거나, 모서리·리브(보강 날개)로 옆을 받쳐 주세요."
    })
  },
  "layer-height-ratio": {
    tooThick: (p: { layer: number; nozzle: number; max: number }): Msg => ({
      message: "층 높이가 노즐에 비해 커서 층끼리 잘 붙지 않아 약해질 수 있어요.",
      evidence: `층 ${n(p.layer)}mm > 노즐 ${n(p.nozzle)}mm × ${p.max} = ${n(p.nozzle * p.max)}mm`,
      fix: `층 높이를 ${n(p.nozzle * p.max)}mm 이하로 낮추세요.`
    }),
    tooThin: (p: { layer: number; min: number }): Msg => ({
      message: "층 높이가 아주 작아요. 출력 시간이 많이 길어지고 이득은 적어요.",
      evidence: `층 ${n(p.layer)}mm < ${n(p.min)}mm`
    })
  },
  "overhang-unsupported": {
    ceiling: (p: Ref & { angle: number }): Msg => ({
      message: `${j(p.ref, "은는")} 허공에 뜬 평평한 천장이에요. 서포트(받침) 없이는 뽑을 수 없어요.`,
      evidence: `수직에서 ${n(p.angle)}°, 서포트 안 씀`,
      fix: "부품을 뒤집어 그 면이 출력판에 닿게 놓거나, 45° 경사(모따기)로 바꾸거나, 서포트를 쓰세요."
    }),
    sag: (p: Ref & { angle: number; limit: number }): Msg => ({
      message: `${j(p.ref, "은는")} 많이 기울어진 아랫면이라 서포트 없이 뽑으면 처지거나 지저분하게 나와요.`,
      evidence: `수직에서 ${n(p.angle)}° > 한계 ${p.limit}°, 서포트 안 씀`,
      fix: `기울기를 ${p.limit}° 이하로 줄이거나(모따기), 출력 방향을 바꾸거나, 서포트를 쓰세요.`
    }),
    plan: (p: Ref & { angle: number; limit: number }): Msg => ({
      message: `${j(p.ref, "은는")} 서포트가 필요해요. 슬라이서에서 서포트를 켜 주세요.`,
      evidence: `수직에서 ${n(p.angle)}° > 한계 ${p.limit}°`,
      fix: "서포트 자국이 남아도 되는 면인지 보세요. 싫으면 모따기로 바꾸세요."
    })
  },
  "bridge-too-long": {
    long: (p: Ref & { span: number; limit: number; blocked: boolean }): Msg => ({
      message: p.blocked
        ? `${j(p.ref, "은는")} 양 끝 사이가 너무 멀어 공중에 실을 걸 수 없어요. 그대로는 무너져요.`
        : `${j(p.ref, "은는")} 양 끝 사이가 길어서 가운데가 처질 수 있어요.`,
      evidence: `양 끝 사이 ${n(p.span)}mm > ${n(p.limit)}mm`,
      fix: "중간에 기둥·리브를 넣어 짧게 나누거나, 서포트를 쓰거나, 출력 방향을 바꾸세요."
    }),
    resin: (p: Ref): Msg => ({
      message: `${p.ref}: 레진 출력은 다리(브리지)를 따로 뽑지 않아요. 아랫면에 서포트가 필요해요.`,
      evidence: "공정 = 레진"
    })
  },
  "hole-too-small": {
    small: (p: Ref & { d: number; min: number; blocked: boolean }): Msg => ({
      message: p.blocked ? `${j(p.ref, "이가")} 너무 작아서 출력하면 막혀 버려요.` : `${j(p.ref, "이가")} 작아서 좁아지거나 막힐 수 있어요.`,
      evidence: `지름 ${n(p.d)}mm < ${n(p.min)}mm`,
      fix: "구멍을 키우거나, 작게 뽑은 뒤 드릴로 맞는 크기까지 뚫으세요."
    })
  },
  "hole-horizontal-sag": {
    sag: (p: Ref & { d: number; limit: number }): Msg => ({
      message: `${j(p.ref, "은는")} 옆으로 누운 큰 구멍이라 윗부분이 처져서 둥글지 않게 나와요.`,
      evidence: `누운 구멍 지름 ${n(p.d)}mm > ${n(p.limit)}mm, 서포트 없음`,
      fix: "구멍 윗부분을 물방울 모양(45°로 뾰족하게)으로 바꾸거나, 구멍이 세로가 되게 출력 방향을 바꾸세요."
    })
  },
  "pin-too-thin": {
    thin: (p: Ref & { d: number; min: number; blocked: boolean; vertical: boolean }): Msg => ({
      message: (p.blocked ? `${j(p.ref, "이가")} 너무 가늘어서 제대로 나오지 않아요.` : `${j(p.ref, "이가")} 가늘어서 끼우거나 뺄 때 부러지기 쉬워요.`)
        + (p.vertical ? " 세워서 뽑은 핀은 층과 층 사이가 약해서 옆으로 힘을 받으면 똑 부러져요." : ""),
      evidence: `지름 ${n(p.d)}mm < ${n(p.min)}mm`,
      fix: `${n(p.min)}mm 이상으로 굵게 하거나, 금속 핀(철사·나사)으로 바꾸세요.`
    }),
    slender: (p: Ref & { h: number; d: number; max: number }): Msg => ({
      message: `${j(p.ref, "이가")} 굵기에 비해 길어서 출력 중에 흔들리고 쓰다가 휘기 쉬워요.`,
      evidence: `길이 ${n(p.h)}mm ÷ 지름 ${n(p.d)}mm = ${n(p.h / p.d)} > ${p.max}`,
      fix: "짧게 하거나 굵게 하고, 뿌리에 둥근 살(필렛)을 붙이세요."
    })
  },
  "boss-wall-thin": {
    thinWall: (p: Ref & { wall: number; min: number }): Msg => ({
      message: `${p.ref}: 구멍 둘레의 살이 얇아서 나사나 핀을 넣을 때 갈라질 수 있어요.`,
      evidence: `둘레 살 ${n(p.wall)}mm < ${n(p.min)}mm`,
      fix: "기둥 바깥 지름을 키우거나 구멍을 줄이세요."
    }),
    slender: (p: Ref & { h: number; od: number; max: number }): Msg => ({
      message: `${j(p.ref, "이가")} 굵기에 비해 높아서 혼자 서 있으면 부러지기 쉬워요.`,
      evidence: `높이 ${n(p.h)}mm ÷ 지름 ${n(p.od)}mm = ${n(p.h / p.od)} > ${p.max}`,
      fix: "기둥을 벽에 붙이거나, 리브로 받치거나, 굵게 하세요."
    })
  },
  "text-too-small": {
    stroke: (p: Ref & { w: number; min: number; blocked: boolean; mode: "emboss" | "engrave" }): Msg => ({
      message: p.blocked ? `${p.ref}: 획이 너무 가늘어서 글자가 나오지 않아요.` : `${p.ref}: 획이 가늘어서 뭉개지거나 읽기 어려울 수 있어요.`,
      evidence: `획 굵기 ${n(p.w)}mm < ${n(p.min)}mm (${p.mode === "emboss" ? "튀어나온 글자" : "파인 글자"})`,
      fix: "글자를 키우거나 굵은 글꼴로 바꾸세요."
    }),
    depth: (p: Ref & { d: number; min: number; mode: "emboss" | "engrave" }): Msg => ({
      message: `${p.ref}: 글자가 너무 ${p.mode === "emboss" ? "낮게 튀어나와서" : "얕게 파여서"} 잘 안 보일 수 있어요.`,
      evidence: `${p.mode === "emboss" ? "높이" : "깊이"} ${n(p.d)}mm < ${n(p.min)}mm`,
      fix: `${n(p.min)}mm 이상으로 하세요.`
    }),
    bottom: (p: Ref & { mode: "emboss" | "engrave" }): Msg => ({
      message: p.mode === "emboss"
        ? `${p.ref}: 출력판에 닿는 바닥면에 튀어나온 글자가 있어서 부품이 글자 위에 올라앉아요. 평평하게 놓이지 않아요.`
        : `${p.ref}: 바닥면에 파인 글자는 첫 층이 퍼지면서 메워질 수 있어요.`,
      evidence: "글자 면 = 바닥(출력판 쪽)",
      fix: "글자를 위나 옆면으로 옮기거나, 바닥면이면 파인 글자로 하고 조금 굵게 하세요."
    })
  },
  "snap-strain": {
    strain: (p: Ref & { eps: number; allowed: number; mat: string; L: number; t: number; y: number; blocked: boolean }): Msg => ({
      message: p.blocked
        ? `${j(p.ref, "이가")} 너무 많이 휘어야 해서 처음 끼울 때 부러질 거예요.`
        : `${j(p.ref, "이가")} 많이 휘어야 해서 몇 번 끼웠다 빼면 금이 가거나 부러질 수 있어요.`,
      evidence: `휨 변형률 ≈ 1.5×두께 ${n(p.t)}×휨 ${n(p.y)} ÷ 길이 ${n(p.L)}² = ${pct(p.eps)} > ${p.mat} 허용 ${pct(p.allowed)}`,
      fix: "고리를 길게 하거나, 얇게 하거나, 걸림턱을 낮춰 휘는 양을 줄이세요. 자주 여닫는 곳이면 나사로 바꾸세요."
    })
  },
  "snap-layer-direction": {
    vertical: (p: Ref): Msg => ({
      message: `${j(p.ref, "이가")} 위로 서서 출력돼요. 휘면 층과 층 사이가 갈라져 쉽게 부러져요.`,
      evidence: "고리 방향 = 세로(출력 방향과 같음)",
      fix: "고리가 출력판과 나란히 눕도록 출력 방향을 바꾸세요."
    })
  },
  "living-hinge": {
    material: (p: Ref & { mat: string }): Msg => ({
      message: `${p.ref}: ${p.mat}로 만든 얇은 경첩은 몇 번 접으면 끊어져요.`,
      evidence: `재료 ${p.mat}`,
      fix: "PP·나일론·TPU 같은 질긴 재료로 뽑거나, 핀 경첩이나 시중 경첩으로 바꾸세요."
    }),
    thickness: (p: Ref & { t: number; min: number; max: number }): Msg => ({
      message: `${p.ref}: 두께가 맞지 않아요. 너무 얇으면 끊어지고 두꺼우면 접히지 않아요.`,
      evidence: `두께 ${n(p.t)}mm, 권장 ${n(p.min)}~${n(p.max)}mm`,
      fix: `두께를 ${n(p.min)}~${n(p.max)}mm 사이로 하세요.`
    }),
    notFlat: (p: Ref): Msg => ({
      message: `${j(p.ref, "이가")} 눕혀서 출력되지 않아요. 접히는 선이 층 사이에 오면 바로 갈라져요.`,
      evidence: "눕혀서 출력 = 아니요",
      fix: "경첩이 출력판에 납작하게 놓이도록 출력 방향을 바꾸세요."
    })
  },
  "fit-clearance": {
    noRoom: (p: Ref & { gap: number; kind: string }): Msg => ({
      message: `${p.ref}: 설계 치수부터 들어갈 자리보다 들어갈 것이 커서 끼울 수 없어요.`,
      evidence: `틈(설계값) ${n(p.gap)}mm < 0`,
      fix: "구멍·홈을 키우거나 들어가는 쪽을 줄여서 틈을 두세요."
    }),
    zero: (p: Ref & { gap: number; kind: string }): Msg => ({
      message: `${p.ref}: 설계상 틈이 0이에요(딱 맞춤). 밀어 넣는 끼움은 오차가 한쪽으로 조금만 어긋나도 안 들어가고, 반대쪽으로 어긋나면 헐거워요. 어느 쪽이 될지 출력해 보기 전엔 몰라요.`,
      evidence: `틈(설계값) ${n(p.gap)}mm`,
      fix: "밀어 넣는 대신 양면테이프·접착제·나사로 고정하거나, 틈을 주고 고정 수단을 따로 두세요."
    }),
    mayNotFit: (p: Ref & { gap: number; min: number; max: number; tol: number; assumed: boolean }): Msg => ({
      message: `${p.ref}: 프린터 오차가 나쁜 쪽으로 겹치면 안 들어갈 수 있어요.`,
      evidence: `틈 설계 ${n(p.gap)}mm, ${err(p.tol, p.assumed)}일 때 최악 ${n(p.min)}~${n(p.max)}mm`,
      fix: `틈을 ${n(2 * p.tol)}mm쯤 더 주거나, 입구를 모따기하고, 시험 조각을 먼저 뽑아 맞춰 보세요. 세로 구멍은 보통 작게 나와요.`
    }),
    noGrip: (p: Ref & { gap: number }): Msg => ({
      message: `${p.ref}: 꽉 끼우는(억지) 끼움인데 설계상 틈이 있어서 꽉 물리지 않아요.`,
      evidence: `틈(설계값) ${n(p.gap)}mm ≥ 0`,
      fix: "들어가는 쪽을 조금 크게 하거나, 접착제·나사로 고정하세요."
    }),
    uncertain: (p: Ref & { gap: number; min: number; max: number; tol: number; assumed: boolean }): Msg => ({
      message: `${p.ref}: 꽉 끼우는 끼움이 프린터 오차에 따라 너무 빡빡하거나 헐거울 수 있어요. FDM 억지 끼움은 결과가 들쭉날쭉해요.`,
      evidence: `틈 설계 ${n(p.gap)}mm, ${err(p.tol, p.assumed)}일 때 최악 ${n(p.min)}~${n(p.max)}mm (0을 가로지름)`,
      fix: "작은 시험 조각으로 먼저 맞춰 보거나, 약간 헐겁게 하고 접착제·나사로 고정하세요."
    })
  },
  "fit-margin": {
    loose: (p: Ref & { gap: number; min: number; max: number; tol: number; limit: number; assumed: boolean }): Msg => ({
      message: `${p.ref}: 오차가 반대쪽으로 겹치면 헐거워서 흔들릴 수 있어요.`,
      evidence: `틈 설계 ${n(p.gap)}mm, ${err(p.tol, p.assumed)}일 때 최악 ${n(p.min)}~${n(p.max)}mm > 헐거움 기준 ${n(p.limit)}mm`,
      fix: "틈을 줄이거나, 흔들리면 안 되는 곳이면 나사·양면테이프로 고정하세요."
    }),
    crack: (p: Ref & { gap: number; min: number; tol: number; limit: number; assumed: boolean }): Msg => ({
      message: `${p.ref}: 꽉 끼우는 끼움이 너무 빡빡해서 눌러 넣을 때 플라스틱이 갈라질 수 있어요.`,
      evidence: `${err(p.tol, p.assumed)}일 때 최악 겹침 ${n(-p.min)}mm > ${n(p.limit)}mm`,
      fix: "겹침을 줄이고 입구를 모따기하세요."
    })
  },
  "fit-retention": {
    noHold: (p: Ref & { kind: string; retention: string }): Msg => ({
      message: `${p.ref}: 밀어 넣는 끼움인데 붙잡아 주는 것이 없어요. 오차에 따라 안 들어가거나, 들어가도 헐거워서 빠지거나 밀려요.`,
      evidence: `밀어 넣는 끼움, 고정 = ${p.retention === "none" ? "없음" : "마찰뿐"}`,
      fix: "양면테이프·접착제로 붙이거나, 나사로 잡거나, 걸림턱을 넣으세요. 테이프라면 붙이기 전에 자리를 먼저 대 보게 안내하세요."
    })
  },
  "screw-clearance-hole": {
    tooSmall: (p: Ref & { d: number; screw: string; nominal: number }): Msg => ({
      message: `${p.ref}: 구멍이 ${p.screw} 나사보다 작아서 나사가 들어가지 않아요.`,
      evidence: `구멍 ${n(p.d)}mm < 나사 지름 ${n(p.nominal)}mm`,
      fix: "구멍을 권장 크기로 키우세요."
    }),
    tight: (p: Ref & { d: number; screw: string; want: number; vertical: boolean }): Msg => ({
      message: `${p.ref}: ${p.screw} 나사가 지나가기에 구멍이 빠듯해요.${p.vertical ? " 세로 구멍은 보통 설계보다 작게 나와요." : ""}`,
      evidence: `구멍 ${n(p.d)}mm < 권장 ${n(p.want)}mm`,
      fix: `구멍을 ${n(p.want)}mm로 하거나, 출력 뒤 ${n(p.want)}mm 드릴로 다듬으세요.`
    }),
    loose: (p: Ref & { d: number; screw: string; want: number }): Msg => ({
      message: `${p.ref}: ${p.screw} 나사 구멍이 넉넉해서 부품이 조금 움직일 수 있어요.`,
      evidence: `구멍 ${n(p.d)}mm, 권장 ${n(p.want)}mm`,
      fix: "위치가 중요하면 구멍을 줄이거나 와셔를 쓰세요."
    })
  },
  "screw-self-tap": {
    pilot: (p: Ref & { d: number; screw: string; lo: number; hi: number; small: boolean }): Msg => ({
      message: p.small
        ? `${p.ref}: 나사가 스스로 길을 내기엔 구멍이 작아서 조이다가 기둥이 갈라질 수 있어요.`
        : `${p.ref}: 구멍이 커서 나사가 플라스틱을 충분히 물지 못하고 헛돌 수 있어요.`,
      evidence: `구멍 ${n(p.d)}mm, ${p.screw} 권장 ${n(p.lo)}~${n(p.hi)}mm`,
      fix: `구멍을 ${n(p.lo)}~${n(p.hi)}mm로 하세요. 여러 번 풀었다 조일 곳이면 열압입 인서트를 쓰세요.`
    }),
    engagement: (p: Ref & { e: number; min: number }): Msg => ({
      message: `${p.ref}: 나사가 플라스틱에 물리는 길이가 짧아서 쉽게 빠질 수 있어요.`,
      evidence: `물림 길이 ${n(p.e)}mm < ${n(p.min)}mm`,
      fix: "기둥을 높이거나 긴 나사를 쓰세요."
    }),
    wall: (p: Ref & { w: number; min: number }): Msg => ({
      message: `${p.ref}: 나사 구멍 둘레의 살이 얇아서 조이면 갈라질 수 있어요.`,
      evidence: `둘레 살 ${n(p.w)}mm < ${n(p.min)}mm`,
      fix: "기둥을 굵게 하세요."
    })
  },
  "heat-insert-hole": {
    holeDev: (p: Ref & { d: number; rec: number; name: string }): Msg => ({
      message: `${p.ref}: 인서트 구멍이 제조사 권장 크기와 달라요. 작으면 녹은 플라스틱이 넘치고, 크면 인서트가 헛돌아요.`,
      evidence: `구멍 ${n(p.d)}mm, ${p.name} 권장 ${n(p.rec)}mm`,
      fix: `구멍을 ${n(p.rec)}mm로 하세요. 세로 구멍이 작게 나오는 프린터면 시험 조각으로 맞추세요.`
    }),
    shallow: (p: Ref & { depth: number; min: number }): Msg => ({
      message: `${p.ref}: 인서트 구멍이 얕아서 인서트가 끝까지 들어가지 않거나 녹은 플라스틱이 갈 곳이 없어요.`,
      evidence: `깊이 ${n(p.depth)}mm < 인서트 길이 + 여유 = ${n(p.min)}mm`,
      fix: `구멍을 ${n(p.min)}mm 이상 깊게 하세요.`
    }),
    thinWall: (p: Ref & { w: number; min: number }): Msg => ({
      message: `${p.ref}: 인서트 둘레의 살이 얇아서 넣을 때 부풀거나 갈라질 수 있어요.`,
      evidence: `둘레 살 ${n(p.w)}mm < ${n(p.min)}mm`,
      fix: "기둥을 굵게 하세요."
    }),
    horizontal: (p: Ref): Msg => ({
      message: `${p.ref}: 옆으로 누운 인서트 구멍은 인두를 수평으로 대야 해서 똑바로 넣기 어려워요.`,
      evidence: "구멍 방향 = 가로",
      fix: "가능하면 인서트 구멍이 위를 보도록 설계하거나, 넣을 때 부품을 옆으로 눕혀 고정하세요."
    })
  },
  "nut-trap": {
    tooSmall: (p: Ref & { pocket: number; af: number }): Msg => ({
      message: `${p.ref}: 너트 자리가 너트보다 작아서 너트가 들어가지 않아요.`,
      evidence: `자리 ${n(p.pocket)}mm < 너트 ${n(p.af)}mm (마주 보는 변 사이)`,
      fix: "너트 자리를 0.2~0.4mm 크게 하세요."
    }),
    tight: (p: Ref & { pocket: number; af: number; min: number; tol: number; assumed: boolean }): Msg => ({
      message: `${p.ref}: 프린터 오차가 나쁜 쪽이면 너트가 안 들어갈 수 있어요.`,
      evidence: `틈 설계 ${n(p.pocket - p.af)}mm, ${err(p.tol, p.assumed)}일 때 최악 ${n(p.min)}mm`,
      fix: "너트 자리를 조금 키우거나, 인두로 데워 눌러 넣으세요."
    }),
    loose: (p: Ref & { pocket: number; af: number }): Msg => ({
      message: `${p.ref}: 너트 자리가 커서 조일 때 너트가 같이 돌 수 있어요.`,
      evidence: `자리 ${n(p.pocket)}mm, 너트 ${n(p.af)}mm (마주 보는 변 사이)`,
      fix: "자리를 줄이거나 너트를 접착제로 고정하세요."
    }),
    shallow: (p: Ref & { depth: number; m: number }): Msg => ({
      message: `${p.ref}: 너트 자리가 얕아서 너트가 튀어나와요.`,
      evidence: `깊이 ${n(p.depth)}mm < 너트 두께 ${n(p.m)}mm`,
      fix: "너트 자리를 너트 두께보다 깊게 하세요."
    })
  },
  "connector-opening": {
    blocked: (p: Ref & { axis: "width" | "height"; open: number; plug: number; name: string }): Msg => ({
      message: `${p.ref}: ${p.name} 플러그 몸통이 구멍보다 커서 케이블이 끝까지 꽂히지 않아요.`,
      evidence: `${p.axis === "width" ? "폭" : "높이"}: 구멍 ${n(p.open)}mm < 플러그 ${n(p.plug)}mm`,
      fix: "구멍을 플러그 몸통(플라스틱 부분)보다 한쪽에 0.5mm 이상 크게 하세요."
    }),
    tight: (p: Ref & { axis: "width" | "height"; open: number; plug: number; min: number; tol: number; assumed: boolean; name: string }): Msg => ({
      message: `${p.ref}: ${p.name} 플러그가 구멍에 빠듯해요. 오차나 다른 케이블에 따라 끝까지 안 꽂힐 수 있어요.`,
      evidence: `${p.axis === "width" ? "폭" : "높이"}: 구멍 ${n(p.open)}mm, 플러그 ${n(p.plug)}mm, ${err(p.tol, p.assumed)}일 때 한쪽 최악 틈 ${n(p.min)}mm`,
      fix: "구멍을 조금 키우세요. 쓰는 케이블마다 몸통 크기가 달라요."
    })
  },
  "clamped-plastic-creep": {
    measurement: (p: Ref & { mat: string }): Msg => ({
      message: `${p.ref}: 나사가 ${p.mat} 출력물을 눌러 조이는 곳이 센서의 힘이 지나는 길에 있어요. 플라스틱은 눌린 채로 조금씩 꺼져서(크리프) 값이 흐르고 영점이 밀려요.`,
      evidence: `조이는 부품 재료 ${p.mat}, 힘이 지나는 곳 = 측정`,
      fix: "센서와 받침 사이에 금속 와셔·스페이서를 넣거나, 열압입 인서트로 금속끼리 조이게 하세요. 그대로 쓸 거면 조인 뒤 몇 분 기다리고 잴 때마다 영점을 맞추게 안내하세요."
    }),
    structural: (p: Ref & { mat: string }): Msg => ({
      message: `${p.ref}: 나사가 ${p.mat} 출력물을 조이는 곳이라 시간이 지나면 조금 풀릴 수 있어요.`,
      evidence: `조이는 부품 재료 ${p.mat}, 힘이 지나는 곳 = 구조`,
      fix: "와셔를 쓰고, 필요하면 나중에 다시 조이세요."
    })
  },
  "resin-drain-hole": {
    none: (p: Ref): Msg => ({
      message: `${p.ref}: 속이 빈 레진 부품에 빠짐 구멍이 없어요. 안에 덜 굳은 레진이 갇히고, 출력 중 흡착 때문에 실패하거나 나중에 터질 수 있어요.`,
      evidence: "속이 닫힌 빈 공간, 빠짐 구멍 없음",
      fix: "빠짐 구멍을 둘 이상(하나는 출력판 가까이) 뚫으세요."
    }),
    small: (p: Ref & { d: number; min: number }): Msg => ({
      message: `${p.ref}: 빠짐 구멍이 작아서 레진이 잘 빠지지 않아요.`,
      evidence: `구멍 ${n(p.d)}mm < ${n(p.min)}mm`,
      fix: `구멍을 ${n(p.min)}mm 이상으로 하세요.`
    })
  },

  // ── 메시 ──
  "mesh-unreadable": {
    bad: (p: Ref & { why: string }): Msg => ({
      message: `${p.ref}: 3D 파일을 읽을 수 없어요. 슬라이서에서도 열리지 않을 수 있어요.`,
      evidence: p.why,
      fix: "STL을 다시 내보내세요(바이너리 STL 권장)."
    })
  },
  "mesh-not-watertight": {
    open: (p: Ref & { open: number; nonManifold: number }): Msg => ({
      message: `${p.ref}: 3D 모델 표면에 틈이나 겹친 면이 있어요. 슬라이서가 안쪽과 바깥을 헷갈려 층이 빠지거나 이상하게 나올 수 있어요.`,
      evidence: `열린 모서리 ${p.open}개, 세 면 이상이 만나는 모서리 ${p.nonManifold}개`,
      fix: "슬라이서의 '메시 수리'나 메시 편집 도구로 고친 뒤, 미리보기에서 층이 빠짐없이 나오는지 보세요."
    })
  },
  "mesh-inconsistent-normals": {
    mixed: (p: Ref & { count: number }): Msg => ({
      message: `${p.ref}: 일부 면이 뒤집혀 있어요(안팎이 섞임). 슬라이서에 따라 구멍이 나거나 면이 사라져요.`,
      evidence: `방향이 이웃과 어긋난 모서리 ${p.count}개`,
      fix: "메시 수리 도구로 면 방향을 통일하세요."
    }),
    inverted: (p: Ref & { volume: number }): Msg => ({
      message: `${p.ref}: 모든 면이 안쪽을 보고 있어요(안팎이 뒤집힘).`,
      evidence: `부호 있는 부피 ${n(p.volume)}mm³ < 0`,
      fix: "메시 수리 도구에서 면 방향을 뒤집으세요."
    })
  },
  "mesh-overhang-area": {
    area: (p: Ref & { area: number; limit: number; deg: number; supports: boolean }): Msg => ({
      message: p.supports
        ? `${p.ref}: 서포트가 필요한 아랫면이 있어요. 서포트를 켜고, 자국이 남는 면인지 보세요.`
        : `${p.ref}: 서포트 없이 뽑기 어려운 아랫면이 있어요. 짧은 턱이나 다리면 괜찮지만, 아니면 처져요.`,
      evidence: `수직에서 ${p.deg}°보다 기운 아랫면 넓이 ${n(p.area)}mm² (출력판에 닿은 면 제외)${p.supports ? "" : ` > ${n(p.limit)}mm²`}`,
      fix: "출력 방향을 바꾸거나 모따기를 넣거나 서포트를 쓰세요."
    })
  },
  "mesh-volume-estimate": {
    volume: (p: Ref & { volume: number; grams: number | null; mat: string | null }): Msg => ({
      message: `${p.ref}: 꽉 채워 뽑을 때 기준 부피와 재료량이에요. 채움(인필)을 줄이면 이보다 적게 들어요.`,
      evidence: `부피 ${n(p.volume / 1000)}cm³${p.grams != null ? `, ${p.mat} 약 ${n(p.grams)}g 이하` : ""}`
    })
  },
  "mesh-tiny-shells": {
    tiny: (p: Ref & { count: number; total: number }): Msg => ({
      message: `${p.ref}: 본체와 떨어진 아주 작은 조각이 있어요. 출력판에서 떨어져 노즐에 걸리거나 그냥 쓰레기가 돼요.`,
      evidence: `떨어진 덩어리 ${p.total}개 중 아주 작은 것 ${p.count}개`,
      fix: "모델에서 작은 조각을 지우거나 본체에 붙이세요."
    })
  },
  "mesh-degenerate-triangles": {
    degenerate: (p: Ref & { count: number }): Msg => ({
      message: `${p.ref}: 넓이가 0인 삼각형이 있어요. 대부분 슬라이서가 무시하지만 파일이 덜 깨끗하다는 뜻이에요.`,
      evidence: `넓이 0 삼각형 ${p.count}개`
    })
  }
};

export type Messages = typeof ko;
