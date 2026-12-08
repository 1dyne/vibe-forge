import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { Persona, RubricCriterion, Scenario } from "./types";

export const LAB_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const REPO_ROOT = path.resolve(LAB_ROOT, "../..");

const num = (name: string, fallback: number) => {
  const raw = process.env[name];
  if (raw === undefined || raw === "") return fallback;
  const value = Number(raw);
  if (!Number.isFinite(value) || value < 0) throw new Error(`${name}는 0 이상의 숫자여야 해요.`);
  return value;
};

export type LabConfig = ReturnType<typeof loadConfig>;

export function loadConfig(env: NodeJS.ProcessEnv = process.env) {
  const baseUrl = (env.LAB_BASE_URL || "http://localhost:3210").replace(/\/+$/, "");
  return {
    baseUrl,
    /** 로컬 서버의 운영자 비밀번호. 시험 계정을 만들 때만 써요 */
    appPassword: env.LAB_APP_PASSWORD || "",
    ai: (env.LAB_AI === "mock" ? "mock" : "real") as "real" | "mock",
    claudeBin: env.LAB_CLAUDE_BIN || "claude",
    /** 비우면 claude CLI의 기본 모델. 실제로 쓰인 모델 이름은 기록에 남아요 */
    chiefModel: env.LAB_CHIEF_MODEL || "",
    simModel: env.LAB_SIM_MODEL || "sonnet",
    judgeModel: env.LAB_JUDGE_MODEL || "sonnet",
    criticModel: env.LAB_CRITIC_MODEL || "sonnet",
    /** 커넥터 쪽 대장에게 웹 검색·링크 읽기를 줄지 (claude.ai 채팅에는 웹 검색이 있어요) */
    chiefWeb: env.LAB_CHIEF_WEB !== "off",
    outDir: path.resolve(env.LAB_OUT || path.join(LAB_ROOT, "out")),
    maxRuns: num("LAB_MAX_RUNS", 4),
    maxTurns: num("LAB_MAX_TURNS", 8),
    /** 대장 + 실험실이 쓴 토큰의 합(입력·출력·캐시 읽기·캐시 쓰기)이 이 값을 넘으면 새 턴을 시작하지 않아요. 0 = 상한 없음 */
    maxTotalTokens: num("LAB_MAX_TOTAL_TOKENS", 20_000_000),
    concurrency: Math.max(1, num("LAB_CONCURRENCY", 1)),
    turnTimeoutMs: num("LAB_TURN_TIMEOUT_S", 600) * 1000,
    /** 연결 앱 쪽: 계정 목록 파일(JSON 배열: [{ "name": "...", "link": "https://…/u#토큰" }] 또는 { "cookie": "dalgeurak_session 값" }) */
    helperAccountsFile: env.LAB_HELPER_ACCOUNTS_FILE || "",
    /** 연결 앱 쪽: bin/claude-usage-shim.mjs가 쓰는 사용량 기록 파일(계정마다 다르게 두려면 계정 목록의 usageLog) */
    helperUsageLog: env.LAB_HELPER_USAGE_LOG || "",
    allowRemote: env.LAB_ALLOW_REMOTE === "yes",
    skipCritic: env.LAB_SKIP_CRITIC === "yes",
    reportEmbedShots: num("LAB_REPORT_EMBED_SHOTS", 60)
  };
}

export const isLocal = (baseUrl: string) => ["localhost", "127.0.0.1", "[::1]"].includes(new URL(baseUrl).hostname);

/** 운영 서버(dalgrak.app)로는 어떤 경우에도 가지 않아요. 로컬이 아닌 주소는 연결 앱 쪽에서 LAB_ALLOW_REMOTE=yes일 때만 받아요 */
export function assertTarget(config: LabConfig, armPath: "connector" | "helper") {
  const host = new URL(config.baseUrl).hostname.toLowerCase();
  if (host === "dalgrak.app" || host.endsWith(".dalgrak.app")) throw new Error("운영 서버(dalgrak.app)에는 시험 프로젝트를 만들지 않아요. 로컬이나 시험용 서버 주소를 LAB_BASE_URL에 넣어 주세요.");
  if (isLocal(config.baseUrl)) return;
  if (armPath === "connector") throw new Error("커넥터 쪽은 로컬 서버에서만 돌려요(시험 계정을 운영자 비밀번호로 만들기 때문이에요).");
  if (!config.allowRemote) throw new Error("로컬이 아닌 주소예요. 시험용 서버가 맞으면 LAB_ALLOW_REMOTE=yes를 함께 넣어 주세요.");
}

const read = <T>(file: string): T => JSON.parse(readFileSync(path.join(LAB_ROOT, "data", file), "utf8")) as T;

export function loadData() {
  const s = read<{ categories: Record<string, string>; scenarios: Scenario[] }>("scenarios.json");
  const p = read<{ common: string[]; personas: Persona[] }>("personas.json");
  const r = read<{ scale: string; criteria: RubricCriterion[] }>("rubric.json");
  return { categories: s.categories, scenarios: s.scenarios, personaCommon: p.common, personas: p.personas, rubric: r.criteria, rubricScale: r.scale };
}
