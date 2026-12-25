import type { ConnectionKind } from "../project-types";

// "그대로 만들기": 공개된 원작(GitHub·Hugging Face 등)을 읽어 구조로 들여온 것.
// 달그락의 일은 "설계"가 아니라 "들여와 검증하고 안내"다. 그래서
//   - 값마다 원작 어디에서 읽었는지(source: 파일 경로나 주소)를 남긴다. 읽지 못한 값은 null이고 "원작에서 확인하지 못함"으로 보인다.
//   - 달그락 서버는 원작 저장소를 열지도, 내려받지도 않는다. 읽는 것은 AI(웹 안 AI의 링크 읽기, 연결한 AI의 웹 도구)이고
//     서버는 읽어 온 것을 받아 같은 검사를 돌린다. 원작 코드와 외형 파일은 주소와 커밋만 적는다.
//   - 검사가 원작과 다른 판단을 내면 조용히 고치지 않는다. 사람에게 "원작대로 둘까요, 고칠까요?"를 묻고 고른 것을 기록한다.
// 이 파일은 화면(브라우저)도 읽으므로 node 모듈을 쓰지 않는다.

export const PART_ROLES = { board: "보드", sensor: "센서", power: "전원·전지", actuator: "움직이는 부품", display: "화면·표시", connector: "커넥터·선", passive: "저항·콘덴서 등", mechanical: "나사·밴드 등 기구", other: "기타" } as const;
export type PartRole = keyof typeof PART_ROLES;

export type ImportedPart = {
  /** 회로에서 부르는 이름 (U1, IMU1, BAT1 …). 배선의 핀이 이 이름을 쓴다 */
  ref: string;
  name: string;
  role: PartRole;
  /** 원작의 수량. 원작에서 확인하지 못했으면 null */
  qty: number | null;
  /** 원작이 적은 구매 링크. 없으면 null */
  buyUrl: string | null;
  /** 달그락 부품 카드 id. 있으면 서버가 전압·핀·치수를 카드와 대조한다. 없으면 값 미검증 */
  catalogId: string | null;
  connection: ConnectionKind | null;
  /** 원작이 밝힌 치수 [가로, 세로, 높이] mm. 없으면 null (지어내지 않는다) */
  sizeMm: [number, number, number] | null;
  /** 원작 어디에서 읽었는지 (파일 경로나 주소). 모르면 null */
  source: string | null;
};

export type ImportedNet = { name: string; kind: "power" | "ground" | "signal"; /** "REF.PIN" 꼴 */ pins: string[]; source: string | null };

export type ImportedFirmware = {
  /** 달그락이 펌웨어를 새로 만들지 않고 원작 펌웨어를 빌드해 올린다 */
  useOriginal: boolean;
  /** 저장소 안의 펌웨어 자리 (예: firmware/tracker) */
  repoPath: string | null;
  /** 원작이 적은 빌드·올리기 방법 (예: PlatformIO로 'pio run -t upload') */
  buildMethod: string | null;
  /** 빌드 전에 사람이 넣어야 하는 값 (와이파이 이름, 보드 종류 등). 값은 원작의 예시이거나 null */
  settings: Array<{ name: string; value: string | null; note: string }>;
  /** 원작이 밝힌 버전·태그 */
  version: string | null;
  source: string | null;
};

export const SHAPE_FORMATS = ["stl", "3mf", "step", "other"] as const;
export type ImportedShapeFile = {
  id: string;
  name: string;
  format: (typeof SHAPE_FORMATS)[number];
  /** 사람이 받아 올 주소. 서버는 이 주소를 열지 않는다 */
  url: string | null;
  /** 원작의 권장 출력 조건 (재료, 층 높이, 서포트, 채움 등). 없으면 null */
  printNotes: string | null;
  /** 무엇의 파일인지 (예: 노드 케이스 윗부분) */
  what: string;
  source: string | null;
};

export type Sourced = { text: string; source: string | null };

/** 라이선스가 걸리는 대상. 하드웨어 도면·코드·외형 파일·모델 가중치·데이터셋·문서의 라이선스는 서로 다를 수 있다 */
export const LICENSE_SCOPES = { hardware: "하드웨어 도면 (회로·기판)", code: "코드 (펌웨어·프로그램)", shapes: "외형 파일 (3D 모델)", model: "모델 가중치", data: "데이터셋", docs: "문서·사진" } as const;
export type LicenseScope = keyof typeof LICENSE_SCOPES;
export type LicenseEntry = {
  scope: LicenseScope;
  /** 원문에 적힌 라이선스 이름 그대로. 라이선스가 없거나 읽지 못했으면 null */
  name: string | null;
  /** read = 원문에서 읽음, none = 원작에 라이선스가 없음을 확인함, unread = 읽지 못함 */
  status: "read" | "none" | "unread";
  /** 조건을 원문 그대로 옮긴 줄 (출처 표시, 같은 조건으로 공유, 비상업, 사용 조건 동의 등). 달그락은 풀이하지 않는다 */
  conditions: string[];
  /** 원작자·저작권 표시 줄 (원문 그대로). 모르면 null */
  holder: string | null;
  /** 어디에서 읽었는지 (LICENSE 파일, 모델 카드 주소 등) */
  source: string | null;
};

export type DecisionChoice = "keep_original" | "fix";
/** 검사가 원작과 다르게 판단한 곳에 대해 사람이 고른 것 */
export type ReferenceDecision = { id: string; choice: DecisionChoice; note: string; decidedAt: string; /** 사람이 화면에서 골랐나(person), 사람이 대화에서 말한 것을 달그락이 적었나(agent) */ by?: "person" | "agent"; /** 고를 때 보인 글(나중에 검사 결과가 사라져도 기록은 남는다) */ original: string; check: string };

export type ReferenceBuild = {
  /** 지시처럼 읽혀서 가린 글의 원문(lib/reference-build/shield.ts). 사람이 화면에서만 본다. AI에게 가는 요약과 설계 자리에는 넣지 않는다 */
  held?: Array<{ where: string; text: string }>;
  /** project.references 안의 참고 링크 id */
  referenceId: string;
  url: string;
  title: string;
  /** 읽은 시점의 원작 버전: 커밋·태그·날짜. 모르면 null */
  commit: string | null;
  /** AI가 링크를 직접 읽었나(read), 사람이 붙여 준 글에서 옮겼나(pasted) */
  readFrom: "read" | "pasted";
  summary: string;
  board: { model: string | null; supplyVoltage: number | null; source: string | null };
  parts: ImportedPart[];
  wiring: ImportedNet[];
  firmware: ImportedFirmware | null;
  shapeFiles: ImportedShapeFile[];
  assembly: Sourced[];
  cautions: Sourced[];
  licenses: LicenseEntry[];
  /** 어느 설계 자리에 '원작 그대로'로 넣었는지와 그 시각. 넣을 때의 모습(parts·nets)은 달라진 곳을 찾는 기준이 된다 */
  applied?: {
    at: string;
    buildPlan: boolean; circuit: boolean; productForm: boolean; firmware: boolean;
    /** 넣을 때 만든 형태의 시각. 지금 형태가 그때 것 그대로인지(부품을 늘어놓기만 한 배치인지) 알아보는 데 쓴다 */
    formAt?: string;
    /** 넣지 못한 자리와 이유 */
    skipped: string[];
  };
  decisions: ReferenceDecision[];
  importedAt: string;
  updatedAt: string;
};

export const USES = { personal: "혼자 만들어 쓰기", share: "고쳐서 공유", sell: "판매" } as const;
