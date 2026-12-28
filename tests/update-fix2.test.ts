import { describe, expect, it } from "vitest";
import { AUTO_CHOICE, replyChoices } from "../apps/web/lib/reply-choices";
import { TALK_RULES } from "../apps/web/lib/mcp-tools";
import { approveNextLine, APPROVED_TEXT } from "../apps/web/lib/turn-cost";
import { actionLine } from "../apps/web/lib/action-line";

// 이미 만든 기기를 고치는 길, 두 번째 사용자 테스트(2026-12)에서 멈춘 곳들.

describe("대화 속 선택지는 어떤 꼴이어도 누르는 칩이 된다", () => {
  const opts = (text: string) => replyChoices(text).map((g) => g.options);
  it("번호 질문 아래에 들여 쓴 목록", () => {
    const text = "세 가지만 알려 주세요.\n1. HX711 선이 보드의 어느 글자 자리에 꽂혀 있나요? 글자를 그대로 알려 주세요.\n2. 20kg 로드셀은 이미 가지고 계신가요?\n   - 이미 있어요\n   - 사야 해요\n   - 알아서 정해 주세요\n3. 알림을 어느 앱으로 받을까요?\n   - 텔레그램\n   - ntfy (알림만 받는 앱)\n   - 알아서 정해 주세요";
    expect(opts(text)).toEqual([["이미 있어요", "사야 해요", AUTO_CHOICE], ["텔레그램", "ntfy", AUTO_CHOICE]]);
    expect(replyChoices(text)[0].question).toBe("20kg 로드셀은 이미 가지고 계신가요");
  });
  it("번호 질문 아래에 들여 쓰지 않은 글머리", () => {
    expect(opts("1. 로드셀은 가지고 계신가요?\n- 이미 있어요\n- 사야 해요\n2. 알림은 어디로 받을까요?\n- 텔레그램\n- 문자")).toEqual([["이미 있어요", "사야 해요", AUTO_CHOICE], ["텔레그램", "문자", AUTO_CHOICE]]);
  });
  it("물음표 뒤에 한 줄로 이어 적은 선택지 (· 와 /)", () => {
    expect(opts("2. 20kg 로드셀은 이미 가지고 계신가요? · 이미 있어요 · 사야 해요 · 알아서 정해 주세요")).toEqual([["이미 있어요", "사야 해요", AUTO_CHOICE]]);
    expect(opts("알림을 어느 앱으로 받을까요?\n텔레그램 / ntfy / 알아서 정해 주세요")).toEqual([["텔레그램", "ntfy", AUTO_CHOICE]]);
  });
  it("①②, 1), 가., • 로 적은 선택지", () => {
    expect(opts("어느 쪽으로 할까요?\n① 그대로 두기\n② 새로 사기")).toEqual([["그대로 두기", "새로 사기", AUTO_CHOICE]]);
    expect(opts("어느 쪽으로 할까요?\n1) 그대로 두기\n2) 새로 사기")).toEqual([["그대로 두기", "새로 사기", AUTO_CHOICE]]);
    expect(opts("어느 쪽으로 할까요?\n가. 그대로 두기\n나. 새로 사기")).toEqual([["그대로 두기", "새로 사기", AUTO_CHOICE]]);
    expect(opts("**어느 쪽으로 할까요?**\n\n• 그대로 두기\n• 새로 사기")).toEqual([["그대로 두기", "새로 사기", AUTO_CHOICE]]);
  });
  it("묻지 않는 목록, 질문만 늘어놓은 번호 목록은 칩이 아니다", () => {
    expect(opts("바꾼 것이에요.\n- 로드셀을 20kg로 바꿨어요\n- 알림을 넣었어요")).toEqual([]);
    expect(opts("세 가지만 알려 주세요.\n1. 통은 몇 kg쯤인가요?\n2. 알림은 어디로 받을까요?\n3. 언제까지 필요하세요?")).toEqual([]);
    expect(opts("무게는 1.5kg / 2kg 사이예요. 괜찮을까요?")).toEqual([]);
  });
  it("선택지 쓰는 법은 지침에 들어 있다", () => {
    const rules = TALK_RULES.join("\n");
    expect(rules).toMatch(/선택지는 묻는 줄\(물음표로 끝낸다\) 바로 아래에 '- ' 목록으로/);
    expect(rules).toContain("누르는 칩");
  });
});

describe("수정안 승인 카드는 승인하면 일어나는 일과 비용을 미리 말한다", () => {
  const server = (over: Record<string, unknown> = {}) => ({ path: "server", webAi: { balanceUsd: 5, balanceKrw: 7000, approve: { krw: 1200, minUsd: 0.05 }, mock: false, ...over } });
  it("코드가 바뀌면 대장이 이어서 만들고, 예상 비용을 보여 준다", () => {
    expect(approveNextLine(server(), true)).toEqual({ line: "승인하면 대장이 새 코드와 순서를 만들어요 · 예상 약 1,200원", follow: true });
  });
  it("코드가 안 바뀌면 AI 턴을 돌리지 않는다", () => {
    expect(approveNextLine(server(), false)).toEqual({ line: "승인하면 순서가 바로 바뀌어요 · 비용 없음", follow: false });
  });
  it("잔액이 모자라면 이어서 돌리지 않고 그렇게 말한다", () => {
    const r = approveNextLine(server({ balanceUsd: 0.01, balanceKrw: 14 }), true);
    expect(r.follow).toBe(false); expect(r.line).toContain("잔액이 모자라");
  });
  it("내 AI로 답하면 비용을 말하지 않는다", () => {
    expect(approveNextLine({ path: "bridge", webAi: null }, true)).toEqual({ line: "승인하면 대장이 새 코드와 순서를 만들어요", follow: true });
  });
  it("승인 뒤의 한 줄은 사람의 말이 아니라 누른 것으로 보인다", () => {
    expect(actionLine({ role: "user", text: APPROVED_TEXT, button: true })).toBe("수정안 승인 · 새 코드와 순서 만들기");
    expect(APPROVED_TEXT).not.toMatch(/^승인했어요/);
  });
});

// ── 선: 대장의 말·카드·조립 순서가 같은 수를 말하고, 그대로인 선은 건드리지 않는다 ──
import { computeImpact, proposalCard, impactText } from "../apps/web/lib/revision";
import { unknownWiringRefs, unrecordedPins, WIRING_HOW } from "../apps/web/lib/carry-over";
import { generateSteps } from "../apps/web/lib/build-guide/steps";
import { buildFromSubmission } from "../apps/web/lib/build-pipeline";
import { mountLines, ratedKg, swapNotes } from "../apps/web/lib/parts/loadcell";
import { GUIDE_SECTION as RELEASE_GUIDE } from "../apps/web/lib/tools/release-tools";
import { GUIDE_SECTION as REVISION_GUIDE } from "../apps/web/lib/tools/revision-tools";
import type { LocalProject } from "../apps/web/lib/project-types";

const comp = (ref: string, type: string, valueOrModel: string, reason: string, catalogId?: string) => ({ ref, type, valueOrModel, reason, connection: "solder", ...(catalogId ? { catalogId } : {}) });
// 사람이 선 자리를 모르는 채로 들여온 저울: 측정 칩과 화면이 보드의 어디에 꽂혀 있는지 적히지 않았다
const scaleV1 = {
  title: "셈 재고 저울", board: "ESP32 DevKit V1", supplyVoltage: 5, sensor: "5kg 로드셀 + HX711", actuator: "없음", camera: "없음", enclosure: { widthMm: 100, depthMm: 100, heightMm: 40, wallMm: 2 },
  behavior: "통의 무게를 재서 남은 개수를 보여 줘요.", pinAssignments: [] as unknown[], loopSteps: ["무게 읽기"], assumptions: [], humanChecks: [],
  components: [comp("U1", "board", "ESP32 DevKit V1", "메인 보드", "esp32-devkit-v1"), comp("AMP1", "sensor", "HX711 모듈", "로드셀 신호를 숫자로 바꿈", "hx711-module"), comp("LC1", "sensor", "5kg 바형 로드셀 (4선)", "통 무게 측정", "loadcell-bar-5kg"), comp("DISP1", "display", "SSD1306 0.96인치 OLED", "남은 개수 표시", "ssd1306-oled-128x64")],
  nets: [{ name: "3V3", kind: "power", members: ["U1.3V3", "AMP1.VCC", "DISP1.3V3"] }, { name: "GND", kind: "ground", members: ["U1.GND", "AMP1.GND", "DISP1.GND"] },
    { name: "EXC+", kind: "signal", members: ["AMP1.E+", "LC1.RED"] }, { name: "EXC-", kind: "signal", members: ["AMP1.E-", "LC1.BLK"] }, { name: "SIG-", kind: "signal", members: ["AMP1.A-", "LC1.WHT"] }, { name: "SIG+", kind: "signal", members: ["AMP1.A+", "LC1.GRN"] }]
};
// 사람이 "D16, D4에 꽂혀 있어요"라고 알려 준 뒤의 v2: 로드셀만 20kg로 바꾼다
const scaleV2 = () => { const b = JSON.parse(JSON.stringify(scaleV1)); const lc = b.components.find((c: { ref: string }) => c.ref === "LC1"); lc.valueOrModel = "20kg 바형 로드셀 (4선)"; delete lc.catalogId;
  b.pinAssignments = [{ symbol: "HX_DT", pin: 16, role: "digital_input" }, { symbol: "HX_SCK", pin: 4, role: "digital_output" }, { symbol: "OLED_SDA", pin: 21, role: "digital_output" }, { symbol: "OLED_SCL", pin: 22, role: "digital_output" }];
  b.nets.push({ name: "HX_DT", kind: "signal", members: ["U1.D16", "AMP1.DT"] }, { name: "HX_SCK", kind: "signal", members: ["U1.D4", "AMP1.SCK"] }, { name: "SDA", kind: "signal", members: ["U1.D21", "DISP1.DATA"] }, { name: "SCL", kind: "signal", members: ["U1.D22", "DISP1.CLK"] });
  return b; };
const rv = { summary: "20kg로 바꿨어요.", hwVerdict: "unknown", hwFinding: "", measurement: "", swVerdict: "unknown", swFinding: "", firmwareRun: "" };
const TOLD = ["U1.D16", "AMP1.DT", "U1.D4", "AMP1.SCK", "U1.D21", "DISP1.DATA", "U1.D22", "DISP1.CLK"];
const built = (blueprint: unknown) => buildFromSubmission(blueprint, rv, undefined as never);

describe("그대로인 선은 다시 잇지 않고, 수는 어디서나 같다", () => {
  const b1 = built(scaleV1), b2 = built(scaleV2());
  const base = { build: b1, existingDevice: { registeredAt: "2026-12-01T00:00:00Z", working: "무게로 개수를 보여 줘요", firmware: "", unknowns: [] } } as unknown as LocalProject;
  it("들여올 때: 어디에 꽂혀 있는지 모르는 부품을 서버가 짚는다 (로드셀은 측정 칩을 거치므로 아니다)", () => {
    expect(unknownWiringRefs(b1.blueprint).map((c) => c.ref)).toEqual(["AMP1", "DISP1"]);
    expect(unknownWiringRefs(b2.blueprint)).toEqual([]);
  });
  it("앞 기록에 없던 선의 후보는 그대로 쓰는 부품끼리의 선뿐이다", () => {
    expect(unrecordedPins(b1.blueprint, b2.blueprint).sort()).toEqual([...TOLD].sort());
  });
  it("사람이 알려 준 자리면: 다시 이을 선은 로드셀의 4곳뿐", () => {
    const impact = computeImpact(base, { build: b2 }, TOLD);
    expect(impact.wires).toBe(4);
    expect(impact.wiring).toEqual([]);
    const card = proposalCard({ id: "p", title: "t", reason: "r", impact });
    expect(card.changes).toContain("선 4곳 다시 잇기");
    expect(card.changes.join(" ")).not.toMatch(/선 (8|12)곳/);
    expect(impactText(impact)).toContain("사람이 손으로 다시 이을 선: 4곳");
    expect(impactText(impact)).toContain("그대로 두는 선");
  });
  it("달그락이 정한 자리(가정)면: 그 선도 옮겨 꽂는 일로 센다", () => {
    const impact = computeImpact(base, { build: b2 }, []);
    expect(impact.wires).toBe(8);
    expect(impact.wiring.length).toBe(8);
  });
  it("조립 순서: 사람이 부른 글자(D16)를 쓰고, 그대로인 선과 지어낸 색은 없다", () => {
    const design = JSON.stringify({ blueprint: b1.blueprint });
    const project = { build: b2, existingDevice: { ...base.existingDevice!, asWired: TOLD }, release: { current: 2, status: "building", history: [{ version: 1, design, declared: true }] } } as unknown as LocalProject;
    const steps = generateSteps(project, [], "none").steps;
    const text = steps.map((s) => `${s.title} ${s.action} ${(s.lines ?? []).join(" ")}`).join("\n");
    expect(text).not.toMatch(/RX2|노란|파란|주황|초록 선으로/);
    expect(steps.filter((s) => s.kind === "solder" || s.kind === "wire").length).toBe(4);
    expect(steps.some((s) => s.connections.some((c) => [c.from.ref, c.to.ref].includes("DISP1")) && s.kind !== "check")).toBe(false);
    // 가정으로 정한 자리였다면 옮겨 꽂는 단계가 생기고, 사람이 부른 글자 그대로 색 없이 말한다
    const assumed = generateSteps({ ...project, existingDevice: base.existingDevice } as LocalProject, [], "none").steps;
    const move = assumed.map((s) => `${s.title} ${s.action}`).join("\n");
    expect(move).toContain("D16");
    expect(move).not.toMatch(/RX2|노란|파란|주황/);
    expect(move).toContain("선 하나로");
  });
  it("로드셀을 바꾸면 다는 방향·한계 무게·눈금 차이가 늘 따라온다", () => {
    const impact = computeImpact(base, { build: b2 }, TOLD);
    const changes = impact.changes.join("\n");
    expect(changes).toContain("최대 20kg까지");
    expect(changes).toContain("눈금이 약 4배 거칠어져요");
    expect(changes).toContain("양 끝만 고정");
    expect(impact.redo.map((t) => t.title)).toContain("로드셀 달기");
    expect(ratedKg({ valueOrModel: "500g 로드셀" })).toBe(0.5);
    expect(mountLines({ valueOrModel: "20kg 바형 로드셀" }).join(" ")).toMatch(/화살표.*양 끝만.*20kg를 넘겨/);
    expect(swapNotes({ valueOrModel: "20kg 로드셀" }, { valueOrModel: "5kg 로드셀" }).join(" ")).toContain("촘촘해져요");
    const design = JSON.stringify({ blueprint: b1.blueprint });
    const steps = generateSteps({ build: b2, existingDevice: { ...base.existingDevice!, asWired: TOLD }, release: { current: 2, status: "building", history: [{ version: 1, design, declared: true }] } } as unknown as LocalProject, [], "none").steps;
    const mount = steps.find((s) => s.title === "로드셀 달기")!;
    expect(mount.lines!.join(" ")).toContain("화살표");
    expect(steps.indexOf(mount)).toBeLessThan(steps.findIndex((s) => s.id === "check:power-on"));
    // 저울을 손에 들라고 하지 않는다
    expect(steps.at(-1)!.action).toBe("쓸 자리에 두고 5분 써 봐요.");
  });
  it("지침: 꼭 필요한 것은 들여오는 턴에 묻고, 모르면 확인 방법 하나를 준다. 끝내 모르면 가정으로 간다", () => {
    expect(RELEASE_GUIDE).toContain("들여오는 턴에");
    expect(RELEASE_GUIDE).toContain(WIRING_HOW);
    expect(RELEASE_GUIDE).toContain("- 모르겠어요");
    expect(RELEASE_GUIDE).toContain("가정이에요");
    expect(REVISION_GUIDE).toContain("사람이 말한 글자 그대로");
    expect(REVISION_GUIDE).toContain("선 하나");
  });
});

// ── 살 것: 합계는 숫자만, 가게는 국내 가게만 ──
import { isKoreanShopUrl, priceKRW } from "../apps/web/lib/cart-shops";
import { costText, foreignPrice, unitPrice, shopSource } from "../apps/web/lib/forge-tabs";

describe("준비하기의 값과 가게", () => {
  it("값 글에서 원화 값 하나만 읽는다 (날짜를 값에 붙이지 않는다)", () => {
    expect(priceKRW("14,700원 (2026-12-25 확인)")).toBe(14700);
    expect(priceKRW("14,700원 20261225")).toBe(14700);
    expect(priceKRW("2026-12-25 기준 14,700원")).toBe(14700);
    expect(priceKRW("약 1.5만 원")).toBe(15000);
    expect(priceKRW("₩3,300")).toBe(3300);
    expect(priceKRW("3900")).toBe(3900);
    expect(priceKRW("AUD $12.50")).toBeNull();
    expect(priceKRW("$9.95 (약 14,700원)")).toBeNull();
    expect(priceKRW("품절")).toBeNull();
    expect(priceKRW("1,470,020,261,225원")).toBeNull();
    expect(priceKRW(null)).toBeNull();
  });
  it("국내 가게의 주소를 가린다", () => {
    expect(isKoreanShopUrl("https://www.devicemart.co.kr/goods/view?no=1")).toBe(true);
    expect(isKoreanShopUrl("https://smartstore.naver.com/shop/products/1")).toBe(true);
    expect(isKoreanShopUrl("https://core-electronics.com.au/20kg-load-cell.html")).toBe(false);
    expect(isKoreanShopUrl("https://www.sparkfun.com/products/1")).toBe(false);
  });
  it("해외 가게만 있는 부품: 살 곳으로 보이되 그 나라 돈 그대로이고, 원화 합계는 값 모름. 국내 가게가 있으면 그쪽이 먼저", () => {
    const src = (url: string, price: string | null) => ({ url, title: "20kg 로드셀", price, checkedAt: "2026-12-25T00:00:00Z", note: "" });
    const row = { unitKRW: null, sources: [src("https://core-electronics.com.au/20kg-load-cell.html", "AUD $12.50 20261225")] };
    expect(shopSource(row)!.url).toContain("core-electronics");
    expect(foreignPrice(row)).toBe("AUD $12.50");
    expect(unitPrice(row)).toBeNull();
    const both = { unitKRW: null, sources: [src("https://core-electronics.com.au/x", "$9"), src("https://www.devicemart.co.kr/goods/view?no=2", "14,700원 (2026-12-25 확인)")] };
    expect(shopSource(both)!.url).toContain("devicemart");
    expect(unitPrice(both)).toBe(14700);
    expect(costText({ knownKRW: 0, unpriced: 1, buying: 1, range: null }).main).toBe("값 모름");
  });
});

// ── 보정은 단추로, 대장의 물음은 부름으로 ──
import { CAL_CONTRACT, calSet, gramsOf, hasScale, readCalLine } from "../apps/web/lib/device/calibrate";
import { codingNote } from "../apps/web/lib/code-space/coding-turn";
import { openQuestion, previewLine, questionLines, REPLY_CALL } from "../apps/web/lib/calls";

describe("보정 카드의 약속", () => {
  it("보드가 찍은 줄을 읽는다", () => {
    expect(readCalLine("W: 512.4")).toEqual({ kind: "weight", grams: 512.4 });
    expect(readCalLine("W: -3 g")).toEqual({ kind: "weight", grams: -3 });
    expect(readCalLine("OK: zero")).toEqual({ kind: "ok", text: "zero" });
    expect(readCalLine("ERR: no load")).toEqual({ kind: "err", text: "no load" });
    expect(readCalLine("ADDR: ntfy.sh/sem-9f2k1x")).toEqual({ kind: "addr", value: "ntfy.sh/sem-9f2k1x" });
    expect(readCalLine("boot ok").kind).toBe("other");
  });
  it("사람이 적은 무게를 그램으로 바꿔 보낸다", () => {
    expect(gramsOf("500")).toBe(500);
    expect(gramsOf("500g")).toBe(500);
    expect(gramsOf("1.5kg")).toBe(1500);
    expect(gramsOf("0")).toBeNull();
    expect(gramsOf("생수")).toBeNull();
    expect(calSet(1500)).toBe("c 1500");
  });
  it("저울 프로젝트에만 보이고, 대장의 코딩 지침에 같은 약속이 들어 있다", () => {
    expect(hasScale({ build: built(scaleV1) })).toBe(true);
    expect(hasScale({ build: null })).toBe(false);
    expect(codingNote()).toContain(CAL_CONTRACT);
    expect(CAL_CONTRACT).toContain("ADDR:");
    expect(CAL_CONTRACT).toContain("몇 초만 보였다 지우지 않는다");
  });
});

describe("대장이 물으면 부른다", () => {
  const asked = "두 가지 다 할 수 있어요.\n\n세 가지만 알려 주세요.\n1. HX711 선이 보드의 어느 글자 자리에 꽂혀 있나요?\n2. 20kg 로드셀은 이미 가지고 계신가요?\n- 이미 있어요\n- 사야 해요\n- 알아서 정해 주세요";
  const msg = (role: "user" | "assistant", text: string, at = new Date().toISOString()) => ({ id: `${role}-${text.length}`, role, text, createdAt: at, channel: "main" as const });
  it("접힌 대화의 미리보기는 선택지의 마지막 줄이 아니라 물음이다", () => {
    expect(previewLine(asked)).toBe("HX711 선이 보드의 어느 글자 자리에 꽂혀 있나요? 외 1개");
    expect(previewLine(asked)).not.toContain("알아서 정해 주세요");
    expect(previewLine("순서를 새로 만들었어요.\n- 로드셀 떼기\n- 로드셀 달기")).toBe("순서를 새로 만들었어요.");
    expect(questionLines("**어디에 둘까요?**\n- 선반")).toEqual(["어디에 둘까요?"]);
  });
  it("답하지 않은 물음은 부름이고, 사람이 답하면 사라진다", () => {
    expect(openQuestion({ messages: [msg("user", "바꾸고 싶어요"), msg("assistant", asked)] } as never)).toMatchObject({ count: 2 });
    expect(openQuestion({ messages: [msg("assistant", asked), msg("user", "사야 해요")] } as never)).toBeNull();
    expect(openQuestion({ messages: [msg("assistant", "순서를 만들었어요.")] } as never)).toBeNull();
    expect(openQuestion({ messages: [msg("assistant", asked, "2026-01-01T00:00:00Z")] } as never, Date.parse("2026-12-26T00:00:00Z"))).toBeNull();
    expect(REPLY_CALL).toBe("답하기");
  });
});

// ── 작은 것들 ──
import { projectProgress } from "../apps/web/lib/progress";
import { plainBehavior } from "../apps/web/lib/build-guide/steps";
import { rulesText } from "../apps/web/lib/web-ai/prompt";
import { decideFlashPath } from "../apps/web/lib/firmware-shared";
import { triedEnough } from "../apps/web/lib/release";

describe("작은 어긋남", () => {
  it("'지금은 못 봐요'만 누른 확인은 진행률에 들지 않는다 (통과 0인데 99%가 아니다)", () => {
    const item = (id: string, status?: "pass" | "skipped") => ({ id, area: "function", title: id, how: "h", expect: "e", by: "server", ...(status ? { result: { status, at: "2026-12-25T00:00:00Z", by: "person", version: 2 } } : {}) });
    const project = { slots: [], tasks: [], messages: [], release: { current: 2, status: "building", history: [] }, qa: { enabled: true, items: Array.from({ length: 9 }, (_, i) => item(`q${i}`, "skipped")), issues: [], updatedAt: "" } } as unknown as LocalProject;
    expect(projectProgress(project).percent).toBe(0);
    (project.qa!.items[0] as { result: { status: string } }).result.status = "pass";
    expect(projectProgress(project).percent).toBe(11);
    expect(triedEnough({ enabled: true, total: 9, pass: 0, fail: 0, skipped: 9, unanswered: 0, openIssues: 0, openMust: 0 })).toBe(false);
  });
  it("동작 설명의 개발 메모(핀 번호)는 단계에 나오지 않는다", () => {
    expect(plainBehavior("HX711(DT=GPIO16, SCK=GPIO4)로 통 무게를 읽어 개수를 화면에 보여 줘요.")).toBe("HX711로 통 무게를 읽어 개수를 화면에 보여 줘요.");
    expect(plainBehavior("화면(0x3C)에 개수를 보여 줘요 (약 1초마다).")).toBe("화면에 개수를 보여 줘요 (약 1초마다).");
  });
  it("지침: 개발자 말은 쉬운 말 먼저, 보드의 글자는 맞춰 볼 때만", () => {
    const rules = rulesText();
    expect(rules).toContain("개발자 말을 사람에게 그대로 쓰지 않는다");
    expect(rules).toContain("보드에 'D16'이라고 적힌 자리");
    expect(TALK_RULES.join("\n")).toContain("'지금 하실 일은 없어요'로 끝내지 않고");
  });
  it("서버가 쉬는 중이면 IDE 길이 아니라 기다렸다 다시 시도", () => {
    const board = { boardName: "ESP32 DevKit V1", browserFlash: true, core: "esp32:esp32" } as never;
    const r = decideFlashPath({ webSerial: true, mobile: false, helperOnline: false, serverCompile: false, board, hasSketch: true });
    expect(r.path).toBe("wait");
    expect(`${r.title} ${r.reasons.join(" ")}`).not.toMatch(/Arduino|IDE|컴파일|\.ino/);
  });
});

import { findCard } from "../apps/web/lib/parts/catalog";
import { resolvePin } from "../apps/web/lib/parts/rules";
describe("사람이 읽어 준 보드 글자", () => {
  it("D16(다른 보드에는 RX2라고 적힌 자리)을 없는 핀이라고 하지 않는다", () => {
    const card = findCard("esp32-devkit-v1");
    expect(resolvePin(card, "D16")?.name).toBe("RX2");
    expect(resolvePin(card, "GPIO17")?.name).toBe("TX2");
    expect(resolvePin(card, "D4")?.name).toBe("D4");
  });
});
