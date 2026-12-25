import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool } from "../apps/web/lib/mcp-tools";
import { createUser } from "../apps/web/lib/users";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { getProject } from "../apps/web/lib/local-project-store";
import { PART_CARDS, boardCardByName, cardSummary, cardUnknowns, findCard, isDimensionOnly, searchCards, splitUnknowns } from "../apps/web/lib/parts/catalog";
import { FIVE_PROJECT_CARDS } from "../apps/web/lib/parts/cards-five-projects";
import { evaluateRules, resolvePin } from "../apps/web/lib/parts/rules";
import { cardToPart, circuitRuleChecks } from "../apps/web/lib/checkers/wiring";
import { MAX_NETS, platformFor } from "../apps/web/lib/build-pipeline";
import { provisionalReasons } from "../apps/web/lib/provisional";
import type { BuildBlueprint, CircuitComponent, CircuitNet, LocalProject } from "../apps/web/lib/project-types";
import { analyzeAndStart } from "./build-gate";

// 다섯 가지 수준의 프로젝트에 쓰는 부품 카드 (2026-12-07).
// 카드의 숫자는 lib/parts/cards-five-projects.ts의 sourceUrls 원문에서 읽은 것이다. 여기서는 그 카드가
// 규칙에 맞게 만들어졌는지, 리눅스 보드를 배선 검사가 다루는지, 못 읽은 칸만 미검증으로 보이는지,
// AI가 한글 이름으로 카드를 찾는지, 다섯 프로젝트 회로에 카드 없는 부품이 남지 않는지를 본다.

const comp = (ref: string, type: string, valueOrModel: string, catalogId?: string, connection = "solder"): CircuitComponent => ({ ref, type, valueOrModel, reason: "", connection, ...(catalogId ? { catalogId } : {}) } as CircuitComponent);
const net = (name: string, kind: CircuitNet["kind"], ...members: string[]): CircuitNet => ({ name, kind, members });
const blueprint = (board: string, supplyVoltage: number, components: CircuitComponent[], nets: CircuitNet[], platform: "arduino" | "linux" = "arduino"): BuildBlueprint => ({
  title: board, board, supplyVoltage, components, nets, enclosure: { widthMm: 60, depthMm: 40, heightMm: 20, wallMm: 2 },
  firmware: { platform, behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: []
});
const ids = (found: Array<{ ruleId: string; severity: string }>, severity = "blocked") => found.filter((f) => f.severity === severity).map((f) => f.ruleId);
const project = (bp: BuildBlueprint): LocalProject => ({ id: "p", name: "x", housing: {}, power: {}, build: { blueprint: bp } } as unknown as LocalProject);
const partsNote = (bp: BuildBlueprint) => provisionalReasons(project(bp)).find((r) => r.key === "parts")?.detail ?? "";

// ───────────────────────── 1. 카드가 규칙대로 만들어졌는가 ─────────────────────────
describe("부품 카드: 만드는 규칙", () => {
  const WANT = [
    // 몸 착용 동작 추적기
    "bno08x-imu", "icm20948-qwiic", "lsm6dso-qwiic", "xiao-esp32c3", "xiao-nrf52840-sense", "esp32-c3-supermini", "lipo-110mah-401525", "lipo-400mah-502535", "lipo-850mah-603443",
    "vibration-motor-coin-10mm", "drv2605l-haptic", "npn-bc337", "diode-1n4148", "cd74hc4067-mux",
    // 펜 부착 필기 캡처
    "optical-flow-pmw3901", "mouse-sensor-pmw3360", "paa5160e1-otos", "fsr-400",
    // 리눅스 캐릭터 키링
    "raspberry-pi-zero-2-w", "gc9a01-round-1in28", "st7789-240x240", "st7789-2in-240x320", "pisugar-3", "rgb-led-5mm-cc",
    // 카메라·로컬 LLM 로봇
    "raspberry-pi-5", "rpi-camera-module-3", "lipo-2s-7v4-pack", "buck-ap63357-5v", "buck-module-lm2596", "n20-gearmotor", "n20-gearmotor-encoder", "tb6612fng-driver", "pca9685-servo-driver", "max98357a-i2s-amp", "speaker-8ohm-0w5-40mm", "usb-device-generic",
    // 저울 다음 버전
    "nau7802-qwiic-scale", "tmp117-qwiic", "ds18b20-waterproof",
    // 공통
    "level-shifter-bss138-4ch", "jst-ph-2pin", "qwiic-cable-jst-sh-4pin", "usb-c-breakout", "mcp73831-charger"
  ];
  it("요청받은 부품이 모두 카드로 있다", () => {
    expect(WANT.filter((id) => !findCard(id))).toEqual([]);
    expect(FIVE_PROJECT_CARDS.length).toBeGreaterThanOrEqual(WANT.length);
  });
  it("카드 id가 겹치지 않는다", () => {
    const all = PART_CARDS.map((c) => c.id);
    expect(all.filter((id, i) => all.indexOf(id) !== i)).toEqual([]);
  });
  it("원문을 확인한 카드는 출처 주소가 있고, 확인하지 못한 카드는 숫자를 채우지 않았다", () => {
    for (const card of FIVE_PROJECT_CARDS) {
      if (card.verifiedAt) {
        expect(card.sourceUrls.length, card.id).toBeGreaterThan(0);
        for (const url of card.sourceUrls) expect(url, card.id).toMatch(/^https?:\/\//);
        expect(card.verifiedAt, card.id).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      } else {
        // 기억으로 채운 숫자가 없어야 한다
        expect([card.voltageMin, card.voltageMax, card.logicVoltage, card.typicalCurrentMa, card.maxCurrentMa, card.dimensionsMm], card.id).toEqual([null, null, null, null, null, null]);
        expect(card.i2cAddresses, card.id).toEqual([]);
        expect(card.warnings.join(" "), card.id).toMatch(/열지 못|확인하지 못/);
      }
    }
  });
  it("제조사 문서가 아닌 판매 페이지에서만 읽은 값은 그렇게 적혀 있다", () => {
    for (const id of ["lipo-2s-7v4-pack", "n20-gearmotor", "optical-flow-pmw3901", "optical-flow-paa5100je", "power-switch-pololu-mosfet-mp", "bno085-adafruit", "bno055-adafruit", "st7789-240x240", "gc9a01-round-1in28", "pca9685-servo-driver", "max98357a-i2s-amp"]) expect(findCard(id)!.warnings.join(" "), id).toMatch(/판매 페이지/);
  });
  it("카드마다 한글 별칭이 있고, 글은 해요체이며 긴 줄표를 쓰지 않는다", () => {
    for (const card of FIVE_PROJECT_CARDS) {
      expect([card.model, ...card.aliases].some((a) => /[가-힣]/.test(a)), `${card.id} 한글 이름`).toBe(true);
      const text = [card.model, card.boardCompatibility, ...card.warnings, ...(card.unverified ?? []), ...card.pins.map((p) => p.reserved ?? "")].join("\n");
      expect(text, card.id).not.toMatch(/—/);
      for (const w of card.warnings) expect(w.trim(), `${card.id}: ${w}`).toMatch(/(요|요\)|요\.\)|\))\.?$/);
    }
  });
  it("확인하지 못한 칸은 null이고, 무엇을 못 읽었는지 이름이 적혀 있다", () => {
    const pi5 = findCard("raspberry-pi-5")!;
    expect(pi5.board!.ioAbsoluteMaxMa).toBeNull();
    expect(pi5.board!.rail3v3MaxMa).toBeNull();
    expect(cardUnknowns(pi5).join(" ")).toMatch(/GPIO 핀당 전류 한도/);
    expect(cardUnknowns(pi5).join(" ")).toMatch(/3V3 핀 전류 한도/);
    expect(cardUnknowns(findCard("esp32-c3-supermini")!)).toEqual(expect.arrayContaining(["동작 전압", "치수"]));
    // 다 확인된 카드는 빈 목록
    expect(cardUnknowns(findCard("lipo-400mah-502535")!)).toEqual([]);
    expect(cardUnknowns(findCard("rpi-camera-module-3")!)).toEqual([]);
  });
  it("전에 미검증이던 HX711 카드는 데이터시트를 다시 읽어 확인됨으로 바뀌었고, 로드셀 카드는 출처가 없어 그대로다", () => {
    expect(findCard("hx711-module")!.verifiedAt).toBe("2026-12-07");
    expect(cardUnknowns(findCard("hx711-module")!).join(" ")).toMatch(/핀 위치/);
    expect(findCard("loadcell-bar-5kg")!.verifiedAt).toBeNull();
  });
  it("문서(docs/부품-카드.md)의 표에 새 카드가 모두 있다", async () => {
    const doc = await readFile(path.join(__dirname, "..", "docs", "부품-카드.md"), "utf8");
    expect(FIVE_PROJECT_CARDS.filter((c) => !doc.includes(`\`${c.id}\``)).map((c) => c.id)).toEqual([]);
    expect(doc).toMatch(/만드는 규칙/);
    expect(doc).toMatch(/확인하지 못한/);
  });
});

// ───────────────────────── 2. 리눅스 보드 (라즈베리파이) ─────────────────────────
describe("라즈베리파이 40핀 헤더", () => {
  const zero = findCard("raspberry-pi-zero-2-w")!, pi5 = findCard("raspberry-pi-5")!;
  it("물리 핀 40개가 빠짐없이 한 번씩 들어 있다", () => {
    for (const card of [zero, pi5]) {
      const physical = card.pins.flatMap((p) => p.physical ?? []).sort((a, b) => a - b);
      expect(physical).toEqual(Array.from({ length: 40 }, (_, i) => i + 1));
    }
  });
  it("전원·접지 핀 번호가 공식 표와 같다", () => {
    const phys = (name: string) => zero.pins.find((p) => p.name === name)!.physical;
    expect(phys("3V3")).toEqual([1, 17]);
    expect(phys("5V")).toEqual([2, 4]);
    expect(phys("GND")).toEqual([6, 9, 14, 20, 25, 30, 34, 39]);
  });
  it("GPIO 번호와 물리 번호, 역할이 공식 표와 같다", () => {
    const at = (n: number) => zero.pins.find((p) => p.physical?.length === 1 && p.physical[0] === n)!;
    expect(at(3).name).toBe("GPIO2"); expect(at(3).roles).toContain("i2c_sda");
    expect(at(5).name).toBe("GPIO3"); expect(at(5).roles).toContain("i2c_scl");
    expect(at(8).name).toBe("GPIO14"); expect(at(8).roles).toContain("uart");
    expect(at(10).name).toBe("GPIO15"); expect(at(10).roles).toContain("uart");
    expect(at(11).name).toBe("GPIO17");
    expect(at(19).name).toBe("GPIO10"); expect(at(21).name).toBe("GPIO9"); expect(at(23).name).toBe("GPIO11"); expect(at(24).name).toBe("GPIO8"); expect(at(26).name).toBe("GPIO7");
    for (const n of [19, 21, 23, 24, 26]) expect(at(n).roles).toContain("spi");
    expect(at(32).name).toBe("GPIO12"); expect(at(32).roles).toContain("pwm");
    expect(at(33).name).toBe("GPIO13"); expect(at(33).roles).toContain("pwm");
    expect(at(40).name).toBe("GPIO21");
    expect(at(27).name).toBe("GPIO0"); expect(at(27).reserved).toBeTruthy();
    expect(at(28).name).toBe("GPIO1"); expect(at(28).reserved).toBeTruthy();
    // 아날로그 입력 핀은 없다
    expect(zero.pins.some((p) => p.roles.includes("analog"))).toBe(false);
  });
  it("같은 핀을 GPIO 번호·공식 표기(GP)·BCM·물리 번호(PIN) 어느 이름으로 적어도 찾는다", () => {
    for (const name of ["GPIO17", "GP17", "BCM17", "PIN11", "gpio17"]) expect(resolvePin(zero, name)?.name, name).toBe("GPIO17");
    expect(resolvePin(zero, "PIN2")?.name).toBe("5V");
    expect(resolvePin(zero, "PIN1")?.name).toBe("3V3");
    expect(resolvePin(zero, "3.3V")?.name).toBe("3V3");
    expect(resolvePin(zero, "PIN6")?.name).toBe("GND");
    // 숫자만으로는 찾지 않는다 (GPIO 11과 물리 11번은 다른 핀이다)
    expect(resolvePin(zero, "11")).toBeNull();
  });
  it("보드 한도는 공식 문서에 있는 것만: 3.3V 로직, 5V 못 견딤, 합계 50mA, 핀당 16mA(제로 2 W)", () => {
    for (const card of [zero, pi5]) {
      expect(card.logicVoltage).toBe(3.3);
      expect(card.board).toMatchObject({ platform: "linux", ioTolerates5V: false, ioTotalMaxMa: 50, rail3v3MaxMa: null, rail5vMaxMa: null });
    }
    expect(zero.board!.ioAbsoluteMaxMa).toBe(16);
    expect(pi5.board!.ioAbsoluteMaxMa).toBeNull(); // 공식 문서에 '정해지지 않음'
  });
  it("배선 검사기에도 그 한도가 넘어간다", () => {
    const part = cardToPart(zero, "PI1");
    expect(part.kind).toBe("board");
    expect(part.fiveVoltTolerant).toBe(false);
    expect(part.logicVolts).toBe(3.3);
    expect(part.board?.totalGpioCurrentMa).toBe(50);
    const g17 = part.pins.find((p) => p.name === "GPIO17")!;
    expect(g17.maxCurrentMa).toBe(16);
    expect(g17.aliases).toEqual(expect.arrayContaining(["GP17", "PIN11"]));
    expect(part.pins.find((p) => p.name === "5V")).toMatchObject({ voltage: 5 });
    expect(cardToPart(pi5, "PI1").pins.find((p) => p.name === "GPIO17")!.maxCurrentMa).toBeUndefined();
  });
  it("platformFor: 라즈베리파이 이름은 linux, 작은 보드는 arduino", () => {
    for (const name of ["Raspberry Pi Zero 2 W", "Raspberry Pi 5", "라즈베리파이 5", "라즈베리 파이 제로 2", "Pi Zero 2 W", "Zero 2 WH", "파이 5"]) expect(platformFor(name), name).toBe("linux");
    for (const name of ["Seeed Studio XIAO ESP32C3", "XIAO nRF52840 Sense", "ESP32-C3 SuperMini"]) expect(platformFor(name), name).toBe("arduino");
    expect(platformFor("Raspberry Pi Pico")).toBe("micropython");
    expect(boardCardByName("라즈베리파이 5")?.id).toBe("raspberry-pi-5");
    expect(boardCardByName("라즈베리")).toBeNull();
  });
});

describe("라즈베리파이 배선 규칙", () => {
  const pi = comp("PI1", "board", "Raspberry Pi Zero 2 W", "raspberry-pi-zero-2-w");
  const run = (components: CircuitComponent[], nets: CircuitNet[]) => evaluateRules([pi, ...components], [net("GND", "ground", "PI1.GND", ...components.filter((c) => findCard(c.catalogId)?.pins.some((p) => p.roles.includes("ground"))).map((c) => `${c.ref}.GND`)), ...nets], 5);
  it("GPIO가 5V 전원 줄에 닿으면 막는다", () => {
    const found = run([], [net("5V", "power", "PI1.5V", "PI1.GPIO17")]);
    expect(ids(found)).toContain("GPIO_OVERVOLTAGE");
    expect(found.find((f) => f.ruleId === "GPIO_OVERVOLTAGE")!.message).toMatch(/3\.3V 신호 핀인데 5V/);
    // 3.3V 줄에 닿는 것은 이 규칙으로 막지 않는다
    expect(ids(run([], [net("3V3", "power", "PI1.3V3", "PI1.GPIO17")]))).not.toContain("GPIO_OVERVOLTAGE");
  });
  it("5V 핀에 신호선을 이으면 막는다", () => {
    const found = run([comp("BTN1", "input", "버튼", "tact-switch-12mm")], [net("BUTTON", "signal", "PI1.5V", "BTN1.1.l")]);
    expect(found.find((f) => f.ruleId === "PIN_ROLE" && f.severity === "blocked")!.message).toMatch(/전원 핀인데 신호선/);
    // 물리 번호로 적어도 같은 핀이라 똑같이 막는다
    expect(ids(run([comp("BTN1", "input", "버튼", "tact-switch-12mm")], [net("BUTTON", "signal", "PI1.PIN2", "BTN1.1.l")]))).toContain("PIN_ROLE");
  });
  it("5V 신호를 내는 부품(HC-SR04)을 GPIO에 바로 이으면 막는다", () => {
    const found = run([comp("US1", "sensor", "HC-SR04", "hc-sr04")], [net("5V", "power", "PI1.5V", "US1.VCC"), net("ECHO", "signal", "PI1.GPIO24", "US1.Echo"), net("TRIG", "signal", "PI1.GPIO23", "US1.Trig")]);
    expect(ids(found)).toContain("LOGIC_LEVEL");
  });
  it("숫자만 적은 핀은 GPIO 번호인지 물리 번호인지 되묻는다", () => {
    const found = run([comp("BTN1", "input", "버튼", "tact-switch-12mm")], [net("BUTTON", "signal", "PI1.11", "BTN1.1.l")]);
    const f = found.find((x) => x.ruleId === "PIN_UNKNOWN")!;
    expect(f.severity).toBe("blocked");
    expect(f.message).toMatch(/GPIO11 또는 PIN11/);
  });
  it("같은 핀을 두 이름으로 두 신호에 쓰면 겹침으로 잡는다", () => {
    const found = run([comp("BTN1", "input", "버튼", "tact-switch-12mm"), comp("BTN2", "input", "버튼", "tact-switch-12mm")], [net("A", "signal", "PI1.GPIO17", "BTN1.1.l"), net("B", "signal", "PI1.PIN11", "BTN2.1.l")]);
    expect(ids(found)).toContain("PIN_DUPLICATE");
  });
  it("HAT 식별용 핀(GPIO0·GPIO1)을 쓰면 알려 준다", () => {
    const found = run([comp("BTN1", "input", "버튼", "tact-switch-12mm")], [net("BUTTON", "signal", "PI1.GPIO0", "BTN1.1.l")]);
    expect(found.find((f) => f.ruleId === "PIN_RESERVED")).toMatchObject({ severity: "warning" });
  });
  it("아날로그 센서를 GPIO에 바로 이으면 막고, ADC가 필요하다고 말한다", () => {
    const found = run([comp("FSR1", "sensor", "FSR 400", "fsr-400")], [net("3V3", "power", "PI1.3V3", "FSR1.1"), net("PRESS", "signal", "PI1.GPIO17", "FSR1.2")]);
    expect(found.find((f) => f.ruleId === "PIN_ROLE" && f.severity === "blocked")!.message).toMatch(/아날로그 입력 핀이 하나도 없어서.*ADC/);
  });
  it("I2C를 기본 핀이 아닌 곳에 이으면 알려 주고, 기본 핀(GPIO2·GPIO3)이면 조용하다", () => {
    const imu = comp("IMU1", "sensor", "BNO086", "bno08x-imu");
    const wrong = run([imu], [net("3V3", "power", "PI1.3V3", "IMU1.3V3"), net("SDA", "signal", "PI1.GPIO17", "IMU1.SDA"), net("SCL", "signal", "PI1.GPIO27", "IMU1.SCL")]);
    expect(wrong.filter((f) => f.ruleId === "PIN_ROLE").map((f) => f.severity)).toEqual(["warning", "warning"]);
    const right = run([imu], [net("3V3", "power", "PI1.3V3", "IMU1.3V3"), net("SDA", "signal", "PI1.GPIO2", "IMU1.SDA"), net("SCL", "signal", "PI1.GPIO3", "IMU1.SCL")]);
    expect(right.filter((f) => f.severity !== "info")).toEqual([]);
  });
  it("3.3V 전용 센서를 5V 핀에 이으면 막는다 (부품 쪽 핀 이름이 3V3여도 속지 않는다)", () => {
    const found = run([comp("IMU1", "sensor", "BNO086", "bno08x-imu")], [net("5V", "power", "PI1.5V", "IMU1.3V3")]);
    expect(ids(found)).toContain("SUPPLY_OVER");
  });
  it("PWM 표시가 없는 핀의 PWM은 리눅스 보드에서 참고로만 알린다", () => {
    const drv = comp("DRV1", "actuator", "TB6612FNG", "tb6612fng-driver");
    const found = run([drv], [net("3V3", "power", "PI1.3V3", "DRV1.VCC"), net("PWMA", "signal", "PI1.GPIO17", "DRV1.PWMA"), net("PWMB", "signal", "PI1.GPIO13", "DRV1.PWMB")]);
    expect(found.filter((f) => f.ruleId === "PIN_ROLE").map((f) => f.severity)).toEqual(["info"]);
  });
  it("모터를 GPIO에 바로 이으면 배선 검사기가 막는다", () => {
    const checks = circuitRuleChecks(blueprint("Raspberry Pi Zero 2 W", 5, [pi, comp("M1", "actuator", "진동 모터", "vibration-motor-coin-10mm")], [net("GND", "ground", "PI1.GND", "M1.-"), net("MOTOR", "signal", "PI1.GPIO17", "M1.+")], "linux"));
    expect(checks.filter((c) => c.verdict === "fail").map((c) => c.id).join(" ")).toMatch(/inductive-load-on-gpio|gpio-overcurrent/);
  });
});

describe("전원 핀이 둘인 부품", () => {
  const pi = comp("PI1", "board", "Raspberry Pi 5", "raspberry-pi-5");
  const drv = comp("DRV1", "actuator", "TB6612FNG", "tb6612fng-driver");
  const bat = comp("BAT1", "power", "2셀 리튬 팩", "lipo-2s-7v4-pack");
  it("모터 드라이버의 로직 전원(VCC)에 전지 전압을 넣으면 막고, 모터 전원(VM)에는 괜찮다", () => {
    const base = [net("GND", "ground", "PI1.GND", "DRV1.GND", "BAT1.-")];
    const bad = evaluateRules([pi, drv, bat], [...base, net("BAT_7.4V", "power", "BAT1.+", "DRV1.VM", "DRV1.VCC")], 5);
    expect(bad.filter((f) => f.ruleId === "SUPPLY_OVER").map((f) => f.message).join(" ")).toMatch(/DRV1\.VCC.*7\.4V.*5\.5V/);
    const good = evaluateRules([pi, drv, bat], [...base, net("BAT_7.4V", "power", "BAT1.+", "DRV1.VM"), net("3V3", "power", "PI1.3V3", "DRV1.VCC")], 5);
    expect(ids(good)).toEqual([]);
  });
  it("엔코더 전원을 3.3V 보드에서 받는 것은 '모터를 보드 전원에'로 보지 않는다", () => {
    const m = comp("M1", "actuator", "N20 엔코더 모터", "n20-gearmotor-encoder");
    const found = evaluateRules([pi, m], [net("GND", "ground", "PI1.GND", "M1.GND"), net("3V3", "power", "PI1.3V3", "M1.ENC_VCC")], 5);
    expect(found.map((f) => f.ruleId)).not.toContain("MOTOR_ON_BOARD_POWER");
    expect(found.map((f) => f.ruleId)).not.toContain("SUPPLY_UNDER");
  });
});

// ───────────────────────── 3. '값 미검증' 표시 ─────────────────────────
describe("'부품 값 미검증' 스티커", () => {
  const uno = comp("U1", "board", "Arduino UNO R3", "arduino-uno-r3");
  it("다 확인된 카드만 쓰면 스티커가 없다", () => {
    const bp = blueprint("Arduino UNO R3", 5, [uno, comp("BAT1", "power", "LiPo 400mAh", "lipo-400mah-502535"), comp("CAM1", "sensor", "Camera Module 3", "rpi-camera-module-3"), comp("M1", "actuator", "진동 모터", "vibration-motor-coin-10mm")], []);
    expect(provisionalReasons(project(bp)).map((r) => r.key)).not.toContain("parts");
  });
  it("확인된 카드에 못 읽은 칸이 있으면 그 칸만 미검증으로 보인다", () => {
    const note = partsNote(blueprint("Raspberry Pi 5", 5, [comp("PI1", "board", "Raspberry Pi 5", "raspberry-pi-5"), comp("BAT1", "power", "LiPo 400mAh", "lipo-400mah-502535")], [], "linux"));
    expect(note).toMatch(/확인하지 못한 칸이 있어요/);
    expect(note).toMatch(/Raspberry Pi 5의 .*GPIO 핀당 전류 한도.*3V3 핀 전류 한도/);
    expect(note).toMatch(/나머지 값은 공식 문서로 확인했어요/);
    // 카드 전체가 미검증이라는 말이나 카드가 없다는 말은 나오지 않는다
    expect(note).not.toMatch(/데이터시트로 확인되지 않았어요/);
    expect(note).not.toMatch(/부품 카드가 없어/);
    // 다 확인된 전지는 이름이 나오지 않는다
    expect(note).not.toMatch(/400mAh/);
  });
  it("원문을 열지 못한 카드는 전처럼 카드 전체가 미검증이다", () => {
    const note = partsNote(blueprint("Arduino UNO R3", 5, [uno, comp("OF1", "sensor", "마우스 센서", "mouse-sensor-pmw3360")], []));
    expect(note).toMatch(/PMW3360.*데이터시트로 확인되지 않았어요/);
  });
  it("카드가 없는 부품은 전처럼 '카드가 없어'로 알린다", () => {
    const note = partsNote(blueprint("Arduino UNO R3", 5, [uno, comp("X1", "sensor", "이름 모를 센서")], []));
    expect(note).toMatch(/이름 모를 센서.*부품 카드가 없어/);
  });
  it("회로 검사도 못 읽은 칸의 이름을 알려 준다", () => {
    const found = evaluateRules([comp("PI1", "board", "Raspberry Pi 5", "raspberry-pi-5")], [net("GND", "ground", "PI1.GND")], 5);
    expect(found.find((f) => f.ruleId === "CARD_UNKNOWN_SPEC")!.message).toMatch(/GPIO 핀당 전류 한도/);
    expect(evaluateRules([comp("BAT1", "power", "LiPo", "lipo-400mah-502535")], [net("GND", "ground", "BAT1.-")], 3.7).map((f) => f.ruleId)).not.toContain("CARD_UNKNOWN_SPEC");
  });
  it("찾기 결과(cardSummary)에 미검증 칸이 따로 실린다", () => {
    expect(cardSummary(findCard("lipo-400mah-502535")!).unverified).toEqual([]);
    expect(cardSummary(findCard("raspberry-pi-zero-2-w")!).unverified).toEqual(expect.arrayContaining(["3V3 핀 전류 한도"]));
    expect(cardSummary(findCard("mouse-sensor-pmw3360")!).unverified[0]).toMatch(/카드 전체/);
    expect(cardSummary(findCard("raspberry-pi-zero-2-w")!).pins.join(" ")).toMatch(/GPIO17\[핀 11\]/);
  });
});

// ───────────────────────── 4. AI가 카드를 찾는가 ─────────────────────────
const SEARCHES: Array<[string, string]> = [
  ["라즈베리파이 제로", "raspberry-pi-zero-2-w"], ["라즈베리 파이 제로 2", "raspberry-pi-zero-2-w"], ["Pi Zero 2 W", "raspberry-pi-zero-2-w"], ["zero2w", "raspberry-pi-zero-2-w"],
  ["라즈베리파이 5", "raspberry-pi-5"], ["파이5", "raspberry-pi-5"], ["RPi 5", "raspberry-pi-5"],
  ["샤오 ESP32C3", "xiao-esp32c3"], ["XIAO ESP32-C3", "xiao-esp32c3"], ["xiao nrf52840", "xiao-nrf52840-sense"], ["XIAO BLE Sense", "xiao-nrf52840-sense"], ["슈퍼미니", "esp32-c3-supermini"], ["ESP32C3 Super Mini", "esp32-c3-supermini"],
  ["BNO085", "bno08x-imu"], ["bno 086", "bno08x-imu"], ["9축 IMU", "bno08x-imu"], ["ICM20948", "icm20948-qwiic"], ["ICM-20948", "icm20948-qwiic"], ["LSM6DS", "lsm6dso-qwiic"], ["6축 IMU", "lsm6dso-qwiic"],
  ["진동모터", "vibration-motor-coin-10mm"], ["코인 진동 모터", "vibration-motor-coin-10mm"], ["햅틱 드라이버", "drv2605l-haptic"], ["트랜지스터", "npn-bc337"], ["다이오드", "diode-1n4148"],
  ["먹스", "cd74hc4067-mux"], ["멀티플렉서", "cd74hc4067-mux"], ["74HC4067", "cd74hc4067-mux"],
  ["PMW3360", "mouse-sensor-pmw3360"], ["마우스 센서", "mouse-sensor-pmw3360"], ["PAA5100JE", "optical-flow-paa5100je"], ["근거리 광학 흐름 센서", "optical-flow-paa5100je"], ["BNO055", "bno055-adafruit"], ["bno 055", "bno055-adafruit"], ["Adafruit BNO085", "bno085-adafruit"], ["로봇 전원 스위치", "power-switch-pololu-mosfet-mp"], ["전원 스위치", "power-switch-pololu-mosfet-mp"], ["MOSFET 스위치", "power-switch-pololu-mosfet-mp"], ["PMW3901", "optical-flow-pmw3901"], ["옵티컬 플로우", "optical-flow-pmw3901"], ["소형 FSR", "fsr-400"], ["필압 센서", "fsr-400"],
  ["110mAh", "lipo-110mah-401525"], ["초소형 전지", "lipo-110mah-401525"], ["2S 리튬", "lipo-2s-7v4-pack"], ["7.4V 배터리", "lipo-2s-7v4-pack"],
  ["GC9A01", "gc9a01-round-1in28"], ["원형 LCD", "gc9a01-round-1in28"], ["ST7789", "st7789-240x240"], ["1.54인치 LCD", "st7789-240x240"], ["2인치 TFT", "st7789-2in-240x320"], ["PiSugar", "pisugar-3"], ["파이슈가", "pisugar-3"], ["UPS 보드", "pisugar-3"], ["RGB LED", "rgb-led-5mm-cc"], ["삼색 LED", "rgb-led-5mm-cc"],
  ["카메라 모듈 3", "rpi-camera-module-3"], ["Camera Module 3", "rpi-camera-module-3"], ["벅 컨버터", "buck-ap63357-5v"], ["강압 모듈", "buck-ap63357-5v"], ["LM2596", "buck-module-lm2596"],
  ["N20", "n20-gearmotor"], ["N20 엔코더", "n20-gearmotor-encoder"], ["엔코더 모터", "n20-gearmotor-encoder"], ["TB6612", "tb6612fng-driver"], ["tb6612fng", "tb6612fng-driver"], ["PCA9685", "pca9685-servo-driver"], ["서보 드라이버", "pca9685-servo-driver"],
  ["MAX98357A", "max98357a-i2s-amp"], ["I2S 앰프", "max98357a-i2s-amp"], ["스피커", "speaker-8ohm-0w5-40mm"], ["USB 마이크", "usb-device-generic"], ["usb마이크", "usb-device-generic"],
  ["NAU7802", "nau7802-qwiic-scale"], ["로드셀 ADC", "nau7802-qwiic-scale"], ["TMP117", "tmp117-qwiic"], ["DS18B20", "ds18b20-waterproof"], ["방수 온도 센서", "ds18b20-waterproof"],
  ["레벨 시프터", "level-shifter-bss138-4ch"], ["레벨시프터", "level-shifter-bss138-4ch"], ["JST-PH", "jst-ph-2pin"], ["jst ph", "jst-ph-2pin"], ["Qwiic", "qwiic-cable-jst-sh-4pin"], ["USB-C 전원 모듈", "usb-c-breakout"],
  // 전부터 있던 카드도 그대로 찾는다
  ["SG90", "sg90-servo"], ["OLED", "ssd1306-oled-128x64"], ["HX711", "hx711-module"], ["로드셀", "loadcell-bar-5kg"]
];
describe("find_part_cards: 한글 이름과 흔한 표기", () => {
  let folder: string;
  let call: (tool: string, args: Record<string, unknown>) => Promise<any>;
  let token = "";
  let read: (id: string) => Promise<LocalProject | undefined | null>;
  beforeAll(async () => {
    folder = await mkdtemp(path.join(tmpdir(), "forge-cards-"));
    vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
    vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
    vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
    vi.stubEnv("APP_MODE", "mock");
    vi.stubEnv("SESSION_SECRET", "test-secret-for-part-cards-0123456789abcd");
    vi.stubEnv("APP_BASE_URL", "https://forge.example");
    const made = await createUser("부품 카드", false);
    token = made.token;
    const vault = vaultFor(made.token, made.user.id);
    const context = { user: made.user, dashboardUrl: "https://forge.example/" };
    call = (tool, args) => withVault(vault, () => callTool(tool, args, context));
    read = (id) => withVault(vault, () => getProject(id)) as Promise<LocalProject | undefined | null>;
  });
  afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

  it("searchCards가 띄어쓰기·하이픈·대소문자를 가리지 않고 찾는다", () => {
    const missed = SEARCHES.filter(([q, id]) => !searchCards(q).some((c) => c.id === id)).map(([q, id]) => `${q} → ${id}`);
    expect(missed).toEqual([]);
    expect(searchCards("")).toHaveLength(PART_CARDS.length);
    expect(searchCards("없는부품이름zzz")).toEqual([]);
  });
  it("도구 find_part_cards로도 같은 결과가 나오고, 미검증 칸이 함께 온다", async () => {
    for (const [query, id] of SEARCHES) {
      const r = await call("find_part_cards", { query });
      expect(r.isError, query).toBeFalsy();
      const cards = r.structuredContent?.cards as Array<{ id: string; unverified: string[] }>;
      expect(cards.map((c) => c.id), query).toContain(id);
    }
    const pi = await call("find_part_cards", { query: "라즈베리파이 5" });
    const card = (pi.structuredContent!.cards as Array<{ id: string; unverified: string[]; pins: string[] }>).find((c) => c.id === "raspberry-pi-5")!;
    expect(card.unverified.join(" ")).toMatch(/GPIO 핀당 전류 한도/);
    expect(card.pins.join(" ")).toMatch(/GPIO2\[핀 3\]\(gpio\/i2c_sda\)/);
    const none = await call("find_part_cards", { query: "없는부품이름zzz" });
    expect(none.content[0].text).toMatch(/맞는 부품 카드가 없어요/);
  });

  // 실제 도구로 리눅스 보드 회로를 제출해 본다. 새 프로젝트는 사람이 설계 받기를 눌러야 설계 도구가 열린다.
  it("submit_circuit: 카드가 있는 라즈베리파이 회로가 막힘 없이 들어가고, GPIO에 5V를 넣은 회로는 막힌다", async () => {
    const created = await call("create_project", { idea: "캐릭터 열쇠고리 안에 작은 리눅스 컴퓨터를 넣고 알림을 화면에 띄우고 싶어요.", plan: { projectName: "카드 확인용 열쇠고리", oneLiner: "작은 리눅스 컴퓨터가 알림을 화면에 보여 줘요.", reply: "어떤 물건인지 먼저 자리를 잡아 볼게요.", slotUpdates: [], tasks: [] } });
    expect(created.isError, created.content?.[0]?.text).toBeFalsy();
    const projectId = created.structuredContent!.id as string;
    await analyzeAndStart(token, projectId, call);
    // 회로 앞 단계(만드는 사람·형태·계획)를 먼저 채운다. 서버가 순서를 지키게 한다.
    const must = async (tool: string, a: Record<string, unknown>) => { const r = await call(tool, a); expect(r.isError, `${tool}: ${r.content?.[0]?.text}`).toBeFalsy(); return r; };
    await must("set_maker_profile", { projectId, coreBehavior: "열쇠고리 안의 작은 컴퓨터가 알림이 오면 화면과 LED로 알려 준다", tools: ["납땜 도구", "멀티미터", "니퍼"], toolsConfirmed: true, firmwareExperience: "independent", solderingSkill: "tried", printerAccess: "makerspace" });
    await must("set_product_form", { projectId, form: {
      summary: "신용카드 반만 한 납작한 몸의 캐릭터예요. 얼굴 자리에 작은 화면이 있어요.",
      answers: [{ question: "얼마나 큰가요?", answer: "가로 78mm, 세로 44mm, 두께 24mm쯤이에요." }],
      shape: [{ name: "몸통", primitive: "box", size: [78, 44, 24], position: [0, 0, 0] }],
      features: [{ name: "얼굴 화면", kind: "screen", facing: "front", position: [0, 22, 14], size: [26, 14] }, { name: "버튼", kind: "button", facing: "top", position: [0, 0, 24], size: [8, 8] }],
      internals: [{ ref: "PI1", label: "Raspberry Pi Zero 2 W", size: [65, 30, 5], position: [0, -4, 3], sizeBasis: "datasheet" }],
      material: "PLA 3D 프린트" } });
    const mod = (fn: string, part: string, estPriceKRW: number, connection: string, why: string) => ({ function: fn, part, why, connection, whereToBuy: "국내 전자부품 쇼핑몰", searchKeyword: part.slice(0, 40), estPriceKRW, difficulty: "보통" });
    await must("set_build_plan", { projectId, plan: {
      track: "both", summary: "작은 리눅스 컴퓨터가 알림을 받아 화면에 글자를 띄우고 LED 색을 바꿔요.",
      board: { choice: "raspberry_pi", model: "Raspberry Pi Zero 2 W", why: "리눅스 프로그램을 직접 돌려야 해요.", alternatives: "더 큰 라즈베리파이는 열쇠고리에 안 들어가요.", catalogId: "raspberry-pi-zero-2-w" },
      connection: { method: "solder", why: "화면·버튼 선을 짧게 납땜해요." }, io: { inputs: ["버튼"], outputs: ["작은 화면", "LED"], wireless: "wifi" },
      units: [{ name: "열쇠고리", count: 1, role: "알림을 보여 줘요", link: "와이파이 (선 없음)" }],
      preBuyChecks: [{ item: "전지 보드가 이 컴퓨터가 쓰는 전류를 낼 수 있는지", status: "unknown", source: "" }],
      modules: [mod("두뇌", "Raspberry Pi Zero 2 W", 25000, "핀에 납땜", "리눅스가 돌아요"), mod("화면", "ST7789 2.0인치 화면", 9000, "납땜 (SPI)", "알림 보기"), mod("전원", "PiSugar 3", 45000, "뒷면에 붙이기", "들고 다녀요")],
      structure: [{ name: "작은 컴퓨터", role: "알림 프로그램을 돌려요", connectsTo: "화면·LED (선)" }],
      stages: [{ title: "1. 컴퓨터 켜기", goal: "운영체제를 넣고 접속해요", learn: "운영체제를 넣고 접속해요", practice: "예제 코드로 한 번 돌려 보기", doneWhen: "터미널에 글자가 보인다", parts: ["Raspberry Pi Zero 2 W"] }],
      prerequisites: [{ skill: "리눅스 첫 설정", why: "화면 없이 원격으로만 쓰는 컴퓨터예요", practice: "Raspberry Pi Imager로 와이파이와 원격 접속을 미리 넣기", timeEstimate: "1시간" }],
      cost: { options: [], marginNote: "", receipt: [{ item: "Raspberry Pi Zero 2 W", kind: "part", amountKRW: 25000, why: "리눅스가 돌아야 해요", required: true }] },
      fabrication: { needs3DPrint: true, plan: "껍데기를 앞뒤 두 쪽으로 뽑아요." },
      risks: ["작은 보드라 무거운 프로그램은 느릴 수 있어요."] } });
    const k = KEYRING;
    const args = (nets: CircuitNet[]) => ({ projectId, blueprint: {
      title: "카드 확인용 열쇠고리", board: "Raspberry Pi Zero 2 W", supplyVoltage: 5, sensor: "버튼", actuator: "RGB LED", camera: "없음", platform: "linux",
      enclosure: { widthMm: 78, depthMm: 44, heightMm: 24, wallMm: 2 }, behavior: "알림이 오면 화면에 한 줄을 띄우고 LED 색을 바꿔요. 버튼을 누르면 꺼요.",
      pinAssignments: [{ symbol: "BUTTON", pin: 17, role: "digital_input" }, { symbol: "LED_R", pin: 22, role: "digital_output" }], loopSteps: ["알림 확인", "화면에 띄우기"],
      assumptions: ["핀 번호는 GPIO(BCM) 번호예요"], humanChecks: ["전지 보드 출력이 5V인지 컴퓨터를 잇기 전에 재기"],
      components: k.components.map((c) => ({ ref: c.ref, type: c.type, valueOrModel: c.valueOrModel, reason: "카드 확인", connection: c.connection, ...(c.catalogId ? { catalogId: c.catalogId } : {}) })), nets
    }, review: { summary: "첫 설계예요. 실물로 확인한 값은 아직 없어요.", hwVerdict: "unknown", hwFinding: "전지 보드와 화면 값은 실물로 확인해야 해요.", measurement: "전원을 넣고 멀티미터 DC 20V로 보드의 3V3와 GND 사이를 재면 3.2~3.4V가 나와야 해요.", swVerdict: "unknown", swFinding: "만들어진 코드는 뼈대예요.", firmwareRun: "뼈대 코드를 올려 버튼을 눌러 봐요." } });
    const good = await call("submit_circuit", args(k.nets));
    expect(good.isError, good.content?.[0]?.text).toBeFalsy();
    expect(good.structuredContent?.blockedChecks).toEqual([]);
    const saved = (await read(projectId))!;
    expect(saved.build!.blueprint.firmware.platform).toBe("linux");
    expect(saved.build!.blueprint.components.filter((c) => !findCard(c.catalogId))).toEqual([]);
    const note = provisionalReasons(saved).find((r) => r.key === "parts")?.detail ?? "";
    expect(note).not.toMatch(/부품 카드가 없어/);
    expect(note).toMatch(/Raspberry Pi Zero 2 W의 3V3 핀 전류 한도/);
    // 같은 회로에 5V 핀(물리 4번)과 GPIO5를 한 줄로 이으면 막힌다
    const bad = await call("submit_circuit", args([...k.nets, net("5V_PULL", "power", "PI1.PIN4", "PI1.GPIO5")]));
    expect(JSON.stringify(bad.structuredContent?.blockedChecks ?? []) + (bad.content?.[0]?.text ?? "")).toMatch(/GPIO_OVERVOLTAGE/);
  });
});

// ───────────────────────── 5. 다섯 프로젝트 회로: 카드 없는 부품 0 ─────────────────────────
type Circuit = { title: string; board: string; supply: number; platform: "arduino" | "linux"; components: CircuitComponent[]; nets: CircuitNet[] };

// 1) 몸에 차는 동작 추적 노드: 보드 + 9축 IMU + 진동 모터(트랜지스터 구동) + 압력 센서 여러 개(멀티플렉서) + 작은 전지
const TRACKER: Circuit = {
  title: "몸 착용 동작 추적 노드", board: "Seeed Studio XIAO ESP32C3", supply: 3.7, platform: "arduino",
  components: [
    comp("U1", "board", "Seeed Studio XIAO ESP32C3", "xiao-esp32c3"), comp("IMU1", "sensor", "BNO086 9축 IMU", "bno08x-imu"),
    comp("M1", "actuator", "코인형 진동 모터", "vibration-motor-coin-10mm"), comp("Q1", "passive", "BC337", "npn-bc337"), comp("D1", "passive", "1N4148", "diode-1n4148"), comp("R1", "passive", "1kΩ 저항", "resistor"),
    comp("MUX1", "sensor", "CD74HC4067 멀티플렉서", "cd74hc4067-mux"), comp("FSR1", "sensor", "FSR 400", "fsr-400"), comp("FSR2", "sensor", "FSR 400", "fsr-400"), comp("R2", "passive", "10kΩ 저항", "resistor"),
    comp("BAT1", "power", "리튬폴리머 400mAh", "lipo-400mah-502535")
  ],
  nets: [
    net("VBAT", "power", "BAT1.+", "U1.BAT"),
    net("3V3", "power", "U1.3V3", "IMU1.3V3", "MUX1.VCC", "M1.+", "D1.K", "FSR1.1", "FSR2.1"),
    net("GND", "ground", "U1.GND", "U1.BAT-", "BAT1.-", "IMU1.GND", "MUX1.GND", "MUX1.EN", "MUX1.S3", "Q1.E", "R2.2"),
    net("SDA", "signal", "U1.D4", "IMU1.SDA"), net("SCL", "signal", "U1.D5", "IMU1.SCL"),
    net("MOTOR_ON", "signal", "U1.D3", "R1.1"), net("Q_BASE", "signal", "R1.2", "Q1.B"), net("MOTOR_LOW", "signal", "M1.-", "Q1.C", "D1.A"),
    net("MUX_SIG", "signal", "U1.D1", "MUX1.SIG", "R2.1"), net("MUX_S0", "signal", "U1.D6", "MUX1.S0"), net("MUX_S1", "signal", "U1.D7", "MUX1.S1"), net("MUX_S2", "signal", "U1.D10", "MUX1.S2"),
    net("FSR_CH0", "signal", "FSR1.2", "MUX1.C0"), net("FSR_CH1", "signal", "FSR2.2", "MUX1.C1")
  ]
};
// 2) 펜에 끼우는 필기 캡처: IMU가 들어 있는 보드 + 광학 움직임 센서 + 필압 센서 + 아주 작은 전지
const PEN: Circuit = {
  title: "펜 부착 필기 캡처", board: "Seeed Studio XIAO nRF52840 Sense", supply: 3.7, platform: "arduino",
  components: [
    comp("U1", "board", "Seeed Studio XIAO nRF52840 Sense", "xiao-nrf52840-sense"), comp("OF1", "sensor", "PAA5100JE 광학 흐름 센서", "optical-flow-paa5100je"),
    comp("FSR1", "sensor", "FSR 400", "fsr-400"), comp("R1", "passive", "10kΩ 저항", "resistor"), comp("BAT1", "power", "리튬폴리머 110mAh", "lipo-110mah-401525")
  ],
  nets: [
    net("VBAT", "power", "BAT1.+", "U1.BAT"), net("3V3", "power", "U1.3V3", "OF1.VCC", "FSR1.1"), net("GND", "ground", "U1.GND", "U1.BAT-", "BAT1.-", "OF1.GND", "R1.2"),
    net("SPI_SCK", "signal", "U1.D8", "OF1.SCK"), net("SPI_MISO", "signal", "U1.D9", "OF1.MISO"), net("SPI_MOSI", "signal", "U1.D10", "OF1.MOSI"), net("FLOW_CS", "signal", "U1.D7", "OF1.CS"),
    net("PRESS", "signal", "U1.D0", "FSR1.2", "R1.1")
  ]
};
// 3) 리눅스 캐릭터 키링: 라즈베리파이 제로 2 W + 화면(SPI) + 버튼 + RGB LED + 전지 보드
const KEYRING: Circuit = {
  title: "리눅스 캐릭터 키링", board: "Raspberry Pi Zero 2 W", supply: 5, platform: "linux",
  components: [
    comp("PI1", "board", "Raspberry Pi Zero 2 W", "raspberry-pi-zero-2-w"), comp("DISP1", "display", "ST7789 2.0인치 화면", "st7789-2in-240x320"), comp("BTN1", "input", "택트 스위치", "tact-switch-12mm"),
    comp("LED1", "indicator", "RGB LED", "rgb-led-5mm-cc"), comp("R1", "passive", "330Ω 저항", "resistor"), comp("R2", "passive", "330Ω 저항", "resistor"), comp("R3", "passive", "330Ω 저항", "resistor"),
    comp("UPS1", "power", "PiSugar 3", "pisugar-3", "socket")
  ],
  nets: [
    net("5V", "power", "UPS1.5V", "PI1.5V"), net("3V3", "power", "PI1.3V3", "DISP1.VCC"), net("GND", "ground", "PI1.GND", "UPS1.GND", "DISP1.GND", "BTN1.2.l", "LED1.K"),
    net("LCD_SCK", "signal", "PI1.GPIO11", "DISP1.SCL"), net("LCD_MOSI", "signal", "PI1.GPIO10", "DISP1.SDA"), net("LCD_CS", "signal", "PI1.GPIO8", "DISP1.CS"), net("LCD_DC", "signal", "PI1.GPIO25", "DISP1.DC"), net("LCD_RST", "signal", "PI1.GPIO27", "DISP1.RES"), net("LCD_BL", "signal", "PI1.GPIO18", "DISP1.BLK"),
    net("BUTTON", "signal", "PI1.GPIO17", "BTN1.1.l"),
    net("LED_R", "signal", "PI1.GPIO22", "R1.1"), net("LED_R2", "signal", "R1.2", "LED1.R"), net("LED_G", "signal", "PI1.GPIO23", "R2.1"), net("LED_G2", "signal", "R2.2", "LED1.G"), net("LED_B", "signal", "PI1.GPIO24", "R3.1"), net("LED_B2", "signal", "R3.2", "LED1.B")
  ]
};
// 4) 카메라·로컬 LLM 로봇: 라즈베리파이 5 + 카메라 + USB 마이크 + 2셀 전지 → 전원 스위치 → 5V 강압 + 모터 드라이버 + 엔코더 모터 둘
//    + I2S 앰프·스피커 + 서보 드라이버(PCA9685)와 카메라를 돌리는 서보.
//    전에는 연결 줄 한도(24줄) 때문에 서보 드라이버·카메라·USB 마이크의 연결을 뺐다. 한도를 40줄로 올린 뒤 모두 넣었다.
const ROBOT: Circuit = {
  title: "카메라·로컬 LLM 로봇", board: "Raspberry Pi 5", supply: 7.4, platform: "linux",
  components: [
    comp("PI1", "board", "Raspberry Pi 5", "raspberry-pi-5"), comp("CAM1", "sensor", "Raspberry Pi Camera Module 3", "rpi-camera-module-3", "socket"), comp("MIC1", "input", "USB 마이크", "usb-device-generic", "socket"),
    comp("BAT1", "power", "2셀 리튬 전지 팩 7.4V", "lipo-2s-7v4-pack"), comp("SW1", "power", "전원 스위치 (Pololu MOSFET 스위치 MP)", "power-switch-pololu-mosfet-mp"), comp("REG1", "power", "5V 강압 모듈 AP63357", "buck-ap63357-5v"),
    comp("DRV1", "actuator", "TB6612FNG 모터 드라이버", "tb6612fng-driver"), comp("M1", "actuator", "N20 엔코더 모터 (왼쪽)", "n20-gearmotor-encoder"), comp("M2", "actuator", "N20 엔코더 모터 (오른쪽)", "n20-gearmotor-encoder"),
    comp("AMP1", "audio", "MAX98357A I2S 앰프", "max98357a-i2s-amp"), comp("SPK1", "audio", "스피커 8Ω 0.5W", "speaker-8ohm-0w5-40mm"),
    comp("PWM1", "actuator", "PCA9685 서보 드라이버", "pca9685-servo-driver"), comp("SV1", "actuator", "SG90 서보 (카메라 좌우)", "sg90-servo"), comp("REG2", "power", "서보용 5V 강압 모듈 AP63357", "buck-ap63357-5v")
  ],
  nets: [
    // 전지 → 전원 스위치 → 강압 모듈·모터 드라이버. 스위치를 끄면 5V와 모터 전원이 함께 끊긴다.
    net("BAT_RAW", "power", "BAT1.+", "SW1.VIN"), net("BAT_7.4V", "power", "SW1.VOUT", "REG1.VIN", "REG2.VIN", "DRV1.VM"),
    // 서보는 움직일 때 전류가 튀어서 라즈베리파이와 같은 5V 줄에 두지 않는다. 서보용 강압 모듈을 따로 둔다.
    net("5V", "power", "REG1.5V", "PI1.5V", "AMP1.VDD"), net("SERVO_5V", "power", "REG2.5V", "PWM1.V+", "SV1.V+"), net("3V3", "power", "PI1.3V3", "DRV1.VCC", "DRV1.STBY", "M1.ENC_VCC", "M2.ENC_VCC", "PWM1.VCC"),
    net("GND", "ground", "BAT1.-", "SW1.GND", "REG1.GND", "REG2.GND", "PI1.GND", "DRV1.GND", "AMP1.GND", "M1.GND", "M2.GND", "PWM1.GND", "PWM1.OE", "SV1.GND"),
    net("PWMA", "signal", "PI1.GPIO12", "DRV1.PWMA"), net("PWMB", "signal", "PI1.GPIO13", "DRV1.PWMB"), net("AIN1", "signal", "PI1.GPIO5", "DRV1.AIN1"), net("AIN2", "signal", "PI1.GPIO6", "DRV1.AIN2"), net("BIN1", "signal", "PI1.GPIO16", "DRV1.BIN1"), net("BIN2", "signal", "PI1.GPIO26", "DRV1.BIN2"),
    net("M1_A", "signal", "DRV1.AO1", "M1.M+"), net("M1_B", "signal", "DRV1.AO2", "M1.M-"), net("M2_A", "signal", "DRV1.BO1", "M2.M+"), net("M2_B", "signal", "DRV1.BO2", "M2.M-"),
    net("ENC1_A", "signal", "PI1.GPIO17", "M1.ENC_A"), net("ENC1_B", "signal", "PI1.GPIO27", "M1.ENC_B"), net("ENC2_A", "signal", "PI1.GPIO22", "M2.ENC_A"), net("ENC2_B", "signal", "PI1.GPIO23", "M2.ENC_B"),
    net("I2S_BCLK", "signal", "PI1.GPIO18", "AMP1.BCLK"), net("I2S_LRCLK", "signal", "PI1.GPIO19", "AMP1.LRCLK"), net("I2S_DIN", "signal", "PI1.GPIO21", "AMP1.DIN"),
    net("SPK_P", "signal", "AMP1.OUT+", "SPK1.+"), net("SPK_N", "signal", "AMP1.OUT-", "SPK1.-"),
    // 서보 드라이버(I2C)와 카메라를 돌리는 서보
    net("SDA", "signal", "PI1.GPIO2", "PWM1.SDA"), net("SCL", "signal", "PI1.GPIO3", "PWM1.SCL"), net("SERVO_PAN", "signal", "PWM1.LED0", "SV1.PWM"),
    // 커넥터로 잇는 것: 카메라 리본 케이블과 USB 마이크
    net("CSI_CAM", "signal", "PI1.CAM0", "CAM1.CSI"), net("USB_MIC", "power", "PI1.USB", "MIC1.USB")
  ]
};
// 5) 저울 다음 버전: I2C 로드셀 ADC + 온도 센서(온도 보정) + 로드셀
const SCALE: Circuit = {
  title: "저울 다음 버전", board: "Seeed Studio XIAO ESP32C3", supply: 5, platform: "arduino",
  components: [
    comp("U1", "board", "Seeed Studio XIAO ESP32C3", "xiao-esp32c3"), comp("ADC1", "sensor", "NAU7802 로드셀 ADC", "nau7802-qwiic-scale"), comp("T1", "sensor", "TMP117 온도 센서", "tmp117-qwiic"), comp("LC1", "sensor", "5kg 바형 로드셀", "loadcell-bar-5kg")
  ],
  nets: [
    net("3V3", "power", "U1.3V3", "ADC1.3V3", "T1.3V3"), net("GND", "ground", "U1.GND", "ADC1.GND", "T1.GND"),
    net("SDA", "signal", "U1.D4", "ADC1.SDA", "T1.SDA"), net("SCL", "signal", "U1.D5", "ADC1.SCL", "T1.SCL"),
    net("LC_E+", "signal", "ADC1.E+", "LC1.RED"), net("LC_E-", "signal", "ADC1.E-", "LC1.BLK"), net("LC_A-", "signal", "ADC1.A-", "LC1.WHT"), net("LC_A+", "signal", "ADC1.A+", "LC1.GRN")
  ]
};
const FIVE: Circuit[] = [TRACKER, PEN, KEYRING, ROBOT, SCALE];
const toBlueprint = (c: Circuit) => blueprint(c.board, c.supply, c.components, c.nets, c.platform);

describe("다섯 프로젝트 회로", () => {
  it("엔코더 신호선은 보드 핀에 이어도 경고하지 않고, 모터 선을 보드 핀에 이으면 경고한다", () => {
    expect(circuitRuleChecks(toBlueprint(ROBOT)).map((c) => c.id)).not.toContain("wiring:inductive-load-on-gpio");
    const pi = comp("PI1", "board", "Raspberry Pi 5", "raspberry-pi-5"), m = comp("M1", "actuator", "N20 엔코더 모터", "n20-gearmotor-encoder");
    const direct = circuitRuleChecks(blueprint("Raspberry Pi 5", 5, [pi, m], [net("GND", "ground", "PI1.GND", "M1.GND"), net("3V3", "power", "PI1.3V3", "M1.ENC_VCC"), net("ENC_A", "signal", "PI1.GPIO17", "M1.ENC_A"), net("MOTOR", "signal", "PI1.GPIO24", "M1.M+")], "linux"));
    const hits = direct.filter((c) => c.id === "wiring:inductive-load-on-gpio");
    expect(hits).toHaveLength(1);
    expect(hits[0].evidence).toMatch(/M1\.M\+/);
  });
  for (const circuit of FIVE) {
    describe(circuit.title, () => {
      it("카드 없는 부품이 0개다", () => {
        const noCard = circuit.components.filter((c) => !findCard(c.catalogId)).map((c) => `${c.ref} ${c.valueOrModel}`);
        expect(noCard).toEqual([]);
        expect(evaluateRules(circuit.components, circuit.nets, circuit.supply).filter((f) => f.ruleId === "CARD_MISSING")).toEqual([]);
        expect(partsNote(toBlueprint(circuit))).not.toMatch(/부품 카드가 없어/);
      });
      it("서버가 받는 크기 안이다 (부품 16개, 연결 40줄, 핀 이름 형식)", () => {
        expect(circuit.components.length).toBeLessThanOrEqual(16);
        expect(circuit.nets.length).toBeLessThanOrEqual(MAX_NETS);
        for (const n of circuit.nets) for (const m of n.members) expect(m, m).toMatch(/^[A-Za-z][A-Za-z0-9_]{0,15}\.[A-Za-z0-9_+\-/.()]{1,20}$/);
      });
      it("카드의 핀 이름으로 배선되고, 기존 규칙에서 막히는 것이 없다", () => {
        const found = evaluateRules(circuit.components, circuit.nets, circuit.supply);
        expect(found.filter((f) => f.severity === "blocked").map((f) => `${f.ruleId}: ${f.message}`)).toEqual([]);
      });
      it("배선 검사기까지 합쳐도 막히는 것이 없다", () => {
        const checks = circuitRuleChecks(toBlueprint(circuit));
        expect(checks.filter((c) => c.verdict === "fail").map((c) => `${c.id}: ${c.message}`)).toEqual([]);
      });
      it("플랫폼이 보드에 맞게 정해진다", () => {
        expect(platformFor(circuit.board)).toBe(circuit.platform);
      });
    });
  }
  it("스티커에는 못 읽은 칸과 원문을 열지 못한 카드만 남는다", () => {
    // 펜: 광학 흐름 센서 카드는 이제 원문(Pimoroni 제품 페이지)으로 채웠다 → 카드 전체 미검증이 아니다
    expect(partsNote(toBlueprint(PEN))).not.toMatch(/PAA5100JE[^.]*데이터시트로 확인되지 않았어요/);
    expect(findCard("optical-flow-paa5100je")!.verifiedAt).toBe("2026-12-07");
    // 키링: PiSugar 카드도 공식 문서로 채웠다. 못 읽은 칸(포고 핀 번호)만 남는다
    expect(partsNote(toBlueprint(KEYRING))).not.toMatch(/PiSugar 3[^.]*데이터시트로 확인되지 않았어요/);
    expect(partsNote(toBlueprint(KEYRING))).toMatch(/PiSugar 3.*포고 핀이 닿는 헤더 핀 번호/);
    expect(partsNote(toBlueprint(KEYRING))).toMatch(/Raspberry Pi Zero 2 W의 3V3 핀 전류 한도/);
    // 저울: 로드셀 카드는 출처가 없어 그대로 미검증
    expect(partsNote(toBlueprint(SCALE))).toMatch(/5kg 바형 로드셀.*데이터시트로 확인되지 않았어요/);
    // 로봇: 원문을 못 연 카드는 없다
    expect(partsNote(toBlueprint(ROBOT))).not.toMatch(/데이터시트로 확인되지 않았어요/);
  });
  it("작은 전지에 큰 충전 전류: 카드가 경고를 싣고 있다 (110mAh 전지와 XIAO ESP32C3의 380mA 충전)", () => {
    expect(findCard("lipo-110mah-401525")!.maxCurrentMa).toBe(110);
    expect(findCard("xiao-esp32c3")!.warnings.join(" ")).toMatch(/380mA/);
    expect(findCard("xiao-nrf52840-sense")!.warnings.join(" ")).toMatch(/50mA/);
  });
  it("라즈베리파이 5를 3A 강압 모듈로 켤 때의 한계가 카드에 적혀 있다", () => {
    expect(findCard("buck-ap63357-5v")!.maxCurrentMa).toBe(3000);
    expect(findCard("raspberry-pi-5")!.warnings.join(" ")).toMatch(/600mA/);
    expect(findCard("buck-ap63357-5v")!.warnings.join(" ")).toMatch(/5V 5A를 권장/);
  });
});

// ───────────────────────── 6. 비어 있던 카드 채우기 (2026-12-07 두 번째 작업) ─────────────────────────
describe("비어 있던 카드를 원문으로 채웠다", () => {
  it("값이 모두 비어 있던 카드 여섯 개가 원문 주소·확인 날짜와 함께 값이 있다", () => {
    for (const id of ["gc9a01-round-1in28", "st7789-240x240", "optical-flow-pmw3901", "pisugar-3", "buck-module-lm2596", "diode-1n4148"]) {
      const card = findCard(id)!;
      expect(card.verifiedAt, id).toBe("2026-12-07");
      expect(card.sourceUrls.length, id).toBeGreaterThan(0);
      expect([card.voltageMin, card.voltageMax, card.maxCurrentMa, card.typicalCurrentMa].some((v) => v != null), id).toBe(true);
      expect(card.warnings.join(" "), id).not.toMatch(/공식 문서를 열지 못해 값이 비어/);
    }
  });
  it("원문에서 읽은 값: 1N4148, LM2596, PiSugar 3, 화면 둘", () => {
    expect(findCard("diode-1n4148")).toMatchObject({ voltageMax: 75, maxCurrentMa: 300 });
    expect(findCard("diode-1n4148")!.sourceUrls[0]).toMatch(/diodes\.com/);
    expect(findCard("buck-module-lm2596")).toMatchObject({ voltageMin: 4.5, voltageMax: 40, maxCurrentMa: 3000 });
    expect(findCard("buck-module-lm2596")!.sourceUrls[0]).toMatch(/ti\.com/);
    expect(findCard("pisugar-3")).toMatchObject({ voltageMin: 5, voltageMax: 5, maxCurrentMa: 2500, i2cAddresses: ["0x57", "0x68"], dimensionsMm: [65, 30, null] });
    expect(findCard("pisugar-3")!.sourceUrls.every((u) => /docs\.pisugar\.com/.test(u))).toBe(true);
    expect(findCard("st7789-240x240")).toMatchObject({ voltageMin: 3.3, voltageMax: 5, dimensionsMm: [35.8, 35.8, 5.3] });
    expect(findCard("gc9a01-round-1in28")).toMatchObject({ voltageMin: 3.3, voltageMax: 5, dimensionsMm: [42.4, 36.2, 5.4] });
  });
  it("칩이 다르면 카드를 나눈다: PMW3901(80mm부터)과 PAA5100JE(15~35mm)는 다른 카드다", () => {
    const far = findCard("optical-flow-pmw3901")!, near = findCard("optical-flow-paa5100je")!;
    expect(far.model).not.toMatch(/PAA5100/);
    expect(far.aliases).not.toContain("PAA5100JE");
    expect(far.warnings.join(" ")).toMatch(/80mm/);
    expect(near.warnings.join(" ")).toMatch(/15~35mm/);
    for (const card of [far, near]) expect(card).toMatchObject({ voltageMin: 3, voltageMax: 5, typicalCurrentMa: 6 });
    expect(near.dimensionsMm).toEqual([24, 24.5, 5]);
    // LM2596 카드는 MP1584·XL4015를 대신하지 않는다 (원문을 열지 못해 카드를 만들지 않았다)
    const buck = findCard("buck-module-lm2596")!;
    expect(buck.aliases.join(" ")).not.toMatch(/MP1584|XL4015/);
    expect(searchCards("MP1584").map((c) => c.id)).not.toContain("buck-module-lm2596");
    expect(buck.warnings.join(" ")).toMatch(/MP1584·XL4015.*카드를 만들지 못했어요/);
  });
  it("원문을 끝내 열지 못한 PMW3360은 숫자를 채우지 않고 그대로 둔다", () => {
    const card = findCard("mouse-sensor-pmw3360")!;
    expect(card.verifiedAt).toBeNull();
    expect([card.voltageMin, card.voltageMax, card.typicalCurrentMa, card.maxCurrentMa, card.dimensionsMm]).toEqual([null, null, null, null, null]);
  });
  it("어느 회사의 어느 모듈 기준인지 카드에 적혀 있다", () => {
    for (const [id, who] of [["gc9a01-round-1in28", /Adafruit.*6178/], ["st7789-240x240", /Adafruit.*4313/], ["optical-flow-pmw3901", /Pimoroni/], ["optical-flow-paa5100je", /Pimoroni/], ["bno055-adafruit", /Adafruit/], ["bno085-adafruit", /Adafruit.*4754/], ["power-switch-pololu-mosfet-mp", /Pololu/], ["pca9685-servo-driver", /Adafruit.*815/], ["max98357a-i2s-amp", /Adafruit.*3006/], ["tb6612fng-driver", /Pololu/]] as Array<[string, RegExp]>) {
      const card = findCard(id)!;
      expect(`${card.model} ${card.warnings.join(" ")}`, id).toMatch(who);
    }
  });
});

describe("만들지 못했던 카드", () => {
  it("BNO055: Adafruit 모듈 기준 카드가 있고, 3~5V·주소 0x28/0x29·핀 이름이 설계 파일과 같다", () => {
    const card = findCard("bno055-adafruit")!;
    expect(card).toMatchObject({ verifiedAt: "2026-12-07", voltageMin: 3, voltageMax: 5, i2cAddresses: ["0x28", "0x29"], dimensionsMm: [20, 27, 4] });
    expect(card.pins.map((p) => p.name)).toEqual(["VIN", "3Vo", "GND", "SDA", "SCL", "RST", "PS0", "PS1", "INT", "ADR"]);
    // 칩 데이터시트를 열지 못한 전류는 비워 두고 이름을 적었다
    expect(card.typicalCurrentMa).toBeNull();
    expect(cardUnknowns(card)).toContain("쓰는 전류");
    // 5V 보드(UNO)의 5V에 이어도 전압 규칙에서 막히지 않는다. 3.3V 전용인 스파크펀 BNO08x는 막힌다
    const uno = comp("U1", "board", "Arduino UNO R3", "arduino-uno-r3");
    const wire = (id: string, vin: string) => evaluateRules([uno, comp("IMU1", "sensor", "IMU", id)], [net("5V", "power", "U1.5V", `IMU1.${vin}`), net("GND", "ground", "U1.GND.1", "IMU1.GND")], 5);
    expect(ids(wire("bno055-adafruit", "VIN"))).toEqual([]);
    expect(ids(wire("bno08x-imu", "3V3")).length).toBeGreaterThan(0);
  });
  it("Adafruit BNO085는 스파크펀 모듈과 전압·기본 주소가 달라 카드가 따로 있다", () => {
    const ada = findCard("bno085-adafruit")!, sf = findCard("bno08x-imu")!;
    expect(ada).toMatchObject({ voltageMin: 3, voltageMax: 5, dimensionsMm: [25.6, 22.7, 4.6] });
    expect(ada.i2cAddresses[0]).toBe("0x4A");
    expect(sf.i2cAddresses[0]).toBe("0x4B");
    expect(sf.voltageMax).toBe(3.6);
    // 스파크펀 카드의 INT·RST 표기는 스파크펀 하드웨어 문서로 확인해 미검증 목록에서 빠졌다
    expect(cardUnknowns(sf).join(" ")).not.toMatch(/INT·RST/);
    expect(sf.sourceUrls.join(" ")).toMatch(/docs\.sparkfun\.com/);
  });
  it("큰 전류용 전원 스위치: 2셀 팩 전압(8.4V)과 모터 전류(수 A)를 다룬다", () => {
    const card = findCard("power-switch-pololu-mosfet-mp")!;
    expect(card).toMatchObject({ verifiedAt: "2026-12-07", voltageMin: 4.5, voltageMax: 32, maxCurrentMa: 4000 });
    expect(card.voltageMax!).toBeGreaterThanOrEqual(8.4);
    // 작은 전류용 슬라이드 스위치(500mA)와는 다른 카드다
    expect(findCard("slide-switch-spdt")!.maxCurrentMa).toBe(500);
    expect(card.maxCurrentMa!).toBeGreaterThan(findCard("n20-gearmotor-encoder")!.maxCurrentMa! * 2 + 2000);
    expect(card.warnings.join(" ")).toMatch(/비상 정지/);
    expect(card.sourceUrls[0]).toMatch(/pololu\.com\/product\/2814/);
  });
  it("2셀 리튬 보호·충전 기판은 원문을 찾지 못해 카드를 만들지 않았다 (지어낸 카드가 없다)", () => {
    expect(PART_CARDS.filter((c) => /2셀.*(보호|충전) 기판|2S BMS|2S 충전/.test(`${c.model} ${c.aliases.join(" ")}`))).toEqual([]);
    expect(findCard("lipo-2s-7v4-pack")!.warnings.join(" ")).toMatch(/2셀 전용/);
  });
});

describe("이제 열 수 있는 원문으로 채운 칸", () => {
  it("TB6612FNG: 모터 전원 최소 전압과 출력 핀 표기(Pololu 문서)", () => {
    const card = findCard("tb6612fng-driver")!;
    expect(card.voltageMin).toBe(2.5);
    expect(card.warnings.join(" ")).toMatch(/4\.5~13\.5V/);
    expect(cardUnknowns(card)).toEqual(["치수"]);
    expect(card.sourceUrls.join(" ")).toMatch(/pololu\.com\/product\/713/);
  });
  it("PCA9685: Adafruit 기판의 핀 표기·V+ 6V 한도·치수", () => {
    const card = findCard("pca9685-servo-driver")!;
    expect(card.dimensionsMm).toEqual([62.5, 25.4, 3]);
    expect(card.pins.find((p) => p.name === "V+")!.maxV).toBe(6);
    expect(resolvePin(card, "VDD")?.name).toBe("VCC");
    expect(cardUnknowns(card)).toEqual(["칩이 쓰는 전류"]);
    // 서보 전원 핀에 2셀 전지 전압을 바로 넣으면 막힌다
    const found = evaluateRules([comp("BAT1", "power", "2셀 팩", "lipo-2s-7v4-pack"), comp("PWM1", "actuator", "PCA9685", "pca9685-servo-driver")], [net("VBAT", "power", "BAT1.+", "PWM1.V+"), net("GND", "ground", "BAT1.-", "PWM1.GND")], 7.4);
    expect(ids(found)).toContain("SUPPLY_OVER");
  });
  it("MAX98357A: Adafruit 기판의 핀 순서와 치수", () => {
    const card = findCard("max98357a-i2s-amp")!;
    expect(card.dimensionsMm).toEqual([19.4, 17.8, 3]);
    expect(cardUnknowns(card)).toEqual(["소리를 낼 때의 최대 전류"]);
    expect(card.warnings.join(" ")).toMatch(/Vin·GND·SD·GAIN·DIN·BCLK·LRC/);
  });
  it("HX711: 데이터시트의 전류가 전류 칸에 들어 있다", () => {
    expect(findCard("hx711-module")!.typicalCurrentMa).toBe(1.5);
    expect(findCard("hx711-module")!.warnings.join(" ")).toMatch(/로드셀에 흐르는 전류는 들어 있지 않아요/);
  });
  it("아직 원문에 없는 칸은 그대로 미검증이다 (라즈베리파이 3V3 핀 전류, XIAO 보드 높이)", () => {
    expect(findCard("raspberry-pi-5")!.board!.rail3v3MaxMa).toBeNull();
    expect(cardUnknowns(findCard("raspberry-pi-zero-2-w")!)).toContain("3V3 핀 전류 한도");
    expect(cardUnknowns(findCard("xiao-esp32c3")!)).toContain("보드 높이");
  });
});

describe("로봇 회로: 전원 스위치와 연결 줄 한도", () => {
  it("전지와 나머지 회로 사이에 큰 전류용 전원 스위치가 있다", () => {
    const sw = ROBOT.components.find((c) => c.catalogId === "power-switch-pololu-mosfet-mp")!;
    expect(sw).toBeTruthy();
    const netOf = (member: string) => ROBOT.nets.find((n) => n.members.includes(member))!;
    // 전지 +는 스위치 입력에만 닿고, 강압 모듈과 모터 드라이버는 스위치 출력 뒤에 있다
    expect(netOf("BAT1.+").members).toEqual(["BAT1.+", `${sw.ref}.VIN`]);
    expect(netOf(`${sw.ref}.VOUT`).members).toEqual(expect.arrayContaining(["REG1.VIN", "DRV1.VM"]));
  });
  it("전에 뺐던 서보 드라이버·카메라·USB 마이크가 연결까지 들어 있고, 줄 수가 옛 한도(24)를 넘는다", () => {
    const members = ROBOT.nets.flatMap((n) => n.members);
    for (const m of ["PWM1.SDA", "PWM1.SCL", "PWM1.V+", "PWM1.LED0", "CAM1.CSI", "PI1.CAM0", "MIC1.USB", "PI1.USB"]) expect(members, m).toContain(m);
    expect(ROBOT.nets.length).toBeGreaterThan(24);
    expect(ROBOT.nets.length).toBeLessThanOrEqual(MAX_NETS);
    // 서보는 라즈베리파이와 같은 5V 줄에 있지 않다 (움직일 때 전압이 떨어진다)
    expect(ROBOT.nets.find((n) => n.members.includes("SV1.V+"))!.members).not.toContain("PI1.5V");
    expect(evaluateRules(ROBOT.components, ROBOT.nets, ROBOT.supply).map((f) => f.ruleId)).not.toContain("MOTOR_ON_BOARD_POWER");
  });
  it("서버가 한도(64줄)까지 받고 한 줄 더는 거절한다. AI에게 보이는 입력 설명도 같은 값이다", async () => {
    expect(MAX_NETS).toBe(64);
    const seed = (nets: CircuitNet[]) => ({
      title: "카메라 로봇", board: "Raspberry Pi 5", supplyVoltage: 7.4, sensor: "카메라", actuator: "모터", camera: "Camera Module 3", platform: "linux",
      enclosure: { widthMm: 160, depthMm: 120, heightMm: 80, wallMm: 2 }, behavior: "카메라로 보고 바퀴로 움직여요.", pinAssignments: [], loopSteps: ["보기", "움직이기"], assumptions: [], humanChecks: [],
      components: ROBOT.components.map((c) => ({ ref: c.ref, type: c.type, valueOrModel: c.valueOrModel, reason: "로봇", connection: c.connection, ...(c.catalogId ? { catalogId: c.catalogId } : {}) })), nets
    });
    const review = { summary: "첫 설계예요.", hwVerdict: "unknown", hwFinding: "실물로 확인하지 않았어요.", measurement: "강압 모듈 출력을 멀티미터로 재면 4.9~5.2V가 나와야 해요.", swVerdict: "unknown", swFinding: "뼈대 코드예요.", firmwareRun: "모터를 한 바퀴 돌려 봐요." };
    const { buildFromSubmission } = await import("../apps/web/lib/build-pipeline");
    const built = buildFromSubmission(seed(ROBOT.nets), review);
    expect(built.blueprint.nets).toHaveLength(ROBOT.nets.length);
    expect(built.checks.filter((c) => c.severity === "blocked").map((c) => `${c.id}: ${c.message}`)).toEqual([]);
    const pad = Array.from({ length: MAX_NETS + 1 - ROBOT.nets.length }, (_, i) => net(`EXTRA_${i}`, "ground", "PI1.GND", "REG1.GND"));
    expect(() => buildFromSubmission(seed([...ROBOT.nets, ...pad]), review)).toThrow();
    const { TOOLS } = await import("../apps/web/lib/mcp-tools");
    expect(JSON.stringify(TOOLS.find((t: { name: string }) => t.name === "submit_circuit"))).toContain(`"maxItems":${MAX_NETS}`);
  });
});

describe("치수만 빈 카드는 낮은 단계 표시로 따로 보인다", () => {
  const uno = comp("U1", "board", "Arduino UNO R3", "arduino-uno-r3");
  const reasons = (...comps: CircuitComponent[]) => provisionalReasons(project(blueprint("Arduino UNO R3", 5, [uno, ...comps], [])));
  it("치수만 못 읽은 카드(TB6612FNG)는 '부품 값 미검증'이 아니라 '치수는 직접 재 주세요'로 나온다", () => {
    const got = reasons(comp("DRV1", "actuator", "TB6612FNG", "tb6612fng-driver"));
    expect(got.map((r) => r.key)).toEqual(["dimensions"]);
    expect(got[0]).toMatchObject({ level: "low", label: "치수는 직접 재 주세요" });
    expect(got[0].detail).toMatch(/TB6612FNG.*치수/);
    expect(got[0].detail).toMatch(/실물을 자로 재서/);
  });
  it("전압·전류·핀이 빈 카드는 전처럼 '부품 값 미검증'이고 낮은 단계가 아니다", () => {
    const got = reasons(comp("PWM1", "actuator", "PCA9685", "pca9685-servo-driver"));
    expect(got.map((r) => r.key)).toEqual(["parts"]);
    expect(got[0].level).toBeUndefined();
    expect(got[0].detail).toMatch(/칩이 쓰는 전류/);
  });
  it("둘 다 빈 카드는 두 표시가 함께 나오고, 치수 칸이 사라지지 않는다", () => {
    const got = reasons(comp("PI1", "board", "Raspberry Pi 5", "raspberry-pi-5"));
    expect(got.map((r) => r.key)).toEqual(["parts", "dimensions"]);
    expect(got[0].detail).toMatch(/3V3 핀 전류 한도/);
    expect(got[0].detail).not.toMatch(/보드 높이/);
    expect(got[1].detail).toMatch(/Raspberry Pi 5의 보드 높이/);
  });
  it("원문을 열지 못한 카드와 카드 없는 부품은 치수 표시로 내려가지 않는다", () => {
    const got = reasons(comp("OF1", "sensor", "마우스 센서", "mouse-sensor-pmw3360"), comp("X1", "sensor", "이름 모를 센서"));
    expect(got.map((r) => r.key)).toEqual(["parts"]);
    expect(got[0].detail).toMatch(/PMW3360.*데이터시트로 확인되지 않았어요/);
    expect(got[0].detail).toMatch(/이름 모를 센서.*부품 카드가 없어/);
  });
  it("가르는 기준: 치수 낱말만 있으면 치수, 전기 낱말이 섞이면 설계 칸으로 둔다", () => {
    for (const name of ["치수", "보드 높이", "두께", "꼬리 길이", "기판 포함 치수", "전지를 붙인 전체 두께"]) expect(isDimensionOnly(name), name).toBe(true);
    for (const name of ["동작 전압", "3V3 핀 전류 한도", "핀 배치", "로직 전압", "핀 위치(실물 사진에서 잰 값)", "모듈 핀 표기", "쓰는 전류", "커넥터 종류"]) expect(isDimensionOnly(name), name).toBe(false);
    expect(splitUnknowns(findCard("raspberry-pi-5")!).dimensions).toEqual(["보드 높이"]);
  });
  it("find_part_cards 결과에 '직접 잴 치수'가 따로 실리고, 미검증 목록에서는 빠지지 않는다", () => {
    const s = cardSummary(findCard("tb6612fng-driver")!);
    expect(s.measureYourself).toEqual(["치수"]);
    expect(s.unverified).toEqual(["치수"]);
  });
  it("내려받는 문서의 스티커도 두 단계로 나뉜다", async () => {
    const { stickerHtml } = await import("../apps/web/lib/provisional");
    const html = stickerHtml(reasons(comp("PI1", "board", "Raspberry Pi 5", "raspberry-pi-5")));
    expect(html).toMatch(/바뀔 수 있어요[\s\S]*부품 값 미검증/);
    expect(html).toMatch(/📏 치수는 직접 재 주세요/);
    expect(stickerHtml(reasons(comp("DRV1", "actuator", "TB6612FNG", "tb6612fng-driver")))).not.toMatch(/바뀔 수 있어요/);
  });
});
