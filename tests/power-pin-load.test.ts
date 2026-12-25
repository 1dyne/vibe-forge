import { describe, expect, it } from "vitest";
import { boardPinLoads, computePower } from "../apps/web/lib/power";
import type { LocalProject } from "../apps/web/lib/project-types";

// 보드 전원 핀의 한도는 그 핀에 실제로 물린 부품과만 견준다(전체 최대 전류와 견주지 않는다).
const comps = [
  { ref: "U1", type: "board", valueOrModel: "XIAO ESP32S3 Sense", reason: "", catalogId: "xiao-esp32s3-sense" },
  { ref: "LED1", type: "led strip", valueOrModel: "WS2812B 60구", reason: "" },
  { ref: "S1", type: "sensor", valueOrModel: "AHT20", reason: "", catalogId: "aht20-module" },
  { ref: "PSU1", type: "adapter", valueOrModel: "5V 4A 어댑터", reason: "" }
];
const nets = [
  { name: "5V_STRIP", kind: "power", members: ["PSU1.+", "LED1.5V", "U1.5V"] },
  { name: "3V3", kind: "power", members: ["U1.3V3", "S1.VIN"] },
  { name: "GND", kind: "ground", members: ["PSU1.-", "LED1.GND", "U1.GND", "S1.GND"] }
];
const project = (n = nets) => ({ id: "p", name: "무드등", build: { blueprint: { components: comps, nets: n } }, workflow: { profile: {} } }) as unknown as LocalProject;
const budget = (s1 = 5) => ({
  source: { kind: "adapter" as const, voltage: 5, maxCurrentMa: 4000 },
  rails: [{ name: "5V 어댑터", voltage: 5, from: "5V 어댑터", refs: ["LED1", "U1"] }],
  modes: [{ name: "가장 밝게", dutyPct: 100, loads: [{ ref: "LED1", currentMa: 3600, basis: "datasheet" as const }, { ref: "U1", currentMa: 200, basis: "assumed" as const }, { ref: "S1", currentMa: s1, basis: "card_typical" as const }] }],
  regulatorEfficiency: 0.85, derating: 0.8
});

describe("보드 전원 핀 한도", () => {
  it("5V 어댑터에 물린 스트립 전류로 보드 3.3V 한도를 넘는다고 하지 않는다", () => {
    const r = computePower(budget() as never, project()).result;
    expect(r.peakCurrentMa).toBe(3805);
    expect(r.railWarnings.join("\n")).not.toMatch(/3\.3V.*넘어요|3\.3V 레일/);
    expect(r.rails?.[0]).toMatchObject({ verdict: "ok", peakMa: 3800, limitMa: 4000 });
  });
  it("3.3V 핀에 실제로 물린 부품이 한도를 넘으면 그 핀과 부품을 짚어 말한다", () => {
    const r = computePower(budget(900) as never, project()).result;
    const text = r.railWarnings.join("\n");
    expect(text).toContain("U1");
    expect(text).toMatch(/3\.3V 핀에 물린 부품\(S1\).*900mA.*700mA/);
  });
  it("핀마다 물린 부품을 회로에서 읽는다. 갈래에 든 부품은 세지 않는다", () => {
    expect(boardPinLoads(budget() as never, project())).toEqual([{ boardRef: "U1", model: expect.stringContaining("XIAO"), label: "3.3V", refs: ["S1"], peakMa: 5, limitMa: 700 }]);
  });
});
