import { deferredToolNames } from "../apps/web/lib/web-ai/tool-groups";
import { pressBuildStart } from "./build-gate";
import { usageReport } from "../apps/web/lib/web-ai/usage-report";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { POST as chat } from "../apps/web/app/api/helper/chat/route";
import { GET as readJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { GET as statusRoute } from "../apps/web/app/api/helper/status/route";
import { GET as pathGet, POST as pathPost } from "../apps/web/app/api/me/ai-path/route";
import { resetHelperRelay } from "../apps/web/lib/helper-relay";
import { getProject } from "../apps/web/lib/local-project-store";
import { TOOLS } from "../apps/web/lib/mcp-tools";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { userSessionValue } from "../apps/web/lib/session";
import { accountById, createAccount, createUser, updateUser } from "../apps/web/lib/users";
import { addCredit, balanceOf, ensureStartCredit } from "../apps/web/lib/web-ai/credit";
import { runToolLoop, turnLimits } from "../apps/web/lib/web-ai/loop";
import { scriptedModel, type ScriptStep } from "../apps/web/lib/web-ai/model";
import { costUsd } from "../apps/web/lib/web-ai/pricing";
import { instructionState } from "../apps/web/lib/web-ai/instruction";
import { sharedPrefixEstimate, systemBlocks, toolList } from "../apps/web/lib/web-ai/prompt";
import { serverTurnDone, setWebAiModelFactory } from "../apps/web/lib/web-ai/server-turn";
import { SpendDenied, reserve, resetSpendMemory, settle, spendSummary } from "../apps/web/lib/web-ai/spend-guard";
import type { LocalProject } from "../apps/web/lib/project-types";
import { POST as kickRoute } from "../apps/web/app/api/projects/[id]/design-queue/route";
import { queuedProjects, resetDesignQueue, tryQueuedNow } from "../apps/web/lib/web-ai/design-queue";
import { actionLine } from "../apps/web/lib/action-line";
import { BUILD_CONTINUE_TEXT } from "../apps/web/lib/analysis";
import { DESIGN_RUN_STALE_MS, designStalled, primaryFor, whereLine } from "../apps/web/lib/forge-tabs";

// 웹 안의 AI(서버에서 도는 도구 고리)를 모델 자리만 가짜로 세우고 한 바퀴 돈다.
// 도구 실행, 거절 뒤 스스로 고침, 상한, 잔액 차감, 잔액 부족, 전체 상한, 사람만 하는 일은 못 함.
const ORIGIN = "https://forge.example";
let folder: string;
// 가짜 모델에 붙이는 값표: 1M 토큰당 입력 2달러, 출력 10달러, 캐시 읽기 0.1, 캐시 쓰기 2.5
const PRICE = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 };

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-web-ai-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_OAUTH_FILE", path.join(folder, "oauth.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("FORGE_TEST_SPEND_FILE", path.join(folder, "spend.json"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-web-ai-0123456789abcdef");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
  vi.stubEnv("WEB_AI_PRICE_INPUT_PER_M", String(PRICE.input));
  vi.stubEnv("WEB_AI_PRICE_OUTPUT_PER_M", String(PRICE.output));
  vi.stubEnv("WEB_AI_PRICE_CACHE_READ_PER_M", String(PRICE.cacheRead));
  vi.stubEnv("WEB_AI_PRICE_CACHE_WRITE_PER_M", String(PRICE.cacheWrite));
});
afterAll(async () => { setWebAiModelFactory(null); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { delete process.env.WEB_AI_SHARED_READS; resetRateLimits(); resetHelperRelay(); resetSpendMemory(); setWebAiModelFactory(null); });

const seed = async () => JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, unknown> }> };
let rpc = 0;
const mcp = async (token: string, name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`${ORIGIN}/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as { content: Array<{ text: string }>; structuredContent?: Record<string, any>; isError?: boolean };
const cookie = (token: string) => ({ cookie: `dalgeurak_session=${userSessionValue(token)}` });
const post = (url: string, body: unknown, headers: Record<string, string> = {}) => new NextRequest(`${ORIGIN}${url}`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...headers }, body: JSON.stringify(body) });

/** 웹 안의 AI가 켜진 사람 + 사만다 시드의 create_project까지 커넥터로 만든 프로젝트 */
async function person(name: string, webAi = true) {
  const { user, token } = await createUser(name, webAi);
  const s = await seed();
  const created = await mcp(token, "create_project", s.calls[0].args);
  return { userId: user.id, token, projectId: created.structuredContent!.id as string };
}

/** 화면이 하는 대로 말을 보내고 답을 끝까지 흘려 받는다 */
async function say(token: string, body: Record<string, unknown>) {
  const response = await chat(post("/api/helper/chat", body, cookie(token)));
  const sent = await response.json();
  if (!response.ok) return { status: response.status, sent, events: [] as any[] };
  await serverTurnDone(sent.jobId);
  const read = await (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${sent.jobId}?from=0`, { headers: cookie(token) }), { params: Promise.resolve({ id: sent.jobId }) })).json();
  return { status: response.status, sent, events: read.events as any[] };
}

const designOf = (p: LocalProject) => JSON.parse(JSON.stringify({ productForm: p.productForm, buildPlan: p.buildPlan, blueprint: p.build?.blueprint, housing: p.housing, assembly: p.assembly, checks: p.build?.checks.map((c: any) => [c.id ?? c.rule, c.status]) }), (key, value) => ["id", "createdAt", "updatedAt", "at", "submittedAt", "projectId"].includes(key) ? undefined : value);

describe("웹 안의 AI · 도구 고리", () => {
  it("커넥터와 같은 도구와 안내문을 받는다 (dalgeurak_guide는 지침으로, 가끔 쓰는 묶음은 읽어서)", async () => {
    const tools = toolList();
    // 길마다 하나만 보이는 도구(사전 조사)만 다르다: 웹 안의 AI에는 research_brief, 커넥터·연결 앱에는 record_research_brief
    // 가끔 쓰는 묶음의 도구는 목록에서 빠지고, 읽는 도구와 부르는 도구가 끝에 붙는다(tests/web-ai-tool-groups.test.ts)
    const deferred = deferredToolNames();
    expect(tools.map((t) => t.name)).toEqual([...TOOLS.filter((t) => t.name !== "dalgeurak_guide" && t.only !== "own" && !deferred.has(t.name)).map((t) => t.name), "load_tools", "use_tool"]);
    // 앞부분은 기본이 1시간 캐시다(tests/web-ai-cache.test.ts가 수명·순서·끄기를 따로 본다)
    expect(tools.at(-1)!.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    const { user } = await createUser("지침", true);
    const system = await systemBlocks({ user, dashboardUrl: `${ORIGIN}/` }, { projectId: "p-1", projectName: "램프", channel: "hw", mode: "work" });
    expect(system[0].cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    expect(system[0].text).toContain("달그락 대장간 사용 규칙");
    expect(system[0].text).toContain("get_checklist");
    // 바뀌는 것은 캐시 뒤에만 있다
    expect(system[0].text).not.toContain("p-1");
    expect(system[1].text).toContain("p-1");
    expect(system[1].text).toContain("전자회로");
  });

  it("사람만 하는 일(승인·입장·완성·다음 버전)은 도구에 없다", () => {
    const names = TOOLS.map((t) => t.name);
    for (const human of ["approve_circuit", "approve_mockup", "enter_workshop", "complete", "next_version", "reopen"]) expect(names).not.toContain(human);
  });

  it("거절(ToolError)을 받고 스스로 고쳐, 사만다 시드와 같은 조립 설명서 상태가 된다", async () => {
    const s = await seed();
    const byTool = (tool: string) => s.calls.find((c) => c.tool === tool)!;
    // 커넥터 경로: 시드를 그대로 부른다
    const connector = await person("커넥터");
    // 커넥터에서는 분석을 저장한 뒤 사람이 화면에서 '설계 받기'를 누른다
    expect((await mcp(connector.token, "set_project_scope", JSON.parse(JSON.stringify(byTool("set_project_scope").args).replaceAll("$PROJECT", connector.projectId)))).isError).toBeFalsy();
    expect((await pressBuildStart(connector.token, connector.projectId)).status).toBe(200);
    for (const tool of ["set_maker_profile", "set_product_form", "set_build_plan", "submit_circuit", "set_housing_plan", "set_assembly_guide"]) {
      const result = await mcp(connector.token, tool, JSON.parse(JSON.stringify(byTool(tool).args).replaceAll("$PROJECT", connector.projectId)));
      expect(result.isError, result.content[0].text).toBeFalsy();
    }
    // 웹 경로: 가짜 모델이 먼저 전압 한도를 넘는 회로를 내서 거절당하고, 거절 글을 읽은 뒤 고친다
    const web = await person("웹");
    const args = (tool: string) => JSON.parse(JSON.stringify(byTool(tool).args).replaceAll("$PROJECT", web.projectId));
    let rejection = "";
    const steps: ScriptStep[] = [
      { text: "회로부터 올려 볼게요.", tools: [{ name: "submit_circuit", input: { ...args("submit_circuit"), blueprint: { ...args("submit_circuit").blueprint, supplyVoltage: 48 } } }], usage: { input: 3000, output: 900, cacheWrite: 20000 } },
      (request) => {
        const last = request.messages.at(-1)!.content as Array<{ type: string; content: string; is_error?: boolean }>;
        rejection = last[0].content;
        expect(last[0].is_error).toBe(true);
        return { tools: [{ name: "set_maker_profile", input: args("set_maker_profile") }, { name: "set_product_form", input: args("set_product_form") }], usage: { input: 500, output: 700, cacheRead: 23000 } };
      },
      { tools: [{ name: "set_build_plan", input: args("set_build_plan") }], usage: { input: 400, output: 1500, cacheRead: 24000 } },
      { tools: [{ name: "submit_circuit", input: args("submit_circuit") }], usage: { input: 400, output: 1000, cacheRead: 26000 } },
      { tools: [{ name: "report_progress", input: { projectId: web.projectId, title: "조립 설명서를 만들고 있어요", plan: [{ label: "하우징", status: "doing" }], thinking: "하우징을 그려요" } }, { name: "set_housing_plan", input: args("set_housing_plan") }], usage: { input: 300, output: 1400, cacheRead: 27000 } },
      { tools: [{ name: "set_assembly_guide", input: args("set_assembly_guide") }], usage: { input: 300, output: 2500, cacheRead: 29000 } },
      { text: "조립 설명서가 준비됐어요. 승인은 화면의 버튼으로 직접 해 주세요.", usage: { input: 300, output: 120, cacheRead: 31000 } }
    ];
    const fake = scriptedModel(steps);
    setWebAiModelFactory(() => fake);
    // 분석 먼저: 설계 받기 전에 '조립 설명서 받기'를 누르면 이 턴은 아이디어 분석만 만든다(설계 받기으로 인정하지 않는다)
    const first = scriptedModel([{ tools: [{ name: "set_project_scope", input: args("set_project_scope") }] }, { text: "아이디어를 정리했어요. 화면에서 보고 설계 받기를 눌러 주세요." }]);
    setWebAiModelFactory(() => first);
    const early = await say(web.token, { projectId: web.projectId, text: "내 조립 설명서를 만들어 주세요", channel: "main", instruction: true });
    expect(early.status).toBe(200);
    const note = first.calls[0].system.map((b) => b.text).join("\n");
    expect(note).toContain("조립 설명서 전에 아이디어 분석부터");
    expect(note).not.toContain("# 설계 만들기");
    const mid = (await getProjectAs(web))!;
    expect(mid.scope?.analysis).toBeTruthy();
    expect(mid.buildStart?.startedAt ?? null).toBeNull();
    expect(mid.productForm).toBeFalsy();
    // 사람이 분석을 보고 '설계 받기'를 누른 뒤에야 조립 설명서 턴이 된다
    expect((await pressBuildStart(web.token, web.projectId)).status).toBe(200);
    setWebAiModelFactory(() => fake);
    const before = (await ensureStartCredit(web.userId)).balanceUsd;
    expect(before).toBe(1);
    const { status, events } = await say(web.token, { projectId: web.projectId, text: "내 조립 설명서를 만들어 주세요", channel: "main", instruction: true });
    expect(status).toBe(200);
    expect(rejection).toMatch(/^\[거절됨\]/);
    expect(rejection).toContain("supplyVoltage");
    const done = events.find((e) => e.type === "done");
    expect(done.text).toContain("조립 설명서");
    expect(events.filter((e) => e.type === "status").map((e) => e.text)).toEqual(expect.arrayContaining(["회로 제출", "완성품 형태 정하기"].map((t) => expect.stringContaining(t.slice(0, 2)))));

    const a = (await getProjectAs(connector))!;
    const b = (await getProjectAs(web))!;
    expect(designOf(b)).toEqual(designOf(a));
    // 설계 받기 문: 커넥터 쪽은 사람이 '설계 받기'를 눌렀고, 웹 쪽도 분석을 본 뒤 사람이 '설계 받기'를 눌렀다
    expect(a.buildStart).toMatchObject({ by: "person" });
    expect(b.buildStart).toMatchObject({ by: "person" });
    expect(b.buildStart!.startedAt).toBeTruthy();
    expect(b.messages.at(-1)!.role).toBe("assistant");
    // 서버가 조립 설명서의 다섯 조각을 진행 표시로 남긴다 (P2의 화면이 읽는다)
    expect(b.liveStatus!.title).toBe("조립 설명서가 준비됐어요");
    expect(b.liveStatus!.plan).toEqual(["완성품 모양", "설계도와 어림 비용", "회로", "하우징", "조립 가이드"].map((label) => ({ label, status: "done" })));
    expect(instructionState(b).ready).toBe(true);

    // 실제 사용 토큰으로 계산한 비용만큼 잔액이 줄고, 줄이 남는다
    const total = { input: 5200, output: 8120, cacheRead: 160000, cacheWrite: 20000 };
    const expected = costUsd(PRICE, total);
    const usage = events.find((e) => e.type === "usage");
    expect(usage.usd).toBeCloseTo(expected, 6);
    const after = await balanceOf(web.userId);
    expect(after.balanceUsd).toBeCloseTo(before - expected, 6);
    const line = after.lines.at(-1)!;
    expect(line).toMatchObject({ kind: "turn", tokens: total });
    expect(line.what).toContain("조립 설명서");
    expect(line.balanceUsd).toBeCloseTo(after.balanceUsd, 6);
    expect((await spendSummary()).today).toBeCloseTo(expected, 6);
  });

  it("조립 설명서: 끝내 고치지 못한 거절은 막힌 것으로 남는다", async () => {
    const s = await seed();
    const web = await person("막힘 남기기");
    const args = (tool: string) => JSON.parse(JSON.stringify(s.calls.find((c) => c.tool === tool)!.args).replaceAll("$PROJECT", web.projectId));
    const broken = { ...args("set_housing_plan"), regions: [] };
    // 분석을 저장하고 사람이 '설계 받기'를 누른 뒤의 조립 설명서 턴이다
    expect((await mcp(web.token, "set_project_scope", args("set_project_scope"))).isError).toBeFalsy();
    expect((await pressBuildStart(web.token, web.projectId)).status).toBe(200);
    setWebAiModelFactory(() => scriptedModel([
      { tools: ["set_maker_profile", "set_product_form", "set_build_plan", "submit_circuit"].map((name) => ({ name, input: args(name) })) },
      { tools: [{ name: "set_housing_plan", input: broken }] },
      { tools: [{ name: "set_housing_plan", input: broken }] },
      { tools: [{ name: "set_housing_plan", input: broken }] },
      { text: "하우징이 세 번 거절돼 멈췄어요." }
    ]));
    await say(web.token, { projectId: web.projectId, text: "내 조립 설명서를 만들어 주세요", channel: "main", instruction: true });
    const project = (await getProjectAs(web))!;
    const state = instructionState(project);
    expect(state.pieces.filter((p) => p.done).map((p) => p.key)).toEqual(["form", "plan", "circuit"]);
    expect(state.ready).toBe(false);
    expect(project.liveStatus!.title).toBe("조립 설명서를 다 만들지 못했어요");
    expect(project.liveStatus!.thinking).toContain("하우징: 고쳐야 저장돼요");
    // 막힌 채 끝났다: 이어서 설계(비용이 다해 멈춘 것)와는 다르게 남는다. 마지막 말에 된 것과 남은 것이 한 줄로 있다
    expect(project.designRun).toMatchObject({ state: "blocked", left: ["하우징", "조립 가이드"] });
    const last = project.messages.at(-1)!.text;
    expect(last).toContain("된 것: 완성품 모양, 설계도와 어림 비용, 회로 · 남은 것: 하우징, 조립 가이드");
    expect(last).toContain("막힌 곳");
  });

  it("설계 받기: 중간에 멈추면 영어 작업 메모 없이 된 것·남은 것을 한 줄로 말하고, '이어서 설계'는 남은 것부터 한다", async () => {
    const s = await seed();
    const web = await person("이어서 설계");
    const args = (tool: string) => JSON.parse(JSON.stringify(s.calls.find((c) => c.tool === tool)!.args).replaceAll("$PROJECT", web.projectId));
    expect((await mcp(web.token, "set_project_scope", args("set_project_scope"))).isError).toBeFalsy();
    expect((await pressBuildStart(web.token, web.projectId)).status).toBe(200);
    vi.stubEnv("WEB_AI_INSTRUCTION_MAX_TOOL_CALLS", "4");
    const first = scriptedModel([
      { text: "I'll save the profile and the form first.", tools: ["set_maker_profile", "set_product_form"].map((name) => ({ name, input: args(name) })) },
      { text: "Now resubmit the circuit.", tools: ["set_build_plan", "submit_circuit"].map((name) => ({ name, input: args(name) })) },
      { text: "Next, the housing.", tools: [{ name: "set_housing_plan", input: args("set_housing_plan") }] }
    ]);
    setWebAiModelFactory(() => first);
    const cut = await say(web.token, { projectId: web.projectId, text: "설계를 만들어 주세요", channel: "main", instruction: true });
    vi.stubEnv("WEB_AI_INSTRUCTION_MAX_TOOL_CALLS", "32");
    const text = cut.events.find((e) => e.type === "done").text as string;
    expect(text).not.toMatch(/resubmit|Now |I'll|Next,/);
    expect(text).toContain("설계를 5가지 중 3가지까지 만들었어요.");
    expect(text).toContain("된 것: 완성품 모양, 설계도와 어림 비용, 회로 · 남은 것: 하우징, 조립 가이드");
    expect(text).toContain("'이어서 설계'를 누르면 남은 것부터 이어 가요");
    expect(text).not.toContain("'이어서 하기'를 누르면");
    // 흘러온 글에도 작업 메모가 없다. 걸음과 보통 걸리는 시간이 진행 글에 붙는다
    expect(cut.events.filter((e) => e.type === "delta").map((e) => e.text).join("")).not.toMatch(/[A-Za-z]{3,}/);
    const staged = cut.events.filter((e) => e.type === "status" && e.stage).map((e) => e.stage as string);
    expect(staged).toEqual(expect.arrayContaining(["부품 고르는 중 2/7", "모양 잡는 중 3/7", "설계도 쓰는 중 4/7", "회로 그리는 중 5/7"]));
    expect(cut.events.find((e) => e.type === "status" && e.eta).eta).toBe("보통 8~10분");
    // 지금 프로젝트 상태는 서버가 붙여 줬고(모델이 get_project를 부르지 않아도 된다), 저장 도구의 결과에는 프로젝트 요약이 없다
    const sent = JSON.stringify(first.calls[0].messages.at(-1));
    expect(sent).toContain("달그락 서버가 붙인 지금 프로젝트 상태");
    const results = JSON.stringify(first.calls[1].messages.at(-1));
    expect(results).not.toContain("[작업대]");
    expect(results).not.toContain("다음: ");
    expect(results.length).toBeLessThan(9000);
    const project = (await getProjectAs(web))!;
    expect(project.designRun).toMatchObject({ state: "cut", left: ["하우징", "조립 가이드"] });
    expect(project.messages.at(-1)!.text).toBe(text);

    // 잇는 중에 모델 호출이 실패해도 '설계 중(running)'으로 잠기지 않고, 된 것은 그대로 둔 채 다시 이을 수 있다
    setWebAiModelFactory(() => scriptedModel([{ fail: "400 invalid_request_error" }]));
    const broken = await say(web.token, { projectId: web.projectId, text: "설계를 만들어 주세요", channel: "main", instruction: true });
    expect(broken.events.find((e) => e.type === "error")).toBeTruthy();
    expect((await getProjectAs(web))!.designRun).toMatchObject({ state: "cut", left: ["하우징", "조립 가이드"] });

    // 이어서 설계: 이미 저장된 것은 다시 만들지 않는다고 지침에 적혀 가고, 끝나면 상태가 done이 된다
    const second = scriptedModel([
      { tools: [{ name: "set_housing_plan", input: args("set_housing_plan") }] },
      { tools: [{ name: "set_assembly_guide", input: args("set_assembly_guide") }] },
      { text: "Done.\n\n설계가 준비됐어요. 3D를 확인하고 '빌드 시작'을 눌러 주세요." }
    ]);
    setWebAiModelFactory(() => second);
    const resumed = await say(web.token, { projectId: web.projectId, text: "설계를 이어서 만들어 주세요.", channel: "main", instruction: true });
    const note = second.calls[0].system.map((b) => b.text).join("\n");
    expect(note).toContain("# 이어서 하기");
    expect(note).toContain("앞선 턴에서 이미 저장된 것: 완성품 모양, 설계도와 어림 비용, 회로");
    expect(note).toContain("하우징(set_housing_plan) → 조립 가이드(set_assembly_guide)");
    const end = resumed.events.find((e) => e.type === "done").text as string;
    expect(end).toBe("설계가 준비됐어요. 3D를 확인하고 '빌드 시작'을 눌러 주세요.");
    expect((await getProjectAs(web))!.designRun).toMatchObject({ state: "done", left: [] });
  });

  it("설계 받기: 잔액이 최소 비용에 못 미치면 시작하지 않고 한 줄로 알린다", async () => {
    const s = await seed();
    const web = await person("설계 잔액");
    const args = (tool: string) => JSON.parse(JSON.stringify(s.calls.find((c) => c.tool === tool)!.args).replaceAll("$PROJECT", web.projectId));
    expect((await mcp(web.token, "set_project_scope", args("set_project_scope"))).isError).toBeFalsy();
    expect((await pressBuildStart(web.token, web.projectId)).status).toBe(200);
    await ensureStartCredit(web.userId);
    await addCredit(web.userId, -0.7, "시험", "operator");
    const model = scriptedModel([{ text: "네." }]);
    setWebAiModelFactory(() => model);
    const refused = await say(web.token, { projectId: web.projectId, text: "설계를 만들어 주세요", channel: "main", instruction: true });
    expect(refused.status).toBe(402);
    expect(refused.sent.code).toBe("credit_short");
    expect(refused.sent.error).toContain("설계 받기에 드는 최소 비용");
    expect(refused.sent.error).toContain("비용은 들지 않았어요");
    expect(model.calls).toHaveLength(0);
    expect((await balanceOf(web.userId)).balanceUsd).toBeCloseTo(0.3, 6);
  });

  it("사람만 하는 일을 모델이 부르려 해도 실행되지 않는다", async () => {
    const web = await person("승인 시도");
    setWebAiModelFactory(() => scriptedModel([
      { tools: [{ name: "approve_circuit", input: { projectId: web.projectId } }, { name: "enter_workshop", input: { projectId: web.projectId } }] },
      (request) => {
        const results = request.messages.at(-1)!.content as Array<{ content: string; is_error?: boolean }>;
        expect(results.every((r) => r.is_error && r.content.includes("알 수 없는 도구"))).toBe(true);
        return { text: "승인은 화면의 버튼으로 직접 해 주세요." };
      }
    ]));
    const { events } = await say(web.token, { projectId: web.projectId, text: "회로 승인해 줘", channel: "main" });
    expect(events.find((e) => e.type === "done").text).toContain("버튼");
    const project = (await getProjectAs(web))!;
    expect(project.workflow?.phase ?? "brainstorm").toBe("brainstorm");
  });

  it("도구 호출 상한에 닿으면 도구를 멈추고 답을 쓴 뒤, 이어서 하는 법을 알린다", async () => {
    vi.stubEnv("WEB_AI_MAX_TOOL_CALLS", "3");
    const web = await person("상한");
    setWebAiModelFactory(() => scriptedModel([{ tools: [{ name: "get_project", input: { projectId: web.projectId } }, { name: "get_checklist", input: { projectId: web.projectId } }] }]));
    const { events } = await say(web.token, { projectId: web.projectId, text: "계속 봐 주세요", channel: "main" });
    vi.stubEnv("WEB_AI_MAX_TOOL_CALLS", "");
    expect(events.find((e) => e.type === "usage").stopped).toBe("tools");
    expect(events.find((e) => e.type === "done").text).toContain("'이어서 하기'를 누르면");
    expect(events.find((e) => e.type === "done").text).not.toContain("이어서 할까요");
  });

  it("비용 상한과 시간 상한도 사람에게 넘긴다", async () => {
    const { user } = await createUser("고리", true);
    const context = { user, dashboardUrl: `${ORIGIN}/` };
    const forever = scriptedModel([{ tools: [{ name: "list_projects", input: {} }], usage: { input: 2000, output: 2000 } }]);
    const base = { model: forever, price: PRICE, system: [{ type: "text" as const, text: "x" }], tools: toolList(), history: [], user: "안녕", context, onDelta: () => {}, onStatus: () => {} };
    const budget = await runToolLoop({ ...base, limits: { maxToolCalls: 100, maxUsd: 0.2, maxMs: 60_000, maxTokensPerCall: 4000 } });
    expect(budget.stopped).toBe("budget");
    expect(budget.usd).toBeLessThanOrEqual(0.2);
    let clock = 0;
    const timed = await runToolLoop({ ...base, now: () => (clock += 40_000), limits: { maxToolCalls: 100, maxUsd: 10, maxMs: 60_000, maxTokensPerCall: 4000 } });
    expect(timed.stopped).toBe("time");
  });

  it("잔액이 모자라면 턴을 시작하기 전에 막고 쉬운 말로 두 길을 알린다", async () => {
    const web = await person("잔액 없음");
    let called = 0;
    setWebAiModelFactory(() => scriptedModel([() => { called++; return { text: "x" }; }]));
    const start = await balanceOf(web.userId);
    if (!start.startGrantedAt) await say(web.token, { projectId: web.projectId, text: "처음", channel: "main" });
    const now = await balanceOf(web.userId);
    await addCredit(web.userId, -now.balanceUsd, "시험: 잔액 비우기", "operator");
    called = 0;
    const { status, sent } = await say(web.token, { projectId: web.projectId, text: "이어서 해 주세요", channel: "main" });
    expect(status).toBe(402);
    expect(sent.code).toBe("credit_exhausted");
    expect(sent.error).toContain("충전은 곧 열려요");
    expect(sent.error).toContain("커넥터");
    expect(sent.error).toContain("연결 앱");
    expect(called).toBe(0);
    // 운영자가 더해 주면 다시 된다 (결제도 이 함수 하나를 부른다)
    await addCredit(web.userId, 0.5, "운영자가 더함", "operator");
    expect((await say(web.token, { projectId: web.projectId, text: "다시", channel: "main" })).status).toBe(200);
  });

  it("운영자 전체 상한에 닿으면 새 턴을 막고 운영자가 볼 기록을 남긴다", async () => {
    const web = await person("전체 상한");
    setWebAiModelFactory(() => scriptedModel([{ text: "네" }]));
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", "0.01");
    const { status, sent } = await say(web.token, { projectId: web.projectId, text: "안녕하세요", channel: "main" });
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", "");
    expect(status).toBe(503);
    expect(sent.code).toBe("spend_cap");
    expect(sent.error).toContain("내일");
    const summary = await spendSummary();
    expect(summary.alerts[0]).toMatchObject({ kind: "day_cap" });
  });

  it("잔액이 적을 때: 도구만 쓰다 금액에 닿으면 도구를 멈추고 답을 쓴다(답 없는 턴으로 돈만 나가지 않는다). 받는 값은 남은 잔액을 넘지 않는다", async () => {
    const web = await person("잔액 조금 남음");
    await ensureStartCredit(web.userId);
    const all = (await balanceOf(web.userId)).balanceUsd;
    await addCredit(web.userId, -(all - 0.3), "시험", "operator");
    // 첫 호출이 프로젝트만 읽고(답 없음) 남은 잔액을 거의 다 쓴다: 다음 호출은 도구 없이 답을 쓰는 마지막 호출이다
    setWebAiModelFactory(() => scriptedModel([{ tools: [{ name: "get_project", input: { projectId: web.projectId } }], usage: { input: 140_000, output: 500 } }, { text: "여기까지 읽었어요." }]));
    const { status, events } = await say(web.token, { projectId: web.projectId, text: "이어서 해 주세요", channel: "main" });
    expect(status).toBe(200);
    const answer = events.filter((e) => e.type === "done" || e.type === "result").at(-1)?.text ?? JSON.stringify(events.at(-1));
    expect(answer).toContain("여기까지 읽었어요.");
    expect((await balanceOf(web.userId)).balanceUsd).toBeGreaterThanOrEqual(0);
    // 그 마지막 호출마저 실패하면 답이 없는 턴이다: 받지 않는다
    const left = (await balanceOf(web.userId)).balanceUsd;
    setWebAiModelFactory(() => scriptedModel([{ tools: [{ name: "get_project", input: { projectId: web.projectId } }], usage: { input: 1000, output: 100 } }, { fail: "overloaded" }]));
    await say(web.token, { projectId: web.projectId, text: "이어서 해 주세요", channel: "main" });
    expect((await balanceOf(web.userId)).balanceUsd).toBeCloseTo(left, 6);
  });

  it("자리가 없을 때 설계 받기는 줄을 선다: 프로젝트에 남아 다시 열어도 보이고, 자리가 나면 서버가 스스로 시작한다", async () => {
    const web = await person("자리 없음");
    await mcp(web.token, "set_project_scope", JSON.parse(JSON.stringify((await seed()).calls.find((c) => c.tool === "set_project_scope")!.args).replaceAll("$PROJECT", web.projectId)));
    await pressBuildStart(web.token, web.projectId);
    const alertsBefore = (await spendSummary()).alerts.length;
    setWebAiModelFactory(() => scriptedModel([{ text: "네" }]));
    const base = await spendSummary();
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", String(base.today + base.reserved + 5));
    const other = await reserve("someone-else", 4.6, new Date(), { expectSec: 200 });
    const { status, sent } = await say(web.token, { projectId: web.projectId, text: BUILD_CONTINUE_TEXT, channel: "main", instruction: true, button: true });
    // 거절이 아니라 '줄 섬'이다. 운영자 기록은 남기지 않는다
    expect(status).toBe(202);
    expect(sent.queued).toBe(true);
    expect((await spendSummary()).alerts).toHaveLength(alertsBefore);
    // 줄 선 사실이 프로젝트에 있다: 화면을 닫았다 열어도, 다른 기기에서도 같은 것을 본다
    const stored = (await getProjectAs(web)) as LocalProject;
    expect(stored.designRun).toMatchObject({ state: "queued", ahead: 1 });
    expect(primaryFor(stored, "imagine")).toMatchObject({ label: "설계 대기 중", disabled: true, why: "앞에 1건 · 약 4분" });
    expect(whereLine(stored, "imagine")).toBe("설계 대기");
    // 누른 것은 대화에 '누른 것 한 줄'로 남는다(사람의 말풍선이 아니다)
    const pressed = stored.messages.filter((m) => m.text === BUILD_CONTINUE_TEXT);
    expect(pressed).toHaveLength(1);
    expect(actionLine(pressed[0])).toBe("설계 받기");
    // 자리가 아직 없으면 줄에 그대로 있다
    expect(await tryQueuedNow(web.projectId)).toEqual({ state: "queued" });
    // 서버가 다시 켜져 줄이 메모리에서 사라져도, 화면이 열려 있으면 다시 세운다
    resetDesignQueue();
    expect(queuedProjects()).toEqual([]);
    const kicked = await (await kickRoute(post(`/api/projects/${web.projectId}/design-queue`, {}, cookie(web.token)), { params: Promise.resolve({ id: web.projectId }) })).json();
    expect(kicked.state).toBe("queued");
    expect(queuedProjects()).toEqual([web.projectId]);
    // 자리가 나면 사람이 다시 누르지 않아도 시작한다. 내 말이 한 번 더 찍히지 않는다
    await settle(other, 0);
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", "");
    const started = await tryQueuedNow(web.projectId);
    expect(started.state).toBe("started");
    await serverTurnDone(started.jobId!);
    const after = (await getProjectAs(web)) as LocalProject;
    expect(after.designRun?.state).not.toBe("queued");
    expect(after.messages.filter((m) => m.role === "user" && m.text === BUILD_CONTINUE_TEXT)).toHaveLength(1);
    expect(queuedProjects()).toEqual([]);
  });

  it("줄을 선 뒤 잔액이 모자라게 되면 줄에서 빼고, 까닭 한 줄과 함께 다시 누를 수 있게 돌려놓는다. 보통의 말은 줄을 서지 않고 전처럼 알린다", async () => {
    const web = await person("줄에서 빠짐");
    await mcp(web.token, "set_project_scope", JSON.parse(JSON.stringify((await seed()).calls.find((c) => c.tool === "set_project_scope")!.args).replaceAll("$PROJECT", web.projectId)));
    await pressBuildStart(web.token, web.projectId);
    setWebAiModelFactory(() => scriptedModel([{ text: "네" }]));
    const base = await spendSummary();
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", String(base.today + base.reserved + 4.65));
    const other = await reserve("someone-else-2", 4.6);
    const typed = await say(web.token, { projectId: web.projectId, text: "안녕하세요", channel: "main" });
    expect(typed.status).toBe(503);
    expect(typed.sent.code).toBe("spend_wait");
    expect(typed.sent.retryAfterSec).toBeGreaterThan(0);
    expect((await say(web.token, { projectId: web.projectId, text: BUILD_CONTINUE_TEXT, channel: "main", instruction: true, button: true })).status).toBe(202);
    const all = (await balanceOf(web.userId)).balanceUsd;
    await addCredit(web.userId, -all, "시험", "operator");
    await settle(other, 0);
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", "");
    expect((await tryQueuedNow(web.projectId)).state).toBe("none");
    const after = (await getProjectAs(web)) as LocalProject;
    expect(after.designRun).toMatchObject({ unstarted: true });
    expect(primaryFor(after, "imagine")).toMatchObject({ label: "설계 받기", disabled: false });
    expect(after.messages.at(-1)!.text).toContain("'설계 받기'를 다시 눌러 주세요");
  });

  it("여러 사람이 함께 쓸 때: 자리는 턴이 낼 수 있는 가장 큰 금액이 아니라 보통 쓰는 금액으로 견준다", async () => {
    const base = await spendSummary();
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", String(base.today + base.reserved + 20));
    const now = new Date();
    // 설계 받기 한 건이 낼 수 있는 가장 큰 금액은 4달러쯤, 보통은 1.75달러쯤이다. 예전 규칙(가장 큰 금액끼리)으로는 다섯 건에서 막혔다
    const tickets: string[] = [];
    for (let i = 0; i < 8; i += 1) tickets.push(await reserve(`together-${i}`, 4, now, { expectUsd: 1.75, expectSec: 200 }));
    expect(tickets).toHaveLength(8);
    // 계정당 한 번에 한 턴은 그대로다
    await expect(reserve("together-0", 4, now, { expectUsd: 1.75 })).rejects.toMatchObject({ code: "busy" });
    // 보통 쓰는 금액으로도 상한을 넘으면 그때 줄을 선다: 앞에 몇 건, 약 몇 분
    for (let i = 8; i < 11; i += 1) tickets.push(await reserve(`together-${i}`, 4, now, { expectUsd: 1.75, expectSec: 200 }));
    await expect(reserve("together-late", 4, now, { expectUsd: 1.75 })).rejects.toMatchObject({ code: "spend_wait" });
    for (const ticket of tickets) await settle(ticket, 0);
    vi.stubEnv("WEB_AI_SPEND_CAP_DAY_USD", "");
  });

  it("설계 받기를 눌렀는데 설계가 돌지 않으면(시작 기록이 없거나 오래 멈췄다) '설계 중'으로 두지 않는다", async () => {
    const web = await person("멈춘 설계");
    await mcp(web.token, "set_project_scope", JSON.parse(JSON.stringify((await seed()).calls.find((c) => c.tool === "set_project_scope")!.args).replaceAll("$PROJECT", web.projectId)));
    await pressBuildStart(web.token, web.projectId);
    const p = (await getProjectAs(web)) as LocalProject;
    expect(designStalled(p)).toBe(true);
    expect(primaryFor(p, "imagine")).toMatchObject({ label: "설계 받기", act: "resume", disabled: false });
    const running = { ...p, designRun: { state: "running" as const, left: ["완성품 형태"], at: new Date().toISOString() } };
    expect(designStalled(running)).toBe(false);
    expect(whereLine(running, "imagine")).toBe("설계 중");
    expect(designStalled(running, Date.now() + DESIGN_RUN_STALE_MS + 1000)).toBe(true);
  });

  it("계정당 한 번에 한 턴, 짧은 시간에 너무 많이는 못 한다", async () => {
    const ticket = await reserve("u-rate", 0);
    await expect(reserve("u-rate", 0)).rejects.toMatchObject({ code: "busy" });
    await settle(ticket, 0);
    vi.stubEnv("WEB_AI_TURNS_PER_10MIN", "2");
    await settle(await reserve("u-rate", 0), 0);
    const third = reserve("u-rate", 0);
    await expect(third).rejects.toBeInstanceOf(SpendDenied);
    await expect(third).rejects.toMatchObject({ code: "rate_limited" });
    vi.stubEnv("WEB_AI_TURNS_PER_10MIN", "");
  });

  describe("쉬었다 돌아온 턴 (공용 캐시가 식어 있다) — 실제 운영 값표로", () => {
    // 밖에서 써 본 사람이 겪은 일: 쉬었다 돌아오니 대장의 턴이 매번 "이번 답에 쓸 수 있는 비용만큼 썼어요 (도구 0번 · 약 0원). 이어서 할까요?"로
    // 바로 끝났다. 잔액은 2,900원쯤 남아 있었다. 첫 호출의 어림에 공용 앞부분을 새로 쓰는 값(1시간 캐시, 입력의 2배)이 들어가
    // 한 턴 상한(1달러)을 넘었기 때문이다. 공용 앞부분을 쓰는 값은 운영자 몫이라 사용자의 어림·상한·잔액과 견주지 않는다.
    const OPS = { input: 4, output: 20, cacheRead: 0.2, cacheWrite: 5 };
    const useOps = () => { vi.stubEnv("WEB_AI_PRICE_INPUT_PER_M", String(OPS.input)); vi.stubEnv("WEB_AI_PRICE_OUTPUT_PER_M", String(OPS.output)); vi.stubEnv("WEB_AI_PRICE_CACHE_READ_PER_M", String(OPS.cacheRead)); vi.stubEnv("WEB_AI_PRICE_CACHE_WRITE_PER_M", String(OPS.cacheWrite)); };
    afterEach(() => { vi.stubEnv("WEB_AI_PRICE_INPUT_PER_M", String(PRICE.input)); vi.stubEnv("WEB_AI_PRICE_OUTPUT_PER_M", String(PRICE.output)); vi.stubEnv("WEB_AI_PRICE_CACHE_READ_PER_M", String(PRICE.cacheRead)); vi.stubEnv("WEB_AI_PRICE_CACHE_WRITE_PER_M", String(PRICE.cacheWrite)); vi.stubEnv("WEB_AI_MAX_TURN_USD", ""); });

    it("캐시가 식어 있고 잔액이 2달러, 상한은 기본값: 턴이 돈다. 사용자는 자기 몫만 낸다", async () => {
    // 이 테스트는 공용 읽기를 사용자가 내던 예전 나눔(WEB_AI_SHARED_READS=user)을 본다. 기본(operator)은 tests/web-ai-shared-reads.test.ts
    process.env.WEB_AI_SHARED_READS = "user";
      useOps();
      const p = await person("쉬었다 옴");
      await ensureStartCredit(p.userId);
      await addCredit(p.userId, 1, "시험", "operator");
      expect((await balanceOf(p.userId)).balanceUsd).toBe(2);
      // 이 값표로 공용 앞부분을 새로 쓰는 값만 해도(어림) 한 턴 상한의 절반을 넘는다. 실제 토큰으로는 상한을 넘는다(11만 8천 × 8달러 = 0.94달러, 줄이기 전 1.44달러).
      const prefix = await sharedPrefixEstimate({ user: { id: p.userId, name: "쉬었다 옴" } as never, dashboardUrl: `${ORIGIN}/` });
      expect(prefix * OPS.input * 2 / 1e6).toBeGreaterThan(0.5);
      const cold = { input: 0, output: 1200, cacheRead: 0, cacheWrite: 122_000, cacheWrite1h: 118_000 };
      const warm = { input: 0, output: 900, cacheRead: 123_000, cacheWrite: 2500 };
      const model = scriptedModel([{ tools: [{ name: "get_project", input: { projectId: p.projectId } }], usage: cold }, { text: "이어서 할게요. 지금은 아이디어를 정리하는 단계예요.", usage: warm }]);
      setWebAiModelFactory(() => model);
      const sharedBefore = (await spendSummary()).sharedToday;
      const { status, events } = await say(p.token, { projectId: p.projectId, text: "이어서 해 주세요", channel: "main" });
      expect(status).toBe(200);
      expect(model.calls).toHaveLength(2);
      const done = events.find((e) => e.type === "done").text as string;
      expect(done).toContain("아이디어를 정리하는 단계");
      expect(done).not.toContain("이번 답에 쓸 수 있는 비용만큼");
      expect(done).not.toContain("이어서 할까요");
      // 사용자 몫: 공용 앞부분은 읽는 값으로, 내 대화와 출력은 그대로
      const mine = (118_000 * OPS.cacheRead + 4000 * OPS.cacheWrite + 1200 * OPS.output + 123_000 * OPS.cacheRead + 2500 * OPS.cacheWrite + 900 * OPS.output) / 1e6;
      expect(events.find((e) => e.type === "usage").usd).toBeCloseTo(mine, 6);
      expect(mine).toBeLessThan(0.13);
      expect((await balanceOf(p.userId)).balanceUsd).toBeCloseTo(2 - mine, 6);
      // 운영자 몫은 공용 캐시 쓰기로
      expect((await spendSummary()).sharedToday - sharedBefore).toBeCloseTo(118_000 * (OPS.input * 2 - OPS.cacheRead) / 1e6, 6);
    });

    it("예전 방식(공용 앞부분을 쓰는 값까지 사용자의 어림에 넣기)이면 같은 턴이 모델을 한 번도 부르지 못한다", async () => {
      const p = await person("예전 방식");
      const context = { user: { id: p.userId, name: "예전 방식" } as never, dashboardUrl: `${ORIGIN}/` };
      // 그때의 모양 그대로: 줄이기 전의 앞부분(묶음 끔), 첫 호출을 1시간 캐시 쓰기 값(입력의 2배)으로 어림, 한 턴 상한은 기본값(1달러)
      vi.stubEnv("WEB_AI_TOOL_GROUPS", "off");
      const system = await systemBlocks(context, { projectId: p.projectId, projectName: null, channel: "main", mode: "work" });
      const tools = toolList();
      vi.stubEnv("WEB_AI_TOOL_GROUPS", "");
      expect(turnLimits().maxUsd).toBe(1);
      const base = { price: { ...OPS, cacheWrite: 8 }, system, tools, history: [], user: "이어서 해 주세요", context, limits: turnLimits(), onDelta: () => {}, onStatus: () => {} };
      const old = scriptedModel([{ text: "네." }]);
      const stuck = await runToolLoop({ ...base, model: old, sharedPrefix: false });
      expect(stuck).toMatchObject({ stopped: "budget", rounds: 0, usd: 0 });
      expect(stuck.needUsd).toBeGreaterThan(1);
      expect(old.calls).toHaveLength(0);
      const now = scriptedModel([{ text: "네." }]);
      const runs = await runToolLoop({ ...base, model: now, sharedPrefix: true });
      expect(runs.stopped).toBeNull();
      expect(now.calls).toHaveLength(1);
    });

    it("정말 시작할 수 없으면 왜 그런지와 할 수 있는 것을 말한다. '이어서 할까요?'를 되풀이하지 않는다", async () => {
      useOps();
      const p = await person("잔액 조금");
      await ensureStartCredit(p.userId);
      await addCredit(p.userId, -0.95, "시험", "operator");
      const model = scriptedModel([{ text: "네." }]);
      setWebAiModelFactory(() => model);
      // 잔액이 모자라면 턴을 열지 않고 바로 알린다(답 글로 흘려보내지 않는다). 화면은 '잔액 부족'과 할 일 하나를 보인다.
      const first = await say(p.token, { projectId: p.projectId, text: "안녕하세요", channel: "main" });
      expect(first.status).toBe(402);
      expect(first.sent.code).toBe("credit_short");
      expect(model.calls).toHaveLength(0);
      const text = first.sent.error as string;
      expect(text).toContain("남은 잔액(약 70원)이 이번 답을 시작하는 데 필요한 금액");
      expect(text).toContain("내 AI를 연결하면");
      expect(text).not.toContain("이어서 할까요");
      expect(text).not.toContain("이번 답에 쓸 수 있는 비용만큼");
      expect((await balanceOf(p.userId)).balanceUsd).toBeCloseTo(0.05, 6);
      // 잔액은 넉넉한데 한 번의 답 상한(운영 설정)이 첫 호출보다 작을 때: 사람 탓이 아니라고 말하고 운영자에게 알린다
      await addCredit(p.userId, 5, "시험", "operator");
      vi.stubEnv("WEB_AI_MAX_TURN_USD", "0.05");
      const second = await say(p.token, { projectId: p.projectId, text: "안녕하세요", channel: "main" });
      const capText = second.events.find((e) => e.type === "done").text as string;
      expect(capText).toContain("한 번의 답에 쓸 수 있는 비용");
      expect(capText).toContain("운영자에게 알림을 남겼어요");
      expect(capText).not.toContain("이어서 할까요");
      expect(model.calls).toHaveLength(0);
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect((await spendSummary()).alerts.some((alert) => alert.detail.includes("턴을 시작하지 못했어요"))).toBe(true);
    });
  });

  it("캐시가 식어 있던 첫 턴: 공용 캐시 쓰기는 운영자가 내고, 시작 한도 1달러인 새 계정도 답을 받는다", async () => {
    // 이 테스트는 공용 읽기를 사용자가 내던 예전 나눔(WEB_AI_SHARED_READS=user)을 본다. 기본(operator)은 tests/web-ai-shared-reads.test.ts
    process.env.WEB_AI_SHARED_READS = "user";
    const p = await person("첫 턴");
    expect((await ensureStartCredit(p.userId)).balanceUsd).toBe(1);
    // 실제로 잰 첫 턴의 모양: 앞부분 1시간 쓰기 180,000 + 이 사람의 대화 5분 쓰기 4,800 + 출력 1,850.
    // 예전에는 이 값 전부(이 값표로 0.75달러쯤, 운영 값표로 1.5달러)가 이 사람의 잔액에서 빠졌다.
    const cold = { input: 0, output: 1850, cacheRead: 0, cacheWrite: 184_800, cacheWrite1h: 180_000 };
    setWebAiModelFactory(() => scriptedModel([{ text: "안녕하세요, 무엇을 만들어 볼까요?", usage: cold }]));
    const spentBefore = await spendSummary();
    const { status, events } = await say(p.token, { projectId: p.projectId, text: "안녕하세요", channel: "main" });
    expect(status).toBe(200);
    expect(events.find((e) => e.type === "done").text).toContain("무엇을 만들어 볼까요");
    const mine = (180_000 * PRICE.cacheRead + 4800 * PRICE.cacheWrite + 1850 * PRICE.output) / 1e6;
    const operator = 180_000 * (PRICE.input * 2 - PRICE.cacheRead) / 1e6;
    expect(mine + operator).toBeCloseTo(costUsd(PRICE, cold), 6);
    // 화면의 "이번 답"과 잔액에서 빠진 금액은 사용자 몫이다
    expect(events.find((e) => e.type === "usage").usd).toBeCloseTo(mine, 6);
    const after = await balanceOf(p.userId);
    expect(after.balanceUsd).toBeCloseTo(1 - mine, 6);
    expect(after.lines.at(-1)).toMatchObject({ kind: "turn", tokens: { cacheWrite: 184_800, cacheWrite1h: 180_000, sharedWrite: 180_000, sharedWrite1h: 180_000 } });
    expect(after.lines.at(-1)!.usd).toBeCloseTo(-mine, 6);
    // 운영자 장부에는 실제 금액 전부가, 그 가운데 운영자 몫은 공용 캐시 쓰기로 보인다
    const spent = await spendSummary();
    expect(spent.today - spentBefore.today).toBeCloseTo(mine + operator, 6);
    expect(spent.sharedToday - spentBefore.sharedToday).toBeCloseTo(operator, 6);
    expect(spent.sharedMonth - spentBefore.sharedMonth).toBeCloseTo(operator, 6);
    // 나눠 보기(내 계정·운영자): 조각의 합이 뺀 금액, 운영자 몫은 따로
    const report = usageReport(after.lines, () => PRICE);
    expect(report.totalUsd).toBeCloseTo(mine, 6);
    expect(report.sharedUsd).toBeCloseTo(operator, 6);
    // 데워진 다음 턴은 같은 금액이다
    setWebAiModelFactory(() => scriptedModel([{ text: "네.", usage: { input: 0, output: 1850, cacheRead: 180_000, cacheWrite: 4800 } }]));
    const next = await say(p.token, { projectId: p.projectId, text: "좋아요", channel: "main" });
    expect(next.events.find((e) => e.type === "usage").usd).toBeCloseTo(mine, 6);
  });

  it("모델이 중간에 실패해 답이 없으면 사람에게 받지 않고(운영자가 낸다), 그렇다고 알린다", async () => {
    const web = await person("실패");
    setWebAiModelFactory(() => scriptedModel([{ tools: [{ name: "get_project", input: { projectId: web.projectId } }], usage: { input: 1000, output: 200 } }, { fail: "overloaded" }]));
    await say(web.token, { projectId: web.projectId, text: "처음", channel: "main" }).catch(() => null);
    const before = (await balanceOf(web.userId)).balanceUsd;
    setWebAiModelFactory(() => scriptedModel([{ tools: [{ name: "get_project", input: { projectId: web.projectId } }], usage: { input: 1000, output: 200 } }, { fail: "overloaded" }]));
    const { events } = await say(web.token, { projectId: web.projectId, text: "다시 해 주세요", channel: "main" });
    expect(events.at(-1)).toMatchObject({ type: "error", code: "web_ai_failed" });
    expect(events.at(-1).message).toContain("비용을 받지 않았어요");
    expect(events.find((e) => e.type === "usage").usd).toBe(0);
    expect((await balanceOf(web.userId)).balanceUsd).toBeCloseTo(before, 6);
  });
});

describe("쓰는 길 정하기", () => {
  it("새로 가입한 계정은 웹 안의 AI가 켜지고 시작 한도 1달러를 한 번 받는다", async () => {
    const user = await createAccount({ name: "새 사람", email: `new-${Date.now()}@example.com`, auth: "password", emailVerified: true, passwordHash: "x", keys: {}, consent: { termsVersion: "t", privacyVersion: "p", ageConfirmed: true, agreedAt: new Date().toISOString() } });
    const account = (await accountById(user.id))!;
    expect(account.webAi).toBe(true);
    expect(account.aiPath).toBe("web");
    expect(account.credit).toMatchObject({ balanceUsd: 1, spentUsd: 0 });
    expect(account.credit!.lines).toHaveLength(1);
    expect(account.credit!.lines[0]).toMatchObject({ kind: "start", usd: 1, balanceUsd: 1 });
  });

  it("'내 AI로 쓸게요'를 고르면 서버가 답하지 않고 연결을 안내한다", async () => {
    const web = await person("내 AI");
    await updateUser(web.userId, {});
    const { changeAccount } = await import("../apps/web/lib/users");
    await changeAccount(web.userId, (record) => { record.aiPath = "own"; });
    let called = 0;
    setWebAiModelFactory(() => scriptedModel([() => { called++; return { text: "x" }; }]));
    const { status, sent } = await say(web.token, { projectId: web.projectId, text: "안녕", channel: "main" });
    expect(status).toBe(409);
    expect(sent.code).toBe("offline");
    expect(called).toBe(0);
    const s = await (await statusRoute(new NextRequest(`${ORIGIN}/api/helper/status`, { headers: cookie(web.token) }))).json();
    expect(s.path).toBe("own");
  });

  it("계정 화면에서 길을 바꾸고, 잔액 줄(언제·무엇에·얼마·남은 잔액)을 본다", async () => {
    const web = await person("길 바꾸기");
    const own = await (await pathPost(post("/api/me/ai-path", { path: "own" }, cookie(web.token)))).json();
    expect(own).toMatchObject({ path: "own", webAi: { chosen: false } });
    const back = await (await pathPost(post("/api/me/ai-path", { path: "web" }, cookie(web.token)))).json();
    expect(back.path).toBe("server");
    const view = await (await pathGet(new NextRequest(`${ORIGIN}/api/me/ai-path`, { headers: cookie(web.token) }))).json();
    expect(view.lines[0]).toMatchObject({ kind: "start", what: "가입 시작 한도", usd: 1, balanceUsd: 1 });
    expect(view.lines[0].at).toBeTruthy();
    // 운영자가 막은 계정은 웹 안의 AI를 고를 수 없다
    const blocked = await person("막힘", false);
    expect((await pathPost(post("/api/me/ai-path", { path: "web" }, cookie(blocked.token)))).status).toBe(403);
  });

  it("상태에 지금 길과 남은 잔액(원 어림)이 보인다", async () => {
    const web = await person("상태");
    const s = await (await statusRoute(new NextRequest(`${ORIGIN}/api/helper/status`, { headers: cookie(web.token) }))).json();
    expect(s.path).toBe("server");
    expect(s.webAi).toMatchObject({ allowed: true, chosen: true, balanceUsd: 1, balanceKrw: 1400, started: true });
  });
});

async function getProjectAs(p: { token: string; userId: string; projectId: string }) {
  const { vaultFor, withVault } = await import("../apps/web/lib/vault");
  return withVault(vaultFor(p.token, p.userId), () => getProject(p.projectId));
}
