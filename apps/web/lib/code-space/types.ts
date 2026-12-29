// 코드 작업 공간의 모양. 서버·브라우저가 함께 쓴다(node 전용 기능 없음).
//
// 파일 묶음(CodeSpace)은 프로젝트와 따로 저장한다(store.ts). 프로젝트에는 작은 요약(CodeSpaceMeta)만 둔다:
// 프로젝트는 대화 한 번마다 통째로 읽고 쓰므로, 코드 전체를 그 안에 넣으면 모든 요청이 무거워진다.

export type CodeActor = "ai" | "person" | "server";

export type CodeFile = { path: string; content: string; updatedAt: string; by: CodeActor };

/**
 * 바꾼 기록 한 줄. before는 바꾸기 전의 파일 전체(없던 파일이면 null)다.
 * 바꾼 뒤의 내용은 같은 파일의 다음 기록의 before이거나, 다음 기록이 없으면 지금 파일이다.
 */
export type CodeChange = {
  id: string;
  seq: number;
  at: string;
  by: CodeActor;
  /** 한 번에 이어서 바꾼 묶음. AI가 한 턴에 바꾼 것들이 한 묶음이 된다 */
  batch: number;
  path: string;
  op: "create" | "write" | "edit" | "delete" | "revert";
  before: string | null;
  /** 사람이 읽을 한 줄(예: "핀 정의를 회로에 맞춰 다시 만들었어요") */
  note?: string;
};

export type CodeSpace = { version: 1; files: CodeFile[]; changes: CodeChange[]; seq: number; batch: number };

/** 설계의 어느 부분에서 코드가 만들어졌는지. 값은 그 부분의 지문(sha256 앞 16자) */
export type DesignBasis = {
  pins: string; contract: string; power: string; at: string;
  /** 장치를 따로 적은 설계(blueprint.units)일 때만: 장치마다의 지문. 예전(보드 하나) 프로젝트에는 없다 */
  units?: Record<string, UnitBasis>;
};
/** 장치 하나의 지문: 그 장치의 핀, 그 장치 폴더의 약속 코드, 그 장치의 설정 파일(리눅스 묶음·대수 번호 파일) */
export type UnitBasis = { pins: string; contract: string; setup: string };

export type DesignAspect = "pins" | "contract" | "power" | "setup";

/** 코드에 적힌 핀 정의 한 줄 */
export type PinDef = { path: string; line: number; symbol: string; value: string };

export type CompileSummary = {
  at: string; ok: boolean; board: string; version: string | null;
  /** 장치를 따로 적은 설계일 때: 어느 장치를 컴파일했나 */ unitId?: string;
  /** 누가 눌렀나 */ by: CodeActor;
  /** 오류의 첫 몇 줄(파일·줄·쉬운 말) */ problems: Array<{ file: string | null; line: number | null; plain: string }>;
  /** 성공했을 때 앱 이미지의 크기와 지문 */ size?: number; sha256?: string;
};

/** 인터넷 주소에 올린 웹 화면 (lib/web-publish) */
export type PublishedApp = { name: string; url: string; accountId: string; /** 올린 내용의 지문 */ hash: string; at: string };

/** 프로젝트 안에 두는 요약. 프로젝트와 같이 봉인되고, 프로젝트를 지우면 같이 사라진다 */
export type CodeSpaceMeta = {
  /** 파일 묶음을 잠근 열쇠(base64, 32바이트). 프로젝트가 계정 열쇠로 봉인되므로 이 열쇠도 그 안에서만 열린다 */
  key: string;
  createdAt: string;
  updatedAt: string;
  /** 사람이 코드 화면을 마지막으로 연 때 (코딩 턴 판단에 쓴다) */
  openedAt?: string;
  files: number;
  bytes: number;
  /** 프로그램 파일이 모두 비어 있다. 비어 있으면 아직 코드가 없는 것으로 본다(빈 파일을 내려받게 하지 않는다) */
  blank?: boolean;
  /** 달그락이 만든 화면(미리 볼 수 있는 HTML)의 수. 예전 요약에는 없다(코드를 한 번 열면 적힌다) */
  pages?: number;
  /** 화면 파일이 처음 생긴 때. 그 뒤의 앱 카드는 새로 만드는 일이 아니라 고치는 일이다 (lib/sw-brief.ts) */
  webAt?: string;
  /** 마지막으로 받아 넣은 명세서를 쓴 때 */
  specAt?: string;
  /** 올린 웹 화면. 열쇠말은 HTML 파일의 경로 */
  published?: Record<string, PublishedApp>;
  basis: DesignBasis;
  pins: PinDef[];
  /** 설계 조각을 쓰는 파일들 */
  uses: { pins: string[]; contract: string[] };
  firmware: { main: string | null; version: string | null; /** 중심 파일 맨 위의 설명에서 읽은, 프로그램이 하는 일 한 문장 */ about?: string };
  /** 설계가 바뀐 뒤 다시 볼 파일. 사람이 '확인했어요'를 누르거나 파일을 고치면 줄어든다 */
  review?: { at: string; aspects: DesignAspect[]; files: ReviewFile[] };
  lastCompile?: CompileSummary;
  /** 장치를 따로 적은 설계일 때만: 장치마다의 중심 파일과 마지막 컴파일. 예전 프로젝트에는 없다 */
  units?: Record<string, { main: string | null; version: string | null; about?: string; /** 설계에서 저절로 만든 첫 뼈대 그대로다 */ starter?: boolean; lastCompile?: CompileSummary }>;
};

/** 다시 볼 파일 한 줄. unit·aspect는 장치를 따로 적은 설계에서 어느 장치의 무엇 때문인지 */
export type ReviewFile = { path: string; why: string; touched: boolean; unit?: string; aspect?: DesignAspect };

export const CODE_LIMITS = {
  maxFiles: () => envInt("CODE_SPACE_MAX_FILES", 200),
  maxFileBytes: () => envInt("CODE_SPACE_MAX_FILE_BYTES", 200_000),
  maxTotalBytes: () => envInt("CODE_SPACE_MAX_BYTES", 2_000_000),
  /** 되돌리기 기록: 개수와, before를 모두 합친 크기 */
  maxChanges: 120,
  maxHistoryBytes: () => envInt("CODE_SPACE_MAX_HISTORY_BYTES", 2_000_000),
  /** 이 줄 수를 넘는 파일은 통째로 다시 쓰지 못한다(부분 고치기를 쓴다) */
  rewriteLines: () => envInt("CODE_SPACE_REWRITE_MAX_LINES", 80)
};

function envInt(name: string, fallback: number): number {
  const raw = typeof process !== "undefined" ? process.env?.[name] : undefined;
  const value = raw === undefined || raw.trim() === "" ? fallback : Number(raw);
  return Number.isFinite(value) && value > 0 ? Math.floor(value) : fallback;
}

/** 사람이 보는 화면의 파일인가. 보드 폴더의 파일과 서버가 만드는 약속 코드는 아니다 */
export const isScreenFile = (path: string): boolean => !/^(firmware|units)\//.test(path) && !/(^|\/)contract\.\w+$/.test(path) && /\.(html?|css|scss|m?jsx?|tsx?|vue|svelte|swift|kt|dart)$/i.test(path) && (/^(web|app|src)\//.test(path) || !/\.m?[jt]s$/i.test(path));

export const PINS_FILE = "firmware/dalgrak_pins.h";
export const CONTRACT_H = "firmware/contract.h";
export const CONTRACT_TS = "web/contract.ts";
