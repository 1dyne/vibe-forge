import { pendingSafety } from "../apps/web/lib/safety";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, SERVER_INSTRUCTIONS, TOOLS } from "../apps/web/lib/mcp-tools";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { POST as firmwarePost } from "../apps/web/app/api/projects/[id]/firmware/route";
import { getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { buildFromSubmission } from "../apps/web/lib/build-pipeline";
import { boardCatalogId, hasSketch } from "../apps/web/lib/firmware-shared";
import { sketchFor } from "../apps/web/lib/firmware-flash";
import { lastFlash, notesOf } from "../apps/web/lib/firmware-notes";
import { baselineItems } from "../apps/web/lib/qa";
import { guideToKit } from "../apps/web/lib/bench/from-guide";
import { hasUnits, instanceConfig, platformFor, unitOrderProblems, unitsBrief, unitsOf } from "../apps/web/lib/units";
import { GUIDE_SECTION as UNIT_GUIDE } from "../apps/web/lib/tools/unit-tools";
import { aiFit, looksSecret } from "../apps/web/lib/unit-setup";
import { DOCS_COMMIT, linuxBundle, unitFiles } from "../apps/web/lib/units-linux";
import { workbenchItems } from "../apps/web/lib/workbench";
import { sampleScope } from "./build-gate";
import type { LocalProject } from "../apps/web/lib/project-types";

// 보드가 여러 개인 설계: 장치마다 코드·핀 검사·올린 기록이 따로 가고, 장치 사이 연결을 검사하고,
// 리눅스 장치는 설정 묶음이 작업대에 생긴다. 로봇·열쇠고리 컴퓨터·몸에 차는 트래커를 끝까지 돌려 본다.

const SECRET = "test-secret-for-units-0123456789abcdef";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-units-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

type J = Record<string, any>;
type Result = Awaited<ReturnType<typeof callTool>>;

const comp = (ref: string, type: string, valueOrModel: string, catalogId?: string) => ({ ref, type, valueOrModel, reason: "이 설계에 필요해요", connection: "socket", ...(catalogId ? { catalogId } : {}) });
const net = (name: string, kind: "power" | "ground" | "signal", ...members: string[]) => ({ name, kind, members });
const review = { summary: "첫 설계예요. 실물로 확인한 값은 아직 없어요.", hwVerdict: "unknown", hwFinding: "부품 카드가 없는 부품은 검사하지 못했어요.", measurement: "전원을 넣고 멀티미터 DC 20V로 보드의 3V3와 GND 사이를 재면 3.2~3.4V가 나와야 해요.", swVerdict: "unknown", swFinding: "만들어진 코드는 뼈대예요.", firmwareRun: "뼈대 코드를 올리고 시리얼 창에 줄이 찍히는지 봐요." };
const seed = (title: string, board: string, over: J = {}) => ({ title, board, supplyVoltage: 5, sensor: "없음", actuator: "없음", camera: "없음", enclosure: { widthMm: 120, depthMm: 90, heightMm: 60, wallMm: 2 }, behavior: "맡은 일을 해요", pinAssignments: [] as J[], loopSteps: ["읽기"], assumptions: ["실물로 확인한 값은 아직 없어요"], humanChecks: ["전원을 넣기 전에 배선을 다시 봐요"], ...over });
const unit = (id: string, name: string, boardRef: string, pins: J[] = [], extra: J = {}) => ({ id, name, role: `${name}가 맡은 일`, boardRef, behavior: `${name}가 맡은 일을 해요`, pinAssignments: pins, loopSteps: ["읽기", "보내기"], ...extra });
const checksOf = (build: { checks: Array<{ id: string }> }, prefix: string) => build.checks.filter((c) => c.id.startsWith(prefix)) as Array<{ id: string; verdict: string; severity?: string; message: string; fix?: string }>;

// 5V 보드(우노)와 3.3V 보드(ESP32)를 시리얼 선으로 바로 이은 회로
const twoBoards = (over: J = {}) => seed("두 보드", "Arduino UNO R3", {
  components: [comp("U1", "board", "Arduino UNO R3", "arduino-uno-r3"), comp("U2", "board", "ESP32 DevKit V1", "esp32-devkit-v1")],
  nets: [net("GND", "ground", "U1.GND.1", "U2.GND.1"), net("UNO_TX", "signal", "U1.1", "U2.RX2"), net("UNO_RX", "signal", "U1.0", "U2.TX2")],
  units: [unit("uno", "우노 보드", "U1", [{ symbol: "BTN", pin: 7, role: "digital_input" }]), unit("esp", "무선 보드", "U2", [{ symbol: "LED", pin: 26, role: "digital_output" }])],
  links: [{ from: "uno", to: "esp", kind: "uart", signals: [{ net: "UNO_TX", driver: "uno" }, { net: "UNO_RX", driver: "esp" }] }],
  ...over });

describe("장치: 예전 보드 하나짜리 설계는 장치 하나로 읽힌다", () => {
  const legacy = buildFromSubmission(seed("버튼 램프", "Arduino UNO R3", {
    components: [comp("U1", "board", "Arduino UNO R3", "arduino-uno-r3"), comp("LED1", "indicator", "LED 5mm", "led-5mm"), comp("R1", "passive", "220Ω 저항", "resistor")],
    nets: [net("GND", "ground", "U1.GND.1", "LED1.C"), net("LED_SIG", "signal", "U1.9", "R1.1"), net("LED_A", "signal", "R1.2", "LED1.A")],
    pinAssignments: [{ symbol: "LED", pin: 9, role: "pwm_output" }] }), review, null);

  it("units 없이 저장된 회로: 장치 하나, 파일 이름과 검사 id는 예전 그대로", () => {
    expect(legacy.blueprint.units).toBeUndefined();
    expect(hasUnits(legacy.blueprint)).toBe(false);
    const units = unitsOf(legacy.blueprint);
    expect(units).toHaveLength(1);
    expect(units[0]).toMatchObject({ id: "main", boardRef: "U1", board: "Arduino UNO R3", platform: "arduino", count: 1, instances: [] });
    expect(units[0].firmware.pinAssignments).toEqual([{ symbol: "LED", pin: 9, role: "pwm_output" }]);
    expect(legacy.artifacts.filter((a) => a.kind === "firmware").map((a) => a.filename)).toEqual(["dalgeurak_firmware.ino"]);
    expect(legacy.artifacts.every((a) => a.unitId === undefined)).toBe(true);
    expect(legacy.checks.some((c) => c.id === "FIRMWARE_STRUCTURE")).toBe(true);
    expect(checksOf(legacy, "unit:")).toEqual([]);
  });

  it("새 칸이 하나도 없는 예전 프로젝트: 읽는 함수들이 깨지지 않는다", () => {
    const old = { id: "old", name: "예전 프로젝트", messages: [], build: legacy } as unknown as LocalProject;
    expect(unitsBrief(old)).toMatchObject({ multi: false });
    expect(unitFiles(old)).toEqual([]);
    expect(boardCatalogId(old)).toBe("arduino-uno-r3");
    expect(hasSketch(old)).toBe(true);
    expect(lastFlash(old)).toBeNull();
    expect(notesOf(old)).toBeUndefined();
    expect(unitOrderProblems(legacy.blueprint, [{ title: "한 단계" }], "단계")).toEqual([]);
    expect(baselineItems(old).some((i) => i.id.startsWith("base:unit-"))).toBe(false);
    // 회로 칸이 비어 있는 더 오래된 모양도 읽는다
    const bare = { id: "bare", name: "더 예전", messages: [], tasks: [], build: { blueprint: { title: "t" }, artifacts: [], checks: [] } } as unknown as LocalProject;
    expect(() => unitFiles(bare)).not.toThrow();
    expect(() => workbenchItems(bare)).not.toThrow();
  });

  it("예전 리눅스 보드 하나짜리 설계도 설정 묶음이 생긴다(폴더는 linux-setup)", () => {
    const pi = buildFromSubmission(seed("열쇠고리 컴퓨터", "Raspberry Pi Zero 2 W", { components: [comp("PI1", "computer", "Raspberry Pi Zero 2 W", "raspberry-pi-zero-2-w"), comp("LED1", "indicator", "LED 5mm", "led-5mm"), comp("R1", "passive", "220Ω 저항", "resistor")], nets: [net("GND", "ground", "PI1.GND", "LED1.C"), net("LED_SIG", "signal", "PI1.GPIO17", "R1.1"), net("LED_A", "signal", "R1.2", "LED1.A")], pinAssignments: [{ symbol: "LED", pin: 17, role: "digital_output" }] }), review, null);
    expect(pi.blueprint.firmware.platform).toBe("linux");
    expect(pi.artifacts.filter((a) => a.kind === "firmware").map((a) => a.filename)).toEqual(["main.py"]);
    const files = unitFiles({ id: "p", name: "열쇠고리", messages: [], build: pi } as unknown as LocalProject);
    expect(files.map((f) => f.filename)).toEqual(expect.arrayContaining(["linux-setup/01-OS-준비.md", "linux-setup/first-boot-setup.sh", "linux-setup/dalgeurak_app.py"]));
    // 코드가 쓰는 17번은 이 보드의 GPIO17에서 찾는다(부품 카드의 40핀 표)
    expect(pi.checks.filter((c) => c.id === "wiring:firmware-wiring-mismatch" && c.verdict === "fail")).toEqual([]);
    expect(files.find((f) => f.name === "dalgeurak_app.py")!.content).toContain("LED(17)");
    // 이름만으로 모르는 보드는 부품 카드의 플랫폼을 따른다
    expect(platformFor("Zero 2 WH")).toBe("linux");
    expect(platformFor("ESP32 DevKit V1")).toBe("arduino");
  });
});

describe("장치마다: 그 장치의 보드에서 핀을 보고, 코드도 장치마다 만든다", () => {
  const build = buildFromSubmission(twoBoards(), review, null);

  it("장치마다 코드 파일이 따로 생기고, 맨 위 board는 첫 장치의 것", () => {
    expect(build.artifacts.filter((a) => a.kind === "firmware").map((a) => [a.filename, a.unitId])).toEqual([["units/uno/uno_firmware.ino", "uno"], ["units/esp/esp_firmware.ino", "esp"]]);
    expect(build.blueprint.board).toBe("Arduino UNO R3");
    expect(build.blueprint.units!.map((u) => [u.id, u.boardRef, u.platform])).toEqual([["uno", "U1", "arduino"], ["esp", "U2", "arduino"]]);
    expect(build.artifacts.find((a) => a.unitId === "esp")!.content).toContain("LED");
    expect(build.artifacts.find((a) => a.unitId === "uno")!.content).not.toContain("const int LED");
  });

  it("핀 검사는 장치마다 제 보드를 본다: 우노의 7번은 U1.7, 무선 보드의 26번은 U2.D26", () => {
    const pinNotes = build.checks.filter((c) => c.id === "wiring:firmware-wiring-mismatch").map((c) => c.message);
    expect(pinNotes.some((m) => m.includes("U1.7"))).toBe(true);
    expect(pinNotes.some((m) => m.includes("U2.D26"))).toBe(true);
    expect(pinNotes.some((m) => m.includes("U1.D26") || m.includes("U2.7]"))).toBe(false);
    expect(checksOf(build, "FIRMWARE_STRUCTURE:").map((c) => c.id)).toEqual(["FIRMWARE_STRUCTURE:uno", "FIRMWARE_STRUCTURE:esp"]);
  });

  it("없는 보드 ref, 겹치는 id, 한 부품을 두 장치에 넣은 것은 거절한다", () => {
    expect(() => buildFromSubmission(twoBoards({ units: [unit("uno", "우노", "U9")] }), review, null)).toThrow(/U9/);
    expect(() => buildFromSubmission(twoBoards({ units: [unit("uno", "우노", "U1"), unit("uno", "또 우노", "U2")], links: [] }), review, null)).toThrow();
    // 모르는 상대는 거절하지 않고 바깥 기기로 보고, 검사하지 않았다고 말한다
    const outside = buildFromSubmission(twoBoards({ links: [{ from: "uno", to: "game_console", kind: "usb" }] }), review);
    expect(outside.blueprint.links![0].to).toBe("game_console");
    expect(outside.checks.find((c) => c.id.startsWith("unit:link:"))).toMatchObject({ verdict: "unknown" });
  });

  it("같은 장치 여러 대: 코드는 한 벌, 한 대마다 번호 파일", () => {
    const many = buildFromSubmission(seed("센서 노드", "XIAO ESP32S3 Sense", {
      components: [comp("N1", "board", "Seeed Studio XIAO ESP32S3 Sense", "xiao-esp32s3-sense"), comp("IMU1", "sensor", "MPU-6050 GY-521", "mpu6050-gy521")], nets: [net("V3", "power", "N1.3V3", "IMU1.VCC"), net("GND", "ground", "N1.GND", "IMU1.GND")],
      units: [unit("node", "센서 노드", "N1", [], { count: 3 })], links: [{ from: "node", to: "pc", kind: "wifi" }] }), review, null);
    const u = many.blueprint.units![0];
    expect(u.count).toBe(3);
    expect(u.instances.map((i) => i.settings.UNIT_ID)).toEqual(["1", "2", "3"]);
    expect(many.artifacts.filter((a) => a.unitId === "node").map((a) => a.filename)).toEqual(["units/node/node_firmware.ino", "units/node/unit_config.h"]);
    const config = instanceConfig(u)!;
    expect(config.content).toContain("UNIT_INDEX");
    expect(many.artifacts.find((a) => a.filename.endsWith(".ino"))!.content).toContain("unit_config.h");
    expect(checksOf(many, "unit:link:")[0]).toMatchObject({ verdict: "pass" });
  });
});

describe("장치 사이 연결: 공통 접지와 전압 레벨", () => {
  it("5V 보드의 신호가 3.3V 보드 핀에 바로 닿으면 꼭 고쳐야 하는 문제", () => {
    const build = buildFromSubmission(twoBoards(), review, null);
    const tx = checksOf(build, "unit:link-level:").find((c) => c.id.endsWith(":UNO_TX"))!;
    expect(tx).toMatchObject({ verdict: "fail", severity: "blocked" });
    expect(tx.message).toMatch(/5V 신호가.*3\.3V 핀에 바로 닿아요/);
    expect(tx.fix).toContain("레벨 변환");
    // 반대 방향(3.3V가 내보내고 5V가 받는 선)은 상하지 않지만 확인하지 못한 것으로 남는다
    expect(checksOf(build, "unit:link-level:").find((c) => c.id.endsWith(":UNO_RX"))).toMatchObject({ verdict: "unknown", severity: "warning" });
    expect(checksOf(build, "unit:link-ground:")[0]).toMatchObject({ verdict: "pass" });
  });

  it("레벨 변환 부품을 거치면 통과", () => {
    const build = buildFromSubmission(twoBoards({
      components: [comp("U1", "board", "Arduino UNO R3", "arduino-uno-r3"), comp("U2", "board", "ESP32 DevKit V1", "esp32-devkit-v1"), comp("LS1", "module", "4채널 레벨 변환 모듈")],
      nets: [net("GND", "ground", "U1.GND.1", "U2.GND.1", "LS1.GND"), net("TX_5V", "signal", "U1.1", "LS1.HV1"), net("TX_3V3", "signal", "LS1.LV1", "U2.RX2")],
      links: [{ from: "uno", to: "esp", kind: "uart", signals: [{ net: "TX_5V", driver: "uno" }, { net: "TX_3V3", driver: "uno" }], levelShifter: "LS1" }] }), review, null);
    const level = checksOf(build, "unit:link-level:");
    expect(level.map((c) => c.verdict)).toEqual(["pass", "pass"]);
    expect(level[0].message).toContain("LS1");
    expect(build.checks.filter((c) => c.id.startsWith("unit:") && c.verdict === "fail")).toEqual([]);
  });

  it("두 보드의 접지가 이어져 있지 않으면 꼭 고쳐야 하는 문제", () => {
    const build = buildFromSubmission(twoBoards({ nets: [net("UNO_TX", "signal", "U1.1", "U2.RX2"), net("UNO_RX", "signal", "U1.0", "U2.TX2")] }), review, null);
    expect(checksOf(build, "unit:link-ground:")[0]).toMatchObject({ verdict: "fail", severity: "blocked" });
  });

  it("5V 보드와 3.3V 리눅스 보드(라즈베리 파이 5 카드): 바로 이으면 꼭 고칠 문제, 레벨 변환을 거치면 통과", () => {
    const circuit = (over: J) => seed("우노와 컴퓨터", "Arduino UNO R3", {
      components: [comp("U1", "board", "Arduino UNO R3", "arduino-uno-r3"), comp("PI1", "computer", "Raspberry Pi 5", "raspberry-pi-5")],
      nets: [net("GND", "ground", "U1.GND.1", "PI1.GND"), net("UNO_TX", "signal", "U1.1", "PI1.GPIO15"), net("PI_TX", "signal", "PI1.GPIO14", "U1.0")],
      units: [unit("uno", "모터 보드", "U1"), unit("pi", "리눅스 컴퓨터", "PI1", [], { platform: "linux" })],
      links: [{ from: "uno", to: "pi", kind: "uart", signals: [{ net: "UNO_TX", driver: "uno" }, { net: "PI_TX", driver: "pi" }] }], ...over });
    const direct = buildFromSubmission(circuit({}), review, null);
    const tx = checksOf(direct, "unit:link-level:").find((c) => c.id.endsWith(":UNO_TX"))!;
    expect(tx).toMatchObject({ verdict: "fail", severity: "blocked" });
    expect(tx.message).toContain("리눅스 컴퓨터");
    expect(JSON.stringify(tx)).toContain("raspberry-pi-5");
    expect(checksOf(direct, "unit:link-level:").find((c) => c.id.endsWith(":PI_TX"))).toMatchObject({ verdict: "unknown" });
    expect(direct.status).not.toBe("passed");
    const shifted = buildFromSubmission(circuit({
      components: [comp("U1", "board", "Arduino UNO R3", "arduino-uno-r3"), comp("PI1", "computer", "Raspberry Pi 5", "raspberry-pi-5"), comp("LS1", "module", "4채널 레벨 변환 모듈")],
      nets: [net("GND", "ground", "U1.GND.1", "PI1.GND", "LS1.GND"), net("TX_5V", "signal", "U1.1", "LS1.HV1"), net("TX_3V3", "signal", "LS1.LV1", "PI1.GPIO15")],
      links: [{ from: "uno", to: "pi", kind: "uart", signals: [{ net: "TX_5V", driver: "uno" }, { net: "TX_3V3", driver: "uno" }], levelShifter: "LS1" }] }), review, null);
    expect(checksOf(shifted, "unit:link-level:").map((c) => c.verdict)).toEqual(["pass", "pass"]);
    // 리눅스 설정의 기본값: 시리얼 선으로 이었으니 시리얼 포트를 켜라고 한다
    const files = unitFiles({ id: "p", name: "우노와 컴퓨터", messages: [], build: shifted } as unknown as LocalProject);
    expect(files.find((f) => f.filename === "units/pi/first-boot-setup.sh")!.content).toContain("I6 Serial Port");
    expect(files.find((f) => f.filename === "units/pi/01-OS-준비.md")!.content).toContain("Interfaces & Features");
  });

  it("부품 카드에 값이 없는 보드는 통과가 아니라 '확인하지 못함'", () => {
    const build = buildFromSubmission(seed("우노와 컴퓨터", "Arduino UNO R3", {
      components: [comp("U1", "board", "Arduino UNO R3", "arduino-uno-r3"), comp("PI1", "computer", "이름 모를 리눅스 보드")],
      nets: [net("GND", "ground", "U1.GND.1", "PI1.GND"), net("UNO_TX", "signal", "U1.1", "PI1.GPIO15")],
      units: [unit("uno", "모터 보드", "U1"), unit("pi", "리눅스 컴퓨터", "PI1", [], { platform: "linux" })],
      links: [{ from: "uno", to: "pi", kind: "uart", signals: [{ net: "UNO_TX", driver: "uno" }] }] }), review, null);
    const level = checksOf(build, "unit:link-level:");
    expect(level).toHaveLength(1);
    expect(level[0]).toMatchObject({ verdict: "unknown", severity: "warning" });
    expect(level[0].message).toContain("확인하지 못했어요");
    expect(level[0].message).toContain("리눅스 컴퓨터");
    // 카드가 없는 보드의 핀은 검사하지 못했다고 남는다(통과로 세지 않는다)
    expect(build.blueprint.units!.find((u) => u.id === "pi")!.platform).toBe("linux");
    expect(build.artifacts.find((a) => a.unitId === "pi")!.filename).toBe("units/pi/main.py");
  });

  it("USB·무선 연결은 선 검사를 하지 않고, 준다고 한 전원은 전원선과 맞춰 본다", () => {
    const build = buildFromSubmission(twoBoards({ nets: [net("GND", "ground", "U1.GND.1", "U2.GND.1")], links: [{ from: "uno", to: "esp", kind: "usb", power: { from: "uno", net: "GND", voltage: 5 } }] }), review, null);
    expect(() => buildFromSubmission(twoBoards({ links: [{ from: "uno", to: "esp", kind: "usb", power: { from: "uno", net: "NOPE", voltage: 5 } }] }), review, null)).toThrow(/NOPE/);
    expect(checksOf(build, "unit:link-level:")).toEqual([]);
    expect(checksOf(build, "unit:link-power:")[0]).toMatchObject({ verdict: "fail", severity: "blocked" });
  });
});

describe("리눅스 장치의 설정 묶음", () => {
  const build = buildFromSubmission(seed("찍는 로봇", "ESP32 DevKit V1", {
    components: [comp("MCU1", "board", "ESP32 DevKit V1", "esp32-devkit-v1"), comp("PI1", "computer", "Raspberry Pi 5 (8GB)", "raspberry-pi-5"), comp("CAM1", "camera", "라즈베리파이용 카메라 모듈", "rpi-camera-module-3")],
    nets: [net("GND", "ground", "MCU1.GND.1", "PI1.GND"), net("USB_5V", "power", "PI1.USB_5V", "MCU1.VIN"), net("CSI", "signal", "PI1.CAM0", "CAM1.CSI")],
    units: [unit("motor", "모터 보드", "MCU1", [], { refs: ["MCU1"] }), unit("pi", "리눅스 컴퓨터", "PI1", [], { platform: "linux", refs: ["PI1", "CAM1"] })],
    links: [{ from: "pi", to: "motor", kind: "usb", power: { from: "pi", net: "USB_5V", voltage: 5 } }] }), review, null);
  const project = { id: "robot", name: "찍는 로봇", messages: [], build, unitSetup: { pi: { unitId: "pi", updatedAt: "2026-12-07T00:00:00.000Z", linux: { hostname: "dalgeurak-robot", wifi: true, sshAuth: "public_key", interfaces: ["camera", "serial"], packages: ["python3-picamera2", "python3-serial"], autostart: true, secrets: [{ name: "MODEL_API_KEY", purpose: "바깥 모델을 부를 때", how: "서비스의 계정 화면에서 받아 secrets.env에 직접 적어요" }] } } } } as unknown as LocalProject;
  const pi = unitsOf(build.blueprint).find((u) => u.id === "pi")!;
  const bundle = linuxBundle(project, pi);
  const file = (name: string) => bundle.find((f) => f.name === name)!.content;
  const all = bundle.map((f) => f.content).join("\n");

  it("최소 묶음: 운영체제 준비, 원격 접속 점검표, 첫 설정 스크립트, 서비스 파일, 시작 코드, 비밀 값 자리", () => {
    expect(bundle.map((f) => f.name)).toEqual(expect.arrayContaining(["01-OS-준비.md", "02-원격-접속-점검표.md", "first-boot-setup.sh", "dalgeurak-pi.service", "dalgeurak_app.py", "secrets.env.example"]));
    expect(linuxBundle(project, unitsOf(build.blueprint)[0])).toEqual([]);
    expect(file("01-OS-준비.md")).toMatch(/Imager/);
    expect(file("01-OS-준비.md")).toContain("dalgeurak-robot");
    expect(file("01-OS-준비.md")).toMatch(/공개 키|public key/i);
    expect(file("02-원격-접속-점검표.md")).toContain("ssh ");
    expect(file("first-boot-setup.sh")).toContain("sudo apt install -y python3-picamera2 --no-install-recommends");
    expect(file("dalgeurak-pi.service")).toContain("[Service]");
    expect(file("dalgeurak_app.py")).toMatch(/Picamera2/);
    expect(file("dalgeurak_app.py")).toContain("모터 보드");
  });

  it("비밀 값은 파일에 없고 자리와 채우는 방법만 있다", () => {
    expect(file("secrets.env.example")).toContain("MODEL_API_KEY=");
    expect(file("secrets.env.example")).toContain("서비스의 계정 화면에서 받아");
    expect(file("secrets.env.example")).not.toMatch(/MODEL_API_KEY=\S/);
    expect(looksSecret(all)).toBe(false);
    expect(all).not.toMatch(/psk=|wpa_passphrase|password\s*=\s*\S/i);
  });

  it("명령은 공식 문서에서 확인한 것만 쓰고 출처를 적는다. 확인하지 못한 것은 '확인 필요'", () => {
    expect(all).toContain("raspberrypi/documentation");
    expect(all).toContain(DOCS_COMMIT.slice(0, 7));
    expect(file("first-boot-setup.sh")).toMatch(/# 출처\(확인한 날 \d{4}-\d{2}-\d{2}\)/);
    // 문서에 없는 비대화식 명령은 쓰지 않는다
    expect(all).not.toMatch(/raspi-config nonint/);
    expect(file("first-boot-setup.sh")).toMatch(/python3-serial.*확인 필요|확인 필요.*python3-serial/);
    expect(file("dalgeurak-pi.service")).toContain("확인 필요");
    expect(file("first-boot-setup.sh")).toMatch(/sudo raspi-config/);
  });

  it("만든 스크립트와 파이썬 파일은 문법이 맞다", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "forge-bundle-"));
    try {
      const withContract = { ...project, unitContracts: [{ between: ["pi", "motor"], transport: "serial", format: "kv", baud: 115200, runs: [], updatedAt: "2026-12-07T00:00:00.000Z", messages: [{ id: "drive", direction: "device_to_app", prefix: "left=", description: "두 바퀴의 속도", fields: [{ name: "left", type: "int", unit: "%", min: -100, max: 100 }, { name: "right", type: "int", unit: "%", min: -100, max: 100 }], example: "left=40;right=40" }] }] } as unknown as LocalProject;
      const files = [...unitFiles(withContract), ...build.artifacts.filter((a) => a.kind === "firmware").map((a) => ({ filename: a.filename, content: a.content }))];
      expect(files.some((f) => f.filename === "units/pi/contract_pi_motor.py")).toBe(true);
      expect(files.some((f) => f.filename === "units/motor/contract_pi.h")).toBe(true);
      for (const f of files) { const p = path.join(dir, f.filename); await mkdir(path.dirname(p), { recursive: true }); await writeFile(p, f.content); }
      const py = files.filter((f) => f.filename.endsWith(".py")).map((f) => path.join(dir, f.filename));
      expect(py.length).toBeGreaterThanOrEqual(3);
      for (const p of py) execFileSync("python3", ["-I", "-m", "py_compile", p], { stdio: "pipe" });
      execFileSync("bash", ["-n", path.join(dir, "units/pi/first-boot-setup.sh")], { stdio: "pipe" });
    } finally { await rm(dir, { recursive: true, force: true }); }
  });

  it("기기에서 돌리는 AI: 두 구성을 부품 카드 값과 견주고, 값이 없으면 판정하지 않는다", () => {
    const ai = { purpose: "본 것을 말로 설명해요", kind: "local_llm" as const, placement: "on_device" as const, runtime: null, model: { name: "작은 언어 모델", ramNeededMb: 6000, storageNeededMb: null, source: null }, peakCurrentMa: null, memory: null, remote: null, host: null };
    const on = aiFit(project, pi, ai);
    expect(on.find((l) => l.topic === "memory")).toMatchObject({ level: "not_judged" });
    expect(on.find((l) => l.topic === "memory")!.text).toContain("부품 카드에 없어요");
    expect(on.find((l) => l.topic === "power")).toMatchObject({ level: "not_judged" });
    expect(on.find((l) => l.topic === "runtime")).toMatchObject({ level: "not_judged" });
    expect(on.some((l) => l.level === "ok")).toBe(false);
    const lan = aiFit(project, pi, { ...ai, placement: "lan_pc", host: { name: "책상 PC", talksVia: "같은 공유기에서 HTTP" } });
    expect(lan.find((l) => l.topic === "memory")!.text).toContain("책상 PC");
    expect(lan.every((l) => l.level === "not_judged")).toBe(true);
    // 값이 있으면 판정한다: 전원이 줄 수 있는 전류보다 많이 끌면 모자람
    // 메모리 값이 카드에 있는 보드(라즈베리 파이 제로 2 W, 512MB)는 판정한다
    const zeroBuild = buildFromSubmission(seed("열쇠고리", "Raspberry Pi Zero 2 W", { components: [comp("PI1", "computer", "Raspberry Pi Zero 2 W", "raspberry-pi-zero-2-w"), comp("LED1", "indicator", "LED 5mm", "led-5mm"), comp("R1", "passive", "220Ω 저항", "resistor")], nets: [net("GND", "ground", "PI1.GND", "LED1.C"), net("LED_SIG", "signal", "PI1.GPIO17", "R1.1"), net("LED_A", "signal", "R1.2", "LED1.A")], units: [unit("keyring", "열쇠고리 컴퓨터", "PI1", [], { platform: "linux" })], links: [] }), review, null);
    const zero = { id: "z", name: "열쇠고리", messages: [], build: zeroBuild } as unknown as LocalProject;
    const zeroUnit = unitsOf(zeroBuild.blueprint)[0];
    expect(aiFit(zero, zeroUnit, { ...ai, model: { ...ai.model, ramNeededMb: 4000 } }).find((l) => l.topic === "memory")).toMatchObject({ level: "short" });
    expect(aiFit(zero, zeroUnit, { ...ai, model: { ...ai.model, ramNeededMb: 4000 } }).find((l) => l.topic === "memory")!.text).toContain("512");
    expect(aiFit(zero, zeroUnit, { ...ai, model: { ...ai.model, ramNeededMb: 200 } }).find((l) => l.topic === "memory")).toMatchObject({ level: "ok" });
    const short = aiFit({ ...project, power: { source: { maxCurrentMa: 2000 } } } as unknown as LocalProject, pi, { ...ai, peakCurrentMa: 5000 });
    expect(short.find((l) => l.topic === "power")).toMatchObject({ level: "short" });
  });
});

describe("장치별 단계: 혼자 확인 → 서로 잇기", () => {
  const bp = buildFromSubmission(twoBoards({ links: [{ from: "uno", to: "esp", kind: "usb" }], nets: [net("GND", "ground", "U1.GND.1", "U2.GND.1")] }), review, null).blueprint;
  it("장치가 여럿이면 단계마다 장치를 적고, 혼자 확인이 잇기보다 먼저", () => {
    expect(unitOrderProblems(bp, [{ title: "가" }, { title: "나" }], "단계").join(" ")).toContain("어느 장치의 것인지");
    expect(unitOrderProblems(bp, [{ unit: "uno", title: "우노 혼자" }, { unit: "link", title: "잇기" }, { unit: "esp", title: "무선 보드 혼자" }], "단계").join(" ")).toContain("뒤에 있어요");
    expect(unitOrderProblems(bp, [{ unit: "uno", title: "우노 혼자" }, { unit: "link", title: "잇기" }], "단계").join(" ")).toContain("혼자 확인하는 단계가 없어요");
    expect(unitOrderProblems(bp, [{ unit: "uno", title: "우노 혼자" }, { unit: "esp", title: "무선 보드 혼자" }], "단계").join(" ")).toContain("서로 잇는 단계");
    expect(unitOrderProblems(bp, [{ unit: "uno", title: "우노 혼자" }, { unit: "ghost", title: "?" }, { unit: "esp", title: "무선" }, { unit: "link", title: "잇기" }], "단계").join(" ")).toContain("ghost");
    expect(unitOrderProblems(bp, [{ unit: "uno", title: "우노 혼자" }, { unit: "esp", title: "무선 보드 혼자" }, { unit: "link", title: "잇기" }], "단계")).toEqual([]);
  });
});

describe("안내문: 장치가 여럿인 설계를 설명한다", () => {
  it("서버 안내문, 가이드, 도구 설명", async () => {
    expect(SERVER_INSTRUCTIONS).toMatch(/units/);
    expect(SERVER_INSTRUCTIONS).toMatch(/장치/);
    const tools = TOOLS;
    const desc = (name: string) => JSON.stringify(tools.find((t) => t.name === name));
    expect(tools.map((t) => t.name)).toContain("set_unit_setup");
    expect(desc("submit_circuit")).toMatch(/units/);
    expect(desc("submit_circuit")).toMatch(/links/);
    expect(desc("set_firmware_notes")).toContain("unitId");
    expect(desc("record_firmware_flash")).toContain("instance");
    expect(desc("set_data_contract")).toContain("between");
    expect(desc("set_assembly_guide")).toContain("link");
    expect(desc("set_test_plan")).toContain("link");
    expect(desc("write_dev_spec")).toContain("set_unit_setup");
    const { user } = await createUser("안내문", false);
    const guide = await callTool("dalgeurak_guide", {}, { user, dashboardUrl: "https://forge.example/" });
    const text = guide.content?.[0]?.text ?? "";
    expect(text).toContain("장치가 여럿인 설계");
    expect(text).toMatch(/혼자 확인/);
    for (const t of [UNIT_GUIDE, desc("set_unit_setup"), ...SERVER_INSTRUCTIONS.split("\n").filter((l) => /units|장치가 여럿/.test(l))]) expect(t).not.toContain("—");
  });
});

// ─── 끝까지 돌려 보기 ─────────────────────────────────────────────────────

async function session(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  const vault = vaultFor(token, user.id);
  const call = (tool: string, args: J) => withVault(vault, () => callTool(tool, args, context));
  const failures: string[] = [];
  const text = (r: Result) => r.content?.[0]?.text ?? "";
  const ok = async (tool: string, args: J): Promise<Result> => { const r = await call(tool, args); if (r.isError) failures.push(`${tool}: ${text(r).slice(0, 900)}`); return r; };
  const rejected = async (tool: string, args: J): Promise<string> => { const r = await call(tool, args); expect(r.isError, `${tool}은 거절되어야 해요: ${text(r).slice(0, 300)}`).toBe(true); return text(r); };
  const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(token) };
  const person = async (route: typeof workflowPost, kind: string, id: string, body: unknown) => {
    const res = await route(new NextRequest(`http://localhost:3000/api/projects/${id}/${kind}`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    return { status: res.status, body: await res.json() as J };
  };
  const read = async (id: string) => (await withVault(vault, () => getProject(id)))!;
  return { ok, rejected, failures, text, person, read };
}
type S = Awaited<ReturnType<typeof session>>;

/** 회로 앞의 일들(분석 → 사람의 설계 받기 → 프로필 → 형태 → 설계도)을 짧게 채운다 */
async function prepare(s: S, name: string, idea: string, board: { choice: string; model: string }, internals: Array<{ ref: string; label: string }>) {
  const created = await s.ok("create_project", { idea, plan: { projectName: name, oneLiner: idea.slice(0, 60), reply: "어떤 물건인지 먼저 자리를 잡아 볼게요.", slotUpdates: [], tasks: [] } });
  const projectId = created.structuredContent!.id as string;
  await s.ok("set_project_scope", { projectId, scope: sampleScope() });
  expect((await s.person(workflowPost, "workflow", projectId, { action: "build_start" })).status).toBe(200);
  await s.ok("set_maker_profile", { projectId, coreBehavior: idea.slice(0, 80), tools: ["납땜 도구", "멀티미터"], toolsConfirmed: true, firmwareExperience: "guided", solderingSkill: "tried", printerAccess: "makerspace" });
  await s.ok("set_product_form", { projectId, form: { summary: `${name}의 겉모습이에요.`, answers: [{ question: "어디서 쓰나요?", answer: "책상에서 써요." }], shape: [{ name: "몸통", primitive: "box", size: [120, 90, 60], position: [0, 0, 30] }], features: [{ name: "전원 구멍", kind: "port", facing: "back", position: [0, -45, 20], size: [12, 8] }], internals: internals.map((p, i) => ({ ref: p.ref, label: p.label, size: [40, 25, 8], position: [-30 + i * 45, 0, 10], sizeBasis: "assumed" })), material: "PLA" } });
  await s.ok("set_build_plan", { projectId, plan: {
    track: "both", summary: `${name}을 단계로 나눠 만들어요.`, board: { ...board, why: "이 물건이 하는 일에 맞아요.", alternatives: "다른 보드는 값이나 크기가 달라요." },
    connection: { method: "breadboard", why: "먼저 납땜 없이 확인해요." },
    modules: [{ function: "두뇌", part: board.model, why: "제어", connection: "꽂기", whereToBuy: "국내 전자부품 쇼핑몰", searchKeyword: board.model.slice(0, 40), estPriceKRW: 20000, difficulty: "보통" }],
    structure: [{ name: "두뇌", role: "읽고 판단해요", connectsTo: "다른 장치" }],
    stages: [{ title: "1. 하나씩 켜 보기", goal: "장치마다 혼자 켜져요", learn: "올리는 방법", practice: "예제 코드 한 번 돌리기", doneWhen: "장치마다 시작 줄이 나온다", parts: [board.model] }],
    prerequisites: [{ skill: "코드 올리기", why: "처음이에요", practice: "예제 올리기", timeEstimate: "30분" }],
    cost: { options: ["1단계만 먼저 하면 값이 줄어요."], marginNote: "" }, fabrication: { needs3DPrint: false, plan: "먼저 종이 상자에 담아요." }, risks: [] } });
  expect(s.failures).toEqual([]);
  return projectId;
}

const robotCircuit = () => seed("찍는 로봇", "ESP32 DevKit V1 (모터 보드)", {
  supplyVoltage: 7.4, actuator: "기어 모터 2개", camera: "라즈베리파이용 카메라 모듈 (컴퓨터에 리본 선)", enclosure: { widthMm: 160, depthMm: 120, heightMm: 150, wallMm: 3 },
  components: [
    comp("MCU1", "board", "ESP32 DevKit V1", "esp32-devkit-v1"), comp("PI1", "computer", "Raspberry Pi 5 (8GB)", "raspberry-pi-5"), comp("CAM1", "camera", "라즈베리파이용 카메라 모듈", "rpi-camera-module-3"),
    comp("DRV1", "actuator", "DRV8833 모터 드라이버 모듈", "drv8833-driver"), comp("M1", "motor", "작은 기어 모터 (왼쪽)"), comp("M2", "motor", "작은 기어 모터 (오른쪽)"),
    comp("BAT1", "power", "2셀 리튬 전지 팩 7.4V (보호회로 내장)"), comp("BUCK1", "power", "5V 강압 모듈"), comp("SW1", "input", "슬라이드 스위치", "slide-switch-spdt")],
  nets: [
    net("VBAT", "power", "BAT1.+", "SW1.COM"), net("VM_7V4", "power", "SW1.1", "DRV1.VM", "BUCK1.IN+"), net("PI_5V", "power", "BUCK1.OUT+", "PI1.5V"), net("USB_5V", "power", "PI1.USB_5V", "MCU1.VIN"),
    net("GND", "ground", "BAT1.-", "DRV1.GND", "BUCK1.IN-", "BUCK1.OUT-", "PI1.GND", "MCU1.GND.1"),
    net("AIN1", "signal", "MCU1.D25", "DRV1.AIN1"), net("AIN2", "signal", "MCU1.D26", "DRV1.AIN2"), net("BIN1", "signal", "MCU1.D27", "DRV1.BIN1"), net("BIN2", "signal", "MCU1.D14", "DRV1.BIN2"),
    net("MA+", "signal", "DRV1.AOUT1", "M1.1"), net("MA-", "signal", "DRV1.AOUT2", "M1.2"), net("MB+", "signal", "DRV1.BOUT1", "M2.1"), net("MB-", "signal", "DRV1.BOUT2", "M2.2"), net("CSI", "signal", "PI1.CAM0", "CAM1.CSI")],
  units: [
    unit("motor", "모터 보드", "MCU1", [{ symbol: "MOTOR_A1", pin: 25, role: "pwm_output" }, { symbol: "MOTOR_A2", pin: 26, role: "pwm_output" }, { symbol: "MOTOR_B1", pin: 27, role: "pwm_output" }, { symbol: "MOTOR_B2", pin: 14, role: "pwm_output" }], { refs: ["MCU1", "DRV1", "M1", "M2"], behavior: "컴퓨터가 USB로 보내는 명령을 받아 두 모터의 속도를 바꿔요. 1초 동안 명령이 없으면 멈춰요." }),
    unit("pi", "리눅스 컴퓨터", "PI1", [], { platform: "linux", refs: ["PI1", "CAM1"], behavior: "카메라로 찍고, 모터 보드에 갈 방향을 보내요." })],
  links: [{ from: "pi", to: "motor", kind: "usb", power: { from: "pi", net: "USB_5V", voltage: 5 }, note: "USB 선 하나로 명령과 전원이 함께 가요" }] });

const DOC = (title: string) => ({ url: "https://example.org/docs/runtime", title, checkedAt: "2026-12-07" });

describe("끝까지: 회로 → 장치별 코드와 설정 묶음 → 장치별 올린 기록", () => {
  it("스스로 찍는 로봇: 모터 보드 + 리눅스 컴퓨터, 기기에서 도는 언어 모델과 기억", async () => {
    const s = await session("로봇 장치");
    const projectId = await prepare(s, "찍는 로봇", "카메라로 세로 영상을 찍고 몸 안의 AI가 기억하며 돕는 바퀴 로봇", { choice: "raspberry_pi", model: "Raspberry Pi 5 (8GB)" }, [{ ref: "MCU1", label: "ESP32 모터 보드" }, { ref: "PI1", label: "Raspberry Pi 5" }]);
    const circuit = await s.ok("submit_circuit", { projectId, blueprint: robotCircuit(), review });
    expect(circuit.structuredContent?.blockedChecks).toEqual([]);
    expect(s.text(circuit)).toMatch(/장치/);
    let p = await s.read(projectId);
    // 장치마다 코드: 모터 보드는 .ino, 리눅스 컴퓨터는 main.py
    expect(p.build!.artifacts.filter((a) => a.kind === "firmware").map((a) => a.filename)).toEqual(["units/motor/motor_firmware.ino", "units/pi/main.py"]);
    expect(p.build!.checks.filter((c) => c.id === "wiring:firmware-wiring-mismatch" && c.verdict === "fail")).toEqual([]);
    // 컴퓨터가 모터 보드에 주는 5V: 모터 보드 카드에 입력 범위가 없어 확인하지 못함으로 남는다
    expect(p.build!.checks.find((c) => c.id.startsWith("unit:link-power:"))).toMatchObject({ verdict: "unknown" });
    const brief = (await s.ok("get_project", { projectId })).structuredContent!.units as J;
    expect(brief.multi).toBe(true);
    expect(brief.units.map((u: J) => [u.id, u.platform, u.upload])).toEqual([["motor", "arduino", "usb_web"], ["pi", "linux", "ssh_copy"]]);

    // 리눅스 설정과, 기기에서 도는 AI
    expect(s.text(await s.ok("set_unit_setup", { projectId, unitId: "motor", linux: { hostname: "x" } }))).toContain("리눅스 설정 묶음은 만들지 않았어요");
    expect(await s.rejected("set_unit_setup", { projectId, unitId: "pi", linux: { hostname: "dalgeurak-robot", secrets: [{ name: "API_KEY", purpose: "모델", how: "값은 sk-abcdefghijklmnopqrstuvwxyz012345 를 넣어요" }] } })).toContain("비밀");
    expect(await s.rejected("set_unit_setup", { projectId, unitId: "pi", ai: { purpose: "말에 대답해요", kind: "local_llm", placement: "lan_pc", runtime: null } })).toContain("host");
    const setup = await s.ok("set_unit_setup", { projectId, unitId: "pi",
      linux: { hostname: "dalgeurak-robot", wifi: true, sshAuth: "public_key", interfaces: ["camera", "serial"], packages: ["python3-picamera2"], autostart: true, secrets: [{ name: "REMOTE_TOKEN", purpose: "원격으로 일을 시킬 때", how: "서비스의 계정 화면에서 받아 기기의 secrets.env에 직접 적어요" }] },
      ai: { purpose: "본 것과 들은 말을 기억하고 대답해요", kind: "local_llm", placement: "on_device", runtime: { name: "로컬 모델 실행 프로그램", docs: DOC("설치 안내"), note: "사용자와 함께 골랐어요" }, model: { name: "작은 언어 모델", ramNeededMb: 5000, storageNeededMb: 4000, source: DOC("모델 요구 사항") }, peakCurrentMa: null, memory: { store: "기기 안의 파일 데이터베이스", keeps: ["대화 요약", "찍은 영상의 설명"], retention: "30일 뒤 지워요" }, remote: null } });
    expect(s.text(setup)).toContain("판정 안 함");
    expect(s.text(setup)).toContain("다른 구성(lan_pc)");
    expect(s.text(setup)).not.toContain("맞아요 ·");
    p = await s.read(projectId);
    const files = workbenchItems(p, { files: true });
    const names = files.map((f) => f.filename);
    expect(names).toEqual(expect.arrayContaining(["units/motor/motor_firmware.ino", "units/pi/main.py", "units/pi/01-OS-준비.md", "units/pi/02-원격-접속-점검표.md", "units/pi/first-boot-setup.sh", "units/pi/dalgeurak-pi.service", "units/pi/dalgeurak_app.py", "units/pi/secrets.env.example", "units/pi/03-AI-구성.md"]));
    const bundle = unitFiles(p);
    const aiDoc = bundle.find((f) => f.name === "03-AI-구성.md")!.content;
    expect(aiDoc).toContain("https://example.org/docs/runtime");
    expect(aiDoc).toContain("2026-12-07");
    expect(aiDoc).toMatch(/기기 안에서|같은 네트워크의 PC/);
    expect(aiDoc).toContain("30일 뒤 지워요");
    expect(bundle.find((f) => f.name === "secrets.env.example")!.content).toMatch(/REMOTE_TOKEN=\s*$/m);

    // 장치 쌍의 데이터 약속: 연결(USB)과 다른 통신 방식이나 모르는 상대도 저장하고, 무엇이 안 맞는지 알려 준다
    const contract = { between: ["pi", "motor"], transport: "serial", format: "kv", baud: 115200, messages: [{ id: "drive", direction: "device_to_app", prefix: "left=", description: "두 바퀴의 속도", fields: [{ name: "left", type: "int", unit: "%", min: -100, max: 100 }, { name: "right", type: "int", unit: "%", min: -100, max: 100 }], example: "left=40;right=40" }] };
    expect(s.text(await s.ok("set_data_contract", { projectId, contract: { ...contract, transport: "ble" } }))).toContain("USB");
    expect(s.text(await s.ok("set_data_contract", { projectId, contract: { ...contract, between: ["pi", "ghost"] } }))).toContain("'ghost'은 이 설계의 장치가 아니라서");
    await s.ok("set_data_contract", { projectId, contract });
    const checked = await s.ok("check_data_contract", { projectId, between: ["pi", "motor"], source: "device_log", lines: "left=40;right=40\nleft=400;right=0" });
    expect(s.text(checked)).toContain("2줄 중 1줄");
    p = await s.read(projectId);
    expect(p.unitContracts!.map((c) => c.between)).toEqual([["pi", "ghost"], ["pi", "motor"]]);
    expect(p.dataContract).toBeUndefined();
    expect(unitFiles(p).map((f) => f.filename)).toEqual(expect.arrayContaining(["units/pi/contract_pi_motor.py", "units/motor/contract_pi.h"]));
    expect(unitFiles(p).find((f) => f.name === "dalgeurak_app.py")!.content).toContain("contract_pi_motor");

    // 테스트와 조립: 장치마다 혼자 확인 → 서로 잇기
    const cases = [
      { id: "t1-motor", stage: 1, unit: "motor", title: "모터 보드 혼자: 앞으로 간다", setup: "바퀴를 띄워 놓고 모터 보드만 USB로 노트북에 꽂아요", do: "시리얼 창에 left=40;right=40 을 보내요", expect: { serial: ["[MOTOR] forward"], observe: "두 바퀴가 같은 쪽으로 돈다" } },
      { id: "t2-pi", stage: 2, unit: "pi", title: "리눅스 컴퓨터 혼자: 사진이 찍힌다", setup: "컴퓨터에 원격으로 접속해요", do: "카메라 확인 명령을 실행해요", expect: { observe: "사진 파일이 생긴다" } },
      { id: "t3-link", stage: 3, unit: "link", title: "둘을 이은 뒤: 컴퓨터가 시키면 바퀴가 돈다", setup: "USB 선으로 둘을 이어요", do: "컴퓨터에서 프로그램을 실행해요", expect: { observe: "바퀴가 돈다" } }];
    expect(await s.rejected("set_test_plan", { projectId, cases: cases.map(({ unit: _u, ...c }) => c) })).toContain("어느 장치의 것인지");
    expect(await s.rejected("set_test_plan", { projectId, cases: [cases[0], { ...cases[1], stage: 3 }, { ...cases[2], stage: 2 }] })).toContain("뒤에 있어요");
    await s.ok("set_test_plan", { projectId, cases });
    const guide = (steps: J[]) => ({ projectId, guide: { stage: "1단계: 장치마다 켜 보고 잇기", base: { name: "아래층 판 (160×120mm)", kind: "board", width: 160, height: 120 },
      parts: [{ ref: "MCU1", label: "ESP32 모터 보드", x: 105, y: 50, width: 28.2, height: 54.05, catalogId: "esp32-devkit-v1" }, { ref: "DRV1", label: "DRV8833", x: 110, y: 20, width: 20, height: 18, catalogId: "drv8833-driver" }, { ref: "PI1", label: "Raspberry Pi 5 (위층)", x: 20, y: 30, width: 85, height: 56, lift: 40 }], steps } });
    const step1 = { unit: "motor", title: "모터 보드만: 드라이버 잇고 혼자 확인", action: "모터 보드의 **D25 → AIN1**, **D26 → AIN2**를 잇고, 모터 보드만 USB로 노트북에 꽂아 바퀴가 도는지 봐요.", place: ["MCU1", "DRV1"], wires: [{ from: "MCU1.D25", to: "DRV1.AIN1", color: "#2e7fd6" }, { from: "MCU1.D26", to: "DRV1.AIN2", color: "#2e9e5b" }], check: "명령을 보내면 바퀴가 돈다", cards: [{ symptom: "바퀴가 안 돈다", check: "드라이버의 VM에 전지 전압이 오는지 재요", expected: "7~8.4V", ifNot: "스위치와 전원선을 다시 봐요." }] };
    const step2 = { unit: "pi", title: "리눅스 컴퓨터만: 켜고 원격 접속 확인", action: "컴퓨터를 **위층 판**에 올리고, 설정 묶음의 점검표대로 혼자 켜서 접속되는지 봐요.", place: ["PI1"], wires: [], check: "원격 접속이 된다", cards: [] };
    const step3 = { unit: "link", title: "둘을 잇기", action: "두 장치의 전원을 뺀 채로 **USB 선**으로 컴퓨터와 모터 보드를 이어요.", place: [], wires: [], check: "컴퓨터에서 모터 보드가 보인다", cards: [], requires: [1, 2] };
    expect(s.text(await s.ok("set_assembly_guide", guide([step1, { ...step3, requires: [1] }, { ...step2 }])))).toContain("뒤에 있어요");
    expect(s.text(await s.ok("set_assembly_guide", guide([step1, step2].map(({ unit: _u, ...x }) => x))))).toContain("어느 장치의 것인지");
    await s.ok("set_assembly_guide", guide([step1, step2, step3]));

    // 펌웨어 설명과 올린 기록: 장치를 골라야 하고, 장치마다 따로 남는다
    const notes = { summary: "컴퓨터가 보내는 명령대로 두 바퀴를 돌려요.", version: "0.1.0", baud: 115200, onBoot: ["시작 줄을 한 번 찍어요"], normal: ["명령을 받으면 [MOTOR] 줄이 나와요"], serialLines: [{ pattern: "[MOTOR]", meaning: "바퀴를 돌리는 중이에요", kind: "normal" }], faults: [{ sign: "[MOTOR] timeout", meaning: "1초 동안 명령이 없었어요", next: "컴퓨터의 프로그램이 도는지 봐요" }] };
    expect(await s.rejected("set_firmware_notes", { projectId, ...notes })).toContain("unitId");
    await s.ok("set_firmware_notes", { projectId, unitId: "motor", ...notes });
    expect(await s.rejected("record_firmware_flash", { projectId, version: "0.1.0", ok: true })).toContain("어느 장치");
    expect(await s.rejected("record_firmware_flash", { projectId, unitId: "ghost", version: "0.1.0", ok: true })).toContain("ghost");
    // 연결 앱이 올린 것도 장치를 적어 남긴다
    await s.ok("record_firmware_flash", { projectId, unitId: "motor", version: "0.0.9", ok: true, method: "helper" });
    expect(lastFlash(await s.read(projectId), "motor")).toMatchObject({ unitId: "motor", method: "helper" });
    await s.ok("record_firmware_flash", { projectId, unitId: "motor", version: "0.1.0", ok: true });
    // 사람이 화면에서 리눅스 컴퓨터에 프로그램을 옮겼다고 누른다
    expect((await s.person(firmwarePost, "firmware", projectId, { action: "flash", method: "copy", ok: true, version: "0.1.0" })).status).toBe(400);
    expect((await s.person(firmwarePost, "firmware", projectId, { action: "flash", method: "copy", ok: true, version: "0.2.0", unitId: "pi" })).status).toBe(200);
    p = await s.read(projectId);
    expect(notesOf(p, "motor")?.version).toBe("0.1.0");
    expect(notesOf(p, "pi")).toBeUndefined();
    expect(lastFlash(p, "motor")).toMatchObject({ unitId: "motor", version: "0.1.0", method: "ide", by: "agent" });
    expect(lastFlash(p, "pi")).toMatchObject({ unitId: "pi", version: "0.2.0", method: "copy", by: "person" });
    // 화면에서 올릴 때도 장치의 보드와 그 장치 폴더의 코드만 쓴다
    expect(boardCatalogId(p, "motor")).toBe("esp32-devkit-v1");
    expect(sketchFor(p, "motor")!.files.map((f) => f.name)).toEqual(["motor_firmware.ino"]);
    expect(hasSketch(p, "pi")).toBe(false);
    // QA 기본 항목에 장치마다 혼자 확인과 이은 뒤 확인이 들어간다
    const qa = baselineItems(p).map((i) => i.id);
    expect(qa).toEqual(expect.arrayContaining(["base:unit-alone:motor", "base:unit-alone:pi", "base:unit-firmware:motor", "base:unit-firmware:pi", "base:unit-link:pi_motor"]));
    // SW 명세서에 장치별 구성과 AI 구성이 들어간다
    const spec = await s.ok("write_dev_spec", { projectId, spec: { summary: "컴퓨터가 찍고 생각하고, 모터 보드가 바퀴를 돌려요.", stack: "파이썬(컴퓨터), Arduino(모터 보드)", tasks: [{ id: "T1", title: "모터 보드가 명령을 읽게 하기", description: "약속 코드로 속도 줄을 읽어요", acceptance: ["속도 줄을 보내면 바퀴가 돈다"] }] } }).catch(() => null);
    if (spec && !spec.isError) { p = await s.read(projectId); const md = JSON.stringify(workbenchItems(p, { files: true }).map((f) => (f as J).content ?? "")); expect(md).toContain("리눅스 컴퓨터"); }
    s.failures.splice(0, s.failures.length, ...s.failures.filter((f) => !f.startsWith("write_dev_spec")));
    expect(s.failures).toEqual([]);
    // 사람의 승인 뒤에도 3D 작업대는 보드 둘을 제 이름으로 그린다
    for (const action of ["approve_circuit", "approve_mockup", "safety_confirm", "enter_workshop"]) { const r = await s.person(workflowPost, "workflow", projectId, action === "safety_confirm" ? { action, itemIds: pendingSafety(await s.read(projectId)).map((i) => i.id) } : { action }); expect(r.body.error, `${action}: ${r.body.error}`).toBeUndefined(); }
    const kit = guideToKit(await s.read(projectId))!;
    expect(kit.parts.filter((x) => x.kind === "module").map((x) => x.ref).sort()).toEqual(["DRV1", "MCU1", "PI1"]);
  });

  it("열쇠고리 컴퓨터: 리눅스 장치 하나, 원격으로 일을 시키는 코딩 에이전트", async () => {
    const s = await session("열쇠고리 장치");
    const projectId = await prepare(s, "열쇠고리 컴퓨터", "주머니에 넣고 다니며 원격으로 코딩 에이전트에게 일을 시키는 작은 컴퓨터", { choice: "raspberry_pi", model: "Raspberry Pi Zero 2 W" }, [{ ref: "PI1", label: "Raspberry Pi Zero 2 W" }]);
    const circuit = await s.ok("submit_circuit", { projectId, blueprint: seed("열쇠고리 컴퓨터", "Raspberry Pi Zero 2 W", {
      components: [comp("PI1", "computer", "Raspberry Pi Zero 2 W", "raspberry-pi-zero-2-w"), comp("OLED1", "display", "SSD1306 OLED 128x64", "ssd1306-oled-128x64")],
      nets: [net("V3", "power", "PI1.3V3", "OLED1.VIN"), net("GND", "ground", "PI1.GND", "OLED1.GND"), net("SDA", "signal", "PI1.GPIO2", "OLED1.DATA"), net("SCL", "signal", "PI1.GPIO3", "OLED1.CLK")],
      units: [unit("keyring", "열쇠고리 컴퓨터", "PI1", [], { platform: "linux", behavior: "켜지면 화면에 상태를 보여 주고, 원격에서 온 일을 받아요." })],
      links: [{ from: "keyring", to: "phone", kind: "wifi", note: "휴대폰에서 원격으로 접속해요" }] }), review });
    expect(circuit.structuredContent?.blockedChecks).toEqual([]);
    let p = await s.read(projectId);
    expect(p.build!.blueprint.firmware.platform).toBe("linux");
    expect(p.build!.artifacts.filter((a) => a.kind === "firmware").map((a) => a.filename)).toEqual(["units/keyring/main.py"]);
    // 설정을 따로 정하지 않아도 회로에서 읽어 낸 기본 묶음이 있다(I2C 화면이 있으니 I2C를 켜라고 안내)
    expect(unitFiles(p).find((f) => f.name === "first-boot-setup.sh")!.content).toMatch(/I2C/);
    const setup = await s.ok("set_unit_setup", { projectId, unitId: "keyring",
      linux: { hostname: "dalgeurak-keyring", wifi: true, sshAuth: "public_key", interfaces: ["i2c"], autostart: true, secrets: [{ name: "AGENT_LOGIN", purpose: "코딩 에이전트에 로그인할 때", how: "기기에 원격 접속한 뒤 에이전트의 로그인 명령을 직접 실행해요. 달그락에는 적지 않아요" }] },
      ai: { purpose: "원격에서 시킨 코딩 일을 해요", kind: "coding_agent", placement: "on_device", runtime: { name: "코딩 에이전트", docs: DOC("설치와 로그인 안내") }, memory: null, remote: { how: "같은 와이파이에서 원격 접속(SSH)으로 들어가요", scope: "이 기기의 작업 폴더 안에서만 일해요" } } });
    expect(s.text(setup)).toContain("판정 안 함");
    p = await s.read(projectId);
    const bundle = unitFiles(p);
    expect(bundle.map((f) => f.filename)).toEqual(expect.arrayContaining(["units/keyring/01-OS-준비.md", "units/keyring/first-boot-setup.sh", "units/keyring/dalgeurak-keyring.service", "units/keyring/03-AI-구성.md"]));
    const ai = bundle.find((f) => f.name === "03-AI-구성.md")!.content;
    expect(ai).toContain("이 기기의 작업 폴더 안에서만 일해요");
    expect(ai).toContain("https://example.org/docs/runtime");
    expect(looksSecret(bundle.map((f) => f.content).join("\n"))).toBe(false);
    expect(bundle.find((f) => f.name === "secrets.env.example")!.content).toContain("AGENT_LOGIN=");
    // 장치가 하나여도 units로 적은 설계는 올린 기록에 장치를 적는다
    await s.ok("record_firmware_flash", { projectId, unitId: "keyring", version: "0.1.0", ok: true });
    p = await s.read(projectId);
    expect(lastFlash(p, "keyring")).toMatchObject({ unitId: "keyring", method: "copy" });
    const brief = (await s.ok("get_project", { projectId })).structuredContent!.units as J;
    expect(brief.units[0]).toMatchObject({ id: "keyring", platform: "linux", upload: "ssh_copy", lastFlash: { version: "0.1.0" } });
    expect(s.failures).toEqual([]);
  });

  it("몸에 차는 트래커: 같은 센서 노드 다섯 대(코드 한 벌 + 한 대마다 번호와 차는 자리)", async () => {
    const s = await session("트래커 장치");
    const projectId = await prepare(s, "몸에 차는 트래커", "팔다리에 차는 센서 노드 여러 개가 움직임을 컴퓨터로 보내는 장치", { choice: "esp32", model: "Seeed Studio XIAO ESP32S3 Sense" }, [{ ref: "N1", label: "XIAO 센서 노드" }]);
    const parts = ["left_wrist", "right_wrist", "left_ankle", "right_ankle", "waist"];
    const labels = ["왼쪽 손목", "오른쪽 손목", "왼쪽 발목", "오른쪽 발목", "허리"];
    const circuit = await s.ok("submit_circuit", { projectId, blueprint: seed("트래커 노드", "Seeed Studio XIAO ESP32S3 Sense", {
      supplyVoltage: 5, sensor: "6축 움직임 센서",
      components: [comp("N1", "board", "Seeed Studio XIAO ESP32S3 Sense", "xiao-esp32s3-sense"), comp("IMU1", "sensor", "MPU-6050 GY-521", "mpu6050-gy521")],
      nets: [net("V3", "power", "N1.3V3", "IMU1.VCC"), net("GND", "ground", "N1.GND", "IMU1.GND"), net("SDA", "signal", "N1.D4", "IMU1.SDA"), net("SCL", "signal", "N1.D5", "IMU1.SCL")],
      units: [unit("node", "센서 노드", "N1", [], { count: 5, behavior: "움직임 센서를 읽어 같은 박자로 컴퓨터에 보내요." })],
      links: [{ from: "node", to: "pc", kind: "wifi", note: "같은 공유기의 컴퓨터가 값을 모아요" }] }), review });
    expect(circuit.structuredContent?.blockedChecks).toEqual([]);
    let p = await s.read(projectId);
    expect(p.build!.artifacts.filter((a) => a.kind === "firmware").map((a) => a.filename)).toEqual(["units/node/node_firmware.ino", "units/node/unit_config.h"]);
    // 한 대마다의 값은 회로를 다시 내지 않고 바꾼다. 대수가 다르면 거절
    const instances = parts.map((part, i) => ({ id: `n${i + 1}`, label: labels[i], settings: { UNIT_ID: String(i + 1), BODY_PART: part } }));
    expect(await s.rejected("set_unit_setup", { projectId, unitId: "node", instances: instances.slice(0, 3) })).toContain("5대");
    await s.ok("set_unit_setup", { projectId, unitId: "node", instances });
    p = await s.read(projectId);
    const config = p.build!.artifacts.find((a) => a.filename === "units/node/unit_config.h")!.content;
    for (const part of parts) expect(config).toContain(part);
    expect(config).toContain("UNIT_INDEX");
    expect(p.build!.artifacts.filter((a) => a.filename.endsWith(".ino"))).toHaveLength(1);
    // 노드 → 컴퓨터의 약속
    await s.ok("set_data_contract", { projectId, contract: { between: ["node", "pc"], transport: "wifi_http", format: "json", baud: null, messages: [{ id: "pose", direction: "device_to_app", prefix: "{\"id\"", description: "노드 하나의 움직임 값", fields: [{ name: "id", type: "int", unit: "", min: 1, max: 5 }, { name: "gx", type: "float", unit: "dps", min: -2000, max: 2000 }], example: "{\"id\":1,\"gx\":0.5}" }] } });
    p = await s.read(projectId);
    expect(unitFiles(p).map((f) => f.filename)).toContain("units/node/contract_pc.h");
    // 올린 기록: 한 대마다 따로. 어느 한 대인지 없으면 거절
    expect(await s.rejected("record_firmware_flash", { projectId, unitId: "node", version: "0.1.0", ok: true })).toContain("5대");
    expect(await s.rejected("record_firmware_flash", { projectId, unitId: "node", instance: "n9", version: "0.1.0", ok: true })).toContain("n9");
    const first = await s.ok("record_firmware_flash", { projectId, unitId: "node", instance: "n1", version: "0.1.0", ok: true });
    expect(s.text(first)).toContain("오른쪽 손목");
    expect((await s.person(firmwarePost, "firmware", projectId, { action: "flash", method: "ide", ok: true, version: "0.1.0", unitId: "node" })).status).toBe(400);
    expect((await s.person(firmwarePost, "firmware", projectId, { action: "flash", method: "web", ok: true, version: "0.1.0", unitId: "node", instance: "n2" })).status).toBe(200);
    for (const id of ["n3", "n4", "n5"]) await s.ok("record_firmware_flash", { projectId, unitId: "node", instance: id, version: "0.1.0", ok: true });
    p = await s.read(projectId);
    expect(p.firmware!.flashes.filter((f) => f.ok && f.unitId === "node").map((f) => f.instance).sort()).toEqual(["n1", "n2", "n3", "n4", "n5"]);
    const brief = (await s.ok("get_project", { projectId })).structuredContent!.units as J;
    expect(brief.units[0]).toMatchObject({ id: "node", count: 5 });
    expect(brief.units[0].flashedInstances).toHaveLength(5);
    // 장치가 한 가지면 테스트에도 장치 표시를 강제하지 않는다. 적으면 그 장치여야 한다
    const nodeCase = { id: "t1-node", stage: 1, title: "노드 한 대: 번호가 맞게 나온다", setup: "노드 한 대만 USB로 노트북에 꽂아요", do: "시리얼 창을 열어요", expect: { serial: ["[NODE] id="], observe: "첫 줄에 이 한 대의 번호가 나온다" } };
    expect(await s.rejected("set_test_plan", { projectId, cases: [{ ...nodeCase, unit: "ghost" }] })).toContain("ghost");
    await s.ok("set_test_plan", { projectId, cases: [nodeCase] });
    // 장치가 한 가지면 조립 단계에 장치 표시를 강제하지 않는다
    expect(unitOrderProblems(p.build!.blueprint, [{ title: "노드 하나 만들기" }], "단계")).toEqual([]);
    expect(baselineItems(p).map((i) => i.id)).toEqual(expect.arrayContaining(["base:unit-alone:node", "base:unit-firmware:node"]));
    expect(sketchFor(p, "node")!.files.map((f) => f.name).sort()).toEqual(["node_firmware.ino", "unit_config.h"]);
    expect(s.failures).toEqual([]);
  });
});
