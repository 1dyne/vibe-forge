import type { CheckerId, CheckerReport, DesignFinding, Severity } from "./types";

// 심각도를 달그락 기준으로 옮기는 곳은 여기 한 곳뿐이다 (tests/checkers-severity.test.ts가 고정한다).
//
// 규칙: 검사기 규칙 가운데 출처를 확인하지 못한 기준(RuleInfo.assumption === true)에서 나온 blocked는
// 달그락에서 warning("확인 필요")으로 낮춘다. 가정한 숫자 때문에 설계 저장이 거절되면 안 된다.
// 출처가 있는 규칙의 blocked만 저장·승인을 막는다. 검사기 RULES에 없는 ruleId도 출처를 모르는 것으로 본다.

type RuleLike = { id: string; source: string | null; assumption: boolean };
type ResultLike = { findings: Array<{ ruleId: string; severity: Severity; affected: string[]; message: string; evidence: string; fix?: string }>; skipped: Array<{ ruleId: string; why: string; needs?: string[] }> };

export function adoptFinding(checker: CheckerId, rules: RuleLike[], f: ResultLike["findings"][number], where?: string): DesignFinding {
  const rule = rules.find((r) => r.id === f.ruleId);
  const assumption = rule ? rule.assumption : true;
  const severity: Severity = assumption && f.severity === "blocked" ? "warning" : f.severity;
  const out: DesignFinding = { checker, ruleId: f.ruleId, severity, originalSeverity: f.severity, assumption, source: rule?.source ?? null, affected: f.affected, message: f.message, evidence: f.evidence };
  if (f.fix) out.fix = f.fix;
  if (where) out.where = where;
  return out;
}

const ORDER: Record<Severity, number> = { blocked: 0, warning: 1, info: 2 };

/** 여러 검사기 결과(입력이 여럿일 수 있다)를 하나의 보고로 묶는다 */
export function report(checker: CheckerId, version: string, rules: RuleLike[], results: Array<{ result: ResultLike; where?: string }>, notBuilt: string[] = []): CheckerReport {
  const findings: DesignFinding[] = [];
  const skipped: CheckerReport["skipped"] = [];
  for (const { result, where } of results) {
    for (const f of result.findings) findings.push(adoptFinding(checker, rules, f, where));
    for (const s of result.skipped) if (!skipped.some((x) => x.ruleId === s.ruleId && x.why === s.why)) skipped.push({ ruleId: s.ruleId, why: s.why, ...(s.needs?.length ? { needs: [...s.needs] } : {}), ...(where ? { where } : {}) });
  }
  findings.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  const summary = { blocked: 0, warning: 0, info: 0 };
  for (const f of findings) summary[f.severity]++;
  return { checker, version, findings, summary, skipped, notBuilt };
}

export const isBlocking = (f: DesignFinding) => f.severity === "blocked";
