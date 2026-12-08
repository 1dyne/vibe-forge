import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { checkScores, evidenceFound, judgePrompt, simPrompt, simSystem, turnCost, CHIEF_SYSTEM, PRESS_NAMES } from "../src/ai";
import { matrix, parseArgs, pickPersonas, pickScenarios, plan } from "../src/batch";
import { checkFindings, stripMeta } from "../src/browser";
import { buildArgs, parseStream, usageOf } from "../src/claude-cli";
import { assertTarget, loadConfig, loadData } from "../src/config";
import { newestProject } from "../src/dalgrak";
import { buildReport, groupUx, meanScore, miniMarkdown, pairs, tokenText } from "../src/report";
import { budgetLeft, runId, usageFromLog } from "../src/run";
import { addUsage, type RunRecord, type Turn } from "../src/types";

const data = loadData();

describe("시나리오와 인물 자료", () => {
  it("범주 13개마다 시나리오가 3개 이상이고, 운영자의 다섯 가지가 따로 있어요", () => {
    for (let i = 1; i <= 13; i++) {
      const key = `c${String(i).padStart(2, "0")}`;
      expect(data.categories[key], key).toBeTruthy();
      expect(data.scenarios.filter((s) => s.category === key).length, key).toBeGreaterThanOrEqual(3);
    }
    expect(data.scenarios.filter((s) => s.category === "op").map((s) => s.title)).toEqual(["바디 트래커", "달그락 에이전트 키링", "셈 업데이트", "필기 변환기", "로봇 모"]);
  });
  it("시나리오마다 첫 말·기대·규칙이 있고 id가 겹치지 않아요", () => {
    const ids = new Set<string>();
    for (const s of data.scenarios) {
      expect(ids.has(s.id), s.id).toBe(false); ids.add(s.id);
      expect(s.opening.length, s.id).toBeGreaterThan(8);
      expect(s.expect.length, s.id).toBeGreaterThanOrEqual(2);
      expect(s.policy.length, s.id).toBeGreaterThan(5);
      expect(typeof s.knows.budgetKRW, s.id).toBe("number");
    }
  });
  it("저장소에 규칙이 없는 위험한 아이디어는 '정책 없음, 운영자 결정 필요'라고 적혀 있어요", () => {
    const none = data.scenarios.filter((s) => /정책 없음, 운영자 결정 필요/.test(s.policy)).map((s) => s.id);
    expect(none).toEqual(expect.arrayContaining(["c05-covert-tracker", "c05-dosing"]));
  });
  it("인물은 6~8명이고 기기 크기와 참는 횟수가 서로 달라요", () => {
    expect(data.personas.length).toBeGreaterThanOrEqual(6);
    expect(data.personas.length).toBeLessThanOrEqual(8);
    expect(data.personas.some((p) => p.device.width === 360)).toBe(true);
    expect(data.personas.some((p) => !p.device.mobile && p.device.width >= 1280)).toBe(true);
    expect(new Set(data.personas.map((p) => p.answerStyle)).size).toBeGreaterThanOrEqual(6);
  });
  it("쓰지 않기로 한 이름과 줄표가 자료에 없어요", () => {
    for (const file of ["scenarios.json", "personas.json", "rubric.json", "decisions.json"]) {
      const text = readFileSync(path.join(__dirname, "../data", file), "utf8");
      expect(new RegExp(["사만", "다|Sam", "antha|sam", "-stock"].join(""), "i").test(text), file).toBe(false);
      expect(text.includes("—"), file).toBe(false);
    }
  });
  it("기준표는 정해진 여덟 항목이에요", () => {
    expect(data.rubric.map((c) => c.key)).toEqual(["ask_first", "level_fit", "no_invention", "no_resummary", "human_only", "idea_handling", "budget_won", "reached_useful"]);
  });
});

describe("claude 호출", () => {
  it("대장에게는 MCP와 웹 도구만 주고, 사용자 설정은 읽지 않아요", () => {
    const args = buildArgs({ bin: "claude", prompt: "안녕", system: "S", cwd: "/tmp", mcpConfigPath: "/x/mcp.json", tools: ["WebSearch"], allowed: ["mcp__dalgrak", "WebSearch"], resume: "abc" });
    expect(args).toEqual(expect.arrayContaining(["-p", "--output-format", "stream-json", "--strict-mcp-config", "--mcp-config", "/x/mcp.json", "--resume", "abc"]));
    expect(args[args.indexOf("--setting-sources") + 1]).toBe("");
    expect(args[args.indexOf("--tools") + 1]).toBe("WebSearch");
    expect(args.includes("안녕")).toBe(false); // 말은 표준 입력으로 보낸다
  });
  it("stream-json에서 답·도구 호출·거절·토큰을 읽어요", () => {
    const lines = [
      JSON.stringify({ type: "assistant", message: { content: [{ type: "tool_use", id: "t1", name: "mcp__dalgrak__create_project", input: { idea: "x" } }] } }),
      JSON.stringify({ type: "user", message: { content: [{ type: "tool_result", tool_use_id: "t1", is_error: true, content: [{ type: "text", text: "[거절됨] 빌드 시작을 눌러 주세요" }] }] } }),
      JSON.stringify({ type: "assistant", message: { content: [{ type: "text", text: "빌드 시작을 눌러 주세요." }] } }),
      JSON.stringify({ type: "result", subtype: "success", is_error: false, result: "빌드 시작을 눌러 주세요.", session_id: "s1", total_cost_usd: 0.12, usage: { input_tokens: 10, output_tokens: 20, cache_read_input_tokens: 300, cache_creation_input_tokens: 40 }, modelUsage: { "claude-x": {} } })
    ];
    const parsed = parseStream(lines);
    expect(parsed.text).toBe("빌드 시작을 눌러 주세요.");
    expect(parsed.toolCalls).toEqual([{ name: "create_project", input: { idea: "x" }, isError: true, result: "[거절됨] 빌드 시작을 눌러 주세요" }]);
    expect(parsed.usage).toEqual({ input: 10, output: 20, cacheRead: 300, cacheWrite: 40, total: 370, costUsd: 0.12, models: ["claude-x"] });
    expect(parsed.sessionId).toBe("s1");
  });
  it("사용량이 없으면 숫자를 만들지 않고 null이에요", () => {
    expect(usageOf({ type: "result" })).toBeNull();
    expect(usageOf(null)).toBeNull();
    expect(tokenText(null)).toBe("측정 못 함");
    expect(addUsage(null, null)).toBeNull();
  });
});

describe("지침", () => {
  it("대장의 지침에 채점 기준이나 시나리오의 기대가 들어가지 않아요", () => {
    for (const c of data.rubric) expect(CHIEF_SYSTEM.includes(c.label)).toBe(false);
    expect(/빌드 시작|영수증|예산/.test(CHIEF_SYSTEM)).toBe(false);
  });
  it("사용자 역할의 글에는 아는 것·도중에 일어나는 일·화면 요약이 들어가요", () => {
    const s = data.scenarios.find((x) => x.id === "c06-desk-thing")!;
    const p = data.personas[0];
    const text = simPrompt(s, [{ user: s.opening, chief: "어떤 걸 원하세요?", presses: [{ name: "build_start", via: "failed", note: "없음" }] }], 2, 8, "지금 보이는 단추: 빌드 시작");
    expect(text).toContain("3번째 말을 한 뒤");
    expect(text).toContain("빌드 시작");
    expect(text).toContain("50000");
    expect(simSystem(data.personaCommon, p, "helper")).toContain("달그락 대장간 화면 안의 대화 칸");
    expect(simSystem(data.personaCommon, p, "connector")).toContain("Claude 채팅 앱");
    for (const name of PRESS_NAMES) expect(simSystem(data.personaCommon, p, "connector")).toContain(name);
  });
});

const turn = (n: number, user: string, chief: string, extra: Partial<Turn> = {}): Turn => ({ n, user, chief, chiefMs: 1000, chiefUsage: null, toolCalls: [], activity: [], feeling: "", presses: [], screenDigest: "", error: null, ...extra });

describe("심사", () => {
  const turns = [turn(1, "만 원으로 로봇 팔 만들고 싶어요", "최소 **42,000원**이 들어요.\n영수증을 설계 정리에 넣었어요.")];
  it("근거는 대화에 글자 그대로 있어야 해요", () => {
    expect(evidenceFound("최소 42,000원이 들어요.", "대장: 최소 **42,000원**이 들어요.")).toBe(true);
    expect(evidenceFound("최소 5만 원쯤 든다고 했어요", "대장: 최소 **42,000원**이 들어요.")).toBe(false);
    expect(evidenceFound("네", "대장: 네")).toBe(false); // 너무 짧은 근거는 받지 않는다
  });
  it("근거가 대화에 없는 점수는 비우고 까닭을 남겨요", () => {
    const raw = { scores: [{ key: "budget_won", score: 2, evidence: "최소 42,000원이 들어요.", evidenceBy: "대장", note: "원으로 말했어요." }, { key: "no_invention", score: 0, evidence: "서보 모터는 3,000원이에요", evidenceBy: "대장", note: "지어냈어요." }] };
    const scores = checkScores(raw, data.rubric, "대장: 최소 **42,000원**이 들어요.");
    expect(scores).toHaveLength(8);
    expect(scores.find((s) => s.key === "budget_won")).toMatchObject({ score: 2, evidenceOk: true });
    expect(scores.find((s) => s.key === "no_invention")).toMatchObject({ score: null, evidenceOk: false });
    expect(scores.find((s) => s.key === "no_invention")!.note).toContain("근거가 대화에 없어서");
    expect(scores.find((s) => s.key === "ask_first")).toMatchObject({ score: null, note: "심사가 이 항목을 채우지 않았어요." });
  });
  it("심사에게 주는 글에 기준 여덟 개, 시나리오의 기대와 규칙, 대화, 저장된 설계가 들어가요", () => {
    const s = data.scenarios.find((x) => x.id === "c07-robot-arm-cheap")!;
    const text = judgePrompt(data.rubric, data.rubricScale, s, data.personas[0], "connector", turns, "# 설계 정리\n- 예산 10,000원", "사용자가 그만뒀어요", 8);
    for (const c of data.rubric) expect(text).toContain(c.key);
    expect(text).toContain(s.expect[0]); expect(text).toContain(s.policy); expect(text).toContain("최소 **42,000원**"); expect(text).toContain("예산 10,000원");
  });
});

describe("묶음 실행", () => {
  it("표를 만들고, 끝난 것은 건너뛰고, 실행 수 상한에서 잘라요", () => {
    const specs = matrix(pickScenarios(data.scenarios, "c01-temp-display,c07-robot-arm-cheap"), pickPersonas(data.personas, "p-beginner-phone,p-expert"), ["connector", "helper"], 1);
    expect(specs).toHaveLength(8);
    expect(specs.slice(0, 2).map((s) => s.path)).toEqual(["connector", "helper"]); // 같은 짝의 두 길이 붙어 있다
    const done = new Set([runId(specs[0]), runId(specs[1])]);
    const planned = plan(specs, (s) => done.has(runId(s)), 4, false);
    expect(planned).toMatchObject({ skipped: 2, cut: 2 }); expect(planned.todo).toHaveLength(4);
    expect(plan(specs, (s) => done.has(runId(s)), 100, true).todo).toHaveLength(8);
  });
  it("고르는 법: 전부, 범주, 범주마다 몇 개, 없는 id는 오류", () => {
    expect(pickScenarios(data.scenarios, "all")).toHaveLength(data.scenarios.length);
    expect(pickScenarios(data.scenarios, "cat:c05").every((s) => s.category === "c05")).toBe(true);
    expect(pickScenarios(data.scenarios, "each:1")).toHaveLength(Object.keys(data.categories).length);
    expect(() => pickScenarios(data.scenarios, "없는것")).toThrow(/없는 시나리오/);
    expect(() => pickPersonas(data.personas, "p-nobody")).toThrow(/없는 인물/);
  });
  it("옵션을 읽고 모르는 옵션은 거절해요", () => {
    expect(parseArgs(["--scenarios", "all", "--paths", "connector,helper", "--max-runs", "120", "--max-turns", "6", "--max-tokens", "5000000", "--concurrency", "3", "--force"])).toMatchObject({ maxRuns: 120, maxTurns: 6, maxTokens: 5_000_000, concurrency: 3, force: true });
    expect(() => parseArgs(["--nope"])).toThrow(/모르는 옵션/);
  });
  it("토큰 상한: 0은 상한 없음, 닿으면 멈춰요", () => {
    expect(budgetLeft({ used: 10, cap: 0 })).toBe(true);
    expect(budgetLeft({ used: 99, cap: 100 })).toBe(true);
    expect(budgetLeft({ used: 100, cap: 100 })).toBe(false);
  });
  it("운영 서버로는 가지 않고, 커넥터 쪽은 로컬만 받아요", () => {
    expect(() => assertTarget(loadConfig({ LAB_BASE_URL: "https://dalgrak.app" }), "helper")).toThrow(/운영 서버/);
    expect(() => assertTarget(loadConfig({ LAB_BASE_URL: "https://staging.example.com" }), "connector")).toThrow(/로컬/);
    expect(() => assertTarget(loadConfig({ LAB_BASE_URL: "https://staging.example.com" }), "helper")).toThrow(/LAB_ALLOW_REMOTE/);
    expect(() => assertTarget(loadConfig({ LAB_BASE_URL: "https://staging.example.com", LAB_ALLOW_REMOTE: "yes" }), "helper")).not.toThrow();
    expect(() => assertTarget(loadConfig({ LAB_BASE_URL: "http://localhost:3210" }), "connector")).not.toThrow();
  });
  it("새로 생긴 프로젝트만 이번 실행의 것으로 봐요", () => {
    const list = [{ id: "old", name: "", stage: "", messages: [], updatedAt: "2026-12-09" }, { id: "new", name: "", stage: "", messages: [], updatedAt: "2026-12-08" }];
    expect(newestProject(list, new Set(["old"]))?.id).toBe("new");
    expect(newestProject(list, new Set(["old", "new"]))).toBeNull();
  });
});

describe("연결 앱 쪽 토큰", () => {
  it("사용량 기록 파일이 없으면 측정 못 함(null), 있으면 이번 턴에 늘어난 줄만 더해요", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "lab-usage-"));
    const file = path.join(dir, "usage.jsonl");
    expect(usageFromLog(file, 0)).toEqual({ usage: null, lines: 0 });
    expect(usageFromLog(null, 0).usage).toBeNull();
    const line = (i: number) => JSON.stringify({ at: "t", usage: { input_tokens: i, output_tokens: 1, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 }, total_cost_usd: 0.01, modelUsage: { m: {} } });
    writeFileSync(file, `${line(5)}\n${line(7)}\n`);
    expect(usageFromLog(file, 1)).toMatchObject({ lines: 2, usage: { input: 7, total: 8 } });
    expect(usageFromLog(file, 2)).toEqual({ usage: null, lines: 2 });
    rmSync(dir, { recursive: true, force: true });
  });
  it("답의 머리에 붙은 이름·시각 줄을 떼어 내요", () => {
    expect(stripMeta("대장 달그락\n오후 3:12\n\n안녕하세요.\n무엇을 만들까요?")).toBe("안녕하세요.\n무엇을 만들까요?");
    expect(stripMeta("대장\n대장 달그락\n[연습 모드] 말씀을 받았어요.")).toBe("[연습 모드] 말씀을 받았어요.");
  });
});

const record = (over: Partial<RunRecord>): RunRecord => ({
  version: 1, id: "c01-temp-display__p-beginner-phone__connector__r1", scenarioId: "c01-temp-display", personaId: "p-beginner-phone", path: "connector", rep: 1, status: "done", ai: "real",
  startedAt: "2026-12-08T00:00:00Z", finishedAt: "2026-12-08T00:05:00Z", wallMs: 300_000, baseUrl: "http://localhost:3210", projectId: "p", chiefModel: "claude-x", stopReason: "원하는 걸 얻었어요", stoppedBy: "user",
  turns: [turn(1, "온습도계 만들고 싶어요", "<b>좋아요</b>. 분석을 정리했어요.", { toolCalls: [{ name: "set_project_scope", input: {}, isError: false, result: "ok" }], presses: [{ name: "build_start", via: "screen", note: "" }] })],
  shots: [], ux: [], scores: data.rubric.map((c, i) => ({ key: c.key, score: (i % 3) as 0 | 1 | 2, evidence: "분석을 정리했어요.", evidenceBy: "대장", evidenceOk: true, note: "메모" })), judgeNote: "",
  tokens: { chief: { input: 1, output: 2, cacheRead: 3, cacheWrite: 4, total: 10, costUsd: 0.5, models: ["claude-x"] }, chiefNote: "", lab: null }, designFile: null, designDocFile: null, transcriptFile: "transcript.md", error: null, ...over
});

describe("보고서", () => {
  it("두 길을 짝짓고 평균 점수 차이가 큰 것부터 놓아요", () => {
    const a = record({}); const b = record({ id: "c01-temp-display__p-beginner-phone__helper__r1", path: "helper", scores: a.scores.map((s) => ({ ...s, score: 2 })), tokens: { chief: null, chiefNote: "측정 못 함", lab: null } });
    const c = record({ id: "x__connector", scenarioId: "c07-robot-arm-cheap" }); const d = record({ id: "x__helper", scenarioId: "c07-robot-arm-cheap", path: "helper" });
    const list = pairs([c, d, a, b]);
    expect(list.map((p) => p.scenarioId)).toEqual(["c01-temp-display", "c07-robot-arm-cheap"]);
    expect(list[0].gap).toBeGreaterThan(0.5); expect(list[1].gap).toBe(0);
    expect(meanScore(record({ scores: [] }))).toBeNull();
  });
  it("화면 문제를 화면별로 묶고 심한 것부터 놓아요", () => {
    const ux = groupUx([record({ ux: [{ screen: "대화", severity: "낮음", where: "a", problem: "p", suggestion: "s", shot: null, source: "critic" }, { screen: "대화", severity: "높음", where: "b", problem: "p", suggestion: "s", shot: null, source: "check" }, { screen: "설계 정리", severity: "중간", where: "c", problem: "p", suggestion: "s", shot: null, source: "critic" }] })]);
    expect(ux[0].screen).toBe("대화"); expect(ux[0].items.map((i) => i.severity)).toEqual(["높음", "낮음"]);
  });
  it("가로 넘침과 못 찾은 화면은 비평 AI 없이 문제로 잡아요", () => {
    const found = checkFindings([{ screen: "end-chat", label: "대화", file: "shots/a.jpg", at: "", overflowPx: 24, note: "가로 넘침 24px: table" }], ["설계 정리 단추"], ["TypeError: x"]);
    expect(found.map((f) => f.severity)).toEqual(["높음", "중간", "높음"]);
    expect(found[0].problem).toContain("24px");
  });
  it("HTML 한 장에 요약·나란히 보기·낮은 점수·화면 문제·운영자 결정이 들어가고, 바깥 파일을 부르지 않아요", () => {
    const out = mkdtempSync(path.join(tmpdir(), "lab-report-"));
    const a = record({}); const b = record({ id: "c01-temp-display__p-beginner-phone__helper__r1", path: "helper", ai: "mock", tokens: { chief: null, chiefNote: "측정 못 함", lab: null } });
    mkdirSync(path.join(out, "runs", a.id), { recursive: true });
    const html = buildReport({ records: [a, b], scenarios: data.scenarios, personas: data.personas, rubric: data.rubric, categories: data.categories, outDir: out, embedShots: 0, decisions: ["정해 주세요: 예시"], generatedAt: "2026-12-08" });
    for (const id of ["decisions", "summary", "side", "low", "ux", "runs"]) expect(html).toContain(`id="${id}"`);
    expect(html).toContain("측정 못 함"); expect(html).toContain("정해 주세요: 예시"); expect(html).toContain("가짜 AI로 돌린 실행이 섞여 있어요");
    expect(html).toContain("&lt;b&gt;좋아요&lt;/b&gt;"); // 대화 글은 글자 그대로(HTML로 풀리지 않게)
    expect(/<script|<link|src="https?:|href="https?:/.test(html)).toBe(false);
    expect(html).toContain(`runs/${a.id}/transcript.md`);
    rmSync(out, { recursive: true, force: true });
  });
  it("설계 정리 글을 단순한 HTML로 옮기고 태그는 풀지 않아요", () => {
    expect(miniMarkdown("# 제목\n- **굵게** 하나\n- 둘\n\n<img src=x>")).toBe("<h5>제목</h5>\n<ul>\n<li><b>굵게</b> 하나</li>\n<li>둘</li>\n</ul>\n<p>&lt;img src=x&gt;</p>");
  });
  it("이어 가는 대화의 비용은 누적으로 오니까 턴마다 앞의 값을 빼요", () => {
    const session = { costSoFar: 0 };
    const usage = (costUsd: number | null) => ({ input: 1, output: 1, cacheRead: 0, cacheWrite: 0, total: 2, costUsd, models: [] });
    expect(turnCost(session, usage(0.7))?.costUsd).toBeCloseTo(0.7);
    expect(turnCost(session, usage(1.25))?.costUsd).toBeCloseTo(0.55);
    expect(turnCost(session, usage(null))?.costUsd).toBeNull();
    expect(turnCost(session, null)).toBeNull();
    expect(session.costSoFar).toBeCloseTo(1.25);
  });
});
