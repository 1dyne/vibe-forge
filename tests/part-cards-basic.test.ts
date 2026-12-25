import { describe, expect, it } from "vitest";
import { readFile } from "node:fs/promises";
import path from "node:path";
import { PART_CARDS, cardUnknowns, findCard, searchCards } from "../apps/web/lib/parts/catalog";
import { BASIC_SHAPE_CARDS } from "../apps/web/lib/parts/cards-basic-shapes";

// 흔한 다섯 가지 모양(무드등·웨어러블·리눅스 컨트롤러·저울·로봇)에 쓰는 부품 카드 (2026-12-25).
// 숫자는 lib/parts/cards-basic-shapes.ts의 sourceUrls 원문에서 읽은 것이다. 여기서는 카드가 규칙대로 만들어졌는지 본다.

describe("기본 모양 부품 카드", () => {
  const WANT = [
    "neopixel-strip-30", "neopixel-strip-60", "neopixel-strip-144", "sk6812-rgbw-strip-60", "neopixel-matrix-8x8", "neopixel-matrix-16x16-flex",
    "psu-5v-2a", "psu-5v-4a", "psu-5v-10a", "dc-jack-screw-terminal", "esp32-cam-ai-thinker",
    "myoware-2-emg", "max30101-qwiic", "flex-sensor-short", "lra-da7280-qwiic",
    "raspberry-pi-4b", "rpi-touch-display-2", "hdmi-monitor-generic", "rpi-27w-usb-c-psu", "rpi-active-cooler", "usb-keyboard-generic",
    "servo-mg995-standard", "mg996r-servo", "serial-bus-servo", "bldc-esc-generic", "bldc-motor-generic", "a4988-stepper-driver", "drv8825-stepper-driver", "stepper-nema17", "emergency-stop-switch",
    "vl53l0x-pololu", "vl53l1x-pololu"
  ];
  it("요청받은 부품이 모두 카드로 있고 id가 겹치지 않는다", () => {
    expect(WANT.filter((id) => !findCard(id))).toEqual([]);
    const all = PART_CARDS.map((c) => c.id);
    expect(all.filter((id, i) => all.indexOf(id) !== i)).toEqual([]);
  });
  it("원문을 연 카드는 출처와 날짜가 있고, 못 연 카드는 숫자가 비어 있다", () => {
    for (const card of BASIC_SHAPE_CARDS) {
      if (card.verifiedAt) {
        expect(card.sourceUrls.length, card.id).toBeGreaterThan(0);
        for (const url of card.sourceUrls) expect(url, card.id).toMatch(/^https:\/\//);
        expect(card.verifiedAt, card.id).toBe("2026-12-25");
      } else {
        expect([card.voltageMin, card.voltageMax, card.logicVoltage, card.typicalCurrentMa, card.maxCurrentMa, card.dimensionsMm], card.id).toEqual([null, null, null, null, null, null]);
        expect(card.i2cAddresses, card.id).toEqual([]);
        expect(card.warnings.join(" "), card.id).toMatch(/열지 못/);
      }
    }
  });
  it("판매 페이지에서 읽은 카드는 그렇게 적혀 있다", () => {
    for (const card of BASIC_SHAPE_CARDS.filter((c) => c.verifiedAt && c.sourceUrls.some((u) => /adafruit\.com|sparkfun\.com|pololu\.com/.test(u))))
      expect(card.warnings.join(" "), card.id).toContain("판매 페이지 기준");
  });
  it("국내 판매처를 확인하지 못했다는 말이 카드마다 있다", () => {
    for (const card of BASIC_SHAPE_CARDS.filter((c) => c.type !== "board")) expect(card.warnings.join(" "), card.id).toMatch(/확인하지 못했어요/);
  });
  it("모터·서보 카드는 모터 표시가 있다", () => {
    for (const id of ["servo-mg995-standard", "mg996r-servo", "serial-bus-servo", "bldc-esc-generic", "bldc-motor-generic", "a4988-stepper-driver", "drv8825-stepper-driver", "stepper-nema17", "lra-da7280-qwiic"])
      expect(findCard(id)?.isMotor, id).toBe(true);
  });
  it("MG996R은 MG-995 값을 빌리지 않는다", () => {
    const card = findCard("mg996r-servo")!;
    expect(card.verifiedAt).toBeNull();
    expect(cardUnknowns(card)).toEqual(expect.arrayContaining(["동작 전압", "토크", "정지 전류"]));
  });
  it("LED 카드는 전원 최대값과 5V 신호 주의를 말한다", () => {
    expect(findCard("neopixel-strip-60")?.maxCurrentMa).toBe(3500);
    expect(findCard("neopixel-strip-144")?.maxCurrentMa).toBe(7000);
    for (const id of ["neopixel-strip-30", "neopixel-strip-60", "neopixel-strip-144", "sk6812-rgbw-strip-60", "neopixel-matrix-8x8", "neopixel-matrix-16x16-flex"]) {
      const text = findCard(id)!.warnings.join(" ");
      expect(text, id).toContain("레벨 시프터");
      expect(text, id).toContain("GND");
    }
  });
  it("Pi 4는 리눅스 보드이고 40핀 헤더가 있다", () => {
    const pi = findCard("raspberry-pi-4b")!;
    expect(pi.board?.platform).toBe("linux");
    expect(pi.pins.find((p) => p.name === "GPIO17")?.physical).toEqual([11]);
    expect(pi.board?.ioTolerates5V).toBe(false);
  });
  it("한글 이름으로 찾는다", () => {
    const first = (q: string) => searchCards(q).map((c) => c.id);
    expect(first("LED 스트립")).toContain("neopixel-strip-60");
    expect(first("근전도 센서")).toContain("myoware-2-emg");
    expect(first("심박 센서")).toContain("max30101-qwiic");
    expect(first("굽힘 센서")).toContain("flex-sensor-short");
    expect(first("비상 정지")).toContain("emergency-stop-switch");
    expect(first("스테퍼 드라이버")).toContain("a4988-stepper-driver");
    expect(first("ToF 센서")).toContain("vl53l0x-pololu");
    expect(first("라즈베리파이 4")).toContain("raspberry-pi-4b");
    expect(first("5V 어댑터")).toContain("psu-5v-4a");
    expect(first("키보드")).toContain("usb-keyboard-generic");
  });
  it("카드가 문서 표에 있다", async () => {
    const doc = await readFile(path.join(__dirname, "..", "docs", "부품-카드.md"), "utf8");
    for (const card of BASIC_SHAPE_CARDS) expect(doc, card.id).toContain(`\`${card.id}\``);
  });
});
