// 직접 만든 몸체 모양(free-form): 모양을 적은 글과, 그 글로 만든 조각·부품 자리·움직임. 화면과 서버가 같이 읽는다(node 모듈 없음). 단위 mm.
// 좌표는 CAD와 STL의 것이다: 앞에서 볼 때 오른쪽이 +x, 앞이 -y, 위가 +z. 완성품 형태(앞이 +y)의 자리는 y의 부호를 바꿔 옮긴다(그대로 쓰면 거울에 비친 모양이 나온다). 조각은 모두 다 조립한 자리에 적는다.

export type Vec3 = [number, number, number];
export type BodyPiece = {
  /** 글에 있는 module 이름 */ id: string; name: string;
  /** 이 조각이 대신하는 하우징 부위 */ regionId?: string;
  /** 투명·흰색처럼 다른 재료로 뽑는 조각 */ material?: string;
  print: { /** 판에 놓을 때 돌리는 각도 */ turn: Vec3; note?: string; supports?: boolean };
  /** 일부러 얇게 한 조각의 가장 얇은 벽 */ minWallMm?: number;
};
export type BodyPart = {
  ref: string; name: string; sizeMm: Vec3; /** 가운데 x·y, 바닥 z */ atMm: Vec3; /** 가운데를 중심으로 z축 둘레로 돌린 각도 */ turnDeg?: number;
  /** 상자가 아닌 부품: 생김새를 그린 module(제자리에). 없으면 sizeMm 상자로 잰다 */ module?: string;
  /** 들어가는 조각 */ in?: string;
  /** 밖에서 닿거나 보여야 하는 쪽. sizeMm: 가로·세로(없으면 부품만큼), through: 지나가도 되는 조각 */ opens?: Array<{ to: Side; sizeMm?: [number, number]; atMm?: Vec3; through?: string[] }>;
  /** 이 조각이 닫혔을 때 누르는 부품: 누르는 쪽과 눌러야 하는 깊이 */ pressed?: { by: string; from: Side; minMm: number; maxMm: number };
};
export type Side = "+x" | "-x" | "+y" | "-y" | "+z" | "-z";
/** 움직이는 조각: 축 둘레로 돌거나(turn, 도) 축을 따라 민다(slide, mm). 0이 적어 둔 자리다 */
export type BodyMove = { name: string; pieces: string[]; parts?: string[]; kind: "turn" | "slide"; axis: Vec3; atMm?: Vec3; to: number; /** 경첩 핀 */ pin?: { diameterMm: number; lengthMm: number; what?: string } };
/** 일부러 닿게 한 자리(걸쇠·억지 끼움). 그 상자 안에서 maxMm까지만 겹쳐도 된다 */
export type BodyTouch = { between: [string, string]; atMm: Vec3; sizeMm: Vec3; maxMm: number; why: string };
/** 조립 차례. 사람이 할 일을 짧게 */
export type BodyStep = { title: string; action: string; pieces: string[]; parts?: string[]; check?: string };

export type BodyFinding = { code: string; severity: "blocked" | "warning"; refs: string[]; text: string; fix: string };
export type BodyResult = {
  pieces: Array<{ id: string; sizeMm: Vec3; printMm: Vec3; volumeMm3: number; areaMm2: number; triangles: number; /** 잰 자리 가운데 가장 얇은 벽 */ minWallMm: number | null; bedMm2: number; overhangMm2: number }>;
  findings: BodyFinding[];
  /** 잰 값 */ facts: string[]; /** 재지 못한 것 */ unchecked: string[]; seconds: number;
};
export type BodyDesign = {
  source: string; pieces: BodyPiece[]; parts: BodyPart[]; moves: BodyMove[]; touches: BodyTouch[]; steps: BodyStep[]; note?: string;
  /** 검사할 때 쓴 여유 */ printToleranceMm: number; result: BodyResult; updatedAt: string; /** 그때의 부품 자리. 바뀌면 다시 검사한다 */ stamp: string;
};
