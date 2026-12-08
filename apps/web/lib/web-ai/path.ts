import type { PublicUser } from "../users";

// 달그락을 쓰는 세 길 가운데 지금 이 사람의 말에 누가 답하는가.
//
// - helper: 그 사람 컴퓨터의 연결 앱이 켜져 있다 → 연결 앱이 그 사람의 요금제로 답한다(잔액을 쓰지 않는다).
// - server: 웹 안의 AI가 켜져 있다 → 서버가 답하고 실제 비용을 잔액에서 뺀다. 새 가입자의 기본 길.
// - own: "내 AI로 쓸게요"를 골랐거나 운영자가 웹 안의 AI를 막았다 → 커넥터(외부 채팅)나 연결 앱을 켜야 답한다.
//
// webAi는 운영자가 정하는 "허용", aiPath는 사람이 고르는 "길"이다. 둘 다 켜져 있어야 server가 된다.

export type AiPath = "helper" | "server" | "own";

// WEB_AI_ALLOW_ALL=1이면 운영자가 계정마다 켜지 않아도 모든 계정에 허용한다(혼자 시험할 때, 관리자 화면에 들어가기 어려울 때)
export const webAiAllowed = (user: Pick<PublicUser, "webAi">) => user.webAi === true || process.env.WEB_AI_ALLOW_ALL === "1";
export const prefersWeb = (user: Pick<PublicUser, "webAi" | "aiPath">) => webAiAllowed(user) && user.aiPath !== "own";

export function pathFor(user: Pick<PublicUser, "webAi" | "aiPath">, helperOnline: boolean): AiPath {
  if (helperOnline) return "helper";
  return prefersWeb(user) ? "server" : "own";
}
