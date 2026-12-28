"use client";
import type { LocalProject } from "../lib/project-types";
import { planCheckOf, type PlanFinding } from "../lib/assembly-plan";
import { assemblyDocSteps } from "../lib/build-guide/computer";
import { openIssue } from "./person-post";

// 조립 가이드 위쪽: 서버가 조립 순서·고정 방법·도구를 검사한 결과를 사람 말로.
// 검사 문장은 달그락에게 하는 말(“prepared로 표시해 주세요”)이라, 사람에게는 할 일로 바꿔 보여 준다.

function plain(f: PlanFinding, name: (id: string) => string): string {
  const at = f.step ? `${f.step}단계: ` : "";
  const [a, b] = f.affected.map(name);
  switch (f.ruleId) {
    case "no-dry-fit": return `${at}${a}을(를) 붙이기 전에, 먼저 자리에 대 보고 위치를 확인하세요. 한 번 붙이면 옮기기 어려워요.`;
    case "screw-unspecified": return `${at}어떤 나사(굵기와 길이, 예: M3×8)를 쓰는지 적혀 있지 않아요. 나사를 사기 전에 달그락에게 물어봐요.`;
    case "consumable-missing": return `${at}테이프나 접착제 같은 소모품이 준비물에 빠져 있어요. 무엇이 필요한지 달그락에게 물어봐요.`;
    case "tool-missing-in-action": return `${at}${/인두/.test(f.message) ? "납땜이 있어서 인두가" : "나사 고정이 있어서 드라이버가"} 필요해요.`;
    case "work-before-place": return `${at}${a}을(를) 자리에 놓기 전에 ${/납땜/.test(f.message) ? "납땜하라고" : "선을 이으라고"} 돼 있어요. 미리 해 둔 것이 아니라면 순서가 맞는지 달그락에게 물어봐요.`;
    case "step-no-actions": return `${at}이 단계는 순서와 고정 방법을 달그락이 따로 확인하지 못했어요. 해 보면서 안내와 다르면 문제로 적어 주세요.`;
    case "housing-join-not-in-steps": return `하우징 계획에는 ${a}을(를) ${b}에 고정하는 일이 있는데, 조립 단계에는 빠져 있어요. 언제 붙이는지 달그락에게 물어봐요.`;
    case "tool-not-owned": return `가지고 있다고 답하지 않은 도구가 있어요: ${f.affected.join(", ")}. 사거나 메이커스페이스에서 빌려야 할 수 있어요.`;
    // 부품 번호(U1, LC1.RED)는 사람에게 보이지 않는다: 이름으로 바꾼다
    default: return f.message.replace(/"?\b([A-Za-z][A-Za-z0-9_]*)(?:\.([A-Za-z0-9_+\-/]+))?"?/g, (all, ref: string, pin?: string) => { const own = name(ref); return own === ref ? all : pin ? `${own}의 ${pin}` : own; }).replace(/\([^)]*set_[a-z_]+[^)]*\)/g, "").replace(/\b(actions|requires|prepared|method|consumables|tools)\b/g, "").trim();
  }
}

/** 리눅스 컴퓨터 조립의 문서: 만들기 탭과 같은 단계를 그대로 보인다. 따로 센 순서를 두면 "7단계"와 "11단계"가 나란히 나온다 */
export function ComputerAssembly({ project }: { project: LocalProject }) {
  const steps = assemblyDocSteps(project) ?? [];
  return <section className="assembly-precheck" aria-label="조립 순서">
    <div className="ac-notes"><b>조립 순서 · {steps.length}단계</b><p>만들기 탭에서 그림을 보며 한 단계씩 따라 해요.</p>
      <ol>{steps.map((s) => <li key={s.id}><b>{s.title}</b><br />{s.action}</li>)}</ol></div>
  </section>;
}

export default function AssemblyCheck({ project }: { project: LocalProject }) {
  const check = planCheckOf(project);
  if (!check) return null;
  const parts = project.assembly?.parts ?? [];
  const regions = project.housing?.regions ?? [];
  const name = (id: string) => parts.find((p) => p.ref === id)?.label ?? regions.find((r) => r.id === id)?.name ?? (id === "base" ? "바닥판" : id);
  const notes = check.findings.filter((f) => f.severity !== "info");
  const { tools, consumables } = check.materials;
  const skippedActions = check.skipped.some((s) => s.includes("actions"));
  const skippedTools = check.skipped.some((s) => s.includes("도구를 아직 확인"));
  return <section className="assembly-precheck" aria-label="조립 전에 볼 것">
    {(tools.length > 0 || consumables.length > 0) && <div className="ac-materials"><b>준비물</b>
      {tools.length > 0 && <p><span>도구</span>{tools.map((t) => <em key={t}>{t}</em>)}</p>}
      {consumables.length > 0 && <p><span>소모품</span>{consumables.map((c) => <em key={c}>{c}</em>)}</p>}
    </div>}
    {notes.length > 0 && <div className="ac-notes"><b>시작하기 전에 확인할 것 {notes.length}개</b><ul>{notes.map((f, i) => <li key={i} className={`ac-${f.severity}`}>{plain(f, name)}</li>)}</ul></div>}
    {notes.length === 0 && !skippedActions && <p className="ac-ok">달그락이 순서·고정 방법·도구를 하우징 계획과 맞춰 봤어요. 걸리는 것이 없어요.</p>}
    {skippedActions && <p className="ac-skip">이 조립 가이드는 아직 순서와 고정 방법을 달그락이 따로 검사하지 못했어요. 해 보면서 안내와 다른 점(고정 방법, 순서, 필요한 도구)이 있으면 문제로 적어 주세요.</p>}
    {skippedTools && !skippedActions && <p className="ac-skip">가진 도구를 아직 알려 주지 않아서, 준비물이 갖춰졌는지는 맞춰 보지 못했어요. 제작 프로필에서 도구를 고르면 맞춰 봐요.</p>}
    <button type="button" className="vf-link" onClick={() => openIssue({ step: null })}>조립하다 안내와 달랐나요? 문제 적기</button>
  </section>;
}
