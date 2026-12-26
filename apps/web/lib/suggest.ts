import { checklistMissing } from "./checklist";
import type { LocalProject } from "./project-types";
import { openTasks } from "./project-types";
import { workflowFor } from "./workflow";
import { stageCardFor } from "./project-kind";
import { gateState, ideaBuildingDone } from "./analysis";

/**
 * '내 조립 설명서 받기' 카드를 보일 때. 아이디어 정리가 끝난 뒤(분석이 있고 사람이 설계 받기를 누른 뒤)에만 권한다.
 * 전에는 프로젝트가 생기자마자 떴다(설계가 하나도 없으면 무조건 보였다). 분석을 보고 고칠 틈도 없이 다음 일을 권한 셈이라 바꿨다.
 * 그 뒤로도 형태·설계도·회로가 아직 없고, 사람이 "하나씩 정하며 만들게요"(startMode step)를 고르지 않았을 때만 보인다.
 */
export const wantsInstruction = (project: LocalProject | null) => !!project && ideaBuildingDone(project) && project.startMode !== "step" && !project.productForm && !project.build && !project.buildPlan && stageCardFor(project).kind !== "software";

/** 아직 아이디어를 정리하는 중인가(분석 전이거나, 분석을 보고 설계 받기를 누르기 전). 이때는 체크리스트·조립 설명서를 권하지 않는다 */
export const ideaBuilding = (project: LocalProject | null) => { if (!project) return false; const gate = gateState(project); return gate === "need_analysis" || gate === "need_person"; };

// 입력창에 흐리게 띄울 "다음에 할 법한 말". 비개발자는 무엇을 물어야 하는지부터 막힌다.
// Tab을 누르면 채워지고(눌러서 채워지지는 않는다), 쓰기 시작하면 사라진다. 지금 단계에서 실제로 다음 차례인 것만 고른다.
export function suggestNext(project: LocalProject | null): string | null {
  if (!project) return null;
  const workflow = workflowFor(project);
  switch (workflow.phase) {
    case "brainstorm": {
      // 아이디어를 정리하는 중에는 그 단계에 맞는 말만 권한다(체크리스트·형태·조립 설명서는 설계 받기 뒤의 일이다).
      const gate = gateState(project);
      // 아이디어를 이야기하는 중에는 아무 말도 권하지 않는다. 대장과 나누는 이야기에 정해진 다음 말은 없고, 흐린 문장이 오히려 생각을 끊는다.
      if (gate === "need_analysis" || gate === "need_person") return null;
      // 화면 안에서 도는 것(앱·게임)이나 아직 종류를 모르는 것에는 하드웨어 순서를 권하지 않는다.
      const card = stageCardFor(project);
      if (card.kind === "software" || card.kind === "unknown") return card.nextSentence;
      if (checklistMissing(workflow.profile).required.length) return "체크리스트부터 같이 채워 주세요";
      if (!project.productForm) return "완성품이 어떤 모양일지 같이 정해요";
      if (!project.buildPlan) return "전체 설계도를 만들어 주세요";
      return "1단계 회로를 제안해 주세요";
    }
    case "circuit": return "이 회로를 쉬운 말로 설명해 주세요";
    case "mockup": return "3D에서 무엇을 확인하면 되나요?";
    case "handoff": return project.assembly ? "누구와 같이 만들지 팀을 정해 주세요" : "조립 가이드를 만들어 주세요";
    case "workshop": return openTasks(project.tasks).length ? "지금 할 일을 하나씩 알려 주세요" : "다음 단계로 넘어가요";
    default: return null;
  }
}
