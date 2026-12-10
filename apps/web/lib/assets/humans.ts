import type { Vec3 } from "./types";

// 사람 몸 에셋. 파일은 public/assets/human 아래에 있고 scripts/build-human-asset.py, scripts/build-anatomy-asset.py가 만든다.
export const HUMAN_BODIES = {
  "human/male": { name: "사람 몸 (남성)", file: "/assets/human/male.glb", data: "/assets/human/male.json", heightMm: 1730.4, sizeMm: [1052, 330, 1730] as Vec3 },
  "human/female": { name: "사람 몸 (여성)", file: "/assets/human/female.glb", data: "/assets/human/female.json", heightMm: 1589.8, sizeMm: [960, 300, 1590] as Vec3 }
} as const;
export type HumanBodyId = keyof typeof HUMAN_BODIES;

export const ANATOMY = {
  id: "human/anatomy", name: "사람 몸속 해부 구조 (남성)", heightMm: 1656, sizeMm: [659, 285, 1656] as Vec3, data: "/assets/human/anatomy/parts.json",
  layers: { skin: "피부", skeleton: "뼈", muscles: "근육", organs: "장기", vessels: "혈관", nervous: "뇌와 신경" } as const,
  file: (layer: string) => `/assets/human/anatomy/${layer}.glb`
};
export type AnatomyLayer = keyof typeof ANATOMY.layers;

/** 자세. 뼈 이름 → 돌리는 각도(도). 축은 달그락 좌표(x 왼쪽, y 앞, z 위)이고 x·y·z 차례로 돌린다. 기본 자세는 팔을 벌리고 선 자세 */
export const POSES: Record<string, { label: string; joints: Record<string, Vec3> }> = {
  a_pose: { label: "팔을 벌리고 선 자세(기본)", joints: {} },
  arms_down: { label: "팔을 내리고 선 자세", joints: { "upperarm01.L": [0, 38, 0], "upperarm01.R": [0, -38, 0], "lowerarm01.L": [0, 0, -28], "lowerarm01.R": [0, 0, 28] } },
  sitting: { label: "의자에 앉은 자세(엉덩이 관절 높이는 선 자세 그대로예요. 앉히려면 position의 z를 의자 높이에 맞춰 내려요)", joints: { "upperleg01.L": [90, 0, 0], "upperleg01.R": [90, 0, 0], "lowerleg01.L": [-90, 0, 0], "lowerleg01.R": [-90, 0, 0], "upperarm01.L": [0, 38, 0], "upperarm01.R": [0, -38, 0], "lowerarm01.L": [0, 0, -28], "lowerarm01.R": [0, 0, 28] } },
  walking: { label: "걷는 자세(왼발이 앞)", joints: { "upperleg01.L": [25, 0, 0], "lowerleg01.L": [-10, 0, 0], "upperleg01.R": [-18, 0, 0], "lowerleg01.R": [-25, 0, 0], "upperarm01.L": [0, 38, 0], "upperarm01.R": [0, -38, 0], "lowerarm01.L": [0, 0, -28], "lowerarm01.R": [0, 0, 28] } }
};
