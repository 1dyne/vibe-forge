// 리눅스 컴퓨터(라즈베리 파이 + 케이스)의 만들기. 바깥 사람이 '달그락 컨트롤러'를 12단계 걸어 본 결과에서 나온 것:
// 전원·접속이 카드보다 먼저였고, 어댑터를 '놓고 꽂는' 부품으로 다뤘고, '코드 올리기'가 나왔고, 부품목록에 같은 물건이 두 번 있었다.
import { describe, expect, it } from "vitest";
import { generateSteps } from "../apps/web/lib/build-guide/steps";
import { accessoryKind, computerOrderProblems, computerPlan, fixComputerOrder } from "../apps/web/lib/build-guide/computer";
import { buildScene, pickRenderer } from "../apps/web/lib/build-guide/scene";
import { computerStage, PI5, PI5_FEATURES } from "../apps/web/lib/bench/computer-models";
import { partsList, partLikeness } from "../apps/web/lib/parts-list";
import { shopGroups } from "../apps/web/lib/forge-tabs";
import type { LocalProject } from "../apps/web/lib/project-types";
type OrderStep = Parameters<typeof computerOrderProblems>[0][number];
const st = (role: string): OrderStep => ({ id: role, role, kind: "place", connections: [] }) as unknown as OrderStep;
import fixture from "./computer-pi5.fixture.json";

const pi = (over: Record<string, unknown> = {}) => ({ ...structuredClone(fixture), ...over }) as unknown as LocalProject;
const { steps } = generateSteps(pi(), [], "none");
const roles = steps.map((s) => s.role ?? s.kind);
const text = steps.flatMap((s) => [s.title, s.action, ...(s.notes ?? []).map((n) => n.text), s.check?.expect ?? "", s.check?.how ?? "", ...(s.howto?.items ?? []).map((i) => i.text), ...(s.howto?.intro ?? []), ...s.parts.map((p) => p.name)]).join("\n");

describe("리눅스 컴퓨터의 만들기 순서", () => {
  it("꺼내 놓기 → 운영체제 → (보드·카드·팬·뚜껑) → 전원 → 들어가 보기 → 설정 → 확인", () => {
    expect(roles).toEqual(["layout", "os_image", "seat_board", "insert_card", "fan_cable", "close_lid", "power", "login", "setup", "verify", "tryout"]);
    expect(computerOrderProblems(steps.filter((s) => s.role))).toEqual([]);
  });
  it("전원과 접속은 카드보다 뒤, 팬 선은 보드를 얹은 뒤, 뚜껑은 그 뒤", () => {
    const at = (r: string) => roles.indexOf(r);
    expect(at("power")).toBeGreaterThan(at("insert_card"));
    expect(at("login")).toBeGreaterThan(at("power"));
    expect(at("fan_cable")).toBeGreaterThan(at("seat_board"));
    expect(at("close_lid")).toBeGreaterThan(at("fan_cable"));
  });
  it("설계서가 순서를 틀리게 적어도 바로잡는다 (전원·접속이 카드보다 먼저, 팬 선이 케이스보다 먼저)", () => {
    const p = pi();
    const g = p.assembly!.steps;
    const find = (re: RegExp) => g.find((x) => re.test(x.title))!;
    p.assembly!.steps = [find(/운영체제/), find(/^보드 꽂기|전원/), find(/들어가/), find(/팬 선/), find(/보드 얹기/), find(/카드 꽂기/), find(/뚜껑/)];
    const again = generateSteps(p, [], "none").steps.map((s) => s.role ?? s.kind);
    expect(again.indexOf("power")).toBeGreaterThan(again.indexOf("insert_card"));
    expect(again.indexOf("fan_cable")).toBeGreaterThan(again.indexOf("seat_board"));
    expect(computerOrderProblems(again.filter((r) => r !== "tryout").map(st))).toEqual([]);
  });
  it("조립 순서를 적지 않은 설계도 같은 순서가 나온다", () => {
    const again = generateSteps(pi({ assembly: undefined }), [], "none").steps.map((s) => s.role ?? s.kind);
    expect(again.filter((r) => r !== "tryout")).toEqual(["layout", "os_image", "insert_card", "seat_board", "fan_cable", "close_lid", "power", "login", "setup", "verify"]);
  });
});

describe("순서 검사", () => {
  const order = (...r: string[]) => r.map(st);
  const codes = (...r: string[]) => computerOrderProblems(order(...r)).map((p) => p.code);
  it("전원이 카드보다 먼저면 잡는다", () => expect(codes("os_image", "power", "insert_card")).toContain("power_before_storage"));
  it("운영체제를 넣기 전에 카드를 꽂으면 잡는다", () => expect(codes("insert_card", "os_image", "power")).toContain("card_before_os"));
  it("선을 꽂을 부품을 놓기 전에 선 단계가 오면 잡는다", () => expect(codes("fan_cable", "seat_board", "close_lid")).toContain("cable_before_part"));
  it("안을 다 넣기 전에 뚜껑을 닫으면 잡는다", () => expect(codes("seat_board", "close_lid", "fan_cable")).toContain("lid_before_inside"));
  it("전원을 넣기 전에 접속·설정을 하면 잡는다", () => expect(codes("login", "power")).toContain("use_before_power"));
  it("바로잡으면 문제가 없다", () => expect(computerOrderProblems(fixComputerOrder(order("os_image", "power", "login", "setup", "verify", "seat_board", "insert_card", "fan_cable", "close_lid")).steps)).toEqual([]));
  it("바른 순서는 건드리지 않는다 (보드 얹기와 카드 꽂기는 어느 쪽이 먼저여도 된다)", () => {
    const a = order("layout", "os_image", "seat_board", "insert_card", "fan_cable", "close_lid", "power", "login", "setup", "verify");
    expect(computerOrderProblems(a)).toEqual([]);
    expect(fixComputerOrder(a).steps.map((s) => s.role)).toEqual(a.map((s) => s.role));
  });
});

describe("딸린 물건은 꽂고 끼우는 것이다", () => {
  it("어댑터·케이스·카드·리더기를 알아본다", () => {
    const kind = (name: string, type = "module") => accessoryKind({ valueOrModel: name, type });
    expect(kind("Raspberry Pi 27W USB-C 공식 어댑터 (5.1V 5A)", "power")).toBe("power_adapter");
    expect(kind("Raspberry Pi 5 공식 케이스 SC1160 내장 5V 팬", "actuator")).toBe("case");
    expect(kind("microSD 64GB A2", "storage")).toBe("storage");
    expect(kind("USB microSD 카드 리더기 (TP-Link UA440C)")).toBe("card_reader");
    expect(kind("SG90 서보", "actuator")).toBeNull();
  });
  it("브레드보드에 놓는 단계·핀 이름·부품 번호·코드 올리기가 사람이 읽는 글에 없다", () => {
    expect(steps.map((s) => s.title).filter((t) => /놓기$|^코드 올리기|보드 꽂기/.test(t) && t !== "꺼내 놓기")).toEqual([]);
    expect(text).not.toMatch(/\b(U1|PSU1|FAN1|SD1|CASE1|RDR1)\b/);
    expect(text).not.toMatch(/USB_5V|VOUT|브레드보드|거꾸로/);
    expect(steps.every((s) => s.connections.length === 0)).toBe(true);
  });
  it("'코드 올리기' 대신 '설정 넣기': 세 줄 설명, 복사할 명령, 내려받을 파일", () => {
    const setup = steps.find((s) => s.role === "setup")!;
    expect(setup.title).toBe("설정 넣기");
    expect(setup.howto!.intro).toHaveLength(3);
    expect(setup.howto!.items.some((i) => i.copy === "bash first-boot-setup.sh")).toBe(true);
    expect(setup.howto!.items.filter((i) => i.file).map((i) => i.file!.name)).toContain("first-boot-setup.sh");
  });
  it("접속 명령이 카드에 그대로 있다 (기기 이름, 명령)", () => {
    const plan = computerPlan(pi())!;
    const login = steps.find((s) => s.role === "login")!;
    expect(login.howto!.items.map((i) => i.copy)).toContain(`ssh <사용자이름>@${plan.hostname}.local`);
    const os = steps.find((s) => s.role === "os_image")!;
    expect(os.howto!.items.some((i) => i.link?.url === "https://www.raspberrypi.com/software/")).toBe(true);
    expect(os.howto!.items.some((i) => i.copy === plan.hostname)).toBe(true);
  });
});

describe("단계마다 다른 3D", () => {
  const scene = buildScene(pi(), steps);
  const of = (role: string) => scene.steps[steps.find((s) => s.role === role)!.id];
  it("조립 단계는 컴퓨터 장면, 노트북 단계는 따라 하기 카드", () => {
    for (const r of ["layout", "insert_card", "seat_board", "fan_cable", "close_lid", "power"]) { expect(of(r).kind).toBe("computer"); expect(pickRenderer(of(r), { webgl: true, hasKit: true, hasShape: true })).toBe("computer"); }
    for (const r of ["os_image", "login", "setup"]) expect(pickRenderer(of(r), { webgl: true, hasKit: true, hasShape: true })).toBe("howto");
  });
  it("보드 얹기·팬 선·뚜껑은 서로 다른 모습이다 (움직이는 것, 짚는 자리, 보는 방향)", () => {
    const [seat, fan, lid] = ["seat_board", "fan_cable", "close_lid"].map((r) => computerStage(of(r).computer!));
    const moving = (s: typeof seat) => s.items.filter((i) => i.from).map((i) => i.id).join();
    expect([moving(seat), moving(fan), moving(lid)]).toEqual(["board", "fan-plug", "case-lid"]);
    expect(new Set([seat, fan, lid].map((s) => JSON.stringify(s.look))).size).toBe(3);
    expect(fan.labels.map((l) => l.text)).toContain("FAN 단자");
  });
  it("카드는 보드 밑면의 자리로, 전원은 USB-C 단자로: 그 자리를 짚는다", () => {
    const card = computerStage(of("insert_card").computer!), power = computerStage(of("power").computer!);
    expect(PI5_FEATURES.sd.at[2]).toBeLessThan(0);
    expect(card.marks).toHaveLength(1); expect(card.arrows).toHaveLength(1);
    expect(card.labels.some((l) => /카드 자리/.test(l.text))).toBe(true);
    expect(power.marks).toHaveLength(1);
    expect(power.labels.some((l) => /USB-C/.test(l.text))).toBe(true);
    expect(power.items.map((i) => i.id)).toContain("case-lid");
  });
  it("꺼내 놓기에는 보드·케이스 바닥과 뚜껑·카드·리더기·어댑터가 이름표와 함께 있다", () => {
    const layout = computerStage(of("layout").computer!);
    expect(layout.items.map((i) => i.id)).toEqual(expect.arrayContaining(["board", "case-base", "case-lid", "card", "reader", "adapter"]));
    expect(layout.labels).toHaveLength(6);
    expect([PI5.width, PI5.depth]).toEqual([85, 56]);
  });
});

describe("부품목록: 같은 물건은 한 줄", () => {
  const list = partsList(pi());
  it("5종이다 (보드, 어댑터, 케이스, 카드, 리더기)", () => {
    expect(list.rows).toHaveLength(5);
    expect(list.summary.kinds).toBe(5);
    expect(list.summary.unpriced).toBe(0);
  });
  it("줄마다 값과 링크가 함께 있고, 따로 떨어진 구매처가 없다", () => {
    expect(list.otherSources).toEqual([]);
    const row = (re: RegExp) => list.rows.find((r) => re.test(r.name))!;
    expect(row(/Pi 5 Model B/).unitKRW).toBe(100000); expect(row(/Pi 5 Model B/).sources[0].url).toMatch(/15215450/);
    expect(row(/27W/).unitKRW).toBe(20000); expect(row(/27W/).sources[0].url).toMatch(/15502416/);
    expect(row(/케이스/).sources[0].url).toMatch(/15276234/);
    expect(row(/리더기/).sources[0].url).toMatch(/15829087/);
    expect(row(/microSD 64GB/).unitKRW).toBe(15000);
  });
  it("살 것의 가게 묶음에서도 '상품 못 찾음'은 구매처가 없는 카드 한 줄뿐이다", () => {
    const lines = shopGroups(pi()).flatMap((g) => g.lines);
    expect(lines).toHaveLength(5);
    expect(lines.filter((l) => !l.found).map((l) => l.name)).toEqual(["microSD 64GB A2"]);
  });
  it("앞머리만 같은 이름은 같은 물건이 아니다", () => {
    expect(partLikeness("Raspberry Pi 5 Model B 4GB", "Raspberry Pi 5 4GB")).toBe(1);
    expect(partLikeness("Raspberry Pi 27W USB-C 공식 어댑터 (5.1V 5A)", "라즈베리파이 27W USB-C 공식 어댑터 (5.1V 5A)")).toBe(1);
    expect(partLikeness("Raspberry Pi 5 4GB", "Raspberry Pi 5 공식 케이스 SC1160 내장 5V 팬")).toBeLessThan(0.5);
  });
});

describe("안전·구멍: 뚫을 것이 있을 때만", () => {
  it("구멍이 뚫려 나오는 전용 케이스: 뚫을 구멍 0개, 칼·드릴 확인 항목 없음, 문서에 도구 이름 없음", async () => {
    const { cutWork, housingStatus, housingDecideMarkdown, FEEL_START, plainStart } = await import("../apps/web/lib/housing-fit");
    const { requiredSafety } = await import("../apps/web/lib/safety");
    const p = pi();
    expect(cutWork(p)).toMatchObject({ needed: false, holes: [], preCut: true });
    expect(housingStatus(p).openings).toEqual([]);
    expect(requiredSafety(p).filter((i) => i.id.startsWith("cut-"))).toEqual([]);
    expect(housingDecideMarkdown(p)).not.toMatch(/뚫어야 할 구멍|record_ready_made/);
    expect(Object.values(FEEL_START).map(plainStart).join(" ")).not.toMatch(/[a-z]+_[a-z]+/);
  });
  it("보통 통(밀폐 용기)에 넣으면 구멍과 칼·드릴 항목이 그대로 있다", async () => {
    const { cutWork } = await import("../apps/web/lib/housing-fit");
    const { requiredSafety } = await import("../apps/web/lib/safety");
    const p = pi();
    Object.assign(p.housing!.regions[0], { name: "밀폐 용기", role: "보드를 담는 통", why: "집에 있는 통", outputs: [] });
    expect(cutWork(p).needed).toBe(true);
    expect(cutWork(p).holes.length).toBe(4);
    expect(requiredSafety(p).filter((i) => i.id.startsWith("cut-")).length).toBe(4);
  });
});

describe("몸체 조립 단계는 부위와 부품을 짚는다 (모든 단계가 같은 상자가 아니다)", () => {
  it("부위마다·단계마다 다른 장면: 이번 부위의 이름표, 안에 들어가는 부품, 보는 방향", async () => {
    const { bodyStage } = await import("../apps/web/lib/build-guide/body-stage");
    const shape = [{ name: "받침", primitive: "box", size: [80, 80, 20], position: [0, 0, 0] }, { name: "몸통", primitive: "box", size: [60, 60, 50], position: [0, 0, 20] }, { name: "머리", primitive: "box", size: [50, 50, 40], position: [0, 0, 70] }];
    const region = (id: string, name: string, i: number, join: unknown[]) => ({ id, name, role: "", shapeRefs: [i], method: "print_fdm", why: "", material: { name: "PLA" }, join, outputs: [] });
    const project = { build: { blueprint: { components: [{ ref: "S1", type: "actuator", valueOrModel: "MG90S 서보", reason: "" }, { ref: "D1", type: "display", valueOrModel: "OLED 0.96", reason: "" }], nets: [] } },
      productForm: { shape, features: [], internals: [{ ref: "S1", label: "목 서보", size: [23, 12, 29], position: [0, 0, 40] }, { ref: "D1", label: "화면", size: [27, 4, 27], position: [0, 22, 78] }] },
      housing: { assemblyOrder: ["base", "body", "head"], regions: [region("base", "받침", 0, [{ to: "body", method: "screw", detail: "M3 나사 3개" }]), region("body", "몸통", 1, [{ to: "internal", method: "screw", detail: "서보 귀를 나사로" }]), region("head", "머리", 2, [{ to: "internal", method: "tape", detail: "화면은 양면테이프" }])] } } as never;
    const mk = (id: string, regionId: string, title: string, kind = "housing") => ({ id, kind, title, action: title, parts: [{ ref: regionId, name: title }], regionId, phase: "body" }) as never;
    const stages = [mk("housing:base:fit", "base", "받침 대 보기"), mk("housing:base:join:1", "base", "받침 고정"), mk("housing:body:join:1", "body", "몸통 고정"), mk("housing:head:join:1", "head", "머리 덮기", "close")].map((step, ordinal) => bodyStage({ project, step, ordinal })!);
    expect(stages.every(Boolean)).toBe(true);
    // 네 단계의 그림이 모두 다르다
    expect(new Set(stages.map((s) => JSON.stringify([s.items.map((i) => [i.id, !!i.from]), s.labels, s.look.dir]))).size).toBe(4);
    const labels = stages.map((s) => s.labels.map((l) => l.text));
    expect(labels[0]).toContain("받침");
    expect(labels[1]).toEqual(expect.arrayContaining(["받침", "몸통", "나사"]));
    // 몸통을 안쪽 부품에 고정: 몸통 안의 서보를 짚고, 머리의 화면은 짚지 않는다
    expect(labels[2]).toEqual(expect.arrayContaining(["MG90S 서보", "몸통"]));
    expect(labels[2]).not.toContain("OLED 0.96");
    expect(stages[2].marks.length).toBe(1);
    expect(labels[3]).toEqual(expect.arrayContaining(["OLED 0.96", "머리", "양면테이프"]));
    // 아직 차례가 아닌 머리는 받침 단계에 없다
    expect(stages[0].items.map((i) => i.id)).not.toContain("region:head");
  });
  it("완성품 형태나 부위가 없으면 장면을 만들지 않는다(그림 한 장으로 간다)", async () => {
    const { bodyStage } = await import("../apps/web/lib/build-guide/body-stage");
    expect(bodyStage({ project: {} as never, step: { id: "housing:x:fit", kind: "housing", title: "", action: "", parts: [], regionId: "x" } as never, ordinal: 0 })).toBeNull();
  });
});

describe("단계 제목의 부품 이름", () => {
  it("설계에 없는 종류로 부르지 않는다: 다이오드·콘덴서를 '마이크'라고 하지 않는다", async () => {
    const { plainPartName } = await import("../apps/web/lib/build-guide/steps");
    const name = (valueOrModel: string, type: string) => plainPartName({ valueOrModel, type }, null);
    expect(name("1N5819 쇼트키 다이오드", "semiconductor")).toBe("다이오드");
    expect(name("1000µF 16V 전해 콘덴서", "passive")).toBe("콘덴서");
    expect(name("세라믹 100nF", "ceramic")).toBe("콘덴서");
    expect(name("INMP441 I2S 마이크", "sensor")).toBe("마이크");
    expect(name("VL53L0X ToF", "sensor")).toBe("거리 센서");
    expect(name("TTP223 터치", "sensor")).toBe("터치 센서");
    expect(name("DC 잭 5.5×2.1", "connector")).toBe("전원 잭");
  });
  it("선 잇기 제목은 그 선이 닿는 부품의 종류 이름이다", () => {
    const p = { build: { blueprint: { supplyVoltage: 5, components: [
      { ref: "U1", type: "board", valueOrModel: "Seeed XIAO ESP32S3", reason: "", catalogId: "xiao-esp32s3-sense" },
      { ref: "D1", type: "semiconductor", valueOrModel: "1N5819", reason: "" }, { ref: "C1", type: "passive", valueOrModel: "1000µF 전해 콘덴서", reason: "" }],
      nets: [{ name: "5V", kind: "power", members: ["U1.5V", "D1.K", "C1.+"] }, { name: "GND", kind: "ground", members: ["U1.GND", "C1.-"] }] }, checks: [] },
      workflow: { profile: { tools: [], toolsConfirmed: true } } } as unknown as LocalProject;
    const titles = generateSteps(p, [], "none").steps.map((s) => s.title);
    expect(titles.join(" ")).not.toMatch(/마이크/);
    expect(titles.filter((t) => /잇기$/.test(t)).every((t) => /다이오드|콘덴서|보드|전원/.test(t))).toBe(true);
  });
});

describe("써 보는 단계는 전원·코드·몸체 뒤에 온다 (착용 기기)", () => {
  const band = () => ({
    scope: { domains: ["wearable"] },
    build: { blueprint: { supplyVoltage: 5, components: [
      { ref: "U1", type: "board", valueOrModel: "M5StickC Plus2", reason: "두뇌" },
      { ref: "M1", type: "actuator", valueOrModel: "M5Stack Vibration Motor Unit", reason: "진동", connection: "grove" }],
      nets: [{ name: "5V", kind: "power", members: ["U1.5V", "M1.VCC"] }, { name: "GND", kind: "ground", members: ["U1.GND", "M1.GND"] }, { name: "SIG", kind: "signal", members: ["U1.G32", "M1.SIG"] }] }, checks: [] },
    assembly: { stage: "v1", base: { name: "책상", kind: "board", width: 100, height: 100 }, updatedAt: "2026-12-01T00:00:00Z",
      parts: [{ ref: "U1", label: "보드", x: 10, y: 10, width: 25, height: 48 }, { ref: "M1", label: "진동 유닛", x: 50, y: 10, width: 24, height: 24 }],
      steps: [
        { title: "코드 올리기", action: "보드를 책상에 놓고 USB-C 케이블로 컴퓨터에 잇고, 만들기 탭 '코드 올리기'에서 올려요.", place: ["U1"], wires: [], check: "화면에 0°가 보여요.", cards: [] },
        { title: "진동 모터 케이블 잇기", action: "진동 유닛과 보드를 케이블로 이어요.", place: ["M1"], wires: [{ from: "U1.5V", to: "M1.VCC", color: "red" }, { from: "U1.GND", to: "M1.GND", color: "black" }, { from: "U1.G32", to: "M1.SIG", color: "yellow" }], check: "딸깍 들어가요.", cards: [] },
        { title: "기준 잡고 시험", action: "위팔을 몸통에 붙이고 팔을 편 채 단추 A를 길게 눌러 0°로 맞춰요. 그다음 10번 굽혔다 펴요.", place: [], wires: [], check: "굽힐 때마다 숫자가 올라가요.", cards: [] },
        { title: "밴드 차고 붙이기", action: "밴드를 팔뚝에 감고 보드를 붙여요.", place: [], wires: [], check: "흔들어도 안 떨어져요.", cards: [], actions: [{ kind: "join", target: "U1", onto: "band", method: "velcro", tools: [], consumables: [] }] }
      ] },
    housing: { summary: "", environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: true, childUse: false }, assemblyOrder: ["band"], totals: { costKRW: null, timeHours: null, partial: true },
      regions: [{ id: "band", name: "밴드", role: "", shapeRefs: [], method: "off_the_shelf", why: "", material: { name: "고무 밴드" }, join: [{ to: "internal", method: "velcro", detail: "" }], outputs: [] }] },
    workflow: { profile: { tools: [], toolsConfirmed: true } }
  }) as unknown as LocalProject;
  const out = generateSteps(band(), [], "none").steps;
  const titles = out.map((s) => s.title);
  it("코드 올리기는 한 번이고, 선을 잇고 전원을 넣어 본 뒤다", async () => {
    const { useOrderProblems } = await import("../apps/web/lib/build-guide/steps");
    expect(titles.filter((t) => t === "코드 올리기")).toHaveLength(1);
    expect(titles.indexOf("코드 올리기")).toBeGreaterThan(titles.indexOf("전원 넣기"));
    expect(titles.indexOf("전원 넣기")).toBeGreaterThan(titles.findIndex((t) => /케이블 잇기/.test(t)));
    expect(out.find((s) => s.title === "코드 올리기")!.kind).toBe("flash");
    expect(useOrderProblems(out, true)).toEqual([]);
  });
  it("팔에 차고 하는 시험은 전원·코드·밴드 뒤, 써 보기 앞이다", () => {
    const at = titles.indexOf("기준 잡고 시험");
    expect(at).toBeGreaterThan(titles.indexOf("코드 올리기"));
    expect(at).toBeGreaterThan(titles.indexOf("밴드 차고 붙이기"));
    expect(at).toBeLessThan(titles.indexOf("써 보기"));
  });
  it("케이블 하나로 꽂는 유닛에는 '놓기' 단계가 없고, 영어 이름 대신 하는 일의 이름으로 부른다", () => {
    expect(titles.filter((t) => /놓기$/.test(t) && t !== "꺼내 놓기")).toEqual([]);
    expect(titles.join(" ")).not.toMatch(/Vibration/);
    expect(out.flatMap((s) => s.parts.map((p) => p.name)).join(" ")).not.toMatch(/Vibration/);
  });
  it("순서 검사: 전원보다 먼저 써 보는 단계와 두 번 나온 코드 올리기를 잡는다", async () => {
    const { useOrderProblems } = await import("../apps/web/lib/build-guide/steps");
    const st = (id: string, kind: string, title: string, extra: Record<string, unknown> = {}) => ({ id, kind, title, action: title, origin: "assembly", parts: [], connections: [], ...extra }) as never;
    const bad = [st("a", "wire", "잇기", { connections: [{}] }), st("b", "place", "팔에 차고 시험"), st("check:power-on", "check", "전원 넣기", { origin: "tests" }), st("flash", "flash", "코드 올리기", { origin: "tests" }), st("c", "place", "코드 올리기")];
    expect(useOrderProblems(bad, true).map((p) => p.code)).toEqual(expect.arrayContaining(["use_before_power", "duplicate_flash"]));
  });
});
