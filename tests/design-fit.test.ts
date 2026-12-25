import { describe, expect, it } from "vitest";
import { hasBatteryPart } from "../apps/web/lib/provisional";
import { baselineItems } from "../apps/web/lib/qa";
import type { LocalProject } from "../apps/web/lib/project-types";

// 설계에 없는 것을 확인하라고 하지 않는다: 콘센트로 쓰는 물건에 전지 확인, 앱이 없는 물건에 앱 확인.
const comp = (ref: string, type: string, valueOrModel: string, catalogId: string | null = null) => ({ ref, type, valueOrModel, reason: "", catalogId });
const lamp = { id: "p", name: "무드등", messages: [], workflow: { phase: "workshop", activeAgents: ["chief", "hw", "sw"], profile: { tools: [], coreBehavior: "하늘색으로 켜진다" }, purchases: {} },
  build: { blueprint: { board: "XIAO ESP32C3", components: [comp("U1", "board", "XIAO ESP32C3"), comp("J1", "connector", "USB-C 전원 브레이크아웃", "usb-c-breakout"), comp("LED1", "led", "WS2812B 60구/m, 24알")], nets: [], firmware: { pinAssignments: [] } }, checks: [] } } as unknown as LocalProject;

describe("설계에 있는 것만 확인한다", () => {
  it("USB 전원 단자는 전지가 아니다. 전지·충전 모듈만 전지로 본다", () => {
    expect(hasBatteryPart([comp("J1", "connector", "USB-C 전원 브레이크아웃", "usb-c-breakout")])).toBe(false);
    expect(hasBatteryPart([comp("PS1", "power", "5V 2A 어댑터")])).toBe(false);
    expect(hasBatteryPart([comp("BT1", "battery", "리튬폴리머 3.7V 400mAh")])).toBe(true);
    expect(hasBatteryPart([comp("U2", "module", "TP4056", "tp4056-protected")])).toBe(true);
  });
  it("전지도 앱도 없는 물건의 써 보기에는 충전·앱 확인이 없다", () => {
    const ids = baselineItems(lamp).map((i) => i.id);
    expect(ids).not.toContain("base:battery-charge");
    expect(ids).not.toContain("base:app-flow");
    expect(ids).toContain("base:core-3x");
  });
});
