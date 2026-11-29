import type { LocalProject } from "../project-types";
import { printReport } from "./print";
import { toleranceReport } from "./tolerance";
import type { CheckerReport, DesignChecks, DesignFinding } from "./types";
import { wiringReport, duplicateOfOld } from "./wiring";
import { evaluateRules } from "../parts/rules";

export type { CheckerReport, DesignChecks, DesignFinding } from "./types";

// 달그락 프로젝트 → 검사기 3종 결과. get_project의 designChecks, 도구 응답, 작업대 화면이 모두 이것을 쓴다.
// 순수 함수라 서버와 브라우저 어디서나 돈다.

export function designChecks(project: LocalProject): DesignChecks {
  let wiring: CheckerReport | null = null;
  const bp = project.build?.blueprint;
  if (bp?.components.length && bp.nets.length) {
    const full = wiringReport(bp);
    // 기존 규칙(lib/parts/rules.ts)이 이미 말한 것은 빼고 보여 준다 (회로 검사 목록에 한 번만)
    const old = evaluateRules(bp.components, bp.nets, bp.supplyVoltage);
    const findings = full.findings.filter((f) => !duplicateOfOld(f, old));
    const dropped = full.findings.length - findings.length;
    wiring = { ...full, findings, summary: count(findings), notBuilt: [...full.notBuilt, ...(dropped ? [`기존 회로 규칙과 같은 문제 ${dropped}건은 회로 검사 목록에만 보여요.`] : [])] };
  }
  const print = printReport(project);
  const tolerance = toleranceReport(project);
  const all = [wiring, print, tolerance].flatMap((r) => r?.findings ?? []);
  const total = count(all);
  return { wiring, print, tolerance, ...total };
}

function count(findings: DesignFinding[]) {
  const s = { blocked: 0, warning: 0, info: 0 };
  for (const f of findings) s[f.severity]++;
  return s;
}

const LABEL = { wiring: "배선", print: "3D 프린트", tolerance: "공차" } as const;
const SEV = { blocked: "막힘", warning: "확인 필요", info: "참고" } as const;

/** get_project용으로 줄인 모양 */
export function designChecksBrief(dc: DesignChecks) {
  const brief = (r: CheckerReport | null) => r && {
    checker: r.version, summary: r.summary,
    findings: r.findings.map((f) => ({ ruleId: f.ruleId, severity: f.severity, ...(f.originalSeverity !== f.severity ? { originalSeverity: f.originalSeverity } : {}), assumption: f.assumption, affected: f.affected, message: f.message, fix: f.fix ?? null, evidence: f.evidence, ...(f.where ? { where: f.where } : {}) })),
    skipped: r.skipped, notBuilt: r.notBuilt
  };
  return { blocked: dc.blocked, warning: dc.warning, info: dc.info, wiring: brief(dc.wiring), print: brief(dc.print), tolerance: brief(dc.tolerance) };
}

/**
 * 도구 응답에 붙이는 사람이 읽을 요약과 고치는 방법. info(참고)는 개수만.
 * which: 이 도구와 관계있는 검사기만.
 */
export function designChecksText(dc: DesignChecks, which: Array<keyof typeof LABEL>): string {
  const lines: string[] = [];
  for (const id of which) {
    const r = dc[id];
    if (!r) continue;
    const s = r.summary;
    lines.push(`${LABEL[id]} 검사(${r.version}): 막힘 ${s.blocked} · 확인 필요 ${s.warning} · 참고 ${s.info} · 건너뜀 ${r.skipped.length}`);
    for (const f of r.findings.filter((x) => x.severity !== "info").slice(0, 6)) {
      lines.push(`- [${SEV[f.severity]}${f.assumption ? " · 출처를 확인하지 못한 기준" : ""}] ${f.where ? `${f.where}: ` : ""}${f.message}`);
      if (f.fix) lines.push(`  고치는 방법: ${f.fix}`);
    }
    const more = r.findings.filter((x) => x.severity !== "info").length - 6;
    if (more > 0) lines.push(`- 그 밖에 ${more}건은 get_project의 designChecks에 있어요.`);
  }
  if (!lines.length) return "";
  return `\n\n설계 검사\n${lines.join("\n")}\n건너뛴 검사(자료 없음)와 자세한 근거는 get_project의 designChecks에 있어요.`;
}

/** 저장을 막을 이유 (출처가 있는 규칙의 blocked만). 없으면 빈 배열 */
export function blockingReasons(dc: DesignChecks, which: Array<keyof typeof LABEL>): string[] {
  return which.flatMap((id) => (dc[id]?.findings ?? []).filter((f) => f.severity === "blocked").map((f) => `${LABEL[id]}: ${f.message}${f.fix ? ` 고치는 방법: ${f.fix}` : ""}`));
}
