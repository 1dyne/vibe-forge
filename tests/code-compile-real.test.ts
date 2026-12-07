import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { existsSync } from "node:fs";
import { compileRunner, probeCompiler, setCompileRunner } from "../apps/web/lib/code-space/compiler";

// 진짜 툴체인으로 컴파일해 보는 테스트. 툴체인(수 GB)이 있는 곳에서만 돈다:
//   DALGRAK_REAL_TOOLCHAIN=/opt/dalgrak-toolchain npx vitest run tests/code-compile-real.test.ts
// 보통의 npm test에서는 건너뛴다(가짜 컴파일러 자리로 도는 테스트는 tests/code-compile.test.ts).
const TOOL = process.env.DALGRAK_REAL_TOOLCHAIN ?? "";
const real = TOOL && existsSync(`${TOOL}/bin/arduino-cli`) ? describe : describe.skip;

const BLINK = `#define FW_VERSION "0.1.0"\n#include "pins.h"\nvoid setup() { Serial.begin(115200); pinMode(PIN_LED, OUTPUT); }\nvoid loop() { digitalWrite(PIN_LED, HIGH); delay(500); digitalWrite(PIN_LED, LOW); delay(500); Serial.println("tick"); }\n`;
const files = (ino: string) => [{ name: "blink.ino", content: ino }, { name: "pins.h", content: "#pragma once\n#define PIN_LED 2\n" }];

real("진짜 툴체인으로 컴파일 (가둬서)", () => {
  beforeAll(() => { setCompileRunner(null); vi.stubEnv("CODE_COMPILE_TOOLCHAIN_DIR", TOOL); vi.stubEnv("SECRET_FOR_TEST", "should-not-leak"); });
  afterAll(() => vi.unstubAllEnvs());

  it("무엇이 되는지 시험한다: 코어와 가두는 수준", async () => {
    const status = await probeCompiler(true);
    console.log(JSON.stringify(status));
    expect(status.available).toBe(true);
    expect(status.cores).toEqual(expect.arrayContaining(["esp32:esp32", "arduino:avr"]));
    expect(["namespace", "uid"]).toContain(status.isolation);
  });

  it("AVR(아두이노 우노) 예제가 컴파일된다", async () => {
    const started = Date.now();
    const run = await compileRunner()({ fqbn: "arduino:avr:uno", sketchName: "blink", files: files(BLINK) });
    console.log(`avr ${Date.now() - started}ms · ${run.isolation} · ${run.files.map((f) => `${f.name} ${f.data.length}`).join(", ")}`);
    expect(run.ok, run.log).toBe(true);
    expect(run.files.some((f) => f.name === "blink.ino.hex")).toBe(true);
  }, 300_000);

  it("ESP32 예제가 컴파일되고, 올리기에 쓰는 네 조각이 나온다", async () => {
    const started = Date.now();
    const run = await compileRunner()({ fqbn: "esp32:esp32:esp32", sketchName: "blink", files: files(BLINK) });
    console.log(`esp32 ${Date.now() - started}ms · ${run.isolation} · ${run.files.map((f) => `${f.name} ${f.data.length}`).join(", ")}`);
    expect(run.ok, run.log).toBe(true);
    for (const name of ["blink.ino.bin", "blink.ino.bootloader.bin", "blink.ino.partitions.bin", "boot_app0.bin"]) expect(run.files.map((f) => f.name)).toContain(name);
  }, 600_000);

  it("RP2040 예제가 컴파일된다 (Arduino의 mbed 코어가 깔려 있을 때만. 달그락의 Pico 보드 표는 rp2040:rp2040 코어를 쓴다)", async (context) => {
    const status = await probeCompiler();
    const fqbn = status.cores.includes("rp2040:rp2040") ? "rp2040:rp2040:rpipico" : status.cores.includes("arduino:mbed_rp2040") ? "arduino:mbed_rp2040:pico" : null;
    if (!fqbn) return context.skip();
    const started = Date.now();
    const run = await compileRunner()({ fqbn, sketchName: "blink", files: files(BLINK) });
    console.log(`rp2040 ${fqbn} ${Date.now() - started}ms · ${run.isolation} · ${run.files.map((f) => `${f.name} ${f.data.length}`).join(", ")}`);
    expect(run.ok, run.log).toBe(true);
    expect(run.files.some((f) => /\.(uf2|bin)$/.test(f.name))).toBe(true);
  }, 600_000);

  it("오류는 파일·줄과 함께 나오고, 서버의 폴더 경로는 글에 남지 않는다", async () => {
    const run = await compileRunner()({ fqbn: "arduino:avr:uno", sketchName: "blink", files: files(BLINK.replace("delay(500); Serial", "delay(500) Serial")) });
    expect(run.ok).toBe(false);
    expect(run.log).toMatch(/blink\.ino:\d+:\d+: error:/);
    expect(run.log).not.toContain("dalgrak-build");
  }, 300_000);

  it("사용자 코드가 서버의 파일·환경 변수를 끌어다 쓰지 못한다", async () => {
    // 컴파일러에게 서버의 파일을 읽히려는 코드: 가둔 안에는 그 파일이 없다
    const status = await probeCompiler();
    const leak = await compileRunner()({ fqbn: "arduino:avr:uno", sketchName: "blink", files: files(`const char leak[] = {\n#embed "/proc/1/environ"\n};\n#include "${process.cwd()}/package.json"\n${BLINK}`) });
    expect(leak.ok).toBe(false);
    expect(leak.log).not.toContain("should-not-leak");
    if (status.isolation === "namespace") expect(leak.log).toMatch(/package\.json: No such file or directory/);
  }, 300_000);
});
