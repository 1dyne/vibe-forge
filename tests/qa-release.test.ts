import { pressBuildStart } from "./build-gate";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { POST as qaPost } from "../apps/web/app/api/projects/[id]/qa/route";
import { GET as releaseGet, POST as releasePost } from "../apps/web/app/api/projects/[id]/release/route";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { QaError, addPersonItem, baselineItems, emptyQa, qaProgress, recordQaResult, reportIssue, resolveIssue, setAgentItems, toggleQa, type QaState } from "../apps/web/lib/qa";
import type { LocalProject } from "../apps/web/lib/project-types";

const NOW = "2026-11-30T00:00:00.000Z";
const bare = (extra: Partial<LocalProject> = {}) => ({ workflow: { phase: "workshop", activeAgents: ["chief", "hw"], profile: { tools: [], toolsConfirmed: false, firmwareExperience: "none", coreBehavior: "올린 물건의 무게를 잰다" }, sharedUpdates: [] }, ...extra }) as unknown as LocalProject;
const scale = bare({ build: { blueprint: { board: "ATOMS3 Lite", components: [{ ref: "U1", type: "board", valueOrModel: "ATOMS3 Lite", reason: "", catalogId: "m5stack-atoms3-lite" }, { ref: "HX1", type: "sensor", valueOrModel: "HX711", reason: "", catalogId: "hx711-module" }], nets: [], firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] } } } as unknown as LocalProject["build"] });

describe("제작 후 QA", () => {
  it("켜면 프로젝트에 있는 것에 맞는 기본 항목이 생긴다", () => {
    expect(baselineItems(bare()).map((i) => i.id)).toEqual(["base:core-3x", "base:strain", "base:first-user"]);
    const ids = baselineItems(scale).map((i) => i.id);
    expect(ids).toEqual(expect.arrayContaining(["base:power-soak", "base:stable-30s", "base:calibration-keeps", "base:fault-unplug", "base:firmware-version"]));
    expect(ids).not.toContain("base:battery-charge");
    const on = toggleQa(emptyQa(), scale, true, NOW);
    expect(on.enabled).toBe(true);
    expect(on.items.every((i) => i.by === "server")).toBe(true);
    expect(on.items.find((i) => i.id === "base:core-3x")!.how).toContain("올린 물건의 무게를 잰다");
  });

  it("꺼져 있으면 달그락이 항목을 정할 수 없고, 사람이 더한 항목과 적힌 결과는 지켜진다", () => {
    expect(() => setAgentItems(emptyQa(), [], NOW)).toThrow(QaError);
    let s = toggleQa(emptyQa(), scale, true, NOW);
    s = addPersonItem(s, { id: "a1", area: "usability", title: "셈과 사만다 오가기", how: "개수 화면에서 무게 화면으로 가 봐요.", expect: "두 번 안에 가요." }, NOW);
    s = setAgentItems(s, [{ id: "hx-noise", area: "stability", title: "빈 저울 흔들림", how: "빈 저울을 10초 봐요.", expect: "0.5g 안에서 움직여요.", measure: { what: "최대−최소", unit: "g", max: 0.5, holdSec: 10 } }], NOW);
    s = recordQaResult(s, "hx-noise", { value: 0.3 }, "person", 1, { issue: "i1" }, NOW).state;
    s = setAgentItems(s, [{ id: "hx-noise", area: "stability", title: "빈 저울 흔들림", how: "빈 저울을 10초 봐요.", expect: "0.5g 안에서 움직여요.", measure: { what: "최대−최소", unit: "g", max: 0.5, holdSec: 10 } }, { id: "tare", area: "calibration", title: "영점", how: "버튼을 한 번 눌러요.", expect: "0이 돼요." }], NOW);
    expect(s.items.find((i) => i.id === "hx-noise")!.result!.status).toBe("pass");
    expect(s.items.some((i) => i.id === "mine:a1")).toBe(true);
    // 기준을 바꾸면 그 기준으로 낸 결과가 아니므로 지운다
    s = setAgentItems(s, [{ id: "hx-noise", area: "stability", title: "빈 저울 흔들림", how: "빈 저울을 10초 봐요.", expect: "0.2g 안에서 움직여요.", measure: { what: "최대−최소", unit: "g", max: 0.2, holdSec: 10 } }], NOW);
    expect(s.items.find((i) => i.id === "hx-noise")!.result).toBeUndefined();
    // 기본 항목은 같은 id로 이 물건에 맞게 고친다
    s = setAgentItems(s, [{ id: "base:stable-30s", area: "stability", title: "가만히 둔 값 30초 보기", how: "빈 저울을 30초 봐요.", expect: "1g 안에 머물러요.", measure: { what: "최대−최소", unit: "g", max: 1, holdSec: 30 } }], NOW);
    expect(s.items.find((i) => i.id === "base:stable-30s")!.measure!.max).toBe(1);
    expect(() => setAgentItems(s, [{ id: "base:nope", area: "power", title: "x", how: "x", expect: "x" }], NOW)).toThrow(/기본 항목이 아니/);
  });

  it("범위가 있는 항목은 값으로 서버가 판정하고, 실패하면 문제가 열린다", () => {
    let s: QaState = toggleQa(emptyQa(), scale, true, NOW);
    s = setAgentItems(s, [{ id: "hx-noise", area: "stability", title: "빈 저울 흔들림", how: "봐요.", expect: "0.5g 안.", measure: { what: "최대−최소", unit: "g", max: 0.5 } }], NOW);
    expect(() => recordQaResult(s, "hx-noise", { status: "pass" }, "agent", 1, { issue: "i1" }, NOW)).toThrow(/값이 필요/);
    const failed = recordQaResult(s, "hx-noise", { status: "pass", value: 1.2, note: "0.1g 자리가 계속 바뀌어요" }, "person", 1, { issue: "i1" }, NOW);
    expect(failed.item.result!.status).toBe("fail");
    expect(failed.opened).toMatchObject({ id: "i1", owner: "hw", kind: "firmware", severity: "must", foundInVersion: 1 });
    // 같은 항목이 다시 실패해도 문제는 하나다
    const again = recordQaResult(failed.state, "hx-noise", { value: 0.9 }, "person", 1, { issue: "i2" }, NOW);
    expect(again.state.issues).toHaveLength(1);
    expect(() => recordQaResult(s, "base:strain", { status: "skipped" }, "person", 1, { issue: "x" }, NOW)).toThrow(/이유/);
    // 값 없이 통과로 적히는 항목은 없다: 잴 것이 없는 항목은 본 것 한 줄, 잴 것이 있는 항목은 범위가 없어도 잰 값, 사진 항목은 사진 메모
    expect(() => recordQaResult(s, "base:strain", { status: "pass" }, "person", 1, { issue: "x" }, NOW)).toThrow(/무엇을 보았는지 한 줄/);
    expect(() => recordQaResult(s, "base:strain", { status: "pass", note: "   " }, "agent", 1, { issue: "x" }, NOW)).toThrow(/본 것 없이 통과로 적을 수 없어요/);
    expect(recordQaResult(s, "base:strain", { status: "pass", note: "당겨도 빠지지 않았어요" }, "person", 1, { issue: "x" }, NOW).item.result).toMatchObject({ status: "pass", note: "당겨도 빠지지 않았어요" });
    const proofs = setAgentItems(s, [{ id: "cal-factor", area: "calibration", title: "보정 계수", how: "보정 계수를 읽어요.", expect: "숫자가 보여요.", measure: { what: "보정 계수", unit: "" + "점" } }, { id: "solder-photo", area: "durability", title: "납땜 사진", how: "납땜한 곳을 찍어요.", expect: "납이 매끈해요.", proof: "photo" }], NOW);
    expect(() => recordQaResult(proofs, "cal-factor", { status: "pass", note: "잘 나와요" }, "agent", 1, { issue: "x" }, NOW)).toThrow(/잰 값이 필요해요 \(보정 계수/);
    expect(recordQaResult(proofs, "cal-factor", { status: "pass", value: 418.6 }, "person", 1, { issue: "x" }, NOW).item.result!.value).toBe(418.6);
    expect(() => recordQaResult(proofs, "solder-photo", { status: "pass" }, "person", 1, { issue: "x" }, NOW)).toThrow(/사진을 찍고/);
    expect(recordQaResult(proofs, "solder-photo", { status: "pass", note: "납땜 사진 세 장, 휴대폰 사진첩에 있어요" }, "person", 1, { issue: "x" }, NOW).item.result!.status).toBe("pass");
    expect(() => recordQaResult(s, "base:strain", { status: "fail" }, "person", 1, { issue: "x" }, NOW)).toThrow(/무엇이/);
  });

  it("통과·실패로 적기 어려운 문제를 따로 적고, 닫을 때는 어떻게 고쳤는지 적는다", () => {
    let s = reportIssue(emptyQa(), { kind: "usability", severity: "should", title: "셈↔사만다 이동이 불편", detail: "개수 화면에서 무게 화면으로 가는 길을 못 찾았어요." }, "person", 1, "u1", NOW);
    expect(s.issues[0]).toMatchObject({ owner: "id", status: "open", itemId: null });
    expect(() => resolveIssue(s, "u1", { status: "fixed" }, 2, NOW)).toThrow(/어떻게/);
    s = resolveIssue(s, "u1", { status: "fixed", resolution: "홈에 무게 재기 버튼을 뒀어요." }, 2, NOW);
    expect(s.issues[0]).toMatchObject({ status: "fixed", fixedInVersion: 2 });
    expect(qaProgress(s).openIssues).toBe(0);
  });
});

const SECRET = "test-secret-for-qa-release-0123456789abcdef";
let folder: string;
describe("완성과 버전 (사만다 시드)", () => {
  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "forge-qa-release-"));
    vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
    vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
    vi.stubEnv("SESSION_SECRET", SECRET);
    vi.stubEnv("APP_BASE_URL", "https://forge.example");
  });
  afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

  it("QA를 다 답해야 완성되고, 완성되면 설계가 잠기고, v2에서 v1을 읽으며 고친다", async () => {
    const { token } = await createUser("QA 테스트", false);
    let n = 0;
    type Result = { content: Array<{ text: string }>; structuredContent?: Record<string, any>; isError?: boolean };
    const tool = async (name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`http://localhost/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as Result;
    const seed = JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, any> }> };
    let id = "";
    for (const call of seed.calls) {
      const result = await tool(call.tool, JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id)));
      expect(result.isError, `${call.tool}: ${result.content?.[0]?.text}`).toBeFalsy();
      if (call.tool === "create_project") id = result.structuredContent!.id as string;
      // 사람이 아이디어 정리를 보고 '설계 받기'를 누른다 (그 전에는 설계 도구가 거절된다)
      if (call.tool === "set_project_scope") expect((await pressBuildStart(token, id)).status).toBe(200);
    }
    const cookie = "dalgeurak_session=" + userSessionValue(token);
    const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie };
    const params = { params: Promise.resolve({ id }) };
    const post = async (handler: typeof qaPost, at: string, body: unknown) => { const r = await handler(new NextRequest(`http://localhost:3000/api/projects/${id}/${at}`, { method: "POST", headers, body: JSON.stringify(body) }), params); return { status: r.status, body: await r.json() }; };
    // 승인된 회로는 수정안으로만 바뀌므로, 잠금은 승인 뒤에도 쓰는 도구(테스트 계획)로 확인한다
    const plan = () => JSON.parse(JSON.stringify(seed.calls.find((c) => c.tool === "set_test_plan")!.args).replaceAll("$PROJECT", id));

    // 대장간에 들어오기 전에는 완성할 수 없다
    expect((await post(releasePost, "release", { action: "complete" })).status).toBe(409);
    for (const action of ["approve_circuit", "approve_mockup", "enter_workshop"]) expect((await (await workflowPost(new NextRequest(`http://localhost:3000/api/projects/${id}/workflow`, { method: "POST", headers, body: JSON.stringify({ action }) }), params)).json()).error).toBeUndefined();

    // 사람이 켜기 전에는 달그락이 항목을 정할 수 없다
    expect((await tool("set_qa_checklist", { projectId: id, items: [] })).isError).toBe(true);
    const on = await post(qaPost, "qa", { action: "toggle", enabled: true });
    expect(on.body.qa.items.map((i: { id: string }) => i.id)).toEqual(expect.arrayContaining(["base:power-soak", "base:stable-30s", "base:fit-usb", "base:first-user"]));
    expect((await tool("set_qa_checklist", { projectId: id, items: [{ id: "empty-noise", area: "stability", title: "빈 저울 흔들림", how: "빈 저울을 10초 동안 봐요.", expect: "0.5g 안에서 움직여요.", measure: { what: "최대−최소", unit: "g", max: 0.5, holdSec: 10 } }] })).isError).toBeFalsy();
    await post(qaPost, "qa", { action: "add_item", area: "usability", title: "셈과 사만다 오가기", how: "개수 화면에서 무게 화면으로 가 봐요.", expect: "두 번 안에 가요." });

    // 비어 있는 항목이 있으면 완성되지 않는다
    const early = await post(releasePost, "release", { action: "complete", note: "" });
    expect(early.status).toBe(409);
    expect(early.body.error).toContain("비어 있어요");

    // 밋업에서 실제로 나온 두 가지: 0.1g 흔들림(실패), 이동이 불편함(문제)
    const noisy = await tool("record_qa_result", { projectId: id, itemId: "empty-noise", value: 0.9, note: "0.1g 자리가 계속 바뀌어요" });
    expect(noisy.content[0].text).toContain("실패");
    expect((await tool("report_qa_issue", { projectId: id, kind: "usability", severity: "should", title: "셈↔사만다 이동이 불편", detail: "무게 화면으로 가는 길을 못 찾았어요." })).isError).toBeFalsy();
    const state = (await tool("get_qa", { projectId: id })).structuredContent!.qa as QaState;
    for (const item of state.items.filter((i) => !i.result)) expect((await post(qaPost, "qa", { action: "result", itemId: item.id, status: "pass", note: "기대한 대로였어요" })).status, item.id).toBe(200);

    const done = await post(releasePost, "release", { action: "complete", note: "밋업에서 쓴 것" });
    expect(done.status).toBe(200);
    expect(done.body.release).toMatchObject({ version: 1, status: "complete" });
    expect(done.body.release.history[0].openIssues).toHaveLength(2);
    expect(done.body.release.history[0].design).toBeUndefined();

    // 완성된 동안: 설계는 잠기고, 문제 적기와 읽기는 된다
    const locked = await tool("set_test_plan", plan());
    expect(locked.isError).toBe(true);
    expect(locked.content[0].text).toContain("다음 버전");
    expect((await tool("report_qa_issue", { projectId: id, kind: "design", severity: "nice", title: "USB 구멍이 조금 빡빡", detail: "케이블에 따라 끝까지 안 들어가요." })).isError).toBeFalsy();
    const project = (await tool("get_project", { projectId: id })).structuredContent!;
    expect(project.release).toMatchObject({ version: 1, status: "complete" });
    expect(project.qa.openIssues).toHaveLength(3);

    // v2: 잠금이 풀리고, QA 결과는 비워지고, 문제는 이어지고, v1을 읽을 수 있다
    const v2 = await post(releasePost, "release", { action: "next_version" });
    expect(v2.body.release).toMatchObject({ version: 2, status: "building" });
    expect(v2.body.project.qa.items.every((i: { result?: unknown }) => !i.result)).toBe(true);
    expect((await tool("set_test_plan", plan())).isError).toBeFalsy();
    const context = await tool("get_version_context", { projectId: id });
    expect(context.content[0].text).toContain("v1");
    expect(context.content[0].text).toContain("빈 저울 흔들림");
    expect(context.content[0].text).toContain("셈↔사만다 이동이 불편");
    expect(context.structuredContent!.design.assembly.steps).toHaveLength(6);
    expect(context.structuredContent!.issues).toHaveLength(3);
    const old = await (await releaseGet(new NextRequest(`http://localhost:3000/api/projects/${id}/release?version=1`, { headers }), params)).json();
    expect(old.design.housing.regions.map((r: { id: string }) => r.id)).toEqual(["body", "ped", "pan", "brow"]);
    // 아직 완성하지 않은 버전에서는 다음 버전을 시작할 수 없다
    expect((await post(releasePost, "release", { action: "next_version" })).status).toBe(409);
  });

  it("조립 가이드의 고정 방법이 하우징 계획과 다르면 저장하고 꼭 볼 것으로 알린다", async () => {
    const { token } = await createUser("조립 테스트", false);
    let n = 0;
    type Result = { content: Array<{ text: string }>; structuredContent?: Record<string, any>; isError?: boolean };
    const tool = async (name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`http://localhost/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as Result;
    const seed = JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, any> }> };
    let id = "";
    let guide: Record<string, any> = {};
    for (const call of seed.calls) {
      const args = JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id));
      if (call.tool === "set_assembly_guide") { guide = args.guide; break; }
      const result = await tool(call.tool, args);
      expect(result.isError, `${call.tool}: ${result.content?.[0]?.text}`).toBeFalsy();
      if (call.tool === "create_project") id = result.structuredContent!.id as string;
      // 사람이 아이디어 정리를 보고 '설계 받기'를 누른다 (그 전에는 설계 도구가 거절된다)
      if (call.tool === "set_project_scope") expect((await pressBuildStart(token, id)).status).toBe(200);
    }
    const withLast = (actions: unknown[]) => ({ ...guide, steps: guide.steps.map((s: Record<string, unknown>, i: number) => (i === guide.steps.length - 1 ? { ...s, actions } : s)) });
    const slot = await tool("set_assembly_guide", { projectId: id, guide: withLast([{ kind: "join", target: "ped", onto: "body", method: "slot", tools: [], consumables: [] }]) });
    expect(slot.isError).toBeFalsy();
    expect(slot.content[0].text).toContain("꼭 봐야 할 것");
    expect(slot.content[0].text).toContain("양면테이프");
    const tape = await tool("set_assembly_guide", { projectId: id, guide: withLast([{ kind: "dry_fit", target: "ped", onto: "body", tools: [], consumables: [] }, { kind: "join", target: "ped", onto: "body", method: "tape", tools: [], consumables: ["양면테이프"] }]) });
    expect(tape.isError, tape.content[0].text).toBeFalsy();
    expect(tape.content[0].text).toMatch(/소모품: .*양면테이프/);
    expect(tape.structuredContent!.assemblyPlanCheck.materials.consumables).toContain("양면테이프");
    // 사람이 가지고 있다고 답하지 않은 도구는 알려 준다 (시드의 준비물에는 드라이버가 없다)
    expect(tape.content[0].text).toContain("십자드라이버");
  });
});
