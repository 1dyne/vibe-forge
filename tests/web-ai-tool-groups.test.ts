import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { GUIDE_PARTS, SERVER_INSTRUCTIONS, TOOLS, WEB_SERVER_INSTRUCTIONS, callTool, guideDocument, toolVisible } from "../apps/web/lib/mcp-tools";
import { BUILD_GATED_TOOLS } from "../apps/web/lib/analysis";
import { getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { JO_TOOLS } from "../apps/web/lib/web-ai/jo-turn";
import { runToolLoop } from "../apps/web/lib/web-ai/loop";
import { scriptedModel, type ModelRequest } from "../apps/web/lib/web-ai/model";
import { prefixEstimate } from "../apps/web/lib/web-ai/prefix-budget";
import { INSTRUCTION_NOTE, guideText, systemBlocks, toolList, volatileNote } from "../apps/web/lib/web-ai/prompt";
import { LOAD_TOOL, TOOL_GROUPS, USE_TOOL, deferredToolNames, groupIndex, loadGroups, realCall } from "../apps/web/lib/web-ai/tool-groups";

// 가끔 쓰는 도구 묶음: 앞부분에서 빠진 도구와 규칙을 load_tools로 읽고 use_tool로 부른다.
// 모델 자리는 scriptedModel로 흉내 낸다. 실제 API는 부르지 않는다.
const ORIGIN = "https://forge.example";
let folder: string;

beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-tool-groups-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-tool-groups-0123456789a");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
afterEach(() => { delete process.env.WEB_AI_TOOL_GROUPS; });

async function person(name: string) {
  const { user, token } = await createUser(name, true);
  const context = { user, dashboardUrl: `${ORIGIN}/` };
  const seed = JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ args: Record<string, unknown> }> };
  const created = await withVault(vaultFor(token, user.id), () => callTool("create_project", seed.calls[0].args, context));
  return { user, token, context, projectId: (created.structuredContent as { id: string }).id };
}
const limits = { maxToolCalls: 16, maxUsd: 50, maxMs: 60_000, maxTokensPerCall: 4000 };
const price = { input: 2, output: 10, cacheRead: 0.1, cacheWrite: 2.5 };
const resultsOf = (request: ModelRequest) => request.messages.filter((m) => m.role === "user" && Array.isArray(m.content)).flatMap((m) => m.content as Array<{ type: string; content?: string; is_error?: boolean }>).filter((b) => b.type === "tool_result");

describe("묶음의 짜임", () => {
  it("묶음의 도구는 모두 웹 안의 AI가 쓸 수 있는 진짜 도구이고, 두 묶음에 겹쳐 있지 않다", () => {
    const names = TOOL_GROUPS.flatMap((group) => group.tools);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(TOOLS.some((tool) => tool.name === name && toolVisible(tool, "web")), name).toBe(true);
    expect(new Set(TOOL_GROUPS.map((group) => group.id)).size).toBe(TOOL_GROUPS.length);
  });

  it("앞부분의 도구 목록에는 묶음의 도구가 없고, 읽는 도구와 부르는 도구가 있다. 나머지는 커넥터와 같은 도구다", () => {
    const list = toolList().map((tool) => tool.name);
    const deferred = deferredToolNames();
    expect(deferred.size).toBeGreaterThan(30);
    for (const name of deferred) expect(list).not.toContain(name);
    expect(list).toContain(LOAD_TOOL);
    expect(list).toContain(USE_TOOL);
    const all = TOOLS.filter((tool) => tool.name !== "dalgeurak_guide" && toolVisible(tool, "web")).map((tool) => tool.name);
    expect([...list.filter((name) => name !== LOAD_TOOL && name !== USE_TOOL), ...deferred].sort()).toEqual(all.sort());
    // 캐시 표시는 그대로 마지막 도구에 하나
    expect(toolList().filter((tool) => tool.cache_control)).toHaveLength(1);
    expect(toolList().at(-1)!.cache_control).toBeTruthy();
  });

  it("설계의 뼈대가 되는 도구와 흔한 흐름의 도구는 묶음에 넣지 않는다(도구 목록에 그대로 있다)", () => {
    const deferred = deferredToolNames();
    const core = ["get_project", "create_project", "set_project_scope", "record_reference", "set_maker_profile", "get_checklist", "find_part_cards", "set_product_form", "set_build_plan", "submit_circuit", "set_housing_options", "set_housing_plan", "set_precise_mockup", "set_assembly_guide", "set_shape_record", "show_concept", "set_work_board", "update_work_card", "report_progress", "record_known", "record_part_source", "research_brief", "set_safety_review", "set_test_plan", "get_build_guide", "code_edit", "code_compile", "log_dev_progress", ...JO_TOOLS];
    for (const name of core) expect(deferred.has(name), name).toBe(false);
    // 조립 설명서 턴이 차례로 부르는 도구도 전부 도구 목록에 있다
    for (const name of INSTRUCTION_NOTE.match(/\b[a-z]+(?:_[a-z]+)+\b/g) ?? []) if (TOOLS.some((tool) => tool.name === name)) expect(deferred.has(name), name).toBe(false);
  });

  it("묶음의 규칙은 앞부분의 지침에서 빠지고, 색인이 그 자리를 알려 준다", async () => {
    const { context } = await person("지침");
    const full = guideDocument(context);
    const web = await guideText(context);
    for (const group of TOOL_GROUPS) for (const part of group.guide) {
      expect(part.trim().length, group.id).toBeGreaterThan(40);
      expect(full, group.id).toContain(part);
      expect(web, group.id).not.toContain(part);
    }
    const [stable] = await systemBlocks(context, { projectId: null, projectName: null, channel: "main", mode: "work" });
    expect(stable.text).toContain(groupIndex());
    for (const group of TOOL_GROUPS) { expect(stable.text).toContain(`- ${group.id} (`); for (const name of group.tools) expect(groupIndex()).toContain(name); }
    // 커넥터에만 맞는 안내(다시 연결하기, Claude 프로젝트 지침)는 웹 안의 AI에게 주지 않는다
    expect(full).toContain("커넥터에서 달그락 대장간을 연결 해제");
    expect(stable.text).not.toContain("커넥터에서 달그락 대장간을 연결 해제");
    expect(stable.text).not.toContain("Claude 프로젝트 지침에 붙여넣으라고 안내한다");
    // 추가 질문: 무엇을 언제 묻는지는 남고 선택지는 get_checklist가 준다
    expect(full).toContain("caliper=버니어 캘리퍼스");
    expect(stable.text).not.toContain("caliper=버니어 캘리퍼스");
    expect(stable.text).toContain("- measureTools (extras · ");
    expect(stable.text).toContain("get_checklist를 불러 결과의 extraQuestions");
    const asker = await person("선택지");
    const checklist = await withVault(vaultFor(asker.token, asker.user.id), () => callTool("get_checklist", { projectId: asker.projectId }, asker.context));
    expect((checklist.structuredContent as { extraQuestions: string }).extraQuestions).toContain("버니어 캘리퍼스 (caliper)");
  });

  it("커넥터·연결 앱이 받는 글은 그대로다: 서버 안내와 사용 규칙에 묶음의 규칙이 다 들어 있다", async () => {
    const { context } = await person("커넥터");
    const guide = (await callTool("dalgeurak_guide", {}, context)).content.map((part) => part.text).join("\n");
    expect(guide).toBe(guideDocument(context));
    for (const part of Object.values(GUIDE_PARTS)) expect(guide).toContain(part);
    expect(guide).toContain(`현재 서버 도구 (${TOOLS.length}개)`);
    expect(SERVER_INSTRUCTIONS).toContain("처음 쓰거나 규칙이 헷갈리면 dalgeurak_guide를 먼저 호출한다.");
    expect(SERVER_INSTRUCTIONS).toContain("import_reference_build");
    // 웹 안의 AI의 서버 안내는 그 가운데 다른 자리에서 받는 줄만 빠진 것이다
    expect(WEB_SERVER_INSTRUCTIONS.length).toBeLessThan(SERVER_INSTRUCTIONS.length);
    for (const line of WEB_SERVER_INSTRUCTIONS.split("\n").filter((item) => !item.startsWith("아이디어가 움직이는 중이면"))) expect(SERVER_INSTRUCTIONS).toContain(line);
    for (const keep of ["회로 승인, 3D 목업 승인, 대장간 입장은 사람만 한다.", "너는 기기 열쇠를 묻지도, 받아 적지도, 코드에 넣지도 않는다.", "이름·연락처·회사명·고객 정보는 도구 입력에서 뺀다.", "확인·측정·실행하지 않은 것은 unknown으로 둔다."]) expect(WEB_SERVER_INSTRUCTIONS).toContain(keep);
  });

  it("코드 규칙 전문은 코딩 턴의 뒤쪽 지침에만 붙는다(앞부분은 그대로라 캐시가 깨지지 않는다)", async () => {
    const { context } = await person("코드");
    const base = { projectId: "p-1", projectName: null, channel: "main" as const, mode: "work" as const };
    const plain = await systemBlocks(context, base);
    const coding = await systemBlocks(context, { ...base, coding: true });
    expect(coding[0].text).toBe(plain[0].text);
    expect(plain[0].text).not.toContain(GUIDE_PARTS.code);
    expect(plain[1].text).not.toContain(GUIDE_PARTS.code);
    expect(coding[1].text).toContain(GUIDE_PARTS.code);
    expect(volatileNote({ ...base, coding: true })).toContain("# 코딩 턴");
  });

  it("앞부분은 사용자·프로젝트·방·턴의 종류와 상관없이 한 가지다", async () => {
    const a = await person("가");
    const b = await person("나");
    const one = await systemBlocks(a.context, { projectId: a.projectId, projectName: "가", channel: "main", mode: "work" });
    const two = await systemBlocks(b.context, { projectId: b.projectId, projectName: "나", channel: "sw", mode: "evaluate", instruction: true, coding: true });
    expect(two[0].text).toBe(one[0].text);
    expect(JSON.stringify(toolList())).toBe(JSON.stringify(toolList()));
  });

  it("WEB_AI_TOOL_GROUPS=off 이면 예전처럼 전부 앞부분에 싣는다", async () => {
    const { context } = await person("끔");
    const on = await prefixEstimate(context);
    process.env.WEB_AI_TOOL_GROUPS = "off";
    const list = toolList().map((tool) => tool.name);
    expect(list).not.toContain(LOAD_TOOL);
    expect(list).toContain("import_reference_build");
    const [stable] = await systemBlocks(context, { projectId: null, projectName: null, channel: "main", mode: "work" });
    expect(stable.text).toContain(SERVER_INSTRUCTIONS);
    expect(stable.text).toContain(GUIDE_PARTS.reference);
    expect(stable.text).not.toContain("가끔 쓰는 도구 묶음");
    const off = await prefixEstimate(context);
    // 0.65였다. 몸체 모양 만들기(set_body_shapes)는 늘 보여야 해서 앞부분에 두었다(docs/WEB-AI.md)
    expect(on.total).toBeLessThan(off.total * 0.66);
  });
});

describe("읽고 부르기", () => {
  it("load_tools는 묶음의 도구 설명·입력 형식·규칙을 돌려준다", () => {
    const loaded = loadGroups({ groups: ["qa", "device"] });
    expect(loaded.isError).toBe(false);
    for (const name of ["set_qa_checklist", "record_qa_result", "device_api_guide"]) expect(loaded.text).toContain(`## ${name} — `);
    const tool = TOOLS.find((item) => item.name === "set_qa_checklist")!;
    expect(loaded.text).toContain(tool.description);
    expect(loaded.text).toContain(`입력 형식: ${JSON.stringify(tool.inputSchema)}`);
    expect(loaded.text).toContain(GUIDE_PARTS.qa);
    expect(loaded.text).toContain(GUIDE_PARTS.device);
    expect(loadGroups({ groups: ["없는 묶음"] }).isError).toBe(true);
    expect(loadGroups({}).isError).toBe(true);
    // 규칙만 있는 묶음
    expect(loadGroups({ groups: ["code_rules"] }).text).toContain(GUIDE_PARTS.code);
  });

  it("use_tool은 묶음의 도구로만 풀린다", () => {
    expect(realCall("get_project", { projectId: "x" })).toEqual({ kind: "tool", name: "get_project", input: { projectId: "x" } });
    expect(realCall(USE_TOOL, { name: "set_learning_mode", input: { enabled: true } })).toEqual({ kind: "tool", name: "set_learning_mode", input: { enabled: true } });
    expect(realCall(USE_TOOL, { name: "set_learning_mode", input: "{\"enabled\":true}" })).toMatchObject({ kind: "tool", input: { enabled: true } });
    expect(realCall(USE_TOOL, { name: "submit_circuit", input: {} }).kind).toBe("bad");
    expect(realCall(USE_TOOL, { name: USE_TOOL, input: {} }).kind).toBe("bad");
    expect(realCall(USE_TOOL, {}).kind).toBe("bad");
    expect(realCall(LOAD_TOOL, { groups: ["qa"] }).kind).toBe("load");
  });

  it("고리에서: 묶음을 읽고, 그 도구를 불러 프로젝트에 실제로 기록한다", async () => {
    const p = await person("고리");
    const model = scriptedModel([
      { tools: [{ name: LOAD_TOOL, input: { groups: ["settings"] } }] },
      { tools: [{ name: USE_TOOL, input: { name: "set_learning_mode", input: { projectId: p.projectId, enabled: true } } }] },
      { text: "학습 모드를 켰어요." }
    ]);
    const statuses: string[] = [];
    const result = await withVault(vaultFor(p.token, p.user.id), () => runToolLoop({ model, price, system: [{ type: "text", text: "x" }], tools: toolList(), history: [], user: "학습 모드를 켜 주세요", context: p.context, limits, onDelta: () => {}, onStatus: (label) => { statuses.push(label); } }));
    expect(result.text).toBe("학습 모드를 켰어요.");
    expect(result.toolCalls).toEqual([{ name: LOAD_TOOL, ok: true }, { name: "set_learning_mode", ok: true }]);
    expect(statuses[0]).toBe("도구 설명 읽는 중");
    // 읽은 내용은 도구 결과로 대화에 붙는다. 도구 목록과 지침은 세 요청 모두 같다(캐시가 깨지지 않는다)
    expect(resultsOf(model.calls[1])[0].content).toContain("## set_learning_mode — ");
    expect(JSON.stringify(model.calls[2].tools)).toBe(JSON.stringify(model.calls[0].tools));
    expect(JSON.stringify(model.calls[2].system)).toBe(JSON.stringify(model.calls[0].system));
    const project = await withVault(vaultFor(p.token, p.user.id), () => getProject(p.projectId));
    expect(project?.workflow?.profile?.learningMode).toBe(true);
  });

  it("고리에서: 묶음의 도구도 서버의 문을 그대로 지난다(설계 받기 전에는 거절)", async () => {
    const p = await person("문");
    const gated = [...deferredToolNames()].filter((name) => BUILD_GATED_TOOLS.has(name));
    expect(gated).toContain("set_power_budget");
    const model = scriptedModel([
      { tools: [{ name: USE_TOOL, input: { name: "set_power_budget", input: { projectId: p.projectId, source: { type: "usb" }, modes: [] } } }] },
      { tools: [{ name: USE_TOOL, input: { name: "submit_circuit", input: { projectId: p.projectId } } }] },
      { text: "설계 받기를 눌러 주세요." }
    ]);
    const result = await withVault(vaultFor(p.token, p.user.id), () => runToolLoop({ model, price, system: [{ type: "text", text: "x" }], tools: toolList(), history: [], user: "배터리 계산해 주세요", context: p.context, limits, onDelta: () => {}, onStatus: () => {} }));
    expect(result.toolCalls[0]).toMatchObject({ name: "set_power_budget", ok: false });
    const direct = await withVault(vaultFor(p.token, p.user.id), () => callTool("set_power_budget", { projectId: p.projectId, source: { type: "usb" }, modes: [] }, p.context));
    expect(direct.isError).toBe(true);
    // 거절한 이유는 직접 불렀을 때와 같고, 입력 형식이 어디 있는지 한 줄이 붙는다
    const first = resultsOf(model.calls[1])[0];
    expect(first.is_error).toBe(true);
    expect(first.content).toContain(direct.content[0].text.slice(0, 60));
    expect(first.content).toContain("load_tools의 power 묶음");
    // 묶음에 없는 도구를 use_tool로 감싸 부르면 실행하지 않는다
    expect(result.toolCalls[1].ok).toBe(false);
    expect(resultsOf(model.calls[2])[1].content).toContain("도구 목록에 있는 도구는 그대로 부르면 돼요");
  });
});
