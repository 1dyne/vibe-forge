import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { closeBrowser } from "./browser";
import { assertTarget, loadConfig, loadData, type LabConfig } from "./config";
import { createAccount, health, helperAccounts, operatorLogin, type Account } from "./dalgrak";
import { writeReport } from "./report";
import { readRecord, runId, runOne, type Budget, type RunSpec } from "./run";
import type { ArmPath, Persona, Scenario } from "./types";

// 묶음 실행: 시나리오 × 인물 × 길(× 반복)을 표로 만들어 돌린다.
// 이미 끝난 실행은 건너뛴다(이어 하기). 상한 셋: 실행 수, 실행당 말 수, 전체 토큰.
//
//   npx tsx tools/persona-lab/src/batch.ts --scenarios c01-temp-display,c07-robot-arm-cheap --personas p-beginner-phone --paths connector
//   npx tsx tools/persona-lab/src/batch.ts --scenarios all --personas all --paths connector,helper --max-runs 120 --concurrency 3

export type Args = { scenarios: string; personas: string; paths: string; reps: number; force: boolean; reportOnly: boolean; dryRun: boolean; maxRuns?: number; maxTurns?: number; maxTokens?: number; concurrency?: number };

export function parseArgs(argv: string[]): Args {
  const args: Args = { scenarios: "all", personas: "all", paths: "connector", reps: 1, force: false, reportOnly: false, dryRun: false };
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]; const value = () => { const v = argv[++i]; if (v === undefined) throw new Error(`${key}에 값이 없어요.`); return v; };
    const count = () => { const v = Number(value()); if (!Number.isFinite(v) || v < 0) throw new Error(`${key}는 0 이상의 숫자여야 해요.`); return v; };
    if (key === "--scenarios") args.scenarios = value();
    else if (key === "--personas") args.personas = value();
    else if (key === "--paths") args.paths = value();
    else if (key === "--reps") args.reps = Math.max(1, count());
    else if (key === "--max-runs") args.maxRuns = count();
    else if (key === "--max-turns") args.maxTurns = count();
    else if (key === "--max-tokens") args.maxTokens = count();
    else if (key === "--concurrency") args.concurrency = Math.max(1, count());
    else if (key === "--force") args.force = true;
    else if (key === "--report-only") args.reportOnly = true;
    else if (key === "--dry-run") args.dryRun = true;
    else throw new Error(`모르는 옵션이에요: ${key}`);
  }
  return args;
}

/** "all" | "cat:c01,c05" | "id,id" | "each:2"(범주마다 앞에서 2개) */
export function pickScenarios(all: Scenario[], selector: string): Scenario[] {
  if (selector === "all") return all;
  const each = selector.match(/^each:(\d+)$/);
  if (each) { const seen = new Map<string, number>(); return all.filter((s) => { const k = seen.get(s.category) ?? 0; seen.set(s.category, k + 1); return k < Number(each[1]); }); }
  if (selector.startsWith("cat:")) { const cats = selector.slice(4).split(","); return all.filter((s) => cats.includes(s.category)); }
  const ids = selector.split(",").map((s) => s.trim()).filter(Boolean);
  const missing = ids.filter((id) => !all.some((s) => s.id === id));
  if (missing.length) throw new Error(`없는 시나리오예요: ${missing.join(", ")}`);
  return ids.map((id) => all.find((s) => s.id === id)!);
}
export function pickPersonas(all: Persona[], selector: string): Persona[] {
  if (selector === "all") return all;
  const ids = selector.split(",").map((s) => s.trim()).filter(Boolean);
  const missing = ids.filter((id) => !all.some((p) => p.id === id));
  if (missing.length) throw new Error(`없는 인물이에요: ${missing.join(", ")}`);
  return ids.map((id) => all.find((p) => p.id === id)!);
}

/** 실행 표. 같은 시나리오·인물의 두 길이 붙어 있도록 길을 가장 안쪽에 둔다 */
export function matrix(scenarios: Scenario[], personas: Persona[], paths: ArmPath[], reps: number): RunSpec[] {
  const out: RunSpec[] = [];
  for (const scenario of scenarios) for (const persona of personas) for (let rep = 1; rep <= reps; rep++) for (const p of paths) out.push({ scenario, persona, path: p, rep });
  return out;
}

/** 이어 하기: 끝난 실행(done, 상한으로 멈춘 것 포함)은 빼고, 오류로 끝난 것과 아직 안 한 것만 남긴 뒤 실행 수 상한에서 자른다 */
export function plan(specs: RunSpec[], isDone: (spec: RunSpec) => boolean, maxRuns: number, force: boolean): { todo: RunSpec[]; skipped: number; cut: number } {
  const pending = force ? specs : specs.filter((spec) => !isDone(spec));
  const todo = pending.slice(0, maxRuns);
  return { todo, skipped: specs.length - pending.length, cut: pending.length - todo.length };
}

async function pool<T>(items: T[], size: number, work: (item: T) => Promise<void>) {
  let next = 0;
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, async () => { while (next < items.length) { const item = items[next++]; await work(item); } }));
}

export async function main(argv = process.argv.slice(2)) {
  const args = parseArgs(argv);
  const base = loadConfig();
  const config: LabConfig = { ...base, maxRuns: args.maxRuns ?? base.maxRuns, maxTurns: args.maxTurns ?? base.maxTurns, maxTotalTokens: args.maxTokens ?? base.maxTotalTokens, concurrency: args.concurrency ?? base.concurrency };
  mkdirSync(config.outDir, { recursive: true });
  if (args.reportOnly) { const r = writeReport(config); console.log(`보고서: ${r.file} (실행 ${r.runs}개)`); return; }

  const data = loadData();
  const paths = args.paths.split(",").map((p) => p.trim()).filter(Boolean) as ArmPath[];
  if (paths.some((p) => p !== "connector" && p !== "helper")) throw new Error("--paths 는 connector, helper 가운데서 골라 주세요.");
  for (const p of paths) assertTarget(config, p);
  const specs = matrix(pickScenarios(data.scenarios, args.scenarios), pickPersonas(data.personas, args.personas), paths, args.reps);
  const { todo, skipped, cut } = plan(specs, (spec) => { const r = readRecord(config, spec); return !!r && r.status !== "error" && r.ai === config.ai; }, config.maxRuns, args.force);
  console.log(`표 ${specs.length}개 · 이미 끝남 ${skipped}개 · 이번에 돌릴 것 ${todo.length}개 · 상한 때문에 다음으로 미룬 것 ${cut}개`);
  console.log(`상한: 실행 ${config.maxRuns}개 · 실행당 말 ${config.maxTurns}번 · 전체 토큰 ${config.maxTotalTokens || "없음"} · 동시에 ${config.concurrency}개 · AI ${config.ai === "mock" ? "가짜(유료 호출 없음)" : "실제"}`);
  if (args.dryRun) { for (const spec of todo) console.log(` - ${runId(spec)}`); return; }
  if (!todo.length) { const r = writeReport(config); console.log(`돌릴 것이 없어요. 보고서: ${r.file}`); return; }

  const up = await health(config.baseUrl);
  if (!up.ok) throw new Error(`${config.baseUrl} 에서 달그락 서버가 답하지 않아요. README의 '서버 띄우기'를 봐 주세요.`);
  const budget: Budget = { used: 0, cap: config.maxTotalTokens };
  const log = (line: string) => console.log(`[${new Date().toISOString().slice(11, 19)}] ${line}`);

  // 계정: 커넥터 쪽은 실행마다 새 시험 계정(로컬), 연결 앱 쪽은 받은 계정을 하나씩 돌려 쓴다(계정 하나에 연결 앱 하나)
  const needsOperator = todo.some((s) => s.path === "connector") || (todo.some((s) => s.path === "helper") && !config.helperAccountsFile);
  const operatorCookie = needsOperator ? await operatorLogin(config) : "";
  const helperPool: Account[] = helperAccounts(config);
  const waiting: Array<(account: Account) => void> = [];
  const takeHelper = () => (helperPool.length ? Promise.resolve(helperPool.shift()!) : new Promise<Account>((resolve) => waiting.push(resolve)));
  const giveHelper = (account: Account) => { const next = waiting.shift(); if (next) next(account); else helperPool.push(account); };
  const helperShared = config.helperAccountsFile !== "";
  if (todo.some((s) => s.path === "helper") && !helperShared && config.ai !== "mock") throw new Error("연결 앱 쪽을 실제로 돌리려면 LAB_HELPER_ACCOUNTS_FILE에 연결 앱이 붙어 있는 계정 목록을 넣어 주세요(README).");

  const state = { startedAt: new Date().toISOString(), finished: [] as Array<{ id: string; status: string; chiefTokens: number | null }>, tokensUsed: 0 };
  const save = () => writeFileSync(path.join(config.outDir, "batch.json"), JSON.stringify({ ...state, tokensUsed: budget.used, config: { maxRuns: config.maxRuns, maxTurns: config.maxTurns, maxTotalTokens: config.maxTotalTokens, concurrency: config.concurrency, ai: config.ai, baseUrl: config.baseUrl } }, null, 1));
  let stopAll = false;
  await pool(todo, config.concurrency, async (spec) => {
    if (stopAll) return;
    if (budget.cap && budget.used >= budget.cap) { stopAll = true; log(`전체 토큰 상한(${budget.cap})에 닿아 남은 실행을 시작하지 않아요.`); return; }
    let account: Account; let shared = false;
    try {
      if (spec.path === "helper" && helperShared) { account = await takeHelper(); shared = true; }
      // 가짜 AI로 연결 앱 쪽 화면 흐름만 볼 때는 웹 안의 AI(연습 모드)가 답하도록 켠 로컬 계정을 쓴다
      else account = await createAccount(config, operatorCookie, `실험실 ${runId(spec)}`.slice(0, 60), spec.path === "helper");
    } catch (error) { log(`${runId(spec)} · 계정을 준비하지 못했어요: ${error instanceof Error ? error.message : error}`); return; }
    try {
      const record = await runOne(spec, { config, common: data.personaCommon, rubric: data.rubric, rubricScale: data.rubricScale, budget, account, log });
      state.finished.push({ id: record.id, status: record.status, chiefTokens: record.tokens.chief?.total ?? null });
      log(`${record.id} · ${record.status} · 말 ${record.turns.length}번 · 대장 토큰 ${record.tokens.chief ? record.tokens.chief.total : "측정 못 함"} · ${record.stopReason.slice(0, 80)}`);
    } catch (error) { log(`${runId(spec)} · 실패: ${error instanceof Error ? error.message : error}`); state.finished.push({ id: runId(spec), status: "crashed", chiefTokens: null }); }
    finally { if (shared) giveHelper(account); save(); }
  });
  await closeBrowser();
  save();
  const report = writeReport(config);
  console.log(`끝났어요. 이번에 돈 실행 ${state.finished.length}개 · 쓴 토큰 ${budget.used.toLocaleString("ko-KR")} · 보고서: ${report.file}`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(new URL(import.meta.url).pathname)) {
  main().catch((error) => { console.error(error instanceof Error ? error.message : error); process.exitCode = 1; });
}
