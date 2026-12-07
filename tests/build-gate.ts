import { NextRequest } from "next/server";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { userSessionValue } from "../apps/web/lib/session";

// 테스트에서 "사람이 빌드 시작을 눌렀다"를 재현한다. 화면의 단추(workflow 경로의 build_start, 조립 설명서 받기)와 같은 함수를 부른다.
const ORIGIN = "http://localhost:3000";
const headers = (token: string) => ({ "content-type": "application/json", origin: ORIGIN, cookie: "dalgeurak_session=" + userSessionValue(token) });

/** 화면의 '빌드 시작' 단추를 누른다(사람의 로그인으로 workflow 경로를 부른다). token은 createUser가 준 링크 토큰 */
export async function pressBuildStart(token: string, projectId: string): Promise<{ status: number; body: Record<string, any> }> {
  const res = await workflowPost(new NextRequest(`${ORIGIN}/api/projects/${projectId}/workflow`, { method: "POST", headers: headers(token), body: JSON.stringify({ action: "build_start" }) }), { params: Promise.resolve({ id: projectId }) });
  return { status: res.status, body: await res.json() };
}

/** 테스트용 아이디어 분석 한 벌 (합 100). 필요한 곳만 덮어쓴다 */
export const sampleAnalysis = (over: Record<string, unknown> = {}) => ({
  areas: [
    { area: "ee", percent: 30, items: [{ name: "보드와 센서 배선", desc: "보드에 센서를 잇고 전원을 줘요", flames: 2, kind: "circuit" }] },
    { area: "me", percent: 20, items: [{ name: "몸체", desc: "부품을 담는 몸체를 만들어요", flames: 2, kind: "structure" }] },
    { area: "sw", percent: 40, items: [{ name: "펌웨어", desc: "센서 값을 읽어 보내요", flames: 3, kind: "firmware", whyHard: "처음이면 올리는 과정이 낯설어요", easierIf: "공개된 예제 코드를 가져오면 쉬워져요" }] },
    { area: "id", percent: 10, items: [{ name: "모양", desc: "쓰기 편한 모양을 정해요", flames: 1, kind: "form" }] }
  ],
  chief: { flames: 3, comment: "센서와 펌웨어가 큰 덩어리예요. 하나씩 붙여 가면 돼요.", easierIf: ["공개된 예제 코드를 가져오면 펌웨어가 쉬워져요"] },
  ...over
});

/** 테스트용 급 안내 + 분석 한 벌. set_project_scope의 scope로 그대로 넣을 수 있다 */
export const sampleScope = (over: Record<string, unknown> = {}) => ({
  motion: "none", brain: "onboard", why: "움직이는 곳이 없고 작은 보드가 혼자 일해요.",
  estimate: { minKRW: 20000, maxKRW: 50000, weeks: "1~2주", difficulty: 3, basis: "assumed" },
  nextTier: { needs: ["작은 모터와 모터용 전원"], addedKRW: 10000 },
  blocks: [
    { key: "brain", need: "센서 값을 읽고 판단한다", options: [{ name: "작은 개발 보드", costKRW: 8000, difficulty: 2, good: "값이 싸요", tradeoff: "무선이 없어요" }], recommended: 0, why: "처음 쓰기 쉬워요" },
    { key: "power", need: "전원을 준다", options: [{ name: "USB 전원", costKRW: 0, difficulty: 1, good: "충전이 필요 없어요", tradeoff: "선이 있어요" }], recommended: 0, why: "가장 단순해요" }
  ],
  analysis: sampleAnalysis(),
  ...over
});

/**
 * 분석과 상관없는 테스트에서 문을 연다: 달그락이 분석을 저장하고(set_project_scope), 사람이 '빌드 시작'을 누른다.
 * call은 그 테스트가 도구를 부르는 방법(이름, 인자)이다.
 */
export async function analyzeAndStart(token: string, projectId: string, call: (name: string, args: Record<string, unknown>) => Promise<any>) {
  const saved = await call("set_project_scope", { projectId, scope: sampleScope() });
  if (saved?.isError) throw new Error(`set_project_scope: ${saved.content?.[0]?.text}`);
  const pressed = await pressBuildStart(token, projectId);
  if (pressed.status !== 200) throw new Error(`build_start: ${pressed.body.error}`);
}
