import { describe, expect, it } from "vitest";
import { buildFromSubmission } from "../apps/web/lib/build-pipeline";
import { MAX_COMPONENTS, MAX_INTERNALS, MAX_NETS, MAX_NET_MEMBERS, MAX_SHAPES, MAX_UNIT_PARTS, MAX_UNIT_PINS } from "../apps/web/lib/limits";
import { TOOLS } from "../apps/web/lib/mcp-tools";
import { UnitInputSchema } from "../apps/web/lib/units";

// 서보가 많은 로봇(팔 둘·머리·바퀴)이 회로와 형태에 통째로 들어가는지. 한도는 그대로 있어서 끝없이 받지는 않는다.
const review = { summary: "첫 설계예요.", hwVerdict: "unknown", hwFinding: "실물로 확인하지 않았어요.", measurement: "강압 모듈 출력을 재면 5V 근처가 나와야 해요.", swVerdict: "unknown", swFinding: "뼈대 코드예요.", firmwareRun: "서보를 하나씩 움직여 봐요." };
const comp = (ref: string, type: string, valueOrModel: string, catalogId?: string) => ({ ref, type, valueOrModel, reason: "로봇", connection: "solder", ...(catalogId ? { catalogId } : {}) });

function robot(servos: number, extraNets = 0) {
  const refs = Array.from({ length: servos }, (_, i) => `SV${i + 1}`);
  const drivers = Array.from({ length: Math.ceil(servos / 16) }, (_, i) => `PWM${i + 1}`);
  return {
    title: "상체 로봇", board: "Raspberry Pi 5", supplyVoltage: 7.4, sensor: "카메라", actuator: "서보", camera: "없음", platform: "linux",
    enclosure: { widthMm: 200, depthMm: 150, heightMm: 300, wallMm: 2 }, behavior: "팔과 머리를 움직여요.", pinAssignments: [], loopSteps: ["자세 읽기", "움직이기"], assumptions: [], humanChecks: [],
    components: [comp("PI1", "board", "Raspberry Pi 5", "raspberry-pi-5"), comp("BAT1", "power", "2셀 리튬 전지 팩", "lipo-2s-7v4-pack"), comp("REG1", "power", "5V 강압 모듈", "buck-ap63357-5v"),
      ...drivers.map((ref) => comp(ref, "actuator", "PCA9685 서보 드라이버", "pca9685-servo-driver")), ...refs.map((ref) => comp(ref, "actuator", "SG90 서보", "sg90-servo"))],
    nets: [
      { name: "VBAT", kind: "power", members: ["BAT1.+", "REG1.VIN"] },
      { name: "5V_SERVO", kind: "power", members: ["REG1.VOUT", ...drivers.map((d) => `${d}.V+`), ...refs.map((r) => `${r}.V+`)] },
      { name: "3V3", kind: "power", members: ["PI1.3V3", ...drivers.map((d) => `${d}.VCC`)] },
      { name: "GND", kind: "ground", members: ["PI1.GND", "BAT1.-", "REG1.GND", ...drivers.map((d) => `${d}.GND`), ...refs.map((r) => `${r}.GND`)] },
      { name: "SDA", kind: "signal", members: ["PI1.GPIO2", ...drivers.map((d) => `${d}.SDA`)] },
      { name: "SCL", kind: "signal", members: ["PI1.GPIO3", ...drivers.map((d) => `${d}.SCL`)] },
      ...refs.map((r, i) => ({ name: `SERVO_${i + 1}`, kind: "signal", members: [`PWM${Math.floor(i / 16) + 1}.PWM${i % 16}`, `${r}.PWM`] })),
      ...Array.from({ length: extraNets }, (_, i) => ({ name: `EXTRA_${i}`, kind: "ground", members: ["PI1.GND", "REG1.GND"] }))
    ]
  };
}

describe("크기 한도: 서보 많은 로봇", () => {
  it("서보 20개 로봇(부품 25개, 연결 26줄, GND 줄에 단자 25개)을 받는다. 전에는 부품 24개·단자 16개에서 막혔다", () => {
    const seed = robot(20);
    expect(seed.components.length).toBeGreaterThan(24);
    expect(seed.nets.find((n) => n.name === "GND")!.members.length).toBeGreaterThan(16);
    const built = buildFromSubmission(seed, review);
    expect(built.blueprint.components).toHaveLength(seed.components.length);
    expect(built.blueprint.nets).toHaveLength(seed.nets.length);
  });
  it("한도는 그대로 있다: 부품·연결 줄·한 줄의 단자가 한도를 넘으면 거절한다", () => {
    expect(MAX_COMPONENTS).toBe(48);
    expect(() => buildFromSubmission(robot(MAX_COMPONENTS), review)).toThrow(); // 서보 48개 + 보드·전원
    const full = robot(20);
    expect(() => buildFromSubmission(robot(20, MAX_NETS + 1 - full.nets.length), review)).toThrow();
    const wide = robot(20);
    wide.nets[3].members = [...wide.nets[3].members, ...Array.from({ length: MAX_NET_MEMBERS }, () => "PI1.GND")];
    expect(() => buildFromSubmission(wide, review)).toThrow();
  });
  it("AI에게 보이는 입력 설명이 같은 값이다", () => {
    const circuit = JSON.stringify(TOOLS.find((t) => t.name === "submit_circuit"));
    expect(circuit).toContain(`"maxItems":${MAX_COMPONENTS}`);
    expect(circuit).toContain(`"maxItems":${MAX_NETS}`);
    expect(circuit).toContain(`"maxItems":${MAX_SHAPES}`);
    expect([MAX_SHAPES, MAX_INTERNALS]).toEqual([40, 40]);
  });
  it("장치 하나에 부품 32개·핀 24개까지", () => {
    const unit = (parts: number, pins: number) => ({ id: "body", name: "몸통", role: "서보를 움직여요", boardRef: "U1", refs: Array.from({ length: parts }, (_, i) => `SV${i}`), behavior: "움직여요",
      pinAssignments: Array.from({ length: pins }, (_, i) => ({ symbol: `SERVO_${i}`, pin: i, role: "servo" })), loopSteps: ["움직이기"] });
    expect(UnitInputSchema.safeParse(unit(MAX_UNIT_PARTS, MAX_UNIT_PINS)).success).toBe(true);
    expect(UnitInputSchema.safeParse(unit(MAX_UNIT_PARTS + 1, 1)).success).toBe(false);
    expect(UnitInputSchema.safeParse(unit(1, MAX_UNIT_PINS + 1)).success).toBe(false);
  });
});
