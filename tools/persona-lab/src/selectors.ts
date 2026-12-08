// 화면을 찾는 이름을 이 파일 한 곳에만 둔다. 화면을 다시 디자인하면 여기만 고치면 된다.
// 클래스 이름 대신 역할(role)과 보이는 이름(label)을 쓴다. 기준: 2026-12-08의 apps/web/app.
// page의 타입은 Playwright의 Page지만, 이 폴더는 Playwright 타입에 기대지 않으려고 any로 받는다.

/* eslint-disable @typescript-eslint/no-explicit-any */
type Page = any;

export const SEL = {
  /** 말을 적는 칸. 프로젝트가 없으면 "아이디어 입력", 있으면 "채팅 메시지" */
  chatBox: (page: Page) => page.getByRole("textbox", { name: /채팅 메시지|아이디어 입력/ }),
  sendButton: (page: Page) => page.getByRole("button", { name: "메시지 보내기" }),
  /** 답을 만드는 동안 입력칸에 뜨는 흐린 글 */
  busyPlaceholder: /답하는 중/,
  /** 대화 줄 묶음과 그 안의 말 하나 */
  chatLog: (page: Page) => page.getByRole("log", { name: "프로젝트 대화" }),
  messages: (page: Page) => page.getByRole("log", { name: "프로젝트 대화" }).getByRole("article"),
  /** 말 머리에 붙는 이름·시각 줄(답의 글만 남기려고 떼어 낸다) */
  messageMetaLine: /^(나|대장|[가-힣 ]{0,12}달그락|[가-힣 ]{0,12}달그락의 전달|Evaluator|(오전|오후)\s?\d{1,2}:\d{2}|\d{1,2}:\d{2})$/,
  /** 전송 실패·오류 알림 */
  alerts: (page: Page) => page.getByRole("alert").filter({ hasText: /\S/ }),
  /** 화면이 다 떴는지 보는 자리: 대화 칸이나 대화 영역 */
  ready: (page: Page) => page.getByRole("textbox", { name: /채팅 메시지|아이디어 입력/ }).or(page.getByRole("region", { name: "대화" })),
  /** 사람만 누르는 단추 */
  press: {
    build_start: (page: Page) => page.getByRole("button", { name: "빌드 시작" }),
    approve_circuit: (page: Page) => page.getByRole("button", { name: /회로 방향 승인/ }),
    approve_mockup: (page: Page) => page.getByRole("button", { name: /3D 방향 승인/ }),
    enter_workshop: (page: Page) => page.getByRole("button", { name: /대장간 입장/ })
  },
  /** 대화 머리의 단추들 */
  openDesignDoc: (page: Page) => page.getByRole("button", { name: /^설계 정리/ }),
  openFiles: (page: Page) => page.getByRole("button", { name: /^파일/ }),
  openWorkbench: (page: Page) => page.getByRole("button", { name: /^작업대/ }),
  /** 옆 판(작업대·파일·설계 정리가 뜨는 자리)과 그 안의 탭 */
  sidePanel: (page: Page) => page.getByRole("complementary", { name: /작업대|파일/ }),
  /** 옆 판 안에서 파일을 여는 단추. 작업대의 파일 목록 줄(이름 끝에 md 같은 꼬리)과 파일 판의 '보기' 단추. 좁은 화면에서 설계 정리가 생기면 머리의 파일 단추가 숨는다 */
  fileItems: (page: Page) => {
    const panel = page.getByRole("complementary", { name: /작업대|파일/ });
    return panel.getByRole("listitem").getByRole("button").filter({ hasText: /(md|json|svg|csv|txt|ino|cpp|h|stl|3mf|html)\s*$/ }).or(panel.getByRole("button", { name: "보기", exact: true }));
  },
  noFilesYet: (page: Page) => page.getByText("아직 만들어진 파일이 없어요"),
  workbenchTabs: (page: Page) => page.getByRole("tablist", { name: "작업물 파일" }).getByRole("tab"),
  /** 작업대의 '지금 할 일' 카드와 대화 안의 다음 단계 카드(둘 다 단추나 제목으로 찾는다) */
  nextStepHeading: (page: Page) => page.getByRole("heading", { name: "지금 할 일" }),
  closePanel: (page: Page) => page.getByRole("button", { name: "닫기" }),
  /** 좁은 화면의 프로젝트 목록 열기 단추 */
  navToggle: (page: Page) => page.getByRole("button", { name: /프로젝트 목록 열기/ })
};

/** 처음 온 사람에게 뜨는 화면 둘러보기를 건너뛰는 값(localStorage). 화면이 바뀌면 이 열쇠도 바뀔 수 있다 */
export const SKIP_TOUR = { key: "forge-workspace-v1", value: JSON.stringify({ tutorialSeen: true, projectsOpen: true }) };

export const projectUrl = (baseUrl: string, projectId: string | null) => (projectId ? `${baseUrl}/?p=${projectId}` : `${baseUrl}/`);
