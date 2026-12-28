import { checkWiring, profiles, RULES, type FirmwarePin, type FirmwareUse, type Net, type Part, type Pin, type PinRole, type WiringInput } from "@dalgeurak/wiring-lint";
import type { BuildBlueprint, RuleCheck } from "../project-types";
import { findCard, type CardPin, type PartCard } from "../parts/catalog";
import { evaluateRules, resolvePin } from "../parts/rules";
import { breadCapacity, breadFit } from "../build-guide/breadboard";
import { report } from "./severity";
import { hasUnits, legacyBoardRef, unitsOf } from "../units";
import type { CheckerReport, DesignFinding } from "./types";
import { CHECKER_VERSION } from "./version";

// 회로(build.blueprint)와 부품 카드 → module-wiring-lint 입력.
// 바탕은 검사기 저장소의 참고 어댑터(test/vibe-forge-adapter.ts)다. 카드에 없는 값은 넣지 않는다:
// 모르는 값은 검사기가 skipped로 돌려준다.

const FAMILY: Record<string, NonNullable<Part["board"]>["family"]> = {
  "esp32-devkit-v1": "esp32", "xiao-esp32s3-sense": "esp32-s3", "m5stack-atoms3-lite": "esp32-s3",
  "arduino-uno-r3": "avr", "arduino-nano": "avr", "raspberry-pi-pico": "rp2040",
  "xiao-esp32c3": "esp32-c3", "esp32-c3-supermini": "esp32-c3",
  // 리눅스 보드와 nRF52840은 검사기에 칩 자료가 없다. "other"로 넘겨 칩별 규칙(부팅 핀 등)을 건너뜀으로 둔다
  "raspberry-pi-zero-2-w": "other", "raspberry-pi-5": "other", "xiao-nrf52840-sense": "other"
};

// 카드가 "signal"·"passive"로만 적은 핀의 방향. 근거는 각 카드의 warnings 글(예: HX711 "DT·SCK 신호 전압은 VCC를 따라가요").
const KNOWN: Record<string, Record<string, PinRole[]>> = {
  "hx711-module": { DT: ["digital-out"], SCK: ["digital-in"], "E+": ["bridge-exc+"], "E-": ["bridge-exc-"], "A+": ["bridge-sig+"], "A-": ["bridge-sig-"], "B+": ["bridge-sig+"], "B-": ["bridge-sig-"] },
  "loadcell-bar-5kg": { RED: ["bridge-exc+"], BLK: ["bridge-exc-"], WHT: ["bridge-sig-"], GRN: ["bridge-sig+"] },
  "hc-sr04": { Trig: ["digital-in"], Echo: ["digital-out"] },
  "led-5mm": { A: ["anode"], C: ["cathode"] }
};
// 연결하지 않으면 동작하지 않는 핀 (카드 warnings: "B−·B+는 두 번째 로드셀용이에요. 하나만 쓰면 비워 둬요")
const REQUIRED: Record<string, string[]> = { "hx711-module": ["VCC", "GND", "DT", "SCK", "E+", "E-", "A+", "A-"], "loadcell-bar-5kg": ["RED", "BLK", "WHT", "GRN"] };

function pinFromCard(card: PartCard, p: CardPin, isBoard: boolean): Pin {
  const known = KNOWN[card.id]?.[p.name];
  const roles: PinRole[] = [];
  let voltage: number | undefined;
  // 자기 전압 범위가 따로 적힌 전원 핀(모터 드라이버의 로직 전원, 엔코더 전원)은 부품 전체 범위와 견주면 틀린 결과가 나온다.
  // 검사기에는 "unknown"으로 넘겨 건너뜀으로 두고, 이 핀의 전압은 lib/parts/rules.ts가 핀별 범위로 검사한다.
  const ownRange = !isBoard && (p.minV != null || p.maxV != null);
  if (known) roles.push(...known);
  else if (ownRange) roles.push("unknown");
  else for (const r of p.roles) {
    if (r === "power_in") roles.push("power-in");
    else if (r === "power_5v") { if (isBoard) { roles.push("power-out"); voltage = 5; } else roles.push("power-in"); }
    else if (r === "power_3v3") { if (isBoard) { roles.push("power-out"); voltage = 3.3; } else roles.push("power-in"); }
    else if (r === "ground") roles.push("ground");
    else if (r === "gpio") roles.push("gpio");
    else if (r === "analog") roles.push(isBoard ? "adc" : "analog-out");
    else if (r === "pwm") roles.push(isBoard ? "pwm" : "pwm-in");
    else if (r === "i2c_sda") roles.push("i2c-sda");
    else if (r === "i2c_scl") roles.push("i2c-scl");
    else if (r === "passive") roles.push("passive");
    // spi·uart·signal: 카드에 방향이 없다. 모듈 핀이면 "unknown"으로 넘겨 검사기가 건너뜀으로 보낸다(통과로 보지 않게)
  }
  if (!known && !isBoard && !roles.length && p.roles.some((r) => r === "signal" || r === "spi" || r === "uart")) roles.push("unknown");
  const pin: Pin = { name: p.name, roles };
  if (p.aliases?.length) pin.aliases = p.aliases;
  if (voltage != null) pin.voltage = voltage;
  if (p.internal) pin.internal = true;
  if (isBoard && card.board) {
    if (roles.includes("gpio") && card.board.ioAbsoluteMaxMa != null) pin.maxCurrentMa = card.board.ioAbsoluteMaxMa;
    if (voltage === 3.3 && card.board.rail3v3MaxMa != null) pin.maxCurrentMa = card.board.rail3v3MaxMa;
    if (voltage === 5 && card.board.rail5vMaxMa != null) pin.maxCurrentMa = card.board.rail5vMaxMa;
  }
  if (REQUIRED[card.id]?.includes(p.name)) pin.required = true;
  return pin;
}

function kindOf(card: PartCard): Part["kind"] {
  if (card.type === "board") return "board";
  if (card.needsSeriesResistor) return "led";
  if (card.id === "resistor") return "resistor";
  if (card.id === "drv8833-driver" || card.id === "tb6612fng-driver" || card.id === "drv2605l-haptic") return "motor-driver";
  if (card.id.startsWith("diode-")) return "diode";
  if (card.id === "mcp73831-charger") return "charger";
  if (card.isMotor) return "motor";
  if (card.id === "hx711-module") return "load-cell-amp";
  if (card.id === "loadcell-bar-5kg") return "load-cell";
  if (/18650|lipo/.test(card.id)) return "battery";
  if (card.id === "tp4056-protected") return "charger";
  if (card.type === "display") return "display";
  if (card.type === "sensor") return "sensor";
  if (card.type === "input") return card.id.includes("switch") ? "switch" : "module";
  if (card.type === "audio" && card.id.includes("buzzer")) return "buzzer";
  return "module";
}

// 검사기가 출처를 확인해 둔 보드·모듈 자료(profiles). 카드에 비어 있는 값만 여기서 채운다
// (예: ATOMS3 Lite 3V3 한계 1500mA = SY8089 2A − 칩 몫 500mA, ESP32-S3 GPIO 합계 1500mA·LOW 0.495V@28mA).
// 핀 이름·위치는 카드를 따른다. 근거는 검사기 profiles.ts의 notes에 있다.
const PROFILE: Record<string, (ref: string) => Part> = {
  "m5stack-atoms3-lite": profiles.atomS3Lite, "esp32-devkit-v1": profiles.esp32Devkit, "arduino-uno-r3": profiles.arduinoUnoR3,
  "raspberry-pi-pico": profiles.raspberryPiPico, "hx711-module": profiles.hx711Module
};

function withProfile(part: Part, card: PartCard): Part {
  const make = PROFILE[card.id];
  if (!make) return part;
  const prof = make(part.ref);
  const out: Part = { ...part, notes: [...(part.notes ?? []), `값이 비어 있으면 module-wiring-lint profiles.${make.name}의 출처 있는 값을 썼어요`] };
  if (prof.board) out.board = { ...prof.board, ...(part.board ?? {}) };
  if (out.fiveVoltTolerant === undefined && prof.fiveVoltTolerant !== undefined) out.fiveVoltTolerant = prof.fiveVoltTolerant;
  if (out.logicVolts === undefined && prof.logicVolts !== undefined) out.logicVolts = prof.logicVolts;
  if (!out.supplyRange && prof.supplyRange) out.supplyRange = prof.supplyRange;
  if (!out.current && prof.current) out.current = prof.current;
  if (!out.bridgeAmp && prof.bridgeAmp) out.bridgeAmp = prof.bridgeAmp;
  out.pins = part.pins.map((pin) => {
    const pp = prof.pins.find((x) => x.name === pin.name || x.aliases?.includes(pin.name));
    return pp?.maxCurrentMa != null && pin.maxCurrentMa == null ? { ...pin, maxCurrentMa: pp.maxCurrentMa } : pin;
  });
  return out;
}

export function cardToPart(card: PartCard, ref: string, valueOrModel = ""): Part {
  return withProfile(cardToPartOnly(card, ref, valueOrModel), card);
}

function cardToPartOnly(card: PartCard, ref: string, valueOrModel = ""): Part {
  const isBoard = card.type === "board";
  const kind = kindOf(card);
  const part: Part = { ref, kind, model: card.model, pins: card.pins.map((p) => pinFromCard(card, p, isBoard)), notes: [`vibe-forge part card ${card.id}`] };
  if (card.voltageMin != null || card.voltageMax != null) part.supplyRange = { ...(card.voltageMin != null ? { min: card.voltageMin } : {}), ...(card.voltageMax != null ? { max: card.voltageMax } : {}) };
  if (card.logicVoltage != null) part.logicVolts = card.logicVoltage;
  if (card.id === "hx711-module") part.logicFollowsSupply = true;
  if (isBoard) {
    if (card.board?.ioTolerates5V != null) part.fiveVoltTolerant = card.board.ioTolerates5V;
    const family = FAMILY[card.id];
    part.board = { ...(family ? { family } : {}), ...(family?.startsWith("esp32") ? { anyPinMux: true } : family === "avr" ? { anyPinMux: false } : {}), ...(card.board?.ioTotalMaxMa != null ? { totalGpioCurrentMa: card.board.ioTotalMaxMa } : {}) };
  }
  if (card.typicalCurrentMa != null || card.maxCurrentMa != null) part.current = { ...(card.typicalCurrentMa != null ? { typicalMa: card.typicalCurrentMa } : {}), ...(card.maxCurrentMa != null ? { maxMa: card.maxCurrentMa } : {}) };
  if (card.i2cAddresses.length) part.i2c = { addresses: card.i2cAddresses };
  if (card.isMotor && card.interface.includes("PWM") && kind === "motor") { part.hasDriver = true; part.flybackBuiltIn = true; }
  if (kind === "resistor") {
    const m = valueOrModel.match(/(\d+(?:\.\d+)?)\s*(k|K|M)?\s*(Ω|ohm|옴)/);
    if (m) part.resistor = { ohms: Number(m[1]) * (m[2] ? (m[2] === "M" ? 1e6 : 1e3) : 1) };
  }
  return part;
}

const FW: Record<string, FirmwareUse> = { digital_output: "digital-out", digital_input: "digital-in", analog_input: "adc", pwm_output: "pwm", servo: "pwm" };
const FW_FREE: FirmwareUse[] = ["dac", "i2c-sda", "i2c-scl", "uart-tx", "uart-rx", "spi-sck", "spi-mosi", "spi-miso", "spi-cs", "onewire"];
/** 자유롭게 적은 쓰임도 검사기가 아는 이름과 같으면 그대로 검사한다(i2c_sda → i2c-sda). 모르는 쓰임은 undefined */
export const firmwareUse = (role: string): FirmwareUse | undefined => FW[role] ?? FW_FREE.find((u) => u === role.toLowerCase().replace(/[\s_]+/g, "-"));

export type SupplyFacts = { kind?: "usb" | "battery" | "adapter"; maxCurrentMa?: number | null };
/** 부품 ref → 사람에게 보일 이름 (완성품 형태의 내부 부품 이름이 있으면 그것) */
export type Labels = Record<string, string>;

export function wiringInput(blueprint: BuildBlueprint, supplyFacts: SupplyFacts = {}, labels: Labels = {}): { input: WiringInput; notBuilt: string[] } {
  const notBuilt: string[] = [];
  const parts: Part[] = [];
  const used = (ref: string) => [...new Set(blueprint.nets.flatMap((n) => n.members).filter((m) => m.split(".")[0] === ref).map((m) => m.split(".").slice(1).join(".")))];
  for (const c of blueprint.components) {
    const card = findCard(c.catalogId);
    const label = labels[c.ref] ?? c.valueOrModel;
    if (card?.pins.length) { parts.push({ ...cardToPart(card, c.ref, c.valueOrModel), label }); continue; }
    // 카드가 없거나 핀이 없는 부품: 회로에 적힌 핀을 역할 "unknown"으로 넣는다(없는 핀이라고 잘못 막지 않게).
    // 검사기가 이 핀에 기대는 규칙을 skipped로 보내고, part-data-unknown(참고)으로 이름을 알려 준다.
    parts.push({ ref: c.ref, label, kind: card ? kindOf(card) : "other", model: card?.model ?? c.valueOrModel, pins: used(c.ref).map((name) => ({ name, roles: ["unknown"] })) });
  }
  // 코드가 쓰는 핀은 장치마다 그 장치의 보드에서 찾는다. 장치를 따로 적지 않은 예전 회로는 blueprint.board에 적힌 보드 하나다(못 찾으면 첫 보드)
  const firmware: FirmwarePin[] = [];
  const boards = parts.filter((p) => p.kind === "board");
  const multi = hasUnits(blueprint);
  const legacyRef = multi ? null : legacyBoardRef(blueprint);
  for (const unit of unitsOf(blueprint)) {
    if (!unit.firmware.pinAssignments.length) continue;
    const board = multi ? parts.find((p) => p.ref === unit.boardRef) : boards.find((p) => p.ref === legacyRef) ?? boards[0];
    if (!board) { notBuilt.push(multi ? `${unit.name}의 보드를 회로에서 찾지 못해 코드가 쓰는 핀과 배선을 맞춰 보지 못했어요.` : "보드가 없어서 펌웨어가 쓰는 핀과 배선을 맞춰 보지 못했어요."); continue; }
    // 부품 카드가 없는 보드(핀 정보 없음)는 핀 이름을 맞춰 볼 수 없다. 통과로 치지 않고 못 본 것으로 남긴다
    if (board.kind !== "board") { notBuilt.push(`${unit.name}(${unit.board})는 부품 카드가 없어 코드가 쓰는 핀이 그 보드에 있는지 확인하지 못했어요.`); continue; }
    for (const a of unit.firmware.pinAssignments) {
      const use = firmwareUse(a.role);
      if (!use) { notBuilt.push(`${multi ? `${unit.name} ` : ""}${a.symbol}: 핀의 쓰임 '${a.role}'은 모르는 값이라 배선과 맞는지 검사하지 않았어요.`); continue; }
      // 펌웨어 생성기(build-pipeline.ts)는 analog_input을 A<n>으로 쓴다 (Arduino analogRead(n) = An)
      const names = [...(a.role === "analog_input" ? [`A${a.pin}`] : []), `G${a.pin}`, `GPIO${a.pin}`, `D${a.pin}`, `GP${a.pin}`, `${a.pin}`, `IO${a.pin}`];
      const pinName = names.map((n) => board.pins.find((p) => p.name === n)?.name).find(Boolean) ?? `G${a.pin}`;
      firmware.push({ pin: `${board.ref}.${pinName}`, use, label: multi ? `${unit.name} ${a.symbol}` : a.symbol });
    }
  }
  // 핀 이름은 기존 규칙(lib/parts/rules.ts의 resolvePin)과 같은 눈으로 읽는다. 카드의 핀 이름이 GND.1·GND.2인 보드에 "GND"라고 적어도,
  // 3.3V를 3V3로 적어도 같은 핀이다. 검사기에는 카드에 적힌 이름으로 넘긴다(그러지 않으면 "없는 핀"으로 막혀 에이전트가 한 번 헛돈다).
  const canonical = (member: string) => {
    const [ref, ...rest] = member.split(".");
    const name = rest.join(".");
    const card = findCard(blueprint.components.find((c) => c.ref === ref)?.catalogId);
    if (!card?.pins.length || card.pins.some((p) => p.name === name || p.aliases?.includes(name))) return member;
    const hit = resolvePin(card, name);
    return hit ? `${ref}.${hit.name}` : member;
  };
  const nets: Net[] = blueprint.nets.map((n) => ({ name: n.name, kind: n.kind, members: n.members.map(canonical) }));
  // 전원의 종류·최대 전류는 회로에 없고 전원 계산(power.source)에 있다. 있으면 넣는다.
  const supply: WiringInput["supply"] = { kind: supplyFacts.kind ?? "usb", voltage: blueprint.supplyVoltage };
  if (supplyFacts.maxCurrentMa != null) supply.maxCurrentMa = supplyFacts.maxCurrentMa;
  return { input: { schema: "module-wiring-lint/1", parts, nets, firmware, supply }, notBuilt };
}

export function wiringReport(blueprint: BuildBlueprint, supplyFacts: SupplyFacts = {}, labels: Labels = {}): CheckerReport {
  const { input, notBuilt } = wiringInput(blueprint, supplyFacts, labels);
  const result = checkWiring(input, { locale: "ko" });
  // 엔코더가 달린 모터는 한 부품 안에 모터 선과 엔코더 신호선이 함께 있다. 검사기는 모터 부품의 어느 핀이든 보드 핀에 닿으면
  // "모터를 핀에 바로 이었다"고 보는데, 엔코더 출력(카드에 gpio로 적힌 핀)은 보드 핀에 잇는 것이 맞다. 그 경우만 뺀다.
  // 모터 선(M+·M−)을 보드 핀에 이은 것은 그대로 잡힌다.
  const encoderLine = (f: { ruleId: string; evidence: string }) => {
    if (f.ruleId !== "inductive-load-on-gpio") return false;
    const m = f.evidence.match(/^([A-Za-z][A-Za-z0-9_]*)\.(\S+) \(/);
    const card = m ? findCard(blueprint.components.find((c) => c.ref === m[1])?.catalogId) : null;
    return !!card?.pins.find((p) => p.name === m![2])?.roles.includes("gpio");
  };
  return report("wiring", CHECKER_VERSION.wiring, RULES, [{ result: { ...result, findings: result.findings.filter((f) => !encoderLine(f)) } }], notBuilt);
}

// ───────────── 기존 규칙(lib/parts/rules.ts)과 합치기 ─────────────

/** 기존 규칙 id → 같은 것을 보는 배선 검사기 규칙 (검사기 저장소 test/vibe-forge-parity.test.ts의 대응표) */
export const PARITY: Record<string, string[]> = {
  PIN_UNKNOWN: ["unknown-pin"],
  GND_MISSING: ["no-common-ground", "power-without-ground"],
  SUPPLY_OVER: ["supply-voltage-range"],
  SUPPLY_UNDER: ["supply-voltage-range"],
  LOGIC_LEVEL: ["logic-level-mismatch", "logic-high-too-low"],
  PIN_ROLE: ["adc-pin-capability", "pwm-pin-capability", "peripheral-pin-capability", "output-on-power-net"],
  PIN_DUPLICATE: ["pin-multiple-nets"],
  MOTOR_ON_BOARD_POWER: ["motor-on-board-rail"],
  CURRENT_BUDGET: ["rail-overcurrent"],
  I2C_ADDRESS: ["i2c-address-conflict"],
  LED_RESISTOR: ["led-no-series-resistor"]
};

export const BREAD_FIT_FIX = "보드를 브레드보드 옆에 두고 수-암 점퍼선으로 잇거나, 폭이 좁은 보드로 바꿔요. 브레드보드의 수는 살 것과 같게 적어요.";
const refsOf = (affected: string[]) => new Set(affected.map((a) => a.split(".")[0]));

/** 배선 검사기 결과 가운데 기존 규칙이 이미 같은 부품에 대해 말한 것 */
export function duplicateOfOld(f: DesignFinding, old: Array<{ ruleId: string; affectedRefs: string[] }>): boolean {
  const refs = refsOf(f.affected);
  return old.some((o) => (PARITY[o.ruleId] ?? []).includes(f.ruleId) && o.affectedRefs.some((r) => refs.has(r)));
}

export const toRuleCheck = (f: DesignFinding): RuleCheck => ({
  id: `wiring:${f.ruleId}`,
  verdict: f.severity === "blocked" ? "fail" : f.severity === "warning" ? "unknown" : "pass",
  severity: f.severity,
  message: f.message,
  affectedRefs: [...refsOf(f.affected)],
  evidence: f.evidence,
  ...(f.fix ? { fix: f.fix } : {}),
  ...(f.assumption ? { assumption: true } : {})
});

/**
 * submit_circuit의 규칙 검사: 기존 규칙(evaluateRules)은 그대로 두고(막던 것은 계속 막는다),
 * 배선 검사기에서 기존 규칙과 겹치지 않는 것만 더한다. 같은 문제는 한 번만 보인다.
 */
export function circuitRuleChecks(blueprint: BuildBlueprint): RuleCheck[] {
  const old = evaluateRules(blueprint.components, blueprint.nets, blueprint.supplyVoltage);
  const oldChecks: RuleCheck[] = old.map((f) => ({ id: f.ruleId, verdict: f.severity === "blocked" ? "fail" : f.severity === "warning" ? "unknown" : "pass", message: f.message, severity: f.severity, affectedRefs: f.affectedRefs, evidence: f.evidence }));
  const added = wiringReport(blueprint).findings.filter((f) => !duplicateOfOld(f, old)).map(toRuleCheck);
  const bread = breadCapacity({ build: { blueprint } } as never), fit = breadFit({ build: { blueprint } } as never);
  return [...oldChecks, ...added, ...(bread ? [{ id: "breadboard-no-rails", verdict: "unknown" as const, severity: "warning" as const, message: bread.message, evidence: bread.evidence, fix: "레일이 있는 400구멍 브레드보드나 전원 분배 블록으로 바꿔요." }] : []), ...(fit ? [{ id: "breadboard-board-fit", verdict: "unknown" as const, severity: "warning" as const, message: fit.message, evidence: fit.evidence, fix: BREAD_FIT_FIX }] : [])];
}
