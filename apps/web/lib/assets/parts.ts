import type { AssetBasis, AssetFeature, AssetSolid, Vec3 } from "./types";

// 기본 도형으로 만든 에셋: 로봇을 짤 때 자주 쓰는 구동·바퀴·구조·전원 부품, 조합(차체·팔·집게), 크기를 견줄 물건.
// 치수의 근거를 에셋마다 적는다. representative(대표값)는 흔한 제품의 치수라 제조사마다 다르다. 실물이나 판매 페이지의 치수를 받으면 params로 바꿔 넣는다.
// 달그락 mm 좌표: x 왼쪽, y 앞, z 위. 원점은 바닥 가운데.

export type Built = { solids: AssetSolid[]; features: AssetFeature[]; sizeMm: Vec3 };
export type ParamSpec = Record<string, { label: string; default: number; min: number; max: number }>;
export type SolidAsset = { id: string; name: string; category: "actuator" | "wheel" | "structure" | "power" | "robot" | "reference"; summary: string; basis: AssetBasis; basisNote: string; params?: ParamSpec; make: (p: Record<string, number>) => Built };

const box = (label: string, size: Vec3, base: Vec3, color: string, rotation?: Vec3): AssetSolid => ({ primitive: "box", size, base, color, label, ...(rotation ? { rotation } : {}) });
/** 원기둥. axis가 z면 서 있고, x나 y면 누워 있다. size는 [지름, 지름, 길이], center는 가운데 */
const cyl = (label: string, d: number, length: number, center: Vec3, axis: "x" | "y" | "z", color: string): AssetSolid => ({ primitive: "cylinder", size: [d, d, length], base: [center[0], center[1], center[2] - length / 2], color, label, ...(axis === "x" ? { rotation: [0, 90, 0] as Vec3 } : axis === "y" ? { rotation: [90, 0, 0] as Vec3 } : {}) });
const bounds = (solids: AssetSolid[]): Vec3 => {
  const lo = [Infinity, Infinity, Infinity], hi = [-Infinity, -Infinity, -Infinity];
  for (const s of solids) {
    // 누운 원기둥은 길이가 축 방향으로 간다
    const lying = s.rotation?.[1] === 90 ? 0 : s.rotation?.[0] === 90 ? 1 : 2;
    const c = [s.base[0], s.base[1], s.base[2] + s.size[2] / 2];
    const half = lying === 2 ? [s.size[0] / 2, s.size[1] / 2, s.size[2] / 2] : lying === 0 ? [s.size[2] / 2, s.size[1] / 2, s.size[0] / 2] : [s.size[0] / 2, s.size[2] / 2, s.size[1] / 2];
    for (let i = 0; i < 3; i++) { lo[i] = Math.min(lo[i], c[i] - half[i]); hi[i] = Math.max(hi[i], c[i] + half[i]); }
  }
  return [Math.round((hi[0] - lo[0]) * 10) / 10, Math.round((hi[1] - lo[1]) * 10) / 10, Math.round((hi[2] - lo[2]) * 10) / 10];
};
const built = (solids: AssetSolid[], features: AssetFeature[] = []): Built => ({ solids, features, sizeMm: bounds(solids) });
const shift = (b: Built, d: Vec3): Built => ({ ...b, solids: b.solids.map((s) => ({ ...s, base: [s.base[0] + d[0], s.base[1] + d[1], s.base[2] + d[2]] as Vec3 })), features: b.features.map((f) => ({ ...f, at: [f.at[0] + d[0], f.at[1] + d[1], f.at[2] + d[2]] as Vec3 })) });

const BLUE = "#3D6FB4", DARK = "#2F3437", STEEL = "#B8BDC2", YELLOW = "#E8C33B", BLACK = "#1F2224", ALU = "#C9CED2", GREEN = "#2E7D5B", WOOD = "#C9A77A", ORANGE = "#E07A3F";

function servo(body: Vec3, earsWide: number, earsZ: number, shaftOffset: number, shaftD: number, total: number, color: string): Built {
  const [L, W, H] = body;
  const x = -L / 2 + shaftOffset;
  return built([
    box("서보 몸통", [L, W, H], [0, 0, 0], color),
    box("고정 귀", [earsWide, W, 2.5], [0, 0, earsZ], color),
    cyl("기어 집", W, Math.max(1, total - H - 3), [x, 0, H + Math.max(1, total - H - 3) / 2], "z", color),
    cyl("출력축", shaftD, 3, [x, 0, total - 1.5], "z", "#F4F4F4")
  ], [{ name: "출력축", at: [x, 0, total], axis: [0, 0, 1], note: "혼(팔)을 끼우는 축. 위를 본다" }, { name: "고정 귀 아랫면", at: [0, 0, earsZ], note: "이 높이의 판에 나사로 고정한다" }]);
}
const ttMotor = (): Built => built([
  box("감속기 집", [37, 22.5, 18.8], [-16.5, 0, 0], YELLOW),
  cyl("모터", 20, 27, [15.5, 0, 9.4], "x", STEEL),
  cyl("출력축(양쪽)", 5.4, 37, [-24, 0, 9.4], "y", "#F4F4F4")
], [{ name: "출력축", at: [-24, 0, 9.4], axis: [0, 1, 0], note: "양쪽으로 나온 축. 바퀴를 끼운다" }]);
const wheel = (d: number, w: number): Built => built([cyl("타이어", d, w, [0, 0, d / 2], "y", BLACK), cyl("휠", d * 0.62, w + 1, [0, 0, d / 2], "y", YELLOW)], [{ name: "축 구멍", at: [0, 0, d / 2], axis: [0, 1, 0] }]);
const caster = (h: number): Built => built([{ primitive: "sphere", size: [h * 0.6, h * 0.6, h * 0.6], base: [0, 0, 0], color: STEEL, label: "볼" }, cyl("볼 집", h * 0.9, h * 0.55, [0, 0, h * 0.725], "z", DARK)], [{ name: "고정면", at: [0, 0, h], axis: [0, 0, 1] }]);

function chassis(p: Record<string, number>, wheels: 2 | 4): Built {
  const L = p.length, W = p.width, D = p.wheelDiameter, t = 3;
  const axleZ = D / 2, plateZ = axleZ + 12;
  const out: AssetSolid[] = [box("차체 판", [W, L, t], [0, 0, plateZ], "#D9A441")];
  const features: AssetFeature[] = [{ name: "윗면 가운데", at: [0, 0, plateZ + t], axis: [0, 0, 1], note: "보드·전지를 올리는 면" }];
  const ys = wheels === 2 ? [-L / 2 + 35] : [-L / 2 + 30, L / 2 - 30];
  for (const y of ys) for (const side of [-1, 1]) {
    // 모터를 차체 아래에 눕혀 축이 좌우(x)를 보게 놓는다
    out.push(box("기어 모터", [22.5, 65, 18.8], [side * (W / 2 - 11.25), y + 12, axleZ - 9.4], YELLOW));
    const w = wheel(D, 26);
    out.push(...w.solids.map((s) => ({ ...s, rotation: [0, 90, 0] as Vec3, base: [side * (W / 2 + 15), y, s.base[2]] as Vec3 })));
    features.push({ name: `${side < 0 ? "오른" : "왼"}쪽 바퀴 축${wheels === 4 ? (y < 0 ? "(뒤)" : "(앞)") : ""}`, at: [side * (W / 2 + 15), y, axleZ], axis: [side, 0, 0] });
  }
  if (wheels === 2) { const c = shift(caster(plateZ), [0, L / 2 - 20, 0]); out.push(...c.solids); features.push({ name: "보조 바퀴", at: [0, L / 2 - 20, 0] }); }
  return built(out, features);
}

function arm(p: Record<string, number>): Built {
  const { baseHeight: bh, upperArm: l1, forearm: l2, hand: l3 } = p;
  const rad = (deg: number) => (deg * Math.PI) / 180;
  // 옆에서 본 평면(y 앞, z 위)에서 정기구학. 각도는 수직에서 앞으로 기운 정도
  const a1 = rad(p.shoulderDeg), a2 = a1 + rad(p.elbowDeg), a3 = a2 + rad(p.wristDeg);
  const j0: Vec3 = [0, 0, bh];
  const j1: Vec3 = [0, j0[1] + l1 * Math.sin(a1), j0[2] + l1 * Math.cos(a1)];
  const j2: Vec3 = [0, j1[1] + l2 * Math.sin(a2), j1[2] + l2 * Math.cos(a2)];
  const tip: Vec3 = [0, j2[1] + l3 * Math.sin(a3), j2[2] + l3 * Math.cos(a3)];
  const link = (label: string, a: Vec3, b: Vec3, angle: number, len: number, color: string): AssetSolid => box(label, [24, 14, len], [0, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2 - len / 2], color, [-(angle * 180) / Math.PI, 0, 0]);
  const joint = (label: string, at: Vec3): AssetSolid => cyl(label, 30, 34, at, "x", DARK);
  return built([
    cyl("받침", 90, 12, [0, 0, 6], "z", DARK), cyl("회전 받침", 60, bh - 12 - 15, [0, 0, 12 + (bh - 27) / 2], "z", ALU),
    joint("어깨 관절", j0), link("위팔", j0, j1, a1, l1, ORANGE), joint("팔꿈치 관절", j1), link("아래팔", j1, j2, a2, l2, ORANGE), joint("손목 관절", j2), link("손", j2, tip, a3, l3, STEEL)
  ], [{ name: "받침 회전축", at: [0, 0, 0], axis: [0, 0, 1] }, { name: "어깨 관절", at: j0, axis: [1, 0, 0] }, { name: "팔꿈치 관절", at: j1, axis: [1, 0, 0] }, { name: "손목 관절", at: j2, axis: [1, 0, 0] }, { name: "손끝", at: tip, note: "집게나 도구를 다는 자리" }]);
}

const P = (label: string, def: number, min: number, max: number) => ({ label, default: def, min, max });
export const SOLID_ASSETS: SolidAsset[] = [
  { id: "actuator/servo-sg90", name: "마이크로 서보 SG90", category: "actuator", summary: "9g급 작은 서보. 가벼운 관절·집게·방향타", basis: "source", basisNote: "전체 치수 22.2×11.8×31mm는 부품 카드(sg90-servo)의 값. 귀 너비·축 자리는 대표값", make: () => servo([22.2, 11.8, 22.7], 32.2, 15.9, 5.9, 4.8, 31, BLUE) },
  { id: "actuator/servo-mg996r", name: "표준 서보 MG996R", category: "actuator", summary: "금속 기어 표준 서보. 로봇 팔 관절·조향", basis: "representative", basisNote: "흔히 알려진 치수 40.7×19.7×42.9mm, 귀 너비 54.5mm. 제조사마다 조금 다르다", make: () => servo([40.7, 19.7, 37], 54.5, 27, 10, 6, 42.9, DARK) },
  { id: "actuator/gear-motor-tt", name: "TT 기어 모터 (노란 DC 모터)", category: "actuator", summary: "교육용 로봇 차에 흔한 3~6V 감속 모터", basis: "representative", basisNote: "흔한 치수 약 70×22.5×18.8mm, 축 지름 5.4mm. 제조사마다 다르다", make: ttMotor },
  { id: "actuator/stepper-nema17", name: "스테핑 모터 NEMA 17", category: "actuator", summary: "3D 프린터·정밀 이송에 쓰는 스테핑 모터", basis: "standard", basisNote: "앞면 42.3mm 정사각, 나사 구멍 간격 31mm, 축 지름 5mm는 NEMA 17 규격. 몸통 길이는 제품마다 다르다(params.length)", params: { length: P("몸통 길이", 40, 20, 60) },
    make: (p) => built([box("모터 몸통", [42.3, 42.3, p.length], [0, 0, 0], DARK), cyl("보스", 22, 2, [0, 0, p.length + 1], "z", STEEL), cyl("축", 5, 24, [0, 0, p.length + 12], "z", "#F4F4F4")],
      [{ name: "축", at: [0, 0, p.length + 24], axis: [0, 0, 1] }, ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b], i) => ({ name: `나사 구멍 ${i + 1} (M3)`, at: [a * 15.5, b * 15.5, p.length] as Vec3, axis: [0, 0, 1] as Vec3 }))]) },
  { id: "wheel/wheel", name: "바퀴", category: "wheel", summary: "고무 타이어 바퀴. 기본은 TT 모터용 65mm", basis: "representative", basisNote: "기본값 지름 65mm·폭 26mm는 TT 모터용으로 흔한 치수", params: { diameter: P("지름", 65, 20, 300), width: P("폭", 26, 5, 100) }, make: (p) => wheel(p.diameter, p.width) },
  { id: "wheel/caster-ball", name: "볼 캐스터 (보조 바퀴)", category: "wheel", summary: "두 바퀴 차체의 세 번째 받침", basis: "representative", basisNote: "높이만 정한 어림 모양. 제품 치수를 받아 넣는다", params: { height: P("바닥에서 고정면까지", 20, 8, 60) }, make: (p) => caster(p.height) },
  { id: "structure/extrusion-2020", name: "알루미늄 프로파일 2020", category: "structure", summary: "뼈대를 짜는 20×20mm 프로파일", basis: "standard", basisNote: "단면 20×20mm. 길이는 params.length", params: { length: P("길이", 200, 20, 2000) }, make: (p) => built([box("프로파일", [20, 20, p.length], [0, 0, 0], ALU)], [{ name: "아래 끝", at: [0, 0, 0], axis: [0, 0, -1] }, { name: "위 끝", at: [0, 0, p.length], axis: [0, 0, 1] }]) },
  { id: "structure/plate", name: "판 (아크릴·합판·알루미늄)", category: "structure", summary: "받침이나 덮개로 쓰는 평판", basis: "representative", basisNote: "치수는 모두 params로 정한다", params: { width: P("가로", 100, 5, 2000), depth: P("세로", 100, 5, 2000), thickness: P("두께", 3, 0.5, 50) }, make: (p) => built([box("판", [p.width, p.depth, p.thickness], [0, 0, 0], WOOD)], [{ name: "윗면 가운데", at: [0, 0, p.thickness], axis: [0, 0, 1] }]) },
  { id: "structure/standoff", name: "서포트 (스페이서)", category: "structure", summary: "판과 판, 보드와 판 사이를 띄우는 기둥", basis: "representative", basisNote: "기본값은 M3용 육각 서포트의 흔한 굵기 5.5mm", params: { height: P("높이", 10, 2, 100), diameter: P("굵기", 5.5, 3, 12) }, make: (p) => built([cyl("서포트", p.diameter, p.height, [0, 0, p.height / 2], "z", "#C8A951")]) },
  { id: "structure/bracket-l", name: "ㄱ자 브래킷", category: "structure", summary: "직각으로 만나는 두 면을 잇는 꺾쇠", basis: "representative", basisNote: "치수는 params로 정한다", params: { leg: P("한 변 길이", 20, 8, 100), width: P("폭", 20, 5, 100), thickness: P("두께", 2, 0.5, 8) },
    make: (p) => built([box("바닥 날개", [p.width, p.leg, p.thickness], [0, p.leg / 2, 0], STEEL), box("세운 날개", [p.width, p.thickness, p.leg], [0, p.thickness / 2, 0], STEEL)]) },
  { id: "power/battery-18650", name: "18650 리튬 전지", category: "power", summary: "원통형 리튬 전지 1셀(3.6~3.7V)", basis: "standard", basisNote: "이름이 치수다: 지름 18mm, 길이 65mm. 보호회로가 붙은 것은 67~69mm로 더 길다", make: () => built([cyl("전지", 18.3, 65, [0, 0, 32.5], "z", "#3D8F6B")], [{ name: "+극", at: [0, 0, 65], axis: [0, 0, 1] }, { name: "-극", at: [0, 0, 0], axis: [0, 0, -1] }]) },
  { id: "power/battery-aa", name: "AA 건전지", category: "power", summary: "AA(LR6) 1.5V 건전지", basis: "standard", basisNote: "IEC 60086의 최대 치수: 지름 14.5mm, 길이 50.5mm", make: () => built([cyl("전지", 14.5, 49.5, [0, 0, 24.75], "z", "#C9772B"), cyl("+극 꼭지", 5.5, 1, [0, 0, 50], "z", STEEL)]) },
  { id: "power/battery-9v", name: "9V 건전지", category: "power", summary: "네모난 9V(6LR61) 전지", basis: "standard", basisNote: "IEC 60086의 최대 치수: 26.5×17.5×48.5mm", make: () => built([box("전지", [26.5, 17.5, 46.4], [0, 0, 0], DARK), cyl("단자", 5.7, 2.1, [-6.35, 0, 47.45], "z", STEEL), cyl("단자", 8, 2.1, [6.35, 0, 47.45], "z", STEEL)]) },
  { id: "structure/breadboard-half", name: "브레드보드 (하프, 400홀)", category: "structure", summary: "납땜 없이 회로를 꽂는 판", basis: "representative", basisNote: "흔한 치수 82×55×8.5mm. 제조사마다 조금 다르다", make: () => built([box("브레드보드", [82, 55, 8.5], [0, 0, 0], "#F1EFE6")]) },
  { id: "structure/breadboard-full", name: "브레드보드 (풀, 830홀)", category: "structure", summary: "긴 브레드보드", basis: "representative", basisNote: "흔한 치수 165×55×8.5mm. 제조사마다 조금 다르다", make: () => built([box("브레드보드", [165, 55, 8.5], [0, 0, 0], "#F1EFE6")]) },
  { id: "robot/chassis-2wd", name: "두 바퀴 로봇 차체", category: "robot", summary: "모터 2개 + 보조 바퀴 1개의 차동 구동 차체", basis: "representative", basisNote: "TT 모터와 65mm 바퀴로 짠 흔한 구성. 판 크기와 바퀴는 params로 바꾼다", params: { length: P("차체 길이", 200, 80, 600), width: P("차체 폭", 140, 60, 500), wheelDiameter: P("바퀴 지름", 65, 30, 200) }, make: (p) => chassis(p, 2) },
  { id: "robot/chassis-4wd", name: "네 바퀴 로봇 차체", category: "robot", summary: "모터 4개로 구르는 차체", basis: "representative", basisNote: "TT 모터와 65mm 바퀴로 짠 흔한 구성. 판 크기와 바퀴는 params로 바꾼다", params: { length: P("차체 길이", 250, 100, 800), width: P("차체 폭", 150, 60, 500), wheelDiameter: P("바퀴 지름", 65, 30, 200) }, make: (p) => chassis(p, 4) },
  { id: "robot/arm", name: "로봇 팔 (받침 회전 + 관절 3개)", category: "robot", summary: "마디 길이와 관절 각도를 정해 세우는 팔 뼈대", basis: "representative", basisNote: "마디 길이와 각도는 모두 params. 관절 자리는 그 값으로 계산한다(features)", params: { baseHeight: P("받침에서 어깨까지", 70, 30, 400), upperArm: P("위팔 길이", 105, 30, 800), forearm: P("아래팔 길이", 100, 30, 800), hand: P("손 길이", 60, 10, 400), shoulderDeg: P("어깨 각도(수직에서 앞으로)", 20, -120, 120), elbowDeg: P("팔꿈치 각도", 50, -150, 150), wristDeg: P("손목 각도", 20, -150, 150) }, make: arm },
  { id: "robot/gripper", name: "집게 (평행 손가락 2개)", category: "robot", summary: "서보 하나로 여닫는 집게", basis: "representative", basisNote: "벌림과 손가락 길이는 params", params: { opening: P("벌어진 폭", 40, 0, 200), finger: P("손가락 길이", 50, 15, 200) },
    make: (p) => built([box("집게 몸통", [p.opening + 30, 24, 20], [0, 0, 0], DARK), box("손가락", [6, 16, p.finger], [-(p.opening / 2 + 3), 0, 20], STEEL), box("손가락", [6, 16, p.finger], [p.opening / 2 + 3, 0, 20], STEEL)], [{ name: "손목 고정면", at: [0, 0, 0], axis: [0, 0, -1] }, { name: "집는 자리", at: [0, 0, 20 + p.finger * 0.7] }]) },
  { id: "robot/pan-tilt", name: "팬·틸트 받침 (서보 2개)", category: "robot", summary: "카메라나 센서를 좌우·위아래로 돌리는 받침", basis: "representative", basisNote: "SG90 두 개로 짠 흔한 구성의 어림 모양",
    make: () => { const pan = servo([22.2, 11.8, 22.7], 32.2, 15.9, 5.9, 4.8, 31, BLUE); const tilt = shift(servo([22.2, 11.8, 22.7], 32.2, 15.9, 5.9, 4.8, 31, BLUE), [0, 0, 34]); return built([...pan.solids, box("회전판", [36, 36, 3], [0, 0, 31], DARK), ...tilt.solids.map((s) => ({ ...s, rotation: [0, 0, 0] as Vec3 })), box("얹는 판", [34, 3, 30], [0, 14, 40], DARK)], [{ name: "좌우 회전축", at: [-5.2, 0, 31], axis: [0, 0, 1] }, { name: "얹는 면", at: [0, 15.5, 55], axis: [0, 1, 0], note: "카메라나 센서를 붙이는 면" }]); } },
  { id: "reference/smartphone", name: "스마트폰 (크기 견줌)", category: "reference", summary: "손에 쥐는 물건의 크기를 견줄 때", basis: "representative", basisNote: "6인치대 폰의 어림 치수 150×72×8mm", make: () => built([box("스마트폰", [72, 8, 150], [0, 0, 0], DARK)]) },
  { id: "reference/credit-card", name: "신용카드 (크기 견줌)", category: "reference", summary: "작은 물건의 크기를 견줄 때", basis: "standard", basisNote: "ISO/IEC 7810 ID-1: 85.60×53.98×0.76mm", make: () => built([box("카드", [85.6, 53.98, 0.76], [0, 0, 0], "#3D6FB4")]) },
  { id: "reference/a4-paper", name: "A4 종이 (크기 견줌)", category: "reference", summary: "책상 위 물건의 크기를 견줄 때", basis: "standard", basisNote: "ISO 216: 210×297mm", make: () => built([box("A4", [210, 297, 0.2], [0, 0, 0], "#FFFFFF")]) },
  { id: "reference/desk", name: "책상 (크기 견줌)", category: "reference", summary: "책상 위에 놓는 물건이나 앉아서 쓰는 물건의 자리를 볼 때", basis: "representative", basisNote: "흔한 사무용 책상의 어림 치수 1200×600×720mm. 실제 가구를 재서 params로 바꾼다", params: { width: P("가로", 1200, 400, 3000), depth: P("세로", 600, 300, 1500), height: P("높이", 720, 300, 1300) },
    make: (p) => built([box("상판", [p.width, p.depth, 25], [0, 0, p.height - 25], WOOD), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => box("다리", [40, 40, p.height - 25], [a * (p.width / 2 - 40), b * (p.depth / 2 - 40), 0], DARK))], [{ name: "상판 윗면 가운데", at: [0, 0, p.height], axis: [0, 0, 1] }]) },
  { id: "reference/chair", name: "의자 (크기 견줌)", category: "reference", summary: "앉은 사람과 함께 놓을 때", basis: "representative", basisNote: "흔한 의자의 어림 치수: 앉는 면 높이 450mm. 실제 가구를 재서 params로 바꾼다", params: { seatHeight: P("앉는 면 높이", 450, 200, 800), seatWidth: P("앉는 면 폭", 450, 250, 800) },
    make: (p) => built([box("앉는 면", [p.seatWidth, 430, 40], [0, 0, p.seatHeight - 40], GREEN), box("등받이", [p.seatWidth, 30, 420], [0, -200, p.seatHeight + 40], GREEN), ...[[-1, -1], [1, -1], [1, 1], [-1, 1]].map(([a, b]) => box("다리", [30, 30, p.seatHeight - 40], [a * (p.seatWidth / 2 - 30), b * 185, 0], DARK))], [{ name: "앉는 면 가운데", at: [0, 0, p.seatHeight], axis: [0, 0, 1] }]) }
];
