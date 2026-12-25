import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { POST as releasePost } from "../apps/web/app/api/projects/[id]/release/route";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { getProject } from "../apps/web/lib/local-project-store";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { declareGate, releaseSummary, versionContext } from "../apps/web/lib/release";
import { computeImpact } from "../apps/web/lib/revision";
import { gateOpen, gateState } from "../apps/web/lib/analysis";
import { callsFor } from "../apps/web/lib/calls";
import { imagineState, primaryFor } from "../apps/web/lib/forge-tabs";
import type { BuildResult, LocalProject } from "../apps/web/lib/project-types";

// 이미 만든 기기의 문: 단계마다 걷지 않고 지금 기기의 부품·배선을 적은 뒤, 사람이 "이미 만든 기기예요"를 누르면 v1이 된다.
// 그 버전은 사람이 알려 준 것으로 표시되고, v2 시작과 수정안이 그대로 이어진다.

const SECRET = "test-secret-for-existing-device-0123456789";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-existing-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

describe("이미 만든 기기", () => {
  it("단계를 걷지 않고 v1으로 남기고, v2에서 고친다", async () => {
    const made = await createUser("저울 주인", false);
    const token = made.token;
    let n = 0;
    type Result = { content: Array<{ text: string }>; structuredContent?: Record<string, any>; isError?: boolean };
    const tool = async (name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`http://localhost/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as Result;
    const seed = JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Array<{ tool: string; args: Record<string, any> }> };
    const created = await tool("create_project", seed.calls.find((c) => c.tool === "create_project")!.args);
    expect(created.isError, created.content?.[0]?.text).toBeFalsy();
    const id = created.structuredContent!.id as string;
    const blueprint = JSON.parse(JSON.stringify(seed.calls.find((c) => c.tool === "submit_circuit")!.args.blueprint));
    const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(token) };
    const release = async (body: unknown) => { const r = await releasePost(new NextRequest(`http://localhost:3000/api/projects/${id}/release`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }); return { status: r.status, body: await r.json() }; };
    const read = async () => (await withVault(vaultFor(made.token, made.user.id), () => getProject(id)))!;

    // 적기 전에는 문이 닫혀 있다
    expect((await release({ action: "declare_built" })).status).toBe(409);
    // 부품 없이 부르면 거절
    expect((await tool("register_existing_device", { projectId: id, blueprint: { board: "x" }, working: "무게를 잰다" })).isError).toBe(true);

    // 분석·빌드 시작·형태·설계도 없이 한 번에 적는다
    const registered = await tool("register_existing_device", { projectId: id, blueprint, working: "올린 물건의 무게를 휴대폰으로 보내요", firmware: "v0.3 (내 컴퓨터의 scale 폴더)", unknowns: ["로드셀 선 색 순서"] });
    expect(registered.isError, registered.content?.[0]?.text).toBeFalsy();
    expect(registered.content[0].text).toContain("이미 만든 기기예요");
    let p = await read();
    expect(p.build!.blueprint.components.length).toBeGreaterThan(1);
    // 달그락이 만든 코드 파일을 실물의 코드처럼 두지 않는다
    expect(p.build!.artifacts.every((a) => a.kind === "circuit")).toBe(true);
    expect(p.existingDevice).toMatchObject({ working: "올린 물건의 무게를 휴대폰으로 보내요", unknowns: ["로드셀 선 색 순서"] });
    expect(releaseSummary(p)).toMatchObject({ canDeclareBuilt: true, canComplete: false, status: "building" });

    // 적어 두기만 해서는 아무것도 열리지 않는다: 문은 닫혀 있고, 영역별 도구는 거절된다
    expect(gateState(p)).toBe("need_declare");
    expect(gateOpen(p)).toBe(false);
    expect(p.buildStart?.startedAt ?? null).toBeNull();
    for (const [name, args] of [["set_power_budget", {}], ["set_build_plan", {}], ["submit_circuit", { blueprint, review: {} }], ["set_firmware_notes", {}]] as const) {
      const refused = await tool(name, { projectId: id, ...args });
      expect(refused.isError, name).toBe(true);
      expect(refused.content[0].text, name).toContain("이미 만든 기기예요");
    }
    expect((await tool("get_project", { projectId: id })).structuredContent!.buildStart).toMatchObject({ state: "need_declare", open: false });
    // 사람을 부르는 것은 하나: "기기 확인", 상상하기 탭의 그 단추 자리
    expect(imagineState(p)).toBe("declare");
    expect(primaryFor(p, "imagine")).toBeNull();
    expect(callsFor(p)).toEqual([{ id: "declare", label: "기기 확인", tab: "imagine", target: "declare" }]);

    // 로봇 계산 도구도 같은 길로 불린다(결과가 프로젝트에 남는다)
    const statics = await tool("check_robot_statics", { projectId: id, joints: [{ name: "어깨", armMm: 300, payloadG: 400, stallKgCm: 8.5 }], balance: { masses: [{ name: "몸", g: 500, xMm: 0, yMm: 0, zMm: 50 }], support: { xMinMm: -50, xMaxMm: 50, yMinMm: -50, yMaxMm: 50 } } });
    expect(statics.isError, statics.content?.[0]?.text).toBeFalsy();
    expect(statics.content[0].text).toContain("들지 못해요");
    expect(statics.content[0].text).toContain("두 발로 걷는");
    expect((await read()).robotStatics).toMatchObject({ joints: [{ name: "어깨", verdict: "fail", requiredKgCm: 12 }], balance: { verdict: "pass" } });
    expect((await tool("check_robot_statics", { projectId: id })).isError).toBe(true);

    // 사람이 누른다 → v1, 사람이 알려 준 것으로 표시
    const declared = await release({ action: "declare_built", note: "작년에 만든 저울" });
    expect(declared.status, JSON.stringify(declared.body)).toBe(200);
    p = await read();
    const record = p.release!.history[0];
    expect(p.release).toMatchObject({ current: 1, status: "complete" });
    expect(record.declared).toMatchObject({ by: "person" });
    expect(record.firmwareVersion).toContain("v0.3");
    expect(p.workflow!.phase).toBe("workshop");
    // 사람이 누른 뒤에야 문이 열린다
    expect(gateState(p)).toBe("started");
    expect(p.buildStart).toMatchObject({ by: "person" });
    expect(callsFor(p).some((c) => c.id === "declare")).toBe(false);
    expect(p.workflow!.circuitApprovedAt ?? null).toBeNull();
    expect(versionContext(p, 1)!.text).toContain("이미 만든 기기");
    expect(p.messages.at(-1)!.text).toContain("사람이 이미 만든 기기라고 알려 준 버전");
    // 두 번 누를 수 없고, 잠긴 동안에는 다시 적을 수 없다
    expect((await release({ action: "declare_built" })).status).toBe(409);
    expect((await tool("register_existing_device", { projectId: id, blueprint, working: "x" })).isError).toBe(true);

    // v2 시작 → 수정안이 된다
    expect((await release({ action: "next_version" })).status).toBe(200);
    p = await read();
    expect(p.release).toMatchObject({ current: 2, status: "building" });
    expect(declareGate(p).ok).toBe(false);
    const context = await tool("get_version_context", { projectId: id });
    expect(context.content[0].text).toContain("이미 만든 기기로 등록");
    const changed = JSON.parse(JSON.stringify(p.build!.blueprint));
    const adc = changed.components.find((c: { catalogId?: string }) => c.catalogId === "hx711-module");
    expect(adc, "시드 회로에 HX711이 있어야 한다").toBeTruthy();
    adc.valueOrModel = "NAU7802 저울 측정 모듈"; adc.catalogId = "nau7802-qwiic-scale";
    const impact = computeImpact(p, { build: { ...p.build!, blueprint: changed } as BuildResult });
    expect(impact.redo.map((t) => t.title)).toContain("다시 보정하기");
  });
});

describe("바꾼 것의 영향: 다시 보정하기", () => {
  const comp = (ref: string, type: string, valueOrModel: string, catalogId?: string) => ({ ref, type, valueOrModel, reason: "", ...(catalogId ? { catalogId } : {}) });
  const make = (components: ReturnType<typeof comp>[], nets: Array<[string, "power" | "ground" | "signal", string[]]>, supplyVoltage = 3.3): BuildResult => ({
    status: "ready", blueprint: { title: "저울", board: "XIAO ESP32C3", supplyVoltage, components, nets: nets.map(([name, kind, members]) => ({ name, kind, members })), enclosure: { widthMm: 80, depthMm: 80, heightMm: 30, wallMm: 2 }, firmware: { platform: "arduino", behavior: "무게를 잰다", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] },
    checks: [], evaluator: {} as BuildResult["evaluator"], artifacts: [], createdAt: "2026-12-25T00:00:00.000Z"
  } as unknown as BuildResult);
  const parts = [comp("U1", "board", "XIAO ESP32C3", "xiao-esp32c3"), comp("ADC1", "sensor", "HX711", "hx711-module"), comp("LC1", "sensor", "로드셀 5kg", "loadcell-bar-5kg"), comp("D1", "indicator", "LED", "led-5mm")];
  const nets: Array<[string, "power" | "ground" | "signal", string[]]> = [["3V3", "power", ["U1.3V3", "ADC1.VCC"]], ["GND", "ground", ["U1.GND", "ADC1.GND"]], ["DT", "signal", ["U1.D2", "ADC1.DT"]], ["LED", "signal", ["U1.D5", "D1.A"]]];
  const project = (build: BuildResult) => ({ id: "p", name: "저울", build, messages: [], tasks: [] } as unknown as LocalProject);
  const titles = (after: BuildResult) => computeImpact(project(make(parts, nets)), { build: after }).redo.map((t) => t.title);

  it("로드셀을 바꾸면 다시 보정한다", () => {
    expect(titles(make(parts.map((c) => c.ref === "LC1" ? comp("LC1", "sensor", "로드셀 10kg", "loadcell-bar-5kg") : c), nets))).toContain("다시 보정하기");
  });
  it("측정 칩의 전원 선을 옮기면 다시 보정하고, 보드 쪽 핀만 옮기면 아니다", () => {
    expect(titles(make(parts, nets.map((n) => n[0] === "DT" ? ["DT", "signal", ["U1.D3", "ADC1.DT"]] as typeof n : n)))).not.toContain("다시 보정하기");
    expect(titles(make(parts, nets.map((n) => n[0] === "3V3" ? ["3V3", "power", ["U1.3V3"]] as typeof n : n).concat([["5V", "power", ["U1.5V", "ADC1.VCC"]]])))).toContain("다시 보정하기");
  });
  it("전원 전압이 바뀌어도 다시 보정한다", () => {
    expect(titles(make(parts, nets, 5))).toContain("다시 보정하기");
  });
  it("재는 부품과 상관없는 변경에는 나오지 않는다", () => {
    expect(titles(make(parts.map((c) => c.ref === "D1" ? comp("D1", "indicator", "LED 초록", "led-5mm") : c), nets))).not.toContain("다시 보정하기");
  });
});
