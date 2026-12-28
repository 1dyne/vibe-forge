import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import type { AddressInfo } from "node:net";
import { createWorker } from "../services/compile-worker/src/server";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, TOOLS } from "../apps/web/lib/mcp-tools";
import { GET as codeGet } from "../apps/web/app/api/code/[projectId]/route";
import { GET as compileGet, POST as compilePost } from "../apps/web/app/api/code/[projectId]/compile/route";
import { POST as flashPost } from "../apps/web/app/api/helper/compile/route";
import { GET as zipGet } from "../apps/web/app/api/code/[projectId]/zip/route";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { resetCompileCounters } from "../apps/web/lib/code-space/compile";
import { setCompileRunner, type RunRequest, type RunResult } from "../apps/web/lib/code-space/compiler";
import { compileRunning, resetCompileRelay } from "../apps/web/lib/firmware-flash";
import { resetHelperRelay } from "../apps/web/lib/helper-relay";
import { getProject, mutateProject } from "../apps/web/lib/local-project-store";
import { resetRateLimits } from "../apps/web/lib/rate-limit";
import { userSessionValue } from "../apps/web/lib/session";
import { GUIDE_SECTION } from "../apps/web/lib/tools/code-tools";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { workflowFor } from "../apps/web/lib/workflow";
import { toolList } from "../apps/web/lib/web-ai/prompt";
import { sampleScope } from "./build-gate";
import { personWithCircuit } from "./code-kit";

// 코드 작업 공간과 "보드가 여러 개인 설계(units)"를 잇는다.
// 로봇(모터 보드 + 라즈베리 파이)과 트래커(같은 노드 5대 = 장치 하나, 코드 폴더 하나)로
// 시작 파일 → 설계 변경 → 핀 어긋남 막음 → 장치를 골라 컴파일까지 돌려 본다. 컴파일러는 가짜 자리다(유료 호출 없음).

const ORIGIN = "https://forge.example";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-code-units-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", "test-secret-for-code-units-0123456789abcdef");
  vi.stubEnv("APP_BASE_URL", ORIGIN);
});
afterAll(async () => { setCompileRunner(null); vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });
beforeEach(() => { resetRateLimits(); resetHelperRelay(); resetCompileRelay(); resetCompileCounters(); });
afterEach(() => setCompileRunner(null));

type J = Record<string, any>;
type Result = Awaited<ReturnType<typeof callTool>>;
const text = (r: Result) => r.content?.[0]?.text ?? "";

function fakeCompiler(seen: RunRequest[] = []) {
  setCompileRunner(async (request): Promise<RunResult> => {
    seen.push(request);
    const name = `${request.sketchName}.ino`;
    return { ok: true, log: "Sketch uses 301234 bytes (9%)", isolation: "test", files: [{ name: `${name}.bootloader.bin`, data: new Uint8Array(1500).fill(1) }, { name: `${name}.partitions.bin`, data: new Uint8Array(300).fill(2) }, { name: "boot_app0.bin", data: new Uint8Array(200).fill(4) }, { name: `${name}.bin`, data: new Uint8Array(30_000).fill(3) }] };
  });
  return seen;
}

const comp = (ref: string, type: string, valueOrModel: string, catalogId?: string) => ({ ref, type, valueOrModel, reason: "이 설계에 필요해요", connection: "socket", ...(catalogId ? { catalogId } : {}) });
const net = (name: string, kind: "power" | "ground" | "signal", ...members: string[]) => ({ name, kind, members });
const review = { summary: "첫 설계예요. 실물로 확인한 값은 아직 없어요.", hwVerdict: "unknown", hwFinding: "부품 카드가 없는 부품은 검사하지 못했어요.", measurement: "전원을 넣고 멀티미터 DC 20V로 보드의 3V3와 GND 사이를 재면 3.2~3.4V가 나와야 해요.", swVerdict: "unknown", swFinding: "만들어진 코드는 뼈대예요.", firmwareRun: "뼈대 코드를 올리고 시리얼 창에 줄이 찍히는지 봐요." };
const seed = (title: string, board: string, over: J = {}) => ({ title, board, supplyVoltage: 5, sensor: "없음", actuator: "없음", camera: "없음", enclosure: { widthMm: 120, depthMm: 90, heightMm: 60, wallMm: 2 }, behavior: "맡은 일을 해요", pinAssignments: [] as J[], loopSteps: ["읽기"], assumptions: ["실물로 확인한 값은 아직 없어요"], humanChecks: ["전원을 넣기 전에 배선을 다시 봐요"], ...over });
const unit = (id: string, name: string, boardRef: string, pins: J[] = [], extra: J = {}) => ({ id, name, role: `${name}가 맡은 일`, boardRef, behavior: `${name}가 맡은 일을 해요`, pinAssignments: pins, loopSteps: ["읽기", "보내기"], ...extra });

/** 로봇: ESP32 모터 보드 + 라즈베리 파이. a1은 모터 보드의 첫 모터 핀(회로를 바꿔 다시 낼 때 쓴다) */
const robotCircuit = (a1 = 25) => seed("찍는 로봇", "ESP32 DevKit V1 (모터 보드)", {
  supplyVoltage: 7.4, actuator: "기어 모터 2개", camera: "라즈베리파이용 카메라 모듈 (컴퓨터에 리본 선)", enclosure: { widthMm: 160, depthMm: 120, heightMm: 150, wallMm: 3 },
  components: [
    comp("MCU1", "board", "ESP32 DevKit V1", "esp32-devkit-v1"), comp("PI1", "computer", "Raspberry Pi 5 (8GB)", "raspberry-pi-5"), comp("CAM1", "camera", "라즈베리파이용 카메라 모듈", "rpi-camera-module-3"),
    comp("DRV1", "actuator", "DRV8833 모터 드라이버 모듈", "drv8833-driver"), comp("M1", "motor", "작은 기어 모터 (왼쪽)"), comp("M2", "motor", "작은 기어 모터 (오른쪽)"),
    comp("BAT1", "power", "2셀 리튬 전지 팩 7.4V (보호회로 내장)"), comp("BUCK1", "power", "5V 강압 모듈"), comp("SW1", "input", "슬라이드 스위치", "slide-switch-spdt")],
  nets: [
    net("VBAT", "power", "BAT1.+", "SW1.COM"), net("VM_7V4", "power", "SW1.1", "DRV1.VM", "BUCK1.IN+"), net("PI_5V", "power", "BUCK1.OUT+", "PI1.5V"), net("USB_5V", "power", "PI1.USB_5V", "MCU1.VIN"),
    net("GND", "ground", "BAT1.-", "DRV1.GND", "BUCK1.IN-", "BUCK1.OUT-", "PI1.GND", "MCU1.GND.1"),
    net("AIN1", "signal", `MCU1.D${a1}`, "DRV1.AIN1"), net("AIN2", "signal", "MCU1.D26", "DRV1.AIN2"), net("BIN1", "signal", "MCU1.D27", "DRV1.BIN1"), net("BIN2", "signal", "MCU1.D14", "DRV1.BIN2"),
    net("MA+", "signal", "DRV1.AOUT1", "M1.1"), net("MA-", "signal", "DRV1.AOUT2", "M1.2"), net("MB+", "signal", "DRV1.BOUT1", "M2.1"), net("MB-", "signal", "DRV1.BOUT2", "M2.2"), net("CSI", "signal", "PI1.CAM0", "CAM1.CSI")],
  units: [
    unit("motor", "모터 보드", "MCU1", [{ symbol: "MOTOR_A1", pin: a1, role: "pwm_output" }, { symbol: "MOTOR_A2", pin: 26, role: "pwm_output" }, { symbol: "MOTOR_B1", pin: 27, role: "pwm_output" }, { symbol: "MOTOR_B2", pin: 14, role: "pwm_output" }], { refs: ["MCU1", "DRV1", "M1", "M2"], behavior: "컴퓨터가 USB로 보내는 명령을 받아 두 모터의 속도를 바꿔요. 1초 동안 명령이 없으면 멈춰요." }),
    unit("pi", "리눅스 컴퓨터", "PI1", [], { platform: "linux", refs: ["PI1", "CAM1"], behavior: "카메라로 찍고, 모터 보드에 갈 방향을 보내요." })],
  links: [{ from: "pi", to: "motor", kind: "usb", power: { from: "pi", net: "USB_5V", voltage: 5 }, note: "USB 선 하나로 명령과 전원이 함께 가요" }] });

/** 트래커: 같은 센서 노드 다섯 대. 장치는 하나(count 5)다 */
const trackerCircuit = () => seed("트래커 노드", "Seeed Studio XIAO ESP32S3 Sense", {
  supplyVoltage: 5, sensor: "6축 움직임 센서",
  components: [comp("N1", "board", "Seeed Studio XIAO ESP32S3 Sense", "xiao-esp32s3-sense"), comp("IMU1", "sensor", "MPU-6050 GY-521", "mpu6050-gy521")],
  nets: [net("V3", "power", "N1.3V3", "IMU1.VCC"), net("GND", "ground", "N1.GND", "IMU1.GND"), net("SDA", "signal", "N1.D4", "IMU1.SDA"), net("SCL", "signal", "N1.D5", "IMU1.SCL"), net("INT", "signal", "N1.D2", "IMU1.INT")],
  units: [unit("node", "센서 노드", "N1", [{ symbol: "IMU_INT", pin: 3, role: "digital_input" }], { count: 5, behavior: "움직임 센서를 읽어 같은 박자로 컴퓨터에 보내요." })],
  links: [{ from: "node", to: "pc", kind: "wifi", note: "같은 공유기의 컴퓨터가 값을 모아요" }] });

async function session(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: `${ORIGIN}/` };
  const vault = vaultFor(token, user.id);
  const inVault = <T>(work: () => Promise<T>) => withVault(vault, work);
  const call = (tool: string, args: J) => inVault(() => callTool(tool, args, context));
  const ok = async (tool: string, args: J): Promise<Result> => { const r = await call(tool, args); expect(r.isError, `${tool}: ${text(r).slice(0, 900)}`).toBeFalsy(); return r; };
  const headers = { "content-type": "application/json", origin: ORIGIN, cookie: `dalgeurak_session=${userSessionValue(token)}` };
  const req = (url: string, body?: unknown) => new NextRequest(`${ORIGIN}${url}`, body === undefined ? { headers } : { method: "POST", headers, body: JSON.stringify(body) });
  return { ok, call, inVault, req, read: async (id: string) => (await inVault(() => getProject(id)))! };
}
type S = Awaited<ReturnType<typeof session>>;

/** 회로 앞의 일들(분석 → 사람의 설계 받기 → 프로필 → 형태 → 설계도)을 짧게 채우고 회로를 낸다 */
async function projectWith(s: S, name: string, board: { choice: string; model: string }, blueprint: J) {
  const idea = `${name}을 만들어요. 장치마다 코드를 따로 써요.`;
  const created = await s.ok("create_project", { idea, plan: { projectName: name, oneLiner: idea.slice(0, 60), reply: "어떤 물건인지 먼저 자리를 잡아 볼게요.", slotUpdates: [], tasks: [] } });
  const projectId = created.structuredContent!.id as string;
  await s.ok("set_project_scope", { projectId, scope: sampleScope() });
  const started = await workflowPost(s.req(`/api/projects/${projectId}/workflow`, { action: "build_start" }), { params: Promise.resolve({ id: projectId }) });
  expect(started.status).toBe(200);
  await s.ok("set_maker_profile", { projectId, coreBehavior: idea.slice(0, 80), tools: ["납땜 도구", "멀티미터"], toolsConfirmed: true, firmwareExperience: "guided", solderingSkill: "tried", printerAccess: "makerspace" });
  await s.ok("set_product_form", { projectId, form: { summary: `${name}의 겉모습이에요.`, answers: [{ question: "어디서 쓰나요?", answer: "책상에서 써요." }], shape: [{ name: "몸통", primitive: "box", size: [120, 90, 60], position: [0, 0, 30] }], features: [{ name: "전원 구멍", kind: "port", facing: "back", position: [0, -45, 20], size: [12, 8] }], internals: [{ ref: blueprint.components[0].ref, label: "보드", size: [40, 25, 8], position: [-30, 0, 10], sizeBasis: "assumed" }], material: "PLA" } });
  await s.ok("set_build_plan", { projectId, plan: {
    track: "both", summary: `${name}을 단계로 나눠 만들어요.`, board: { ...board, why: "이 물건이 하는 일에 맞아요.", alternatives: "다른 보드는 값이나 크기가 달라요." },
    connection: { method: "breadboard", why: "먼저 납땜 없이 확인해요." },
    modules: [{ function: "두뇌", part: board.model, why: "제어", connection: "꽂기", whereToBuy: "국내 전자부품 쇼핑몰", searchKeyword: board.model.slice(0, 40), estPriceKRW: 20000, difficulty: "보통" }],
    structure: [{ name: "두뇌", role: "읽고 판단해요", connectsTo: "다른 장치" }],
    stages: [{ title: "1. 하나씩 켜 보기", goal: "장치마다 혼자 켜져요", learn: "올리는 방법", practice: "예제 코드 한 번 돌리기", doneWhen: "장치마다 시작 줄이 나온다", parts: [board.model] }],
    prerequisites: [{ skill: "코드 올리기", why: "처음이에요", practice: "예제 올리기", timeEstimate: "30분" }],
    cost: { options: ["1단계만 먼저 하면 값이 줄어요."], marginNote: "" }, fabrication: { needs3DPrint: false, plan: "먼저 종이 상자에 담아요." }, risks: [] } });
  await s.ok("submit_circuit", { projectId, blueprint, review });
  const tool = (name: string, args: J = {}) => s.call(name, { projectId, ...args });
  const approve = () => s.inVault(() => mutateProject(projectId, (p) => { p.workflow = { ...workflowFor(p), circuitApprovedAt: new Date().toISOString() }; }));
  const code = async () => (await s.ok("get_project", { projectId })).structuredContent!.code as J;
  const ctx = { params: Promise.resolve({ projectId }) };
  return { projectId, tool, approve, code, ctx };
}

const robot = async (name: string) => { const s = await session(name); return { s, ...(await projectWith(s, "찍는 로봇", { choice: "raspberry_pi", model: "Raspberry Pi 5 (8GB)" }, robotCircuit())) }; };
const tracker = async (name: string) => { const s = await session(name); return { s, ...(await projectWith(s, "몸에 차는 트래커", { choice: "esp32", model: "Seeed Studio XIAO ESP32S3 Sense" }, trackerCircuit())) }; };
const paths = (list: Result) => (list.structuredContent!.files as Array<{ path: string }>).map((f) => f.path);
const CONTRACT = { between: ["pi", "motor"], transport: "serial", format: "kv", baud: 115200, messages: [{ id: "drive", direction: "device_to_app", prefix: "left=", description: "두 바퀴의 속도", fields: [{ name: "left", type: "int", unit: "%", min: -100, max: 100 }, { name: "right", type: "int", unit: "%", min: -100, max: 100 }], example: "left=40;right=40" }] };

describe("스펙 1 · 장치마다 폴더와, 제 보드 기준의 시작 파일·핀 파일", () => {
  it("로봇: 모터 보드와 라즈베리 파이가 폴더를 따로 갖는다 (작업대의 units/<id>/와 같은 이름)", async () => {
    const r = await robot("로봇 시작");
    // 작업 공간을 만들기 전에도 get_project가 장치별 구조를 알려 준다
    const before = await r.code();
    expect(before.exists).toBe(false);
    expect(before.units.map((u: J) => [u.id, u.dir, u.compilable])).toEqual([["motor", "units/motor/", true], ["pi", "units/pi/", false]]);
    expect(before.pickUnit).toBe(true);
    expect(before.layout).toContain("units/motor/(모터 보드)");

    const list = await r.tool("code_list");
    expect(list.isError, text(list)).toBeFalsy();
    const all = paths(list);
    expect(all).toEqual(expect.arrayContaining(["units/motor/dalgrak_pins.h", "units/motor/motor_firmware.ino", "units/pi/dalgeurak_app.py", "units/pi/01-OS-준비.md", "units/pi/02-원격-접속-점검표.md", "units/pi/first-boot-setup.sh", "units/pi/dalgeurak-pi.service", "units/pi/secrets.env.example", "README.md"]));
    // 예전 자리(firmware/)에는 아무것도 만들지 않는다. 핀을 쓰지 않는 리눅스 컴퓨터에는 핀 파일이 없다
    expect(all.filter((p) => p.startsWith("firmware/"))).toEqual([]);
    expect(all).not.toContain("units/pi/dalgrak_pins.py");
    // 핀 파일은 그 장치의 보드 기준이다
    const pins = text(await r.tool("code_read", { path: "units/motor/dalgrak_pins.h" }));
    expect(pins).toContain("#define PIN_MOTOR_A1 25");
    expect(pins).toContain('#define DALGRAK_BOARD "ESP32 DevKit V1"');
    expect(pins).toContain("모터 보드(motor) 보드 기준");
    // 시작 코드는 핀 번호를 직접 적지 않고 그 폴더의 핀 정의를 쓴다
    const ino = text(await r.tool("code_read", { path: "units/motor/motor_firmware.ino" }));
    expect(ino).toContain('#include "dalgrak_pins.h"');
    expect(ino).not.toMatch(/const int PIN_MOTOR_A1 = 25/);
    // 도구 결과와 요약이 장치별 구조를 알려 준다
    expect(text(list)).toContain("장치별 폴더 (컴파일할 때 unitId로 장치를 골라요)");
    expect(text(list)).toContain("- pi · 리눅스 컴퓨터 · Raspberry Pi 5 (8GB) · units/pi/ · 리눅스 컴퓨터(Raspberry Pi 5 (8GB))는 리눅스 컴퓨터라 컴파일하지 않아요");
    expect(list.structuredContent!.units.map((u: J) => [u.id, u.platform, u.firmware.main])).toEqual([["motor", "arduino", "units/motor/motor_firmware.ino"], ["pi", "linux", "units/pi/dalgeurak_app.py"]]);
    const code = await r.code();
    expect(code.firmware.main).toBe("units/motor/motor_firmware.ino");
    expect(code.units.find((u: J) => u.id === "pi")).toMatchObject({ compilable: false, pinsFile: null, firmware: { main: "units/pi/dalgeurak_app.py" } });
    expect(code.units.find((u: J) => u.id === "pi").compileWhy).toContain("'설정 넣기'");
    // 안내 글
    const readme = text(await r.tool("code_read", { path: "README.md" }));
    expect(readme).toContain("`units/motor/` 모터 보드");
    expect(readme).toContain("리눅스 컴퓨터라 컴파일하지 않고, 폴더째 옮겨 실행해요");
    // 한글 이름은 달그락이 만든 파일만: 읽고 고칠 수는 있지만 새로 만들 수는 없다
    expect((await r.tool("code_read", { path: "units/pi/01-OS-준비.md", from: 1, to: 3 })).isError).toBeFalsy();
    expect((await r.tool("code_write", { path: "units/pi/새파일.md", content: "x" })).isError).toBe(true);
  });

  it("트래커: 같은 노드 다섯 대는 장치 하나라 코드 폴더도 하나다. 한 대마다 다른 값은 번호 파일에 있다", async () => {
    const t = await tracker("트래커 시작");
    const list = await t.tool("code_list");
    const all = paths(list);
    const dirs = [...new Set(all.filter((p) => p.startsWith("units/")).map((p) => p.split("/")[1]))];
    expect(dirs).toEqual(["node"]);
    expect(all).toEqual(expect.arrayContaining(["units/node/dalgrak_pins.h", "units/node/node_firmware.ino", "units/node/unit_config.h"]));
    expect(all.filter((p) => /\.ino$/.test(p))).toEqual(["units/node/node_firmware.ino"]);
    expect(text(await t.tool("code_read", { path: "units/node/unit_config.h" }))).toContain("#define UNIT_COUNT 5");
    expect(text(await t.tool("code_read", { path: "units/node/dalgrak_pins.h" }))).toContain("#define PIN_IMU_INT 3");
    const code = await t.code();
    expect(code.units).toHaveLength(1);
    expect(code.units[0]).toMatchObject({ id: "node", count: 5, dir: "units/node/", compilable: true });
    expect(code.pickUnit).toBe(false);
    expect(code.layout).toContain("5대, 코드는 한 벌");
    expect(text(list)).toContain("(5대, 코드는 한 벌)");
  });

  it("올리는 한 대를 고르면 그 번호로 컴파일하고, 저장된 코드는 그대로다", async () => {
    const t = await tracker("트래커 번호"); await t.tool("code_list"); await t.approve(); const seen = fakeCompiler(); let at = 0;
    const config = () => seen[at].files.find((f) => f.name === "unit_config.h")!.content, flash = (instance?: string) => flashPost(t.s.req("/api/helper/compile", { projectId: t.projectId, unitId: "node", ...(instance ? { instance } : {}) }));
    const ids = (await t.s.read(t.projectId))!.build!.blueprint.units![0].instances.map((i) => i.id);
    for (const [n, one] of [[0, ids[0]], [3, ids[3]]] as const) { const r = await flash(one), body = await r.json(); expect(r.status, JSON.stringify(body)).toBe(200); expect(body.numbered).toBe(true); await vi.waitFor(() => expect(seen.length).toBe(at + 1)); expect(config()).toContain(`#define UNIT_INDEX ${n} `); at++; await vi.waitFor(async () => expect(compileRunning(t.projectId)).toBeFalsy()); }
    expect(text(await t.tool("code_read", { path: "units/node/unit_config.h" }))).toContain("#define UNIT_INDEX 0");
  });

  it("이행: 장치를 따로 적지 않은 예전 프로젝트는 지금 모양 그대로다", async () => {
    const a = await personWithCircuit("예전 모양");
    const list = await a.tool("code_list");
    const all = (list.structuredContent!.files as Array<{ path: string }>).map((f) => f.path);
    expect(all).toEqual(expect.arrayContaining(["firmware/dalgrak_pins.h", "README.md"]));
    expect(all.some((p) => /^firmware\/.+\.ino$/.test(p))).toBe(true);
    expect(all.filter((p) => p.startsWith("units/"))).toEqual([]);
    expect(list.structuredContent!.units).toBeUndefined();
    expect(list.content[0].text).not.toContain("장치별 폴더");
    const project = await a.inVault(() => getProject(a.projectId));
    // 요약에 장치별 칸이 생기지 않는다(저장된 프로젝트와 같은 모양)
    expect(project!.codeSpace!.units).toBeUndefined();
    expect(project!.codeSpace!.basis.units).toBeUndefined();
    expect(Object.keys(project!.codeSpace!.basis).sort()).toEqual(["at", "contract", "pins", "power"]);
    const code = (await a.tool("get_project")).structuredContent!.code;
    expect(code).toMatchObject({ exists: true, units: [], pickUnit: false, layout: null, designChanged: [], pinProblems: null });
    expect(code.firmware.main).toMatch(/^firmware\/.+\.ino$/);
    // 다시 열어도 '설계가 바뀌었어요'가 뜨지 않는다
    expect((await a.tool("code_list")).content[0].text).not.toContain("설계가 바뀌었어요");
    // 장치를 고르지 않아도 컴파일되고, 장치를 적으면 그런 장치가 없다고 알려 준다
    const seen = fakeCompiler();
    expect((await a.tool("code_compile")).structuredContent).toMatchObject({ compiled: true, ok: true });
    expect(seen[0].files.map((f) => f.name).sort()).toEqual(["dalgeurak_firmware.ino", "dalgrak_pins.h"]);
    const bad = await a.tool("code_compile", { unitId: "motor" });
    expect(bad.isError).toBe(true);
    expect(bad.content[0].text).toContain("장치를 따로 나누지 않아서");
  });

  it("예전 모양으로 만든 작업 공간이 있는 프로젝트에 장치가 생기면: 장치 폴더가 채워지고 옛 파일은 그대로 남는다", async () => {
    const r = await robot("넘어옴");
    await r.tool("code_list");
    // 장치별 지문이 없던 때의 요약으로 되돌려, 예전 코드로 만든 작업 공간을 흉내 낸다
    await r.tool("code_remove", { path: "units/motor/dalgrak_pins.h" });
    await r.s.inVault(() => mutateProject(r.projectId, (p) => { const { units: _u, ...basis } = p.codeSpace!.basis; p.codeSpace = { ...p.codeSpace!, basis: { ...basis, pins: "old" } }; delete p.codeSpace.units; }));
    const list = await r.tool("code_list");
    expect(paths(list)).toContain("units/motor/dalgrak_pins.h");
    const project = await r.s.read(r.projectId);
    expect(Object.keys(project.codeSpace!.basis.units!)).toEqual(["motor", "pi"]);
    expect(project.codeSpace!.units!.motor.main).toBe("units/motor/motor_firmware.ino");
  });
});

describe("스펙 2 · 설계 변경 알림, 핀 파일 다시 만들기, 핀 어긋남 막음이 장치마다 돈다", () => {
  it("모터 보드의 핀만 바뀌면 모터 보드의 폴더만 다시 만들고, 모터 보드만 다시 보라고 한다", async () => {
    const r = await robot("핀 변경");
    await r.tool("code_list");
    await r.s.ok("submit_circuit", { projectId: r.projectId, blueprint: robotCircuit(33), review });
    // 열기 전: 요약에 알림이 뜬다
    let code = await r.code();
    expect(code.designChangedText).toContain("장치: 모터 보드");
    expect(code.units.find((u: J) => u.id === "motor").designChanged).toEqual(["회로의 핀 배치"]);
    expect(code.units.find((u: J) => u.id === "pi").designChanged).toEqual([]);
    expect(code.recheck.map((x: J) => x.path)).toContain("units/motor/motor_firmware.ino");
    expect(code.recheck.every((x: J) => x.path.startsWith("units/motor/"))).toBe(true);
    // 열면: 서버가 그 장치의 핀 정의를 다시 만들고 차이를 기록에 남긴다
    const list = await r.tool("code_list");
    expect(text(list)).toContain("방금 설계 변경을 반영해");
    expect(text(await r.tool("code_read", { path: "units/motor/dalgrak_pins.h" }))).toContain("#define PIN_MOTOR_A1 33");
    const history = await r.tool("code_history", { path: "units/motor/dalgrak_pins.h" });
    expect(text(history)).toContain("서버(설계에서)");
    expect(text(history)).toContain("모터 보드의 회로가 바뀌어 핀 정의를 다시 만들었어요");
    expect(text(history)).toMatch(/-.*PIN_MOTOR_A1 25/);
    expect(text(history)).toMatch(/\+.*PIN_MOTOR_A1 33/);
    // 리눅스 컴퓨터의 파일은 건드리지 않았다
    const changed = (await r.tool("code_history")).structuredContent!.changes as Array<{ path: string; by: string; op: string }>;
    expect(changed.filter((c) => c.op === "write").map((c) => c.path)).toEqual(["units/motor/dalgrak_pins.h"]);
    code = await r.code();
    expect(code.units.find((u: J) => u.id === "motor").recheck.map((x: J) => x.path)).toEqual(expect.arrayContaining(["units/motor/dalgrak_pins.h", "units/motor/motor_firmware.ino"]));
    expect(code.units.find((u: J) => u.id === "pi").recheck).toEqual([]);
    // 그 파일을 고치면 알림이 줄어든다
    await r.tool("code_edit", { path: "units/motor/motor_firmware.ino", edits: [{ old: "void loop() {", new: "void loop() {\n  // 33번 핀 확인함" }] });
    code = await r.code();
    expect(code.units.find((u: J) => u.id === "motor").recheck.map((x: J) => x.path)).toEqual(["units/motor/dalgrak_pins.h"]);
  });

  it("승인한 회로와 핀이 다르면 그 장치의 꼭 고칠 문제이고, 그 장치의 컴파일만 막는다", async () => {
    const seen = fakeCompiler();
    const r = await robot("핀 어긋남");
    await r.tool("code_list");
    // 리눅스 컴퓨터 폴더의 같은 이름은 모터 보드의 핀과 견주지 않는다(보드가 다르다)
    await r.tool("code_write", { path: "units/pi/pins_note.py", content: "PIN_MOTOR_A1 = 12\n" });
    const wrong = await r.tool("code_write", { path: "units/motor/drive.h", content: "#pragma once\n#define PIN_MOTOR_A1 32 // 직접 적은 번호\n" });
    expect(text(wrong)).toContain("[확인] 코드의 핀 번호가 회로와 달라요");
    let code = await r.code();
    expect(code.pinProblems.level).toBe("warning");
    expect(code.pinProblems.items).toHaveLength(1);
    expect(code.units.find((u: J) => u.id === "motor").pinProblems.items[0]).toContain("units/motor/drive.h 2번째 줄: PIN_MOTOR_A1이 코드에서는 32인데 모터 보드의 회로에서는 25이에요.");
    expect(code.units.find((u: J) => u.id === "pi").pinProblems).toBeNull();
    // 승인 전에는 알리기만 한다
    expect((await r.tool("code_compile", { unitId: "motor" })).structuredContent).toMatchObject({ compiled: true, ok: true, unitId: "motor" });
    await r.approve();
    code = await r.code();
    expect(code.units.find((u: J) => u.id === "motor").pinProblems.level).toBe("blocked");
    const refused = await r.tool("code_compile", { unitId: "motor" });
    expect(refused.isError).toBeFalsy();
    expect(refused.structuredContent).toMatchObject({ compiled: false, mustFix: true, unitId: "motor" });
    expect(text(refused)).toContain("모터 보드의 코드의 핀 번호가 사람이 승인한 회로와 달라서 컴파일하지 않았어요");
    expect(seen).toHaveLength(1);
    // 화면의 컴파일 단추도 같은 이유로 막힌다
    const screen = await compilePost(r.s.req(`/api/code/${r.projectId}/compile`, { unitId: "motor" }), r.ctx);
    expect(screen.status).toBe(409);
    expect(await screen.json()).toMatchObject({ status: "refused", code: "pins" });
    // 고치면 풀린다
    await r.tool("code_edit", { path: "units/motor/drive.h", edits: [{ old: "#define PIN_MOTOR_A1 32 // 직접 적은 번호\n", new: '#include "dalgrak_pins.h"\n' }] });
    expect((await r.code()).pinProblems).toBeNull();
    expect((await r.tool("code_compile", { unitId: "motor" })).structuredContent).toMatchObject({ compiled: true, ok: true });
  });

  it("트래커: 노드의 핀이 승인한 회로와 다르면 막는다 (장치 하나라 고르지 않아도 그 장치로 본다)", async () => {
    const seen = fakeCompiler();
    const t = await tracker("트래커 핀");
    await t.tool("code_list");
    await t.approve();
    await t.tool("code_edit", { path: "units/node/node_firmware.ino", edits: [{ old: '#include "dalgrak_pins.h"', new: '#include "dalgrak_pins.h"\nconst int IMU_INT_PIN = 9;' }] });
    const code = await t.code();
    expect(code.units[0].pinProblems).toMatchObject({ level: "blocked" });
    expect(code.units[0].pinProblems.items[0]).toContain("승인한 센서 노드의 회로에서는 3이에요");
    expect((await t.tool("code_compile")).structuredContent).toMatchObject({ compiled: false, mustFix: true });
    expect(seen).toHaveLength(0);
  });
});

describe("스펙 3 · 장치를 골라 그 장치의 보드로 컴파일한다", () => {
  it("로봇: 고르지 않으면 거절, 모터 보드는 ESP32로 컴파일, 라즈베리 파이는 컴파일 대상이 아니라고 이유를 알린다", async () => {
    const seen = fakeCompiler();
    const r = await robot("로봇 컴파일");
    await r.tool("code_list");
    // 고르지 않으면: 첫 장치로 알아서 하지 않는다
    const none = await r.tool("code_compile");
    expect(none.isError).toBeFalsy();
    expect(none.structuredContent).toMatchObject({ compiled: false, reason: "pick_unit" });
    expect(none.structuredContent!.units).toEqual([{ id: "motor", name: "모터 보드", board: "ESP32 DevKit V1", compilable: true }, { id: "pi", name: "리눅스 컴퓨터", board: "Raspberry Pi 5 (8GB)", compilable: false }]);
    expect(text(none)).toContain("어느 장치를 컴파일할지 골라야 해요");
    expect(text(none)).toContain("- motor: 모터 보드 · ESP32 DevKit V1");
    expect(seen).toHaveLength(0);
    // 없는 장치
    const ghost = await r.tool("code_compile", { unitId: "ghost" });
    expect(ghost.isError).toBe(true);
    expect(text(ghost)).toContain("'ghost'는 이 설계의 장치가 아니에요");
    // 리눅스 컴퓨터
    const pi = await r.tool("code_compile", { unitId: "pi" });
    expect(pi.isError).toBeFalsy();
    expect(pi.structuredContent).toMatchObject({ compiled: false, reason: "linux", unitId: "pi" });
    expect(text(pi)).toContain("리눅스 컴퓨터라 컴파일하지 않아요");
    expect(text(pi)).toContain("'설정 넣기'");
    expect(text(pi)).toContain("달그락 서버는 이 프로그램을 실행하지 않아요");
    expect(seen).toHaveLength(0);
    // 모터 보드: 그 장치의 보드, 그 장치 폴더의 소스만
    const motor = await r.tool("code_compile", { unitId: "motor" });
    expect(motor.structuredContent).toMatchObject({ compiled: true, ok: true, unitId: "motor", board: "ESP32 DevKit V1" });
    expect(text(motor)).toContain("컴파일이 됐어요(모터 보드 · ESP32 DevKit V1");
    expect(seen).toHaveLength(1);
    expect(seen[0].fqbn).toMatch(/^esp32:esp32:esp32/);
    expect(seen[0].files.map((f) => f.name).sort()).toEqual(["dalgrak_pins.h", "motor_firmware.ino"]);
    const code = await r.code();
    expect(code.units.find((u: J) => u.id === "motor").lastCompile).toMatchObject({ ok: true, unitId: "motor", board: "ESP32 DevKit V1", by: "ai" });
    expect(code.units.find((u: J) => u.id === "pi").lastCompile).toBeNull();
  });

  it("컴파일 서버에 맡길 때(CODE_COMPILE=remote)도 장치를 골라 그 장치의 보드와 폴더만 보내고, 핀 어긋남은 보내기 전에 막는다", async () => {
    const seen: RunRequest[] = [];
    const worker = createWorker({ token: "units-worker-token-0123456789abcdef0123", concurrency: 2, queueMax: 8, queueWaitMs: 5_000, maxBodyBytes: 1_500_000, maxSourceBytes: 600_000, maxFiles: 200,
      probe: async () => ({ available: true, reason: null, isolation: "namespace", network: "blocked", cores: ["esp32:esp32"], libraries: [], cli: "x", detail: [] }),
      runner: async (request) => { seen.push(request); const name = `${request.sketchName}.ino`; return { ok: true, log: "ok", isolation: "namespace", files: [{ name: `${name}.bootloader.bin`, data: new Uint8Array(10) }, { name: `${name}.partitions.bin`, data: new Uint8Array(10) }, { name: "boot_app0.bin", data: new Uint8Array(10) }, { name: `${name}.bin`, data: new Uint8Array(100) }] }; } });
    await new Promise<void>((resolve) => worker.server.listen(0, "127.0.0.1", resolve));
    try {
      vi.stubEnv("CODE_COMPILE", "remote");
      vi.stubEnv("CODE_COMPILE_URL", `http://127.0.0.1:${(worker.server.address() as AddressInfo).port}`);
      vi.stubEnv("CODE_COMPILE_TOKEN", "units-worker-token-0123456789abcdef0123");
      setCompileRunner(null);
      const r = await robot("워커 로봇");
      await r.tool("code_list");
      const none = await r.tool("code_compile");
      expect(none.structuredContent).toMatchObject({ compiled: false, reason: "pick_unit" });
      expect((await r.tool("code_compile", { unitId: "pi" })).structuredContent).toMatchObject({ compiled: false, reason: "linux" });
      expect(seen).toHaveLength(0);
      const motor = await r.tool("code_compile", { unitId: "motor" });
      expect(motor.structuredContent).toMatchObject({ compiled: true, ok: true, unitId: "motor", board: "ESP32 DevKit V1", by: "server" });
      expect(seen).toHaveLength(1);
      expect(seen[0].fqbn).toMatch(/^esp32:esp32:esp32/);
      expect(seen[0].files.map((f) => f.name).sort()).toEqual(["dalgrak_pins.h", "motor_firmware.ino"]);
      expect((await r.code()).units.find((u: J) => u.id === "motor").lastCompile).toMatchObject({ ok: true, unitId: "motor" });
      // 승인한 회로와 핀이 다르면 워커에 보내지 않는다
      await r.tool("code_write", { path: "units/motor/drive.h", content: "#pragma once\n#define PIN_MOTOR_A1 32\n" });
      await r.approve();
      const refused = await r.tool("code_compile", { unitId: "motor" });
      expect(refused.structuredContent).toMatchObject({ compiled: false, mustFix: true, unitId: "motor" });
      expect(seen).toHaveLength(1);
    } finally {
      for (const name of ["CODE_COMPILE", "CODE_COMPILE_URL", "CODE_COMPILE_TOKEN"]) vi.stubEnv(name, "");
      worker.server.closeAllConnections();
      await new Promise<void>((resolve) => worker.server.close(() => resolve()));
    }
  });

  it("화면의 컴파일 단추: 장치를 보내지 않으면 거절, 리눅스 장치는 이유, 고른 장치는 컴파일된다", async () => {
    const seen = fakeCompiler();
    const r = await robot("로봇 화면");
    await r.tool("code_list");
    const none = await compilePost(r.s.req(`/api/code/${r.projectId}/compile`, {}), r.ctx);
    expect(none.status).toBe(409);
    const noneBody = await none.json();
    expect(noneBody).toMatchObject({ status: "refused", code: "pick_unit" });
    expect(noneBody.units.map((u: J) => u.id)).toEqual(["motor", "pi"]);
    const pi = await compilePost(r.s.req(`/api/code/${r.projectId}/compile`, { unitId: "pi" }), r.ctx);
    expect(await pi.json()).toMatchObject({ status: "refused", code: "linux" });
    expect((await compilePost(r.s.req(`/api/code/${r.projectId}/compile`, { unitId: "../x" }), r.ctx)).status).toBe(400);
    expect(seen).toHaveLength(0);
    const started = await (await compilePost(r.s.req(`/api/code/${r.projectId}/compile`, { unitId: "motor" }), r.ctx)).json();
    expect(started.jobId).toBeTruthy();
    const done = await (await compileGet(r.s.req(`/api/code/${r.projectId}/compile?job=${started.jobId}`), r.ctx)).json();
    expect(done).toMatchObject({ status: "done", ok: true, board: "ESP32 DevKit V1", unit: { id: "motor", name: "모터 보드" } });
    // 화면이 받는 한 덩어리에 장치 목록이 있다
    const screen = await (await codeGet(r.s.req(`/api/code/${r.projectId}`), r.ctx)).json();
    expect(screen.brief.units.map((u: J) => [u.id, u.compilable])).toEqual([["motor", true], ["pi", false]]);
    expect(screen.brief.units[0].lastCompile).toMatchObject({ ok: true, by: "person", unitId: "motor" });
  });

  it("트래커: 장치가 하나라 고르지 않아도 되고, 골라도 같은 장치를 그 보드(XIAO ESP32S3)로 컴파일한다", async () => {
    const seen = fakeCompiler();
    const t = await tracker("트래커 컴파일");
    await t.tool("code_list");
    expect((await t.tool("code_compile")).structuredContent).toMatchObject({ compiled: true, ok: true, unitId: "node" });
    expect((await t.tool("code_compile", { unitId: "node" })).structuredContent).toMatchObject({ compiled: true, ok: true, unitId: "node" });
    expect(seen).toHaveLength(2);
    expect(seen[0].fqbn).toContain("XIAO_ESP32S3");
    expect(seen[0].files.map((f) => f.name).sort()).toEqual(["dalgrak_pins.h", "node_firmware.ino", "unit_config.h"]);
  });

  it("리눅스 장치의 폴더는 실행 안내로 이어진다: 파일 하나를 옮겨 한 번 돌린다", async () => {
    const r = await robot("로봇 실행");
    const list = await r.tool("code_list");
    const steps = list.structuredContent!.runGuide as Array<{ title: string; where: string; commands: string[]; note?: string }>;
    const pi = steps.find((s) => s.title === "리눅스 컴퓨터 프로그램 돌리기 (리눅스 컴퓨터)")!;
    expect(pi.commands).toEqual(expect.arrayContaining(["bash dalgeurak-setup.sh", "bash dalgeurak-setup.sh status"]));
    expect(pi.note).toContain("이 장치는 컴파일하지 않아요");
    // 묶음의 서비스 파일은 묶음의 순서로만 안내한다(일반 서비스 안내와 겹치지 않게)
    expect(steps.map((s) => s.title)).not.toContain("리눅스 기기에서 켤 때마다 저절로 돌게 하기");
    // 앱 뼈대는 사람과 AI가 이어 쓰는 파일이다: 고친 뒤에는 설정이 바뀌어도 덮어쓰지 않고 다시 보라고만 한다
    expect(text(await r.tool("code_read", { path: "units/pi/dalgeurak_app.py", from: 1, to: 5 }))).toContain("리눅스 컴퓨터");
    await r.tool("code_edit", { path: "units/pi/dalgeurak_app.py", edits: [{ old: "#!/usr/bin/env python3", new: "#!/usr/bin/env python3\n# 내가 고친 줄" }] });
    await r.s.ok("set_unit_setup", { projectId: r.projectId, unitId: "pi", linux: { hostname: "dalgeurak-robot", wifi: true, sshAuth: "public_key", interfaces: ["camera"], packages: ["python3-picamera2"], autostart: true, secrets: [] } });
    const code = await r.code();
    expect(code.units.find((u: J) => u.id === "pi").designChanged).toEqual(["장치 설정"]);
    expect(code.units.find((u: J) => u.id === "motor").designChanged).toEqual([]);
    await r.tool("code_list");
    expect(text(await r.tool("code_read", { path: "units/pi/dalgeurak_app.py", from: 1, to: 3 }))).toContain("내가 고친 줄");
    expect(text(await r.tool("code_read", { path: "units/pi/01-OS-준비.md" }))).toContain("dalgeurak-robot");
    // 내려받는 묶음에도 장치 폴더와 그 실행 안내가 들어 있다
    const zip = Buffer.from(await (await zipGet(r.s.req(`/api/code/${r.projectId}/zip`), r.ctx)).arrayBuffer()).toString("latin1");
    expect(zip).toContain("units/pi/dalgeurak_app.py");
    expect(zip).toContain("units/motor/motor_firmware.ino");
  });
});

describe("스펙 4 · 장치 사이 데이터 약속의 약속 코드가 양쪽 장치 폴더에 들어가고, 바뀌면 다시 만들어 차이를 남긴다", () => {
  it("로봇: 모터 보드 ↔ 리눅스 컴퓨터", async () => {
    const r = await robot("약속");
    await r.tool("code_list");
    await r.s.ok("set_data_contract", { projectId: r.projectId, contract: CONTRACT });
    let code = await r.code();
    expect(code.units.map((u: J) => u.designChanged)).toEqual([["데이터 약속"], ["데이터 약속", "장치 설정"]]);
    const list = await r.tool("code_list");
    expect(paths(list)).toEqual(expect.arrayContaining(["units/motor/contract_pi.h", "units/pi/contract_pi_motor.py"]));
    const header = text(await r.tool("code_read", { path: "units/motor/contract_pi.h" }));
    expect(header).toContain("CONTRACT_BAUD = 115200");
    expect(header).toContain("MSG_DRIVE");
    expect(text(await r.tool("code_read", { path: "units/pi/contract_pi_motor.py" }))).toContain("left");
    // 약속을 쓰는 코드를 한 줄 넣어 두고, 약속을 바꾼다
    await r.tool("code_edit", { path: "units/motor/motor_firmware.ino", edits: [{ old: '#include "dalgrak_pins.h"', new: '#include "dalgrak_pins.h"\n#include "contract_pi.h"' }] });
    await r.tool("code_list");
    await r.s.ok("set_data_contract", { projectId: r.projectId, contract: { ...CONTRACT, baud: 57600, messages: [{ ...CONTRACT.messages[0], fields: [...CONTRACT.messages[0].fields, { name: "lamp", type: "bool", unit: "" }], example: "left=40;right=40;lamp=1" }] } });
    code = await r.code();
    expect(code.designChanged).toContain("데이터 약속");
    expect(code.recheck.map((x: J) => x.path)).toContain("units/motor/motor_firmware.ino");
    const synced = await r.tool("code_list");
    expect(text(synced)).toContain("방금 설계 변경을 반영해");
    // 양쪽 폴더의 약속 코드가 다시 만들어지고, 차이가 기록에 남는다
    const motorHistory = await r.tool("code_history", { path: "units/motor/contract_pi.h" });
    expect(text(motorHistory)).toContain("데이터 약속이 바뀌어 약속 코드를 다시 만들었어요");
    expect(text(motorHistory)).toMatch(/-.*CONTRACT_BAUD = 115200/);
    expect(text(motorHistory)).toMatch(/\+.*CONTRACT_BAUD = 57600/);
    const piHistory = await r.tool("code_history", { path: "units/pi/contract_pi_motor.py" });
    expect(text(piHistory)).toContain("데이터 약속이 바뀌어 약속 코드를 다시 만들었어요");
    expect(text(piHistory)).toMatch(/\+.*lamp/);
    code = await r.code();
    const recheck = (id: string) => code.units.find((u: J) => u.id === id).recheck.map((x: J) => x.path);
    expect(recheck("motor")).toEqual(expect.arrayContaining(["units/motor/contract_pi.h", "units/motor/motor_firmware.ino"]));
    expect(recheck("pi")).toEqual(expect.arrayContaining(["units/pi/contract_pi_motor.py"]));
    // 약속 코드는 컴파일 묶음에도 들어간다
    const seen = fakeCompiler();
    await r.tool("code_compile", { unitId: "motor" });
    expect(seen[0].files.map((f) => f.name).sort()).toEqual(["contract_pi.h", "dalgrak_pins.h", "motor_firmware.ino"]);
  });

  it("트래커: 노드 ↔ 컴퓨터의 약속 코드는 노드 폴더 하나에만 들어간다", async () => {
    const t = await tracker("트래커 약속");
    await t.tool("code_list");
    await t.s.ok("set_data_contract", { projectId: t.projectId, contract: { between: ["node", "pc"], transport: "wifi_http", format: "json", baud: null, messages: [{ id: "pose", direction: "device_to_app", prefix: "{\"id\"", description: "노드 하나의 움직임 값", fields: [{ name: "id", type: "int", unit: "", min: 1, max: 5 }, { name: "gx", type: "float", unit: "dps", min: -2000, max: 2000 }], example: "{\"id\":1,\"gx\":0.5}" }] } });
    const all = paths(await t.tool("code_list"));
    expect(all.filter((p) => /contract/.test(p))).toEqual(["units/node/contract_pc.h"]);
  });
});

describe("스펙 6 · 요약, 도구 설명, 안내문이 장치별 구조를 설명한다 (세 길이 같은 TOOLS를 쓴다)", () => {
  it("code_compile에 unitId가 있고, 안내문이 장치별 폴더·컴파일·리눅스 장치·약속 코드를 설명한다", async () => {
    const compile = TOOLS.find((t) => t.name === "code_compile")!;
    expect(Object.keys((compile.inputSchema as J).properties)).toEqual(["projectId", "unitId"]);
    expect(compile.description).toContain("고르지 않으면 컴파일하지 않고");
    expect(compile.description).toContain("리눅스 컴퓨터 장치");
    expect(TOOLS.find((t) => t.name === "code_list")!.description).toContain("units/<id>/");
    // 웹 안의 AI가 받는 도구도 같은 정의다
    const web = toolList().find((t) => t.name === "code_compile")!;
    expect(JSON.stringify(web)).toContain("unitId");
    for (const phrase of ["units/<장치 id>/", "unitId로 장치를 고른다", "리눅스 컴퓨터 장치(라즈베리 파이 등)는 컴파일하지 않는다", "dalgeurak_app.py", "양쪽 장치 폴더의 약속 코드", "코드가 한 벌이라 폴더도 하나"]) expect(GUIDE_SECTION).toContain(phrase);
    expect(GUIDE_SECTION).not.toContain("—");
    const { user } = await createUser("안내문 코드", false);
    const guide = await callTool("dalgeurak_guide", {}, { user, dashboardUrl: `${ORIGIN}/` });
    expect(text(guide)).toContain("units/<장치 id>/");
  });
});
