// 아이디어 분석과 설계 받기 문: 영역별 비율(합 100) · 항목과 불꽃 · 대장 총평 → 사람이 '설계 받기' → 영역별 작업.
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, SERVER_INSTRUCTIONS, TOOLS } from "../apps/web/lib/mcp-tools";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { AREAS, BUILD_GATED_TOOLS, checkAnalysis, gateState, normalizeAnalysis, seedAnalysisCards, startBuild, type AnalysisInput } from "../apps/web/lib/analysis";
import { projectProgress, projectStages } from "../apps/web/lib/progress";
import { scopeMarkdown } from "../apps/web/lib/scope-markdown";
import { ANALYSIS_FIRST_NOTE, INSTRUCTION_NOTE, volatileNote } from "../apps/web/lib/web-ai/prompt";
import { GUIDE_SECTION } from "../apps/web/lib/tools/scope-tools";
import { AnalysisView } from "../apps/web/app/analysis-view";
import type { LocalProject } from "../apps/web/lib/project-types";
import { openServerJob, resetHelperRelay } from "../apps/web/lib/helper-relay";
import { pressBuildStart, sampleAnalysis, sampleScope } from "./build-gate";

let folder = "";
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-analysis-test-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-analysis-0123456789");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

const plan = { projectName: "동작 추적기", oneLiner: "몸에 차는 센서", reply: "좋아요", slotUpdates: [], tasks: [] };
const GATE_WORDS = "아이디어 정리를 보고 설계 받기를 눌러 주세요";

async function setup(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  const vault = vaultFor(token, user.id);
  const call = (tool: string, args: Record<string, unknown>) => withVault(vault, () => callTool(tool, args, context));
  const read = async (id: string) => (await withVault(vault, () => getProject(id)))!;
  const edit = (id: string, fn: (p: LocalProject) => void) => withVault(vault, () => mutateProject(id, fn));
  const id = ((await call("create_project", { idea: "팔다리에 차는 센서 여러 개로 자세를 읽는 장치", plan })).structuredContent as { id: string }).id;
  return { token, call, read, edit, id };
}
const text = (r: { content: Array<{ text: string }> }) => r.content[0].text;

describe("분석 데이터의 검사 (서버)", () => {
  const base = sampleAnalysis() as unknown as AnalysisInput;
  it("비율의 합이 100이 아니면 거절하고 이유를 말한다", () => {
    const bad = { ...base, areas: base.areas.map((a) => a.area === "sw" ? { ...a, percent: 30 } : a) };
    const { errors } = checkAnalysis(bad);
    expect(errors.join(" ")).toContain("영역 비율의 합이 90이에요");
    expect(errors.join(" ")).toContain("HW-EE 30 + HW-ME 20 + SW 30 + ID 10 = 90");
    expect(checkAnalysis(base).errors).toEqual([]);
  });
  it("대장 총평에 '무엇이 채워지면 더 쉬워지는지'가 없으면 거절한다", () => {
    expect(checkAnalysis({ ...base, chief: { ...base.chief, easierIf: [] } }).errors.join(" ")).toContain("chief.easierIf");
  });
  it("같은 영역 두 번, 비율은 있는데 항목이 없는 영역, 0%인데 항목이 있는 영역을 거절한다", () => {
    expect(checkAnalysis({ ...base, areas: [...base.areas, base.areas[0]] }).errors.join(" ")).toContain("두 번 있어요");
    expect(checkAnalysis({ ...base, areas: base.areas.map((a) => a.area === "id" ? { ...a, items: [] } : a) }).errors.join(" ")).toContain("들어가는 항목이 없어요");
    expect(checkAnalysis({ ...base, areas: base.areas.map((a) => a.area === "id" ? { ...a, percent: 0 } : a.area === "sw" ? { ...a, percent: 50 } : a) }).errors.join(" ")).toContain("0%인데 항목이");
  });
  it("'할 수 없다'로 쓴 총평과, 어려운데 쉬워지는 길이 없는 항목은 고치라고 돌려준다(막지는 않는다)", () => {
    const closed = checkAnalysis({ ...base, chief: { ...base.chief, comment: "이 수준은 혼자서는 만들 수 없어요." } });
    expect(closed.errors).toEqual([]);
    expect(closed.notes.join(" ")).toContain("어떤 부분이 채워지면 더 쉽게 할 수 있는지");
    const hard = checkAnalysis({ ...base, areas: base.areas.map((a) => a.area === "ee" ? { ...a, items: [{ name: "고속 기판", desc: "직접 기판을 설계해요", flames: 5 as const }] } : a) });
    expect(hard.notes.join(" ")).toContain("easierIf");
  });
  it("해당 없는 영역은 0%로 채워 네 영역이 항상 순서대로 있다 (소프트웨어만 있는 아이디어)", () => {
    const sw = normalizeAnalysis({ areas: [{ area: "sw", percent: 100, items: [{ name: "웹 앱", desc: "화면을 만들어요", flames: 2, kind: "app" }] }], chief: base.chief });
    expect(sw.areas.map((a) => [a.area, a.percent])).toEqual([["ee", 0], ["me", 0], ["sw", 100], ["id", 0]]);
    expect(checkAnalysis(sw).errors).toEqual([]);
  });
});

describe("분석 저장 (set_project_scope의 analysis)", () => {
  it("분석 없이는 저장되지 않고, 합이 100이 아니거나 easierIf가 비면 이유와 함께 거절된다", async () => {
    const s = await setup("분석 저장");
    const { analysis: _a, ...noAnalysis } = sampleScope();
    const missing = await s.call("set_project_scope", { projectId: s.id, scope: noAnalysis });
    expect(missing.isError).toBe(true);
    expect(text(missing)).toContain("analysis");
    const a = sampleAnalysis();
    const sum = await s.call("set_project_scope", { projectId: s.id, scope: sampleScope({ analysis: { ...a, areas: a.areas.map((x) => x.area === "ee" ? { ...x, percent: 45 } : x) } }) });
    expect(sum.isError).toBe(true);
    expect(text(sum)).toContain("영역 비율의 합이 115이에요");
    const noEasier = await s.call("set_project_scope", { projectId: s.id, scope: sampleScope({ analysis: { ...a, chief: { ...a.chief, easierIf: [] } } }) });
    expect(noEasier.isError).toBe(true);
    expect(text(noEasier)).toContain("무엇이 채워지면 더 쉬워지는지");
    expect((await s.read(s.id)).scope).toBeUndefined();
  });

  it("저장하면 영역·항목·불꽃·총평이 남고, 급 안내의 난이도는 총평의 불꽃을 따르고, 다음 할 일은 사람의 설계 받기이다", async () => {
    const s = await setup("분석 저장 2");
    const fresh = await s.call("get_project", { projectId: s.id });
    expect((fresh.structuredContent as any).buildStart.state).toBe("need_analysis");
    expect((fresh.structuredContent as any).next).toContain("아이디어 분석을 보여 주세요");
    const saved = await s.call("set_project_scope", { projectId: s.id, scope: sampleScope({ estimate: { minKRW: 20000, maxKRW: 50000, weeks: "1~2주", difficulty: 1, basis: "assumed" } }) });
    expect(saved.isError, text(saved)).toBeFalsy();
    expect(text(saved)).toContain("아이디어 분석을 저장했어요: HW-EE 30% · HW-ME 20% · SW 40% · ID 10% · 전체 난이도 5 중 3.");
    expect(text(saved)).toContain("사람만 누를 수 있어요");
    const data = saved.structuredContent as any;
    expect(data.buildStart).toMatchObject({ state: "need_person", open: false, startedAt: null });
    expect(data.next).toContain("'설계 받기'를 누르면 영역별 작업이 열려요");
    // 설계 받기 안내는 한 번만: 턴마다 되풀이하면 대화가 끊긴다
    expect(data.next).toContain("한 번만");
    const p = await s.read(s.id);
    const analysis = p.scope!.analysis!;
    expect(analysis.areas.map((x) => x.area)).toEqual(["ee", "me", "sw", "id"]);
    expect(analysis.areas[2].items[0]).toMatchObject({ name: "펌웨어", flames: 3, kind: "firmware", easierIf: "공개된 예제 코드를 가져오면 쉬워져요" });
    expect(analysis.chief).toMatchObject({ flames: 3 });
    expect(p.scope!.estimate.difficulty).toBe(3);
    // 화면에 남는 대장의 말: 총평과 쉬워지는 길이 먼저, '추정'이라는 말은 없다
    const said = p.messages.at(-1)!;
    expect(said.agent).toBe("chief");
    expect(said.text).toContain("난이도 5 중 3");
    // 쉬워지는 길 목록은 대화에 적지 않는다. 화면의 '설계 정리'가 보여 준다(이 말에는 바뀐 구역 칩이 붙는다)
    expect(said.text).not.toContain("이게 채워지면 더 쉬워져요");
    expect(said.text).toContain("'설계 정리'");
    expect(said.changes?.some((c) => c.section === "analysis")).toBe(true);
    expect(said.text).toContain("'설계 받기'를 눌러 주세요");
    expect(said.text).not.toMatch(/추정/);
    expect(projectProgress(p).current?.key).toBe("build_start");
  });

  it("아이디어가 바뀌어 분석을 다시 내면 이전 것이 기록에 남는다", async () => {
    const s = await setup("분석 바꾸기");
    await s.call("set_project_scope", { projectId: s.id, scope: sampleScope() });
    const a = sampleAnalysis();
    const changed = { ...a, areas: a.areas.map((x) => x.area === "sw" ? { ...x, percent: 50 } : x.area === "me" ? { ...x, percent: 10 } : x), chief: { ...a.chief, flames: 4, comment: "무선을 더해 소프트웨어가 커졌어요." } };
    expect((await s.call("set_project_scope", { projectId: s.id, scope: sampleScope({ analysis: changed }) })).isError).toBeFalsy();
    const p = await s.read(s.id);
    expect(p.scope!.analysis!.areas[2].percent).toBe(50);
    const kept = p.history!.filter((h) => h.field === "scope");
    expect(kept).toHaveLength(1);
    expect(kept[0].tool).toBe("set_project_scope");
    expect(kept[0].summary).toContain("SW 40%");
    expect(JSON.parse(kept[0].snapshot).analysis.chief.comment).toBe(a.chief.comment);
  });
});

describe("설계 받기 문", () => {
  it("사람이 누르기 전에는 영역별 설계 도구가 모두 거절되고, 분석·참고 링크·체크리스트는 된다", async () => {
    const s = await setup("문 앞");
    // 분석도 없을 때: 분석부터 하라고 돌려준다
    const early = await s.call("set_product_form", { projectId: s.id });
    expect(early.isError).toBe(true);
    expect(text(early)).toContain("먼저 set_project_scope로");
    await s.call("set_project_scope", { projectId: s.id, scope: sampleScope() });
    for (const name of BUILD_GATED_TOOLS) {
      expect(TOOLS.some((t) => t.name === name), `${name} 도구가 있어야 해요`).toBe(true);
      const r = await s.call(name, { projectId: s.id });
      expect(r.isError, name).toBe(true);
      expect(text(r), name).toContain(GATE_WORDS);
    }
    for (const must of ["set_product_form", "set_build_plan", "submit_circuit", "set_housing_plan", "set_assembly_guide"]) expect(BUILD_GATED_TOOLS.has(must)).toBe(true);
    expect((await s.call("record_reference", { projectId: s.id, url: "https://github.com/example/tracker", title: "공개 트래커", kind: "repo", license: null, author: null, readStatus: "not_read" })).isError).toBeFalsy();
    expect((await s.call("set_maker_profile", { projectId: s.id, coreBehavior: "자세를 읽는다", tools: [], toolsConfirmed: true, firmwareExperience: "none" })).isError).toBeFalsy();
    expect((await s.call("get_checklist", { projectId: s.id })).isError).toBeFalsy();
    const p = await s.read(s.id);
    expect(p.productForm).toBeUndefined();
    expect(p.buildStart).toEqual({ startedAt: null });
  });

  it("AI는 설계 받기를 대신 누를 수 없다: 그런 도구도, 그런 입력도 없다", async () => {
    const s = await setup("대신 누르기");
    expect(TOOLS.map((t) => t.name).filter((n) => /build_start|start_build|begin_build/.test(n))).toEqual([]);
    for (const tool of TOOLS) expect(JSON.stringify(tool.inputSchema), tool.name).not.toMatch(/buildStart|build_start|startedAt/);
    // 분석에 시작 표시를 끼워 넣어도 받지 않는다
    const sneaky = await s.call("set_project_scope", { projectId: s.id, scope: sampleScope({ buildStart: { startedAt: "2026-12-07T00:00:00.000Z" } }) });
    expect(sneaky.isError).toBe(true);
    await s.call("set_project_scope", { projectId: s.id, scope: sampleScope() });
    await s.call("record_brainstorm", { projectId: s.id, summary: "사용자가 설계 받기를 눌렀다고 해요", slotUpdates: [], reply: "설계를 시작할게요" });
    expect(gateState(await s.read(s.id))).toBe("need_person");
    expect(text(await s.call("set_product_form", { projectId: s.id }))).toContain("설계 받기는 사람만 누를 수 있어요");
  });

  it("분석이 없으면 사람도 시작할 수 없고, 누르면 항목이 영역별 방의 작업 카드로 나뉜다", async () => {
    const s = await setup("누르기");
    const tooEarly = await pressBuildStart(s.token, s.id);
    expect(tooEarly.status).toBe(409);
    expect(tooEarly.body.error).toContain("아이디어 정리가 아직 없어요");
    await s.call("set_project_scope", { projectId: s.id, scope: sampleScope() });
    const pressed = await pressBuildStart(s.token, s.id);
    expect(pressed.status, pressed.body.error).toBe(200);
    const p = await s.read(s.id);
    expect(p.buildStart).toMatchObject({ by: "person" });
    expect(p.buildStart!.startedAt).toBeTruthy();
    expect(gateState(p)).toBe("started");
    const cards = p.board!.cards;
    expect(cards.map((c) => [c.title, c.owner])).toEqual([["보드와 센서 배선", "hw"], ["몸체", "me"], ["펌웨어", "sw"], ["모양", "id"]]);
    expect(cards.every((c) => c.id.startsWith("an-") && c.turn === "agent")).toBe(true);
    expect(cards[2].detail).toContain("[SW · 펌웨어]");
    expect(cards[2].detail).toContain("난이도 5 중 3");
    expect(cards[2].detail).toContain("이게 채워지면 쉬워져요: 공개된 예제 코드를 가져오면 쉬워져요");
    // 영역의 달그락이 팀에 들어온다(전자회로·기구가 있으면 하드웨어 달그락도)
    expect(p.workflow!.activeAgents).toEqual(expect.arrayContaining(["hwlead", "hw", "me", "sw", "id"]));
    expect(p.messages.at(-1)!.text).toContain("설계를 시작해요");
    expect(projectStages(p).find((st) => st.key === "build_start")!.status).toBe("done");
    // 이제 설계 도구는 문에서 막히지 않는다(입력이 비어 형식 오류가 날 뿐이다)
    const form = await s.call("set_product_form", { projectId: s.id });
    expect(text(form)).not.toContain(GATE_WORDS);
    expect(text(form)).toContain("입력 형식이 맞지 않아요");
    // 두 번 눌러도 카드가 겹치지 않는다
    expect((await pressBuildStart(s.token, s.id)).status).toBe(200);
    expect((await s.read(s.id)).board!.cards).toHaveLength(4);
    // 시작한 뒤에 분석이 바뀌면 새 항목만 더 들어간다
    const a = sampleAnalysis();
    const more = { ...a, areas: a.areas.map((x) => x.area === "sw" ? { ...x, items: [...x.items, { name: "받는 프로그램", desc: "컴퓨터에서 값을 받아요", flames: 3, kind: "server" }] } : x) };
    const again = await s.call("set_project_scope", { projectId: s.id, scope: sampleScope({ analysis: more }) });
    expect(text(again)).toContain("새 항목 1개를 영역별 방의 작업 카드로 나눠 넣었어요");
    const after = (await s.read(s.id)).board!.cards;
    expect(after).toHaveLength(5);
    expect(after.at(-1)).toMatchObject({ title: "받는 프로그램", owner: "sw" });
  });

  it("이행: 문이 생기기 전 프로젝트(표시 없음)와 이미 형태·회로가 있는 프로젝트는 막히지 않는다", async () => {
    const s = await setup("예전 프로젝트");
    // 문이 생기기 전에 만든 프로젝트에는 buildStart 필드가 없다
    await s.edit(s.id, (p) => { delete p.buildStart; });
    const old = await s.read(s.id);
    expect(old.scope).toBeUndefined();
    expect(gateState(old)).toBe("legacy");
    const board = await s.call("set_work_board", { projectId: s.id, cards: [{ id: "c1", title: "회로", detail: "d", owner: "chief" }] });
    expect(text(board)).not.toContain(GATE_WORDS);
    expect(text(board)).toContain("set_build_plan");
    expect(((await s.call("get_project", { projectId: s.id })).structuredContent as any).buildStart).toMatchObject({ state: "legacy", open: true });
    expect(projectStages(old).find((st) => st.key === "build_start")!.status).toBe("done");
    // 예전 프로젝트에 분석을 새로 저장해도 문이 다시 닫히지 않고, 카드를 멋대로 넣지도 않는다
    expect((await s.call("set_project_scope", { projectId: s.id, scope: sampleScope() })).isError).toBeFalsy();
    const analyzed = await s.read(s.id);
    expect(gateState(analyzed)).toBe("legacy");
    expect((analyzed.board?.cards ?? []).map((c) => c.id)).toEqual(["c1"]);

    // 표시는 있지만 이미 형태나 회로가 있는 프로젝트도 이미 시작한 것이다
    const base = { ...(await s.read(s.id)), scope: undefined, buildStart: { startedAt: null } } as LocalProject;
    expect(gateState(base)).toBe("need_analysis");
    for (const field of ["productForm", "buildPlan", "build", "assembly", "housing"] as const) expect(gateState({ ...base, [field]: {} } as unknown as LocalProject), field).toBe("legacy");
    expect(startBuild({ ...base, productForm: {} } as unknown as LocalProject, "person")).toEqual({ already: true, cards: 0 });
  });

  it("'조립 설명서 받기' 단추도 분석을 먼저 보여 준다: 설계 받기를 대신하지 않는다", async () => {
    expect(ANALYSIS_FIRST_NOTE).toContain("이 턴에서는 아이디어 분석만 만든다");
    expect(ANALYSIS_FIRST_NOTE).toContain("'설계 받기'를 누르면");
    const base = { projectId: "p", projectName: "n", channel: "main" as const, mode: "work" as const };
    expect(volatileNote({ ...base, analysisFirst: true })).toContain(ANALYSIS_FIRST_NOTE);
    expect(volatileNote({ ...base, analysisFirst: true })).not.toContain(INSTRUCTION_NOTE);
    expect(volatileNote({ ...base, instruction: true })).toContain(INSTRUCTION_NOTE);
  });
});

describe("지침: 분석 → 사람이 설계 받기 → 영역별 작업", () => {
  it("서버 안내와 사용 규칙, 도구 설명이 새 순서를 말한다", async () => {
    expect(SERVER_INSTRUCTIONS).toContain("분석 → 사람이 설계 받기 → 영역별 작업");
    // 분석 전에 설계를 바꾸는 것은 한 번 묻고, 전문 분야면 사전 조사를 한다 (자세한 검사는 tests/research.test.ts)
    expect(SERVER_INSTRUCTIONS).not.toContain("질문을 줄이고 먼저 분석을 보여 준다");
    expect(SERVER_INSTRUCTIONS).toContain("'분석 전에'의 두 가지(먼저 물을 것, 사전 조사)를 살핀 뒤 분석을 보여 준다");
    expect(SERVER_INSTRUCTIONS).toContain("'할 수 없다'로 쓰지 않고, 난이도가 높아도 길을 막지 않는다");
    expect(SERVER_INSTRUCTIONS).toContain("설계 받기는 사람만 누르고");
    expect(SERVER_INSTRUCTIONS).toContain(GATE_WORDS);
    expect(GUIDE_SECTION.indexOf("아이디어 분석 → 사람이 설계 받기 → 영역별 작업")).toBeLessThan(GUIDE_SECTION.indexOf("## 첫 대화"));
    for (const words of ["합이 100이어야 저장된다", "flames 1~5", "\"할 수 없다\", \"불가능하다\"로 쓰지 않는다", "설계 자체를 바꾸는 것만 한 번 묻고", "너는 대신 누를 수 없고", "이전 분석은 기록에 남는다", "'조립 설명서 받기' 단추도", "이미 시작한 것으로 본다", "초보용 장난감으로 줄이자고 먼저 권하지 않는다"]) expect(GUIDE_SECTION, words).toContain(words);
    const { user } = await createUser("지침 읽기", false);
    const guide = await callTool("dalgeurak_guide", {}, { user, dashboardUrl: "https://forge.example/" });
    expect(guide.content[0].text).toContain("## 아이디어 분석 → 사람이 설계 받기 → 영역별 작업");
    expect(guide.content[0].text).toContain("**사람이 화면에서 '설계 받기'**");
    const tool = TOOLS.find((t) => t.name === "set_project_scope")!;
    expect(tool.description).toContain("네가 대신 누를 수 없다");
    const schema = tool.inputSchema as any;
    expect(schema.properties.scope.required).toContain("analysis");
    expect(schema.properties.scope.properties.analysis.properties.areas.items.properties.area.enum).toEqual(["ee", "me", "sw", "id"]);
    expect(schema.properties.scope.properties.analysis.properties.chief.required).toContain("easierIf");
    // 조립 설명서 턴은 사람이 분석을 보고 설계 받기를 누른 뒤에만 온다
    expect(INSTRUCTION_NOTE).toContain("'설계 받기'를 이미 눌렀다");
  });
});

describe("화면: 대장 총평 → 비율 그래프 → 영역별 항목 → 설계 받기", () => {
  const analysis = normalizeAnalysis(sampleAnalysis({ chief: { flames: 4, comment: "소프트웨어가 가장 큰 덩어리예요.", easierIf: ["공개된 코드를 가져오면 쉬워져요"] } }) as unknown as AnalysisInput);
  const project = (over: Record<string, unknown>) => ({ id: "p", name: "n", idea: "i", scope: { analysis }, buildStart: { startedAt: null }, ...over }) as unknown as LocalProject;
  const render = (p: LocalProject) => renderToStaticMarkup(createElement(AnalysisView, { project: p, analysis, onAction: () => {}, busy: false, talk: "왼쪽 대화창에" }));

  it("총평이 먼저, 그다음 그래프와 범례(글자 라벨과 숫자 %), 그 아래 영역별 항목과 불꽃이 접히지 않고 보인다", () => {
    const html = render(project({}));
    const order = ["대장 달그락의 총평", "어떤 개발이 얼마나 들어가나요", "영역마다 들어가는 것", "이대로 만들기 시작할까요?"].map((t) => html.indexOf(t));
    expect(order.every((i) => i >= 0)).toBe(true);
    expect([...order].sort((a, b) => a - b)).toEqual(order);
    expect(html).toContain("이게 채워지면 더 쉬워져요");
    // 그래프: 영역마다 다른 색 조각 + 읽는 프로그램용 설명
    expect(html).toContain('role="img" aria-label="개발 비율: 전자 회로 30%, 기구·하우징 20%, 소프트웨어 40%, 디자인 10%"');
    for (const area of ["ee", "me", "sw", "id"] as const) {
      expect(html).toContain(`an-seg an-${area}`);
      // 색만으로 구분하지 않는다: 범례와 영역 제목에 글자 라벨과 숫자
      expect(html.split(`<b>${AREAS[area].label}</b>`).length - 1).toBe(2);
      // 영역의 줄임말(HW-EE 같은 것)은 화면에 내보내지 않는다
      expect(html).not.toContain(AREAS[area].short + " ");
    }
    expect(html).toContain("<strong>40%</strong>");
    // 불꽃: 총평 4개, 항목마다 개수만큼, 접근성 라벨
    expect(html).toContain('aria-label="난이도 5 중 4"');
    expect(html).toContain('aria-label="난이도 5 중 3"');
    const chief = html.slice(html.indexOf('aria-label="난이도 5 중 4"'), html.indexOf("</span>", html.indexOf('aria-label="난이도 5 중 4"')));
    expect(chief.split('class="on"').length - 1).toBe(4);
    expect(chief.split("<svg").length - 1).toBe(5);
    // 항목: 하위 구분, 어려운 점, 쉬워지는 길. 접는 장치(details)는 없다
    expect(html).toContain("<b>펌웨어</b><span class=\"pill\">펌웨어</span>");
    expect(html).toContain("어려운 점: 처음이면 올리는 과정이 낯설어요");
    expect(html).toContain("이게 채워지면 쉬워져요: 공개된 예제 코드를 가져오면 쉬워져요");
    expect(html).not.toContain("<details");
    expect(html).not.toMatch(/추정|어림/);
  });

  it("설계 받기 단추는 사람이 누를 차례일 때만 보인다", () => {
    expect(render(project({}))).toContain(">설계 받기</button>");
    const started = render(project({ buildStart: { startedAt: "2026-12-07T00:00:00.000Z", by: "person" } }));
    expect(started).not.toContain(">설계 받기</button>");
    expect(started).toContain("설계를 시작했어요");
    // 문이 생기기 전 프로젝트: 단추도, 시작했다는 말도 없다
    const legacy = render(project({ buildStart: undefined }));
    expect(legacy).not.toContain(">설계 받기</button>");
    expect(legacy).not.toContain("설계를 시작했어요");
  });

  it("내려받기 글에도 총평, 비율, 항목이 들어간다", () => {
    const md = scopeMarkdown({ name: "동작 추적기", scope: { analysis, label: "센서 묶음", why: "w", motion: "none", brain: "external", territory: { note: "n" }, estimate: { minKRW: null, maxKRW: null, weeks: "4주", difficulty: 4, basis: "assumed" }, risks: [], checkAt: [], nextTier: null, blocks: [] } } as unknown as LocalProject);
    expect(md).toContain("## 대장 달그락의 총평 · 난이도 5 중 4");
    expect(md).toContain("- SW 소프트웨어: 40%");
    expect(md).toContain("- **펌웨어** (펌웨어) · 난이도 3/5: 센서 값을 읽어 보내요");
  });
});

describe("프로젝트를 만든 말은 사람이 보낸 그대로 남는다", () => {
  it("화면에서 대화하다 만든 프로젝트의 첫 말은 원문이고, AI가 정리한 문장은 idea에만 있다", async () => {
    resetHelperRelay();
    const { user, token } = await createUser("원문", false);
    const vault = vaultFor(token, user.id);
    const said = "음 그니까 화분이 자꾸 죽어서ㅠ 물 줄 때 되면 알려주는 거 만들고 싶은데 가능해요??";
    openServerJob({ userId: user.id, projectId: null, channel: "main", text: said });
    const made = await withVault(vault, () => callTool("create_project", { idea: "화분 흙이 마르면 알려 주는 장치", plan }, { user, dashboardUrl: "https://forge.example/" }));
    const project = (await withVault(vault, () => getProject((made.structuredContent as { id: string }).id)))!;
    expect(project.messages[0]).toMatchObject({ role: "user", text: said });
    expect(project.idea).toBe("화분 흙이 마르면 알려 주는 장치");
    resetHelperRelay();
  });
  it("원문을 모르는 길(커넥터)에서는 전과 같다", async () => {
    resetHelperRelay();
    const { read, id } = await setup("커넥터");
    expect((await read(id)).messages[0].text).toBe("팔다리에 차는 센서 여러 개로 자세를 읽는 장치");
  });
});
