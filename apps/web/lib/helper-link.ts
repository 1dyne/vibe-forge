// 달그락 터미널(연결 앱)의 상태 한 가지. 화면의 작은 표시(app/helper-link-chip.tsx)와 서버가 같이 읽는다.
//
// 설치한 뒤에는 사람이 뒤에서 도는 프로그램을 신경 쓰지 않아야 한다. 그래서 화면은 다섯 가지만 말하고,
// 사람이 할 일이 있을 때만 단추 하나를 보인다. 저절로 풀리는 것(다시 연결 중·업데이트 중)에는 단추가 없다.
//
//   connected     연결됨         연결 앱이 방금 인사했다
//   reconnecting  다시 연결 중   인사가 잠깐 끊겼다(잠자기, 인터넷, 서버 재시작). 연결 앱이 스스로 다시 잇는다
//   updating      업데이트 중    연결 앱이 새 버전으로 바꾸고 다시 켜지는 중
//   login         로그인 필요    연결 앱은 켜져 있지만 그 컴퓨터의 AI(Claude Code)에 로그인돼 있지 않다.
//                              연결 앱이 인사로 알렸거나, 답하다가 로그인 때문에 실패했다(readHelperError)
//   off           꺼짐           오래 소식이 없다(컴퓨터가 꺼졌거나 연결 앱을 껐다)
//   none          (표시 없음)    연결 앱을 한 번도 붙인 적이 없다

export type HelperLink = "connected" | "reconnecting" | "updating" | "login" | "off" | "none";
/** 연결 앱이 인사에 싣는 상태(dalgrak-helper의 src/health.mjs) */
export type HelperState = "ok" | "login" | "updating";

/** 소식이 끊긴 뒤 이만큼은 '다시 연결 중'으로 본다. 연결 앱은 30초 안쪽 간격으로 다시 잇는다 */
export const RECONNECT_WINDOW_MS = 5 * 60_000;
/** 새 버전으로 바꾸고 다시 켜지는 데 걸리는 시간의 넉넉한 상한 */
export const UPDATING_WINDOW_MS = 3 * 60_000;
/** 서버가 막 다시 켜져 기억이 없을 때: 로그인 열쇠가 이만큼 안에 쓰였으면 곧 다시 올 것으로 본다(열쇠 사용 기록은 10분마다 적힌다) */
export const GRANT_RECENT_MS = 15 * 60_000;

export function helperLink(input: { online: boolean; state: HelperState | null; seenAt: number | null; linkedAt: string | null; grantUsedAt: string | null; /** 사람이 껐다(연결 앱이 끄면서 알렸다) */ stopped?: boolean; now?: number }): HelperLink {
  const now = input.now ?? Date.now();
  if (input.online) return input.state === "login" ? "login" : "connected";
  if (input.stopped) return "off";
  const quiet = input.seenAt == null ? null : now - input.seenAt;
  if (input.state === "updating" && quiet != null && quiet < UPDATING_WINDOW_MS) return "updating";
  if (quiet != null && quiet < RECONNECT_WINDOW_MS) return "reconnecting";
  if (quiet == null && input.grantUsedAt && now - new Date(input.grantUsedAt).getTime() < GRANT_RECENT_MS) return "reconnecting";
  return input.linkedAt ? "off" : "none";
}

/** 그 컴퓨터의 AI에 로그인이 필요하다는 실패 */
const LOGIN_CODES = new Set(["claude_signed_out", "signed_out"]);
export const isLoginFailure = (code: string): boolean => LOGIN_CODES.has(code);
export const CLAUDE_LOGIN_TEXT = "내 컴퓨터의 Claude 로그인이 끝나서 답을 받지 못했어요. 그 컴퓨터에서 다시 로그인해 주세요.";
const LIMIT = /usage limit|rate.?limit|quota|overloaded|hit your .{0,20}limit|\b(429|529)\b/i;
const LOGIN = /failed to authenticate|claude auth login|claude setup-token|\/login\b|not logged in|please log ?in|login (has )?expired|authentication[_ ]error|oauth token|invalid (api key|authentication credentials)|\b401\b/i;
/**
 * 연결 앱이 올린 실패를 읽는다. 옛 연결 앱(0.6.3)은 로그인 만료의 새 문구를 몰라 claude_failed로 보내고 Claude Code의 영어 글을 그대로 붙인다.
 * 로그인이면 claude_signed_out과 쉬운 말로, 사용 한도·과부하면 claude_usage로 바꾼다. 한도 문구를 먼저 본다(한도는 로그인해도 풀리지 않는다).
 * 그 밖의 실패는 그대로 둔다.
 */
export function readHelperError(code: string, message: string): { code: string; message: string } {
  if (code !== "claude_failed" && code !== "claude_signed_out") return { code, message };
  // 한도가 언제 풀리는지는 Claude Code의 말에만 있으므로 괄호 안의 글은 남긴다
  if (LIMIT.test(message)) return { code: "claude_usage", message: `Claude 구독의 사용 한도에 닿았거나 잠시 붐벼요. 조금 뒤에 다시 보내 주세요.${message.match(/\([^)]*\)?/)?.[0].replace(/^/, " ") ?? ""}` };
  if (code === "claude_signed_out" || LOGIN.test(message)) return { code: "claude_signed_out", message: CLAUDE_LOGIN_TEXT };
  return { code, message };
}

export type LinkView = {
  /** 짧은 이름 */
  label: string;
  /** 색: ok 초록 · wait 회색(돌아가는 중) · act 주황(사람이 할 일이 있다) · off 회색 */
  tone: "ok" | "wait" | "act" | "off";
  /** 사람이 할 한 가지. 없으면 저절로 풀린다 */
  fix: string | null;
  /** 단추. setup = 켜기(app/helper-power.tsx), 켤 수 없는 자리에서는 설치·켜는 법 열기 */
  action: { label: string; do: "setup" } | null;
};

export const LINK_VIEW: Record<HelperLink, LinkView> = {
  connected: { label: "연결됨", tone: "ok", fix: null, action: null },
  reconnecting: { label: "다시 연결 중", tone: "wait", fix: null, action: null },
  updating: { label: "업데이트 중", tone: "wait", fix: null, action: null },
  login: { label: "로그인 필요", tone: "act", fix: "컴퓨터에서 AI에 다시 로그인해 주세요.", action: null },
  off: { label: "꺼짐", tone: "off", fix: null, action: { label: "켜기", do: "setup" } },
  none: { label: "연결 안 함", tone: "off", fix: null, action: { label: "연결", do: "setup" } }
};
