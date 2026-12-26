import { bodyProblems } from "../housing-body";
import type { LocalProject } from "../project-types";
import type { DesignFinding } from "./types";

// 조립하는 몸체(여러 부위와 서보): 부품이 제 부위에 여유를 두고 들어가는가, 계획이 말하는 두 쪽·나사 구멍·선 구멍을 파일에 낼 수 있는가.
// 형태나 하우징을 저장할 때 대장에게 돌아가 만들기 전에 고치게 한다. 저장을 막지는 않는다.

export function bodyFindings(project: LocalProject): DesignFinding[] {
  return bodyProblems(project).map((p): DesignFinding => ({
    checker: "tolerance", ruleId: p.code, severity: "warning", originalSeverity: "warning", assumption: false,
    source: "완성품 형태의 부품 자리와 하우징 계획, 달그락이 내는 출력 파일의 구멍", affected: p.refs, message: p.text, evidence: `parts=${p.refs.join(",")}`, fix: p.fix
  }));
}
