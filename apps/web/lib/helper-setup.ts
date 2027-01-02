// 연결 앱 설치 마법사(app/setup-wizard.tsx)의 규칙. 화면과 서버, 테스트가 같이 읽는다.
//
// 알파 테스트에서 가장 많이 막힌 곳이 "터미널을 열고 한 줄을 붙여넣기"였다. 윈도우에서는 파일 하나를 받아
// 두 번 누르면 되게 한다. 맥은 서명하지 않은 파일을 운영체제가 막아서(설정 앱까지 들어가 풀어야 한다) 아직
// 터미널이 더 짧은 길이다. 맥용 파일(setupCommandZip)도 내주지만 도움말 안의 두 번째 길로만 둔다.
// 애플 서명(Developer ID)이 생기면 맥도 파일이 첫 길이 된다.
//
// 설치가 끝나면 연결 앱은 창 없이 뒤에서 켜진다. 꺼져 있으면 화면의 '켜기'(app/helper-power.tsx)로 다시 켠다.
// 컴퓨터를 켤 때 함께 켜기는 설치하면 켜진다(0.8.2). 공용 컴퓨터라면 마법사의 끝이나 설정에서 끈다.
// 그래서 마법사의 끝은 "창을 닫지 마세요"가 아니라 "이제 잊어도 돼요"다.

export type SetupOs = "windows" | "mac";
/** 브라우저가 알린 이름(navigator.platform, User-Agent)으로 가른다. 모르면 윈도우로 본다 */
export const setupOs = (agent: string): SetupOs => (/Mac|iPhone|iPad/i.test(agent) ? "mac" : "windows");
export const handheldAgent = (agent: string): boolean => /Android|iPhone|iPad|iPod/i.test(agent);

/** 로그인 없이 열리는 설치 안내(app/download). 문구는 마법사와 같은 것을 여기서 읽는다 */
export const DOWNLOAD_PATH = "/download";
export const SETUP_ABOUT = "내 ChatGPT·Claude 요금제로 달그락과 대화하게 해 주는 작은 프로그램이에요. 처음 한 번만 하면 돼요.";

/** 한 줄 설치: Node.js와 git이 없어도 필요한 것을 받아 켜고, 바탕화면에 바로가기를 만든다 (dalgrak-helper의 install/) */
export const HELPER_INSTALL: Record<SetupOs, string> = {
  mac: "curl -fsSL https://raw.githubusercontent.com/1dyne/dalgrak-helper/main/install/install.sh | bash",
  windows: 'powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/1dyne/dalgrak-helper/main/install/install.ps1 | iex"'
};

/** 깔려 있는 연결 앱을 켜는 주소. 설치할 때 등록된다. 여는 것 말고는 아무 뜻도 싣지 않는다(연결 앱도 읽지 않는다) */
export const HELPER_URL = "dalgrak://start";
/** 켜기를 누르고 이만큼 소식이 없으면 바로가기와 설치를 알려 준다 */
export const START_HINT_MS = 12_000;
/** 화면에서 켤 수 있는 연결 앱인가 (주소를 등록하는 0.7.0부터). 버전을 모르면 한번 해 본다 */
export const canStartFromWeb = (version: string | null | undefined): boolean => { const m = /^(\d+)\.(\d+)\./.exec(version ?? ""); return !m || Number(m[1]) > 0 || Number(m[2]) >= 7; };

export const SETUP_FILE_NAME = "dalgrak-setup.bat";
export const SETUP_FILE_URL = "/api/helper/setup-file";

/**
 * 윈도우 설치 파일. 하는 일은 한 줄 설치와 똑같다(그 줄을 대신 쳐 줄 뿐이다).
 * 안의 글은 영어와 숫자만 쓴다: 명령 프롬프트는 켜질 때의 글자 방식으로 파일을 읽어서 한글을 잘못 끊을 수 있다.
 * 한글 안내는 설치 스크립트가 한다.
 */
export const setupBat = (): string => [
  "@echo off",
  "title Dalgrak",
  "chcp 65001 >nul",
  // 잘되면 0, 안 되면 1로 끝나게 한다(dalgrak-helper의 install/install.ps1). 잘되면 창이 저절로 닫힌다
  "set DALGRAK_SETUP=1",
  HELPER_INSTALL.windows,
  "if not errorlevel 1 exit /b 0",
  "echo.",
  "echo Setup did not finish. Check your internet connection and open this file again.",
  "echo Press any key to close this window.",
  "pause >nul",
  ""
].join("\r\n");

export const SETUP_MAC_NAME = "dalgrak-setup.command";
export const SETUP_MAC_ZIP = "dalgrak-setup.zip";
/** 맥 설치 파일(ZIP)을 받는 주소. 만드는 곳은 lib/helper-setup-file.ts (서버에서만 쓴다) */
export const SETUP_MAC_URL = "/api/helper/setup-file?os=mac";

/** 마법사의 자리. get 받기 · run 열기 · login 달그락 로그인 · ai 쓸 AI 고르고 로그인(app/ai-picker.tsx) · done 끝 */
export type SetupStep = "get" | "run" | "login" | "ai" | "done";
export const SETUP_STEPS: SetupStep[] = ["get", "run", "login", "ai", "done"];
/** 사람이 거치는 네 자리와 그 짧은 이름. 마법사와 설치 안내 화면이 같은 차례를 보인다 */
export const SETUP_ORDER = ["get", "run", "login", "ai"] as const;
export const SETUP_NAMES: Record<(typeof SETUP_ORDER)[number], string> = { get: "받기", run: "열기", login: "허용", ai: "AI" };
export const SETUP_TITLES: Record<SetupOs, Record<SetupStep, string>> = {
  windows: { get: "설치 파일 받기", run: "파일 열기", login: "연결 허용", ai: "AI 고르기", done: "준비 끝" },
  mac: { get: "설치 줄 복사", run: "터미널에 붙여넣기", login: "연결 허용", ai: "AI 고르기", done: "준비 끝" }
};

/**
 * 서버가 본 것으로 지금 자리를 정한다. 사람이 누르지 않아도 앞으로 가고, 뒤로는 가지 않는다.
 * - 연결 앱이 AI마다의 상태(ais)를 알린다(0.9.0부터) → 쓸 AI를 고르는 자리. 끝은 사람이 고른다
 * - 옛 연결 앱이 켜졌고 AI에도 로그인돼 있다(link가 connected) → 끝
 * - 연결 앱은 켜졌는데 AI 로그인이 남았다(link가 login) → AI 로그인
 * - 마법사를 연 뒤에 연결 앱이 달그락에 로그인했다(linkedAt이 바뀌었다) → 남은 것은 AI 로그인
 * link를 알리지 않는 옛 서버 응답은 online만 본다.
 * replacing: 켜져 있는 옛 연결 앱을 새것으로 바꾸는 중이면 그 버전. 그 버전이 보이는 동안은 아직 바뀌지 않은 것이다.
 */
export function advance(step: SetupStep, seen: { online: boolean; linkedAt: string | null; link?: string | null; version?: string | null; ais?: AiStates | null }, linkedBefore: string | null, replacing: string | null = null): SetupStep {
  if (replacing && (!seen.online || seen.version === replacing)) return step;
  if (seen.online && seen.ais) return step === "done" ? "done" : "ai";
  if (seen.link === "login") return "ai";
  if (seen.online) return "done";
  if (seen.linkedAt && seen.linkedAt !== linkedBefore && SETUP_STEPS.indexOf(step) < SETUP_STEPS.indexOf("ai")) return "ai";
  return step;
}

// ── 설치한 뒤에 들어오는 길 ─────────────────────────────────────────────────
// /?setup=ai    연결 앱이 달그락에 로그인한 뒤의 단추. 마법사를 남은 자리에서 바로 연다
// /?setup=auto  "설치했어요, 달그락 열기". 남은 일이 있을 때만 마법사를 연다. 다 됐으면 그냥 대장간이다
// /?setup=1     마법사를 처음(받기)부터 연다
// 로그인하지 않았으면 proxy.ts가 로그인으로 보내고, 로그인하면 같은 주소로 돌아온다.
export const SETUP_RESUME_PATH = "/?setup=auto";
/** 로그인하고 돌아올 주소. 밖에서 온 글자를 그대로 싣지 않는다 */
export const setupLogin = (value: string): string => `/login?next=${encodeURIComponent(`/?setup=${/^[a-z0-9]{1,12}$/.test(value) ? value : "1"}`)}`;
export type SetupSeen = { online: boolean; linkedAt: string | null; link?: string | null; version?: string | null; ais?: AiStates | null };
/** 이미 설치한 사람의 마법사가 열릴 자리. 달그락에 로그인한 적이 없으면 '허용', 있으면 'AI 고르기' */
export const resumeAt = (seen: SetupSeen): SetupStep => (seen.online || seen.linkedAt ? advance("ai", seen, seen.linkedAt) : "login");
/**
 * 남은 일이 있는가. null은 아직 모른다(붙인 적은 있는데 지금 소식이 없다: 막 켜지는 중이거나 꺼져 있다).
 * 연결된 AI가 하나라도 있으면 끝난 것이다.
 */
export function setupLeft(seen: SetupSeen): boolean | null {
  if (seen.online && seen.ais) return seen.ais.chatgpt !== "ok" && seen.ais.claude !== "ok";
  if (seen.link === "login") return true;
  if (seen.online) return false;
  return seen.linkedAt ? null : true;
}

// ── 쓸 AI 고르기 ─────────────────────────────────────────────────────────────
export type AiKey = "chatgpt" | "claude";
/** 그 컴퓨터의 AI마다의 상태. 연결 앱이 인사로 알린다(dalgrak-helper의 src/health.mjs·ai-login.mjs). missing = Claude Code가 없다(고르면 받는다) */
export type AiStates = { chatgpt: "ok" | "login"; claude: "ok" | "login" | "missing" | "installing" | "failed" };
export const AI_CHOICES: Array<{ key: AiKey; name: string; plan: string }> = [
  { key: "chatgpt", name: "ChatGPT", plan: "유료 요금제 (Plus·Pro 등)" },
  { key: "claude", name: "Claude", plan: "유료 요금제 (Pro·Max 등)" }
];
export const SETUP_NEEDS = AI_CHOICES.map((c) => `${c.name} ${c.plan}`).join(" 또는 ");
/** 고른 것 가운데 지금 로그인할 것. 없으면 null */
export const nextAi = (picked: AiKey[], ais: AiStates, skipped: AiKey[] = []): AiKey | null => picked.find((key) => ais[key] !== "ok" && !skipped.includes(key)) ?? null;

/** 한 자리에서 이만큼 멈춰 있으면 막힌 것으로 보고 도움말을 먼저 펼친다. 내려받기가 1~2분 걸리는 run은 더 기다린다 */
export const STUCK_MS: Record<SetupStep, number> = { get: 60_000, run: 150_000, login: 120_000, ai: 120_000, done: Infinity };
