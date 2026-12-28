import { describe, expect, it } from "vitest";
import { findCard } from "../apps/web/lib/parts/catalog";

describe("GY-521 핀 자리", () => {
  it("쓰지 않는 핀까지 실물 차례와 간격으로 놓인다", () => {
    const pins = findCard("mpu6050-gy521")!.pins.slice().sort((a, b) => b.xMm! - a.xMm!);
    expect(pins.map((p) => p.name)).toEqual(["VCC", "GND", "SCL", "SDA", "XDA", "XCL", "AD0", "INT"]);
    pins.slice(1).forEach((p, i) => expect(pins[i].xMm! - p.xMm!).toBeCloseTo(2.54, 2));
  });
});
