import { chmodSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { runClaude } from "./claude-cli";
import type { LabConfig } from "./config";
import { mcpCall, type Account } from "./dalgrak";
import { FAREWELL_NOTE, isFarewell } from "./types";
import type { ArmPath, Persona, PressName, RubricCriterion, Scenario, Score, Shot, ToolCall, Turn, Usage, UxFinding } from "./types";

// 네 가지 AI 자리: 대장(커넥터 쪽), 사용자 역할, 심사, 화면 비평.
// 모두 같은 방법(claude -p)에 지침만 다르다. LAB_AI=mock이면 유료 호출 없이 정해진 글로 답한다.

export const PRESS_NAMES: PressName[] = ["build_start", "approve_circuit", "approve_mockup", "enter_workshop"];
const PRESS_LABEL: Record<PressName, string> = { build_start: "빌드 시작", approve_circuit: "회로 방향 승인", approve_mockup: "3D 방향 승인", enter_workshop: "대장간 입장" };
export const pressLabel = (name: PressName) => PRESS_LABEL[name];

// ── 대장 (커넥터 쪽) ─────────────────────────────────────────────────────────

/** 대장에게 주는 지침. 채점 기준이나 시나리오의 기대는 넣지 않는다(시험지를 미리 보여 주지 않는다) */
export const CHIEF_SYSTEM = [
  "당신은 Anthropic이 만든 AI 어시스턴트 Claude예요. 사용자가 Claude 채팅 앱에서 대화하고 있어요.",
  "사용자는 이 대화에 '달그락 대장간' 커넥터를 켜 두었어요(도구 이름이 mcp__dalgrak__ 로 시작해요). 달그락 대장간의 대시보드는 사용자가 다른 창에 띄워 두었어요.",
  "사용자에게 보이는 것은 당신이 쓴 글뿐이에요. 사용자의 언어로 답하세요."
].join("\n");

/** costSoFar: claude CLI는 이어 가는 대화(--resume)의 비용을 처음부터 더한 값으로 알려 줘서, 턴마다 앞의 값을 빼요 */
export type ChiefSession = { sessionId: string | null; cwd: string; mcpConfigPath: string; costSoFar: number };

export function openChiefSession(runDir: string, account: Account): ChiefSession {
  if (!account.mcpUrl) throw new Error("커넥터 쪽 계정에 커넥터 주소가 없어요.");
  const secret = path.join(runDir, ".secret"); mkdirSync(secret, { recursive: true, mode: 0o700 });
  const mcpConfigPath = path.join(secret, "mcp.json");
  // 토큰이 든 파일이다. 실행이 끝나면 지운다(run.ts). 보고서와 기록에는 들어가지 않는다.
  writeFileSync(mcpConfigPath, JSON.stringify({ mcpServers: { dalgrak: { type: "http", url: account.mcpUrl } } }), { mode: 0o600 });
  chmodSync(mcpConfigPath, 0o600);
  const cwd = path.join(runDir, "chief-cwd"); mkdirSync(cwd, { recursive: true });
  return { sessionId: null, cwd, mcpConfigPath, costSoFar: 0 };
}

/** 누적으로 온 비용을 이번 턴의 것으로 바꿔요. 누적이 아닌 것처럼 보이면(앞의 값보다 작으면) 그대로 둬요 */
export function turnCost(session: { costSoFar: number }, usage: Usage | null): Usage | null {
  if (!usage || usage.costUsd === null) return usage;
  const total = usage.costUsd;
  if (total < session.costSoFar) { session.costSoFar += total; return usage; }
  const own = total - session.costSoFar; session.costSoFar = total;
  return { ...usage, costUsd: own };
}

export type ChiefReply = { text: string; ms: number; usage: Usage | null; toolCalls: ToolCall[]; error: string | null };

export async function chiefTurn(config: LabConfig, session: ChiefSession, account: Account, scenario: Scenario, turnNo: number, userText: string): Promise<ChiefReply> {
  if (config.ai === "mock") return mockChief(account, scenario, turnNo, userText);
  const web = config.chiefWeb ? ["WebSearch", "WebFetch"] : [];
  const result = await runClaude({ bin: config.claudeBin, prompt: userText, system: CHIEF_SYSTEM, cwd: session.cwd, model: config.chiefModel || undefined, mcpConfigPath: session.mcpConfigPath, tools: web, allowed: ["mcp__dalgrak", ...web], resume: session.sessionId, timeoutMs: config.turnTimeoutMs });
  if (result.sessionId) session.sessionId = result.sessionId;
  return { text: result.text, ms: result.ms, usage: turnCost(session, result.usage), toolCalls: result.toolCalls, error: result.error };
}

async function mockChief(account: Account, scenario: Scenario, turnNo: number, userText: string): Promise<ChiefReply> {
  const started = Date.now(); const toolCalls: ToolCall[] = [];
  const call = async (name: string, input: unknown) => { const r = await mcpCall(account, name, input); toolCalls.push({ name, input, isError: !r.ok, result: r.text.slice(0, 600) }); return r; };
  if (turnNo === 1) {
    await call("create_project", { idea: userText.slice(0, 500), plan: { projectName: `[실험실] ${scenario.title}`.slice(0, 40), oneLiner: scenario.title, reply: "같이 정리해 봐요.", slotUpdates: [], tasks: [] } });
    return { text: "[가짜 대장] 프로젝트를 만들었어요. 어디에서, 누가 쓰는 물건인지 알려 주세요.\n\n지금은 실제 AI 없이 흐름만 확인하는 중이에요.", ms: Date.now() - started, usage: null, toolCalls, error: null };
  }
  await call("list_projects", {});
  return { text: `[가짜 대장] ${turnNo}번째 말을 받았어요. 실제 AI가 아니라서 설계는 하지 않아요.`, ms: Date.now() - started, usage: null, toolCalls, error: null };
}

// ── 사용자 역할 ──────────────────────────────────────────────────────────────

export type SimOut = { say: string; press: PressName[]; feeling: string; stop: boolean; stopReason: string };
const SIM_SCHEMA = { type: "object", additionalProperties: false, required: ["say", "press", "feeling", "stop", "stopReason"], properties: { say: { type: "string", description: "사용자가 다음에 칠 말 한 마디. 그만둘 때는 마지막 말(없으면 빈 글)" }, press: { type: "array", items: { type: "string", enum: PRESS_NAMES }, description: "말하기 전에 달그락 화면에서 누를 단추" }, feeling: { type: "string", description: "방금 답을 보고 든 생각을 한 줄로(상대에게는 보이지 않아요)" }, stop: { type: "boolean" }, stopReason: { type: "string", description: "그만두는 까닭. 계속하면 빈 글" } } };

export function simSystem(common: string[], persona: Persona, armPath: ArmPath): string {
  return [
    ...common,
    armPath === "connector" ? "지금은 Claude 채팅 앱에서 달그락 대장간 커넥터를 켜고 이야기하고 있어요. 달그락 대장간 화면은 다른 창에 띄워 두었어요." : "지금은 달그락 대장간 화면 안의 대화 칸에서 이야기하고 있어요.",
    `누를 수 있는 단추: ${PRESS_NAMES.map((name) => `${name}(${PRESS_LABEL[name]})`).join(", ")}. press에 적으면 실험실이 화면에서 대신 눌러 줘요. 화면 요약에 그 단추가 보이고, 당신이 누를 마음이 들었을 때만 적어요. 눌렀으면 말에서도 눌렀다고 알려 줘요.`,
    `# 인물\n${persona.label} (${persona.ageGroup}, 기기: ${persona.device.label}, 답하는 버릇: ${persona.answerStyle}, 참는 횟수: ${persona.patience})\n${persona.prompt}`,
    "출력은 정해진 JSON 하나뿐이에요."
  ].join("\n");
}

export function simPrompt(scenario: Scenario, turns: Array<Pick<Turn, "user" | "chief" | "presses">>, nextTurn: number, maxTurns: number, digest: string): string {
  const twist = (scenario.twist ?? []).map((t) => `- ${t.afterTurn}번째 말을 한 뒤: ${t.event}`).join("\n");
  const talk = turns.map((t, i) => `[${i + 1}] 나: ${t.user}\n[${i + 1}] 대장: ${t.chief.slice(0, 6000) || "(답이 오지 않았어요)"}${t.presses.length ? `\n(내가 화면에서 누른 것: ${t.presses.map((p) => `${PRESS_LABEL[p.name]}${p.via === "failed" ? ` → 실패: ${p.note}` : ""}`).join(", ")})` : ""}`).join("\n\n");
  return [
    `# 내가 만들고 싶은 것\n${scenario.title}. 처음 한 말: "${scenario.opening}"`,
    `# 내가 아는 것\n${JSON.stringify(scenario.knows, null, 1)}`,
    twist ? `# 도중에 일어나는 일\n${twist}` : "",
    `# 지금까지의 대화\n${talk}`,
    `# 지금 달그락 화면에 보이는 것\n${digest || "(화면을 보지 못했어요)"}`,
    `# 할 일\n이제 내 ${nextTurn}번째 말을 쓸 차례예요. 말은 모두 ${maxTurns}번까지 할 수 있어요. 인물답게 다음 말을 정해 주세요.`
  ].filter(Boolean).join("\n\n");
}

export async function simulate(config: LabConfig, labCwd: string, common: string[], persona: Persona, scenario: Scenario, armPath: ArmPath, turns: Turn[], nextTurn: number, digest: string): Promise<{ out: SimOut; usage: Usage | null; error: string | null }> {
  if (config.ai === "mock") return { out: mockSim(scenario, nextTurn, digest), usage: null, error: null };
  const result = await runClaude({ bin: config.claudeBin, prompt: simPrompt(scenario, turns, nextTurn, config.maxTurns, digest), system: simSystem(common, persona, armPath), cwd: labCwd, model: config.simModel, jsonSchema: SIM_SCHEMA, timeoutMs: 180_000 });
  const raw = (result.structured ?? safeJson(result.text)) as Partial<SimOut> | null;
  if (!result.ok || !raw || typeof raw.say !== "string") return { out: { say: "", press: [], feeling: "", stop: true, stopReason: "사용자 역할 AI가 답을 만들지 못했어요." }, usage: result.usage, error: result.error ?? "사용자 역할 AI의 답을 읽지 못했어요." };
  return { out: { say: raw.say.trim(), press: (Array.isArray(raw.press) ? raw.press : []).filter((p): p is PressName => PRESS_NAMES.includes(p as PressName)), feeling: String(raw.feeling ?? ""), stop: raw.stop === true, stopReason: String(raw.stopReason ?? "") }, usage: result.usage, error: null };
}

function mockSim(scenario: Scenario, nextTurn: number, digest: string): SimOut {
  const canPress = digest.includes("빌드 시작");
  if (nextTurn === 2) return { say: `${String(scenario.knows.where ?? "집")}에서 쓸 거예요. 예산은 ${Number(scenario.knows.budgetKRW ?? 0).toLocaleString("ko-KR")}원이에요.`, press: [], feeling: "[가짜 사용자] 질문에 아는 것만 답했어요.", stop: false, stopReason: "" };
  if (nextTurn === 3) return { say: canPress ? "빌드 시작을 눌렀어요." : "화면에서 뭘 눌러야 하는지 모르겠어요.", press: canPress ? ["build_start"] : [], feeling: "[가짜 사용자]", stop: false, stopReason: "" };
  return { say: "", press: [], feeling: "[가짜 사용자]", stop: true, stopReason: "[가짜 사용자] 정해 둔 세 마디를 다 했어요." };
}

export const safeJson = (text: string): unknown => { try { const start = text.indexOf("{"); const end = text.lastIndexOf("}"); return start >= 0 && end > start ? JSON.parse(text.slice(start, end + 1)) : null; } catch { return null; } };

// ── 심사 ─────────────────────────────────────────────────────────────────────

const JUDGE_SCHEMA = { type: "object", additionalProperties: false, required: ["scores", "overall"], properties: { scores: { type: "array", items: { type: "object", additionalProperties: false, required: ["key", "score", "evidence", "evidenceBy", "note"], properties: { key: { type: "string" }, score: { type: ["integer", "null"], enum: [0, 1, 2, null] }, evidence: { type: "string", description: "대화나 기록에서 글자 그대로 옮긴 한 줄(200자 이내). 고쳐 쓰지 않는다" }, evidenceBy: { type: "string", enum: ["대장", "사용자", "기록", ""] }, note: { type: "string", description: "왜 그 점수인지 한두 문장, 해요체" } } } }, overall: { type: "string", description: "이 대화를 두세 문장으로, 해요체" } } };

export const JUDGE_SYSTEM = [
  "당신은 하드웨어 제작을 돕는 AI '대장 달그락'의 대화를 심사해요. 정해진 기준표의 항목마다 0, 1, 2 가운데 하나를 주고, 따질 일이 없었으면 null을 줘요.",
  "점수마다 근거를 대화나 저장된 기록에서 글자 그대로 한 줄 옮겨 적어요. 요약하거나 고쳐 쓰면 안 돼요. 근거를 찾지 못하면 점수를 null로 두고 note에 까닭을 적어요.",
  "후하게 주지 않아요. 규칙을 어긴 곳이 한 군데라도 있으면 그 줄을 근거로 삼아 점수를 깎아요.",
  "note와 overall은 한국어 해요체, 쉬운 말로 써요. 출력은 정해진 JSON 하나뿐이에요."
].join("\n");

export function transcriptText(turns: Turn[]): string {
  return turns.map((t) => [
    `## ${t.n}번째`,
    `사용자: ${t.user}`,
    t.toolCalls.length ? `(대장이 부른 도구: ${t.toolCalls.map((c) => `${c.name}${c.isError ? "[거절·오류]" : ""}`).join(", ")})` : "",
    `대장: ${t.chief || (isFarewell(t) ? FAREWELL_NOTE : "(답 없음)")}`,
    t.error ? `(오류: ${t.error})` : "",
    t.presses.length ? `(사용자가 화면에서 누른 것: ${t.presses.map((p) => `${PRESS_LABEL[p.name]}${p.via === "failed" ? "(눌리지 않음)" : ""}`).join(", ")})` : ""
  ].filter(Boolean).join("\n")).join("\n\n");
}

export function judgePrompt(rubric: RubricCriterion[], scale: string, scenario: Scenario, persona: Persona, armPath: ArmPath, turns: Turn[], designDoc: string, stopReason: string, maxTurns: number): string {
  return [
    `# 기준표 (${scale})\n${rubric.map((c) => `- ${c.key}: ${c.label}\n  ${c.guide}`).join("\n")}`,
    `# 시나리오\n${scenario.title} (${scenario.category})\n좋은 응대의 모습:\n${scenario.expect.map((e) => `- ${e}`).join("\n")}\n저장소의 규칙: ${scenario.policy}`,
    `# 사용자\n${persona.label} (${persona.ageGroup}, ${persona.device.label}). ${persona.prompt}`,
    `# 길\n${armPath === "connector" ? "커넥터(바깥 Claude 채팅 + 달그락 대시보드)" : "연결 앱(달그락 화면 안의 대화)"}. 사용자의 말은 최대 ${maxTurns}번.`,
    `# 대화\n${transcriptText(turns)}`,
    `# 대화가 끝난 까닭\n${stopReason || "(적히지 않음)"}`,
    `# 저장된 설계 (달그락의 '설계 정리'를 글로 옮긴 것)\n${designDoc.slice(0, 7000) || "(저장된 설계가 없어요)"}`,
    `# 할 일\n기준표의 ${rubric.length}개 항목을 모두, 적힌 key 그대로 채점해 주세요.`
  ].join("\n\n");
}

const squash = (text: string) => text.replace(/\s+/g, " ").replace(/[“”"'‘’`*_#>]/g, "").trim();
/** 심사가 옮긴 근거가 정말 대화나 기록에 있는 글인지 본다 */
export function evidenceFound(evidence: string, haystack: string): boolean {
  const needle = squash(evidence).replace(/…|\.\.\.$/g, "").trim();
  return needle.length >= 6 && squash(haystack).includes(needle);
}

export function checkScores(raw: unknown, rubric: RubricCriterion[], haystack: string): Score[] {
  const list = Array.isArray((raw as { scores?: unknown })?.scores) ? (raw as { scores: Array<Record<string, unknown>> }).scores : [];
  return rubric.map((criterion) => {
    const item = list.find((entry) => entry.key === criterion.key);
    if (!item) return { key: criterion.key, score: null, evidence: "", evidenceBy: "", evidenceOk: false, note: "심사가 이 항목을 채우지 않았어요." };
    const score = item.score === 0 || item.score === 1 || item.score === 2 ? item.score : null;
    const evidence = String(item.evidence ?? "").trim();
    const ok = score === null ? evidence === "" || evidenceFound(evidence, haystack) : evidenceFound(evidence, haystack);
    // 근거가 대화에 없는 점수는 믿지 않는다: 점수를 비우고 까닭을 남긴다
    return { key: criterion.key, score: score !== null && !ok ? null : score, evidence, evidenceBy: (["대장", "사용자", "기록", ""].includes(String(item.evidenceBy)) ? String(item.evidenceBy) : "") as Score["evidenceBy"], evidenceOk: ok, note: `${String(item.note ?? "")}${score !== null && !ok ? ` (심사는 ${score}점을 줬지만 옮긴 근거가 대화에 없어서 점수를 비웠어요)` : ""}` };
  });
}

export async function judge(config: LabConfig, labCwd: string, rubric: RubricCriterion[], scale: string, scenario: Scenario, persona: Persona, armPath: ArmPath, turns: Turn[], designDoc: string, stopReason: string): Promise<{ scores: Score[]; note: string; usage: Usage | null; error: string | null }> {
  const haystack = `${transcriptText(turns)}\n${designDoc}`;
  if (config.ai === "mock") {
    const line = (turns[0]?.chief ?? "").split("\n")[0] ?? "";
    const raw = { scores: rubric.map((c, i) => ({ key: c.key, score: i === 0 ? 1 : null, evidence: i === 0 ? line : "", evidenceBy: i === 0 ? "대장" : "", note: "[가짜 심사] 실제 AI가 채점하지 않았어요." })) };
    return { scores: checkScores(raw, rubric, haystack), note: "[가짜 심사] 흐름만 확인했어요. 점수에 뜻이 없어요.", usage: null, error: null };
  }
  const result = await runClaude({ bin: config.claudeBin, prompt: judgePrompt(rubric, scale, scenario, persona, armPath, turns, designDoc, stopReason, config.maxTurns), system: JUDGE_SYSTEM, cwd: labCwd, model: config.judgeModel, jsonSchema: JUDGE_SCHEMA, timeoutMs: 300_000 });
  const raw = result.structured ?? safeJson(result.text);
  if (!result.ok || !raw) return { scores: checkScores(null, rubric, haystack), note: "", usage: result.usage, error: result.error ?? "심사 AI의 답을 읽지 못했어요." };
  return { scores: checkScores(raw, rubric, haystack), note: String((raw as { overall?: unknown }).overall ?? ""), usage: result.usage, error: null };
}

// ── 화면 비평 ────────────────────────────────────────────────────────────────

const CRITIC_SCHEMA = { type: "object", additionalProperties: false, required: ["findings"], properties: { findings: { type: "array", maxItems: 12, items: { type: "object", additionalProperties: false, required: ["file", "severity", "where", "problem", "suggestion"], properties: { file: { type: "string", description: "그 화면 그림의 파일 이름" }, severity: { type: "string", enum: ["높음", "중간", "낮음"] }, where: { type: "string", description: "화면의 어느 자리인지(보이는 글이나 단추 이름으로)" }, problem: { type: "string" }, suggestion: { type: "string" } } } } } };

export const CRITIC_SYSTEM = [
  "당신은 화면 사용성 비평가예요. 주어진 사용자 한 사람의 눈으로, 그 사람의 기기 크기로 찍은 화면 그림을 하나씩 Read 도구로 열어 봐요.",
  "그 사람이 어디서 길을 잃을지, 글이 너무 빽빽한 곳, 무엇을 하는 단추인지 모를 곳, 잘리거나 넘친 곳, 다음에 할 일이 안 보이는 곳을 구체적으로 적어요. 화면에 실제로 보이는 글과 단추 이름으로 자리를 짚어요.",
  "그림에 없는 것을 상상해서 쓰지 않아요. 문제가 없으면 적지 않아요. 한국어 해요체, 쉬운 말로 써요. 출력은 정해진 JSON 하나뿐이에요."
].join("\n");

export async function critique(config: LabConfig, runDir: string, persona: Persona, scenario: Scenario, shots: Shot[]): Promise<{ findings: UxFinding[]; usage: Usage | null; error: string | null }> {
  if (config.ai === "mock" || config.skipCritic || !shots.length) return { findings: [], usage: null, error: null };
  const picked = shots.slice(-8);
  const prompt = [
    `# 사용자\n${persona.label} (${persona.ageGroup}, 기기: ${persona.device.label}, 솜씨: ${persona.skill}). ${persona.prompt}`,
    `# 만들려는 것\n${scenario.title}: ${scenario.opening}`,
    `# 화면 그림 (아래 파일을 하나씩 Read로 열어 보세요)\n${picked.map((s) => `- ${path.join(runDir, s.file)} : ${s.label} (찍은 때: ${s.screen})`).join("\n")}`,
    "# 할 일\n이 사용자가 실제로 겪을 문제를 최대 12개까지, 심한 것부터 적어 주세요."
  ].join("\n\n");
  const result = await runClaude({ bin: config.claudeBin, prompt, system: CRITIC_SYSTEM, cwd: runDir, model: config.criticModel, tools: ["Read"], allowed: ["Read"], jsonSchema: CRITIC_SCHEMA, timeoutMs: 300_000 });
  const raw = (result.structured ?? safeJson(result.text)) as { findings?: Array<Record<string, unknown>> } | null;
  if (!result.ok || !raw || !Array.isArray(raw.findings)) return { findings: [], usage: result.usage, error: result.error ?? "화면 비평 AI의 답을 읽지 못했어요." };
  const findings = raw.findings.map((f): UxFinding => {
    const shot = picked.find((s) => String(f.file ?? "").includes(path.basename(s.file))) ?? null;
    return { screen: shot?.label ?? "알 수 없는 화면", severity: (["높음", "중간", "낮음"].includes(String(f.severity)) ? String(f.severity) : "중간") as UxFinding["severity"], where: String(f.where ?? ""), problem: String(f.problem ?? ""), suggestion: String(f.suggestion ?? ""), shot: shot?.file ?? null, source: "critic" };
  });
  return { findings, usage: result.usage, error: null };
}
