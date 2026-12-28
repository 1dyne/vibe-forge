import type { PublicUser } from "../users";

// 달그락을 쓰는 세 길 가운데 지금 이 사람의 말에 누가 답하는가.
//
// - helper: 그 사람 컴퓨터의 연결 앱이 켜져 있다 → 연결 앱이 그 사람의 요금제로 답한다(잔액을 쓰지 않는다).
//   그 컴퓨터의 AI 로그인이 끝났거나 사용 한도에 닿으면 연결 앱은 켜져 있어도 답하지 못한다. 그때 서버가 스스로 server로 넘기지는 않는다
//   (돈이 드는 길이라 사람이 눌러야 한다). 사람이 누르면 webFirst가 켜지고, 연결 앱이 켜져 있어도 server다.
// - server: 웹 안의 AI가 켜져 있다 → 서버가 답하고 실제 비용을 잔액에서 뺀다. 새 가입자의 기본 길.
// - own: "내 AI로 쓸게요"를 골랐거나 운영자가 웹 안의 AI를 막았다 → 커넥터(외부 채팅)나 연결 앱을 켜야 답한다.
//
// webAi는 운영자가 정하는 "허용", aiPath는 사람이 고르는 "길"이다. 둘 다 켜져 있어야 server가 된다.
// 여기서 정하는 것은 "말에 답하는 AI"뿐이다. 펌웨어 컴파일·올리기, 그림으로 외형 만들기는 AI 로그인과 상관없으니 연결 앱이 켜져 있는지(helperStatus().online)만 본다.

export type AiPath = "helper" | "server" | "own";

// WEB_AI_ALLOW_ALL=1이면 운영자가 계정마다 켜지 않아도 모든 계정에 허용한다(혼자 시험할 때, 관리자 화면에 들어가기 어려울 때)
export const webAiAllowed = (user: Pick<PublicUser, "webAi">) => user.webAi === true || process.env.WEB_AI_ALLOW_ALL === "1";
type PathUser = Pick<PublicUser, "webAi" | "aiPath" | "webFirst">;
/** 연결 앱이 켜져 있어도 달그락 AI가 답하기로 사람이 골랐는가. 운영자가 막은 계정이면 고른 적이 있어도 아니다 */
export const webFirst = (user: PathUser) => webAiAllowed(user) && user.webFirst === true;
export const prefersWeb = (user: PathUser) => webFirst(user) || (webAiAllowed(user) && user.aiPath !== "own");

/**
 * 사람이 고르는 길. server = 언제나 달그락 AI, web = 내 AI 먼저(꺼지면 달그락 AI), own = 내 AI만,
 * mine = server를 고르기 전으로 돌아가기(web이었으면 web, own이었으면 own).
 */
export type PathChoice = "server" | "web" | "own" | "mine";
export const NEEDS_WEB_AI: PathChoice[] = ["server", "web"];
export function choosePath(record: { aiPath?: "web" | "own"; webFirst?: boolean }, choice: PathChoice): void {
  if (choice === "server") { record.webFirst = true; return; }
  delete record.webFirst;
  if (choice !== "mine") record.aiPath = choice;
}

export function pathFor(user: PathUser, helperOnline: boolean): AiPath {
  if (webFirst(user)) return "server";
  if (helperOnline) return "helper";
  return prefersWeb(user) ? "server" : "own";
}
