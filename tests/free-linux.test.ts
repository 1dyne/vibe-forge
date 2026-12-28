import { describe, expect, it } from "vitest";
import { isRaspberryPi } from "../apps/web/lib/linux-device";
import { platformFor, unitsOf } from "../apps/web/lib/units";
import { linuxBundle, setupFile } from "../apps/web/lib/units-linux";
import { computerPlan, howToFor, roleText } from "../apps/web/lib/build-guide/computer";
import { comp, simple, start, useForge } from "./free-start";

// 라즈베리 파이가 아닌 리눅스 보드: 막지 않고 저장하고, 모르는 것은 검사하지 않았다고 말한다.
useForge();

describe("리눅스 보드", () => {
  it("라즈베리 파이와 다른 리눅스 보드를 가린다", () => {
    for (const b of ["Jetson Orin Nano", "Orange Pi 5", "BeagleBone Black", "Radxa Rock 5B", "미니 PC N100"]) { expect(platformFor(b), b).toBe("linux"); expect(isRaspberryPi(b), b).toBe(false); }
    for (const b of ["Raspberry Pi 5 Model B 4GB", "라즈베리파이 4", "Pi Zero 2 W"]) expect(isRaspberryPi(b), b).toBe(true);
    expect(isRaspberryPi("Raspberry Pi Pico")).toBe(false);
    expect(platformFor("Arduino Nano")).toBe("arduino");
    expect(platformFor("Arduino Nano", "Ubuntu")).toBe("linux");
  });
  it("Jetson: 설정 묶음을 만들되 라즈베리 파이의 명령을 넣지 않고 '확인 필요'로 남긴다", async () => {
    const s = await start("눈 달린 상자", simple("Jetson Orin Nano", [comp("CAM1", "camera", "CSI 카메라")]));
    const said = await s.ok("set_unit_setup", { unitId: "main", linux: { hostname: "eye-box", interfaces: ["I2C", "PCIe", "CAN"], packages: ["python3-opencv"] } });
    expect(said).toContain("PCIe, CAN");
    expect(said).toContain("라즈베리파이가 아니라서");
    const p = await s.project(), unit = unitsOf(p.build!.blueprint)[0];
    expect(p.unitSetup!.main.linux!.interfaces).toEqual(["i2c", "PCIe", "CAN"]);
    const files = linuxBundle(p, unit), all = files.map((f) => f.content).join("\n") + setupFile(p, unit, []);
    expect(all).not.toMatch(/raspi-config|Imager|gpiozero|picamera2|rpicam/i);
    for (const word of ["확인 필요", "제조사", "eye-box", "PCIe", "command -v apt", "python3-opencv"]) expect(all).toContain(word);
    const plan = computerPlan(p)!;
    expect(JSON.stringify([howToFor("os_image", plan), howToFor("setup", plan), roleText("os_image", plan), roleText("power", plan)])).not.toMatch(/Imager|raspi-config|USB-C/);
  });
  it("라즈베리 파이는 그대로이고, 모르는 인터페이스만 확인 필요로 남는다", async () => {
    const s = await start("파이 상자", simple("Raspberry Pi 5"));
    await s.ok("set_unit_setup", { unitId: "main", linux: { hostname: "pi-box", interfaces: ["i2c", "1-Wire"] } });
    const p = await s.project(), script = linuxBundle(p, unitsOf(p.build!.blueprint)[0]).find((f) => f.name === "first-boot-setup.sh")!.content;
    expect(script).toContain("I2C 켜기: sudo raspi-config → 3 Interface Options → I5 I2C");
    expect(script).toContain("1-Wire 켜기: 확인 필요");
    expect(script).not.toContain("undefined");
  });
});
