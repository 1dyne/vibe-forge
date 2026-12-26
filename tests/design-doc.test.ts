// 설계 정리: 대화 옆의 문서 한 장과 "이번에 바뀐 구역" 찾기 (lib/design-doc.ts).
// 문서는 저장된 프로젝트 데이터로만 만든다. 데이터가 없는 구역은 나오지 않고, 값이 없으면 통과처럼 보이지 않는다.
import { describe, expect, it } from "vitest";
import { normalizeAnalysis, type AnalysisInput } from "../apps/web/lib/analysis";
import { DOC_ITEM_ID, changedSections, chipCarriers, designDoc, designDocMarkdown, hasDesignData, latestChangeMark, latestChanges, noteDocChanges, sectionPrints, takeDocChanges } from "../apps/web/lib/design-doc";
import { workbenchItems } from "../apps/web/lib/workbench";
import type { ChatMessage, LocalProject } from "../apps/web/lib/project-types";

const base = (): LocalProject => ({ id: "p1", name: "걸음 코치", idea: "다리에 차는 센서로 걸음을 읽는 장치", oneLiner: "다리에 차는 걸음 센서", stage: "idea", designRevision: 1, slots: [], tasks: [], messages: [], build: null, lastAgentMode: "mock", createdAt: "2026-12-08T00:00:00.000Z", updatedAt: "2026-12-08T00:00:00.000Z" });

const analysis = (flames: 3 | 4 = 3, at = "2026-12-08T03:00:00.000Z") => normalizeAnalysis({
  areas: [
    { area: "ee", percent: 30, items: [{ name: "센서 보드", desc: "", flames: 2 }] },
    { area: "sw", percent: 70, items: [{ name: "걸음 찾기", desc: "", flames: 4, easierIf: "공개된 알고리즘" }] }
  ],
  chief: { flames, comment: "소프트웨어가 큰 덩어리예요.", easierIf: ["공개된 알고리즘을 쓰면 쉬워져요"] }
} as AnalysisInput, at);

const scope = (flames: 3 | 4 = 3, at?: string) => ({
  motion: "none", brain: "onboard", label: "혼자 도는 장치", why: "작은 보드가 혼자 일해요.", examples: [],
  estimate: { minKRW: 20000, maxKRW: null, weeks: "1~2주", difficulty: 3, basis: "assumed" }, risks: [], domains: [], nextTier: null,
  territory: { verified: false, buildId: null, note: "" }, checkAt: [],
  blocks: [{ key: "brain", need: "센서 값을 읽는다", options: [{ name: "작은 개발 보드", costKRW: 8000, difficulty: 2, good: "", tradeoff: "" }], recommended: 0, why: "" }],
  analysis: analysis(flames, at), updatedAt: at ?? "2026-12-08T03:00:00.000Z"
}) as unknown as NonNullable<LocalProject["scope"]>;

const plan = (budgetKRW: number | null, prices: Array<number | null>) => ({
  track: "hardware", summary: "", board: { choice: "esp32", model: "ESP32 보드", why: "", alternatives: "" }, connection: { method: "breadboard", why: "" },
  modules: prices.map((estPriceKRW, i) => ({ function: `기능 ${i + 1}`, part: `부품 ${i + 1}`, why: "", connection: "", whereToBuy: "", searchKeyword: "", estPriceKRW, difficulty: "쉬움" })),
  structure: [], stages: [{ title: "센서 읽기", goal: "값이 화면에 보여요", learn: "", practice: "", doneWhen: "", parts: [] }], prerequisites: [],
  cost: { totalKRW: prices.reduce<number>((s, x) => s + (x ?? 0), 0), budgetKRW, verdict: budgetKRW == null ? "unknown" : "within", options: [], marginNote: "" },
  fabrication: { needs3DPrint: false, plan: "" }, risks: [], updatedAt: "2026-12-08T04:00:00.000Z"
}) as unknown as NonNullable<LocalProject["buildPlan"]>;

const build = (verdicts: Array<"pass" | "fail" | "unknown">) => ({
  status: "ready", createdAt: "2026-12-08T05:00:00.000Z", artifacts: [{ id: "c1", kind: "circuit", filename: "circuit-plan.md", mimeType: "text/markdown", content: "회로", createdAt: "2026-12-08T05:00:00.000Z" }],
  blueprint: { title: "회로", board: "ESP32 보드", supplyVoltage: 5, components: [{ ref: "U1", type: "board", valueOrModel: "ESP32 보드", reason: "두뇌" }], nets: [], enclosure: { widthMm: 40, depthMm: 40, heightMm: 20, wallMm: 2 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: ["전지 극성을 확인해요"] },
  checks: verdicts.map((verdict, i) => ({ id: `c${i}`, verdict, message: "" })),
  evaluator: { summary: "", hw: { verdict: "unknown", findings: [], requiredMeasurements: [] }, sw: { verdict: "unknown", findings: [], requiredRuns: [] } }
}) as unknown as NonNullable<LocalProject["build"]>;

const keys = (p: LocalProject) => designDoc(p).map((s) => s.key);
const fact = (p: LocalProject, key: string, label: string) => designDoc(p).find((s) => s.key === key)!.facts.find((f) => f.label === label);

describe("설계 정리 문서: 저장된 데이터로만, 있는 구역만", () => {
  it("저장된 설계가 없으면 문서도, 작업대의 항목도 없다", () => {
    const p = base();
    expect(hasDesignData(p)).toBe(false);
    expect(designDoc(p)).toEqual([]);
    expect(designDoc(null)).toEqual([]);
    expect(workbenchItems(p).some((i) => i.id === DOC_ITEM_ID)).toBe(false);
  });

  it("데이터가 생긴 구역만 정해진 순서로 나온다. 설계가 하나라도 있으면 작업대의 맨 앞 항목이 된다", () => {
    const p = { ...base(), scope: scope() };
    expect(keys(p)).toEqual(["what", "analysis", "blocks"]);
    expect(workbenchItems(p)[0]).toMatchObject({ id: DOC_ITEM_ID, kind: "design", label: "설계 정리" });
    p.buildPlan = plan(50000, [8000, 12000]);
    expect(keys(p)).toEqual(["what", "analysis", "blocks", "parts", "plan"]);
    p.build = build(["pass"]);
    p.researchBriefs = [{ id: "r1", question: "걸음을 어떻게 재나요", focus: [], why: "", findings: [{ topic: "센서 위치", claim: "정강이에 붙여요", sourceUrl: "https://example.org/gait", confidence: "medium", confidenceNote: "", meaning: "" }], notFound: ["적정 표본 속도"], sources: [], health: true, by: "own_ai", at: "2026-12-08T02:00:00.000Z" }];
    expect(keys(p)).toEqual(["what", "analysis", "blocks", "research", "parts", "circuit", "plan"]);
    const research = designDoc(p).find((s) => s.key === "research")!;
    expect(research.lines.find((l) => l.url)).toMatchObject({ url: "https://example.org/gait", urlLabel: "example.org" });
    // 확인하지 못한 것은 본문에 줄줄이 적지 않고 따로 모은다(화면은 자세히 보기에서만 접어 보여 준다)
    expect(research.unknowns).toContain("적정 표본 속도");
    expect(research.notes.join(" ")).not.toContain("확인하지 못함");
    expect(research.notes[0]).toContain("의료 조언이 아니고");
  });

  it("분석 구역은 분석 카드와 같은 그래프 데이터를 쓴다(비율 합 100, 영역별 불꽃)", () => {
    const s = designDoc({ ...base(), scope: scope(4) }).find((x) => x.key === "analysis")!;
    expect(s.graph!.areas.reduce((sum, a) => sum + a.percent, 0)).toBe(100);
    expect(s.graph!.overall).toBe(4);
    expect(s.lead).toBe("소프트웨어가 큰 덩어리예요.");
    expect(s.links).toEqual([{ target: "document:scope", label: "항목 전체 보기" }]);
  });

  it("값이 없으면 통과처럼 보이지 않는다: 모르는 가격·예산·검사·승인은 그렇다고 적고 표시를 단다", () => {
    const p = { ...base(), scope: scope(), buildPlan: plan(null, [8000, null]), build: build(["pass", "unknown"]) };
    expect(fact(p, "parts", "예산")).toEqual({ label: "예산", value: "정하지 않았어요", flag: "unknown" });
    expect(fact(p, "parts", "예산과 견주면")).toMatchObject({ value: "예산 미정", flag: "unknown" });
    const parts = designDoc(p).find((s) => s.key === "parts")!;
    expect(parts.lines[1].meta).toBe("가격 미정");
    expect(fact(p, "parts", "살 것")).toEqual({ label: "살 것", value: "8,000원+ (가격 모르는 부품 빼고)", flag: "unknown" });
    // 가격을 하나도 모르면 0원이라고 하지 않는다
    expect(fact({ ...p, buildPlan: plan(null, [null, null]) }, "parts", "살 것")).toEqual({ label: "살 것", value: "아직 몰라요", flag: "unknown" });
    expect(parts.notes).toEqual(["가격을 모르는 부품 1개는 합계에 없어요."]);
    expect(fact(p, "circuit", "검사")).toEqual({ label: "검사", value: "통과 1 · 확인하지 못함 1", flag: "unknown" });
    expect(fact(p, "circuit", "확정")).toMatchObject({ value: "빌드 시작을 누르면 확정돼요" });
    // 설계가 나오면 개요에는 어림 범위 대신 설계의 합계가 보인다
    expect(fact(p, "what", "대략의 비용")).toBeUndefined();
    expect(fact(p, "what", "살 것")!.value).toMatch(/^8,000원\+/);
    expect(fact({ ...base(), scope: scope() }, "what", "대략의 비용")!.value).toBe("20,000원 ~ 아직 몰라요 (어림)");
    // 검사가 하나도 없으면 '통과'가 아니라 '아직 검사하지 않았어요'
    expect(fact({ ...p, build: build([]) }, "circuit", "검사")).toMatchObject({ value: "아직 검사하지 않았어요", flag: "unknown" });
    expect(fact({ ...p, build: build(["pass", "fail"]) }, "circuit", "검사")).toMatchObject({ value: "통과 1 · 고칠 것 1", flag: "warn" });
    // 전지인데 쓰는 시간을 못 구했으면 그렇게 적는다
    const battery = { ...p, power: { source: { kind: "battery", voltage: 3.7, capacityMah: null }, modes: [], regulatorEfficiency: 0.85, derating: 0.8, result: { avgCurrentMa: 0, peakCurrentMa: 0, hours: null, estimated: true, railWarnings: [] }, updatedAt: "" } } as unknown as LocalProject;
    expect(fact(battery, "circuit", "쓰는 시간")).toEqual({ label: "쓰는 시간", value: "계산하지 못했어요", flag: "unknown" });
  });

  it("자세한 화면으로 가는 길은 실제로 있는 작업대 항목을 가리킨다", () => {
    const p = { ...base(), scope: scope(), buildPlan: plan(50000, [8000]), build: build(["pass"]) };
    const items = workbenchItems(p);
    for (const s of designDoc(p)) for (const link of s.links) expect(items.some((i) => i.id === link.target || i.kind === link.target), `${s.key} → ${link.target}`).toBe(true);
  });

  it("'다음에 할 일'은 사람 차례가 있을 때만 나온다. 예전 기록(새 칸 없음, 모양이 다른 값)에도 깨지지 않는다", () => {
    const p: LocalProject = { ...base(), scope: scope(), buildStart: { startedAt: null } };
    expect(designDoc(p).find((s) => s.key === "next")!.lines[0].title).toContain("설계 받기");
    expect(keys({ ...p, buildStart: { startedAt: "2026-12-08T06:00:00.000Z", by: "person" } })).not.toContain("next");
    const broken = { ...base(), build: { blueprint: {} }, tasks: undefined } as unknown as LocalProject;
    expect(() => designDoc(broken)).not.toThrow();
  });

  it("내려받는 글도 같은 구역으로 만든다", () => {
    const text = designDocMarkdown({ ...base(), scope: scope() });
    expect(text).toContain("# 걸음 코치 · 설계 정리");
    expect(text).toContain("## 아이디어 분석");
    expect(text).not.toContain("## 회로");
  });
});

describe("바뀐 구역 찾기 (도구 호출 앞뒤의 지문)", () => {
  it("데이터가 그대로면 바뀐 구역이 없다. 저장 시각만 달라진 것도 바뀐 것이 아니다", () => {
    const before = sectionPrints({ ...base(), scope: scope(3, "2026-12-08T03:00:00.000Z") });
    expect(changedSections(before, sectionPrints({ ...base(), scope: scope(3, "2026-12-08T09:00:00.000Z") }))).toEqual([]);
    expect(changedSections(before, before)).toEqual([]);
  });

  it("새로 생긴 구역과 내용이 달라진 구역만, 문서 순서로 낸다. 사라진 구역과 '다음에 할 일'은 넣지 않는다", () => {
    const a = { ...base(), scope: scope(3) };
    expect(changedSections(sectionPrints(base()), sectionPrints(a)).map((c) => c.label)).toEqual(["개요", "분석", "기능"]);
    const b = { ...a, scope: scope(4), buildPlan: plan(50000, [8000]) };
    expect(changedSections(sectionPrints(a), sectionPrints(b))).toEqual([{ section: "analysis", label: "분석" }, { section: "parts", label: "부품" }, { section: "plan", label: "순서" }]);
    expect(changedSections(sectionPrints(b), sectionPrints(a))).toEqual([{ section: "analysis", label: "분석" }]);
    expect(Object.keys(sectionPrints({ ...a, buildStart: { startedAt: null } }))).not.toContain("next");
  });

  it("도구가 말을 남겼으면 그 말에, 아니면 프로젝트에 두었다가 다음 답에 붙인다", () => {
    const p = base();
    const before = { prints: sectionPrints(p), ids: new Set(p.messages.map((m) => m.id)) };
    p.scope = scope();
    p.messages.push({ id: "m1", role: "assistant", agent: "chief", text: "분석을 저장했어요", createdAt: "2026-12-08T03:00:00.000Z" });
    expect(noteDocChanges(p, before.prints, before.ids).map((c) => c.section)).toEqual(["what", "analysis", "blocks"]);
    expect(p.messages[0].changes!.map((c) => c.label)).toEqual(["개요", "분석", "기능"]);
    expect(p.docPending).toBeUndefined();
    // 말을 남기지 않는 도구: 프로젝트에 둔다 → 다음 답이 가져간다
    const again = { prints: sectionPrints(p), ids: new Set(p.messages.map((m) => m.id)) };
    p.buildPlan = plan(50000, [8000]);
    noteDocChanges(p, again.prints, again.ids);
    expect(p.messages[0].changes).toHaveLength(3);
    expect(p.docPending).toEqual([{ section: "parts", label: "부품" }, { section: "plan", label: "순서" }]);
    expect(latestChanges(p).has("parts")).toBe(true);
    expect(takeDocChanges(p)).toEqual({ changes: [{ section: "parts", label: "부품" }, { section: "plan", label: "순서" }] });
    expect(p.docPending).toBeUndefined();
    expect(takeDocChanges(p)).toEqual({});
    // 바뀐 것이 없는 호출은 아무것도 남기지 않는다
    const same = { prints: sectionPrints(p), ids: new Set(p.messages.map((m) => m.id)) };
    expect(noteDocChanges(p, same.prints, same.ids)).toEqual([]);
    expect(p.docPending).toBeUndefined();
  });
});

describe("대화의 칩과 문서의 '방금 바뀜'", () => {
  const say = (id: string, role: "user" | "assistant", extra: Partial<ChatMessage> = {}): ChatMessage => ({ id, role, text: "", createdAt: `2026-12-08T03:0${id.slice(1)}:00.000Z`, ...(role === "assistant" ? { agent: "chief" as const, channel: "main" as const } : {}), ...extra });

  it("바뀜이 붙은 달그락의 말에만 칩이 생긴다. 사람의 말과 바뀜이 없는 말에는 없다", () => {
    const messages = [say("u1", "user"), say("a2", "assistant", { changes: [{ section: "parts", label: "부품" }, { section: "analysis", label: "분석" }] }), say("a3", "assistant")];
    const chips = chipCarriers(messages, null);
    expect([...chips.keys()]).toEqual(["a2"]);
    expect(chips.get("a2")).toEqual([{ section: "analysis", label: "분석" }, { section: "parts", label: "부품" }]);
    expect(latestChangeMark(chips, messages)).toBe("doc:a2");
    expect(latestChangeMark(new Map(), messages)).toBeNull();
  });

  it("예전 기록: 분석 사본만 있는 말에도 '분석' 칩이 생긴다(기록을 고쳐 쓰지 않는다). 사본조차 없으면 저장 시각으로 찾는다", () => {
    const a = analysis();
    const withCopy = [say("u1", "user"), say("a2", "assistant", { analysis: a })];
    expect(chipCarriers(withCopy, a).get("a2")).toEqual([{ section: "analysis", label: "분석" }]);
    expect(withCopy[1].changes).toBeUndefined();
    const older = [say("u1", "user"), say("a2", "assistant", { createdAt: a.updatedAt }), say("a3", "assistant")];
    expect([...chipCarriers(older, a).entries()]).toEqual([["a2", [{ section: "analysis", label: "분석" }]]]);
    expect(chipCarriers(older, null).size).toBe(0);
  });

  it("'방금 바뀜'은 가장 최근 턴의 것만: 사람의 말을 만나면 멈춘다. 그 턴이 아무것도 안 바꿨으면 표시가 없다", () => {
    const first = [say("u1", "user"), say("a2", "assistant", { changes: [{ section: "analysis", label: "분석" }] })];
    expect([...latestChanges({ messages: first })]).toEqual(["analysis"]);
    // 같은 턴의 말 여럿(도구가 남긴 말 + 마지막 답)은 합친다. 대장이 자동으로 넘긴 지시는 턴을 끊지 않는다
    const turn = [...first, say("u3", "user"), say("a4", "assistant", { changes: [{ section: "parts", label: "부품" }] }), say("u5", "user", { auto: true }), say("a6", "assistant", { changes: [{ section: "circuit", label: "회로" }] })];
    expect([...latestChanges({ messages: turn })].sort()).toEqual(["circuit", "parts"]);
    // 사람이 다음 말을 보냈고 아직 답이 없으면 앞 턴의 표시가 남는다
    expect([...latestChanges({ messages: [...first, say("u3", "user")] })]).toEqual(["analysis"]);
    expect(latestChanges({ messages: [...first, say("u3", "user"), say("a4", "assistant")] }).size).toBe(0);
    expect(latestChanges(null).size).toBe(0);
    // 커넥터로 쓰면 사람의 말이 남지 않는다: 한참 전에 바뀐 것은 '방금'이 아니다
    const connector = [say("a1", "assistant", { createdAt: "2026-12-08T01:00:00.000Z", changes: [{ section: "analysis", label: "분석" }] }), say("a2", "assistant", { createdAt: "2026-12-08T03:00:00.000Z", changes: [{ section: "parts", label: "부품" }] }), say("a3", "assistant", { createdAt: "2026-12-08T03:01:00.000Z", changes: [{ section: "circuit", label: "회로" }] })];
    expect([...latestChanges({ messages: connector })].sort()).toEqual(["circuit", "parts"]);
  });
});
