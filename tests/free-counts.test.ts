import { describe, expect, it } from "vitest";
import { MAX_COMPONENTS, MAX_POWER_MODES, MAX_RAILS } from "../apps/web/lib/limits";
import { designDoc } from "../apps/web/lib/design-doc";
import { workbenchItems } from "../apps/web/lib/workbench";
import { comp, simple, start, useForge } from "./free-start";

// 전원·테스트·참고 링크의 개수: 막지 않고 저장하고, 모르는 것은 검사하지 않았다고 말한다.
useForge();

describe("개수와 이름", () => {
  it("전원: 회로 부품 수만큼의 부하, 갈래 여럿, 모르는 전원 종류를 저장하고 검사하지 않았다고 말한다. 전압 한도는 그대로", async () => {
    const parts = Array.from({ length: MAX_COMPONENTS - 1 }, (_, i) => comp(`S${i + 1}`, "sensor", `센서 ${i + 1}`));
    const s = await start("부품 많은 물건", simple("Arduino Nano", parts));
    const refs = parts.map((p) => p.ref);
    const budget = { source: { kind: "태양광 판", voltage: 12 }, rails: Array.from({ length: MAX_RAILS }, (_, i) => ({ name: `갈래 ${i + 1}`, voltage: 5, from: "강압 모듈", refs: refs.slice(i * 2, i * 2 + 2) })),
      modes: Array.from({ length: MAX_POWER_MODES }, (_, i) => ({ name: `모드 ${i + 1}`, dutyPct: 100 / MAX_POWER_MODES, loads: refs.map((ref) => ({ ref, currentMa: 10, basis: "assumed" })) })), regulatorEfficiency: 0.85, derating: 0.8 };
    await s.ok("set_power_budget", { budget });
    const p = await s.project();
    expect(p.power!.source.kind).toBe("태양광 판");
    expect(p.power!.result.railWarnings.join(" ")).toContain("검사하지 않았어요");
    expect(JSON.stringify(designDoc(p))).toContain("태양광 판");
    expect(workbenchItems(p).map((i) => i.content).join("\n")).not.toContain("undefined");
    expect((await s.raw("set_power_budget", { projectId: s.id, budget: { ...budget, source: { kind: "adapter", voltage: 48 } } })).isError).toBe(true);
    await s.ok("set_power_budget", { budget: { ...budget, source: { kind: "배터리", voltage: 3.7, capacityMah: 2000 } } });
    expect((await s.project()).power!.result.hours).toBeGreaterThan(0);

    await s.ok("set_test_plan", { cases: Array.from({ length: 80 }, (_, i) => ({ id: `t${i}`, stage: i + 1, title: `확인 ${i}`, setup: "켜요", do: "봐요", expect: { serial: Array.from({ length: 12 }, (_, k) => `v${k}=1`) } })) });
    expect((await s.project()).testPlan!.cases).toHaveLength(80);
    await s.ok("record_reference", { url: "https://github.com/example/robot", title: "로봇", kind: "repo", license: null, author: null, readStatus: "read", parts: Array.from({ length: 70 }, (_, i) => `부품 ${i}`), connections: Array.from({ length: 90 }, (_, i) => `A${i} → B${i}`), images: Array.from({ length: 10 }, (_, i) => ({ url: `https://example.com/${i}.jpg` })) });
  });
});
