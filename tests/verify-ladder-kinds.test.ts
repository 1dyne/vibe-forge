import { describe, expect, it } from "vitest";
import { buildLadder, judge } from "../apps/web/lib/verify-ladder";
import { PART_CARDS, findCard } from "../apps/web/lib/parts/catalog";
import { partKinds } from "../apps/web/lib/parts/part-kind";
import type { CircuitComponent, CircuitNet, LocalProject } from "../apps/web/lib/project-types";

// 검증 사다리의 칸이 카드 id가 아니라 부품의 종류·버스·전원 역할에서 나오는지 본다.
// 새로 더한 카드(HX711, IMU, 햅틱 드라이버, 모터 드라이버, 강압 모듈, 2셀 팩, LED 스트립, 카메라)에도 맞는 칸이 붙어야 하고,
// 리눅스 보드에는 Arduino IDE 칸이 하나도 없어야 한다.

const c = (ref: string, catalogId: string): CircuitComponent => ({ ref, type: "part", valueOrModel: findCard(catalogId)?.model ?? catalogId, reason: "", catalogId });
const net = (name: string, kind: CircuitNet["kind"], ...members: string[]): CircuitNet => ({ name, kind, members });
const project = (components: CircuitComponent[], nets: CircuitNet[] = [], tools: string[] = ["멀티미터"]) => ({
  build: { blueprint: { components, nets } }, workflow: { profile: { tools, toolsConfirmed: true, firmwareExperience: "none", coreBehavior: "" } }
}) as unknown as LocalProject;
const idsOf = (components: CircuitComponent[], nets: CircuitNet[] = []) => buildLadder(project(components, nets)).rungs.map((r) => r.id);
const allText = (components: CircuitComponent[], nets: CircuitNet[] = []) => JSON.stringify(buildLadder(project(components, nets)).rungs);

describe("부품 종류 읽기", () => {
  it("카드의 이름과 type에서 종류를 읽는다", () => {
    const kinds = (id: string) => partKinds(findCard(id));
    expect(kinds("hx711-module")).toContain("loadcell-adc");
    expect(kinds("nau7802-qwiic-scale")).toContain("loadcell-adc");
    expect(kinds("loadcell-bar-5kg")).toEqual(["loadcell"]);
    for (const id of ["bno08x-imu", "bno055-adafruit", "icm20948-qwiic", "lsm6dso-qwiic", "mpu6050-gy521"]) expect(kinds(id), id).toContain("imu");
    expect(kinds("drv2605l-haptic")).toContain("haptic-driver");
    expect(kinds("tb6612fng-driver")).toEqual(["motor-driver"]);
    expect(kinds("a4988-stepper-driver")).toEqual(["stepper-driver"]);
    expect(kinds("pca9685-servo-driver")).toEqual(["servo-driver"]);
    expect(kinds("servo-mg995-standard")).toEqual(["servo"]);
    expect(kinds("buck-ap63357-5v")).toContain("buck");
    expect(kinds("buck-module-lm2596")).toContain("buck");
    expect(kinds("lipo-2s-7v4-pack")).toEqual(["multi-cell-pack"]);
    expect(kinds("neopixel-strip-60")).toEqual(["led-strip"]);
    expect(kinds("rpi-camera-module-3")).toContain("camera");
    expect(kinds("vl53l1x-pololu")).toContain("tof");
    expect(kinds("myoware-2-emg")).toContain("emg");
    expect(kinds("emergency-stop-switch")).toEqual(["e-stop"]);
    expect(kinds("psu-5v-4a")).toEqual(["mains-supply"]);
    // 보드와 저항은 종류 칸이 없다
    expect(kinds("resistor")).toEqual([]);
    expect(kinds("usb-device-generic")).toEqual([]);
  });
  it("센서·구동기·화면·전원 카드는 거의 모두 확인 칸을 얻는다", () => {
    // 종류 칸도, 전원 전압 칸도, I2C 칸도, 카드 id 칸도 없는 부품은 사다리에서 빈 채로 남는다. 그런 카드를 세어 둔다.
    const bare = PART_CARDS.filter((card) => ["sensor", "actuator", "display"].includes(card.type) && card.verifiedAt).filter((card) => {
      const rungs = buildLadder(project([c("U1", "esp32-devkit-v1"), c("X1", card.id)])).rungs.filter((r) => r.partRef === "X1");
      return rungs.length === 0;
    }).map((card) => card.id);
    expect(bare).toEqual([]);
  });
});

describe("사다리: 종류에서 나오는 칸", () => {
  it("저울: 측정 칩에 전원 전압·주소·영점·보정 칸이 붙는다", () => {
    const ids = idsOf([c("U1", "xiao-esp32c3"), c("ADC1", "nau7802-qwiic-scale"), c("LC1", "loadcell-bar-5kg")]);
    expect(ids).toEqual(expect.arrayContaining(["i2c-scan:ADC1", "kind-loadcell-zero:ADC1", "kind-loadcell-calibrate:ADC1"]));
    expect(idsOf([c("U1", "arduino-uno-r3"), c("ADC1", "hx711-module")])).toEqual(expect.arrayContaining(["kind-loadcell-zero:ADC1", "kind-loadcell-calibrate:ADC1"]));
  });
  it("웨어러블: IMU·햅틱·근전도", () => {
    const ladder = buildLadder(project([c("U1", "xiao-esp32c3"), c("IMU1", "bno08x-imu"), c("H1", "drv2605l-haptic"), c("E1", "myoware-2-emg")]));
    const ids = ladder.rungs.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["kind-imu-still:IMU1", "kind-imu-drift:IMU1", "kind-haptic-buzz:H1", "kind-emg-battery:E1", "kind-emg-flex:E1"]));
    // 몸에 붙이기 전 확인은 전원을 넣기 전 단계다
    expect(ladder.rungs.find((r) => r.id === "kind-emg-battery:E1")!.stage).toBe("prepower");
    expect(ladder.rungs.find((r) => r.id === "kind-imu-drift:IMU1")!.stage).toBe("together");
  });
  it("무드등: LED 스트립과 어댑터", () => {
    const ladder = buildLadder(project([c("U1", "xiao-esp32s3-sense"), c("LED1", "neopixel-strip-60"), c("PS1", "psu-5v-4a")]));
    const ids = ladder.rungs.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["kind-led-power:LED1", "kind-led-first:LED1", "kind-led-full:LED1", "kind-supply-output:PS1", "kind-camera-shot:U1"]));
    expect(ladder.rungs.find((r) => r.id === "kind-led-power:LED1")!.stage).toBe("prepower");
  });
  it("로봇: 모터 드라이버·서보·강압 모듈·2셀 팩·비상 정지", () => {
    const ladder = buildLadder(project([c("U1", "esp32-devkit-v1"), c("M1", "tb6612fng-driver"), c("SV1", "servo-mg995-standard"), c("PW1", "buck-module-lm2596"), c("B1", "lipo-2s-7v4-pack"), c("ES1", "emergency-stop-switch"), c("ST1", "a4988-stepper-driver")]));
    const ids = ladder.rungs.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["kind-motor-driver-spin:M1", "kind-servo-sweep:SV1", "kind-buck-output:PW1", "kind-pack-voltage:B1", "kind-estop-open:ES1", "kind-estop-stop:ES1", "kind-stepper-limit:ST1", "kind-stepper-turn:ST1"]));
    // 전원 핀이 둘인 드라이버는 핀마다 그 핀의 범위로 잰다
    const vcc = ladder.rungs.find((r) => r.id === "part-supply:M1:VCC")!;
    expect(vcc.expectedRange).toMatchObject({ kind: "number", min: 2.7, max: 5.5, unit: "V" });
    expect(judge(vcc, { value: 3.3 })).toBe("pass");
    expect(judge(vcc, { value: 7.4 })).toBe("fail");
    // 서보 전원: 카드의 4.8~6V
    expect(ladder.rungs.find((r) => r.id === "part-supply:SV1")!.expectedRange).toMatchObject({ min: 4.8, max: 6 });
    // 강압 출력은 출처 있는 숫자가 없어 값만 받는다
    expect(ladder.rungs.find((r) => r.id === "kind-buck-output:PW1")!.expectedRange).toBeNull();
    expect(ladder.rungs.find((r) => r.id === "kind-estop-open:ES1")!.stage).toBe("prepower");
  });
  it("카드 id로 묶인 예전 칸이 있는 부품에는 겹쳐 만들지 않는다", () => {
    const ids = idsOf([c("U1", "arduino-uno-r3"), c("M1", "drv8833-driver"), c("SV1", "sg90-servo")]);
    expect(ids).toEqual(expect.arrayContaining(["drv8833-supply:M1", "drv8833-spin:M1", "servo-brownout:SV1"]));
    expect(ids.filter((id) => id.startsWith("kind-"))).toEqual([]);
    expect(ids).not.toContain("part-supply:M1");
  });
  it("값이 빈 카드에는 숫자 기준을 만들지 않는다", () => {
    const ladder = buildLadder(project([c("U1", "esp32-devkit-v1"), c("SV1", "mg996r-servo")]));
    expect(ladder.rungs.some((r) => r.id.startsWith("part-supply:SV1"))).toBe(false);
    expect(ladder.rungs.map((r) => r.id)).toContain("kind-servo-sweep:SV1");
  });
});

describe("사다리: 리눅스 보드", () => {
  const pi = [c("U1", "raspberry-pi-5"), c("D1", "rpi-touch-display-2"), c("T1", "tmp117-qwiic"), c("K1", "usb-keyboard-generic")];
  it("켜기·터미널·핀 확인이 나오고 Arduino IDE 칸은 없다", () => {
    const ladder = buildLadder(project(pi));
    const ids = ladder.rungs.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["linux-boot", "linux-console", "linux-gpio", "linux-power-ok", "linux-heat", "linux-shutdown"]));
    expect(ids).not.toContain("upload-blink");
    expect(ids).not.toContain("upload-serial");
    expect(ids).not.toContain("upload-fails");
    expect(allText(pi)).not.toMatch(/Arduino|Blink|i2c_scanner|시리얼 모니터에 찍히는 주소/);
    expect(ladder.rungs.filter((r) => r.stage === "upload").map((r) => r.id)).toEqual(["linux-boot", "linux-console", "linux-gpio"]);
  });
  it("모든 리눅스 보드 카드에서 같다", () => {
    for (const card of PART_CARDS.filter((x) => x.board?.platform === "linux")) expect(allText([c("U1", card.id), c("T1", "tmp117-qwiic")]), card.id).not.toMatch(/Arduino|Blink/);
  });
  it("I2C는 i2cdetect로 보고, 주소 기준은 부품 카드에서 온다", () => {
    const rung = buildLadder(project(pi)).rungs.find((r) => r.id === "i2c-scan:T1")!;
    expect(rung.how.join(" ")).toContain("i2cdetect");
    expect(judge(rung, { text: "0x48" })).toBe("pass");
    expect(judge(rung, { text: "0x3c" })).toBe("fail");
  });
  it("온도 기준 80℃는 공식 문서 출처가 있다", () => {
    const rung = buildLadder(project(pi)).rungs.find((r) => r.id === "linux-heat")!;
    expect(rung.expectedRange).toMatchObject({ kind: "number", max: 80, unit: "℃" });
    expect((rung.expectedRange as { sourceUrl: string }).sourceUrl).toContain("frequency-management");
    expect(rung.needsMultimeter).toBe(false);
    expect(judge(rung, { value: 62 })).toBe("pass");
    expect(judge(rung, { value: 84 })).toBe("fail");
  });
  it("리눅스 보드와 작은 보드를 함께 쓰면 보드마다 맞는 칸이 나온다", () => {
    const parts = [c("U1", "raspberry-pi-5"), c("U2", "xiao-esp32c3"), c("IMU1", "bno08x-imu"), c("T1", "tmp117-qwiic")];
    const nets = [net("SDA_A", "signal", "U2.D4", "IMU1.SDA"), net("SDA_B", "signal", "U1.GPIO2", "T1.SDA")];
    const ladder = buildLadder(project(parts, nets));
    const ids = ladder.rungs.map((r) => r.id);
    expect(ids).toEqual(expect.arrayContaining(["linux-boot", "upload-blink", "upload-serial", "upload-fails"]));
    // 작은 보드에 이은 IMU는 스캐너 예제, 리눅스 보드에 이은 온도 센서는 i2cdetect
    expect(ladder.rungs.find((r) => r.id === "i2c-scan:IMU1")!.how.join(" ")).toContain("i2c_scanner");
    expect(ladder.rungs.find((r) => r.id === "i2c-scan:T1")!.how.join(" ")).toContain("i2cdetect");
    // Blink 칸은 작은 보드(U2)를 가리킨다
    expect(ladder.rungs.find((r) => r.id === "upload-fails")!.probePoints + ladder.rungs.find((r) => r.id === "upload-fails")!.title).not.toContain("U1");
  });
  it("작은 보드가 둘이면 둘째 보드의 칸은 id에 보드 이름이 붙는다", () => {
    const ids = idsOf([c("U1", "esp32-devkit-v1"), c("U2", "xiao-esp32c3")]);
    expect(ids).toEqual(expect.arrayContaining(["upload-blink", "upload-blink:U2", "upload-serial:U2", "upload-fails:U2"]));
  });
});
