import type { LocalProject } from "../project-types";
import { breadCapacity, breadFit } from "../build-guide/breadboard";
import { bodyFindings, shapeFindings } from "./body";
import { printReport } from "./print";
import { toleranceReport } from "./tolerance";
import type { CheckerReport, DesignChecks, DesignFinding } from "./types";
import { BREAD_FIT_FIX, wiringReport, duplicateOfOld } from "./wiring";
import { evaluateRules } from "../parts/rules";
import { humanize, namesFor, needGroups, uncheckedCount } from "./plain";
import { mergeSpots } from "./merge";

export type { CheckerReport, DesignChecks, DesignFinding } from "./types";

// 달그락 프로젝트 → 검사기 3종 결과. get_project의 designChecks, 도구 응답, 작업대 화면이 모두 이것을 쓴다.
// 순수 함수라 서버와 브라우저 어디서나 돈다.

export function designChecks(project: LocalProject): DesignChecks {
  let wiring: CheckerReport | null = null;
  const bp = project.build?.blueprint;
  if (bp?.components.length && bp.nets.length) {
    const labels = Object.fromEntries((project.productForm?.internals ?? []).map((i) => [i.ref, i.label]));
    const full = wiringReport(bp, { kind: (["usb", "battery", "adapter"] as const).find((k) => k === project.power?.source.kind), maxCurrentMa: project.power?.source.maxCurrentMa }, labels);
    // 기존 규칙(lib/parts/rules.ts)이 이미 말한 것은 빼고 보여 준다 (회로 검사 목록에 한 번만)
    const old = evaluateRules(bp.components, bp.nets, bp.supplyVoltage);
    const findings = full.findings.filter((f) => !duplicateOfOld(f, old));
    const dropped = full.findings.length - findings.length;
    wiring = { ...full, findings, summary: count(findings), notBuilt: [...full.notBuilt, ...(dropped ? [`같은 문제를 기존 회로 검사가 이미 말한 ${dropped}건은 위의 회로 검사 목록에만 보여요.`] : [])] };
  }
  // 레일 없는 빵판에 선이 너무 많이 모이는가 (자리 계산은 만들기 안내와 같은 것을 쓴다)
  const bread = wiring ? breadCapacity(project) : null;
  if (wiring && bread) { const findings = [...wiring.findings, { checker: "wiring" as const, ruleId: "breadboard-no-rails", severity: "warning" as const, originalSeverity: "warning" as const, assumption: false, source: "구멍 다섯 개가 한 줄로 이어진 브레드보드의 구조", affected: [], message: bread.message, evidence: bread.evidence, fix: "레일이 있는 400구멍 브레드보드나 전원 분배 블록(나사 단자)으로 바꿔요." }]; wiring = { ...wiring, findings, summary: count(findings) }; }
  // 고른 보드가 고른 빵판에 꽂히는가, 빵판의 수가 살 것과 같은가
  const fit = wiring ? breadFit(project) : null;
  if (wiring && fit) { const findings = [...wiring.findings, { checker: "wiring" as const, ruleId: "breadboard-board-fit", severity: "warning" as const, originalSeverity: "warning" as const, assumption: false, source: "브레드보드의 구멍 간격(2.54mm)과 보드 카드의 핀 자리", affected: [], message: fit.message, evidence: fit.evidence, fix: BREAD_FIT_FIX }]; wiring = { ...wiring, findings, summary: count(findings) }; }
  const names = namesFor(project);
  const plain = (r: CheckerReport | null): CheckerReport | null => {
    if (!r) return r;
    // part-data-unknown(참고)은 문제가 아니라 "자료가 없어 보지 못한 것"이라 '확인하지 못한 것' 쪽으로 옮긴다
    const unknownParts = r.findings.filter((f) => f.ruleId === "part-data-unknown");
    const findings = r.findings.filter((f) => f.ruleId !== "part-data-unknown").map((f) => ({ ...f, ...humanize(f, names) }));
    const needs = [...needGroups(r), ...unknownParts.map((f) => ({ key: "partdata", ask: "부품의 각 핀이 무슨 일을 하는지(부품 카드)", rules: [f.ruleId], line: humanize(f, names).text }))];
    return { ...r, findings, summary: count(findings), needs, unchecked: uncheckedCount(r) + unknownParts.length };
  };
  wiring = plain(wiring);
  const print = plain(printReport(project));
  // 조립하는 몸체: 부품이 들어가는지, 계획의 구멍이 파일에 있는지
  const shaped = shapeFindings(project), measured = project.bodyDesign ? { ...(toleranceReport(project) ?? { checker: "tolerance" as const, version: "body", findings: [], summary: count([]), skipped: [], notBuilt: [] }) } : toleranceReport(project);
  const seats = measured && project.bodyDesign ? { ...measured, notBuilt: [...measured.notBuilt, ...project.bodyDesign.result.unchecked.map((u) => `직접 만든 모양에서 재지 않은 것: ${u}`)] } : measured, body = seats ? [...shaped, ...(project.housing && project.productForm ? bodyFindings(project) : [])] : [];
  const tolerance = plain(seats && body.length ? { ...seats, findings: [...seats.findings.filter((f) => f.severity === "blocked"), ...body, ...seats.findings.filter((f) => f.severity !== "blocked")], summary: count([...seats.findings, ...body]) } : seats);
  const all = [wiring, print, tolerance].flatMap((r) => r?.findings ?? []);
  const total = count(all);
  return { wiring, print, tolerance, ...total };
}

function count(findings: DesignFinding[]) {
  const s = { blocked: 0, warning: 0, info: 0 };
  for (const f of findings) s[f.severity]++;
  return s;
}

const LABEL = { wiring: "배선", print: "3D 프린트", tolerance: "끼움·공차" } as const;
/** 사람 말로 된 심각도 */
export const SEV_PLAIN = { blocked: "고쳐야 저장돼요", warning: "한 번 봐 주세요", info: "알아 두면 좋아요" } as const;

/** 화면·도구 응답 맨 위 요약 한 줄 */
export function summaryLine(dc: DesignChecks, which: Array<keyof typeof LABEL>): string {
  const rs = which.map((id) => dc[id]).filter((r): r is CheckerReport => !!r);
  const n = (sev: "blocked" | "warning") => rs.reduce((a, r) => a + r.summary[sev], 0);
  const unchecked = rs.reduce((a, r) => a + (r.unchecked ?? 0), 0);
  return `${SEV_PLAIN.blocked} ${n("blocked")} · ${SEV_PLAIN.warning} ${n("warning")} · 확인하지 못했어요 ${unchecked}`;
}

/** get_project용. 규칙 id·원래 문구·근거는 달그락(에이전트)이 쓰도록 남기고, 사람에게 보일 text를 함께 준다 */
export function designChecksBrief(dc: DesignChecks) {
  const brief = (r: CheckerReport | null) => r && {
    checker: r.version, summary: r.summary, unchecked: r.unchecked ?? 0,
    findings: r.findings.map((f) => ({ ruleId: f.ruleId, severity: f.severity, ...(f.originalSeverity !== f.severity ? { originalSeverity: f.originalSeverity } : {}), assumption: f.assumption, affected: f.affected, text: f.text ?? f.message, fix: f.fixText ?? f.fix ?? null, message: f.message, evidence: f.evidence, ...(f.where ? { where: f.where } : {}) })),
    askUser: (r.needs ?? []).filter((x) => x.key !== "other").map((x) => ({ ask: x.ask, unlocks: x.rules })),
    skipped: r.skipped, notBuilt: r.notBuilt
  };
  return { summary: summaryLine(dc, ["wiring", "print", "tolerance"]), blocked: dc.blocked, warning: dc.warning, info: dc.info, wiring: brief(dc.wiring), print: brief(dc.print), tolerance: brief(dc.tolerance) };
}

/**
 * 도구 응답에 붙이는 사람이 읽을 요약과 고치는 방법. 규칙 id는 넣지 않는다(data의 designChecks에 있다).
 * which: 이 도구와 관계있는 검사기만.
 */
export function designChecksText(dc: DesignChecks, which: Array<keyof typeof LABEL>): string {
  const rs = which.map((id) => dc[id]).filter((r): r is CheckerReport => !!r);
  if (!rs.length) return "";
  const lines = [`설계 검사 (${rs.map((r) => LABEL[r.checker]).join("·")}): ${summaryLine(dc, which)}`];
  // 같은 자리에 대한 결과는 한 묶음으로, 고치는 방법은 순서 있는 한 목록으로 (merge.ts)
  const { spots, rest } = mergeSpots(rs.flatMap((r) => r.findings));
  for (const spot of spots) {
    lines.push(`- [${SEV_PLAIN[spot.severity]}${spot.assumption ? " · 출처를 확인하지 못한 기준 포함" : ""}] ${spot.title}: ${spot.problems.join(" ")}`);
    if (spot.steps.length) lines.push(`  이렇게 고쳐요: ${spot.steps.map((t, i) => `${i + 1}) ${t}`).join(" ")}`);
  }
  const shown = rest.filter((x) => x.severity !== "info");
  for (const f of shown.slice(0, 5)) {
    lines.push(`- [${SEV_PLAIN[f.severity]}${f.assumption ? " · 출처를 확인하지 못한 기준" : ""}] ${f.text ?? f.message}`);
    if (f.fixText ?? f.fix) lines.push(`  이렇게 고쳐요: ${f.fixText ?? f.fix}`);
  }
  if (shown.length > 5) lines.push(`- 그 밖에 ${shown.length - 5}건은 get_project의 designChecks에 있어요.`);
  const asks = rs.flatMap((r) => (r.needs ?? []).filter((x) => x.key !== "other").map((x) => x.line));
  if (asks.length) lines.push(`사용자에게 물어 채우면 더 확인할 수 있어요:\n${[...new Set(asks)].map((a) => `- ${a}`).join("\n")}`);
  return `\n\n${lines.join("\n")}`;
}

/** 저장을 막을 이유 (출처가 있는 규칙의 blocked만). 없으면 빈 배열 */
export function blockingReasons(dc: DesignChecks, which: Array<keyof typeof LABEL>): string[] {
  return which.flatMap((id) => (dc[id]?.findings ?? []).filter((f) => f.severity === "blocked").map((f) => `${LABEL[id]}: ${f.text ?? f.message}${f.fixText ?? f.fix ? ` 이렇게 고쳐요: ${f.fixText ?? f.fix}` : ""}`));
}
