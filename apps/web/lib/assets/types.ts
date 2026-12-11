// 기본 제공 에셋의 모양. 화면(작업대의 스케치)과 서버(도구)가 함께 쓴다. 이 파일은 가볍게 둔다(화면 묶음에 들어간다).
// 좌표는 달그락 mm 좌표: [x, y, z] = [왼쪽(+x), 앞(+y), 위(+z)]. 사람이면 "그 사람의 왼쪽"이 +x다.

export type Vec3 = [number, number, number];
/** 기본 도형 하나. base는 바닥 중심, rotation은 도형의 가운데를 축으로 x·y·z 차례로 돌리는 각도(도) */
export type AssetSolid = { primitive: "box" | "sphere" | "cylinder" | "cone"; size: Vec3; base: Vec3; color: string; label: string; rotation?: Vec3 };
/** 에셋에서 뜻이 있는 자리(축의 끝, 나사 구멍, 관절 등). 어디에 무엇을 붙일지는 설계하는 쪽이 정한다 */
export type AssetFeature = { name: string; at: Vec3; axis?: Vec3; note?: string };
/** 치수를 어디서 얻었는가. source: 부품 카드가 출처에서 확인한 값 · standard: 규격이 정한 값 · representative: 흔한 제품의 대표값(제조사마다 다르다. 실물을 재야 한다) · model: 3D 모델에서 잰 값 */
export type AssetBasis = "source" | "standard" | "representative" | "model";

/** 스케치에 놓인 에셋 하나(저장되는 모양). 서버가 이름을 풀어 그릴 것을 채워 둔다 */
export type PlacedAsset = {
  asset: string;
  name: string;
  /** 에셋 원점(바닥 가운데)이 놓이는 자리 */
  position: Vec3;
  rotation: Vec3;
  sizeMm: Vec3;
  solids?: AssetSolid[];
  /** 사람이 올린 외형 파일(작업대의 '외형 파일')을 세운 것. origin은 파일 좌표에서 바닥 가운데가 되는 점, scale은 그릴 때 곱하는 배율. 파일의 −y를 앞으로 본다 */
  upload?: { id: string; origin: Vec3; scale: number; opacity: number; color: string };
  model?: {
    urls: string[];
    /** 모델 좌표 1이 몇 mm로 그려지는가(키를 맞춘 뒤) */
    unitMm: number;
    opacity: number;
    /** 모델의 재질 색을 그대로 쓴다(해부 층). 아니면 color 한 가지로 칠한다 */
    keepColors: boolean;
    color?: string;
    /** 뼈 이름 → 그 뼈를 돌리는 각도(도, x·y·z) */
    pose?: Record<string, Vec3>;
    /** 눈에 띄게 칠할 부품 이름(해부 층의 노드 이름) */
    highlight?: string[];
    layers?: string[];
  };
};

/** "더미"라는 말의 뜻. 지침·도구 설명·도구 결과가 같은 문장을 쓴다 */
export const DUMMY_NOTE = "사용자가 '더미'·'마네킹'·'사람 모형'이라고 하면 기본으로 주는 사람 몸 에셋(human/male, human/female)을 뜻한다. 올릴 필요가 없는 것이라 '외형 파일'에서 찾지 않고, '더미가 없다'거나 '올려 달라'고 말하지 않는다. list_assets와 get_asset으로 읽어 show_concept의 assets에 세운다. 사용자가 자기 파일을 직접 올렸다고 말한 경우에만 list_shape_uploads를 본다.";
/** 외형 파일이 비었을 때 도구 결과에 붙이는 말 */
export const DUMMY_HINT = "사람 몸 더미는 올리는 파일이 아니라 기본 제공 에셋이에요(human/male, human/female). 사용자가 더미를 찾으면 여기서 찾지 말고 list_assets → get_asset → show_concept의 assets로 바로 세워 주세요.";
