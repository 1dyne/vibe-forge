import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
import { POST as mcpPost } from "../apps/web/app/api/mcp/[token]/route";
import { POST as releasePost } from "../apps/web/app/api/projects/[id]/release/route";
import { POST as revisionPost } from "../apps/web/app/api/projects/[id]/revision/route";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { getProject } from "../apps/web/lib/local-project-store";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { callsFor } from "../apps/web/lib/calls";
import { partsList } from "../apps/web/lib/parts-list";
import { productSize, shopGroups, sizeAssumed } from "../apps/web/lib/forge-tabs";
import { PROPOSAL_APPROVE, PROPOSAL_CALL, PROPOSAL_TALK, PROPOSAL_WHERE, pendingProposals, proposalCard } from "../apps/web/lib/revision";
import { NEXT_VERSION_WHERE } from "../apps/web/lib/release";
import { carriedRefs, carryDiff } from "../apps/web/lib/carry-over";
import { joContext, myWork, finishSentence } from "../apps/web/lib/jo-chat";
import { plainCheck, plainChecks } from "../apps/web/lib/check-plain";
import { josa, ver } from "../apps/web/lib/josa";
import { AUTO_CHOICE, choiceAnswer, replyChoices } from "../apps/web/lib/reply-choices";
import { plainEntities, toBlocks } from "../apps/web/app/message-text";
import { usesWifi } from "../apps/web/lib/firmware-shared";

// 이미 만든 기기를 고치는 길: 들여오기 → v1 → 다음 버전 → 수정안 → 승인 → 살 것·순서·확인.
// 밖에서 온 가게 주인이 이 길에서 멈춘 곳들을 하나씩 잠근다(2026-12 사용자 테스트).

const SECRET = "test-secret-for-update-device-0123456789ab";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-update-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

const comp = (ref: string, type: string, valueOrModel: string, reason: string, catalogId?: string) => ({ ref, type, valueOrModel, reason, connection: "socket", ...(catalogId ? { catalogId } : {}) });
// 크기(enclosure)는 일부러 없다: 사람이 말하지 않았다
const v1 = {
  title: "셈 재고 저울", board: "ESP32 DevKit V1", supplyVoltage: 5, sensor: "5kg 로드셀 + HX711", actuator: "없음", camera: "없음",
  behavior: "통의 무게를 재서 남은 개수를 OLED에 보여 줘요.", pinAssignments: [] as unknown[], loopSteps: ["무게 읽기", "개수 계산", "화면에 보이기"], assumptions: ["보드 모델은 추정이에요"], humanChecks: [],
  components: [comp("U1", "board", "ESP32 DevKit V1", "메인 보드", "esp32-devkit-v1"), comp("AMP1", "sensor", "HX711 모듈", "로드셀 신호를 숫자로 바꿈", "hx711-module"), comp("LC1", "sensor", "5kg 바형 로드셀 (4선)", "통 무게 측정", "loadcell-bar-5kg"), comp("DISP1", "display", "SSD1306 0.96인치 OLED", "남은 개수 표시", "ssd1306-oled-128x64")],
  nets: [{ name: "3V3", kind: "power", members: ["U1.3V3", "AMP1.VCC", "DISP1.3V3"] }, { name: "GND", kind: "ground", members: ["U1.GND", "AMP1.GND", "DISP1.GND"] },
    { name: "EXC+", kind: "signal", members: ["AMP1.E+", "LC1.RED"] }, { name: "EXC-", kind: "signal", members: ["AMP1.E-", "LC1.BLK"] }, { name: "SIG-", kind: "signal", members: ["AMP1.A-", "LC1.WHT"] }, { name: "SIG+", kind: "signal", members: ["AMP1.A+", "LC1.GRN"] }]
};
const v2 = () => { const b = JSON.parse(JSON.stringify(v1)); b.title = "셈 재고 저울 v2"; b.sensor = "20kg 로드셀 + HX711"; b.behavior = "통의 무게를 재서 남은 개수를 OLED에 보여 주고, 적으면 와이파이로 휴대폰에 알림을 보내요."; b.enclosure = { widthMm: 110, depthMm: 100, heightMm: 40, wallMm: 2 };
  const lc = b.components.find((c: { ref: string }) => c.ref === "LC1"); lc.valueOrModel = "20kg 바형 로드셀 (4선)"; lc.reason = "무거운 통 측정"; delete lc.catalogId;
  b.pinAssignments = [{ symbol: "HX_DT", pin: 32, role: "digital_input" }, { symbol: "HX_SCK", pin: 33, role: "digital_output" }, { symbol: "OLED_SDA", pin: 21, role: "digital_output" }, { symbol: "OLED_SCL", pin: 22, role: "digital_output" }];
  b.nets.push({ name: "HX_DT", kind: "signal", members: ["U1.D32", "AMP1.DT"] }, { name: "HX_SCK", kind: "signal", members: ["U1.D33", "AMP1.SCK"] }, { name: "SDA", kind: "signal", members: ["U1.D21", "DISP1.DATA"] }, { name: "SCL", kind: "signal", members: ["U1.D22", "DISP1.CLK"] });
  return b; };
const review = { summary: "20kg 로드셀로 바꾸고 알림을 넣었어요.", hwVerdict: "unknown", hwFinding: "핀은 그대로예요.", measurement: "3V3와 GND 사이가 3.3V인지 재요.", swVerdict: "unknown", swFinding: "와이파이 알림을 넣었어요.", firmwareRun: "올린 뒤 OLED에 글자가 뜨는지 봐요." };

describe("이미 만든 기기를 고친다", () => {
  it("들여오기 → v1 → 다음 버전 → 수정안 확인 → 승인하면 바뀐 것만 사고, 바뀐 곳만 다시 한다", async () => {
    const made = await createUser("재고 저울 주인", false);
    const token = made.token;
    let n = 0;
    type Result = { content: Array<{ text: string }>; structuredContent?: Record<string, any>; isError?: boolean };
    const tool = async (name: string, args: Record<string, unknown>) => (await (await mcpPost(new NextRequest(`http://localhost/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) }), { params: Promise.resolve({ token }) })).json()).result as Result;
    const created = await tool("create_project", { idea: "선반 통에 물건이 몇 개 남았는지 무게로 보여 주는 저울이 이미 있어요. 고치고 싶어요.", plan: { projectName: "셈 재고 저울", oneLiner: "선반 통의 무게로 남은 개수를 보여 주는 저울이에요.", reply: "지금 쓰시는 저울을 적어 둘게요.", slotUpdates: [], tasks: [] } });
    expect(created.isError, created.content?.[0]?.text).toBeFalsy();
    const id = created.structuredContent!.id as string;
    const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(token) };
    const release = async (body: unknown) => (await releasePost(new NextRequest(`http://localhost:3000/api/projects/${id}/release`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) })).status;
    const revision = async (body: unknown) => { const r = await revisionPost(new NextRequest(`http://localhost:3000/api/projects/${id}/revision`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) }); return { status: r.status, body: await r.json() }; };
    const read = async () => (await withVault(vaultFor(made.token, made.user.id), () => getProject(id)))!;

    // 크기를 말하지 않은 기기: 지어낸 크기가 화면에 나오지 않는다
    const registered = await tool("register_existing_device", { projectId: id, blueprint: v1, working: "통의 무게로 남은 개수를 보여 줘요" });
    expect(registered.isError, registered.content?.[0]?.text).toBeFalsy();
    let p = await read();
    expect(p.existingDevice!.size).toBe("unknown");
    expect(productSize(p)).toBeNull();

    expect(await release({ action: "declare_built" })).toBe(200);
    p = await read();
    // 조가 '한 일'을 일어난 대로 말한다
    const work = myWork(p).text;
    expect(work).toContain("이미 만든 기기를 들여왔어요");
    expect(work).not.toContain("설계를 시작했어요");
    expect(joContext(p, null)).toContain("이미 만들어 쓰던 기기");

    expect(await release({ action: "next_version" })).toBe(200);
    p = await read();
    // 가진 부품은 장바구니에 오르지 않는다
    expect(carriedRefs(p).size).toBe(4);
    expect(partsList(p).rows.filter((r) => r.status !== "owned").map((r) => r.name)).toEqual([]);
    expect(shopGroups(p).flatMap((g) => g.lines)).toEqual([]);

    const proposed = await tool("propose_design_change", { projectId: id, by: "chief", title: "20kg 로드셀과 휴대폰 알림", reason: "통이 무거워져서 20kg 로드셀로 바꾸고, 적으면 알림을 받고 싶다고 하셨어요.", changes: { circuit: { blueprint: v2(), review, alreadyWired: ["U1.D32", "AMP1.DT", "U1.D33", "AMP1.SCK", "U1.D21", "DISP1.DATA", "U1.D22", "DISP1.CLK"] } } });
    expect(proposed.isError, proposed.content?.[0]?.text).toBeFalsy();
    // 대장이 받는 답은 진짜 단추를 말한다
    expect(proposed.content[0].text).toContain(PROPOSAL_WHERE);
    expect(proposed.content[0].text).not.toContain("작업대의 '수정안'");
    p = await read();
    // 부름은 하나, 이름은 '수정안 확인', 닿는 곳은 그 카드
    const calls = callsFor(p).filter((c) => c.target === "proposal");
    expect(calls).toHaveLength(1);
    expect(calls[0].label).toBe(PROPOSAL_CALL);
    const card = proposalCard(pendingProposals(p)[0]);
    expect(card.changes.join(" ")).toContain("20kg 바형 로드셀");
    expect(card.changes.join(" ")).not.toMatch(/\bLC1\b/);
    expect(card.buy).toEqual(["20kg 바형 로드셀 (4선)"]);
    expect(card.redo).toContain("다시 보정하기");
    expect(card.test.length).toBeGreaterThan(0);

    const approved = await revision({ action: "approve", proposalId: pendingProposals(p)[0].id });
    expect(approved.status, JSON.stringify(approved.body).slice(0, 300)).toBe(200);
    p = await read();
    expect(callsFor(p).some((c) => c.target === "proposal")).toBe(false);
    // 살 것: 바뀐 부품 하나. 나머지는 '가지고 있어요'
    const rows = partsList(p).rows;
    expect(rows.filter((r) => r.status !== "owned").map((r) => r.name)).toEqual(["20kg 바형 로드셀 (4선)"]);
    expect(rows.filter((r) => r.status === "owned")).toHaveLength(3);
    expect(shopGroups(p).flatMap((g) => g.lines).map((l) => l.name)).toEqual(["20kg 바형 로드셀 (4선)"]);
    // 순서: 바뀐 곳만, 다시 보정하기가 들어 있다
    expect([...carryDiff(p)!.changedRefs]).toEqual(["LC1"]);
    const steps = p.buildGuide!.guide.steps;
    expect(steps.map((s) => s.title).join(" | ")).toContain("다시 보정하기");
    expect(steps.map((s) => s.title)).toEqual(["꺼내 놓기", "5kg 바형 로드셀 떼기", "로드셀 꽂기", "로드셀 달기", "안전 테스트 · 합선", "전원 넣기", "코드 올리기", "동작 확인", "다시 보정하기", "써 보기"]);
    // 확인할 것도 생긴다
    expect(p.testPlan?.cases.length ?? 0).toBeGreaterThan(0);
    // 와이파이를 쓰는 기기다: 올리기 카드에 와이파이 칸이 보인다
    expect(usesWifi(p)).toBe(true);
    // 크기: 달그락이 적은 값이라 '추정'
    expect(productSize(p)).toEqual([110, 100, 40]);
    expect(sizeAssumed(p)).toBe(true);
    expect(myWork(p).text).toContain("수정안을 승인했어요");
  });

  it("대장과 화면이 같은 단추 이름을 쓴다", () => {
    expect(PROPOSAL_WHERE).toContain(`'${PROPOSAL_CALL}'`);
    expect(PROPOSAL_WHERE).toContain(`'${PROPOSAL_APPROVE}'`);
    expect(PROPOSAL_TALK).toBe("다시 얘기하기");
    expect(NEXT_VERSION_WHERE).toContain("'다음 버전'");
    expect(NEXT_VERSION_WHERE).toContain("써 보기 탭");
  });
});

describe("회로 검사를 쉬운 말로", () => {
  it("검사 이름은 한 줄에 나오지 않고, 없는 부품의 검사는 세지 않는다", () => {
    const checks = [
      { id: "SUPPLY_RANGE", verdict: "pass" as const, message: "제안 전원 5V가 MVP 허용 범위 3.3~12V에 있습니다." },
      { id: "PIN_COLLISION", verdict: "fail" as const, message: "펌웨어 핀 중복을 확인했습니다." },
      { id: "CAMERA_VOLTAGE_DOMAIN", verdict: "pass" as const, message: "카메라 전압 도메인에 알려진 추가 문제가 없습니다." },
      { id: "SERVO_PAIR_DIRECTION", verdict: "pass" as const, message: "마주 보는 좌우 서보의 기본 회전 방향을 확인했습니다." },
      { id: "wiring:x", verdict: "fail" as const, message: "배선" }
    ];
    const { open, passed } = plainChecks(checks, "sensor HX711 모듈 sensor 로드셀");
    expect(open.map((c) => c.line)).toEqual(["한 핀을 두 곳에서 쓰고 있어요."]);
    expect(passed.map((c) => c.id)).toEqual(["SUPPLY_RANGE"]);
    for (const c of [...open, ...passed]) expect(c.line).not.toMatch(/[A-Z]{3,}_[A-Z]/);
    expect(plainCheck({ id: "SUPPLY_RANGE", verdict: "pass", message: "x" }).line).toBe("전원 전압 확인");
  });
});

describe("조사", () => {
  it("받침에 맞춘다", () => {
    expect(ver(1, "을를")).toBe("v1을");
    expect(ver(2, "을를")).toBe("v2를");
    expect(ver(2, "으로")).toBe("v2로");
    expect(ver(3, "으로")).toBe("v3으로");
    expect(ver(1, "으로")).toBe("v1로");
    expect(ver(2, "이가")).toBe("v2가");
    expect(josa("모터", "을를")).toBe("모터를");
  });
});

describe("대장의 답 보여 주기", () => {
  it("번호 목록은 글에 적힌 번호를 지킨다", () => {
    const blocks = toBlocks("순서예요.\n\n1. 선을 뽑아요\n\n설명 한 줄\n\n2. 새 것을 꽂아요\n\n3. 켜요");
    const lists = blocks.filter((b) => b.kind === "ol");
    expect(lists.map((b) => b.nums)).toEqual([[1], [2, 3]]);
    expect(toBlocks("1. 가\n\n2. 나\n\n3. 다").map((b) => b.nums)).toEqual([[1, 2, 3]]);
  });
  it("&gt; 같은 표시는 글자로 되돌린다", () => {
    expect(plainEntities("(0005) &gt; 힘센서/압력센서 &amp; 로드셀")).toBe("(0005) > 힘센서/압력센서 & 로드셀");
    expect(toBlocks("전자부품 &gt; 센서")[0].lines[0]).toBe("전자부품 > 센서");
  });
  it("선택지는 누르는 칩이 된다", () => {
    const text = "두 가지만 알려 주세요.\n\n**1. 통이 가장 무거울 때 몇 kg쯤인가요?**\n- 5kg 안쪽\n- 10kg쯤\n- 20kg 가까이\n\n**2. 알림은 어디로 받을까요?**\n- 휴대폰 알림 — 앱 없이\n- 화면에만\n- 알아서 정해 주세요";
    const groups = replyChoices(text);
    expect(groups).toHaveLength(2);
    expect(groups[0].options).toEqual(["5kg 안쪽", "10kg쯤", "20kg 가까이", AUTO_CHOICE]);
    expect(groups[1].options).toEqual(["휴대폰 알림", "화면에만", AUTO_CHOICE]);
    expect(choiceAnswer(groups, { 0: "20kg 가까이", 1: AUTO_CHOICE })).toBe("통이 가장 무거울 때 몇 kg쯤인가요: 20kg 가까이\n알림은 어디로 받을까요: 알아서 정해 주세요");
    expect(choiceAnswer(replyChoices("어느 쪽으로 할까요?\n- 그대로\n- 바꾸기"), { 0: "바꾸기" })).toBe("바꾸기");
    // 묻지 않는 목록은 칩이 아니다
    expect(replyChoices("바꾼 것이에요.\n- 로드셀을 20kg로 바꿨어요\n- 알림을 넣었어요")).toEqual([]);
  });
});

describe("조의 답", () => {
  it("길이 상한에 걸려 끊긴 답은 끝맺은 문장까지만 남긴다", () => {
    expect(finishSentence("HX711은 로드셀의 아주 작은 신호를 키워 주는 칩이에요. 이 저울에서는 AMP1이에요. 신호를 24비트 숫자로 바")).toBe("HX711은 로드셀의 아주 작은 신호를 키워 주는 칩이에요. 이 저울에서는 AMP1이에요.");
    expect(finishSentence("끝난 답이에요.")).toBe("끝난 답이에요.");
    expect(finishSentence("답이에요.\n더: 보정하는 법")).toBe("답이에요.\n더: 보정하는 법");
  });
  it("한 번의 답 길이 상한은 250자 답과 적기 도구를 담을 만큼이다", async () => {
    const { joLimits } = await import("../apps/web/lib/web-ai/jo-turn");
    expect(joLimits().maxTokensPerCall).toBeGreaterThanOrEqual(1500);
  });
});
