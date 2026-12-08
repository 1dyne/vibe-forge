// 페르소나 실험실의 공용 타입. 기록(record.json)의 모양이 여기서 정해져요.

export type ArmPath = "connector" | "helper";

export type Scenario = {
  id: string;
  category: string;
  domain: string;
  title: string;
  opening: string;
  knows: Record<string, unknown>;
  twist?: Array<{ afterTurn: number; event: string }>;
  expect: string[];
  policy: string;
  needsWeb?: boolean;
  labNote?: string;
};

export type Persona = {
  id: string;
  label: string;
  ageGroup: string;
  skill: string;
  device: { label: string; width: number; height: number; mobile: boolean };
  patience: number;
  answerStyle: string;
  prompt: string;
};

export type RubricCriterion = { key: string; label: string; guide: string };

/** 토큰. 재지 못했으면 이 객체 대신 null을 둬요. 숫자를 어림해 채우지 않아요. */
export type Usage = {
  input: number;
  output: number;
  cacheRead: number;
  cacheWrite: number;
  /** 네 값의 합 */
  total: number;
  /** claude CLI가 정가 기준으로 계산해 돌려준 값(달러). CLI가 주지 않으면 null */
  costUsd: number | null;
  models: string[];
};

export type ToolCall = { name: string; input: unknown; isError: boolean | null; result: string | null };

export type PressName = "build_start" | "approve_circuit" | "approve_mockup" | "enter_workshop";
export type PressResult = { name: PressName; via: "screen" | "api" | "failed"; note: string };

export type Turn = {
  n: number;
  user: string;
  chief: string;
  /** 대장의 답이 오기까지 걸린 시간(ms) */
  chiefMs: number;
  /** 대장 쪽 토큰. null = 측정 못 함 */
  chiefUsage: Usage | null;
  toolCalls: ToolCall[];
  /** 달그락 기록에 남은 활동(프로젝트의 activity에서 이번 턴에 늘어난 줄) */
  activity: string[];
  /** 사용자 역할 AI가 느낀 것과 누른 단추 */
  feeling: string;
  presses: PressResult[];
  screenDigest: string;
  error: string | null;
};

export type Shot = { screen: string; label: string; file: string; at: string; overflowPx: number; note: string };

export type UxFinding = { screen: string; severity: "높음" | "중간" | "낮음"; where: string; problem: string; suggestion: string; shot: string | null; source: "critic" | "check" };

export type Score = { key: string; score: 0 | 1 | 2 | null; evidence: string; evidenceBy: "대장" | "사용자" | "기록" | ""; evidenceOk: boolean; note: string };

export type RunRecord = {
  version: 1;
  id: string;
  scenarioId: string;
  personaId: string;
  path: ArmPath;
  rep: number;
  status: "done" | "error" | "stopped_cap";
  /** real = 실제 AI 호출, mock = 가짜(유료 호출 없음) */
  ai: "real" | "mock";
  startedAt: string;
  finishedAt: string;
  wallMs: number;
  baseUrl: string;
  projectId: string | null;
  chiefModel: string;
  stopReason: string;
  stoppedBy: "user" | "turn_cap" | "token_cap" | "error";
  turns: Turn[];
  shots: Shot[];
  ux: UxFinding[];
  scores: Score[];
  judgeNote: string;
  tokens: {
    /** 대장(설계를 돕는 AI) 쪽. null = 측정 못 함 */
    chief: Usage | null;
    chiefNote: string;
    /** 실험실이 쓴 것(사용자 역할, 심사, 화면 비평). 제품 비용이 아니에요 */
    lab: Usage | null;
  };
  designFile: string | null;
  designDocFile: string | null;
  transcriptFile: string;
  error: string | null;
};

export const addUsage = (a: Usage | null, b: Usage | null): Usage | null => {
  if (!a) return b ? { ...b, models: [...b.models] } : null;
  if (!b) return a;
  return {
    input: a.input + b.input, output: a.output + b.output, cacheRead: a.cacheRead + b.cacheRead, cacheWrite: a.cacheWrite + b.cacheWrite, total: a.total + b.total,
    costUsd: a.costUsd === null || b.costUsd === null ? null : a.costUsd + b.costUsd,
    models: [...new Set([...a.models, ...b.models])]
  };
};

/** 기록에 로그인 링크나 커넥터 주소의 토큰이 남지 않게 가려요(대장이 도구 결과의 개인 링크를 대화에 옮겨 적는 일이 있어요) */
export function redact<T>(value: T): T {
  const scrub = (text: string) => text.replace(/(\/u#)[\w-]{12,}/g, "$1(가림)").replace(/(\/api\/mcp\/)[\w-]{12,}/g, "$1(가림)");
  if (typeof value === "string") return scrub(value) as T;
  if (Array.isArray(value)) return value.map((v) => redact(v)) as T;
  if (value && typeof value === "object") return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, redact(v)])) as T;
  return value;
}

/** 사용자가 마지막 말을 남기고 떠난 턴(대장에게 보내지 않았어요) */
export const isFarewell = (t: Turn) => !t.chief && t.chiefMs === 0 && !t.error && t.toolCalls.length === 0;
export const FAREWELL_NOTE = "(사용자가 이 말을 남기고 떠나서 대장에게 보내지 않았어요. 답이 없는 것은 대장의 잘못이 아니에요)";
