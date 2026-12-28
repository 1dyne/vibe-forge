// 회로 제출(submit_circuit)을 받아 결정론적으로 회로·펌웨어·CAD와 규칙 검사를 만든다. 모델 호출은 없다.
import { ShapePartSchema } from "./shape-schema";
import { turned } from "./housing-geom";
import { randomUUID } from "node:crypto";
import { MAX_COMPONENTS, MAX_LINKS, MAX_LOOP_STEPS, MAX_NETS, MAX_NET_MEMBERS, MAX_NOTES, MAX_SHAPES, MAX_UNIT_PINS, MAX_UNITS, UNKNOWN_SIZE } from "./limits";
import { z } from "zod";
import { codeLang, connectionId, CONNECTIONS, knownPlatform, knownRole, pinRole, roleLabel } from "./firmware-kinds";
import { circuitRuleChecks, firmwareUse } from "./checkers/wiring";
import type { BuildBlueprint, BuildResult, EvaluatorReport, FirmwarePlatform, MakerProfile, ProductFeature, PinAssignment, ProjectArtifact, RuleCheck, ShapePart } from "./project-types";
import { EXTERNAL_LABEL, firmwareFilename, hasUnits, instanceConfig, linkChecks, LinkInputSchema, linkLabel, normalizeUnits, platformFor, unitDir, UnitError, UnitInputSchema, unitsOf, type DesignUnit, type LinkInput, type UnitInput } from "./units";

const Verdict = z.enum(["pass", "fail", "unknown"]);
const BlueprintSeedSchema = z.object({
  title: z.string().min(1).max(100),
  board: z.string().min(1).max(80),
  supplyVoltage: z.number().min(1).max(24),
  sensor: z.string().min(1).max(80),
  actuator: z.string().min(1).max(80),
  camera: z.string().min(1).max(80),
  enclosure: z.object({ widthMm: z.number().min(1).max(5000), depthMm: z.number().min(1).max(5000), heightMm: z.number().min(1).max(5000), wallMm: z.number().min(0.1).max(100) }).strict(),
  behavior: z.string().min(1).max(1200),
  // 역할은 목록에 갇히지 않는다: 모르는 쓰임(i2c_sda, i2s_bck)도 저장하고 검사하지 않았다고 말한다
  pinAssignments: z.array(z.object({ symbol: z.string().min(1).max(40), pin: z.number().int().min(0).max(255), role: z.string().trim().min(1).max(60) }).strict()).max(MAX_UNIT_PINS),
  loopSteps: z.array(z.string().min(1).max(200)).min(1).max(MAX_LOOP_STEPS),
  assumptions: z.array(z.string().min(1).max(300)).max(MAX_NOTES),
  humanChecks: z.array(z.string().min(1).max(300)).max(MAX_NOTES)
}).strict();
// Keep the compile-time contract explicit. The web app and the workspace use
// different Zod compiler settings, which can otherwise make parsed properties
// appear optional during a Next production build.
type BlueprintSeed = {
  title: string;
  board: string;
  supplyVoltage: number;
  sensor: string;
  actuator: string;
  camera: string;
  enclosure: { widthMm: number; depthMm: number; heightMm: number; wallMm: number };
  behavior: string;
  pinAssignments: PinAssignment[];
  loopSteps: string[];
  assumptions: string[];
  humanChecks: string[];
};

const EvaluatorCompactSchema = z.object({
  summary: z.string().min(1).max(600),
  hwVerdict: Verdict,
  hwFinding: z.string().max(600),
  measurement: z.string().max(600),
  swVerdict: Verdict,
  swFinding: z.string().max(600),
  firmwareRun: z.string().max(600)
}).strict();

function expandBlueprint(seed: BlueprintSeed): BuildBlueprint {
  const components = [
    { ref: "U1", type: "controller", valueOrModel: seed.board, reason: "제어와 Arduino 펌웨어 실행" },
    { ref: "S1", type: "sensor", valueOrModel: seed.sensor, reason: "사용자 또는 환경 입력" },
    { ref: "A1", type: "actuator", valueOrModel: seed.actuator, reason: "반응과 움직임 출력" },
    { ref: "CAM1", type: "camera", valueOrModel: seed.camera, reason: "촬영 기능 목업" },
    { ref: "LED1", type: "indicator", valueOrModel: "status LED with 220ohm resistor", reason: "상태 표시" },
    { ref: "PS1", type: "power", valueOrModel: `${seed.supplyVoltage}V regulated supply`, reason: "저전압 전원 공급" }
  ].filter((component) => !["S1", "A1", "CAM1"].includes(component.ref) || !/^(없음|none|not required|n\/a)$/i.test(component.valueOrModel.trim()));
  const powered = components.map((item) => item.ref);
  const targetRef = (symbol: string) => /CAM/i.test(symbol) ? "CAM1" : /SERVO|MOTOR|ACT/i.test(symbol) ? "A1" : /LED/i.test(symbol) ? "LED1" : "S1";
  const signalNets = seed.pinAssignments.map((pin, index) => ({ name: `SIG_${index + 1}_${pin.symbol}`, kind: "signal" as const, members: [`U1.${pin.role === "analog_input" ? `A${pin.pin}` : `GPIO${pin.pin}`}`, `${targetRef(pin.symbol)}.SIG`] }));
  return {
    title: seed.title,
    board: seed.board,
    supplyVoltage: seed.supplyVoltage,
    components,
    nets: [
      { name: `VCC_${seed.supplyVoltage}V`, kind: "power", members: ["PS1.OUT", ...powered.filter((ref) => ref !== "PS1").map((ref) => `${ref}.VCC`)] },
      { name: "GND", kind: "ground", members: powered.map((ref) => `${ref}.GND`) },
      ...signalNets
    ],
    enclosure: seed.enclosure,
    firmware: { platform: "arduino", behavior: seed.behavior, pinAssignments: seed.pinAssignments, loopSteps: seed.loopSteps },
    assumptions: seed.assumptions,
    humanChecks: seed.humanChecks
  };
}

export function normalizeBlueprintWiring(blueprint: BuildBlueprint): BuildBlueprint {
  const pins = blueprint.firmware.pinAssignments;
  const needsStatusLed = pins.some((pin) => /LED/i.test(pin.symbol));
  const usesFsr = blueprint.components.some((item) => /FSR|force.sens/i.test(item.valueOrModel));
  const usesServo = blueprint.components.some((item) => /servo|SG90/i.test(item.valueOrModel));
  const needsCameraBoundary = blueprint.components.some((item) => item.ref === "CAM1" && /OV2640|ESP32-CAM/i.test(item.valueOrModel)) && blueprint.supplyVoltage > 3.3;
  const components = [...blueprint.components];
  const ensureComponent = (component: BuildBlueprint["components"][number]) => {
    if (!components.some((item) => item.ref === component.ref)) components.push(component);
  };
  if (needsStatusLed) ensureComponent({ ref: "LED1", type: "indicator", valueOrModel: "status LED with 220ohm resistor", reason: "상태 표시" });
  if (usesFsr) ensureComponent({ ref: "R1", type: "resistor", valueOrModel: "10kohm, FSR divider", reason: "FSR 저항 변화를 A0 전압으로 변환" });
  if (usesServo) ensureComponent({ ref: "C1", type: "capacitor", valueOrModel: "1000uF 10V electrolytic", reason: "서보 돌입전류로 인한 전압 강하 완화" });
  if (needsCameraBoundary) {
    ensureComponent({ ref: "REG1", type: "regulator", valueOrModel: "5V to 3.3V regulator, >=600mA", reason: "카메라 전원 도메인 분리" });
    ensureComponent({ ref: "LS1", type: "level_shifter", valueOrModel: "5V to 3.3V logic level shifter", reason: "Nano 트리거 신호를 카메라 입력 전압으로 변환" });
  }
  const targetRef = (symbol: string) => /CAM/i.test(symbol) ? "CAM1" : /SERVO|MOTOR|ACT/i.test(symbol) ? "A1" : /LED/i.test(symbol) ? "LED1" : "S1";
  const signalNets = pins.flatMap((pin, index) => needsCameraBoundary && /CAM/i.test(pin.symbol) ? [
    { name: `SIG_${index + 1}_${pin.symbol}_5V`, kind: "signal" as const, members: [`U1.GPIO${pin.pin}`, "LS1.HV_IN"] },
    { name: `SIG_${index + 1}_${pin.symbol}_3V3`, kind: "signal" as const, members: ["LS1.LV_OUT", "CAM1.TRIG"] }
  ] : [{
    name: `SIG_${index + 1}_${pin.symbol}`,
    kind: "signal" as const,
    members: [
      `U1.${pin.role === "analog_input" ? `A${pin.pin}` : `GPIO${pin.pin}`}`,
      ...(usesFsr && /FSR/i.test(pin.symbol) ? ["S1.OUT", "R1.1"] : []),
      `${targetRef(pin.symbol)}.${/SERVO_L/i.test(pin.symbol) ? "SIG_L" : /SERVO_R/i.test(pin.symbol) ? "SIG_R" : /CAM/i.test(pin.symbol) ? "TRIG" : /LED/i.test(pin.symbol) ? "A" : usesFsr && /FSR/i.test(pin.symbol) ? "OUT" : "SIG"}`
    ].filter((member, memberIndex, members) => members.indexOf(member) === memberIndex)
  }]);
  const fiveVoltMembers = ["PS1.OUT", "U1.VCC", "S1.VCC", "A1.VCC", ...(usesServo ? ["C1.POS"] : []), ...(needsCameraBoundary ? ["REG1.IN", "LS1.HV_REF"] : ["CAM1.VCC"])];
  const groundMembers = ["PS1.GND", "U1.GND", ...(!usesFsr ? ["S1.GND"] : []), "A1.GND", "CAM1.GND", ...(needsStatusLed ? ["LED1.GND"] : []), ...(usesFsr ? ["R1.2"] : []), ...(usesServo ? ["C1.NEG"] : []), ...(needsCameraBoundary ? ["REG1.GND", "LS1.GND"] : [])];
  return {
    ...blueprint,
    components,
    nets: [
      { name: `VCC_${blueprint.supplyVoltage}V`, kind: "power", members: fiveVoltMembers.filter((member) => components.some((c) => c.ref === member.split(".")[0])) },
      ...(needsCameraBoundary ? [{ name: "VCC_3V3_CAMERA", kind: "power" as const, members: ["REG1.OUT", "CAM1.VCC", "LS1.LV_REF"] }] : []),
      { name: "GND", kind: "ground", members: groundMembers.filter((member) => components.some((c) => c.ref === member.split(".")[0])) },
      ...signalNets
    ]
  };
}

function deterministicChecks(blueprint: BuildBlueprint): RuleCheck[] {
  const checks: RuleCheck[] = [];
  checks.push({ id: "SUPPLY_RANGE", verdict: blueprint.supplyVoltage >= 3.3 && blueprint.supplyVoltage <= 12 ? "pass" : "fail", message: `제안 전원 ${blueprint.supplyVoltage}V가 MVP 허용 범위 3.3~12V에 ${blueprint.supplyVoltage >= 3.3 && blueprint.supplyVoltage <= 12 ? "있습니다" : "없습니다"}.` });
  checks.push({ id: "POWER_NET", verdict: blueprint.nets.some((net) => net.kind === "power") ? "pass" : "fail", message: "전원 net 존재 여부를 확인했습니다." });
  checks.push({ id: "GROUND_NET", verdict: blueprint.nets.some((net) => net.kind === "ground") ? "pass" : "fail", message: "공통 GND net 존재 여부를 확인했습니다." });
  // 모르는 쓰임(I2C·SPI처럼 여러 부품이 함께 쓰는 선)은 같은 핀이 여러 번 나올 수 있어서 겹침으로 보지 않는다
  const pins = blueprint.firmware.pinAssignments.filter((item) => knownRole(item.role)).map((item) => `${hasUnits(blueprint) && item.role === "analog_input" ? "A" : ""}${item.pin}`);
  checks.push({ id: "PIN_COLLISION", verdict: new Set(pins).size === pins.length ? "pass" : "fail", message: "펌웨어 핀 중복을 확인했습니다." });
  if (blueprint.sizeUnknown) checks.push({ id: "ENCLOSURE_WALL", verdict: "unknown", severity: "info", message: "겉 크기를 아직 정하지 않아서 벽 두께는 검사하지 않았어요." });
  else checks.push({ id: "ENCLOSURE_WALL", verdict: blueprint.enclosure.wallMm >= 1.2 ? "pass" : "fail", message: `하우징 벽 두께 ${blueprint.enclosure.wallMm}mm를 확인했습니다.` });
  const refs = blueprint.components.map((item) => item.ref);
  checks.push({ id: "COMPONENT_REF_UNIQUE", verdict: new Set(refs).size === refs.length ? "pass" : "fail", message: "회로 부품 참조 번호 중복을 확인했습니다." });
  const knownRefs = new Set(refs);
  const unknownSignalRefs = blueprint.nets
    .filter((net) => net.kind === "signal")
    .flatMap((net) => net.members)
    .map((member) => member.split(".")[0])
    .filter((ref) => !knownRefs.has(ref));
  checks.push({ id: "SIGNAL_TARGET", verdict: unknownSignalRefs.length === 0 ? "pass" : "fail", message: unknownSignalRefs.length === 0 ? "모든 신호선의 대상 부품 참조가 존재합니다." : `존재하지 않는 신호 대상이 있습니다: ${[...new Set(unknownSignalRefs)].join(", ")}` });
  const cameraNeedsVerification = /OV2640|ESP32-CAM/i.test(blueprint.components.find((item) => item.ref === "CAM1")?.valueOrModel ?? "") && blueprint.supplyVoltage > 3.3;
  checks.push({ id: "CAMERA_VOLTAGE_DOMAIN", verdict: cameraNeedsVerification ? "unknown" : "pass", message: cameraNeedsVerification ? "카메라 모듈의 3.3V/5V 입력 경계와 레귤레이터 유무를 데이터시트에서 확인해야 합니다." : "카메라 전압 도메인에 알려진 추가 확인 항목이 없습니다." });
  return checks;
}

/** 정해진 목록에 없는 값: 저장하고, 무엇을 검사하거나 만들지 않았는지 말한다 */
function freeValueChecks(blueprint: BuildBlueprint): RuleCheck[] {
  const out: RuleCheck[] = [];
  const multi = hasUnits(blueprint);
  for (const unit of unitsOf(blueprint)) {
    const who = multi ? `${unit.name}: ` : "";
    const refs = unit.boardRef ? [unit.boardRef] : [];
    const odd = unit.firmware.pinAssignments.filter((p) => !firmwareUse(p.role));
    if (odd.length) out.push({ id: `PIN_ROLE_FREE${multi ? `:${unit.id}` : ""}`, verdict: "unknown", severity: "warning", message: `${who}핀의 쓰임 ${odd.map((p) => `${p.symbol}(${p.role})`).join(", ")}은 모르는 값이라 배선과 맞는지 검사하지 않았어요. 보드의 공식 핀 표에서 확인해 주세요.`, affectedRefs: refs });
    if (!knownPlatform(unit.platform)) out.push({ id: `PLATFORM_FREE${multi ? `:${unit.id}` : ""}`, verdict: "unknown", severity: "warning", message: `${who}코드 방식 '${unit.platform}'은 달그락이 모르는 값이라 코드 구조는 검사하지 않았어요. 핀과 할 일만 적은 시작 파일을 만들었어요.`, affectedRefs: refs });
  }
  const joined = blueprint.components.filter((c) => c.connection && !CONNECTIONS.includes(c.connection));
  if (joined.length) out.push({ id: "CONNECTION_FREE", verdict: "unknown", severity: "warning", message: `잇는 방식 ${joined.map((c) => `${c.ref}(${c.connection})`).join(", ")}은 모르는 값이라 납땜이 필요한지 검사하지 않았어요.`, affectedRefs: joined.map((c) => c.ref) });
  return out;
}

function firmwareChecks(firmware: string, blueprint: BuildBlueprint): RuleCheck[] {
  let depth = 0;
  let invalid = false;
  for (const character of firmware) {
    if (character === "{") depth++;
    if (character === "}") depth--;
    if (depth < 0) invalid = true;
  }
  const structurePass = !invalid && depth === 0 && firmware.includes("void setup()") && firmware.includes("void loop()");
  const checks: RuleCheck[] = [{ id: "FIRMWARE_STRUCTURE", verdict: structurePass ? "pass" : "fail", message: structurePass ? "setup/loop과 중괄호 구조가 완결됐습니다. 실제 Arduino 컴파일은 아직 필요합니다." : "펌웨어 기본 구조가 완결되지 않았습니다." }];
  const hasAnalog = blueprint.firmware.pinAssignments.some((pin) => pin.role === "analog_input");
  // 설계에 없는 것은 검사했다고 표시하지 않는다: 아날로그 핀·카메라 트리거·마주 보는 서보가 있을 때만 그 검사를 넣는다
  if (hasAnalog) checks.push({ id: "ANALOG_PIN_LABEL", verdict: !hasAnalog || /const int PIN_[A-Z0-9_]+ = A\d+;/.test(firmware) ? "pass" : "fail", message: "Arduino 아날로그 핀을 A0 형식으로 명시했는지 확인했습니다." });
  // 쥐기 견본이 아닌 뼈대 코드에는 동작이 없다. 동작을 검사했다고 표시하지 않는다
  if (!gripTemplate(blueprint)) {
    checks.push({ id: "FIRMWARE_BEHAVIOR", verdict: "unknown", severity: "info", message: "시작 코드에는 핀 정의와 할 일만 있어요. 실제 동작은 아직 쓰지 않았어요." });
    return checks;
  }
  const hasCameraTrigger = blueprint.firmware.pinAssignments.some((pin) => /CAM/i.test(pin.symbol));
  if (hasCameraTrigger) checks.push({ id: "CAMERA_PULSE_STATE", verdict: !hasCameraTrigger || (firmware.includes("cameraPulseActive") && firmware.includes("cameraPulseStartedMs")) ? "pass" : "fail", message: "카메라 트리거가 명시적 상태와 시작 시각으로 펄스폭을 제어하는지 확인했습니다." });
  const servoCount = blueprint.firmware.pinAssignments.filter((pin) => pin.role === "servo").length;
  if (servoCount >= 2) checks.push({ id: "SERVO_PAIR_DIRECTION", verdict: servoCount < 2 || firmware.includes("180 - currentServoAngle") ? "pass" : "fail", message: "마주 보는 좌우 서보의 기본 회전 방향을 반대로 지정했는지 확인했습니다. 실물 조립 후 각도 보정은 필요합니다." });
  return checks;
}

function scadChecks(scad: string, blueprint: BuildBlueprint): RuleCheck[] {
  let depth = 0;
  let invalid = false;
  for (const character of scad) {
    if (character === "{") depth++;
    if (character === "}") depth--;
    if (depth < 0) invalid = true;
  }
  const structurePass = !invalid && depth === 0 && scad.includes("difference()") && scad.includes("cube(");
  const { widthMm, depthMm, heightMm, wallMm } = blueprint.enclosure;
  const dimensionsPass = [widthMm, depthMm, heightMm, wallMm].every(Number.isFinite)
    && widthMm > wallMm * 2 && depthMm > wallMm * 2 && heightMm > wallMm;
  if (blueprint.sizeUnknown) return [{ id: "SCAD_DIMENSIONS", verdict: "unknown", severity: "info", message: "겉 크기를 아직 정하지 않아서 안쪽 공간은 검사하지 않았어요." }];
  return [
    { id: "SCAD_STRUCTURE", verdict: structurePass ? "pass" : "fail", message: structurePass ? "OpenSCAD 블록과 기본 형상 구조가 완결됐습니다." : "OpenSCAD 블록 또는 기본 형상 구조가 완결되지 않았습니다." },
    { id: "SCAD_DIMENSIONS", verdict: dimensionsPass ? "pass" : "fail", message: dimensionsPass ? `외형 ${widthMm}×${depthMm}×${heightMm}mm와 벽 ${wallMm}mm로 양의 내부 공간이 있습니다.` : "하우징 치수로 유효한 내부 공간을 만들 수 없습니다." }
  ];
}

function buildStatus(checks: RuleCheck[], evaluator: EvaluatorReport): BuildResult["status"] {
  return checks.every((check) => check.verdict === "pass") && evaluator.hw.verdict === "pass" && evaluator.sw.verdict === "pass" ? "ready" : "needs_input";
}

function identifier(value: string) {
  const normalized = value.replace(/[^A-Za-z0-9_]/g, "_").replace(/^([0-9])/, "_$1");
  return normalized || "SIGNAL";
}

/**
 * 센서를 누르면 서보가 쥐는 견본 동작인가. 이 견본은 그 동작일 때만 넣는다.
 * 다른 물건에 넣으면 시키지 않은 부품이 움직인다(예전에는 모든 설계에 이 동작이 들어갔다).
 */
function gripTemplate(blueprint: BuildBlueprint): boolean {
  const pins = blueprint.firmware.pinAssignments;
  return pins.some((p) => p.role === "servo") && pins.some((p) => p.role === "digital_input" || p.role === "analog_input") && pins.every((p) => knownRole(p.role))
    && /grip|grasp|그립|그리퍼|집게|움켜|쥐(고|어|었|는|면|기)|쥔|잡(고|아|았|는|으면|기)/i.test(blueprint.firmware.behavior);
}

/** 핀 정의와 할 일만 있는 시작 코드. 출력은 꺼진 채로 두고 아무것도 움직이지 않는다 */
function generateSkeleton(blueprint: BuildBlueprint): string {
  const pins = blueprint.firmware.pinAssignments;
  const name = (symbol: string) => `PIN_${identifier(symbol).toUpperCase()}`;
  const lines = [
    "// Generated by 달그락 대장간. Verify wiring before applying power.",
    `// Target: ${blueprint.board}`,
    `// Behavior: ${blueprint.firmware.behavior.replace(/[\r\n]+/g, " ")}`,
    "// 핀 정의와 할 일만 있는 시작 코드예요. 동작은 아직 없어요.",
    "",
    ...pins.map((p) => `const int ${name(p.symbol)} = ${p.role === "analog_input" ? `A${p.pin}` : p.pin};`),
    "", "void setup() {", "  Serial.begin(115200);"
  ];
  for (const p of pins) {
    if (p.role === "digital_input") lines.push(`  pinMode(${name(p.symbol)}, INPUT_PULLUP);`);
    else if (p.role === "digital_output" || p.role === "pwm_output") lines.push(`  pinMode(${name(p.symbol)}, OUTPUT);`);
    else if (p.role === "servo") lines.push(`  // ${name(p.symbol)}: 서보. 붙이는 순간 움직일 수 있어서 서보 라이브러리는 동작을 쓸 때 연결해요`);
    else if (p.role !== "analog_input") lines.push(`  // ${name(p.symbol)}: ${roleLabel(p.role).replace(/[\r\n]+/g, " ")}. 쓰는 라이브러리에 이 핀을 넘겨요`);
  }
  lines.push("}", "", "void loop() {", ...blueprint.firmware.loopSteps.map((step) => `  // ${step.replace(/[\r\n]+/g, " ")}`), "  delay(50);", "}", "");
  return lines.join("\n");
}

/** 달그락이 모르는 방식(ESP-IDF, CircuitPython, Rust)의 시작 파일: 핀과 할 일만 그 언어의 주석과 정의로 적는다 */
function generateOutline(blueprint: BuildBlueprint): string {
  const { platform, behavior, pinAssignments: pins, loopSteps } = blueprint.firmware;
  const lang = codeLang(platform);
  const c = lang === "c" ? "//" : "#";
  const one = (t: string) => t.replace(/[\r\n]+/g, " ");
  const name = (symbol: string) => `PIN_${identifier(symbol).toUpperCase()}`;
  return [
    `${c} Generated by 달그락 대장간. Verify wiring before applying power.`,
    `${c} Target: ${one(blueprint.board)} (${one(platform)})`,
    `${c} Behavior: ${one(behavior)}`,
    `${c} 달그락이 모르는 코드 방식이라 핀과 할 일만 적었어요. 나머지는 직접 써요.`,
    "",
    ...pins.map((p) => (lang === "c" ? `#define ${name(p.symbol)} ${p.pin} // ${one(roleLabel(p.role))}` : `${name(p.symbol)} = ${p.pin}  # ${one(roleLabel(p.role))}`)),
    "",
    `${c} 할 일`,
    ...loopSteps.map((step, i) => `${c} ${i + 1}. ${one(step)}`),
    ""
  ].join("\n");
}
const startCode = (blueprint: BuildBlueprint): string => {
  const { platform } = blueprint.firmware;
  return platform === "arduino" ? generateFirmware(blueprint) : knownPlatform(platform) ? generatePython(blueprint) : generateOutline(blueprint);
};

function generateFirmware(blueprint: BuildBlueprint): string {
  if (!gripTemplate(blueprint)) return generateSkeleton(blueprint);
  const pins = blueprint.firmware.pinAssignments;
  const servos = pins.filter((item) => item.role === "servo");
  const inputs = pins.filter((item) => item.role === "digital_input" || item.role === "analog_input");
  const outputs = pins.filter((item) => ["digital_output", "pwm_output"].includes(item.role));
  const lines = [
    "// Generated by 달그락 대장간. Verify wiring before applying power.",
    `// Target: ${blueprint.board}`,
    `// Behavior: ${blueprint.firmware.behavior}`,
    ...(servos.length ? ["#include <Servo.h>"] : []),
    ""
  ];
  for (const pin of pins) lines.push(`const int PIN_${identifier(pin.symbol).toUpperCase()} = ${pin.role === "analog_input" ? `A${pin.pin}` : pin.pin};`);
  for (const servo of servos) lines.push(`Servo servo_${identifier(servo.symbol)};`);
  lines.push("", "void setup() {", "  Serial.begin(115200);");
  for (const pin of pins) {
    const name = `PIN_${identifier(pin.symbol).toUpperCase()}`;
    if (pin.role === "digital_input") lines.push(`  pinMode(${name}, INPUT_PULLUP);`);
    if (pin.role === "digital_output" || pin.role === "pwm_output") lines.push(`  pinMode(${name}, OUTPUT);`);
    if (pin.role === "servo") lines.push(`  servo_${identifier(pin.symbol)}.attach(${name});`);
  }
  lines.push("}", "", "bool gripping = false;", "int currentServoAngle = 20;", "unsigned long lastCaptureMs = 0;", "unsigned long cameraPulseStartedMs = 0;", "bool cameraPulseActive = false;", "const int GRIP_ON_THRESHOLD = 600;", "const int GRIP_OFF_THRESHOLD = 450;", "", "void loop() {");
  if (inputs.length) {
    const input = inputs[0];
    const read = input.role === "analog_input" ? "analogRead" : "digitalRead";
    const readExpression = `${read}(PIN_${identifier(input.symbol).toUpperCase()})`;
    lines.push(`  const int inputValue = ${input.role === "digital_input" ? `(${readExpression} == LOW ? 1023 : 0)` : readExpression};`, "  Serial.println(inputValue);");
  } else lines.push("  const int inputValue = 0;");
  lines.push("  if (inputValue >= GRIP_ON_THRESHOLD) gripping = true;", "  else if (inputValue <= GRIP_OFF_THRESHOLD) gripping = false;", "  const int targetAngle = gripping ? 150 : 20;", "  if (currentServoAngle < targetAngle) currentServoAngle++;", "  else if (currentServoAngle > targetAngle) currentServoAngle--;");
  for (const output of outputs) {
    const name = `PIN_${identifier(output.symbol).toUpperCase()}`;
    if (/CAM/i.test(output.symbol)) lines.push("  if (!cameraPulseActive && millis() - lastCaptureMs >= 5000) {", `    digitalWrite(${name}, HIGH);`, "    cameraPulseActive = true;", "    cameraPulseStartedMs = millis();", "  }", "  if (cameraPulseActive && millis() - cameraPulseStartedMs >= 100) {", `    digitalWrite(${name}, LOW);`, "    cameraPulseActive = false;", "    lastCaptureMs = millis();", "  }");
    else lines.push(output.role === "pwm_output" ? `  analogWrite(${name}, gripping ? 180 : 20);` : `  digitalWrite(${name}, gripping ? HIGH : LOW);`);
  }
  servos.forEach((servo, index) => lines.push(`  servo_${identifier(servo.symbol)}.write(${index % 2 === 0 ? "currentServoAngle" : "180 - currentServoAngle"});`));
  for (const step of blueprint.firmware.loopSteps) lines.push(`  // ${step.replace(/[\r\n]+/g, " ")}`);
  lines.push("  delay(50);", "}", "");
  return lines.join("\n");
}

const num = (value: number) => Number(value.toFixed(2));
function scadPart(part: ShapePart): string {
  const [x, y, z] = part.position.map(num);
  const [sx, sy, sz] = part.size.map(num);
  const body = part.primitive === "box" ? `translate([${num(x - sx / 2)}, ${num(y - sy / 2)}, ${z}]) cube([${sx}, ${sy}, ${sz}]);`
    : part.primitive === "sphere" ? `translate([${x}, ${y}, ${num(z + sz / 2)}]) scale([${sx}, ${sy}, ${sz}]) sphere(d=1);`
    : part.primitive === "cylinder" ? `translate([${x}, ${y}, ${z}]) scale([${sx}, ${sy}, 1]) cylinder(h=${sz}, d=1);`
    : `translate([${x}, ${y}, ${z}]) scale([${sx}, ${sy}, 1]) cylinder(h=${sz}, d1=1, d2=0);`;
  // 파일로 된 모양은 제 파일이 있다. 여기서는 감싸는 상자를 비치게(%) 그려 자리만 보인다
  const c = [x, y, num(z + sz / 2)], turn = turned(part.rotation) ? `translate([${c.join(", ")}]) rotate([${part.rotation!.map(num).join(", ")}]) translate([${c.map((v) => num(-v)).join(", ")}]) ` : "";
  return `  // ${part.name.replace(/[\r\n]/g, " ")}\n  ${part.mesh ? "%" : ""}${turn}${body}`;
}

// A hole through the wall where a port, camera, screen or button shows.
function scadCutout(feature: ProductFeature): string {
  const [x, y, z] = feature.position.map(num);
  const [a, b] = feature.size.map(num);
  const depth = 12;
  const dims: Record<ProductFeature["facing"], [number, number, number]> = { front: [a, depth, b], back: [a, depth, b], left: [depth, a, b], right: [depth, a, b], top: [a, b, depth], bottom: [a, b, depth] };
  const [sx, sy, sz] = dims[feature.facing];
  return `  // ${feature.name.replace(/[\r\n]/g, " ")} 구멍\n  translate([${num(x - sx / 2)}, ${num(y - sy / 2)}, ${num(z - sz / 2)}]) cube([${sx}, ${sy}, ${sz}]);`;
}

function generateScad(blueprint: BuildBlueprint, features: ProductFeature[] = []): string {
  const { widthMm: w, depthMm: d, heightMm: h, wallMm: wall } = blueprint.enclosure;
  if (blueprint.shape?.length) {
    const holes = features.filter((f) => f.kind !== "other").map(scadCutout);
    return `// Generated by 달그락 대장간\n// Outer form from the described shape; the inner cube is the electronics bay.\n// Verify all physical dimensions before printing.\n$fn = 48;\nw = ${w}; d = ${d}; h = ${h}; wall = ${wall};\n// Front is -y. The numbers below use the design frame (front = +y), so the whole shape is mirrored once.\nmirror([0, 1, 0]) difference() {\n union() {\n${blueprint.shape.map(scadPart).join("\n")}\n }\n  translate([-(w/2-wall), -(d/2-wall), wall]) cube([w-2*wall, d-2*wall, h-2*wall]);\n${holes.join("\n")}\n}\n`;
  }
  return `// Generated by 달그락 대장간\n// Open-top enclosure mockup; verify all physical dimensions before printing.\n$fn = 48;\nw = ${w}; d = ${d}; h = ${h}; wall = ${wall};\ndifference() {\n  cube([w, d, h], center=false);\n  translate([wall, wall, wall]) cube([w-2*wall, d-2*wall, h], center=false);\n}\n// board placeholder\ncolor("seagreen") translate([w*0.2, d*0.2, wall]) cube([w*0.6, d*0.6, 2]);\n`;
}

function generateCircuitMarkdown(blueprint: BuildBlueprint, checks: RuleCheck[]): string {
  const components = blueprint.components.map((item) => `| ${item.ref} | ${item.type} | ${item.valueOrModel} | ${item.reason} |`).join("\n");
  const nets = blueprint.nets.map((net) => `| ${net.name} | ${net.kind} | ${net.members.join(", ")} |`).join("\n");
  const verdicts = checks.map((check) => `- **${check.id}**: ${check.verdict} — ${check.message}`).join("\n");
  const unitsText = hasUnits(blueprint) ? `\n\n## 장치\n\n${blueprint.units!.map((u) => `- **${u.name}** (${u.id})${u.count > 1 ? ` × ${u.count}대` : ""}: ${u.board} · ${u.role} · 부품 ${u.refs.join(", ")}`).join("\n")}${blueprint.links?.length ? `\n\n## 장치 사이 연결\n\n${blueprint.links.map((l) => `- ${l.from} ↔ ${l.to}: ${linkLabel(l.kind)}${l.signals.length ? ` · 신호선 ${l.signals.map((x) => x.net).join(", ")}` : ""}${l.levelShifter ? ` · 레벨 변환 ${l.levelShifter}` : ""}${l.note ? ` · ${l.note}` : ""}`).join("\n")}` : ""}` : "";
  return `# ${blueprint.title}\n\n전원: ${blueprint.supplyVoltage} V · 보드: ${hasUnits(blueprint) ? blueprint.units!.map((u) => u.board).join(" + ") : blueprint.board}${unitsText}\n\n## 부품\n\n| Ref | 종류 | 값/모델 | 이유 |\n|---|---|---|---|\n${components}\n\n## Net\n\n| 이름 | 종류 | 연결 |\n|---|---|---|\n${nets}\n\n## 결정론적 검사\n\n${verdicts}\n`;
}

type EvaluatorCompact = z.infer<typeof EvaluatorCompactSchema>;

function expandEvaluator(compact: EvaluatorCompact, checks: RuleCheck[], blueprint: BuildBlueprint): EvaluatorReport {
  const value: EvaluatorReport = {
    summary: compact.summary,
    hw: { verdict: compact.hwVerdict, findings: compact.hwFinding ? [compact.hwFinding] : [], requiredMeasurements: compact.measurement ? [compact.measurement] : [] },
    sw: { verdict: compact.swVerdict, findings: compact.swFinding ? [compact.swFinding] : [], requiredRuns: compact.firmwareRun ? [compact.firmwareRun] : [] }
  };
  if (checks.some((check) => check.id === "CAMERA_VOLTAGE_DOMAIN" && check.verdict === "unknown")) {
    value.hw.requiredMeasurements.push("카메라 모듈의 정확한 모델/전원 핀 허용치를 확인하고, 전원 인가 후 LS1.LV_OUT-GND를 DC전압 모드로 측정해 HIGH가 3.2~3.4V인지 알려주세요.");
  }
  if (blueprint.components.some((item) => /servo|SG90/i.test(item.valueOrModel))) {
    value.hw.requiredMeasurements.push("서보 2개가 동시에 움직일 때 PS1.OUT-GND를 DC전압 모드로 측정해 4.75~5.25V가 유지되는지 알려주세요. 4.5V 미만이면 서보 전원을 분리해야 합니다.");
  }
  return value;
}

// 회로 한 장에 받는 연결 줄(net) 수의 한도. 입력 크기를 묶어 두는 값이고 전기적인 뜻은 없다.
// 한도 값은 lib/limits.ts에 있다(2026-12-25에 40줄 → 64줄). 24줄이던 것을 40줄로 올렸다(2026-12-07): 라즈베리파이 5 로봇(전원 스위치·모터 드라이버·엔코더 모터 둘·I2S 앰프·서보 드라이버·카메라·USB 마이크)이
// 30줄이라서, 24줄 한도가 이런 설계를 통째로 넣지 못하게 막고 있었다. 40핀 헤더(GPIO 26개 + 전원 줄)를 다 써도 40줄 안이다.
// 회로 그림은 줄 수에 맞춰 높이가 늘고 색은 돌려 쓰므로(app/artifact-views.tsx, app/circuit-parts.tsx) 그리는 쪽에 고정 한도가 없다.
// mcp-tools.ts의 submit_circuit 입력 설명(maxItems)도 같은 값이어야 한다.
export { MAX_NETS };
const ExplicitCircuitSchema = z.object({
  components: z.array(z.object({ ref: z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,15}$/), type: z.string().min(1).max(40), valueOrModel: z.string().min(1).max(200), reason: z.string().min(1).max(400), connection: z.string().trim().min(1).max(60), catalogId: z.string().max(60).optional() }).strict()).min(1).max(MAX_COMPONENTS),
  nets: z.array(z.object({ name: z.string().min(1).max(40), kind: z.enum(["power", "ground", "signal"]), members: z.array(z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,15}\.[A-Za-z0-9_+\-/.()]{1,20}$/)).min(2).max(MAX_NET_MEMBERS) }).strict()).min(1).max(MAX_NETS)
}).strict();
const ConnectorBlueprintSchema = BlueprintSeedSchema.extend({
  // 부품과 배선을 직접 적은 회로에는 예전 견본의 칸(센서·움직임·카메라 하나씩, 상자 크기)이 필요 없다
  sensor: BlueprintSeedSchema.shape.sensor.optional(),
  actuator: BlueprintSeedSchema.shape.actuator.optional(),
  camera: BlueprintSeedSchema.shape.camera.optional(),
  enclosure: BlueprintSeedSchema.shape.enclosure.optional(),
  // 장치(units)마다 적었으면 맨 위의 동작·핀·단계는 첫 장치의 것을 쓴다
  behavior: BlueprintSeedSchema.shape.behavior.optional(),
  pinAssignments: BlueprintSeedSchema.shape.pinAssignments.optional(),
  loopSteps: BlueprintSeedSchema.shape.loopSteps.optional(),
  assumptions: BlueprintSeedSchema.shape.assumptions.optional(),
  humanChecks: BlueprintSeedSchema.shape.humanChecks.optional(),
  components: ExplicitCircuitSchema.shape.components.optional(),
  nets: ExplicitCircuitSchema.shape.nets.optional(),
  shape: z.array(ShapePartSchema).max(MAX_SHAPES).transform((list) => list.map((s) => ({ ...s, primitive: s.primitive ?? "box" as const, size: s.size ?? [10, 10, 10] as [number, number, number] }))).optional(),
  platform: z.string().trim().min(1).max(60).optional(),
  // 코드가 올라가는 장치가 여럿일 때(보드 여러 개, 같은 장치 여러 대)와 장치 사이 연결. lib/units.ts
  units: z.array(UnitInputSchema).min(1).max(MAX_UNITS).optional(),
  links: z.array(LinkInputSchema).max(MAX_LINKS).optional()
});

export { platformFor };

function generatePython(blueprint: BuildBlueprint): string {
  const pins = blueprint.firmware.pinAssignments;
  const linux = blueprint.firmware.platform === "linux";
  const name = (symbol: string) => identifier(symbol).toUpperCase();
  const lines = [
    "# Generated by 달그락 대장간. Verify wiring before applying power.",
    `# Target: ${blueprint.board} (${linux ? "Raspberry Pi OS · Python 3 · gpiozero" : "MicroPython"})`,
    `# Behavior: ${blueprint.firmware.behavior.replace(/[\r\n]+/g, " ")}`,
    linux ? "from gpiozero import Button, LED, PWMLED, AngularServo, MCP3008" : "from machine import Pin, PWM, ADC",
    "import time",
    ""
  ];
  for (const pin of pins) {
    if (!knownRole(pin.role)) { lines.push(`# ${name(pin.symbol)}: ${pin.pin}번 핀 · 쓰임 '${pin.role.replace(/[\r\n]+/g, " ")}'. 이 쓰임의 코드는 달그락이 만들지 못해서 직접 써요.`); continue; }
    if (linux) {
      if (pin.role === "digital_input") lines.push(`${name(pin.symbol)} = Button(${pin.pin})  # BCM ${pin.pin}, 내부 풀업`);
      else if (pin.role === "digital_output") lines.push(`${name(pin.symbol)} = LED(${pin.pin})`);
      else if (pin.role === "pwm_output") lines.push(`${name(pin.symbol)} = PWMLED(${pin.pin})`);
      else if (pin.role === "servo") lines.push(`${name(pin.symbol)} = AngularServo(${pin.pin}, min_angle=0, max_angle=180)`);
      else lines.push(`# ${name(pin.symbol)}: 라즈베리파이에는 아날로그 입력이 없어요. MCP3008 같은 ADC 칩이 필요해요.`);
    } else {
      if (pin.role === "digital_input") lines.push(`${name(pin.symbol)} = Pin(${pin.pin}, Pin.IN, Pin.PULL_UP)`);
      else if (pin.role === "digital_output") lines.push(`${name(pin.symbol)} = Pin(${pin.pin}, Pin.OUT)`);
      else if (pin.role === "pwm_output" || pin.role === "servo") lines.push(`${name(pin.symbol)} = PWM(Pin(${pin.pin}))${pin.role === "servo" ? `\n${name(pin.symbol)}.freq(50)` : ""}`);
      else lines.push(`${name(pin.symbol)} = ADC(Pin(${pin.pin}))`);
    }
  }
  lines.push("", "while True:");
  for (const step of blueprint.firmware.loopSteps) lines.push(`    # ${step.replace(/[\r\n]+/g, " ")}`);
  lines.push("    time.sleep(0.05)", "");
  return lines.join("\n");
}

function solderCheck(blueprint: BuildBlueprint, profile?: MakerProfile | null): RuleCheck {
  const soldered = blueprint.components.filter((item) => item.connection === "solder").map((item) => item.ref);
  const skill = profile?.solderingSkill ?? "unanswered";
  if (!soldered.length) return { id: "SOLDER_SKILL", verdict: "pass", message: "납땜 없이 연결하는 구성입니다." };
  if (skill === "comfortable") return { id: "SOLDER_SKILL", verdict: "pass", message: `납땜 부품 ${soldered.join(", ")}: 사용자가 납땜에 익숙합니다.` };
  return { id: "SOLDER_SKILL", verdict: "unknown", message: `납땜이 필요한 부품 ${soldered.join(", ")}이 있어요. 납땜 연습 단계를 먼저 하거나, 핀 납땜 완료 제품·Qwiic/Grove 대체품, 메이커스페이스 도움을 검토해주세요.` };
}

// The AI (connector, helper app or the web AI tool loop) designs; the server
// takes the submitted seed and review, then runs the deterministic wiring,
// firmware, CAD and rule checks. Deterministic fails still block "ready".

/** 장치 하나의 코드를 만들 때 쓰는 회로: 보드와 핀 배치만 그 장치의 것으로 바꾼다 */
function blueprintOfUnit(blueprint: BuildBlueprint, unit: DesignUnit): BuildBlueprint {
  return { ...blueprint, board: unit.board, firmware: { platform: unit.platform, behavior: unit.firmware.behavior, pinAssignments: unit.firmware.pinAssignments, loopSteps: unit.firmware.loopSteps } };
}

/** 장치의 시작 코드. 같은 장치 여러 대면 번호 파일(unit_config)을 읽고, 이어진 장치를 주석으로 적는다 */
function unitFirmware(blueprint: BuildBlueprint, unit: DesignUnit): string {
  const base = startCode(blueprintOfUnit(blueprint, unit));
  if (!hasUnits(blueprint)) return base;
  const c = codeLang(unit.platform) === "arduino" || codeLang(unit.platform) === "c" ? "//" : "#";
  const name = (id: string) => EXTERNAL_LABEL[id] ?? blueprint.units?.find((u) => u.id === id)?.name ?? id;
  const mine = (blueprint.links ?? []).filter((l) => l.from === unit.id || l.to === unit.id);
  const head = [
    `${c} 장치: ${unit.name} (${unit.id})${unit.count > 1 ? ` · 같은 코드를 ${unit.count}대에 올려요` : ""}`,
    ...mine.map((l) => `${c} 이어진 곳: ${name(l.from === unit.id ? l.to : l.from)} · ${linkLabel(l.kind)}. 주고받는 줄은 데이터 약속(작업대의 contract 파일)을 따라요.`)
  ];
  const lines = base.split("\n");
  const at = lines.findIndex((l) => /^(\/\/|#) Behavior:/.test(l)) + 1;
  lines.splice(at, 0, ...head);
  let text = lines.join("\n");
  if (unit.instances.length) {
    if (unit.platform === "arduino") text = text.replace("\nvoid setup() {\n  Serial.begin(115200);", "\nvoid setup() {\n  Serial.begin(115200);\n  Serial.print(\"unit=\");\n  Serial.println(UNIT.id);").replace(/\n\n(?=const int |void setup\(\))/, "\n#include \"unit_config.h\"\n\n");
    else if (knownPlatform(unit.platform)) text = text.replace("import time\n", "import time\nfrom unit_config import UNIT\n\nprint(\"unit=\" + UNIT[\"id\"])\n");
  }
  return text;
}

const PLATFORM_NOTE: Record<string, string> = {
  linux: "라즈베리파이(리눅스)라 .ino 대신 Python(gpiozero) 시작 코드를 만들었어요. 이 파일은 핀(버튼·LED·부저)을 다루는 시작 코드예요. 운영체제 준비, 원격 접속, 켜지면 자동으로 도는 프로그램(서비스), 카메라·통신 프로그램의 시작 코드는 작업대의 '파일'에 설정 묶음으로 따로 있어요. 호스트 이름·켤 인터페이스·기기에서 돌릴 AI는 set_unit_setup으로 정하고, 프로그램의 나머지는 소프트웨어 명세(write_dev_spec)로 정해요.",
  micropython: "피코용 MicroPython 시작 코드(main.py)를 만들었어요. Arduino로 하려면 platform을 arduino로 다시 제출하세요.",
  arduino: "Arduino 프레임워크 보드라 .ino 코드를 만들었어요."
};

const platformNote = (platform: string) => PLATFORM_NOTE[platform] ?? `'${platform}' 방식이라 핀과 할 일만 적은 시작 파일을 만들었어요. 코드는 그 도구로 쓰고 올려요.`;

export function buildFromSubmission(seed: unknown, review: unknown, profile?: MakerProfile | null): BuildResult {
  const given = ConnectorBlueprintSchema.parse(seed) as Partial<BlueprintSeed> & { components?: BuildBlueprint["components"]; nets?: BuildBlueprint["nets"]; shape?: ShapePart[]; platform?: FirmwarePlatform; units?: UnitInput[]; links?: LinkInput[] };
  const { components: givenParts, nets, shape, platform, units: unitsIn, links: linksIn, ...rest } = given;
  const components = givenParts?.map((c) => (c.connection ? { ...c, connection: connectionId(c.connection) } : c));
  if (!components || !nets) {
    const missing = [["sensor", rest.sensor], ["actuator", rest.actuator], ["camera", rest.camera]].filter(([, v]) => !v).map(([k]) => k);
    if (missing.length) throw new UnitError(`부품(components)과 배선(nets)을 함께 적어 주세요. 간단한 견본 회로로 만들려면 ${missing.join(", ")}도 있어야 해요(없으면 '없음').`);
  }
  const first = unitsIn?.[0];
  if (!first && (!rest.behavior || !rest.loopSteps)) throw new UnitError("코드가 할 일(behavior)과 반복 단계(loopSteps)를 적어 주세요. 장치가 여럿이면 units에 장치마다 적어요.");
  const base = {
    ...rest, sensor: rest.sensor ?? "없음", actuator: rest.actuator ?? "없음", camera: rest.camera ?? "없음", enclosure: rest.enclosure ?? { ...UNKNOWN_SIZE },
    behavior: rest.behavior ?? first!.behavior, loopSteps: rest.loopSteps ?? first!.loopSteps,
    pinAssignments: (rest.pinAssignments ?? []).map((p) => ({ ...p, role: pinRole(p.role) })), assumptions: rest.assumptions ?? [], humanChecks: rest.humanChecks ?? []
  } as BlueprintSeed;
  // With an explicit parts list and wiring, Claude's circuit is used as given;
  // otherwise the seed expands into the standard first-mockup template.
  const expanded = components && nets
    ? { ...expandBlueprint(base), components, nets }
    : normalizeBlueprintWiring(expandBlueprint(base));
  const withShape: BuildBlueprint = { ...expanded, ...(shape?.length ? { shape } : {}), ...(rest.enclosure ? {} : { sizeUnknown: true as const }) };
  let blueprint: BuildBlueprint = { ...withShape, firmware: { ...withShape.firmware, platform: platformFor(withShape.board, platform) } };
  if (unitsIn?.length || linksIn?.length) {
    if (!components || !nets) throw new UnitError("장치(units)와 연결(links)을 쓰려면 실제 부품(components)과 배선(nets)을 함께 제출해야 해요. 장치의 보드와 신호선을 회로에서 찾아 검사하기 때문이에요.");
    if (!unitsIn?.length) throw new UnitError("연결(links)만 있고 장치(units)가 없어요. 이어지는 장치들을 units에 먼저 적어 주세요.");
    const { units, links } = normalizeUnits(components, nets, unitsIn, linksIn ?? []);
    // 맨 위의 보드·핀 배치는 첫 장치의 것으로 둔다(장치를 모르는 예전 화면과 검사가 첫 장치를 읽는다)
    blueprint = { ...blueprintOfUnit(blueprint, units[0]), units, links };
  }
  const units = unitsOf(blueprint);
  const multi = hasUnits(blueprint);
  const code = units.map((unit) => ({ unit, text: unitFirmware(blueprint, unit) }));
  const scad = generateScad(blueprint);
  // 기존 규칙 + 배선 검사기(module-wiring-lint). 겹치는 것은 한 번만 (lib/checkers/wiring.ts)
  const ruleChecks: RuleCheck[] = components && nets ? circuitRuleChecks(blueprint) : [];
  const platformCheck: RuleCheck = { id: "FIRMWARE_PLATFORM", verdict: "pass", severity: "info", message: multi ? units.map((u) => `${u.name}(${u.board}): ${platformNote(u.platform)}`).join("\n") : platformNote(blueprint.firmware.platform) };
  const unitFwChecks = code.flatMap(({ unit, text }) => unit.platform !== "arduino" ? [] : firmwareChecks(text, blueprintOfUnit(blueprint, unit)).map((c) => multi ? { ...c, id: `${c.id}:${unit.id}`, message: `${unit.name}: ${c.message}` } : c));
  const checks = [...deterministicChecks(blueprint), solderCheck(blueprint, profile), ...ruleChecks, ...linkChecks(blueprint), ...freeValueChecks(blueprint), platformCheck, ...unitFwChecks, ...scadChecks(scad, blueprint)];
  const evaluator = expandEvaluator(EvaluatorCompactSchema.parse(review), checks, blueprint);
  const now = new Date().toISOString();
  const artifact = (kind: ProjectArtifact["kind"], filename: string, mimeType: string, content: string, unitId?: string): ProjectArtifact => ({ id: randomUUID(), kind, filename, mimeType, content, createdAt: now, ...(unitId ? { unitId } : {}) });
  const artifacts = [
    artifact("circuit", "circuit-plan.md", "text/markdown; charset=utf-8", generateCircuitMarkdown(blueprint, checks)),
    // 장치마다 코드 파일 하나. 같은 장치 여러 대면 한 대마다 다른 값을 담는 파일이 하나 더 있다
    ...code.flatMap(({ unit, text }) => {
      const config = multi ? instanceConfig(unit) : null;
      return [
        artifact("firmware", firmwareFilename(blueprint, unit), "text/plain; charset=utf-8", text, multi ? unit.id : undefined),
        ...(config ? [artifact("firmware", `${unitDir(blueprint, unit)}${config.name}`, "text/plain; charset=utf-8", config.content, unit.id)] : [])
      ];
    })
  ];
  return { status: buildStatus(checks, evaluator), blueprint, checks, evaluator, artifacts, createdAt: now };
}

export const blockingChecks = (build: BuildResult | null | undefined) => (build?.checks ?? []).filter((check) => check.severity === "blocked");

// The settled product form, when there is one, gives the CAD its outer shape.
export function approvedCad(build: BuildResult, form?: { shape: ShapePart[]; features: ProductFeature[] }): BuildResult {
  const now = new Date().toISOString();
  const blueprint = form?.shape.length ? { ...build.blueprint, shape: form.shape } : build.blueprint;
  const cad: ProjectArtifact = { id: randomUUID(), kind: "cad", filename: "enclosure-mockup.scad", mimeType: "text/plain; charset=utf-8", content: generateScad(blueprint, form?.features ?? []), createdAt: now };
  return { ...build, blueprint, artifacts: [...build.artifacts.filter((artifact) => artifact.kind !== "cad"), cad] };
}
