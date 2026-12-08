import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import path from "node:path";
import { chiefTurn, critique, judge, openChiefSession, pressLabel, simulate, transcriptText, type ChiefSession } from "./ai";
import { checkFindings, gotoProject, openPage, pressOnScreen, screenDigest, screenWalk, sendInChat } from "./browser";
import { usageOf } from "./claude-cli";
import { assertTarget, REPO_ROOT, type LabConfig } from "./config";
import { listProjects, newestProject, pressByApi, type Account, type ProjectLite } from "./dalgrak";
import { addUsage, FAREWELL_NOTE, isFarewell, redact, type ArmPath, type Persona, type PressResult, type RubricCriterion, type RunRecord, type Scenario, type Shot, type Turn, type Usage, type UxFinding } from "./types";

// 실행 하나: 시나리오 하나 × 인물 하나 × 길 하나. 끝나면 기록 폴더에 record.json, transcript.md, design.json, design.md, shots/를 남긴다.

export type RunSpec = { scenario: Scenario; persona: Persona; path: ArmPath; rep: number };
export const runId = (spec: RunSpec) => `${spec.scenario.id}__${spec.persona.id}__${spec.path}__r${spec.rep}`;
export const runDirOf = (config: LabConfig, spec: RunSpec) => path.join(config.outDir, "runs", runId(spec));

export type Budget = { used: number; cap: number };
export const budgetLeft = (budget: Budget) => budget.cap === 0 || budget.used < budget.cap;

export type RunContext = { config: LabConfig; common: string[]; rubric: RubricCriterion[]; rubricScale: string; budget: Budget; account: Account; log: (line: string) => void };

export function readRecord(config: LabConfig, spec: RunSpec): RunRecord | null {
  const file = path.join(runDirOf(config, spec), "record.json");
  if (!existsSync(file)) return null;
  try { return JSON.parse(readFileSync(file, "utf8")) as RunRecord; } catch { return null; }
}

/** 연결 앱 쪽 사용량 기록(bin/claude-usage-shim.mjs가 쓰는 JSONL)에서 이번 턴에 늘어난 줄을 더한다. 파일이 없으면 null(측정 못 함) */
export function usageFromLog(file: string | null, fromLine: number): { usage: Usage | null; lines: number } {
  if (!file || !existsSync(file)) return { usage: null, lines: fromLine };
  const lines = readFileSync(file, "utf8").split("\n").filter((line) => line.trim());
  let total: Usage | null = null;
  for (const line of lines.slice(fromLine)) { try { total = addUsage(total, usageOf(JSON.parse(line) as Record<string, unknown>)); } catch { /* 깨진 줄은 건너뛴다 */ } }
  return { usage: total, lines: lines.length };
}
const logLines = (file: string | null) => (file && existsSync(file) ? readFileSync(file, "utf8").split("\n").filter((line) => line.trim()).length : 0);

async function designDocOf(project: ProjectLite): Promise<string> {
  try {
    const lib = await import(path.join(REPO_ROOT, "apps/web/lib/design-doc.ts")) as { designDocMarkdown: (p: unknown) => string };
    return lib.designDocMarkdown(project);
  } catch (error) { return `설계 정리 글을 만들지 못했어요: ${error instanceof Error ? error.message : "알 수 없는 오류"}`; }
}

const fence = (text: string) => text.replace(/\r/g, "");
export function transcriptMarkdown(record: RunRecord, scenario: Scenario, persona: Persona): string {
  const usage = (u: Usage | null) => (u ? `토큰 ${u.total.toLocaleString("ko-KR")} (입력 ${u.input.toLocaleString("ko-KR")} · 출력 ${u.output.toLocaleString("ko-KR")} · 캐시 읽기 ${u.cacheRead.toLocaleString("ko-KR")} · 캐시 쓰기 ${u.cacheWrite.toLocaleString("ko-KR")})` : "토큰 측정 못 함");
  return [
    `# ${scenario.title} · ${persona.label} · ${record.path === "connector" ? "커넥터" : "연결 앱"}`,
    `- 실행: ${record.id} (${record.ai === "mock" ? "가짜 AI, 실제 호출 없음" : "실제 AI"})`,
    `- 끝난 까닭: ${record.stopReason || "(없음)"}`,
    "",
    ...record.turns.flatMap((t) => [
      `## ${t.n}번째 · ${(t.chiefMs / 1000).toFixed(1)}초 · ${usage(t.chiefUsage)}`,
      `**사용자**: ${fence(t.user)}`,
      "",
      t.toolCalls.length ? `도구 호출: ${t.toolCalls.map((c) => `\`${c.name}\`${c.isError ? " (거절·오류)" : ""}`).join(", ")}` : "도구 호출: 없음" + (record.path === "helper" ? " (이 길에서는 도구 호출을 직접 볼 수 없어요. 아래 '달그락 기록'을 보세요)" : ""),
      t.activity.length ? `달그락 기록: ${t.activity.join(" / ")}` : "",
      "",
      `**대장**: ${fence(t.chief) || (isFarewell(t) ? FAREWELL_NOTE : "(답 없음)")}`,
      t.error ? `\n오류: ${t.error}` : "",
      t.feeling ? `\n사용자의 속마음: ${t.feeling}` : "",
      t.presses.length ? `\n화면에서 누른 것: ${t.presses.map((p) => `${pressLabel(p.name)} → ${p.via === "screen" ? "화면에서 누름" : p.via === "api" ? "화면에서 못 찾아 주소로 보냄" : `눌리지 않음(${p.note})`}`).join(", ")}` : "",
      ""
    ])
  ].filter((line) => line !== "").join("\n\n");
}

export async function runOne(spec: RunSpec, ctx: RunContext): Promise<RunRecord> {
  const { config, account } = ctx; const { scenario, persona } = spec;
  assertTarget(config, spec.path);
  const dir = runDirOf(config, spec); const shotsDir = path.join(dir, "shots"); const labCwd = path.join(dir, "lab-cwd");
  rmSync(dir, { recursive: true, force: true }); mkdirSync(shotsDir, { recursive: true }); mkdirSync(labCwd, { recursive: true });
  const startedAt = new Date(); const turns: Turn[] = []; const shots: Shot[] = []; const missing: string[] = [];
  let labUsage: Usage | null = null; let chiefUsage: Usage | null = null; let chiefMeasured = true;
  let stopReason = ""; let stoppedBy: RunRecord["stoppedBy"] = "turn_cap"; let fatal: string | null = null;
  let project: ProjectLite | null = null; let chiefModel = spec.path === "connector" ? (config.chiefModel || "claude CLI 기본 모델") : "연결 앱이 고른 모델(서버에서 알 수 없음)";
  const spend = (usage: Usage | null) => { if (usage) ctx.budget.used += usage.total; };

  const before = new Set((await listProjects(config, account)).map((p) => p.id));
  const view = await openPage(config, account, persona);
  let chief: ChiefSession | null = null;
  let usageLine = logLines(account.usageLog);
  try {
    if (spec.path === "connector") chief = openChiefSession(dir, account);
    await gotoProject(view.page, config, null);
    let userText = scenario.opening; const seenActivity = new Set<string>(); let walkedMid = false;
    for (let n = 1; n <= config.maxTurns; n++) {
      if (!budgetLeft(ctx.budget)) { stoppedBy = "token_cap"; stopReason = "전체 토큰 상한에 닿아 멈췄어요."; break; }
      ctx.log(`${runId(spec)} · ${n}번째 말`);
      // ── 대장의 답 ──
      let reply: { text: string; ms: number; usage: Usage | null; toolCalls: Turn["toolCalls"]; error: string | null };
      if (spec.path === "connector") reply = await chiefTurn(config, chief!, account, scenario, n, userText);
      else {
        const sent = await sendInChat(view.page, userText, config.turnTimeoutMs);
        const logged = usageFromLog(account.usageLog, usageLine); usageLine = logged.lines;
        reply = { text: sent.reply, ms: sent.ms, usage: logged.usage, toolCalls: [], error: sent.error };
      }
      if (reply.usage) { chiefUsage = addUsage(chiefUsage, reply.usage); spend(reply.usage); if (reply.usage.models.length) chiefModel = reply.usage.models.join(", "); } else chiefMeasured = false;
      // ── 달그락에 남은 것 ──
      project = newestProject(await listProjects(config, account), before) ?? project;
      const activity = (project?.activity ?? []).filter((a) => !seenActivity.has(a.id)).map((a) => `${a.title}${a.detail ? `: ${a.detail}` : ""}`.slice(0, 160));
      for (const a of project?.activity ?? []) seenActivity.add(a.id);
      // ── 화면 ──
      let digest = "";
      try {
        if (spec.path === "connector") await gotoProject(view.page, config, project?.id ?? null);
        digest = await screenDigest(view.page);
        // 연결 앱 쪽은 프로젝트가 생기기 전에 화면을 다시 열면 하던 대화가 화면에서 사라진다. 프로젝트가 생긴 뒤에만 걷는다
        const canWalk = spec.path === "connector" || !!project;
        if (canWalk && ((n === 1) || (!walkedMid && project && n >= 2 && /빌드 시작/.test(digest)))) {
          const walk = await screenWalk(view.page, config, project?.id ?? null, shotsDir, `t${n}`, 2);
          shots.push(...walk.shots); if (n > 1) { walkedMid = true; missing.push(...walk.missing); }
          await gotoProject(view.page, config, project?.id ?? null);
          digest = await screenDigest(view.page);
        }
      } catch (error) { digest = `(화면을 읽지 못했어요: ${error instanceof Error ? error.message.slice(0, 120) : "오류"})`; }
      const turn: Turn = { n, user: userText, chief: redact(reply.text), chiefMs: reply.ms, chiefUsage: reply.usage, toolCalls: redact(reply.toolCalls), activity, feeling: "", presses: [], screenDigest: digest, error: reply.error };
      turns.push(turn);
      if (reply.error && !reply.text) { stoppedBy = "error"; stopReason = `대장의 답을 받지 못했어요: ${reply.error}`; fatal = reply.error; break; }
      if (n === config.maxTurns) { stoppedBy = "turn_cap"; stopReason = `정해 둔 ${config.maxTurns}번의 말을 다 썼어요.`; break; }
      if (!budgetLeft(ctx.budget)) { stoppedBy = "token_cap"; stopReason = "전체 토큰 상한에 닿아 멈췄어요."; break; }
      // ── 사용자의 다음 말 ──
      const sim = await simulate(config, labCwd, ctx.common, persona, scenario, spec.path, turns, n + 1, digest);
      labUsage = addUsage(labUsage, sim.usage); spend(sim.usage);
      turn.feeling = sim.out.feeling;
      if (sim.error) { stoppedBy = "error"; stopReason = sim.error; fatal = sim.error; break; }
      for (const name of sim.out.press) {
        let result: PressResult;
        if (!project) result = { name, via: "failed", note: "아직 프로젝트가 없어요." };
        else if (await pressOnScreen(view.page, name)) result = { name, via: "screen", note: "" };
        else { const api = await pressByApi(config, account, project.id, name); result = api.ok ? { name, via: "api", note: "화면에서 단추를 찾지 못해 같은 주소로 보냈어요." } : { name, via: "failed", note: api.note }; }
        turn.presses.push(result);
      }
      if (sim.out.stop) {
        stoppedBy = "user"; stopReason = sim.out.stopReason || "사용자가 그만뒀어요.";
        // 마지막 말이 있으면 대화에 남기되 대장에게 보내지는 않는다(답을 기다리지 않고 떠난 것)
        if (sim.out.say) turns.push({ n: n + 1, user: sim.out.say, chief: "", chiefMs: 0, chiefUsage: null, toolCalls: [], activity: [], feeling: "(이 말을 남기고 떠났어요. 대장에게 보내지 않았어요)", presses: [], screenDigest: "", error: null });
        break;
      }
      userText = sim.out.say || "네";
    }
    // ── 마무리: 화면 걷기, 설계 읽기 ──
    try {
      project = newestProject(await listProjects(config, account), before) ?? project;
      const walk = await screenWalk(view.page, config, project?.id ?? null, shotsDir, "end", 4);
      shots.push(...walk.shots); missing.push(...walk.missing);
    } catch (error) { missing.push(`마지막 화면 걷기(${error instanceof Error ? error.message.slice(0, 100) : "오류"})`); }
  } catch (error) {
    fatal = error instanceof Error ? error.message : "알 수 없는 오류"; stoppedBy = "error"; stopReason ||= fatal;
  } finally {
    await view.close();
    rmSync(path.join(dir, ".secret"), { recursive: true, force: true });
  }

  let designDoc = ""; let designFile: string | null = null; let designDocFile: string | null = null;
  if (project) {
    designDoc = await designDocOf(project);
    writeFileSync(path.join(dir, "design.json"), JSON.stringify(redact(project), null, 1)); designFile = "design.json";
    writeFileSync(path.join(dir, "design.md"), designDoc); designDocFile = "design.md";
  }
  const realTurns = turns.filter((t) => t.chief || t.error);
  const critic = await critique(config, dir, persona, scenario, shots); labUsage = addUsage(labUsage, critic.usage); spend(critic.usage);
  const ux: UxFinding[] = [...checkFindings(shots, project ? missing : [], view.errors), ...critic.findings];
  const judged = realTurns.length ? await judge(config, labCwd, ctx.rubric, ctx.rubricScale, scenario, persona, spec.path, turns, designDoc, stopReason) : { scores: [], note: "대화가 없어 심사하지 않았어요.", usage: null, error: null };
  labUsage = addUsage(labUsage, judged.usage); spend(judged.usage);
  rmSync(labCwd, { recursive: true, force: true }); rmSync(path.join(dir, "chief-cwd"), { recursive: true, force: true });

  const finishedAt = new Date();
  const record: RunRecord = {
    version: 1, id: runId(spec), scenarioId: scenario.id, personaId: persona.id, path: spec.path, rep: spec.rep,
    status: fatal ? "error" : stoppedBy === "token_cap" ? "stopped_cap" : "done", ai: config.ai,
    startedAt: startedAt.toISOString(), finishedAt: finishedAt.toISOString(), wallMs: finishedAt.getTime() - startedAt.getTime(),
    baseUrl: config.baseUrl, projectId: project?.id ?? null, chiefModel, stopReason, stoppedBy, turns, shots, ux,
    scores: judged.scores, judgeNote: [judged.note, judged.error ? `심사 오류: ${judged.error}` : "", critic.error ? `화면 비평 오류: ${critic.error}` : ""].filter(Boolean).join(" "),
    tokens: {
      chief: chiefMeasured ? chiefUsage : null,
      chiefNote: config.ai === "mock" ? "가짜 AI라 토큰이 없어요." : chiefMeasured ? "claude CLI가 돌려준 사용량을 그대로 더했어요." : spec.path === "helper" ? "측정 못 함: 연결 앱은 사용량을 서버나 화면에 알려 주지 않아요(README의 '연결 앱 쪽 토큰')." : "측정 못 함: 사용량이 오지 않은 턴이 있어요.",
      lab: labUsage
    },
    designFile, designDocFile, transcriptFile: "transcript.md", error: fatal
  };
  writeFileSync(path.join(dir, "transcript.md"), transcriptMarkdown(record, scenario, persona));
  writeFileSync(path.join(dir, "record.json"), JSON.stringify(record, null, 1));
  return record;
}

export { transcriptText };
