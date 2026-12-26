// 사전 조사의 값: 사람이 먼저 정한다, 실패한 조사는 받지 않는다, 건강·안전 분야는 달그락이 낸다(설정).
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createProject, getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import type { LocalProject } from "../apps/web/lib/project-types";
import { runToolLoop } from "../apps/web/lib/web-ai/loop";
import { scriptedModel, fakeWebSearch } from "../apps/web/lib/web-ai/model";
import { costUsd, type ModelPrice } from "../apps/web/lib/web-ai/pricing";
import { SUBMIT_TOOL_NAME, researchCaps, researchEstimateUsd, researchHealthPaidBy, type ResearchSetup } from "../apps/web/lib/web-ai/research";
import { RESEARCH_ASK_FIRST } from "../apps/web/lib/tools/research-tools";

const PRICE = { input: 2, output: 10, cacheRead: 0.2, cacheWrite: 2.5, webSearchPer1k: 10 } as ModelPrice;
const SRC = "https://example.org/review";
let folder = "";
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "research-consent-"));
  for (const [name, file] of [["FORGE_TEST_DATA_FILE", "projects.json"], ["FORGE_TEST_USERS_FILE", "users.json"], ["FORGE_TEST_OAUTH_FILE", "oauth.json"], ["FORGE_TEST_AUDIT_FILE", "audit.jsonl"], ["FORGE_TEST_SPEND_FILE", "spend.json"]]) vi.stubEnv(name, path.join(folder, file));
  vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", "test-secret-for-research-consent-0123456789");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { vi.stubEnv("WEB_AI_RESEARCH_HEALTH_PAID_BY", ""); vi.stubEnv("WEB_AI_RESEARCH_CONSENT", ""); });

async function person(name: string, idea: string) {
  const { user, token } = await createUser(name, true);
  const vault = vaultFor(token, user.id);
  const project = await withVault(vault, () => createProject(idea, { projectName: name, oneLiner: idea, reply: "첫 답", slotUpdates: [], tasks: [] }, "mock", [], { ownerId: user.id }));
  return { user, vault, projectId: project.id };
}
type P = Awaited<ReturnType<typeof person>>;
const load = (p: P) => withVault(p.vault, () => getProject(p.projectId)) as Promise<LocalProject>;
const draft = { findings: [{ topic: "소리", claim: "방 안의 소리는 벽에서 되돌아와 울려요.", sourceUrl: SRC, sourceTitle: "검토", confidence: "medium", confidenceNote: "검토 1편", meaning: "스피커 자리를 벽에서 떼요." }], notFound: [] };
const good = () => scriptedModel([{ content: fakeWebSearch("room acoustics", [{ url: SRC, title: "검토" }]), tools: [{ name: SUBMIT_TOOL_NAME, input: draft }], usage: { input: 20_000, output: 1500, webSearches: 1 } }], "research-model");
const bad = () => scriptedModel([{ text: "못 찾았어요.", usage: { input: 20_000, output: 1500, webSearches: 1 } }, { text: "여전히 없어요.", usage: { input: 20_000, output: 500 } }, { text: "없어요.", usage: { input: 20_000, output: 500 } }], "research-model");
const SUB = costUsd(PRICE, { input: 20_000, output: 1500, cacheRead: 0, cacheWrite: 0, webSearches: 1 });
const ask = (p: P, question: string) => ({ name: "research_brief", input: { projectId: p.projectId, question, focus: ["무엇을 재는지"], why: "설계에 필요해요." } });
function run(p: P, question: string, research: ResearchSetup, consent = false) {
  const chief = scriptedModel([{ text: "찾아볼게요.", tools: [ask(p, question)], usage: { input: 5000, output: 200 } }, { text: "정리했어요.", usage: { input: 7000, output: 300 } }]);
  const spends: Array<[number, number]> = [];
  const done = withVault(p.vault, () => runToolLoop({
    model: chief, price: PRICE, system: [{ type: "text", text: "x" }], tools: [], history: [], user: "만들고 싶어요",
    context: { user: p.user, dashboardUrl: "http://localhost/", ...(consent ? { researchConsent: true } : {}) },
    limits: { maxToolCalls: 8, maxUsd: 5, maxMs: 60_000, maxTokensPerCall: 4000 }, research, onDelta: () => {}, onStatus: () => {}, onSpend: (usd, shared) => { spends.push([usd, shared]); }
  }));
  return { chief, done, spends };
}
const setup = (model: ReturnType<typeof scriptedModel>): ResearchSetup => ({ model, price: PRICE, caps: researchCaps() });
const OWN = costUsd(PRICE, { input: 12_000, output: 500, cacheRead: 0, cacheWrite: 0 });

describe("사전 조사의 값", () => {
  it("시작 값: 조사 한 번의 상한이 누르기 전 어림이고, 건강·안전 분야의 조사는 달그락 몫이다", () => {
    expect(researchEstimateUsd()).toBe(0.3);
    expect(researchHealthPaidBy()).toBe("operator");
    vi.stubEnv("WEB_AI_RESEARCH_HEALTH_PAID_BY", "user");
    expect(researchHealthPaidBy()).toBe("user");
  });

  it("사용자 몫의 조사는 사람이 누르기 전에는 보내지 않는다: 모델을 부르지 않고, 값이 없고, 화면에 띄울 질문만 남긴다", async () => {
    const p = await person("음향 상자", "방 소리를 고르게 하는 스피커 상자");
    const research = good();
    const { chief, done } = run(p, "작은 방에서 스피커를 어디에 두면 소리가 고른가요", setup(research));
    const result = await done;
    expect(research.calls).toHaveLength(0);
    expect(result.toolCalls[0]).toMatchObject({ name: "research_brief", ok: false });
    expect(JSON.stringify(chief.calls[1].messages.at(-1))).toContain(RESEARCH_ASK_FIRST.slice(0, 30));
    expect(result.usd).toBeCloseTo(OWN, 6);
    expect(result.research).toBeUndefined();
    const saved = await load(p);
    expect(saved.researchAsk?.question).toContain("스피커를 어디에");
    expect(saved.researchBriefs).toBeUndefined();
  });

  it("사람이 '조사하기'를 누른 턴: 조사를 보내고, 값은 사용자 몫이며, 띄워 둔 질문은 지운다", async () => {
    const p = await person("음향 상자 2", "방 소리를 고르게 하는 스피커 상자");
    await run(p, "작은 방에서 스피커를 어디에 두면 소리가 고른가요", setup(good())).done;
    const { done } = run(p, "작은 방에서 스피커를 어디에 두면 소리가 고른가요", setup(good()), true);
    const result = await done;
    expect(result.research).toMatchObject({ briefs: 1, usd: SUB });
    expect(result.usd).toBeCloseTo(OWN + SUB, 6);
    const saved = await load(p);
    expect(saved.researchAsk).toBeUndefined();
    expect(saved.researchBriefs).toHaveLength(1);
  });

  it("실패한 조사(결과를 내지 못했다)는 사람에게 받지 않는다. 쓴 값은 운영자 몫으로 적는다", async () => {
    const p = await person("음향 상자 3", "방 소리를 고르게 하는 스피커 상자");
    const { done, spends } = run(p, "작은 방에서 스피커를 어디에 두면 소리가 고른가요", setup(bad()), true);
    const result = await done;
    expect(result.toolCalls[0]).toMatchObject({ name: "research_brief", ok: false });
    expect(result.usd).toBeCloseTo(OWN, 6);
    expect(result.research?.usd ?? 0).toBe(0);
    expect(result.sharedUsd).toBeGreaterThan(0.1);
    expect(spends.at(-1)![1]).toBeCloseTo(result.sharedUsd, 6);
    expect((await load(p)).researchBriefs).toBeUndefined();
  });

  it("건강·안전과 닿는 조사: 사람에게 묻지 않고 보내며, 값은 달그락이 낸다", async () => {
    const p = await person("재활 밴드", "팔 재활을 돕는 몸에 차는 밴드");
    const research = good();
    const { done } = run(p, "팔 재활에서 움직임을 어떻게 재나요", setup(research));
    const result = await done;
    expect(research.calls.length).toBeGreaterThan(0);
    expect(result.toolCalls).toEqual([{ name: "research_brief", ok: true }]);
    expect(result.usd).toBeCloseTo(OWN, 6);
    expect(result.sharedUsd).toBeCloseTo(SUB, 6);
    const brief = (await load(p)).researchBriefs![0];
    expect(brief.health).toBe(true);
    expect(brief.cost?.usd).toBe(0);
  });

  it("WEB_AI_RESEARCH_HEALTH_PAID_BY=user면 건강 분야의 조사도 사람이 먼저 정한다", async () => {
    vi.stubEnv("WEB_AI_RESEARCH_HEALTH_PAID_BY", "user");
    const p = await person("재활 밴드 2", "팔 재활을 돕는 몸에 차는 밴드");
    const research = good();
    const result = await run(p, "팔 재활에서 움직임을 어떻게 재나요", setup(research)).done;
    expect(research.calls).toHaveLength(0);
    expect(result.toolCalls[0].ok).toBe(false);
  });
});
