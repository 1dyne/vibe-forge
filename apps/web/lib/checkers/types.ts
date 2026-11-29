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
};

export type CheckerReport = {
  checker: CheckerId;
  /** 검사기 저장소·커밋 (packages/<dir>/SOURCE.json) */
  version: string;
  findings: DesignFinding[];
  summary: { blocked: number; warning: number; info: number };
  /** 자료가 없어 검사기가 돌리지 못한 규칙 (검사기가 낸 그대로) */
  skipped: Array<{ ruleId: string; why: string; where?: string }>;
  /** 달그락 데이터로 검사 입력을 만들지 못한 것 (어댑터가 건너뛴 것과 그 이유) */
  notBuilt: string[];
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
