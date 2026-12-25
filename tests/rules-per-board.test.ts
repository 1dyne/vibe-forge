import { describe, expect, it } from "vitest";
import { evaluateRules } from "../apps/web/lib/parts/rules";
import { wiringReport } from "../apps/web/lib/checkers/wiring";
import type { BuildBlueprint, CircuitComponent, CircuitNet } from "../apps/web/lib/project-types";

// 보드가 둘인 회로(리눅스 컴퓨터 + 모터 보드): 옛 규칙이 보드마다 따로 본다.
const comps: CircuitComponent[] = [
  { ref: "PI1", type: "controller", valueOrModel: "Raspberry Pi 5", reason: "", catalogId: "raspberry-pi-5" },
  { ref: "U1", type: "controller", valueOrModel: "Arduino UNO", reason: "", catalogId: "arduino-uno-r3" },
  { ref: "M1", type: "servo", valueOrModel: "SG90", reason: "", catalogId: "sg90-servo" },
  { ref: "M2", type: "servo", valueOrModel: "SG90", reason: "", catalogId: "sg90-servo" }
];
const ground: CircuitNet = { name: "GND", kind: "ground", members: ["PI1.GND", "U1.GND.1", "M1.GND", "M2.GND"] };
const rules = (nets: CircuitNet[]) => evaluateRules(comps, [ground, ...nets], 5);

describe("옛 규칙: 보드마다 따로", () => {
  it("보드끼리 이은 UART 줄에 'PWM 핀이 아니에요'를 붙이지 않는다", () => {
    const found = rules([{ name: "UART_TX", kind: "signal", members: ["PI1.GPIO14", "U1.0"] }, { name: "UART_RX", kind: "signal", members: ["PI1.GPIO15", "U1.1"] }]);
    expect(found.filter((f) => f.ruleId === "PIN_ROLE")).toEqual([]);
  });
  it("둘째 보드의 핀 중복과 핀 기능도 본다", () => {
    const found = rules([{ name: "SERVO_A", kind: "signal", members: ["U1.9", "M1.PWM"] }, { name: "SERVO_B", kind: "signal", members: ["U1.9", "M2.PWM"] }]);
    expect(found.find((f) => f.ruleId === "PIN_DUPLICATE")).toMatchObject({ severity: "blocked", affectedRefs: ["U1"] });
    const role = rules([{ name: "SERVO_A", kind: "signal", members: ["U1.2", "M1.PWM"] }]).find((f) => f.ruleId === "PIN_ROLE");
    expect(role).toMatchObject({ severity: "warning", affectedRefs: ["U1"] });
    expect(role!.message).toContain("U1.2");
  });
  it("둘째 보드의 전원 핀에서 바로 받는 모터도 잡는다", () => {
    const found = rules([{ name: "5V", kind: "power", members: ["U1.5V", "M1.V+"] }]);
    expect(found.find((f) => f.ruleId === "MOTOR_ON_BOARD_POWER")?.affectedRefs).toEqual(["M1"]);
  });
  it("신호 전압은 그 줄에 닿은 보드와 견준다 (5V 보드에 이은 5V 부품을 3.3V 보드 탓으로 막지 않는다)", () => {
    const withSonar = [...comps, { ref: "S1", type: "sensor", valueOrModel: "HC-SR04", reason: "", catalogId: "hc-sr04" }];
    const nets: CircuitNet[] = [{ ...ground, members: [...ground.members, "S1.GND"] }, { name: "ECHO", kind: "signal", members: ["U1.7", "S1.Echo"] }];
    expect(evaluateRules(withSonar, nets, 5).filter((f) => f.ruleId === "LOGIC_LEVEL")).toEqual([]);
    const onPi: CircuitNet[] = [nets[0], { name: "ECHO", kind: "signal", members: ["PI1.GPIO23", "S1.Echo"] }];
    expect(evaluateRules(withSonar, onPi, 5).find((f) => f.ruleId === "LOGIC_LEVEL")).toMatchObject({ severity: "blocked", affectedRefs: ["S1", "PI1"] });
  });
});

describe("배선 검사기: 핀 이름을 옛 규칙과 같은 눈으로 읽는다", () => {
  const blueprint = (members: string[]) => ({
    title: "", board: "ESP32 DevKit V1", supplyVoltage: 5,
    components: [{ ref: "U1", type: "controller", valueOrModel: "ESP32 DevKit V1", reason: "", catalogId: "esp32-devkit-v1" }, { ref: "S1", type: "sensor", valueOrModel: "AHT20", reason: "", catalogId: "aht20-module" }],
    nets: [{ name: "GND", kind: "ground", members }, { name: "3V3", kind: "power", members: ["U1.3V3", "S1.VIN"] }, { name: "SDA", kind: "signal", members: ["U1.D21", "S1.SDA"] }, { name: "SCL", kind: "signal", members: ["U1.D22", "S1.SCL"] }],
    firmware: { pinAssignments: [] }
  }) as unknown as BuildBlueprint;
  it("ESP32 DevKit의 GND를 '없는 핀'으로 막지 않는다 (카드의 핀 이름은 GND.1·GND.2)", () => {
    const report = wiringReport(blueprint(["U1.GND", "S1.GND"]));
    expect(report.findings.filter((f) => f.ruleId === "unknown-pin")).toEqual([]);
    expect(report.findings.filter((f) => f.severity === "blocked")).toEqual([]);
  });
  it("정말 없는 핀은 그대로 막는다", () => {
    const report = wiringReport(blueprint(["U1.GNDX", "S1.GND"]));
    expect(report.findings.some((f) => f.ruleId === "unknown-pin" && f.severity === "blocked")).toBe(true);
  });
});
