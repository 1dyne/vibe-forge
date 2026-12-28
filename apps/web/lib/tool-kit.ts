import type { LocalProject } from "./project-types";
import type { PublicUser } from "./users";

// 달그락 도구를 여러 파일로 나눠 쓰기 위한 공용 판. mcp-tools.ts가 너무 커져서,
// 새 도구 묶음은 lib/tools/ 아래 파일에 두고 여기 것만 가져다 쓴다(mcp-tools를 직접
// import하면 서로 물려서 순서 문제가 난다). mcp-tools.ts가 시작할 때 kit을 채운다.
export type ToolContext = {
  user: PublicUser; dashboardUrl: string;
  /** 웹 안의 AI가 부른 것이면 "web". 없으면 커넥터·연결 앱(사용자의 AI) */
  path?: "web";
  /** 연결 앱이 알린, 이 도구를 부른 턴(일의 id). 여러 턴이 함께 돌 때 누구의 호출인지 가른다. lib/helper-relay.ts turnOf */
  jobId?: string | null;
  /** 웹 안의 AI 턴이 열린 프로젝트. 있으면 그 턴은 이 프로젝트에만 쓴다(다른 프로젝트의 쓰기 도구는 거절). 프로젝트 없이 시작한 턴은 null */
  turnProjectId?: string | null;
  /** 웹 안의 AI 턴에서만 있다: 조수를 보내 사전 조사를 하고 그 비용을 이 턴에 더한다. lib/web-ai/research.ts */
  /** 사람이 이번 턴에서 사전 조사를 하기로 했다(화면의 '조사하기' 단추). 없으면 사용자 몫의 조사는 먼저 묻고 보낸다 */
  researchConsent?: boolean;
  research?: (ask: import("./web-ai/research").ResearchAsk) => Promise<import("./web-ai/research").ResearchOutcome>;
};
export type ToolResult = { text: string; data?: unknown };
export type ToolDefinition = { name: string; title: string; description: string; inputSchema: Record<string, unknown>; annotations?: Record<string, boolean>; /** 이 도구를 볼 수 있는 길. web: 웹 안의 AI만 / own: 커넥터·연결 앱만. 없으면 세 길 모두 */ only?: "web" | "own"; run: (input: unknown, context: ToolContext) => Promise<ToolResult> };

/** 사용자(모델)에게 그대로 보여줄 거절. 이유와 고칠 방법을 한국어 존댓말로 적는다 */
export class ToolError extends Error {}

/** 모든 도구 inputSchema의 projectId 속성 */
export const projectIdSchema = { type: "string", description: "프로젝트 ID (list_projects 또는 create_project 결과)" };

export const kit: {
  /** 내 프로젝트인지 확인하고 읽는다. 아니면 ToolError */
  ownedProject: (id: string, context: ToolContext) => Promise<LocalProject>;
  /** 저장 뒤의 표준 응답: 메시지 + 다음 할 일 + 작업대 요약 + 프로젝트 요약 데이터 */
  stored: (project: LocalProject, context: ToolContext, message: string) => ToolResult;
} = {
  ownedProject: () => { throw new Error("tool kit is not ready"); },
  stored: () => { throw new Error("tool kit is not ready"); }
};
