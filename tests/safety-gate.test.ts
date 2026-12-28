import { describe, expect, it } from "vitest";
import type { LocalProject } from "../apps/web/lib/project-types";
import { batteryFacts, confirmSafety, currentSafety, derivedDomains, mergeSafety, motorRefs, pendingSafety, requiredSafety } from "../apps/web/lib/safety";
import { primaryFor } from "../apps/web/lib/forge-tabs";

// 안전 관문(docs: 보안 위협 예측 2번). 서버가 넣는 필수 항목은 AI가 덮어쓰지 못하고, 사람의 확인으로만 지나간다.
type Comp = { ref: string; type: string; valueOrModel: string; reason?: string; catalogId?: string };
const net = (name: string, kind: "power" | "ground" | "signal", ...members: string[]) => ({ name, kind, members });
const project = (components: Comp[], extra: Record<string, unknown> = {}, nets: ReturnType<typeof net>[] = []) => ({
  id: "p", name: "시험", idea: "책상 위 장치", messages: [], tasks: [],
  build: { blueprint: { title: "", board: "", supplyVoltage: 5, components: components.map((c) => ({ reason: "", ...c })), nets, enclosure: { widthMm: 1, depthMm: 1, heightMm: 1, wallMm: 1 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: [], humanChecks: [] }, checks: [], artifacts: [] },
  workflow: { phase: "circuit", profile: {} }, ...extra
}) as unknown as LocalProject;
const ids = (p: LocalProject) => requiredSafety(p).map((i) => i.id);
const LIPO = [{ ref: "U1", type: "board", valueOrModel: "ESP32", catalogId: "esp32-devkit-v1" }, { ref: "BAT1", type: "battery", valueOrModel: "LiPo 3.7V 500mAh", catalogId: "lipo-1s-jstph" }];
const BAT = ["bat-protect", "bat-unattended", "bat-swell", "bat-short"];

describe("필수 항목은 AI가 덮어쓰지 못한다", () => {
  it("리튬 항목을 ok와 '문제없음'으로 보내도 서버의 글이 남고, 사람의 확인이 남아 있다", () => {
    const p = project(LIPO);
    const merged = mergeSafety(BAT.map((id) => ({ id, topic: "기타", text: "문제없음", status: "ok" as const })), p);
    for (const id of BAT) {
      const item = merged.items.find((i) => i.id === id)!;
      expect(item).toMatchObject({ required: true, topic: "리튬 전지", status: "ok", note: "문제없음" });
      expect(item.text).not.toBe("문제없음");
      expect(item.ackAt).toBeUndefined();
    }
    expect(pendingSafety({ ...p, safety: merged }).map((i) => i.id)).toEqual(expect.arrayContaining(BAT));
  });

  it("안전 검토를 한 번도 하지 않았어도 필수 항목이 있으면 남은 확인으로 잡힌다", () => {
    const p = project(LIPO);
    expect(p.safety).toBeUndefined();
    expect(pendingSafety(p).map((i) => i.id)).toEqual(expect.arrayContaining(BAT));
    // 필수 항목이 없는 프로젝트는 막지 않는다
    expect(pendingSafety(project([{ ref: "U1", type: "board", valueOrModel: "Arduino Uno", catalogId: "arduino-uno-r3" }, { ref: "D1", type: "led", valueOrModel: "LED 5mm", catalogId: "led-5mm" }]))).toEqual([]);
  });

  it("사람이 확인하면 지나가고, AI가 상태를 다시 적어도 사람의 확인은 남는다. AI는 확인을 만들 수 없다", () => {
    const p = project(LIPO);
    const shown = pendingSafety(p).map((i) => i.id);
    expect(confirmSafety(p, shown, "2026-12-25T00:00:00.000Z")).toHaveLength(shown.length);
    expect(pendingSafety(p)).toEqual([]);
    p.safety = mergeSafety([{ id: "bat-protect", topic: "리튬 전지", text: "다시 봤어요", status: "risk" }], p);
    expect(p.safety.items.find((i) => i.id === "bat-protect")).toMatchObject({ status: "risk", ackAt: "2026-12-25T00:00:00.000Z" });
    expect(pendingSafety(p)).toEqual([]);
    // 입력에 ackAt을 실어도 무시된다
    const forged = mergeSafety([{ id: "x-risk", topic: "기타", text: "날카로움", status: "risk", ackAt: "2026-01-01T00:00:00.000Z" } as never], project(LIPO));
    expect(forged.items.find((i) => i.id === "x-risk")?.ackAt).toBeUndefined();
  });

  it("확인한 뒤에 부품이 바뀌어 새 필수 항목이 생기면 다시 남은 확인으로 잡힌다", () => {
    const p = project(LIPO);
    confirmSafety(p, pendingSafety(p).map((i) => i.id));
    p.build!.blueprint.components.push({ ref: "M1", type: "servo", valueOrModel: "MG996R 서보", reason: "" });
    expect(pendingSafety(p).map((i) => i.id)).toEqual(["motor-pinch"]);
    expect(currentSafety(p).items.filter((i) => i.ackAt).map((i) => i.id)).toEqual(expect.arrayContaining(BAT));
  });

  it("남은 확인이 있으면 '빌드 시작'은 눌리지 않고, 확인하면 눌린다", () => {
    const p = project(LIPO);
    expect(primaryFor(p, "imagine")).toMatchObject({ act: "start", disabled: true });
    confirmSafety(p, pendingSafety(p).map((i) => i.id));
    // 전지를 어떻게 끌지도 사람이 정해야 열린다 (lib/power-switch.ts)
    expect(primaryFor(p, "imagine")).toMatchObject({ act: "start", disabled: true, why: "전원 끄는 법 먼저" });
    p.known = [{ id: "k1", kind: "decided", topic: "전원 스위치", text: "스위치 달기", via: "card", at: p.updatedAt }];
    expect(primaryFor(p, "imagine")).toMatchObject({ act: "start", disabled: false });
  });
});

describe("무엇이 들어 있는지는 카드·종류·회로 사실에서 먼저 안다", () => {
  it("카드 없는 전지 보드(PiSugar)와 종류만 적힌 전지도 전지로 잡힌다", () => {
    expect(ids(project([{ ref: "PWR1", type: "power board", valueOrModel: "PiSugar 2 Plus" }]))).toEqual(expect.arrayContaining(BAT));
    expect(ids(project([{ ref: "X1", type: "battery", valueOrModel: "503450 1000mAh" }]))).toEqual(expect.arrayContaining(BAT));
    expect(ids(project([{ ref: "P1", type: "power", valueOrModel: "PiSugar 3", catalogId: "pisugar-3" }]))).toEqual(expect.arrayContaining(BAT));
  });

  it("이름에 낱말이 없어도 전원 계산의 전원이 전지이거나 전지 갈래가 있으면 전지다", () => {
    const board = { ref: "U1", type: "board", valueOrModel: "XIAO", catalogId: "xiao-esp32c3" };
    const bySource = project([board], { power: { source: { kind: "battery", voltage: 3.7, part: "503035" }, modes: [], regulatorEfficiency: 1, derating: 1, result: {} } });
    expect(batteryFacts(bySource)).toMatchObject({ present: true, lithium: true });
    expect(ids(bySource)).toEqual(expect.arrayContaining(BAT));
    const byRail = project([board, { ref: "J1", type: "connector", valueOrModel: "JST-PH 2핀" }], {}, [net("VBAT", "power", "J1.1", "U1.BAT")]);
    expect(ids(byRail)).toEqual(expect.arrayContaining(BAT));
    expect(derivedDomains(byRail)).toContain("lithium");
  });

  it("건전지(AA)는 리튬 항목 대신 단락 항목 하나만 붙고, 로드셀은 전지가 아니다", () => {
    const aa = ids(project([{ ref: "BAT1", type: "battery", valueOrModel: "AA 건전지 4개 홀더" }]));
    expect(aa).toContain("bat-short");
    expect(aa).not.toContain("bat-protect");
    expect(batteryFacts(project([{ ref: "LC1", type: "sensor", valueOrModel: "Load cell 5kg", catalogId: "loadcell-bar-5kg" }])).present).toBe(false);
  });

  it("카드 없는 서보·모터, 종류가 구동기인 부품, 드라이버에 물린 것, 서보 핀이 모두 끼임 항목을 붙인다", () => {
    expect(motorRefs(project([{ ref: "SV1", type: "servo", valueOrModel: "MG996R" }]))).toEqual(["SV1"]);
    expect(motorRefs(project([{ ref: "A1", type: "actuator", valueOrModel: "DS3218" }]))).toEqual(["A1"]);
    expect(motorRefs(project([{ ref: "X1", type: "기타", valueOrModel: "12V 워터 펌프" }]))).toEqual(["X1"]);
    expect(motorRefs(project([{ ref: "VM1", type: "actuator", valueOrModel: "진동", catalogId: "vibration-motor-coin-10mm" }]))).toEqual(["VM1"]);
    const onDriver = project([{ ref: "DRV1", type: "driver", valueOrModel: "TB6612", catalogId: "tb6612fng-driver" }, { ref: "X9", type: "기타", valueOrModel: "JGA25-370" }], {}, [net("A_OUT1", "signal", "DRV1.AO1", "X9.1"), net("A_OUT2", "signal", "DRV1.AOUT2", "X9.2")]);
    expect(motorRefs(onDriver)).toContain("X9");
    const byPin = project([{ ref: "U1", type: "board", valueOrModel: "Uno", catalogId: "arduino-uno-r3" }]);
    byPin.build!.blueprint.firmware.pinAssignments = [{ symbol: "HEAD", pin: 9, role: "servo" }];
    expect(ids(byPin)).toContain("motor-pinch");
    expect(ids(project([{ ref: "D1", type: "led", valueOrModel: "LED", catalogId: "led-5mm" }]))).not.toContain("motor-pinch");
  });
});

describe("위험 영역은 AI가 적지 않아도 부품·회로에서 서버가 알아낸다", () => {
  it("220V: 부품 이름, 회로 전압, 교류 갈래 이름", () => {
    expect(ids(project([{ ref: "PS1", type: "power", valueOrModel: "HLK-PM01 AC 220V → 5V 모듈" }]))).toEqual(expect.arrayContaining(["mains-isolate", "mains-expert"]));
    expect(derivedDomains(project([{ ref: "K1", type: "module", valueOrModel: "릴레이 모듈" }], {}, [net("AC_L", "power", "K1.COM")]))).toContain("mains");
    expect(derivedDomains(project([], { idea: "콘센트에 꽂는 전등 스위치" }))).toContain("mains");
  });

  it("릴레이만 있고 220V인지 모르면 릴레이 항목 하나를 꼭 확인받는다", () => {
    const got = ids(project([{ ref: "K1", type: "relay", valueOrModel: "5V 1채널 릴레이 모듈" }]));
    expect(got).toContain("relay-load");
    expect(got).not.toContain("mains-isolate");
  });

  it("드론: 프로펠러·ESC·브러시리스 모터", () => {
    const p = project([{ ref: "ESC1", type: "driver", valueOrModel: "20A ESC" }, { ref: "M1", type: "motor", valueOrModel: "2205 브러시리스 모터" }]);
    expect(ids(p)).toEqual(expect.arrayContaining(["drone-props", "drone-place", "motor-pinch"]));
  });

  it("리튬: 전지가 있으면 급 안내에 lithium이 없어도 충전 항목이 붙는다", () => {
    expect(ids(project(LIPO))).toContain("lipo-charge");
  });

  it("몸에 차는 것: 하우징이 피부에 닿거나 아이디어가 그렇게 말한다", () => {
    const skin = project(LIPO, { housing: { environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: true, childUse: false } } });
    expect(ids(skin)).toEqual(expect.arrayContaining(["wear-claim", "wear-skin", "wear-strap", "wear-battery", "skin-temp"]));
    expect(derivedDomains(project([], { idea: "손목에 차는 자세 알림 밴드" }))).toContain("wearable");
    expect(derivedDomains(project([{ ref: "D1", type: "led", valueOrModel: "LED" }]))).toEqual([]);
  });
});
