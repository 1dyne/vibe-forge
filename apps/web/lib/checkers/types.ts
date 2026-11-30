// 검사기 3종(배선·프린트·공차)의 결과를 달그락에서 쓰는 모양.
// 검사기 결과(CONTRACT.md: findings·summary·skipped)에 "어느 검사기인지"와 "출처가 있는 규칙인지"를 붙인다.

export type CheckerId = "wiring" | "print" | "tolerance";
export type Severity = "info" | "warning" | "blocked";

export type DesignFinding = {
  checker: CheckerId;
  ruleId: string;
  /** 달그락에서의 심각도. 출처를 확인하지 못한 규칙의 blocked는 warning(확인 필요)으로 낮춘다 (severity.ts) */
  severity: Severity;
  /** 검사기가 낸 원래 심각도 */
  originalSeverity: Severity;
  /** 출처를 확인하지 못한 기준(RuleInfo.assumption)에서 나온 결과 */
  assumption: boolean;
  /** 규칙의 출처(검사기 RULES[].source). 없으면 null */
  source: string | null;
  affected: string[];
  /** 검사기의 한국어 문구 그대로 */
  message: string;
  evidence: string;
  fix?: string;
  /** 어느 입력에서 나왔는지 사람이 읽을 이름(예: "몸통 STL") */
  where?: string;
  /** 공차 스택을 만들 때 채워 넣은 가정 (quickFit의 Stack.assumed). 화면의 '숫자로 보기'에 보인다 */
  assumed?: string[];
  /** 사람에게 보일 쉬운 말: id를 부위의 한국어 이름으로 바꾼 것 (plain.ts). 없으면 message */
  text?: string;
  fixText?: string | null;
};

export type CheckerReport = {
  checker: CheckerId;
  /** 검사기 저장소·커밋 (packages/<dir>/SOURCE.json) */
  version: string;
  findings: DesignFinding[];
  summary: { blocked: number; warning: number; info: number };
  /** 자료가 없어 검사기가 돌리지 못한 규칙 (검사기가 낸 그대로) */
  skipped: Array<{ ruleId: string; why: string; where?: string; /** 검사기가 알려 준, 채우면 이 규칙이 도는 입력 경로 (예: process.nozzleMm) */ needs?: string[] }>;
  /** 달그락 데이터로 검사 입력을 만들지 못한 것 (어댑터가 건너뛴 것과 그 이유) */
  notBuilt: string[];
  /** 건너뛴 검사를 "무엇을 알려 주면 무엇을 더 확인하는지"로 묶은 것 (plain.ts) */
  needs?: Array<{ key: string; ask: string; rules: string[]; line: string }>;
  /** 확인하지 못한 규칙 수 (부위마다 반복된 것은 하나로) */
  unchecked?: number;
};

export type DesignChecks = {
  wiring: CheckerReport | null;
  print: CheckerReport | null;
  tolerance: CheckerReport | null;
  /** 저장·승인을 막는 것 (출처가 있는 규칙의 blocked) */
  blocked: number;
  warning: number;
  info: number;
};
