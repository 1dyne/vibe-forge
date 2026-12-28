// 사람이 올린 외형 파일(STL·3MF·STEP). 내용은 따로 저장하고(lib/uploads/store.ts) 프로젝트에는 요약만 둔다.
// 요약은 서버가 파일을 직접 읽어 잰 값이다. 읽지 못한 값은 null로 두고 "확인하지 못함"으로 보여 준다.
// 이 파일은 화면(브라우저)도 읽으므로 node 모듈을 쓰지 않는다.

/** file = 달그락이 읽거나 검사하지 않고 그대로 보관만 하는 파일(PDF·DXF·SVG·zip·KiCad 등, 읽지 못한 메시도 여기) */
export type UploadFormat = "stl" | "3mf" | "step" | "file";

export type UploadFinding = { ruleId: string; severity: "info" | "warning" | "blocked"; message: string; evidence: string; fix?: string };

/** 서버가 메시에서 잰 값. STEP처럼 삼각형으로 읽지 못하는 형식에는 없다 */
export type UploadMeasure = {
  triangles: number;
  /** 바깥 상자 [가로 x, 세로 y, 높이 z] mm */
  sizeMm: [number, number, number];
  /** 바깥 상자의 가장 낮은 모서리와 가장 높은 모서리 (파일 좌표, mm) */
  bboxMin: [number, number, number];
  bboxMax: [number, number, number];
  /** 부피 어림 mm³. 닫힌 면이 아니면 믿을 수 없어 null */
  volumeMm3: number | null;
  /** 닫힌 면인지 (열린 모서리와 셋 이상이 만나는 모서리가 없음) */
  watertight: boolean;
  openEdges: number;
  nonManifoldEdges: number;
  shells: number;
  /** STL이 이진인지 글인지 */
  encoding?: "binary" | "ascii";
};

/** 올린 파일의 속을 잰 값 (lib/uploads/hollow.ts). 닫힌 면이 아니면 kind가 unknown이고 값은 null이다 */
export type UploadHollow = {
  /** hollow_closed 속이 막힌 채 비어 있음 · thin_shell 얇은 껍데기·그릇 모양 · solid 속이 찬 덩어리 · unknown 판정하지 못함 */
  kind: "hollow_closed" | "thin_shell" | "solid" | "unknown";
  /** 왜 그렇게 봤는지 (사람에게 그대로 보인다) */
  why: string;
  /** 바깥 덩어리의 부피 mm³ */
  outerMm3: number | null;
  /** 막힌 빈 속의 부피 mm³ (hollow_closed일 때만) */
  cavityMm3: number | null;
  /** 벽 두께 어림 mm. 잰 값이 아니라 부피와 겉넓이, 상자끼리 견줘 구한 어림이다 */
  wallEstimateMm: number | null;
  /** 안쪽 공간의 상자 [가로, 세로, 높이] mm. 판정하지 못했으면 null */
  innerBoxMm: [number, number, number] | null;
  cavities: number;
};

/** 서버가 만든 속 빈 파일의 조각 하나 (한 덩어리 whole, 가른 두 쪽 a·b). 값은 내보낼 파일 바이트를 다시 읽어 잰 것이다 */
export type HollowPiece = {
  piece: "whole" | "a" | "b";
  label: string;
  triangles: number;
  bytes: number;
  sizeMm: [number, number, number];
  /** 재료의 부피 mm³ */
  volumeMm3: number;
  /** 모든 모서리가 두 면에 물려 있고 방향이 한결같은지 */
  closed: boolean;
  openEdges: number;
  /** 메시 검사 결과 (print-check) */
  findings: UploadFinding[];
  skipped: string[];
};

/** 저장해 둔 조각 파일 하나. key는 내용을 푸는 열쇠라 AI가 읽는 도구 결과와 화면에는 내보내지 않는다 */
export type HollowStored = { id: string; key: string; bytes: number; sha256: string };

/**
 * 가른 두 쪽의 맞춤 턱과 핀 (lib/uploads/hollow-joint.ts). 아래쪽(좌표가 작은 쪽) 조각 a에 턱과 핀이 서고, 위쪽 조각 b에 홈과 구멍이 파인다.
 * 값은 서버가 조각을 만든 뒤 다시 재고 도형 엔진으로 맞대 본 것이다. 실제로 뽑아 끼워 본 것은 아니다.
 */
export type HollowJoint = {
  /** 사람이 고른 것: auto 넣기 · none 턱 없이 */
  asked: "auto" | "none";
  /** 끼움 여유 mm 와 그 값이 온 곳 (이은 부위의 toleranceMm · 프린터 오차 · 사람이 화면에 적은 값). 없으면 턱과 핀을 넣지 않는다 */
  clearanceMm: number | null;
  clearanceFrom: "region" | "printer" | "person" | null;
  /** 턱이나 핀이 조각에 실제로 들어갔는지. false면 조각은 평평하게 가른 것이다 */
  applied: boolean;
  lip: {
    ok: true; onPiece: "a";
    /** 턱 높이, 턱의 폭(벽이 곧게 서 있을 때), 홈 바깥에 남는 벽, 끊는 기준 폭, 실제로 선 턱의 평균 폭 mm */
    heightMm: number; widthMm: number; flankMm: number; minWidthMm: number; meanWidthMm: number;
    /** 벽이 기울어 있어서 턱 높이를 벽 두께의 두 배에서 한 배로 낮췄는지 */
    lowered: boolean;
    /** 가른 둘레(겉 윤곽)의 길이와 그 가운데 턱이 선 길이 mm */
    seamMm: number; coveredMm: number;
    /** 끊긴 구간: 벽이 얇거나 기울어서(thin), 핀 자리라서(pin). 수와 길이 합 */
    thinGaps: number; thinGapMm: number; pinGaps: number; pinGapMm: number;
    /** 끊긴 구간 가운데 긴 것부터 12곳까지 (자리는 파일 좌표) */
    gaps: Array<{ why: "thin" | "pin"; lengthMm: number; atMm: [number, number, number] }>;
    /** 뽑히기는 하지만 약할 수 있다는 말, 또는 노즐을 몰라 확인하지 못했다는 말 */
    weak: string | null;
  } | { ok: false; why: string };
  pins: {
    ok: true; count: number;
    diameterMm: number; heightMm: number; holeMm: number; holeDepthMm: number;
    /** 안벽에 덧살(보스)을 붙인 핀의 수, 덧살의 지름, 덧살이 안벽에서 빈 속으로 들어오는 길이 mm */
    bosses: number; bossMm: number; bossReachMm: number;
    atMm: Array<[number, number, number]>;
    /** 두 핀의 가운데가 단면의 가운데에서 비켜난 거리 mm, 반 바퀴 돌려 끼우면 걸리는지(도형 엔진으로 맞대 본 값) */
    offCenterMm: number; flipBlocked: boolean;
    weak: string | null;
  } | { ok: false; why: string };
  /** 서버가 확인한 것 (숫자와 함께) */
  checks: string[];
  /** 검증에서 떨어져 더 단순한 조합으로 내려간 기록 */
  fellBack: string[];
};

/**
 * 서버가 올린 파일의 속을 비워 만든 결과 (lib/uploads/hollow-make.ts). 사람이 화면에서 '속 비우기'를 눌렀을 때만 생긴다.
 * 속 빈 한 덩어리 파일은 올린 파일과 같은 저장소에 같은 방법으로 잠가 두고(id·key), 가른 두 쪽은 내려받을 때 그 파일을 갈라 낸다.
 */
export type UploadHollowed = {
  id: string;
  /** 내용을 푸는 열쇠. AI가 읽는 도구 결과에는 내보내지 않는다 */
  key: string;
  bytes: number;
  sha256: string;
  madeAt: string;
  wallMm: number;
  /** 벽 두께를 어디서 가져왔는지: 이은 부위의 값인지, 사람이 화면에 적은 값인지 */
  wallFrom: "region" | "person";
  mode: "split" | "whole";
  /** 격자 한 칸 mm, 바라던 칸 mm(상한 때문에 키웠으면 cellMm이 더 크다), 점의 수, 안쪽 면을 몇 칸마다 뽑았는지 */
  grid: { cellMm: number; wantedCellMm: number; nodes: number; stride: number };
  outerMm3: number;
  /** 빈 속의 부피: 안쪽 면으로 잰 값과 격자 점으로 센 값 */
  cavityMm3: number;
  cavityGridMm3: number;
  /** 남은 재료의 부피 (겉 - 빈 속, 구멍을 뚫었으면 그만큼 더 적다) */
  shellMm3: number;
  cavities: number;
  filledSmall: number;
  /** 가장 큰 빈 방의 상자 [가로, 세로, 높이] mm */
  cavityBoxMm: [number, number, number];
  /** 안쪽 면의 점에서 겉면까지 다시 잰 가장 짧은 거리 mm 와 잰 점의 수 */
  minWallMm: number;
  wallSamples: number;
  /** 안 부품 묶음의 상자가 빈 속에 들어가는 자리가 있는지 (격자에서 여섯 방향으로 밀어 넣어 본 값) */
  fit: { verdict: "fits" | "short" | "no_parts"; text: string };
  /** 가르기: 됐으면 축과 자리, 못 했으면 이유(그때는 한 덩어리만 낸다). 가르지 않았으면 null */
  split: { ok: true; axis: "x" | "y" | "z"; atMm: number; askedMm: number } | { ok: false; why: string } | null;
  /** 물 빼는 구멍 (레진, 사람이 값을 줬을 때만) */
  drain: { diameterMm: number; holes: number; notes: string[] } | null;
  /** 가른 두 쪽의 맞춤 턱과 핀. 이 기능이 생기기 전에 만든 결과에는 없다(그때는 평평하게 가른 것이다) */
  joint?: HollowJoint;
  /** 턱과 핀을 넣은 두 조각 [a, b]의 저장 자리. 있으면 내려받을 때 이 파일을 그대로 낸다. 없으면 한 덩어리를 그때 갈라 낸다 */
  halves?: [HollowStored, HollowStored];
  pieces: HollowPiece[];
  notes: string[];
  timing: { totalMs: number; triangles: number; heapMb: number; stages: Array<{ stage: string; ms: number }> };
};

export type ShapeUpload = {
  id: string;
  /** 사람이 올린 파일 이름 (경로·제어 문자는 뺀다) */
  name: string;
  format: UploadFormat;
  bytes: number;
  sha256: string;
  /** 내용을 푸는 열쇠. 프로젝트 기록과 함께 봉인된다. AI가 읽는 도구 결과에는 내보내지 않는다(소유자의 화면에는 프로젝트 기록의 일부로 간다) */
  key: string;
  uploadedAt: string;
  /** 읽어서 잰 값. null이면 이 형식은 서버가 재지 못했다 */
  measure: UploadMeasure | null;
  /** 메시 검사 결과 (print-check). 재지 못했으면 빈 배열 */
  findings: UploadFinding[];
  /** 검사하지 못한 것과 이유 */
  skipped: string[];
  /** 속이 비었는지 잰 값. 이 기능이 생기기 전에 올린 파일에는 없다(화면의 '속 분석하기'나 list_shape_uploads가 채운다) */
  hollow?: UploadHollow;
  /** 서버가 속을 비워 만든 파일의 요약. 사람이 '속 비우기'를 눌렀을 때만 생긴다 */
  hollowed?: UploadHollowed;
  /** 재지 못한 형식일 때 사람에게 보일 이유 */
  note?: string;
  /** 달그락(AI)이 만들어 올린 파일이면 "ai" (put_project_file). 없으면 사람이 올린 것이다. AI는 자기가 올린 것만 바꾸거나 지운다 */
  by?: "ai";
  /** 무엇에 쓰는 파일인지 한 줄 (AI가 올릴 때 적는다) */
  what?: string;
  /** 같은 이름으로 바꿔 올린 횟수 + 1 */
  version?: number;
  /** GLB·OBJ를 STL로 바꿔 저장했을 때, 원래 파일을 그대로 보관한 자리의 id */
  originalId?: string;
  /** 이 파일을 제작 파일로 쓰는 하우징 부위 id */
  regionId?: string;
  /** 원작 저장소의 어느 외형 파일을 받아 올린 것인지 (referenceBuild.shapeFiles의 id) */
  originFileId?: string;
  /** 그림에서 만든 외형이면 무엇으로 만들었는지 (lib/shape3d.ts). 사람이 직접 올린 파일에는 없다 */
  origin?: import("../shape3d").GeneratedOrigin;
  /** GLB·OBJ로 올린 것을 서버가 STL로 바꿔 저장했으면 원래 형식 (lib/uploads/convert.ts). 색·재질·뼈대는 빠졌다 */
  convertedFrom?: "glb" | "obj";
  /** 크기를 맞춘 기록. 가장 긴 변을 몇 mm로 맞췄는지와 몇 배 했는지 (service.ts의 rescaleUpload) */
  scale?: { longestMm: number; factor: number; fromSizeMm: [number, number, number]; at: string };
};

/** 크기 맞추기에서 받는 가장 긴 변의 범위(mm) */
export const SCALE_RANGE = { min: 5, max: 2000 } as const;
/** 그림에서 만든 외형은 실제 치수가 없다. 크기를 정하기 전에는 치수와 '들어가는지'를 믿으면 안 된다 */
export const needsScale = (u: Pick<ShapeUpload, "origin" | "scale" | "measure">) => u.origin?.kind === "generated" && !u.scale && !!u.measure;

/** 도구 결과·화면에 내보내는 모양: 열쇠를 뺀다 */
export type ShapeUploadView = Omit<ShapeUpload, "key" | "hollowed"> & { downloadUrl: string; hollowed?: HollowedView };
/** 화면과 AI가 읽는 속 빈 파일의 요약: 열쇠를 모두 뺀 것 */
export type HollowedView = Omit<UploadHollowed, "key" | "halves"> & { halves?: Array<Omit<HollowStored, "key">> };
export const hollowedView = ({ key: _key, halves, ...h }: UploadHollowed): HollowedView => ({ ...h, ...(halves ? { halves: halves.map(({ key: _k, ...x }) => x) } : {}) });
/** 서버가 만들어 저장해 둔 파일들의 id (한 덩어리와, 턱·핀을 넣은 두 조각) 와 크기 합계 */
export const hollowedIds = (h: UploadHollowed | undefined): string[] => h ? [h.id, ...(h.halves ?? []).map((x) => x.id)] : [];
export const hollowedBytes = (h: UploadHollowed | undefined): number => h ? h.bytes + (h.halves ?? []).reduce((s, x) => s + x.bytes, 0) : 0;

export const FORMAT_LABEL: Record<UploadFormat, string> = { stl: "STL", "3mf": "3MF", step: "STEP", file: "파일" };
/** 화면·글에 보일 형식 이름. 보관만 하는 파일은 확장자로 말한다 */
export const formatName = (u: Pick<ShapeUpload, "format" | "name">) => u.format === "file" ? (/\.([A-Za-z0-9_]+)$/.exec(u.name)?.[1] ?? "파일").toUpperCase() : FORMAT_LABEL[u.format];
/** 보관만 하고 검사하지 않은 파일인가 */
export const unchecked = (u: Pick<ShapeUpload, "format">) => u.format === "file";
export const sizeOf = (bytes: number) => bytes >= 1_000_000 ? `${(bytes / 1_000_000).toFixed(1)}MB` : `${Math.max(1, Math.round(bytes / 1000))}KB`;

/** 나눠 보내는 중이거나 주소로 받는 중인 파일. 다 오면 uploads로 옮기고 지운다 (lib/uploads/hand.ts) */
export type PendingFile = {
  id: string; name: string; key: string; expiresAt: string;
  kind: "parts" | "address";
  /** kind parts: 몇 조각인지, 온 조각의 저장 자리와 글자 수, 글인지 base64인지 */
  of?: number; encoding?: "text" | "base64"; parts?: Record<string, { id: string; chars: number }>;
};

/** 올릴 수 있는 형식과 서버가 하는 일. 화면과 지침이 같은 글을 쓴다 */
export const FORMAT_SUPPORT = [
  { format: "stl", label: "STL (이진·글)", does: "치수·부피·닫힌 면 검사와 3D 미리보기까지 해요." },
  { format: "3mf", label: "3MF", does: "안의 삼각형을 읽어 STL과 같은 검사와 미리보기를 해요. 색·재질·슬라이서 설정은 읽지 않아요. 모델이 여러 파일로 나뉜 3MF는 읽지 못해요." },
  { format: "step", label: "STEP (.step, .stp)", does: "보관과 내려받기만 해요. STEP은 곡면을 식으로 적은 파일이라 삼각형으로 바꾸는 CAD 엔진이 있어야 치수와 닫힌 면을 잴 수 있는데, 달그락 서버에는 그 엔진이 없어요. 검사와 미리보기가 필요하면 CAD나 슬라이서에서 STL로 내보내 함께 올려 주세요." },
  { format: "glb", label: "GLB", does: "삼각형만 꺼내 STL로 바꿔 저장하고, STL과 같은 검사와 미리보기를 해요. 색·재질·뼈대는 빠져요. 1을 1m로 읽어요. 압축(Draco·meshopt)된 GLB와 데이터를 따로 둔 .gltf는 읽지 못해요." },
  { format: "obj", label: "OBJ", does: "면만 꺼내 STL로 바꿔 저장해요. OBJ에는 단위와 위쪽 방향이 없어서 숫자를 mm로, y를 위로 읽어요. 올린 뒤 '돌리기'와 '크기 맞추기'로 고칠 수 있어요." }
] as const;
export const REFUSED_FORMATS = "FBX·AMF·F3D·SLDPRT·blend 같은 다른 형식은 받지 않아요. 달그락이 읽고 검사하는 방법을 갖추지 못했어요. STL이나 GLB로 내보내 올려 주세요.";

export class UploadError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

/** 마음대로 읽을 수 있는 숫자 모양 */
export const mm = (n: number) => (Math.round(n * 10) / 10).toString();
/** 턱·핀·끼움 여유처럼 1mm보다 작은 값을 적을 때: 소수 둘째 자리까지 */
export const mm2 = (n: number) => (Math.round(n * 100) / 100).toString();
export const sizeText = (s: [number, number, number]) => `가로 ${mm(s[0])} × 세로 ${mm(s[1])} × 높이 ${mm(s[2])}mm`;
