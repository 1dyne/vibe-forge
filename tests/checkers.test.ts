import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { RULES as WIRING_RULES } from "@dalgeurak/wiring-lint";
import { RULES as PRINT_RULES } from "@dalgeurak/print-check";
import { RULES as TOLERANCE_RULES } from "@dalgeurak/tolerance";
import seed from "../apps/web/lib/bench/sam-seed.json";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { createUser } from "../apps/web/lib/users";
import { buildFromSubmission } from "../apps/web/lib/build-pipeline";
import { finalizeHousing, checkHousing } from "../apps/web/lib/housing";
import { designChecks, designChecksText, blockingReasons } from "../apps/web/lib/checkers";
import { adoptFinding, report } from "../apps/web/lib/checkers/severity";
import { circuitRuleChecks, wiringInput } from "../apps/web/lib/checkers/wiring";
import { guardDesign } from "../apps/web/lib/checkers/tool-hooks";
import { ToolError } from "../apps/web/lib/tool-kit";
import type { HousingPlan, LocalProject, ProductForm } from "../apps/web/lib/project-types";

// 검사기 3종을 달그락에 붙인 결과를 고정한다 (O7).

type Call = { tool: string; args: Record<string, any> };
const calls = (seed as { calls: Call[] }).calls;
const argsOf = (tool: string) => structuredClone(calls.find((c) => c.tool === tool)!.args);

/** 시드를 도구와 같은 순수 함수로 프로젝트에 넣는다 (저장소 없이) */
function samProject(edit?: (housing: HousingPlan) => void): LocalProject {
  const form: ProductForm = { ...argsOf("set_product_form").form, updatedAt: "2026-11-29T00:00:00.000Z" };
  const { blueprint, review } = argsOf("submit_circuit");
  const build = buildFromSubmission(blueprint, review, null);
  const base = { id: "sam", name: "사만다", productForm: form, build, workflow: { profile: { ...argsOf("set_maker_profile") } } } as unknown as LocalProject;
  const plan = argsOf("set_housing_plan").plan as HousingPlan;
  edit?.(plan);
  const { warnings } = checkHousing(plan, base);
  return { ...base, housing: finalizeHousing(plan, base, warnings) };
}

describe("심각도: 출처를 확인하지 못한 기준의 blocked는 확인 필요로", () => {
  const rules = [{ id: "sourced", source: "datasheet", assumption: false }, { id: "assumed", source: null, assumption: true }];
  const f = (ruleId: string, severity: "blocked" | "warning" | "info") => ({ ruleId, severity, affected: ["X"], message: "m", evidence: "e" });

  it("assumption 규칙의 blocked → warning, 원래 심각도는 남긴다", () => {
    const d = adoptFinding("print", rules, f("assumed", "blocked"));
    expect(d).toMatchObject({ severity: "warning", originalSeverity: "blocked", assumption: true });
  });
  it("출처가 있는 규칙의 blocked는 그대로 막는다", () => {
    expect(adoptFinding("print", rules, f("sourced", "blocked"))).toMatchObject({ severity: "blocked", originalSeverity: "blocked", assumption: false });
  });
  it("warning·info는 바꾸지 않고, RULES에 없는 규칙은 출처를 모르는 것으로 본다", () => {
    expect(adoptFinding("print", rules, f("assumed", "warning")).severity).toBe("warning");
    expect(adoptFinding("print", rules, f("assumed", "info")).severity).toBe("info");
    expect(adoptFinding("print", rules, f("nope", "blocked"))).toMatchObject({ severity: "warning", assumption: true });
  });
  it("요약 개수는 낮춘 뒤의 심각도로 센다", () => {
    expect(report("print", "v", rules, [{ result: { findings: [f("assumed", "blocked"), f("sourced", "blocked")], skipped: [] } }]).summary).toEqual({ blocked: 1, warning: 1, info: 0 });
  });
  it("세 검사기의 실제 RULES로도: assumption 규칙은 어느 것도 막지 않는다", () => {
    for (const [checker, rs] of [["wiring", WIRING_RULES], ["print", PRINT_RULES], ["tolerance", TOLERANCE_RULES]] as const) {
      for (const r of rs) {
        const d = adoptFinding(checker, rs, f(r.id, "blocked"));
        expect(d.severity, `${checker}/${r.id}`).toBe(r.assumption ? "warning" : "blocked");
      }
    }
  });
});

describe("사만다 시드의 designChecks", () => {
  const dc = designChecks(samProject());

  it("배선: 막힘 없음, G7을 GND 대신 쓰는 것만 확인 필요(출처를 확인하지 못한 기준)", () => {
    expect(dc.wiring!.summary).toEqual({ blocked: 0, warning: 1, info: 0 });
    expect(dc.wiring!.findings[0]).toMatchObject({ ruleId: "ground-via-gpio", severity: "warning", assumption: true, affected: ["HX1.GND", "U1.G7", "GND(G7 대용)"] });
    expect(dc.wiring!.findings[0]!.message).toContain("U1.G7");
    expect(dc.wiring!.findings[0]!.fix).toBeTruthy();
    // 카드에 G35를 더한 뒤로는 펌웨어 LED 핀이 대조된다
    expect(dc.wiring!.findings.some((f) => f.ruleId === "firmware-wiring-mismatch")).toBe(false);
    expect(dc.wiring!.skipped.map((s) => s.ruleId).sort()).toEqual(["bridge-amp-headroom", "gpio-overcurrent", "rail-overcurrent", "supply-overcurrent"]);
  });

  it("프린트: 막힘 없음. 노즐·베드 크기를 지어내지 않고 건너뜀으로 둔다", () => {
    expect(dc.print!.summary.blocked).toBe(0);
    const skipped = dc.print!.skipped.map((s) => s.ruleId);
    expect(skipped).toEqual(expect.arrayContaining(["bed-size-exceeded", "wall-too-thin", "layer-height-ratio", "mesh-bed-size"]));
    expect(dc.print!.findings.some((f) => f.ruleId === "fit-clearance" || f.ruleId === "fit-retention")).toBe(false); // 받침대는 테이프 (최종 설계)
    expect(dc.print!.findings.filter((f) => f.where?.endsWith("STL")).length).toBeGreaterThan(0); // regionStl도 검사했다
    expect(dc.print!.notBuilt.join("\n")).toContain("앞쪽 띠 → 몸통 끼움(slot)");
  });

  it("공차: 만들 수 있는 스택이 없고, 왜 없는지 적는다", () => {
    expect(dc.tolerance!.findings).toEqual([]);
    expect(dc.tolerance!.notBuilt.join("\n")).toMatch(/플러그의 바깥 크기|만들 수 있는 공차 스택이 없어요/);
  });

  it("전체: 저장을 막는 것은 없다", () => {
    expect(dc.blocked).toBe(0);
    expect(blockingReasons(dc, ["wiring", "print", "tolerance"])).toEqual([]);
  });
});

describe("처음 설계(받침대를 보드 밑 슬롯에 끼움)", () => {
  // cc4ff63 이전: 받침대는 몸통 바닥과 보드 사이에 끼우는 slot이었다. 테이프는 없었다.
  const first = samProject((plan) => { plan.regions.find((r) => r.id === "ped")!.join = [{ to: "body", method: "slot", detail: "보드 한쪽 밑에 끼움" }]; });
  const dc = designChecks(first);

  it("프린트: 여유 0(line-to-line)과 잡아 주는 것 없음", () => {
    const clearance = dc.print!.findings.find((f) => f.ruleId === "fit-clearance");
    expect(clearance).toMatchObject({ severity: "warning", assumption: true, affected: expect.arrayContaining(["ped-in-body"]) });
    expect(clearance!.evidence).toMatch(/0(\.0+)?\b/);
    const retention = dc.print!.findings.find((f) => f.ruleId === "fit-retention");
    expect(retention).toMatchObject({ severity: "warning", affected: ["ped-in-body"] });
  });

  it("공차: 들어가지 않는 경우가 있다(검사기는 blocked, 출처를 확인하지 못한 기준이라 확인 필요)", () => {
    const fails = dc.tolerance!.findings.filter((f) => f.ruleId === "fit-fails" || f.ruleId === "fit-fails-sometimes");
    expect(fails.length).toBeGreaterThan(0);
    expect(fails.every((f) => f.severity === "warning" && f.assumption)).toBe(true);
    expect(fails.some((f) => f.originalSeverity === "blocked")).toBe(true);
    expect(dc.tolerance!.findings.some((f) => f.ruleId === "suggested-fix")).toBe(true);
  });

  it("가정한 숫자 때문에 저장이 거절되지 않는다", () => {
    expect(dc.blocked).toBe(0);
    expect(() => guardDesign(first, ["print", "tolerance"], "하우징 계획")).not.toThrow();
    expect(designChecksText(dc, ["print", "tolerance"])).toContain("고치는 방법");
  });
});

describe("출처가 있는 규칙의 blocked는 저장을 막는다", () => {
  it("메이커스페이스 프린터(maxPrintMm)보다 큰 부위 → bed-size-exceeded로 거절", () => {
    const p = samProject();
    p.workflow!.profile.makerspaces = [{ id: "m1", name: "작은 프린터", where: "", printers: "", maxPrintMm: [60, 60, 60], url: "", note: "" }];
    const dc = designChecks(p);
    const bed = dc.print!.findings.find((f) => f.ruleId === "bed-size-exceeded");
    expect(bed).toMatchObject({ severity: "blocked", assumption: false, affected: ["body"] });
    expect(() => guardDesign(p, ["print"], "하우징 계획")).toThrow(ToolError);
    expect(() => guardDesign(p, ["print"], "하우징 계획")).toThrow(/고치는 방법/);
  });
});

describe("배선: 기존 규칙과 합치기", () => {
  const bp = (over: Record<string, unknown>) => ({ title: "t", board: "UNO", supplyVoltage: 5, enclosure: { widthMm: 1, depthMm: 1, heightMm: 1, wallMm: 1 }, assumptions: [], humanChecks: [], firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, ...over }) as any;
  const uno = { ref: "U1", type: "board", valueOrModel: "UNO", reason: "", catalogId: "arduino-uno-r3" };

  it("같은 문제는 한 번만: 저항 없는 LED는 기존 LED_RESISTOR로만 보이고 계속 막는다", () => {
    const checks = circuitRuleChecks(bp({ components: [uno, { ref: "D1", type: "led", valueOrModel: "LED", reason: "", catalogId: "led-5mm" }], nets: [{ name: "O", kind: "signal", members: ["U1.13", "D1.A"] }, { name: "GND", kind: "ground", members: ["U1.GND.1", "D1.C"] }] }));
    expect(checks.filter((c) => c.id === "LED_RESISTOR")).toHaveLength(1);
    expect(checks.find((c) => c.id === "LED_RESISTOR")!.severity).toBe("blocked");
    expect(checks.some((c) => c.id === "wiring:led-no-series-resistor")).toBe(false);
  });

  it("기존 규칙에 없던 것은 wiring:으로 더한다 (I2C SDA·SCL 바뀜)", () => {
    const aht = { ref: "S1", type: "sensor", valueOrModel: "AHT20", reason: "", catalogId: "aht20-module" };
    const checks = circuitRuleChecks(bp({ components: [uno, aht], nets: [{ name: "5V", kind: "power", members: ["U1.5V", "S1.VIN"] }, { name: "GND", kind: "ground", members: ["U1.GND.1", "S1.GND"] }, { name: "A", kind: "signal", members: ["U1.A4", "S1.SCL"] }, { name: "B", kind: "signal", members: ["U1.A5", "S1.SDA"] }] }));
    expect(checks.some((c) => c.id === "wiring:i2c-sda-scl-swapped" && c.severity === "blocked" && !c.assumption)).toBe(true);
  });

  it("카드가 없는 부품의 핀을 '없는 핀'으로 막지 않는다", () => {
    const { input, notBuilt } = wiringInput(bp({ components: [uno, { ref: "X1", type: "sensor", valueOrModel: "모르는 센서", reason: "" }], nets: [{ name: "S", kind: "signal", members: ["U1.2", "X1.OUT"] }, { name: "GND", kind: "ground", members: ["U1.GND.1", "X1.GND"] }] }));
    expect(input.parts.find((p) => p.ref === "X1")!.pins.map((p) => p.name).sort()).toEqual(["GND", "OUT"]);
    expect(notBuilt.join()).toContain("X1");
    const checks = circuitRuleChecks(bp({ components: [uno, { ref: "X1", type: "sensor", valueOrModel: "모르는 센서", reason: "" }], nets: [{ name: "S", kind: "signal", members: ["U1.2", "X1.OUT"] }, { name: "GND", kind: "ground", members: ["U1.GND.1", "X1.GND"] }] }));
    expect(checks.some((c) => c.id === "wiring:unknown-pin")).toBe(false);
  });

  it("Arduino의 analog_input 핀 번호 n은 An으로 본다 (펌웨어 생성기와 같게)", () => {
    const { input } = wiringInput(bp({ components: [uno], nets: [{ name: "GND", kind: "ground", members: ["U1.GND.1", "U1.GND.2"] }], firmware: { platform: "arduino", behavior: "", pinAssignments: [{ symbol: "S", pin: 0, role: "analog_input" }], loopSteps: [] } }));
    expect(input.firmware![0]!.pin).toBe("U1.A0");
  });
});

describe("도구에 걸린 자리 (사만다 시드를 실제 도구로)", () => {
  let folder: string;
  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "forge-checkers-"));
    vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
    vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
    vi.stubEnv("SESSION_SECRET", "test-secret-for-checkers-0123456789abcdef");
    vi.stubEnv("APP_BASE_URL", "https://forge.example");
  });
  afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

  it("submit_circuit·set_housing_plan 응답에 요약과 고치는 방법, get_project에 designChecks", async () => {
    const { token } = await createUser("검사기 테스트", false);
    let n = 0;
    const tool = async (name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`http://localhost/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as { content: Array<{ text: string }>; structuredContent?: Record<string, any>; isError?: boolean };
    const raw = JSON.parse(await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")) as { calls: Call[] };
    let id = "";
    const texts: Record<string, string> = {};
    for (const call of raw.calls) {
      const r = await tool(call.tool, JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id)));
      expect(r.isError, `${call.tool}: ${r.content?.[0]?.text}`).toBeFalsy();
      if (call.tool === "create_project") id = r.structuredContent!.id as string;
      texts[call.tool] = r.content[0].text;
    }
    expect(texts.submit_circuit).toContain("배선 검사(module-wiring-lint@");
    expect(texts.submit_circuit).toContain("U1.G7");
    expect(texts.submit_circuit).toContain("고치는 방법");
    expect(texts.set_housing_plan).toContain("3D 프린트 검사(print-rule-check@");
    expect(texts.set_housing_plan).toContain("공차 검사(tolerance-stack@");

    const project = (await tool("get_project", { projectId: id })).structuredContent!;
    const dc = project.designChecks;
    expect(dc.blocked).toBe(0);
    expect(dc.wiring.findings.map((f: { ruleId: string }) => f.ruleId)).toEqual(["ground-via-gpio"]);
    expect(dc.wiring.skipped.length).toBe(4);
    expect(dc.print.skipped.length).toBeGreaterThan(0);
    expect(dc.tolerance.notBuilt.length).toBeGreaterThan(0);
    // 회로 검사 목록에도 합쳐졌고, 막는 것은 없다
    expect(project.blockedChecks).toEqual([]);
  });
});
