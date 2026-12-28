// 대화 화면의 규칙 네 가지:
//   1. '조립 설명서 받기'는 아이디어 정리가 끝난 뒤(분석이 있고 사람이 설계 받기를 누른 뒤)에만 권한다
//   2. 대화 안의 분석 카드는 저장된 분석으로만 그린다(어느 말에 붙는지 포함)
//   3. 답을 기다리는 동안의 진행 목록은 실제로 온 사건으로만 만든다
//   4. 모든 도구에 화면용 이름표가 있다
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { NextRequest } from "next/server";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, TOOLS } from "../apps/web/lib/mcp-tools";
import { POST as chat } from "../apps/web/app/api/helper/chat/route";
import { GET as readJob } from "../apps/web/app/api/helper/jobs/[id]/route";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { resetHelperRelay } from "../apps/web/lib/helper-relay";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { gateState, ideaBuildingDone, normalizeAnalysis, type AnalysisInput, type IdeaAnalysis } from "../apps/web/lib/analysis";
import { KEY_ITEMS, analysisCard, analysisCarriers, oneLine } from "../apps/web/lib/analysis-card";
import { ideaBuilding, suggestNext, wantsInstruction } from "../apps/web/lib/suggest";
import { TOOL_LABELS, toolLabel } from "../apps/web/lib/tool-labels";
import { elapsedText, emptyProgress, finishedSteps, keepSteps, phaseText, reduceProgress, stepsSummary, type ProgressEvent } from "../apps/web/lib/turn-progress";
import { scriptedModel } from "../apps/web/lib/web-ai/model";
import { mockModelFor } from "../apps/web/lib/web-ai/mock";
import { rulesText } from "../apps/web/lib/web-ai/prompt";
import { serverTurnDone, setWebAiModelFactory, turnSteps } from "../apps/web/lib/web-ai/server-turn";
import AnalysisGraph from "../apps/web/app/analysis-chat-card";
import { DesignDocView } from "../apps/web/app/design-doc-view";
import { DOC_ITEM_ID, chipCarriers, designDoc, latestChanges } from "../apps/web/lib/design-doc";
import { workbenchItems } from "../apps/web/lib/workbench";
import { SERVER_INSTRUCTIONS } from "../apps/web/lib/mcp-tools";
import type { LocalProject } from "../apps/web/lib/project-types";
import { pressBuildStart, sampleAnalysis, sampleScope } from "./build-gate";

let folder = "";
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-chat-ui-test-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-chat-ui-0123456789");
});
afterAll(async () => { setWebAiModelFactory(null); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); setWebAiModelFactory(null); });

const ORIGIN = "http://localhost:3000";
const plan = { projectName: "걸음 코치", oneLiner: "다리에 차는 센서", reply: "좋아요", slotUpdates: [], tasks: [] };

async function setup(name: string, webAi = false) {
  const { user, token } = await createUser(name, webAi);
  const context = { user, dashboardUrl: "https://forge.example/" };
  const vault = vaultFor(token, user.id);
  const call = (tool: string, args: Record<string, unknown>) => withVault(vault, () => callTool(tool, args, context));
  const read = async (id: string) => (await withVault(vault, () => getProject(id)))!;
  const edit = (id: string, fn: (p: LocalProject) => void) => withVault(vault, () => mutateProject(id, fn));
  const id = ((await call("create_project", { idea: "다리에 차는 센서로 걸음을 읽어 휴대폰으로 알려 주는 장치", plan })).structuredContent as { id: string }).id;
  return { token, call, read, edit, id };
}
const cookie = (token: string) => ({ cookie: `dalgeurak_session=${userSessionValue(token)}` });
async function say(token: string, body: Record<string, unknown>) {
  const response = await chat(new NextRequest(`${ORIGIN}/api/helper/chat`, { method: "POST", headers: { "content-type": "application/json", origin: ORIGIN, ...cookie(token) }, body: JSON.stringify(body) }));
  const sent = await response.json();
  if (!response.ok) return { status: response.status, sent, events: [] as any[] };
  await serverTurnDone(sent.jobId);
  const read = await (await readJob(new NextRequest(`${ORIGIN}/api/helper/jobs/${sent.jobId}?from=0`, { headers: cookie(token) }), { params: Promise.resolve({ id: sent.jobId }) })).json();
  return { status: response.status, sent, events: read.events as any[] };
}

describe("조립 설명서를 권하는 때 (아이디어 정리가 끝난 뒤)", () => {
  it("프로젝트를 만든 직후에는 권하지 않는다: 카드도, 입력칸의 권하는 말도", async () => {
    const p = await setup("막 만든 사람");
    const fresh = await p.read(p.id);
    expect(gateState(fresh)).toBe("need_analysis");
    expect(wantsInstruction(fresh)).toBe(false);
    expect(ideaBuilding(fresh)).toBe(true);
    // 아이디어를 이야기하는 중에는 입력칸에 아무 말도 권하지 않는다(흐린 문장이 생각을 끊는다)
    expect(suggestNext(fresh)).toBeNull();
  });

  it("분석이 저장돼도 사람이 설계 받기를 누르기 전에는 권하지 않는다", async () => {
    const p = await setup("분석만 본 사람");
    expect((await p.call("set_project_scope", { projectId: p.id, scope: sampleScope() })).isError).toBeFalsy();
    const mid = await p.read(p.id);
    expect(gateState(mid)).toBe("need_person");
    expect(mid.buildStart?.startedAt ?? null).toBeNull();
    expect(ideaBuildingDone(mid)).toBe(false);
    expect(wantsInstruction(mid)).toBe(false);
    expect(ideaBuilding(mid)).toBe(true);
    expect(suggestNext(mid)).toBeNull();
  });

  it("분석이 있고 사람이 설계 받기를 누르면 그때부터 권한다. 형태가 생기거나 '하나씩 정하며'를 고르면 다시 거둔다", async () => {
    const p = await setup("설계 받기한 사람");
    await p.call("set_project_scope", { projectId: p.id, scope: sampleScope() });
    expect((await pressBuildStart(p.token, p.id)).status).toBe(200);
    const started = await p.read(p.id);
    expect(started.buildStart?.startedAt).toBeTruthy();
    expect(started.buildStart?.by).toBe("person");
    expect(ideaBuildingDone(started)).toBe(true);
    expect(wantsInstruction(started)).toBe(true);
    expect(ideaBuilding(started)).toBe(false);
    expect(wantsInstruction({ ...started, startMode: "step" })).toBe(false);
    expect(wantsInstruction({ ...started, productForm: {} as LocalProject["productForm"] })).toBe(false);
  });

  it("설계 받기 문이 생기기 전의 프로젝트(누를 단추가 없다)는 분석이 있을 때만 권한다. 앱·게임에는 권하지 않는다", async () => {
    const p = await setup("예전 프로젝트");
    await p.edit(p.id, (x) => { delete x.buildStart; });
    const legacy = await p.read(p.id);
    expect(gateState(legacy)).toBe("legacy");
    expect(wantsInstruction(legacy)).toBe(false);
    const analysis = normalizeAnalysis(sampleAnalysis() as unknown as AnalysisInput);
    const withAnalysis = { ...legacy, scope: { analysis } as LocalProject["scope"] };
    expect(wantsInstruction(withAnalysis)).toBe(true);
    expect(wantsInstruction({ ...withAnalysis, idea: "모바일 게임을 만들고 싶어", name: "모바일 게임" })).toBe(false);
    expect(wantsInstruction(null)).toBe(false);
  });

  it("서버도 같은 때를 본다: 정리가 끝나기 전에 온 조립 설명서 요청은 분석만 하는 턴이 되고, 끝난 뒤에는 조립 설명서 턴이 된다", async () => {
    const p = await setup("웹 AI로 단추를 누른 사람", true);
    const notes: string[] = [];
    setWebAiModelFactory(() => { const model = scriptedModel([{ text: "네." }]); return { ...model, call: async (request, onText, onEvent) => { notes.push(request.system.map((b) => b.text).join("\n")); return model.call(request, onText, onEvent); } }; });
    const early = await say(p.token, { projectId: p.id, text: "내 조립 설명서를 만들어 주세요", channel: "main", instruction: true });
    expect(early.status).toBe(200);
    expect(early.sent.analysisFirst).toBe(true);
    expect(notes[0]).toContain("조립 설명서 전에 아이디어 분석부터");
    expect(notes[0]).not.toContain("# 설계 만들기");
    await p.call("set_project_scope", { projectId: p.id, scope: sampleScope() });
    // 분석은 있지만 아직 누르지 않았다
    const waiting = await say(p.token, { projectId: p.id, text: "내 조립 설명서를 만들어 주세요", channel: "main", instruction: true });
    expect(waiting.sent.analysisFirst).toBe(true);
    await pressBuildStart(p.token, p.id);
    const ready = await say(p.token, { projectId: p.id, text: "내 조립 설명서를 만들어 주세요", channel: "main", instruction: true });
    expect(ready.sent.analysisFirst).toBe(false);
    expect(notes[notes.length - 1]).toContain("# 설계 만들기");
  });

  it("화면은 그 규칙을 쓴다: 아이디어를 정리하는 동안에는 체크리스트 카드도 조립 설명서 카드도 그리지 않는다", async () => {
    const source = await readFile(path.join(__dirname, "..", "apps", "web", "app", "project-workspace.tsx"), "utf8");
    expect(source).toContain("!(connectorOnly&&(wantsInstruction(project)||ideaBuilding(project)))");
    // 조립 설명서 카드는 대화 화면에 따로 없다. 분석 뒤의 '설계 받기' 단추 하나가 설계 턴(instruction)을 보낸다
    expect(source).not.toContain("<InstructionCard");
    expect(source).toContain("text:BUILD_CONTINUE_TEXT,instruction:true");
    const card = await readFile(path.join(__dirname, "..", "apps", "web", "app", "instruction-card.tsx"), "utf8");
    expect(card).toContain('export { wantsInstruction } from "../lib/suggest"');
    // 옆줄의 '시작하기'도 같다: 정리가 끝나기 전에는 '조립 설명서 받기' 대신 '아이디어 정리하기'를 둔다
    const start = await readFile(path.join(__dirname, "..", "apps", "web", "app", "start-checklist.tsx"), "utf8");
    expect(start).toContain("instructionDone || projects.some(ideaBuildingDone)");
    expect(start).toContain('label: "아이디어 정리하기"');
  });
});

describe("분석은 설계 정리에 그리고, 대화에는 칩만 둔다 (저장된 분석으로만 그린다)", () => {
  const analysis: IdeaAnalysis = normalizeAnalysis({
    areas: [
      { area: "ee", percent: 20, items: [{ name: "센서 내장 보드", desc: "", flames: 2 }, { name: "배터리와 충전", desc: "", flames: 3 }] },
      { area: "me", percent: 15, items: [{ name: "다리 밴드", desc: "", flames: 2 }] },
      { area: "sw", percent: 65, items: [{ name: "펌웨어", desc: "", flames: 2 }, { name: "걸음 순간 찾기", desc: "", flames: 5, easierIf: "공개된 알고리즘" }, { name: "휴대폰 앱", desc: "", flames: 3 }, { name: "잘못된 걸음 판단", desc: "", flames: 4, easierIf: "기준 자료" }, { name: "기록 저장", desc: "", flames: 1 }] }
    ],
    chief: { flames: 4, comment: "가장 큰 덩어리는 소프트웨어예요. 노드 하나부터 쌓으면 갈 수 있어요.", easierIf: ["센서 내장 보드를 쓰면 회로가 가벼워요"] }
  } as AnalysisInput, "2026-12-08T03:00:00.000Z");

  it("영역마다 쉬운 이름과 약어, 비율, 가장 어려운 항목의 불꽃, 대표 항목 세 개(어려운 것부터)와 나머지 개수를 낸다", () => {
    const card = analysisCard(analysis);
    expect(card.areas.map((a) => [a.label, a.code, a.percent, a.flames])).toEqual([["전자 회로", "HW-EE", 20, 3], ["기구·하우징", "HW-ME", 15, 2], ["소프트웨어", "SW", 65, 5], ["디자인", "ID", 0, 0]]);
    expect(card.areas.reduce((sum, a) => sum + a.percent, 0)).toBe(100);
    expect(card.shown.map((a) => a.area)).toEqual(["ee", "me", "sw"]);
    const sw = card.areas[2];
    expect(sw.items.map((i) => i.name)).toEqual(["걸음 순간 찾기", "잘못된 걸음 판단", "휴대폰 앱"]);
    expect(sw.items).toHaveLength(KEY_ITEMS);
    expect(sw.more).toBe(2);
    expect(card.overall).toBe(4);
    expect(card.comment).toBe("가장 큰 덩어리는 소프트웨어예요.");
    expect(card.summary).toContain("소프트웨어 SW 65%, 난이도 5 중 5");
    expect(card.summary).toContain("전체 난이도 5 중 4");
  });

  it("총평은 첫 문장 한 줄만 싣고, 너무 길면 자른다", () => {
    expect(oneLine("짧아요")).toBe("짧아요");
    expect(oneLine("첫 문장이에요. 둘째 문장이에요.")).toBe("첫 문장이에요.");
    expect(oneLine("가".repeat(300)).length).toBe(110);
  });

  it("그림: 전체 막대와 영역별 막대, 불꽃(읽는 프로그램에는 '난이도 5 중 n'). 대화가 아니라 설계 정리의 분석 구역에 그린다", async () => {
    const open = renderToStaticMarkup(createElement(AnalysisGraph, { card: analysisCard(analysis) }));
    expect(open).toContain('role="img" aria-label="개발 비율: 전자 회로 HW-EE 20%');
    expect(open).toContain("flex-grow:65");
    expect(open).toContain("width:65%");
    expect(open).toContain("<b>전자 회로</b> <small>HW-EE</small>");
    expect(open).toContain('aria-label="난이도 5 중 5"');
    expect((open.match(/<svg class="on"/g) ?? []).length).toBe(4 + 3 + 2 + 5); // 전체 + 세 영역
    expect(open).toContain("걸음 순간 찾기 · 잘못된 걸음 판단 · 휴대폰 앱 외 2개");
    // 문서: 분석 구역에 그래프와 총평, 그리고 사람이 누르는 '설계 받기'
    const p = await setup("설계 정리를 보는 사람");
    await p.call("set_project_scope", { projectId: p.id, scope: sampleScope() });
    const project = await p.read(p.id);
    const items = workbenchItems(project);
    expect(items[0].id).toBe(DOC_ITEM_ID);
    expect(items[0].label).toBe("설계 정리");
    const doc = renderToStaticMarkup(createElement(DesignDocView, { project, items, changed: latestChanges(project), focus: null, busy: false, onOpenItem: () => {}, onAction: () => {} }));
    expect(doc).toContain('data-section="analysis"');
    expect(doc).toContain("방금 바뀜");
    expect(doc).toContain('role="img" aria-label="개발 비율:');
    expect(doc).toContain(">설계 받기</button>");
    expect(doc).toContain("항목 전체 보기");
    // 대화 화면은 분석 카드를 그리지 않고 칩 한 줄만 둔다
    const source = await readFile(path.join(__dirname, "..", "apps", "web", "app", "project-workspace.tsx"), "utf8");
    expect(source).not.toContain("AnalysisChatCard");
    expect(source).toContain("설계 정리가 바뀌었어요");
    expect(source).toContain("goChips(changedHere)"); // 답 아래의 단추(lib/narrow.ts의 goTargets)가 바뀐 구역으로 데려간다
    expect(source).toContain("openDoc(g.section)");
  });

  it("분석을 저장한 도구가 대장의 말에 분석 사본을 붙인다. 그 말에는 비율을 글로 적지 않는다 (세 경로가 같은 도구를 쓴다)", async () => {
    const p = await setup("분석 카드를 보는 사람");
    await p.call("set_project_scope", { projectId: p.id, scope: sampleScope() });
    const first = await p.read(p.id);
    const carrier = first.messages.find((m) => m.analysis)!;
    expect(carrier.role).toBe("assistant");
    expect(carrier.agent).toBe("chief");
    expect(carrier.analysis).toEqual(first.scope!.analysis);
    expect(carrier.text).not.toContain("개발 비율");
    expect(carrier.text).not.toMatch(/HW-EE \d+%/);
    expect(carrier.text).toContain("난이도 5 중 3");
    // 이 기록은 대장의 말풍선이 아니라 조의 한 줄로 접힌다
    expect(carrier.by).toBe("jo");
    expect(carrier.shared).toBe(true);
    // 대화에는 총평 한 줄만: 쉬워지는 길 목록은 설계 정리에 있다
    expect(carrier.text).not.toContain("이게 채워지면");
    expect(carrier.text).toContain("'설계 정리'");
    // 도구 층이 이 말에 바뀐 구역을 붙인다(칩)
    expect(carrier.changes!.map((c) => c.label)).toEqual(expect.arrayContaining(["개요", "분석", "기능"]));
    expect(chipCarriers(first.messages, first.scope!.analysis).get(carrier.id)!.some((c) => c.section === "analysis")).toBe(true);
    // 같은 분석을 그대로 다시 저장하면 바뀐 구역이 없다(칩이 또 생기지 않는다)
    await p.call("set_project_scope", { projectId: p.id, scope: sampleScope() });
    const same = await p.read(p.id);
    expect(same.messages.filter((m) => m.analysis)).toHaveLength(2);
    expect(same.messages.filter((m) => m.changes?.length)).toHaveLength(1);
    await p.edit(p.id, (x) => { x.messages = x.messages.filter((m) => m.id === carrier.id || !m.analysis); for (const m of x.messages) m.createdAt = "2026-12-08T00:00:00.000Z"; });
    // 분석을 다시 내면 새 말이 가장 최근 카드가 되고, 앞의 것은 그때의 분석을 그대로 들고 접힌다
    await p.call("set_project_scope", { projectId: p.id, scope: sampleScope({ analysis: sampleAnalysis({ chief: { flames: 4, comment: "다시 보니 조금 더 어려워요.", easierIf: ["예제 코드"] } }) }) });
    const second = await p.read(p.id);
    const cards = analysisCarriers(second.messages, second.scope!.analysis);
    const ids = second.messages.filter((m) => m.analysis).map((m) => m.id);
    expect(ids).toHaveLength(2);
    expect([...cards.keys()]).toEqual(ids);
    expect(cards.get(ids[0])!.latest).toBe(false);
    expect(cards.get(ids[0])!.analysis.chief.flames).toBe(3);
    expect(cards.get(ids[1])!.latest).toBe(true);
    expect(cards.get(ids[1])!.analysis.chief.flames).toBe(4);
    // 고친 분석의 말에는 '분석' 칩만 붙는다(개요·기능은 그대로다)
    expect(second.messages.find((m) => m.id === ids[1])!.changes).toEqual([{ section: "analysis", label: "분석" }]);
    expect([...latestChanges(second)]).toEqual(["analysis"]);
  });

  it("사본이 없는 예전 기록은 분석을 저장한 시각에 대장이 남긴 말에 지금의 분석을 붙인다. 분석이 없으면 아무 카드도 없다", () => {
    const messages = [
      { id: "u1", role: "user" as const, createdAt: "2026-12-08T02:59:00.000Z" },
      { id: "a1", role: "assistant" as const, agent: "chief" as const, channel: "main" as const, createdAt: analysis.updatedAt },
      { id: "a2", role: "assistant" as const, agent: "chief" as const, channel: "main" as const, createdAt: "2026-12-08T03:05:00.000Z" }
    ];
    expect([...analysisCarriers(messages, analysis).entries()]).toEqual([["a1", { analysis, latest: true }]]);
    expect(analysisCarriers(messages, null).size).toBe(0);
    expect(analysisCarriers([{ ...messages[0] }], analysis).size).toBe(0);
  });

  it("대장에게: 정리는 화면의 설계 정리가 맡고 대화에서는 이야기만 한다. 세 경로 모두(서버 안내)와 웹 규칙, 도구 결과가 같은 말을 한다", async () => {
    expect(SERVER_INSTRUCTIONS).toContain("'설계 정리'가 맡는다");
    expect(SERVER_INSTRUCTIONS).toContain("설계 전체, 부품 목록, 분석을 대화에 다시 적지 않는다");
    expect(SERVER_INSTRUCTIONS).toContain("전체 정리는 사용자가 해 달라고 할 때만");
    // 겹치던 문장은 걷어 냈다(지침은 호출마다 값을 낸다)
    expect(rulesText()).not.toContain("개발 비율: HW-EE");
    expect(rulesText()).not.toContain("이미 한 말을 되풀이하지 않는다");
    expect(rulesText()).toContain("그 물음에만 짧게 답한다");
    // 사람만 하는 일은 그대로다
    expect(rulesText()).toContain("'설계 받기', 설계를 확정하는 '빌드 시작', '완성', '다음 버전'은 사람만 화면의 버튼으로 한다");
    expect(SERVER_INSTRUCTIONS).toContain("회로 승인, 3D 목업 승인, 대장간 입장은 사람만");
    const p = await setup("도구 결과를 읽는 AI");
    const result = await p.call("set_project_scope", { projectId: p.id, scope: sampleScope() });
    expect(result.content[0].text).toContain("비율·항목을 다시 적지 말고");
  });
});

describe("답을 기다리는 동안의 진행 목록 (실제로 온 사건으로만)", () => {
  const run = (events: ProgressEvent[], from = emptyProgress("wait")) => events.reduce(reduceProgress, from);

  it("보낸 직후에는 '생각하는 중'이라고 하지 않는다. 모델을 기다리기 시작했다는 소식이 와야 한다", () => {
    expect(phaseText(emptyProgress("send"))).toBe("전하는 중");
    expect(phaseText(emptyProgress("wait"))).toBe("답을 기다리는 중");
    expect(phaseText(run([{ type: "status", text: "생각하는 중", phase: "think" }]))).toBe("생각하는 중");
    expect(run([{ type: "status", text: "생각하는 중", phase: "think" }]).steps).toEqual([]);
    expect(phaseText(run([{ type: "delta" }]))).toBe("답을 쓰는 중");
  });

  it("도구 한 번이 한 줄: 시작하면 '하는 중', 끝나면 됨 또는 안 됨. 도는 동안에는 그 줄이 지금 하는 일이다", () => {
    let state = run([{ type: "status", text: "생각하는 중", phase: "think" }, { type: "status", text: "프로젝트 상태 읽기", step: { id: "1", state: "run" } }]);
    expect(state.steps).toEqual([{ key: "t1", label: "프로젝트 상태 읽기", state: "run" }]);
    expect(phaseText(state)).toBeNull();
    state = run([{ type: "status", text: "프로젝트 상태 읽기", step: { id: "1", state: "ok" } }, { type: "status", text: "생각하는 중", phase: "think" }, { type: "status", text: "회로 내고 검사받기", step: { id: "2", state: "run" } }, { type: "status", text: "회로 내고 검사받기", step: { id: "2", state: "fail" } }], state);
    expect(state.steps.map((s) => [s.label, s.state])).toEqual([["프로젝트 상태 읽기", "ok"], ["회로 내고 검사받기", "fail"]]);
    expect(finishedSteps(state)).toEqual([{ label: "프로젝트 상태 읽기", ok: true }, { label: "회로 내고 검사받기", ok: false }]);
    expect(stepsSummary(finishedSteps(state))).toBe("한 일 2가지 · 안 된 것 1가지");
    // 같은 시작 소식이 두 번 와도 줄은 하나다
    expect(run([{ type: "status", text: "회로 내고 검사받기", step: { id: "2", state: "run" } }], state).steps).toHaveLength(2);
  });

  it("연결 앱은 진행 글만 보낸다: 글마다 한 줄이 되고, 다음 소식이 오면 앞 줄이 끝난 것으로 바뀐다", () => {
    let state = run([{ type: "status", text: "프로젝트를 읽는 중…" }, { type: "status", text: "프로젝트를 읽는 중…" }]);
    expect(state.steps).toEqual([{ key: "s1", label: "프로젝트를 읽는 중", state: "run" }]);
    state = run([{ type: "status", text: "회로를 검사하는 중" }], state);
    expect(state.steps.map((s) => s.state)).toEqual(["ok", "run"]);
    state = run([{ type: "delta" }], state);
    expect(state.steps.map((s) => s.state)).toEqual(["ok", "ok"]);
    expect(phaseText(state)).toBe("답을 쓰는 중");
    // 사람 확인을 기다린다는 글은 '한 일'이 아니다
    expect(run([{ type: "status", text: "컴퓨터의 연결 앱 창에서 확인해 주세요: 명령 실행" }], state).steps).toHaveLength(2);
  });

  it("조수의 진행처럼 도구 안에서 온 글은 그 도구가 끝날 때 함께 끝난다. 끝나면 남은 줄이 없다", () => {
    const state = run([{ type: "status", text: "조수에게 사전 조사 맡기기", step: { id: "1", state: "run" } }, { type: "status", text: "조수가 자료를 찾고 있어요 (검색 1번)" }, { type: "status", text: "조수에게 사전 조사 맡기기", step: { id: "1", state: "ok" } }]);
    expect(state.steps.map((s) => s.state)).toEqual(["ok", "ok"]);
    expect(run([{ type: "status", text: "새 일", step: { id: "9", state: "run" } }, { type: "done" }]).steps[0].state).toBe("ok");
  });

  it("걸린 시간과 기록에 남길 모양", () => {
    expect(elapsedText(0)).toBe("0:00");
    expect(elapsedText(7_400)).toBe("0:07");
    expect(elapsedText(723_000)).toBe("12:03");
    expect(keepSteps(Array.from({ length: 80 }, (_, i) => ({ label: `일 ${i} ` + "가".repeat(200), ok: true }))).length).toBe(40);
    expect(keepSteps([{ label: "  읽기…  ", ok: true }])).toEqual([{ label: "읽기", ok: true }]);
  });

  it("웹 안의 AI의 한 턴: 생각하는 중 → 도구 시작·끝 → 글. 끝난 답에는 '한 일'이 이름표로 남는다(넣은 값은 남기지 않는다)", async () => {
    const p = await setup("진행을 보는 사람", true);
    setWebAiModelFactory(() => scriptedModel([
      { tools: [{ name: "get_project", input: { projectId: p.id } }, { name: "submit_circuit", input: { projectId: p.id } }] },
      { text: "읽어 봤어요." }
    ]));
    const turn = await say(p.token, { projectId: p.id, text: "지금 어디까지 됐어요?", channel: "main" });
    const status = turn.events.filter((e) => e.type === "status");
    expect(status[0]).toEqual({ type: "status", text: "생각하는 중", phase: "think" });
    expect(status.slice(1, 5)).toEqual([
      { type: "status", text: "프로젝트 상태 읽기", step: { id: "1", state: "run" } },
      { type: "status", text: "프로젝트 상태 읽기", step: { id: "1", state: "ok" } },
      { type: "status", text: "회로 내고 검사받기", step: { id: "2", state: "run" } },
      { type: "status", text: "회로 내고 검사받기", step: { id: "2", state: "fail" } }
    ]);
    expect(status[5]).toEqual({ type: "status", text: "생각하는 중", phase: "think" });
    // 화면이 하는 대로 사건을 차례로 넣으면 끝난 목록이 나온다
    const shown = turn.events.reduce((state, e) => e.type === "status" || e.type === "delta" || e.type === "done" ? reduceProgress(state, e) : state, emptyProgress("wait"));
    expect(finishedSteps(shown)).toEqual([{ label: "프로젝트 상태 읽기", ok: true }, { label: "회로 내고 검사받기", ok: false }]);
    const saved = (await p.read(p.id)).messages.at(-1)!;
    expect(saved.text).toContain("읽어 봤어요.");
    expect(saved.steps).toEqual([{ label: "프로젝트 상태 읽기", ok: true }, { label: "회로 내고 검사받기", ok: false }]);
    expect(JSON.stringify(saved.steps)).not.toContain(p.id);
  });

  it("끝난 턴의 '한 일'에는 웹 검색·링크 읽기 횟수도 들어간다", () => {
    expect(turnSteps({ toolCalls: [{ name: "record_part_source", ok: true }], web: { searches: 2, fetches: 1 } })).toEqual([{ label: "부품 출처 적기", ok: true }, { label: "웹에서 찾아보기 2번", ok: true }, { label: "링크 읽기 1번", ok: true }]);
  });

  it("연습 모드: '분석'이나 '정리해'라고 하면 예시 분석을 넣는 턴이 된다(대화 안의 그래프를 볼 수 있다)", async () => {
    const p = await setup("연습 모드로 보는 사람", true);
    const model = mockModelFor({ projectId: p.id, projectName: "걸음 코치", channel: "main", mode: "work" }, "이 아이디어에 어떤 개발이 얼마나 들어가는지 먼저 정리해줘");
    setWebAiModelFactory(() => model);
    await say(p.token, { projectId: p.id, text: "이 아이디어에 어떤 개발이 얼마나 들어가는지 먼저 정리해줘", channel: "main" });
    const after = await p.read(p.id);
    expect(after.scope?.analysis).toBeTruthy();
    expect(after.messages.some((m) => m.analysis)).toBe(true);
    expect(gateState(after)).toBe("need_person");
    // 설계 정리가 생기고, 이 턴의 말에 바뀐 구역이 붙어 있다
    expect(designDoc(after).some((x) => x.key === "analysis")).toBe(true);
    expect(latestChanges(after).has("analysis")).toBe(true);
    expect(after.docPending).toBeUndefined();
  });
});

describe("도구 이름표 (화면에 보이는 '지금 하는 일')", () => {
  it("모든 도구에 이름표가 있다. 도구를 새로 만들면 lib/tool-labels.ts에도 한 줄을 넣는다", () => {
    const missing = TOOLS.map((t) => t.name).filter((name) => !TOOL_LABELS[name]);
    expect(missing).toEqual([]);
    expect(TOOL_LABELS.web_search).toBeTruthy();
    expect(TOOL_LABELS.web_fetch).toBeTruthy();
  });
  it("이름표는 짧은 한국어다: 20자 이내, 영어 낱말·괄호·도구 이름 없이", () => {
    for (const [name, label] of Object.entries(TOOL_LABELS)) {
      expect(label.length, name).toBeLessThanOrEqual(20);
      expect(label, name).toMatch(/[가-힣]/);
      expect(label, name).not.toMatch(/[A-Za-z()_]/);
    }
    // 표에 없는 이름이 와도 영어 도구 이름을 그대로 내지 않는다
    expect(toolLabel("some_new_tool")).toBe("달그락 도구 쓰기");
    expect(toolLabel("some_new_tool", "새 도구의 제목")).toBe("새 도구의 제목");
  });
  it("이름표 표에 지금 없는 도구가 남아 있지 않다(서버 도구 두 개와 웹 안의 AI의 묶음 읽기는 뺀다)", () => {
    const known = new Set(TOOLS.map((t) => t.name));
    expect(Object.keys(TOOL_LABELS).filter((name) => !known.has(name) && name !== "web_search" && name !== "web_fetch" && name !== "load_tools")).toEqual([]);
  });
});
