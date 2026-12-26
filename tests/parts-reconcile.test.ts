import { describe, expect, it } from "vitest";
import { builtInParts, includedClaims, planLinks, planSourceKey, reconcileNotes, rekeySources, sameItem, setupTools } from "../apps/web/lib/parts-reconcile";
import { partsList } from "../apps/web/lib/parts-list";
import { costLine, kitTools } from "../apps/web/lib/forge-tabs";
import type { CircuitComponent, LocalProject, PartSource } from "../apps/web/lib/project-types";
import { emptyProfile } from "../apps/web/lib/workflow";

// 바깥 테스터 세 사람의 설계 기록에서 옮긴 것(이름·값 그대로)
type M = { part: string; price: number | null; qty?: number; where?: string; why?: string };
const comp = (ref: string, type: string, model: string, reason = ""): CircuitComponent => ({ ref, type, valueOrModel: model, reason, connection: "breadboard" } as CircuitComponent);
function project(components: CircuitComponent[], modules: M[], more: { setup?: Array<[string, number | null]>; assumptions?: string[]; sources?: Record<string, PartSource[]>; tools?: string[] } = {}): LocalProject {
  return {
    id: "p1", name: "테스트", idea: "", oneLiner: "", stage: "circuit", designRevision: 1, createdAt: "", updatedAt: "", messages: [], tasks: [], slots: [],
    workflow: { phase: "circuit", profile: { ...emptyProfile(), tools: more.tools ?? [] }, activeAgents: ["hw"], circuitApprovedAt: null, mockupApprovedAt: null, sharedUpdates: [], purchases: {}, evidence: [], partSources: more.sources ?? {} },
    buildPlan: {
      board: { model: modules[0]?.part ?? "", why: "" }, stages: [], connection: { method: "breadboard", why: "" },
      modules: modules.map((m) => ({ part: m.part, function: "", why: m.why ?? "", connection: "", qty: m.qty ?? 1, estPriceKRW: m.price, whereToBuy: m.where ?? "디바이스마트", searchKeyword: m.part })),
      setupItems: (more.setup ?? []).map(([item, estPriceKRW]) => ({ item, why: "처음 한 번 필요해요", estPriceKRW })),
      cost: { totalKRW: 0, budgetKRW: null, verdict: "unknown", options: [], marginNote: "" }
    },
    build: components.length ? {
      blueprint: { title: "t", board: "", supplyVoltage: 5, components, nets: [], enclosure: { widthMm: 10, depthMm: 10, heightMm: 10, wallMm: 2 }, firmware: { platform: "arduino", behavior: "", pinAssignments: [], loopSteps: [] }, assumptions: more.assumptions ?? [], humanChecks: [] },
      checks: [], evaluator: { summary: "", hw: { verdict: "pass", findings: [], requiredMeasurements: [] }, sw: { verdict: "pass", findings: [], requiredMeasurements: [] } }, artifacts: []
    } : undefined
  } as unknown as LocalProject;
}
const src = (title: string, url: string): PartSource => ({ title, url, price: "12,000원", note: "", checkedAt: "2026-12-20T00:00:00.000Z" } as PartSource);

// r3A: 팔뚝 밴드(M5StickC Plus2)
const bandA = () => project(
  [comp("U1", "board", "M5StickC Plus2"), comp("IMU1", "sensor", "보드 내장 6축 움직임 센서", "보드에 들어 있는 센서를 써요"), comp("M1", "actuator", "Vibration Motor Unit")],
  [{ part: "M5StickC Plus2", price: 32000 }, { part: "Vibration Motor Unit", price: 7000 }, { part: "벨크로 밴드", price: 8000 }, { part: "벨크로 패드", price: 3000 }],
  { setup: [["USB-C 케이블 (데이터 전송용)", 4000], ["가위", 3000]], assumptions: ["Grove 케이블은 Vibration Motor Unit 상자에 함께 오는 것으로 가정했어요."] });
// r3B: 책상 위 컴퓨터(Raspberry Pi 5)
const piB = () => project(
  [comp("U1", "board", "Raspberry Pi 5 Model B 4GB"), comp("PSU1", "power", "Raspberry Pi 27W USB-C 공식 어댑터 (5.1V 5A)"), comp("FAN1", "actuator", "Raspberry Pi 5 공식 케이스 SC1160 내장 5V 팬"), comp("SD1", "storage", "microSD 64GB A2")],
  [{ part: "Raspberry Pi 5 4GB", price: 95000 }, { part: "라즈베리파이 27W USB-C 공식 어댑터 (5.1V 5A)", price: 18000 }, { part: "Raspberry Pi 5 공식 케이스 SC1160", price: 15000 }, { part: "microSD 64GB A2", price: 12000 }, { part: "USB microSD 카드 리더기 (TP-Link UA440C)", price: 9000 }],
  { sources: { CASE1: [src("라즈베리파이 5 공식 케이스 SC1160 (팬 포함)", "https://www.devicemart.co.kr/goods/view?no=1")], RDR1: [src("TP-Link UA440C USB 3.0 카드 리더기", "https://www.coupang.com/vp/products/2")] } });
// r3C: 책상 로봇
const robotC = () => project(
  [comp("U1", "board", "ESP32-S3 DevKitC-1"), comp("J1", "connector", "DC 잭 암 나사 단자 어댑터 5.5x2.1mm + 5V 3A 어댑터"), comp("SV1", "actuator", "MG90S"), comp("SV2", "actuator", "MG90S"), comp("SV3", "actuator", "MG90S"), comp("SV4", "actuator", "MG90S")],
  [{ part: "ESP32-S3 DevKitC-1", price: 15000 }, { part: "5V 3A DC 어댑터 (5.5×2.1mm 플러그)", price: 8000 }, { part: "DC 잭 암 단자 어댑터 (5.5×2.1mm, 나사 단자)", price: 1500 }, { part: "MG90S", price: 3500, qty: 4 }, { part: "브레드보드", price: 3000 }, { part: "점퍼선", price: 2500 }, { part: "양면테이프", price: 2000 }],
  { setup: [["멀티미터", 15000], ["USB-C 케이블", 4000], ["십자 드라이버", 4000], ["양면테이프", 2000]] });

describe("부품 기록 맞추기", () => {
  it("이름이 조금 달라도 같은 물건을 알아본다", () => {
    expect(sameItem("Raspberry Pi 5 Model B 4GB", "Raspberry Pi 5 4GB")).toBe(true);
    expect(sameItem("Raspberry Pi 27W USB-C 공식 어댑터 (5.1V 5A)", "라즈베리파이 27W USB-C 공식 어댑터 (5.1V 5A)")).toBe(true);
    expect(sameItem("5V 3A 어댑터", "5V 3A DC 어댑터 (5.5×2.1mm 플러그)")).toBe(true);
    expect(sameItem("Raspberry Pi 5 4GB", "Raspberry Pi 5 공식 케이스 SC1160")).toBe(false);
    expect(sameItem("microSD 64GB A2", "USB microSD 카드 리더기 (TP-Link UA440C)")).toBe(false);
    expect(sameItem("벨크로 밴드", "벨크로 패드")).toBe(false);
  });

  it("보드에 들어 있는 센서는 살 것이 아니다(r3A)", () => {
    const p = bandA();
    expect([...builtInParts(p).keys()]).toEqual(["IMU1"]);
    const list = partsList(p);
    const imu = list.rows.find((r) => r.ref === "IMU1")!;
    expect(imu.buy).toBe(0);
    expect(imu.builtInto).toBe("M5StickC Plus2");
    expect(list.summary.unpriced).toBe(0);
    expect(list.summary.toBuy).toBe(4);
  });

  it("설계도가 값을 매긴 케이블과 가위가 도구에 있고 합계에 들어간다(r3A)", () => {
    const p = bandA();
    expect(setupTools(p).map((t) => t.name)).toEqual(["USB-C 케이블", "가위"]);
    expect(kitTools(p).map((t) => [t.name, t.unitKRW])).toEqual([["USB-C 케이블", 4000], ["가위", 3000]]);
    const cost = costLine(p)!;
    expect(cost.partsKRW).toBe(50000);
    expect(cost.toolsKRW).toBe(7000);
    expect(cost.knownKRW).toBe(57000);
    // 가위가 있다고 하면 그만큼 빠진다
    const own = bandA(); own.workflow!.profile.tools = ["가위"];
    expect(costLine(own)!.knownKRW).toBe(54000);
  });

  it("상자에 함께 온다고 가정한 선은 따로 사야 할 수 있는 것으로 나온다(r3A)", () => {
    const p = bandA();
    const claims = includedClaims(p);
    expect(claims).toHaveLength(1);
    expect(claims[0].item).toContain("Grove 케이블");
    expect(partsList(p).maybe).toHaveLength(1);
    expect(reconcileNotes(p).join("\n")).toContain("따로 사야 할 수");
    // 판매 페이지의 구성품에서 확인했으면 가정이 아니다
    p.workflow!.partSources = { M1: [{ ...src("Vibration Motor Unit", "https://www.devicemart.co.kr/goods/view?no=9"), note: "구성품: 본체, Grove 케이블 1개 포함" }] };
    expect(includedClaims(p)).toHaveLength(0);
  });

  it("보드와 어댑터가 한 줄씩이고, 케이스의 팬은 케이스의 기능이다(r3B)", () => {
    const p = piB();
    const links = planLinks(p);
    expect(links.byRef.get("U1")).toEqual([0]);
    expect(links.byRef.get("PSU1")).toEqual([1]);
    expect(builtInParts(p).get("FAN1")?.host).toBe("Raspberry Pi 5 공식 케이스 SC1160");
    const list = partsList(p);
    const buying = list.rows.filter((r) => r.buy > 0).map((r) => r.name);
    expect(buying).toHaveLength(5);
    expect(buying.filter((n) => /27W/.test(n))).toHaveLength(1);
    expect(buying.filter((n) => /Pi 5.*4GB/.test(n))).toHaveLength(1);
    expect(list.summary.unpriced).toBe(0);
    expect(list.summary.buyKRW).toBe(95000 + 18000 + 15000 + 12000 + 9000);
  });

  it("임시 이름으로 적힌 상품 링크가 제 줄로 간다(r3B)", () => {
    const p = piB();
    const sources = p.workflow!.partSources!;
    expect(rekeySources(p, sources)).toBe(2);
    expect(Object.keys(sources).sort()).toEqual([planSourceKey("Raspberry Pi 5 공식 케이스 SC1160"), planSourceKey("USB microSD 카드 리더기 (TP-Link UA440C)")].sort());
    const list = partsList(p);
    expect(list.otherSources).toEqual([]);
    expect(list.rows.find((r) => /SC1160$/.test(r.name))!.sources).toHaveLength(1);
    expect(list.rows.find((r) => /UA440C/.test(r.name))!.sources).toHaveLength(1);
  });

  it("'DC 잭 + 어댑터' 한 줄이 어댑터 줄과 DC 잭 줄을 덮는다(r3C)", () => {
    const p = robotC();
    expect(planLinks(p).byRef.get("J1")?.slice().sort()).toEqual([1, 2]);
    const list = partsList(p);
    const names = list.rows.filter((r) => r.buy > 0).map((r) => r.name);
    expect(names.filter((n) => /어댑터/.test(n))).toHaveLength(1);
    expect(list.rows.find((r) => r.ref === "J1")!.unitKRW).toBe(9500);
    expect(list.summary.unpriced).toBe(0);
    expect(reconcileNotes(p).join("\n")).toContain("한 줄로 합쳤어요");
  });

  it("단계가 쓰는 도구는 도구에 있고, 살 것에 있는 것은 도구에 또 나오지 않는다(r3C)", () => {
    const p = robotC();
    const tools = kitTools(p).map((t) => t.name);
    expect(tools).toEqual(["멀티미터", "USB-C 케이블", "십자 드라이버"]);
    expect(costLine(p)!.toolsKRW).toBe(23000);
  });
});

// 세 사람의 '살 것' 표(qa/r3A·r3B·r3C)를 이름·개수·값 그대로 옮긴 것
describe("바깥 테스터의 살 것 표 그대로", () => {
  const buying = (p: LocalProject) => partsList(p).rows.filter((r) => r.buy > 0);
  it("팔뚝 밴드: 5줄이 살 것 4종 54,000원 + 도구 7,000원 = 61,000원이 된다", () => {
    const p = project(
      [comp("U1", "board", "M5Stack M5StickC Plus2"), comp("IMU1", "sensor", "보드 내장 6축 움직임 센서", "팔뚝 기울기 측정"), comp("M1", "actuator", "M5Stack Vibration Motor Unit")],
      [{ part: "M5Stack M5StickC Plus2", price: 39000 }, { part: "M5Stack Vibration Motor Unit", price: 6000 }, { part: "탄성 벨크로 밴드 폭 50mm (겉면 루프 원단)", price: 6000 }, { part: "뒷면 접착 벨크로 패드(후크면)", price: 3000 }],
      { setup: [["USB-C 데이터 케이블", 4000], ["가위", 3000]] });
    expect(buying(p)).toHaveLength(4);
    expect(costLine(p)).toMatchObject({ partsKRW: 54000, toolsKRW: 7000, knownKRW: 61000, unpriced: 0 });
  });
  it("책상 위 컴퓨터: 7줄이 5종 168,000원이 되고, 보드와 어댑터의 상품 링크가 그 줄에 붙는다", () => {
    const p = project(
      [comp("U1", "board", "Raspberry Pi 5 Model B 4GB"), comp("PSU1", "power", "Raspberry Pi 27W USB-C 공식 어댑터 (5.1V 5A)"), comp("FAN1", "actuator", "Raspberry Pi 5 공식 케이스 SC1160 내장 5V 팬"), comp("SD1", "storage", "microSD 64GB A2")],
      [{ part: "Raspberry Pi 5 4GB", price: 100000 }, { part: "라즈베리파이 27W USB-C 공식 어댑터 (5.1V 5A)", price: 20000 }, { part: "Raspberry Pi 5 공식 케이스 SC1160", price: 18000 }, { part: "microSD 64GB A2", price: 15000 }, { part: "USB microSD 카드 리더기 (TP-Link UA440C)", price: 15000 }],
      { sources: { U1: [src("라즈베리파이5 (Raspberry Pi 5) 4GB + 가이드북", "https://www.devicemart.co.kr/goods/view?no=15215450")], PSU1: [src("[공식 정품] 라즈베리파이 27W USB-C 아답터 검은색", "https://www.devicemart.co.kr/goods/view?no=15502416")] } });
    const rows = buying(p);
    expect(rows).toHaveLength(5);
    expect(costLine(p)).toMatchObject({ partsKRW: 168000, unpriced: 0 });
    expect(rows.find((r) => r.ref === "U1")!.sources).toHaveLength(1);
    expect(rows.find((r) => r.ref === "PSU1")!.sources).toHaveLength(1);
  });
  it("책상 로봇: 19줄에서 어댑터가 두 번 나오지 않고 값 모름이 없으며, 94,300원 + 도구가 된다", () => {
    const p = project(
      [comp("U1", "board", "Seeed Studio XIAO ESP32S3 (헤더 납땜 버전)"), comp("BB1", "breadboard", "미니 브레드보드 170홀"), comp("DISP1", "display", "1.3인치 OLED 128x64 I2C 4핀 (SH1106/SSD1306)"), comp("TOF1", "sensor", "VL53L0X ToF 거리 센서 모듈"), comp("TOUCH1", "sensor", "TTP223 정전식 터치 모듈"),
        ...["SRV1", "SRV2", "SRV3", "SRV4"].map((r) => comp(r, "actuator", "MG90S")), comp("J1", "connector", "DC 잭 암 나사 단자 어댑터 5.5x2.1mm + 5V 3A 어댑터"), comp("C1", "capacitor", "1000µF 16V"), comp("D1", "diode", "1N5819")],
      [{ part: "Seeed Studio XIAO ESP32S3 (헤더 납땜 버전)", price: 14000 }, { part: "미니 브레드보드 170홀", price: 1500 }, { part: "1.3인치 OLED 128x64 I2C 4핀 (SH1106/SSD1306)", price: 9000 }, { part: "VL53L0X ToF 거리 센서 모듈", price: 6000 }, { part: "TTP223 정전식 터치 모듈", price: 1000 }, { part: "MG90S", price: 4500, qty: 4 },
        { part: "5V 3A DC 어댑터 (5.5×2.1mm 플러그)", price: 7000 }, { part: "DC 잭 암 단자 어댑터 (5.5×2.1mm, 나사 단자)", price: 1000 }, { part: "1000µF 16V 전해콘덴서", price: 500 }, { part: "1N5819 쇼트키 다이오드", price: 300 }, { part: "점퍼선 세트 (수-수, 암-수 20cm)", price: 3000 }, { part: "쇠 와셔 묶음 (M8, 약 100g)", price: 3000 }, { part: "M2·M3 나사 세트 (M2×6, M3×8)", price: 3000 }, { part: "양면테이프 (폼 타입)", price: 2000 }, { part: "3D 출력 대행 (PLA, 받침·몸통·머리·팔)", price: 25000 }],
      { setup: [["멀티미터", 15000], ["USB-C 케이블", 4000], ["십자 드라이버", 4000]] });
    expect(costLine(p)).toMatchObject({ partsKRW: 94300, toolsKRW: 23000, unpriced: 0 });
    expect(buying(p).filter((r) => /어댑터/.test(r.name))).toHaveLength(1);
    // 살 것에 이미 있는 브레드보드·점퍼선·양면테이프가 도구에 또 나오지 않는다
    expect(kitTools(p).map((t) => t.name).filter((n) => /브레드보드|점퍼|양면/.test(n))).toEqual([]);
  });
  it("한 줄 2개짜리 모터가 회로에서 왼쪽·오른쪽이면 하나씩 두 개이고 값도 같다", () => {
    const p = project([comp("M1", "actuator", "작은 기어 모터 (왼쪽)"), comp("M2", "actuator", "작은 기어 모터 (오른쪽)")], [{ part: "작은 기어 모터", price: 5000, qty: 2 }]);
    expect(buying(p).map((r) => [r.ref, r.buy, r.unitKRW])).toEqual([["M1", 1, 5000], ["M2", 1, 5000]]);
  });
  it("같은 장치를 여섯 대 만들면 회로에 한 대만 있어도 여섯 개를 산다", () => {
    const p = project([comp("U1", "board", "XIAO ESP32S3 Sense"), comp("SV1", "actuator", "MG90S"), comp("SV2", "actuator", "MG90S")], [{ part: "XIAO ESP32S3 Sense", price: 12000, qty: 6 }, { part: "MG90S", price: 4500, qty: 2 }]);
    expect(buying(p).map((r) => [r.ref, r.buy])).toEqual([["U1", 6], ["SV1", 1], ["SV2", 1]]);
    expect(costLine(p)!.partsKRW).toBe(81000);
  });
});
