import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { POST as boardPost } from "../apps/web/app/api/projects/[id]/board/route";
import { emptyBoard } from "../apps/web/lib/board";
import { mutateProject, getProject } from "../apps/web/lib/local-project-store";
import type { LocalProject } from "../apps/web/lib/project-types";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { workflowFor } from "../apps/web/lib/workflow";
import { workspaceFor } from "../apps/web/lib/helper-workspace";
import { ensureSwCard, holdApp, isAppCard, wayWanted } from "../apps/web/lib/sw-brief";
import { chatRows } from "../apps/web/lib/jo";
import { specParts } from "../apps/web/app/sw-spec";
import { cookie, personWithCircuit, post, type Person } from "./code-kit";

// 앱을 맡기는 두 갈래(내 요청대로 · 알아서)와 명세서. 뒤에서 이어서 도는 길은 tests/helper-lanes.test.ts에서 본다.
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-sw-brief-"));
  for (const [key, file] of [["DATA", "projects.json"], ["USERS", "users.json"], ["OAUTH", "oauth.json"], ["AUDIT", "audit.jsonl"]]) vi.stubEnv(`FORGE_TEST_${key}_FILE`, path.join(folder, file));
  vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", "test-secret-for-sw-brief-0123456789"); vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => resetRateLimits());

type Card = { id: string; title: string; owner?: "sw" | "hw"; detail?: string; turn?: "agent" | "person" | "done"; createdAt?: string };
const APP: Card = { id: "app", title: "조종 앱 만들기" };
const card = (c: Card, order = 0) => { const at = c.createdAt ?? new Date().toISOString(); return { owner: "sw" as const, detail: "", dependsOn: [], turn: "agent" as const, order, updatedAt: at, history: [], ...c, createdAt: at }; };
const SPEC = { title: "조종 화면", goal: "로봇을 움직이는 화면", pieces: [{ name: "화면", kind: "web", purpose: "조종" }], features: [{ name: "방향 단추", detail: "누르면 움직여요" }], acceptance: ["누르면 움직인다"] };
const HTML = "<!doctype html><title>조종</title><h1>조종</h1>";

async function maker(name: string, cards: Card[] = [APP]) {
  const a = await personWithCircuit(name);
  const edit = (fn: (p: LocalProject) => void) => a.inVault(() => mutateProject(a.projectId, fn));
  await edit((p) => { p.workflow = { ...workflowFor(p), phase: "workshop", activeAgents: ["hw", "sw"] }; p.board = { ...emptyBoard(), auto: { on: false }, cards: cards.map(card) }; });
  return { ...a, edit, project: () => a.inVault(async () => (await getProject(a.projectId))!), board: async (body: object) => { const r = await boardPost(post(`/api/projects/${a.projectId}/board`, body, cookie(a.token)), { params: Promise.resolve({ id: a.projectId }) }); return { status: r.status, body: await r.json() }; } };
}
const text = (r: Awaited<ReturnType<Person["tool"]>>) => r.content[0].text;
const specMd = (p: LocalProject) => p.workspaceFiles!.find((f) => f.filename === "SPEC.md")!.content;

describe("언제 묻는가", () => {
  const base = (cards: Card[], more: object = {}) => ({ id: "p", name: "p", messages: [], slots: {}, tasks: [], workflow: { phase: "workshop", activeAgents: ["hw", "sw"] }, board: { ...emptyBoard(), cards: cards.map(card) }, ...more }) as unknown as LocalProject;
  it("처음 시작할 앱 카드가 있을 때만 묻는다. 펌웨어와 장치 폴더의 코드는 앱이 아니다", () => {
    expect(wayWanted(base([APP]))).toBe(true);
    expect(wayWanted(base([{ id: "fw", title: "로봇 펌웨어 쓰기", owner: "hw" }]))).toBe(false);
    const unit = card({ id: "u", title: "앱 화면 서버", detail: "units/pi 폴더" }); expect(isAppCard(base([]), unit)).toBe(false);
  });
  it("이미 화면이 있거나, 끝낸 앱 카드가 있거나, 고른 것이 있으면 묻지도 막지도 않는다", () => {
    for (const p of [base([APP], { codeSpace: { webAt: "2026-01-01T00:00:00.000Z" } }), base([APP], { codeSpace: { pages: 1, createdAt: "2026-01-01T00:00:00.000Z" } }), base([APP, { id: "old", title: "웹앱 첫 화면", turn: "done" }]), base([APP], { swBrief: { way: "auto", words: "", design: "", at: "", by: "person" } })]) {
      expect(wayWanted(p)).toBe(false); expect(holdApp(p)(card(APP))).toBe(false); expect(ensureSwCard(p)).toBe(false);
    }
  });
  it("카드가 여럿이어도 한 번만 묻고, 앱 카드가 없어지면 물음을 거둔다", () => {
    const p = base([APP, { id: "app2", title: "기록 웹앱 화면" }]);
    expect(ensureSwCard(p)).toBe(true); expect(ensureSwCard(p)).toBe(false);
    expect(p.board!.cards.filter((c) => c.id === "sw-way")).toHaveLength(1);
    p.board!.cards = p.board!.cards.filter((c) => c.id === "sw-way"); ensureSwCard(p);
    expect(p.board!.cards[0].turn).toBe("done");
  });
});

describe("내 요청대로", () => {
  it("말한 그대로 명세서에 싣고, 확인한 뒤에야 새 화면 파일을 쓴다. 다른 파일은 막지 않는다", async () => {
    const a = await maker("내 요청");
    const early = await a.tool("code_write", { path: "web/index.html", content: HTML }); expect(early.isError).toBe(true); expect(text(early)).toContain("앱 맡기기");
    expect((await a.tool("code_write", { path: "docs/memo.md", content: "메모" })).isError).toBeFalsy();
    expect((await a.board({ action: "sw_way", way: "mine", words: " ", design: "" })).status, "빈 요청").toBeGreaterThanOrEqual(400);
    const words = "# 아이가 써요\n- 멈춤은 꼭 크게";
    const picked = await a.board({ action: "sw_way", way: "mine", words, design: "밝은 노랑" });
    expect(picked.status).toBe(200); expect(picked.body.say, "뒤의 일을 껐으면 화면이 대장에게 말한다").toContain("멈춤은 꼭 크게");
    expect(text(await a.tool("code_write", { path: "web/index.html", content: HTML }))).toContain("write_dev_spec");
    const wrote = await a.tool("write_dev_spec", SPEC); expect(wrote.isError, text(wrote)).toBeFalsy(); expect(text(wrote)).toContain("확인할 차례");
    const p = await a.project(), md = specMd(p);
    expect(md).toContain("## 사용자가 말한 것\n> # 아이가 써요\n> - 멈춤은 꼭 크게"); expect(md).toContain("## 디자인\n> 밝은 노랑");
    expect(specParts(md).plain.map((s) => s.name)).toEqual(["무엇을 만드나요", "사용자가 말한 것", "디자인", "기능", "완료 기준"]);
    for (const empty of ["진행 순서", "기술 선택", "AI가 정한 것", "이번에 하지 않는 것", "undefined"]) expect(md).not.toContain(empty);
    const line = chatRows(p.messages).filter((r) => r.kind === "message" && r.message.spec); expect(line).toHaveLength(1);
    expect((await a.tool("code_write", { path: "web/index.html", content: HTML })).isError, "확인 전").toBe(true);
    expect((await a.board({ action: "sw_ok", seen: "2020-01-01T00:00:00.000Z" })).status, "보지 않은 명세서").toBeGreaterThanOrEqual(400);
    expect((await a.board({ action: "sw_ok", seen: p.swBrief!.specAt })).body.say).toContain("이대로 만들어");
    expect((await a.tool("code_write", { path: "web/index.html", content: HTML })).isError).toBeFalsy();
    expect((await a.tool("update_work_card", { cardId: "app", by: "sw", turn: "done" })).isError).toBeFalsy();
  });

  it("고침을 말하면 명세서를 다시 쓰고 다시 확인받는다. 고친 명세서는 이미 만든 코드 작업 공간과 연결 앱에도 간다", async () => {
    const a = await maker("고침");
    await a.tool("code_write", { path: "docs/memo.md", content: "먼저 만든 공간" });
    await a.tool("set_sw_brief", { way: "mine", words: "멈춤 단추" }); await a.tool("write_dev_spec", SPEC);
    expect(text(await a.tool("code_read", { path: "SPEC.md" })), "이미 있던 공간").toContain("멈춤 단추");
    const fixed = await a.board({ action: "sw_fix", text: "글씨를 더 크게" }); expect(fixed.status).toBe(200); expect(fixed.body.say).toContain("글씨를 더 크게");
    expect((await a.board({ action: "sw_ok" })).status, "고치는 중에는 확인할 것이 없다").toBeGreaterThanOrEqual(400);
    await a.tool("write_dev_spec", { ...SPEC, goal: "큰 글씨로 움직이는 화면" });
    const p = await a.project(); expect(specMd(p)).toContain("> 글씨를 더 크게"); expect(p.board!.cards.find((c) => c.id === "sw-spec")!.turn).toBe("person");
    expect(p.messages.filter((m) => m.spec)).toHaveLength(1);
    expect(text(await a.tool("code_read", { path: "SPEC.md" }))).toContain("큰 글씨로 움직이는 화면");
    expect(workspaceFor(p).files.find((f) => f.filename === "SPEC.md")!.content).toContain("큰 글씨로 움직이는 화면");
  });
});

describe("알아서, 그리고 바꾸기", () => {
  it("대화에서 이미 말했으면 도구로 적고 묻지 않는다. AI가 정한 것은 명세서에 따로 보인다", async () => {
    const a = await maker("알아서");
    const set = await a.tool("set_sw_brief", { way: "auto", words: "알아서 해 줘" }); expect(set.isError, text(set)).toBeFalsy();
    expect((await a.project()).board!.cards.find((c) => c.id === "sw-way")!.turn).toBe("done");
    expect(text(await a.tool("write_dev_spec", SPEC))).toContain("decisions");
    const done = await a.tool("update_work_card", { cardId: "app", by: "sw", turn: "done" }); expect(done.isError, "명세서 없이 끝낼 수 없다").toBe(true); expect(text(done)).toContain("write_dev_spec");
    expect((await a.tool("write_dev_spec", { ...SPEC, decisions: [{ what: "초록 단추", why: "잘 보여요" }] })).isError).toBeFalsy();
    expect(specMd(await a.project())).toContain("## AI가 정한 것\n- **초록 단추**: 잘 보여요");
    expect((await a.tool("code_write", { path: "web/index.html", content: HTML })).isError).toBeFalsy();
    // 나중에 갈래를 바꾸면 요청을 담아 다시 쓰고, 이미 있는 화면을 고치는 것은 막지 않는다
    expect((await a.board({ action: "sw_way", way: "mine", words: "파란색으로", design: "" })).status).toBe(200);
    expect((await a.project()).swBrief).toMatchObject({ way: "mine", words: "파란색으로" });
    expect((await a.tool("code_write", { path: "web/index.html", content: HTML + "<p>고침</p>" })).isError).toBeFalsy();
    expect((await a.board({ action: "sw_way", way: "auto", words: "", design: "" })).status).toBe(200);
    expect((await a.project()).board!.cards.filter((c) => c.turn === "person").map((c) => c.id)).not.toContain("sw-spec");
  });

  it("맡기는 법 카드의 차례는 AI가 넘기지 못하고, 옛 입력의 명세서도 그대로 받는다", async () => {
    const a = await maker("옛 입력");
    expect((await a.tool("update_work_card", { cardId: "sw-way", by: "chief", turn: "done" })).isError).toBe(true);
    await a.tool("set_sw_brief", { way: "mine", words: "조종" });
    const old = await a.tool("write_dev_spec", { ...SPEC, whyCode: "움직이려고", outOfScope: ["소리"], dataInterface: { transport: "serial", format: "kv" }, stack: [{ name: "HTML", reason: "쉬워요" }], learningSteps: [{ step: "화면", explain: "먼저 그려요" }] });
    expect(old.isError, text(old)).toBeFalsy(); const md = specMd(await a.project());
    for (const t of ["진행 순서", "기술 선택", "이번에 하지 않는 것", "왜 코드가 필요한가요"]) expect(md).toContain(`## ${t}`);
  });

  it("이미 화면이 있는 프로젝트의 작은 고침은 명세서 없이도 끝난다", async () => {
    const a = await maker("이미 있는 앱", []);
    expect((await a.tool("code_write", { path: "web/index.html", content: HTML })).isError).toBeFalsy();
    await a.edit((p) => { p.board!.cards = [card({ id: "small", title: "앱 화면 글씨 키우기", createdAt: new Date(Date.now() + 1000).toISOString() })]; });
    expect((await a.project()).board!.cards.map((c) => c.id)).toEqual(["small"]);
    expect((await a.tool("code_write", { path: "web/more.html", content: HTML })).isError).toBeFalsy();
    const end = await a.tool("update_work_card", { cardId: "small", by: "sw", turn: "done" }); expect(end.isError, text(end)).toBeFalsy();
  });
});
