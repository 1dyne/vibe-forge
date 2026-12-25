import { pressBuildStart, sampleAnalysis } from "./build-gate";
import { kitById } from "../apps/web/lib/bench/kits";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, SERVER_INSTRUCTIONS } from "../apps/web/lib/mcp-tools";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { betterIfBuying, checkReceipt, checkScope, referenceFindings, receiptTotals, territoryOf, type ProjectReference } from "../apps/web/lib/scope";
import { requiredSafety } from "../apps/web/lib/safety";
import { referencesFromOnboarding } from "../apps/web/lib/find/seed-refs";
import { ProfileSchema } from "../apps/web/lib/profile-schema";
import { INSTRUCTION_NOTE } from "../apps/web/lib/web-ai/prompt";
import { PROJECTS } from "../apps/web/lib/find/projects";
import { workbenchItems } from "../apps/web/lib/workbench";

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-scope-test-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-scope-tools-0123456789");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

const plan = { projectName: "책상 로봇", oneLiner: "고개를 돌리는 책상 로봇", reply: "좋아요", slotUpdates: [], tasks: [] };
const block = (key: string, names: string[], recommended = 0) => ({ key, need: `${key} 하는 일`, options: names.map((name, i) => ({ name, costKRW: 10000 * (i + 1), difficulty: 2, good: "좋은 점", tradeoff: "포기하는 점" })), recommended, why: "권고 이유" });
const scope = (over: Record<string, unknown> = {}) => ({
  motion: "little", brain: "external", why: "카메라·스피커가 있고 두뇌는 PC의 AI 서버, 고개만 돌아가요.", estimate: { minKRW: 80000, maxKRW: 200000, weeks: "3~6주", difficulty: 3, basis: "assumed" },
  risks: ["모터에 손가락이 낄 수 있어요"], domains: [], nextTier: { needs: ["바퀴와 모터 드라이버", "전지"], addedKRW: 60000 },
  blocks: [block("see", ["ESP32-S3 카메라", "USB 웹캠"]), block("move", ["SG90 서보", "스텝 모터"]), block("brain", ["PC의 로컬 AI 서버", "라즈베리파이 5"]), block("power", ["USB-C 5V"])],
  analysis: sampleAnalysis(),
  ...over
});
const buildPlan = (cost: Record<string, unknown>, modules?: unknown[]) => ({ track: "hardware", summary: "고개를 돌리는 데스크봇", board: { choice: "esp32", model: "ESP32-S3", why: "무선", alternatives: "없음" }, connection: { method: "breadboard", why: "연습" }, modules: modules ?? [{ function: "보기", part: "ESP32-S3 카메라", why: "보기", connection: "USB", whereToBuy: "디바이스마트", searchKeyword: "esp32-s3 cam", estPriceKRW: 20000, difficulty: "보통", grade: "lowest" }, { function: "움직이기", part: "SG90", why: "고개", connection: "점퍼", whereToBuy: "엘레파츠", searchKeyword: "sg90", estPriceKRW: 3000, difficulty: "쉬움", grade: "lowest" }], structure: [{ name: "머리", role: "카메라", connectsTo: "보드" }], stages: [{ title: "1", goal: "g", learn: "l", practice: "p", doneWhen: "d", parts: [] }], prerequisites: [], cost: { options: [], marginNote: "", ...cost }, fabrication: { needs3DPrint: false, plan: "상자" }, risks: [] });

async function setup(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  return { user, token, context, vault: vaultFor(token, user.id) };
}

describe("급 안내와 기능 블록 (set_project_scope)", () => {
  it("저장하고, 달그락이 실물로 확인하지 않은 영역은 서버가 그렇게 표시한다", async () => {
    const { context, vault } = await setup("데스크봇 만드는 사람");
    await withVault(vault, async () => {
      const id = ((await callTool("create_project", { idea: "카메라로 나를 보고 고개를 돌리는 책상 로봇", plan }, context)).structuredContent as { id: string }).id;
      // 모델이 '사만다 저울'을 따른다고 우겨도 저울이 아니면 확인되지 않은 영역이다
      const saved = await callTool("set_project_scope", { projectId: id, scope: scope({ verifiedBuild: "sam-scale" }) }, context);
      expect(saved.isError).toBeFalsy();
      expect(saved.content[0].text).toContain("아직 달그락에서 실물로 확인되지 않은 영역");
      const p = (await getProject(id))!;
      expect(p.scope).toMatchObject({ motion: "little", brain: "external", label: "데스크봇 (두뇌는 바깥)", territory: { verified: false, buildId: null } });
      expect(p.scope!.nextTier!.label).toBe("원격 두뇌 로봇 (바퀴·팔·드론)");
      // 도구 결과는 줄인 요약: 급 안내와 다음 할 일은 있고, 대화 기록 같은 전체 상태는 없다
      const data = saved.structuredContent as Record<string, any>;
      expect(data.scope.label).toBe("데스크봇 (두뇌는 바깥)");
      expect(data.firstTalk.blocksNotChosen).toEqual(["보기", "움직이기", "생각하기 (두뇌)", "전원"]);
      expect(data.next).toContain("set_project_scope");
      expect(data.recentMessages).toBeUndefined();
      expect(data.full).toContain("get_project");
      // 전체는 get_project에
      const full = (await callTool("get_project", { projectId: id }, context)).structuredContent as Record<string, any>;
      expect(full.recentMessages.length).toBeGreaterThan(0);
      expect(full.scope.blocks).toHaveLength(4);
    });
  });

  it("틀린 번호·겹친 블록은 거절하고, 위험 영역은 안전 검토와 확인할 곳을 붙인다", async () => {
    const { context, vault } = await setup("드론 만드는 사람");
    await withVault(vault, async () => {
      const id = ((await callTool("create_project", { idea: "사진 찍는 작은 드론", plan }, context)).structuredContent as { id: string }).id;
      const bad = await callTool("set_project_scope", { projectId: id, scope: scope({ blocks: [block("see", ["카메라"], 2), block("see", ["웹캠"])] }) }, context);
      expect(bad.isError).toBe(true);
      expect(bad.content[0].text).toContain("두 번");
      expect(bad.content[0].text).toContain("recommended");
      const drone = await callTool("set_project_scope", { projectId: id, scope: scope({ motion: "mobile", brain: "onboard", why: "프로펠러 네 개로 날아요. 리튬 전지(LiPo)를 써요.", domains: ["drone"] }) }, context);
      expect(drone.isError).toBeFalsy();
      // lithium을 빠뜨렸다고 알린다 (막지는 않는다)
      expect(drone.content[0].text).toContain("lithium");
      expect(drone.content[0].text).toContain("drone.onestop.go.kr");
      const p = (await getProject(id))!;
      expect(p.scope!.checkAt[0]).toMatchObject({ domain: "drone" });
      expect(requiredSafety(p).map((i) => i.id)).toEqual(expect.arrayContaining(["drone-props", "drone-place"]));
    });
  });
});

describe("사람이 화면에서: 블록 고르기와 참고 링크 넣기", () => {
  it("workflow 경로로 고르고 넣으며, 다시 저장해도 고른 것이 남는다", async () => {
    const { token, context, vault } = await setup("화면 쓰는 사람");
    const load = (id: string) => withVault(vault, () => getProject(id));
    const id = await withVault(vault, async () => ((await callTool("create_project", { idea: "책상 로봇", plan }, context)).structuredContent as { id: string }).id);
    await withVault(vault, () => callTool("set_project_scope", { projectId: id, scope: scope() }, context));
    const cookie = "dalgeurak_session=" + userSessionValue(token);
    const act = async (body: unknown) => workflowPost(new NextRequest(`http://localhost:3000/api/projects/${id}/workflow`, { method: "POST", headers: { "content-type": "application/json", origin: "http://localhost:3000", cookie }, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    expect((await act({ action: "scope_choose", blockKey: "see", option: 1 })).status).toBe(200);
    expect((await act({ action: "scope_choose", blockKey: "see", option: 3 })).status).toBe(409);
    expect((await act({ action: "reference_add", url: "http://example.com/x", mode: "as_is" })).status).toBe(409);
    const added = await (await act({ action: "reference_add", url: "https://github.com/someone/desk-bot#readme", mode: "modify", changes: "카메라 대신 마이크" })).json();
    const ref = added.project.references[0];
    expect(ref).toMatchObject({ url: "https://github.com/someone/desk-bot", kind: "repo", mode: "modify", license: null, readStatus: "not_read", addedBy: "person" });
    // AI가 읽어 온 내용으로 같은 링크를 고친다. 사람이 정한 방향은 남는다
    const read = await withVault(vault, () => callTool("record_reference", { projectId: id, url: "https://github.com/someone/desk-bot", title: "Desk bot", kind: "repo", license: "MIT", author: "someone", parts: ["ESP32-S3", "SG90"], connections: ["SG90 신호 → GPIO4"], summary: "고개를 돌리는 로봇", readStatus: "read" }, context));
    expect(read.isError, read.content[0].text).toBeFalsy();
    const after = (await load(id))!;
    expect(after.references).toHaveLength(1);
    expect(after.references![0]).toMatchObject({ mode: "modify", changes: "카메라 대신 마이크", license: "MIT", author: "someone", addedBy: "person", readStatus: "read" });
    // 아무도 읽지 않았는데 부품을 적으면 거절
    const fake = await withVault(vault, () => callTool("record_reference", { projectId: id, url: "https://example.com/other", title: "x", kind: "tutorial", license: null, author: null, parts: ["지어낸 부품"], readStatus: "not_read" }, context));
    expect(fake.isError).toBe(true);
    // 원문의 사진 주소를 남기면 화면이 사진으로 보여 준다. 사진 없이 다시 저장해도 남고, https가 아니거나 안 읽은 링크의 사진은 거절한다
    const base = { projectId: id, url: "https://github.com/someone/desk-bot", title: "Desk bot", kind: "repo", license: "MIT", author: "someone", parts: [], connections: [], summary: "고개를 돌리는 로봇" };
    const photo = await withVault(vault, () => callTool("record_reference", { ...base, readStatus: "read", images: [{ url: "https://raw.githubusercontent.com/someone/desk-bot/main/photo.jpg", caption: "완성품" }] }, context));
    expect(photo.isError, photo.content[0].text).toBeFalsy();
    await withVault(vault, () => callTool("record_reference", { ...base, readStatus: "read" }, context));
    expect((await load(id))!.references![0].images).toEqual([{ url: "https://raw.githubusercontent.com/someone/desk-bot/main/photo.jpg", caption: "완성품" }]);
    expect((await withVault(vault, () => callTool("record_reference", { ...base, readStatus: "read", images: [{ url: "http://example.com/a.jpg" }] }, context))).isError).toBe(true);
    expect((await withVault(vault, () => callTool("record_reference", { ...base, url: "https://example.com/unread", readStatus: "not_read", images: [{ url: "https://example.com/a.jpg" }] }, context))).isError).toBe(true);
    // 다시 저장해도 사람이 고른 블록(USB 웹캠)은 남는다
    await withVault(vault, () => callTool("set_project_scope", { projectId: id, scope: scope() }, context));
    expect((await load(id))!.scope!.blocks.find((b) => b.key === "see")!.chosen).toBe(1);
    expect((await act({ action: "reference_remove", referenceId: ref.id })).status).toBe(200);
    expect((await load(id))!.references).toEqual([]);
  });
});

describe("영수증과 가격대 (set_build_plan의 cost.receipt)", () => {
  it("영수증을 저장하고, 넣은 값끼리 대조한다", async () => {
    const { context, vault, token } = await setup("예산 있는 사람");
    await withVault(vault, async () => {
      const id = ((await callTool("create_project", { idea: "책상 로봇", plan }, context)).structuredContent as { id: string }).id;
      // 분석을 저장하고 사람이 '설계 받기'를 누른 뒤의 일이다 (그 전에는 설계 도구가 거절된다)
      await callTool("set_project_scope", { projectId: id, scope: scope() }, context);
      expect((await pressBuildStart(token, id)).status).toBe(200);
      // 예산 1억을 넘는 값도 받는다(상한 100억)
      expect((await callTool("set_maker_profile", { projectId: id, coreBehavior: "고개를 돌린다", tools: [], toolsConfirmed: true, firmwareExperience: "none", budgetKRW: 3_000_000_000 }, context)).isError).toBeFalsy();
      const rich = await callTool("set_build_plan", { projectId: id, plan: buildPlan({ priceBand: "lowest" }) }, context);
      expect(rich.isError).toBeFalsy();
      expect((rich.structuredContent as any).buildPlan.cost.receiptCheck.join(" ")).toContain("가장 싼 등급만");
      await callTool("set_maker_profile", { projectId: id, coreBehavior: "고개를 돌린다", tools: [], toolsConfirmed: true, firmwareExperience: "none", budgetKRW: 10000 }, context);
      const over = await callTool("set_build_plan", { projectId: id, plan: buildPlan({ receipt: [
        { item: "ESP32-S3 카메라", kind: "part", amountKRW: 20000, why: "보고 무선으로 보내는 두뇌 겸 눈", required: true },
        { item: "SG90 서보", kind: "part", amountKRW: 3000, why: "고개를 돌려요", required: false, swap: { to: "고개 없이 고정", saveKRW: 3000, lose: "사람을 따라 보지 못해요" } },
        { item: "그래픽카드 대여 (로컬 AI 서버)", kind: "compute", amountKRW: 30000, why: "PC에 그래픽카드가 없으면 한 달 대여", required: false, swap: null }
      ] }) }, context);
      const cost = (over.structuredContent as any).buildPlan.cost;
      expect(cost.verdict).toBe("over");
      expect(cost.receipt).toHaveLength(3);
      expect(cost.receiptCheck.join(" ")).toContain("그래픽카드 대여");
      expect(over.content[0].text).toContain("영수증 3줄");
    });
  });

  it("가진 부품은 '살 것'에서 빼고, 예산 판정은 살 것으로 한다 (가진 부품이 바뀌면 다시 나눈다)", async () => {
    const { context, vault, token } = await setup("서보를 가진 사람");
    await withVault(vault, async () => {
      const id = ((await callTool("create_project", { idea: "책상 로봇", plan }, context)).structuredContent as { id: string }).id;
      // 분석을 저장하고 사람이 '설계 받기'를 누른 뒤의 일이다 (그 전에는 설계 도구가 거절된다)
      await callTool("set_project_scope", { projectId: id, scope: scope() }, context);
      expect((await pressBuildStart(token, id)).status).toBe(200);
      const profile = { projectId: id, coreBehavior: "고개를 돌린다", tools: [], toolsConfirmed: true, firmwareExperience: "none", budgetKRW: 21000 };
      await callTool("set_maker_profile", { ...profile, ownedParts: [{ name: "SG90 서보 모터" }] }, context);
      const saved = await callTool("set_build_plan", { projectId: id, plan: buildPlan({ receipt: [
        { item: "ESP32-S3 카메라", kind: "part", amountKRW: 20000, why: "두뇌 겸 눈", required: true },
        { item: "SG90", kind: "part", amountKRW: 3000, why: "고개", required: true }
      ] }) }, context);
      const cost = (saved.structuredContent as any).buildPlan.cost;
      // 전체 23,000원 중 서보 3,000원은 가졌으니 살 것은 20,000원: 예산 21,000원의 95% → 빠듯함(예전 계산이면 '초과')
      expect(cost).toMatchObject({ totalKRW: 23000, ownedKRW: 3000, toBuyKRW: 20000, verdict: "tight" });
      expect(cost.owned).toEqual([expect.objectContaining({ item: "SG90", certainty: "name", ownedName: "SG90 서보 모터" })]);
      expect(cost.receipt[1].owned).toBe("name");
      expect(cost.receipt[0].owned).toBeUndefined();
      expect(saved.content[0].text).toContain("가지고 계신 것 1개");
      expect(receiptTotals(cost.receipt)).toMatchObject({ totalKRW: 20000, ownedKRW: 3000 });
      // 가진 부품을 비우면 다시 '초과'
      await callTool("set_maker_profile", { ...profile, ownedParts: [] }, context);
      expect((await getProject(id))!.buildPlan!.cost).toMatchObject({ ownedKRW: 0, toBuyKRW: 23000, verdict: "over" });
    });
  });

  it("checkReceipt: 예산 안인데 '초과', 넘는데 영수증 없음, 아끼는 금액이 줄보다 큼", () => {
    const modules = [{ function: "f", part: "p", why: "w", connection: "c", whereToBuy: "s", searchKeyword: "k", estPriceKRW: 10000, difficulty: "쉬움" as const }];
    expect(checkReceipt({ modules, cost: { totalKRW: 10000, budgetKRW: 50000, verdict: "within", options: ["예산을 초과해요"] } }).join(" ")).toContain("안인데");
    expect(checkReceipt({ modules, cost: { totalKRW: 60000, budgetKRW: 50000, verdict: "over", options: [] } }).join(" ")).toContain("cost.receipt");
    const swap = checkReceipt({ modules, cost: { totalKRW: 10000, budgetKRW: 5000, verdict: "over", options: [], receipt: [{ item: "p", kind: "part", amountKRW: 10000, why: "w", required: false, swap: { to: "x", saveKRW: 20000, lose: "y" } }] } });
    expect(swap.join(" ")).toContain("보다 커요");
    // 영수증에 설계도에 없는 줄(대행·계산 자원)이 더 있어도 합계 차이로 잡지 않는다
    expect(checkReceipt({ modules, cost: { totalKRW: 10000, budgetKRW: 5000, verdict: "over", options: [], receipt: [{ item: "p", kind: "part", amountKRW: 10000, why: "w", required: true }, { item: "기판 주문", kind: "service", amountKRW: 50000, why: "손납땜이 어려워요", required: true }] } }).join(" ")).not.toContain("% 달라요");
    expect(receiptTotals([{ item: "a", kind: "part", amountKRW: 1000, why: "w", required: true }, { item: "b", kind: "tool", amountKRW: null, why: "w", required: true }])).toMatchObject({ totalKRW: 1000, requiredKRW: 1000, unpriced: 1 });
  });

  it("프로필 스키마의 예산 상한은 100억 원이다", () => {
    expect(ProfileSchema.safeParse({ coreBehavior: "", tools: [], toolsConfirmed: false, firmwareExperience: "none", budgetKRW: 5_000_000_000 }).success).toBe(true);
    expect(ProfileSchema.safeParse({ coreBehavior: "", tools: [], toolsConfirmed: false, firmwareExperience: "none", budgetKRW: 20_000_000_000 }).success).toBe(false);
  });
});

describe("참고 링크와 온보딩", () => {
  it("온보딩 추천 프로젝트는 출처·원작자·라이선스와 함께 참고 링크가 된다", () => {
    const withLicense = PROJECTS.find((p) => p.license)!;
    const without = PROJECTS.find((p) => !p.license);
    const refs = referencesFromOnboarding([withLicense.id, ...(without ? [without.id] : []), "없는-id"]);
    expect(refs[0]).toMatchObject({ url: withLicense.source_url, author: withLicense.author, license: withLicense.license, addedBy: "onboarding", mode: "undecided" });
    if (without) expect(refs[1].license).toBeNull();
    expect(refs).toHaveLength(without ? 2 : 1);
  });

  it("라이선스·원작자를 모르면, 비영리·GPL이면 알린다", () => {
    const base: ProjectReference = { id: "r", url: "https://a.example/x", title: "t", kind: "project", mode: "as_is", changes: "", license: null, author: null, parts: [], connections: [], summary: "", addedBy: "ai", readStatus: "read", addedAt: "", updatedAt: "" };
    expect(referenceFindings(base).join(" ")).toContain("라이선스를 아직 몰라요");
    expect(referenceFindings({ ...base, license: "CC BY-NC-SA 4.0", author: "a" }).join(" ")).toContain("비영리");
    expect(referenceFindings({ ...base, license: "GPL3+", author: "a" }).join(" ")).toContain("소스를 공개");
    expect(referenceFindings({ ...base, license: "MIT", author: "a" })).toEqual([]);
    expect(referenceFindings({ ...base, license: "MIT", author: "a", mode: "modify" }).join(" ")).toContain("무엇을 바꿀지");
  });
});

describe("판정 규칙", () => {
  it("공개한 기준 설계가 없어서 어떤 프로젝트도 실물 확인 영역으로 표시되지 않는다", () => {
    expect(territoryOf({ name: "재고 저울", idea: "로드셀 저울" }, "none", "onboard", "sam-scale").verified).toBe(false);
    expect(territoryOf({ name: "화분 센서", idea: "흙이 마르면" }, "none", "onboard", null).verified).toBe(false);
  });

  it("사람에게 보이는 화면과 AI 지침에 운영자 개인 프로젝트 이름이 없다", () => {
    expect(SERVER_INSTRUCTIONS).not.toMatch(/사만다|Samantha/);
    expect(kitById("sam-scale")).toBeNull();
  });

  it("움직임과 블록이 맞지 않으면 알린다", () => {
    const s = { ...scope(), motion: "none" as const, brain: "onboard" as const, label: "x", examples: [], domains: [], blocks: scope().blocks as never } as never;
    expect(checkScope(s).notes.join(" ")).toContain("'안 움직임' 급인데");
  });

  it("가진 부품을 권고하면 재고가 없을 때의 최선(bestFit)을 함께 적어야 한다", () => {
    const opt = (name: string, extra: object = {}) => ({ name, costKRW: 0, difficulty: 2 as const, good: "g", tradeoff: "t", ...extra });
    const withBlock = (b: object) => ({ ...scope(), motion: "none" as const, brain: "onboard" as const, label: "x", examples: [], domains: [], blocks: [{ key: "connect", need: "값을 보낸다", why: "거리가 충분해요", ...b }] } as never);
    const errs = (b: object) => checkScope(withBlock(b)).errors.join(" ");
    // 가진 부품이라고 표시했는데 bestFit이 없다
    expect(errs({ options: [opt("보드 A", { usesOwned: true }), opt("보드 B")], recommended: 0 })).toContain("bestFit");
    // 이름에 '가진'이 있는데 표시가 없다
    expect(errs({ options: [opt("가진 보드 A로 받기"), opt("보드 B")], recommended: 0 })).toContain("usesOwned");
    // 이유에 '가지고 계신'이 있어도 잡는다
    expect(errs({ options: [opt("보드 A"), opt("보드 B")], recommended: 0, why: "가지고 계신 보드라 돈이 안 들어요" })).toContain("usesOwned");
    // 기능을 말하는 '가진'은 재고 이야기가 아니다
    expect(errs({ options: [opt("무선을 가진 보드"), opt("보드 B")], recommended: 0 })).not.toMatch(/usesOwned/);
    // 번호가 범위 밖
    expect(errs({ options: [opt("보드 A", { usesOwned: true })], recommended: 0, bestFit: 2 })).toContain("bestFit(2)");
    // 제대로 적으면 통과하고, 권고와 최선이 다르면 최선을 돌려준다
    const ok = { options: [opt("보드 A", { usesOwned: true }), opt("보드 B")], recommended: 0, bestFit: 1 };
    expect(errs(ok)).not.toMatch(/bestFit|usesOwned/);
    expect(betterIfBuying({ key: "connect", need: "n", why: "w", ...ok } as never)?.name).toBe("보드 B");
    expect(betterIfBuying({ key: "connect", need: "n", why: "w", ...ok, bestFit: 0 } as never)).toBeNull();
    // 가진 부품이 아닌 것을 권고하면 아무것도 요구하지 않는다
    expect(errs({ options: [opt("보드 A", { usesOwned: true }), opt("보드 B")], recommended: 1 })).not.toMatch(/bestFit|usesOwned/);
    expect(SERVER_INSTRUCTIONS).toContain("재고와 상관없이");
  });

  it("세 길(커넥터·연결 앱·웹 안의 AI)이 같은 순서를 받고, 조립 설명서에서는 급 안내를 한 줄로 넣는다", () => {
    expect(SERVER_INSTRUCTIONS).toContain("set_project_scope");
    expect(SERVER_INSTRUCTIONS).toContain("record_reference");
    expect(SERVER_INSTRUCTIONS).toContain("cost.receipt");
    expect(INSTRUCTION_NOTE).toContain("급 안내는 한 줄로");
    expect(INSTRUCTION_NOTE.indexOf("set_project_scope")).toBeLessThan(INSTRUCTION_NOTE.indexOf("set_product_form"));
  });
});

describe("작업대: 첫 대화 파일과 쉬운 제목", () => {
  it("참고 링크만 있어도 '첫대화'가 생기고, 영수증이 설계도 문서와 첫 대화 파일에 들어간다", () => {
    const now = new Date().toISOString();
    const base = { id: "p", name: "저울", idea: "i", oneLiner: "o", stage: "idea", slots: [], tasks: [], messages: [], artifacts: [], designRevision: 1, createdAt: now, updatedAt: now } as never;
    expect(workbenchItems(base).some((i) => i.kind === "scope")).toBe(false);
    const withRef = { ...(base as object), references: referencesFromOnboarding([PROJECTS[0].id]) } as never;
    const scopeItem = workbenchItems(withRef).find((i) => i.kind === "scope")!;
    expect(scopeItem.label).toBe("첫대화");
    expect(scopeItem.content).toContain(PROJECTS[0].source_url);
  });

  it("서버가 만든 영어 파일명은 화면 제목을 쉬운 말로 쓴다", () => {
    const now = new Date().toISOString();
    const p = { id: "p", name: "저울", idea: "i", oneLiner: "o", stage: "spec", slots: [], tasks: [], messages: [], artifacts: [], designRevision: 1, createdAt: now, updatedAt: now,
      build: { blueprint: { components: [], nets: [] }, checks: [], artifacts: [{ id: "a1", kind: "circuit", filename: "circuit-plan.md", mimeType: "text/markdown", content: "x", createdAt: now }, { id: "a2", kind: "firmware", filename: "dalgeurak_firmware.ino", mimeType: "text/plain", content: "x", createdAt: now }] } } as never;
    const labels = workbenchItems(p).map((i) => [i.filename, i.label]);
    expect(labels).toEqual(expect.arrayContaining([["circuit-plan.md", "회로"], ["dalgeurak_firmware.ino", "펌웨어(보드에 올릴 프로그램)"]]));
  });
});

describe("참고 링크 고르기 카드의 자리", () => {
  it("아직 안 정한 참고 링크를 처음 넣은 뒤의 대장 첫 답에 붙고, 대화가 이어져도 옮겨 가지 않는다", async () => {
    const { referenceAnchor } = await import("../apps/web/lib/scope");
    const ref = (addedAt: string, mode: "undecided" | "as_is" = "undecided") => ({ id: addedAt, url: "https://example.com", title: "t", kind: "repo", mode, changes: "", license: null, author: null, parts: [], connections: [], summary: "", addedBy: "ai", readStatus: "read", addedAt, updatedAt: addedAt }) as never;
    const msgs = [
      { id: "a0", role: "assistant", createdAt: "2026-01-01T00:00:00Z" },
      { id: "u1", role: "user", createdAt: "2026-01-01T00:01:00Z" },
      { id: "jo", role: "assistant", by: "jo", createdAt: "2026-01-01T00:02:30Z" },
      { id: "hw", role: "assistant", channel: "hw", createdAt: "2026-01-01T00:02:40Z" },
      { id: "a1", role: "assistant", createdAt: "2026-01-01T00:03:00Z" },
      { id: "a2", role: "assistant", createdAt: "2026-01-01T00:09:00Z" },
    ];
    expect(referenceAnchor(msgs, [ref("2026-01-01T00:02:00Z"), ref("2026-01-01T00:08:00Z")])).toBe("a1");
    expect(referenceAnchor(msgs, [ref("2026-01-01T00:02:00Z", "as_is"), ref("2026-01-01T00:08:00Z")])).toBe("a2");
    expect(referenceAnchor(msgs, [ref("2026-01-01T00:10:00Z")])).toBeNull();
    expect(referenceAnchor(msgs, [ref("2026-01-01T00:02:00Z", "as_is")])).toBeNull();
  });
});

describe("대화 안의 스케치 자리", () => {
  it("스케치를 띄운 뒤의 대장 첫 답 아래에 놓고, 아직 답이 없으면 맨 아래에 둔다", async () => {
    const { conceptAnchors } = await import("../apps/web/lib/concept");
    const msgs = [{ id: "a1", role: "assistant", createdAt: "2026-01-01T00:03:00Z" }, { id: "u", role: "user", createdAt: "2026-01-01T00:04:00Z" }, { id: "a2", role: "assistant", createdAt: "2026-01-01T00:09:00Z" }];
    const at = conceptAnchors(msgs, [{ id: "c1", createdAt: "2026-01-01T00:02:00Z" }, { id: "c2", createdAt: "2026-01-01T00:08:00Z" }, { id: "c3", createdAt: "2026-01-01T00:10:00Z" }]);
    expect([at.get("a1")?.map((c) => c.id), at.get("a2")?.map((c) => c.id), at.get("")?.map((c) => c.id)]).toEqual([["c1"], ["c2"], ["c3"]]);
  });
});
