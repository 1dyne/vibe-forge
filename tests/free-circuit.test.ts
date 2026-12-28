import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { callTool } from "../apps/web/lib/mcp-tools";
import { buildFromSubmission } from "../apps/web/lib/build-pipeline";
import { MAX_COMPONENTS, MAX_LOOP_STEPS, MAX_UNIT_PINS } from "../apps/web/lib/limits";
import { compileNote, designBasis, pinDefs, pinMismatches, scopesOf, seedFiles } from "../apps/web/lib/code-space/design-link";
import { pcbPackage } from "../apps/web/lib/pcb-package";
import { productSize } from "../apps/web/lib/forge-tabs";
import { unitFiles, unitsSpecSection } from "../apps/web/lib/units-linux";
import { workbenchItems } from "../apps/web/lib/workbench";
import { projectStages } from "../apps/web/lib/progress";
import { getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { analyzeAndStart } from "./build-gate";
import type { LocalProject } from "../apps/web/lib/project-types";

// 회로·설계도에 목록에 없는 값을 적어도 저장하고, 모르는 것은 검사하지 않았다고 말한다.
type J = Record<string, any>;
const review = { summary: "첫 설계예요.", hwVerdict: "unknown", hwFinding: "", measurement: "", swVerdict: "unknown", swFinding: "", firmwareRun: "" };
const comp = (ref: string, type: string, valueOrModel: string, connection = "solder", catalogId?: string) => ({ ref, type, valueOrModel, reason: "필요해요", connection, ...(catalogId ? { catalogId } : {}) });
const pin = (symbol: string, n: number, role: string) => ({ symbol, pin: n, role });
const net = (name: string, kind: string, ...members: string[]) => ({ name, kind, members });
const board = (over: J = {}) => ({
  title: "소리 상자", board: "ESP32 DevKit V1", supplyVoltage: 5, behavior: "마이크 소리를 빛으로 보여 줘요", loopSteps: ["소리 읽기", "빛 바꾸기"],
  pinAssignments: [pin("MIC_BCK", 26, "i2s_bck"), pin("SDA", 21, "i2c_sda"), pin("LED", 25, "PWM output"), pin("BUTTON", 27, "digital_input")],
  components: [comp("U1", "board", "ESP32 DevKit V1", "socket", "esp32-devkit-v1"), comp("MIC1", "sensor", "I2S 마이크", "JST 커넥터")],
  nets: [net("GND", "ground", "U1.GND.1", "MIC1.GND"), net("BCK", "signal", "U1.D26", "MIC1.BCK")], ...over
});
const code = (b: { artifacts: Array<{ kind: string; content: string }> }) => b.artifacts.find((a) => a.kind === "firmware")!.content;

describe("회로: 자유로운 값", () => {
  it("부품과 배선을 적으면 예전 견본의 칸(센서·움직임·카메라·상자)이 없어도 되고, 크기를 지어내지 않는다", () => {
    const b = buildFromSubmission(board(), review);
    expect(b.blueprint.sizeUnknown).toBe(true);
    expect(b.checks.find((c) => c.id === "ENCLOSURE_WALL")).toMatchObject({ verdict: "unknown" });
    const project = { name: "x", build: b, messages: [], tasks: [] } as unknown as LocalProject;
    expect(productSize(project)).toBeNull();
    expect(buildFromSubmission(board({ enclosure: { widthMm: 700, depthMm: 12, heightMm: 9, wallMm: 2 } }), review).blueprint.sizeUnknown).toBeUndefined();
    // 부품과 배선이 없으면 견본에 필요한 칸을 말해 준다
    expect(() => buildFromSubmission(board({ components: undefined, nets: undefined }), review)).toThrow(/components.*sensor/);
  });

  it("모르는 핀 쓰임과 잇는 방식은 그대로 저장하고, 검사하지 않았다고 말한다. 아는 이름이면 검사한다", () => {
    const b = buildFromSubmission(board(), review);
    expect(b.blueprint.firmware.pinAssignments.map((p) => p.role)).toEqual(["i2s_bck", "i2c_sda", "pwm_output", "digital_input"]);
    expect(b.blueprint.components[1].connection).toBe("JST 커넥터");
    const role = b.checks.find((c) => c.id === "PIN_ROLE_FREE")!;
    expect(role.verdict).toBe("unknown");
    expect(role.message).toContain("MIC_BCK(i2s_bck)");
    expect(role.message).not.toContain("SDA(");
    expect(b.checks.find((c) => c.id === "CONNECTION_FREE")!.message).toContain("MIC1(JST 커넥터)");
    expect(b.checks.filter((c) => /_FREE/.test(c.id)).every((c) => c.severity !== "blocked")).toBe(true);
    // 함께 쓰는 선(I2C)은 핀 겹침이 아니고, 아는 쓰임끼리 겹치면 그대로 잡는다
    const bus = [pin("SDA_A", 21, "i2c_sda"), pin("SDA_B", 21, "i2c_sda")];
    expect(buildFromSubmission(board({ pinAssignments: bus }), review).checks.find((c) => c.id === "PIN_COLLISION")!.verdict).toBe("pass");
    expect(buildFromSubmission(board({ pinAssignments: [pin("A", 21, "digital_output"), pin("B", 21, "digital_output")] }), review).checks.find((c) => c.id === "PIN_COLLISION")!.verdict).toBe("fail");
  });

  it("핀과 단계는 장치 한도까지 받는다", () => {
    const many = board({ pinAssignments: Array.from({ length: MAX_UNIT_PINS }, (_, i) => pin(`P${i}`, i, "digital_output")), loopSteps: Array.from({ length: MAX_LOOP_STEPS }, (_, i) => `단계 ${i}`) });
    expect(buildFromSubmission(many, review).blueprint.firmware.pinAssignments).toHaveLength(MAX_UNIT_PINS);
    expect(() => buildFromSubmission(board({ loopSteps: Array.from({ length: MAX_LOOP_STEPS + 1 }, () => "a") }), review)).toThrow();
  });

  it("전원 전압의 한도는 그대로다", () => {
    expect(() => buildFromSubmission(board({ supplyVoltage: 48 }), review)).toThrow();
    expect(buildFromSubmission(board({ supplyVoltage: 24 }), review).checks.find((c) => c.id === "SUPPLY_RANGE")!.verdict).toBe("fail");
  });
});

describe("시작 코드", () => {
  it("쥐는 물건이 아니면 핀 정의와 할 일만 있고, 아무것도 움직이지 않는다", () => {
    const b = buildFromSubmission(board({ pinAssignments: [pin("ARM", 13, "servo"), pin("BUTTON", 27, "digital_input"), pin("LED", 25, "pwm_output")] }), review);
    const text = code(b);
    expect(text).toContain("const int PIN_ARM = 13;");
    expect(text).toContain("// 소리 읽기");
    expect(text).not.toMatch(/gripping|currentServoAngle|\.write\(|digitalWrite|analogWrite/);
    expect(b.checks.find((c) => c.id === "FIRMWARE_BEHAVIOR")).toMatchObject({ verdict: "unknown" });
    expect(b.checks.some((c) => c.id === "SERVO_PAIR_DIRECTION")).toBe(false);
  });
  it("센서로 서보를 쥐는 물건은 예전 견본 그대로다", () => {
    const grip = code(buildFromSubmission(board({ behavior: "손가락을 굽히면 그리퍼가 쥐어요", pinAssignments: [pin("FSR", 0, "analog_input"), pin("SERVO_L", 9, "servo"), pin("SERVO_R", 10, "servo")] }), review));
    expect(grip).toContain("gripping");
    expect(grip).toContain("180 - currentServoAngle");
  });

  it("모르는 코드 방식은 이름 그대로 두고 핀과 할 일만 적은 파일을 만든다", () => {
    const idf = buildFromSubmission(board({ platform: "ESP-IDF" }), review);
    expect(idf.blueprint.firmware.platform).toBe("ESP-IDF");
    const file = idf.artifacts.find((a) => a.kind === "firmware")!;
    expect(file.filename).toBe("main.c");
    expect(file.content).toContain("#define PIN_LED 25");
    expect(idf.checks.find((c) => c.id === "PLATFORM_FREE")!.message).toContain("검사하지 않았어요");
    expect(idf.checks.some((c) => c.id.startsWith("FIRMWARE_STRUCTURE"))).toBe(false);
    expect(buildFromSubmission(board({ platform: "CircuitPython" }), review).artifacts.find((a) => a.kind === "firmware")!.filename).toBe("code.py");
    expect(buildFromSubmission(board({ platform: "Rust (embassy)" }), review).artifacts.find((a) => a.kind === "firmware")!.filename).toBe("start.txt");
    const project = { id: "p", name: "x", idea: "x", build: idf, messages: [], tasks: [] } as unknown as LocalProject;
    const [scope] = scopesOf(project);
    expect(scope.pinsFile).toMatch(/dalgrak_pins\.h$/);
    expect(compileNote(scope)).toMatchObject({ compilable: false, code: "not_arduino" });
    const seeds = seedFiles(project);
    expect(seeds.map((f) => f.path)).toEqual(expect.arrayContaining(["firmware/main.c", "firmware/dalgrak_pins.h"]));
    const defs = pinDefs({ files: seeds.map((f) => ({ ...f, updatedAt: "" })) } as never);
    expect(pinMismatches(defs, project).mismatches).toEqual([]);
  });
});

describe("장치마다 다른 방식", () => {
  const two = () => board({
    behavior: undefined, loopSteps: undefined, pinAssignments: undefined,
    components: [comp("U1", "board", "ESP32 DevKit V1", "socket", "esp32-devkit-v1"), comp("U2", "board", "nRF52840 보드")],
    units: [
      { id: "node", name: "센서", role: "움직임 읽기", boardRef: "U1", platform: "esp-idf", count: 40, behavior: "읽어서 보내요", pinAssignments: [pin("SCK", 18, "spi_sck"), pin("SCK2", 18, "spi_sck")], loopSteps: Array.from({ length: 10 }, (_, i) => `단계 ${i}`), upload: { method: "OTA 무선" } },
      { id: "hub", name: "받는 보드", role: "모으기", boardRef: "U2", platform: "zephyr", behavior: "모아요", pinAssignments: [], loopSteps: ["받기"] }],
    links: [{ from: "node", to: "hub", kind: "ESP-NOW" }]
  });
  it("핀을 함께 쓰는 선, 모르는 올리는 방법, 40대까지 저장하고 화면 글에 그대로 보인다", () => {
    const b = buildFromSubmission(two(), review);
    const [node, hub] = b.blueprint.units!;
    expect(node.instances).toHaveLength(40);
    expect(node.upload.method).toBe("OTA 무선");
    expect(hub.upload.method).toContain("zephyr");
    expect(b.blueprint.firmware.behavior).toBe("읽어서 보내요");
    expect(b.artifacts.filter((a) => a.kind === "firmware").map((a) => a.filename)).toEqual(["units/node/main.c", "units/node/unit_config.h", "units/hub/main.c"]);
    const project = { id: "p", name: "세트", idea: "x", build: b, messages: [], tasks: [], unitContracts: [{ between: ["node", "hub"], transport: "espnow", format: "struct", baud: null, runs: [], updatedAt: "", messages: [{ id: "sample", direction: "device_to_app", prefix: "", description: "값", example: "", fields: [{ name: "v", type: "float" }] }] }] } as unknown as LocalProject;
    const files = unitFiles(project);
    expect(files.map((f) => f.filename)).toEqual(["units/node/contract_hub.hpp", "units/hub/contract_node.hpp"]);
    expect(files[0].content).not.toContain("Arduino.h");
    expect(unitsSpecSection(project)).toContain("올리는 방법: OTA 무선");
    expect(designBasis(project).units).toHaveProperty("node");
  });
});

let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-free-circuit-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock"); vi.stubEnv("SESSION_SECRET", "test-secret-for-free-circuit-0123456789"); vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

describe("도구로: 순서와 설계도", () => {
  it("형태·설계도·답이 없어도 회로를 받고 빈 것을 말한다. 설계도의 자유로운 값도 화면 글에 그대로 보인다", async () => {
    const { user, token } = await createUser("자유 회로", false);
    const vault = vaultFor(token, user.id), context = { user, dashboardUrl: "https://forge.example/" };
    const call = (tool: string, args: J) => withVault(vault, () => callTool(tool, args, context));
    const id = (await call("create_project", { idea: "소리 상자", plan: { projectName: "소리 상자", oneLiner: "소리를 빛으로", reply: "정리할게요.", slotUpdates: [], tasks: [] } })).structuredContent!.id as string;
    // 사람이 '설계 받기'를 누르기 전에는 여전히 받지 않는다
    expect((await call("submit_circuit", { projectId: id, blueprint: board(), review })).isError).toBe(true);
    await analyzeAndStart(token, id, call);
    const sent = await call("submit_circuit", { projectId: id, blueprint: board(), review });
    const text = sent.content![0].text!;
    expect(sent.isError, text).toBeFalsy();
    for (const word of ["아직 없는 것", "set_product_form", "set_build_plan", "검사하지 않은 것(통과가 아니에요)", "MIC_BCK(i2s_bck)"]) expect(text).toContain(word);
    expect((sent.structuredContent as J).circuit.enclosure).toBeNull();
    const cards = await call("set_work_board", { projectId: id, cards: [{ id: "mic-1", title: "마이크 배선", detail: "마이크를 이어요.", owner: "hw" }] });
    expect(cards.isError, cards.content![0].text).toBeFalsy();
    expect(cards.content![0].text).toContain("전체 설계도(set_build_plan)가 아직 없어요");

    const module = (n: number) => ({ function: `기능 ${n}`, part: `부품 ${n}`, why: "필요해요", connection: "꽂기", whereToBuy: "국내", searchKeyword: `부품 ${n}`, estPriceKRW: 1000, difficulty: "처음이면 도움이 필요해요" });
    const plan = { track: "both", summary: "소리를 빛으로 바꿔요", board: { choice: "Jetson", model: "Jetson Orin Nano", why: "계산이 많아요", alternatives: "" }, connection: { method: "JST 하네스", why: "흔들려도 안 빠져요" },
      io: { inputs: ["마이크"], outputs: ["빛"], wireless: "ESP-NOW + 블루투스" }, modules: Array.from({ length: MAX_COMPONENTS }, (_, i) => module(i)), structure: [{ name: "두뇌", role: "판단", connectsTo: "빛" }],
      stages: Array.from({ length: 14 }, (_, i) => ({ title: `${i + 1}단계`, goal: "된다", learn: "배우기", practice: "연습", doneWhen: "보인다", parts: [] })), prerequisites: [], cost: { options: [], marginNote: "" }, fabrication: { needs3DPrint: false, plan: "종이 상자" }, risks: [] };
    const planned = await call("set_build_plan", { projectId: id, plan });
    expect(planned.isError, planned.content![0].text).toBeFalsy();
    const p = (await withVault(vault, () => getProject(id)))!;
    const doc = workbenchItems(p).map((i) => i.content).join("\n");
    for (const word of ["Jetson", "JST 하네스", "처음이면 도움이 필요해요"]) expect(doc).toContain(word);
    expect(JSON.stringify(projectStages(p))).toContain("ESP-NOW + 블루투스");
    expect(doc).not.toContain("undefined");
    if (p.build) expect(() => pcbPackage(p)).not.toThrow();
  });
});
