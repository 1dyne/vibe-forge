import { readFile } from "node:fs/promises";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { BOARD_FLASH, decideFlashPath, unsupportedBoardName } from "../apps/web/lib/firmware-shared";
import { findCard } from "../apps/web/lib/parts/catalog";
import type { LocalProject } from "../apps/web/lib/project-types";

const WORKER = path.join(__dirname, "..", "services", "compile-worker");
const lines = async (file: string) => (await readFile(path.join(WORKER, file), "utf8")).split("\n").map((l) => l.trim()).filter((l) => l && !l.startsWith("#"));
const projectWith = (catalogId: string) => ({ build: { blueprint: { components: [{ ref: "U1", type: "board", valueOrModel: "보드", reason: "", catalogId }], nets: [] } } }) as unknown as LocalProject;

describe("서버 컴파일 보드: ESP32-C3 두 종", () => {
  it("XIAO ESP32C3와 ESP32-C3 SuperMini가 보드 표와 워커 목록에 있다", async () => {
    expect(BOARD_FLASH["xiao-esp32c3"]).toMatchObject({ fqbn: "esp32:esp32:XIAO_ESP32C3", core: "esp32:esp32", chip: "esp32c3" });
    expect(BOARD_FLASH["esp32-c3-supermini"]).toMatchObject({ fqbn: "esp32:esp32:nologo_esp32c3_super_mini", core: "esp32:esp32", chip: "esp32c3" });
    const boards = await lines("boards.txt");
    expect(boards).toEqual(expect.arrayContaining(["esp32:esp32:XIAO_ESP32C3", "esp32:esp32:nologo_esp32c3_super_mini"]));
    for (const id of ["xiao-esp32c3", "esp32-c3-supermini"]) {
      expect(findCard(id)?.type).toBe("board");
      expect(BOARD_FLASH[id].coreVersion).toBe(BOARD_FLASH["xiao-esp32s3-sense"].coreVersion);
      expect(unsupportedBoardName(projectWith(id))).toBeNull();
    }
  });
  it("XIAO ESP32C3는 화면에서 바로 올린다: 프로그램을 내려받으라고 하지 않는다", () => {
    const board = BOARD_FLASH["xiao-esp32c3"];
    // 주소는 arduino-esp32 3.3.13의 boards.txt(build.bootloader_addr=0x0)와 기본 분할표
    expect(board).toMatchObject({ browserFlash: true, layout: { bootloader: 0, partitions: 0x8000, bootApp0: 0xe000, app: 0x10000 } });
    expect(decideFlashPath({ mobile: false, webSerial: true, board, unsupportedBoard: null, hasSketch: true, helperOnline: false, serverCompile: true } as never).path).toBe("web");
  });
  it("만든 곳마다 다른 SuperMini는 확인하기 전까지 브라우저 올리기를 열지 않는다", () => {
    const board = BOARD_FLASH["esp32-c3-supermini"];
    expect(board.browserFlash).toBe(false);
    expect(board.layout).toBeNull();
    const path_ = decideFlashPath({ mobile: false, webSerial: true, board, unsupportedBoard: null, hasSketch: true, helperOnline: false, serverCompile: true } as never);
    expect(path_.path).toBe("ide");
    expect(path_.reasons.join(" ")).toContain("브라우저에서 올리기를 지원하지 않아요");
  });
  it("아직 표에 없는 보드(XIAO nRF52840 Sense)는 그대로 '아직 못 해요'로 남는다", () => {
    expect(unsupportedBoardName(projectWith("xiao-nrf52840-sense"))).toContain("nRF52840");
  });
});

describe("서버 라이브러리", () => {
  it("햅틱·로드셀 ADC·ST7789·IMU 세 가지·LED 라이브러리가 버전을 못박아 들어 있다", async () => {
    const libs = await lines("libraries.txt");
    const names = libs.map((l) => l.split("@")[0]);
    expect(names).toEqual(expect.arrayContaining([
      "Adafruit DRV2605 Library", "SparkFun Qwiic Scale NAU7802 Arduino Library", "Adafruit ST7735 and ST7789 Library", "Adafruit BNO055",
      "SparkFun 9DoF IMU Breakout - ICM 20948 - Arduino Library", "Adafruit LSM6DS", "Adafruit NeoPixel", "FastLED"
    ]));
    for (const line of libs) expect(line).toMatch(/@\d+\.\d+(\.\d+)?$/);
    // 알아서 더 받지 않으므로(--no-deps) 딸린 라이브러리도 목록에 있어야 한다
    expect(names).toEqual(expect.arrayContaining(["Adafruit BusIO", "Adafruit Unified Sensor", "Adafruit GFX Library"]));
  });
});
