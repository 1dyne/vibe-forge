import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, SERVER_INSTRUCTIONS, TOOLS } from "../apps/web/lib/mcp-tools";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { GET as workbenchGet } from "../apps/web/app/api/projects/[id]/workbench/[itemId]/route";
import { getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { checkHousing } from "../apps/web/lib/housing";
import { CLEARANCE, fabricationBlockers, feelMismatch, housingStatus, judgeFit, rankOptions, readyMadeSteps, requiredInner, requiredOpenings } from "../apps/web/lib/housing-fit";
import { checkAssemblyPlan } from "../apps/web/lib/assembly-plan";
import { requiredSafety } from "../apps/web/lib/safety";
import { workbenchItems } from "../apps/web/lib/workbench";
import { analyzeAndStart } from "./build-gate";
import type { HousingPlan, HousingRegion, LocalProject, MakerProfile, ProductForm } from "../apps/web/lib/project-types";

// 하우징 흐름: 재질 먼저 · 부품만 보기 · 방식이 바뀌면 다시 확인 · 기성품 제안.
// 스펙의 줄마다 서버가 실제로 그렇게 하는지 진짜 도구와 사람의 승인 경로로 확인한다.

const SECRET = "test-secret-for-housing-flow-0123456789ab";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-housing-flow-"));
  vi.stubEnv("FORGE_TEST_DATA_FILE", path.join(folder, "projects.json"));
  vi.stubEnv("FORGE_TEST_USERS_FILE", path.join(folder, "users.json"));
  vi.stubEnv("FORGE_TEST_AUDIT_FILE", path.join(folder, "audit.jsonl"));
  vi.stubEnv("APP_MODE", "mock");
  vi.stubEnv("SESSION_SECRET", SECRET);
  vi.stubEnv("APP_BASE_URL", "https://forge.example");
});
afterAll(async () => { vi.unstubAllEnvs(); await rm(folder, { recursive: true, force: true }); });

type Result = Awaited<ReturnType<typeof callTool>>;
type J = Record<string, any>;

async function session(name: string) {
  const { user, token } = await createUser(name, false);
  const context = { user, dashboardUrl: "https://forge.example/" };
  const vault = vaultFor(token, user.id);
  const call = (tool: string, args: J) => withVault(vault, () => callTool(tool, args, context));
  const text = (r: Result) => r.content?.[0]?.text ?? "";
  const ok = async (tool: string, args: J): Promise<Result> => { const r = await call(tool, args); expect(r.isError, `${tool}: ${text(r).slice(0, 600)}`).toBeFalsy(); return r; };
  const rejected = async (tool: string, args: J): Promise<string> => { const r = await call(tool, args); expect(r.isError, `${tool}은 거절되어야 해요: ${text(r).slice(0, 300)}`).toBe(true); return text(r); };
  const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie: "dalgeurak_session=" + userSessionValue(token) };
  const person = async (id: string, body: unknown) => {
    const res = await workflowPost(new NextRequest(`http://localhost:3000/api/projects/${id}/workflow`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    return { status: res.status, body: await res.json() as J };
  };
  const download = async (id: string, itemId: string) => {
    const res = await workbenchGet(new NextRequest(`http://localhost:3000/api/projects/${id}/workbench/${encodeURIComponent(itemId)}`, { headers }), { params: Promise.resolve({ id, itemId }) });
    return { status: res.status, text: await res.text() };
  };
  const read = async (id: string) => (await withVault(vault, () => getProject(id)))!;
  const status = async (id: string) => (await ok("get_project", { projectId: id })).structuredContent!.housingStatus as J;
  return { ok, rejected, text, person, download, read, status, call, token };
}
type S = Awaited<ReturnType<typeof session>>;

// ── 입력 틀: USB로 켜는 작은 표시등 상자 ─────────────────────────────────────
const internals = (boardWidth = 30) => [
  { ref: "U1", label: "보드", size: [boardWidth, 20, 5], position: [0, 0, 2], sizeBasis: "measured" },
  { ref: "LED1", label: "표시등 모듈", size: [10, 10, 4], position: [0, 0, 9], sizeBasis: "measured" }
];
const features = [{ name: "USB 구멍", kind: "port", facing: "back", position: [0, -10, 4], size: [9, 4], linkedRef: "U1" }];
const formArgs = (over: J = {}) => ({ summary: "책상 위에 두는 작은 표시등 상자예요.", answers: [{ question: "몸의 느낌은요?", answer: "딱딱한 상자요." }], shape: [{ name: "몸통", primitive: "box", size: [50, 40, 24], position: [0, 0, 0] }, { name: "뚜껑", primitive: "box", size: [50, 40, 2], position: [0, 0, 24] }], features, internals: internals(), material: "플라스틱", ...over });
const partsOnlyArgs = (over: J = {}) => formArgs({ partsOnly: true, shape: [], bodyFeel: "undecided", answers: [{ question: "하우징은 언제 정할까요?", answer: "부품 설계 뒤에 정할게요. 부품 배치만 먼저 봐도 돼요." }], ...over });
const region = (over: J = {}) => ({ id: "body", name: "몸통", role: "부품을 담아요", shapeRefs: [0], method: "print_fdm", why: "프린터를 쓸 수 있어요", material: { name: "PLA", thicknessMm: 2 }, join: [{ to: "lid", method: "screw", detail: "M2×6 나사 4개" }], toleranceMm: 0.3, outputs: [], process: ["바닥을 아래로 출력 방향을 잡고 서포트 없이 뽑아요"], costKRW: 3000, timeHours: 3, ...over });
const lid = (over: J = {}) => region({ id: "lid", name: "뚜껑", role: "위를 덮어요", shapeRefs: [1], join: [{ to: "body", method: "screw", detail: "M2×6 나사 4개" }], costKRW: 1000, timeHours: 1, ...over });
const housingArgs = (regions: J[]) => ({ summary: "몸통과 뚜껑으로 나눠요.", regions, environment: { indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false }, assemblyOrder: [] });
const options = (over: J = {}) => ({
  options: [
    { path: "print_cast", what: "몸통과 뚜껑을 3D 프린트로 뽑아요.", costKRW: 4000, timeHours: 4, tools: ["3D 프린터"], tradeoff: "모양이 딱 맞지만 프린터가 있어야 해요." },
    { path: "ready_made", what: "밀폐 용기에 넣고 뒷면에 USB 구멍 하나를 뚫어요.", costKRW: 2000, timeHours: 1, tools: ["칼", "자"], tradeoff: "가장 빠르지만 크기가 딱 맞지는 않아요." },
    { path: "hand_made", what: "폼보드를 잘라 상자를 만들어요.", costKRW: 3000, timeHours: 2, tools: ["칼", "자", "글루건"], tradeoff: "모양을 맞출 수 있지만 손이 많이 가요." }
  ], recommended: "ready_made", why: "프린터가 없고 칼과 자가 있어요.", ...over
});
const planArgs = { track: "hardware", summary: "USB로 켜면 표시등이 켜져요.", board: { choice: "other", model: "작은 보드", why: "핀이 적어도 돼요.", alternatives: "없어요." }, connection: { method: "breadboard", why: "납땜 없이 먼저 해 봐요." },
  modules: [{ function: "표시", part: "표시등 모듈", why: "켜졌는지 보여요", connection: "점퍼선", whereToBuy: "국내 전자부품 쇼핑몰", searchKeyword: "LED 모듈", estPriceKRW: 1000, difficulty: "쉬움" }],
  structure: [{ name: "보드", role: "표시등을 켜요", connectsTo: "표시등" }], stages: [{ title: "1. 켜 보기", goal: "표시등이 켜져요", learn: "핀에 신호 주기", practice: "깜빡이기 예제", doneWhen: "1초마다 깜빡인다", parts: ["보드", "표시등"] }],
  prerequisites: [], cost: { options: [], marginNote: "" }, fabrication: { needs3DPrint: false, plan: "하우징은 나중에 정해요." }, risks: [] };
const comp = (ref: string, type: string, valueOrModel: string) => ({ ref, type, valueOrModel, reason: "필요해요", connection: "breadboard" });
const circuitArgs = (extra: J[] = []) => ({ blueprint: {
  title: "표시등 상자", board: "작은 보드", supplyVoltage: 5, sensor: "없음", actuator: "표시등", camera: "없음", enclosure: { widthMm: 50, depthMm: 40, heightMm: 26, wallMm: 2 }, behavior: "켜면 표시등이 깜빡여요.",
  pinAssignments: [{ symbol: "LED", pin: 2, role: "digital_output" }], loopSteps: ["켜기", "끄기"], assumptions: ["보드의 핀 번호는 실물로 확인해야 해요"], humanChecks: ["표시등 모듈의 전압 확인"],
  components: [comp("U1", "board", "작은 보드"), comp("LED1", "indicator", "표시등 모듈 (저항 포함)"), ...extra],
  nets: [{ name: "LED", kind: "signal", members: ["U1.D2", "LED1.IN"] }, { name: "GND", kind: "ground", members: ["U1.GND", "LED1.GND"] }]
}, review: { summary: "첫 설계예요.", hwVerdict: "unknown", hwFinding: "실물로 확인한 값이 없어요.", measurement: "멀티미터 DC 20V로 5V와 GND 사이를 재요.", swVerdict: "unknown", swFinding: "아직 올려 보지 않았어요.", firmwareRun: "깜빡이는지 눈으로 봐요." } });
const guide = (steps: J[]) => ({ stage: "1. 켜 보기", base: { name: "하프 브레드보드", kind: "breadboard", width: 82, height: 55 }, parts: [{ ref: "U1", label: "보드", x: 5, y: 5, width: 30, height: 20, pins: [{ name: "D2", x: 2, y: 2 }, { name: "GND", x: 6, y: 2 }] }, { ref: "LED1", label: "표시등", x: 50, y: 5, width: 10, height: 10, pins: [{ name: "IN", x: 2, y: 2 }, { name: "GND", x: 6, y: 2 }] }], steps });
const wireStep = { title: "표시등 잇기", action: "보드의 D2를 표시등 IN에, GND를 GND에 이어요.", place: ["U1", "LED1"], wires: [{ from: "U1.D2", to: "LED1.IN", color: "#2e7fd6" }, { from: "U1.GND", to: "LED1.GND", color: "#333333" }], check: "선이 빠지지 않는다", cards: [], actions: [{ kind: "place", target: "U1", onto: "base", method: "breadboard", tools: [], consumables: [] }, { kind: "wire", target: "LED1", tools: [], consumables: ["점퍼선 2개"] }] };

async function start(s: S, name: string, profile: J = {}) {
  const created = await s.ok("create_project", { idea: "USB로 켜면 깜빡이는 작은 표시등 상자를 만들고 싶어요.", plan: { projectName: name, oneLiner: "USB로 켜는 표시등 상자", reply: "같이 정해 봐요.", slotUpdates: [], tasks: [] } });
  const projectId = created.structuredContent!.id as string;
  // 설계 받기 문: 달그락이 분석을 저장하고 사람이 '설계 받기'를 눌러야 설계 도구가 열린다
  await analyzeAndStart(s.token, projectId, s.call);
  await s.ok("set_maker_profile", { projectId, coreBehavior: "USB를 꽂으면 표시등이 1초마다 깜빡인다", tools: ["칼", "자"], toolsConfirmed: true, firmwareExperience: "guided", printerAccess: "none", ...profile });
  return projectId;
}
const confirmHousing = async (s: S, projectId: string) => {
  await s.ok("set_housing_options", { projectId, ...options({ chosen: "print_cast" }) });
  await s.ok("set_product_form", { projectId, form: formArgs({ bodyFeel: "rigid" }) });
  return s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ access: { purpose: "debug", how: "뒷면 USB 구멍" } }), lid()]) });
};

describe("계산: 필요한 안쪽 치수 · 구멍 · 기성품 판정 (서버가 잰다)", () => {
  const form = formArgs() as unknown as ProductForm;

  it("부품을 감싸는 최소 크기에 여유를 더하고, 여유 값과 근거를 함께 준다", () => {
    const need = requiredInner(form)!;
    expect(need.partsMm).toEqual([30, 20, 11]);           // 보드 30×20, 바닥 2mm 위 보드 5mm + 표시등이 9~13mm
    expect(need.innerMm).toEqual([30 + 2 * CLEARANCE.sideMm, 20 + 2 * CLEARANCE.sideMm, 11 + CLEARANCE.topMm]);
    expect(need.clearance.map((c) => c.addMm)).toEqual([4, 3]);
    expect(need.clearance.every((c) => c.why.length > 10)).toBe(true);
    expect(need.basis).toContain("실물로 확인한 값이 아니에요");
    // 부품이 없으면 지어내지 않는다
    expect(requiredInner({ internals: [], features: [] })).toBeNull();
    // 크기가 확인되지 않은 부품이 있으면 그렇다고 알린다
    expect(requiredInner({ features: [], internals: [{ ref: "X1", label: "모르는 부품", size: [10, 10, 5], position: [0, 0, 0], sizeBasis: "assumed" }] })!.notes.join(" ")).toContain("X1");
  });

  it("겉 기능마다 어느 면에 얼마 크기로, 어디에 뚫는지 계산한다", () => {
    const [usb] = requiredOpenings(form);
    expect(usb).toMatchObject({ name: "USB 구멍", face: "back", faceLabel: "뒷면", sizeMm: [11, 6], linkedRef: "U1" });
    expect(usb.fromLeftMm).toBe(17);   // 안쪽 폭 34mm의 가운데
    expect(usb.fromBottomMm).toBe(2);  // 부품 바닥(2mm)에서 구멍 가운데(4mm)까지
    expect(usb.where).toContain("뒷면");
    expect(readyMadeSteps([usb]).join(" ")).toMatch(/11mm × 세로 6mm/);
    expect(readyMadeSteps([usb]).join(" ")).toContain("부품이 든 채로 뚫지 않아요");
  });

  it("잰 값이 있을 때만 판정한다: 들어가요 / 모자라요 ○mm / 재 주세요", () => {
    const need = requiredInner(form)!; // 34 × 24 × 14
    expect(judgeFit(need, null)).toMatchObject({ verdict: "unmeasured" });
    expect(judgeFit(need, null).message).toContain("재 주세요");
    expect(judgeFit(need, [40, 30, 20])).toMatchObject({ verdict: "fits", spareMm: [6, 6, 6] });
    expect(judgeFit(need, [30, 40, 20]).verdict).toBe("fits");              // 통을 돌려 놓아도 같은 판정
    const short = judgeFit(need, [32, 24, 12]);
    expect(short).toMatchObject({ verdict: "short", shortMm: [2, 0, 2] });
    expect(short.message).toMatch(/모자라요: 긴 쪽 2mm, 높이 2mm/);
    expect(judgeFit(need, [40, 14, 30])).toMatchObject({ verdict: "short", otherWay: true }); // 세우면 들어가는 통은 귀띔만
    expect(judgeFit(null, [40, 30, 20]).verdict).toBe("no_parts");
  });

  it("몸의 느낌과 방식이 어긋나면 경고한다", () => {
    expect(feelMismatch("soft", ["print_fdm"]).join()).toContain("말랑함");
    expect(feelMismatch("soft", ["print_fdm", "print_flex"])).toEqual([]);
    expect(feelMismatch("fabric", ["print_fdm"]).join()).toContain("천·밴드");
    expect(feelMismatch("ready_made", ["foam_board"]).join()).toContain("기성품");
    expect(feelMismatch("rigid", ["fabric_sew"]).join()).toContain("딱딱함");
    expect(feelMismatch("undecided", ["print_fdm"])).toEqual([]);
    expect(feelMismatch(undefined, ["print_fdm"])).toEqual([]);
    const project = { id: "x", name: "상자", productForm: { ...form, bodyFeel: "soft" }, build: null } as unknown as LocalProject;
    const plan = housingArgs([region(), lid()]) as unknown as Omit<HousingPlan, "totals" | "updatedAt" | "risks">;
    expect(checkHousing(plan, project).warnings.join()).toContain("말랑함");
  });

  it("세 갈래의 순서는 사용자의 도구와 프린터 접근성으로 정한다", () => {
    const input = options().options as Parameters<typeof rankOptions>[0];
    const noPrinter = rankOptions(input, { tools: ["칼", "자"], toolsConfirmed: true, printerAccess: "none" } as MakerProfile);
    expect(noPrinter.order).toEqual(["ready_made", "hand_made", "print_cast"]);
    expect(noPrinter.options.find((o) => o.path === "hand_made")).toMatchObject({ access: "needs_tool", missingTools: ["글루건"] });
    expect(noPrinter.options.find((o) => o.path === "print_cast")!.access).toBe("needs_service");
    const withPrinter = rankOptions(input, { tools: ["3D 프린터"], toolsConfirmed: true, printerAccess: "own" } as MakerProfile);
    expect(withPrinter.order[0]).toBe("print_cast");
    expect(rankOptions(input, undefined).options.every((o) => o.access === "unknown")).toBe(true);
  });

  it("예전 프로젝트(새 필드 없음)는 막히지 않고 그대로 읽힌다", () => {
    const old = { id: "x", name: "옛 상자", idea: "", productForm: form, build: null, tasks: [], slots: [], messages: [] } as unknown as LocalProject;
    expect(fabricationBlockers(old)).toEqual([]);
    expect(housingStatus(old)).toMatchObject({ state: "form_only", bodyFeel: null, options: [], candidates: [], blockers: [] });
    expect(fabricationBlockers({} as LocalProject)).toEqual([]);
  });
});

describe("1. 재질 먼저", () => {
  it("몸의 느낌을 저장하고, 방식 제안의 출발점으로 돌려주고, 어긋나면 경고한다", async () => {
    const s = await session("재질");
    const projectId = await start(s, "말랑 상자");
    const saved = await s.ok("set_product_form", { projectId, form: formArgs({ bodyFeel: "soft" }) });
    expect((saved.structuredContent!.productForm as J).bodyFeel).toBe("soft");
    const st = await s.status(projectId);
    expect(st).toMatchObject({ bodyFeel: "soft", bodyFeelLabel: "말랑함" });
    expect(st.start).toContain("print_flex");
    const plan = await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ access: { purpose: "debug", how: "뒷면 USB 구멍" } }), lid()]) });
    expect(s.text(plan)).toContain("몸의 느낌을 '말랑함'이라고 하셨는데");
    expect((await s.read(projectId)).housing!.risks.join()).toContain("말랑함");
    // 몸의 느낌을 안 받았으면 물어 달라고 남긴다
    const none = await s.ok("set_product_form", { projectId, form: formArgs() });
    expect(s.text(none)).toContain("몸의 느낌(bodyFeel");
  });
});

describe("2·3. 부품만 보기와 출력·제작으로 넘어가는 문", () => {
  it("임시(부품만)는 외형 없이 저장되고 최소 크기를 알려 주며, 겹침 검사는 그대로다", async () => {
    const s = await session("부품만");
    const projectId = await start(s, "부품만 상자");
    // 확인 없이 외형을 비우면 받지 않는다
    expect(await s.rejected("set_product_form", { projectId, form: formArgs({ shape: [] }) })).toContain("partsOnly");
    // 모델이 외형을 같이 보내도 임시는 부품만 저장한다
    const saved = await s.ok("set_product_form", { projectId, form: partsOnlyArgs({ shape: formArgs().shape }) });
    const form = (await s.read(projectId)).productForm!;
    expect(form).toMatchObject({ partsOnly: true, shape: [], bodyFeel: "undecided" });
    expect(form.internals).toHaveLength(2);
    expect(s.text(saved)).toContain("가로 30 × 세로 20 × 높이 11mm");
    expect(s.text(saved)).toContain("회로(submit_circuit)로 갈 수 있어요");
    const st = await s.status(projectId);
    expect(st).toMatchObject({ state: "parts_only", stateLabel: expect.stringContaining("하우징은 아직 안 정했어요") });
    expect(st.required.innerMm).toEqual([34, 24, 14]);
    expect(st.openings[0]).toMatchObject({ name: "USB 구멍", faceLabel: "뒷면", sizeMm: [11, 6] });
    expect(st.blockers.join()).toContain("임시(부품만)");
    // 부품끼리 겹치면 임시에서도 꼭 고칠 문제로 돌아온다
    const overlap = await s.ok("set_product_form", { projectId, form: partsOnlyArgs({ internals: [internals()[0], { ...internals()[1], position: [0, 0, 3] }] }) });
    expect(s.text(overlap)).toContain("겹쳐요");
    expect(((overlap.structuredContent!.productFormFindings ?? []) as J[]).some((f) => f.code === "overlap" && f.severity === "blocked")).toBe(true);
  });

  it("임시에서도 회로로 가고, 목업 승인·제작 파일·하우징 조립 단계는 확정돼야 열린다", async () => {
    const s = await session("문");
    const projectId = await start(s, "나중에 정하는 상자");
    await s.ok("set_product_form", { projectId, form: partsOnlyArgs() });
    await s.ok("set_build_plan", { projectId, plan: planArgs });
    const circuit = await s.ok("submit_circuit", { projectId, ...circuitArgs() });
    expect(s.text(circuit)).toContain("형태는 아직 임시(부품만)예요");
    expect((await s.person(projectId, { action: "approve_circuit" })).body.error).toBeUndefined();

    // 목업 승인: 서버가 막고 이유와 다음 할 일을 말한다
    const refused = await s.person(projectId, { action: "approve_mockup" });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("아직 빌드를 시작할 수 없어요");
    expect(refused.body.error).toContain("임시(부품만)");
    expect(refused.body.error).toContain("다음 할 일");
    expect((await s.read(projectId)).workflow!.mockupApprovedAt).toBeNull();
    const next = (await s.ok("get_project", { projectId })).structuredContent!.next as string;
    expect(next).toContain("빌드 시작 전에 하우징을 정해야 해요");

    // 제작 파일: 목록에 없고, 받으려 하면 이유를 말한다
    const before = await s.read(projectId);
    expect(workbenchItems(before, { files: true }).some((i) => i.kind === "cad" || i.id.startsWith("housing:"))).toBe(false);
    const cadId = `artifact:${before.build!.artifacts.find((a) => a.kind === "cad")!.id}`;
    const blockedFile = await s.download(projectId, cadId);
    expect(blockedFile.status).toBe(409);
    expect(blockedFile.text).toContain("제작 파일은 아직 받을 수 없어요");

    // 조립 가이드: 전자 단계는 되고, 하우징 단계(닫기·구멍 뚫기)는 막힌다
    const closeStep = { title: "뚜껑 닫기", action: "뚜껑을 덮어요.", place: [], wires: [], check: "닫힌다", cards: [], actions: [{ kind: "close", target: "lid", onto: "body", tools: [], consumables: [] }] };
    const gate = await s.rejected("set_assembly_guide", { projectId, guide: guide([wireStep, closeStep]) });
    expect(gate).toContain("하우징 단계(2단계");
    expect(gate).toContain("임시(부품만)");
    await s.ok("set_assembly_guide", { projectId, guide: guide([wireStep]) });

    // 하우징을 정하면 문이 열린다: 세 갈래 비교 → 외형을 넣은 형태 → 하우징 계획
    await confirmHousing(s, projectId);
    const st = await s.status(projectId);
    expect(st).toMatchObject({ state: "planned", blockers: [], chosen: "print_cast" });
    const open = await s.read(projectId);
    expect(open.productForm!.partsOnly).toBeUndefined();
    expect(workbenchItems(open, { files: true }).filter((i) => i.id.startsWith("housing:")).map((i) => i.id)).toEqual(["housing:body:stl", "housing:lid:stl"]);
    expect((await s.download(projectId, "housing:body:stl")).status).toBe(200);
    expect((await s.person(projectId, { action: "approve_mockup" })).body.error).toBeUndefined();
  });

  it("\"하우징은 부품 설계 후에 다시 정할게요\": 이미 정한 형태도 임시로 돌릴 수 있고, 하우징 계획에 이유가 붙는다", async () => {
    const s = await session("다시");
    const projectId = await start(s, "다시 정하는 상자");
    await confirmHousing(s, projectId);
    const back = await s.ok("set_product_form", { projectId, form: partsOnlyArgs() });
    expect(s.text(back)).toContain("하우징 계획을 다시 확인해야 해요");
    const p = await s.read(projectId);
    expect(p.productForm).toMatchObject({ partsOnly: true, shape: [] });
    expect(p.housing!.recheck!.reasons[0]).toMatchObject({ code: "shape_missing" });
    expect(fabricationBlockers(p)).toHaveLength(2);
    // 회로는 그대로 갈 수 있다
    await s.ok("set_build_plan", { projectId, plan: planArgs });
    await s.ok("submit_circuit", { projectId, ...circuitArgs() });
    // 다시 정하면 풀린다
    await confirmHousing(s, projectId);
    expect(fabricationBlockers(await s.read(projectId))).toEqual([]);
  });
});

describe("4. 다시 확인", () => {
  it("하우징 방식이 바뀌면 형태에 이유(방식·벽 두께·결합 방법)가 붙고, 사람이 확인하면 풀린다", async () => {
    const s = await session("방식");
    const projectId = await start(s, "방식이 바뀌는 상자");
    await s.ok("set_product_form", { projectId, form: formArgs({ bodyFeel: "rigid" }) });
    await s.ok("set_build_plan", { projectId, plan: planArgs });
    await s.ok("submit_circuit", { projectId, ...circuitArgs() });
    await s.person(projectId, { action: "approve_circuit" });
    const first = await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ access: { purpose: "debug", how: "뒷면 USB 구멍" } }), lid()]) });
    expect(s.text(first)).not.toContain("다시 확인해야 해요");           // 처음 정할 때는 붙지 않는다
    expect(s.text(first)).toContain("세 갈래 비교(set_housing_options)가 아직 없어요");

    // 몸통을 3D 프린트에서 폼보드로: 벽 2 → 5mm, 나사 → 접착
    const changed = await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ method: "foam_board", material: { name: "폼보드", thicknessMm: 5 }, join: [{ to: "lid", method: "glue", detail: "목공풀" }], toleranceMm: null, process: ["칼로 잘라 붙여요"], access: { purpose: "debug", how: "뒷면 USB 구멍" } }), lid()]) });
    const text = s.text(changed);
    expect(text).toContain("하우징 방식이 바뀌어 완성품 형태를 다시 확인해야 해요");
    expect(text).toContain("3D 프린트(FDM)에서 폼보드(으)로 바뀌었어요");
    expect(text).toContain("벽 두께가 2mm에서 5mm로");
    expect(text).toContain("결합 방법이");
    const st = await s.status(projectId);
    expect((st.recheck.form as J[]).map((r) => r.code)).toEqual(expect.arrayContaining(["method_changed", "wall_changed", "join_changed"]));
    expect(st.next.join(" ")).toContain("완성품 형태를 다시 확인해야 해요");
    const project = (await s.ok("get_project", { projectId })).structuredContent!;
    expect((project.productForm as J).recheck.reasons.length).toBeGreaterThanOrEqual(3);
    expect(project.next).toContain("다시 확인 필요");

    // 풀리기 전에는 목업 승인과 제작 파일이 막힌다
    const refused = await s.person(projectId, { action: "approve_mockup" });
    expect(refused.status).toBe(409);
    expect(refused.body.error).toContain("다시 확인할 것");
    expect(workbenchItems(await s.read(projectId), { files: true }).some((i) => i.id.startsWith("housing:"))).toBe(false);

    // 사람이 확인하면 풀린다 (없는 것을 확인할 수는 없다)
    expect((await s.person(projectId, { action: "recheck_confirm", target: "housing" })).status).toBe(409);
    expect((await s.person(projectId, { action: "recheck_confirm", target: "form" })).body.error).toBeUndefined();
    expect((await s.read(projectId)).productForm!.recheck).toBeUndefined();
    expect((await s.person(projectId, { action: "approve_mockup" })).body.error).toBeUndefined();
  });

  it("방식이 바뀌어 붙은 표시는 AI가 형태를 고쳐 다시 저장해도 풀린다", async () => {
    const s = await session("고침");
    const projectId = await start(s, "고쳐 저장하는 상자");
    await s.ok("set_product_form", { projectId, form: formArgs() });
    await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ access: { purpose: "debug", how: "뒷면" } }), lid()]) });
    await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ method: "foam_board", material: { name: "폼보드", thicknessMm: 5 }, toleranceMm: null, process: ["칼로 잘라요"], access: { purpose: "debug", how: "뒷면" } }), lid()]) });
    expect((await s.read(projectId)).productForm!.recheck).toBeTruthy();
    await s.ok("set_product_form", { projectId, form: formArgs({ internals: [{ ...internals()[0], position: [0, 0, 5] }, { ...internals()[1], position: [0, 0, 12] }], shape: [{ name: "몸통", primitive: "box", size: [60, 50, 30], position: [0, 0, 0] }, { name: "뚜껑", primitive: "box", size: [60, 50, 5], position: [0, 0, 30] }] }) });
    const p = await s.read(projectId);
    expect(p.productForm!.recheck).toBeUndefined();
    expect(fabricationBlockers(p)).toEqual([]);
  });

  it("형태 확정 뒤에 부품이 커져 안 들어가면 하우징에 '크기 부족'이 붙고, 고쳐 저장하면 풀린다", async () => {
    const s = await session("크기");
    const projectId = await start(s, "부품이 커지는 상자");
    await s.ok("set_product_form", { projectId, form: formArgs() });
    await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ access: { purpose: "debug", how: "뒷면" } }), lid()]) });
    // 맞는 채로 부품을 조금 옮기는 것은 표시를 붙이지 않는다
    await s.ok("set_product_form", { projectId, form: formArgs({ internals: [{ ...internals()[0], position: [2, 0, 2] }, internals()[1]] }) });
    expect((await s.read(projectId)).housing!.recheck).toBeUndefined();
    // 표시등 모듈을 위로 올려 9 → 20mm: 높이 24mm 몸통에서 윗벽 2mm를 빼면 2mm가 모자란다
    const tall = [internals()[0], { ...internals()[1], position: [0, 0, 20] }];
    const grown = await s.ok("set_product_form", { projectId, form: formArgs({ internals: tall }) });
    expect(s.text(grown)).toContain("하우징 계획을 다시 확인해야 해요");
    const reasons = (await s.read(projectId)).housing!.recheck!.reasons;
    expect(reasons[0].code).toBe("size_short");
    expect(reasons[0].message).toMatch(/LED1\(표시등 모듈\)가 몸통 안에 들어가지 않아요\. 벽 2mm·공차 0\.3mm를 빼면 높이 2mm 모자라요/);
    expect((await s.status(projectId)).recheck.housing).toHaveLength(1);
    // 하우징만 다시 저장해도(크기는 그대로) 아직 안 들어가면 남는다
    await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ access: { purpose: "debug", how: "뒷면" } }), lid()]) });
    expect((await s.read(projectId)).housing!.recheck!.reasons[0].code).toBe("size_short");
    // 외형을 키워 형태를 다시 저장하면 풀린다
    await s.ok("set_product_form", { projectId, form: formArgs({ internals: tall, shape: [{ name: "몸통", primitive: "box", size: [50, 40, 30], position: [0, 0, 0] }, { name: "뚜껑", primitive: "box", size: [50, 40, 2], position: [0, 0, 30] }] }) });
    expect((await s.read(projectId)).housing!.recheck).toBeUndefined();
  });

  it("회로 부품이 바뀌면 형태와 하우징에 이유가 붙는다 (임시 형태에는 붙지 않는다)", async () => {
    const s = await session("회로");
    const projectId = await start(s, "부품이 느는 상자");
    await s.ok("set_product_form", { projectId, form: formArgs() });
    await s.ok("set_build_plan", { projectId, plan: planArgs });
    await s.ok("submit_circuit", { projectId, ...circuitArgs() });
    await s.ok("set_housing_plan", { projectId, plan: housingArgs([region({ access: { purpose: "debug", how: "뒷면" } }), lid()]) });
    expect((await s.read(projectId)).productForm!.recheck).toBeUndefined();
    const more = await s.ok("submit_circuit", { projectId, ...circuitArgs([comp("BZ1", "buzzer", "부저 모듈")]) });
    expect(s.text(more)).toContain("회로에 새 부품 BZ1(부저 모듈)가 들어왔어요");
    const p = await s.read(projectId);
    expect(p.productForm!.recheck!.reasons[0].code).toBe("circuit_parts_changed");
    expect(p.housing!.recheck!.reasons[0].code).toBe("circuit_parts_changed");
    // 형태에 그 부품을 넣어 다시 저장하면 둘 다 풀린다
    await s.ok("set_product_form", { projectId, form: formArgs({ internals: [...internals(), { ref: "BZ1", label: "부저 모듈", size: [8, 8, 5], position: [15, 10, 9], sizeBasis: "measured" }] }) });
    expect(fabricationBlockers(await s.read(projectId))).toEqual([]);

    const t = await session("회로임시");
    const temp = await start(t, "임시 회로 상자");
    await t.ok("set_product_form", { projectId: temp, form: partsOnlyArgs() });
    await t.ok("set_build_plan", { projectId: temp, plan: planArgs });
    await t.ok("submit_circuit", { projectId: temp, ...circuitArgs() });
    await t.ok("submit_circuit", { projectId: temp, ...circuitArgs([comp("BZ1", "buzzer", "부저 모듈")]) });
    expect((await t.read(temp)).productForm!.recheck).toBeUndefined();
  });
});

describe("5. 기성품", () => {
  it("세 갈래 비교를 저장하고 사용자의 도구·프린터에 맞춘 순서로 돌려준다", async () => {
    const s = await session("세갈래");
    const projectId = await start(s, "견주는 상자");
    await s.ok("set_product_form", { projectId, form: partsOnlyArgs() });
    expect((await s.status(projectId)).next.join(" ")).toContain("세 갈래");
    // 1~5개를 자유롭게: 같은 갈래가 둘이거나 모르는 길도 그대로 남긴다
    const two = options(); two.options[2] = { ...two.options[2], path: "ready_made" };
    await s.ok("set_housing_options", { projectId, ...two });
    expect((await s.status(projectId)).options.map((o: J) => o.path).sort()).toEqual(["print_cast", "ready_made", "ready_made_2"]);
    const cnc = await s.ok("set_housing_options", { projectId, ...options({ options: [{ ...options().options[0], path: "cnc_service", label: "CNC 대행" }], recommended: "cnc_service" }) });
    expect(s.text(cnc)).toContain("1. CNC 대행");
    const six = Array.from({ length: 6 }, (_, i) => ({ ...options().options[0], path: `way${i}` }));
    await s.ok("set_housing_options", { projectId, ...options({ options: six.slice(0, 5) }) });
    expect(await s.rejected("set_housing_options", { projectId, ...options({ options: six }) })).toContain("입력 형식");
    const saved = await s.ok("set_housing_options", { projectId, ...options() });
    expect(s.text(saved)).toMatch(/1\. 기성품에 넣기 · 2,000원 · 1시간 · 지금 할 수 있어요\n2\. 손으로 만들기 \(PP·폼보드·천\) · 3,000원 · 2시간 · 도구가 더 필요해요 \(없는 도구: 글루건\)\n3\. 3D 프린트·주형 · 4,000원 · 4시간 · 대행·메이커스페이스가 필요해요/);
    const st = await s.status(projectId);
    expect(st.options.map((o: J) => o.path)).toEqual(["ready_made", "hand_made", "print_cast"]);
    expect(st).toMatchObject({ recommended: "ready_made", chosen: null });
    expect(st.options[0]).toMatchObject({ costKRW: 2000, timeHours: 1, tools: ["칼", "자"], access: "ready" });
    await s.ok("set_housing_options", { projectId, ...options({ chosen: "ready_made" }) });
    expect((await s.status(projectId)).chosen).toBe("ready_made");
    // 기성품으로 고르면 칼·드릴 안전 항목이 필수로 들어온다
    expect(requiredSafety(await s.read(projectId)).map((i) => i.id)).toEqual(expect.arrayContaining(["cut-fix", "cut-drill", "cut-knife", "cut-edge"]));
  });

  it("후보는 사용자가 잰 값이나 준 링크만 기록하고, 잰 값이 있을 때만 판정한다", async () => {
    const s = await session("기성품");
    const projectId = await start(s, "통에 넣는 상자");
    await s.ok("set_product_form", { projectId, form: partsOnlyArgs({ bodyFeel: "ready_made" }) });
    expect((await s.status(projectId)).start).toContain("record_ready_made");

    // 값이 없으면 판정하지 않고 '재 주세요'를 남긴다
    const unmeasured = await s.ok("record_ready_made", { projectId, kind: "밀폐 용기", where: "다이소" });
    expect(s.text(unmeasured)).toContain("재기 전에는 들어가는지 판정하지 않아요");
    let st = await s.status(projectId);
    expect(st.candidates[0]).toMatchObject({ kind: "밀폐 용기", measuredInnerMm: null, priceKRW: null, fit: { verdict: "unmeasured" } });
    expect(st.next.join(" ")).toContain("안쪽 치수를 아직 재지 않았어요");
    const task = (await s.read(projectId)).tasks.find((t) => t.title === "기성품 '밀폐 용기' 안쪽 치수 재기")!;
    expect(task).toMatchObject({ kind: "measure", status: "ready" });
    expect(task.plain).toContain("가로 34 × 세로 24 × 높이 14mm");
    const id = st.candidates[0].id as string;

    // 근거 없는 치수는 받지 않는다
    expect(await s.rejected("record_ready_made", { projectId, id, kind: "밀폐 용기", measuredInnerMm: [100, 80, 40] })).toContain("근거(basis)");
    expect(await s.rejected("record_ready_made", { projectId, id, kind: "밀폐 용기", measuredInnerMm: [100, 80, 40], basis: "listing" })).toContain("링크(url)");

    // 잰 값이 작으면 얼마나 모자란지
    const small = await s.ok("record_ready_made", { projectId, id, kind: "밀폐 용기", where: "다이소", measuredInnerMm: [32, 24, 12], basis: "measured" });
    expect(s.text(small)).toMatch(/판정: 모자라요: 긴 쪽 2mm, 높이 2mm/);
    // 다른 통을 재면 들어간다
    const big = await s.ok("record_ready_made", { projectId, kind: "틴 케이스", where: "집에 있던 것", measuredInnerMm: [90, 55, 20], basis: "measured", priceKRW: 0 });
    expect(s.text(big)).toMatch(/판정: 들어가요\. 긴 쪽 56mm, 짧은 쪽 31mm, 높이 6mm가 남아요/);
    expect(s.text(big)).toContain("뚫을 구멍은 1개");
    st = await s.status(projectId);
    expect(st.candidates.map((c: J) => c.fit.verdict)).toEqual(["short", "fits"]);
    expect((await s.read(projectId)).tasks.find((t) => t.title === task.title)!.status).toBe("completed");

    // 부품 배치가 바뀌면 판정도 다시 계산된다(저장된 판정이 아니다)
    await s.ok("set_product_form", { projectId, form: partsOnlyArgs({ bodyFeel: "ready_made", internals: internals(95) }) });
    expect((await s.status(projectId)).candidates[1].fit).toMatchObject({ verdict: "short" });
    await s.ok("set_product_form", { projectId, form: partsOnlyArgs({ bodyFeel: "ready_made" }) });

    // 지우기
    await s.ok("record_ready_made", { projectId, id, kind: "밀폐 용기", remove: true });
    expect((await s.status(projectId)).candidates).toHaveLength(1);
  });

  it("기성 케이스 부위는 링크나 잰 기록이 있어야 저장되고, 가공 단계는 조립 가이드와 안전 항목으로 이어진다", async () => {
    const s = await session("가공");
    const projectId = await start(s, "틴 케이스 상자");
    const tin = (over: J = {}) => formArgs({ bodyFeel: "ready_made", shape: [{ name: "틴 케이스", primitive: "box", size: [94, 59, 22], position: [0, 0, 0] }], ...over });
    const shelf = housingArgs([region({ id: "tin", name: "틴 케이스", method: "off_the_shelf", material: { name: "주석 도금 철", thicknessMm: null }, join: [{ to: "internal", method: "tape", detail: "폼 양면테이프로 보드 고정" }], toleranceMm: null, process: ["뒷면에 USB 구멍을 뚫어요", "부품을 넣어요"], costKRW: 0, timeHours: 1, access: { purpose: "debug", how: "뚜껑을 열어요" } })]);
    await s.ok("set_product_form", { projectId, form: tin() });
    await s.ok("set_build_plan", { projectId, plan: planArgs });
    await s.ok("submit_circuit", { projectId, ...circuitArgs() });
    await s.person(projectId, { action: "approve_circuit" });
    // 어느 물건인지 모르면 저장하고 알린다
    expect(s.text(await s.ok("set_housing_plan", { projectId, plan: shelf }))).toMatch(/구매 링크.*record_ready_made/);
    await s.ok("record_ready_made", { projectId, kind: "틴 케이스", where: "집에 있던 것", measuredInnerMm: [90, 55, 20], basis: "measured" });
    await s.ok("set_housing_plan", { projectId, plan: shelf });
    const p = await s.read(projectId);
    expect(requiredSafety(p).filter((i) => i.topic === "가공(칼·드릴)").map((i) => i.id)).toEqual(["cut-fix", "cut-drill", "cut-knife", "cut-edge"]);
    const doc = workbenchItems(p).find((i) => i.id === "document:housing")!.content;
    expect(doc).toContain("## 필요한 안쪽 치수");
    expect(doc).toContain("## 기성품 가공 순서");
    expect(doc).toMatch(/USB 구멍 구멍 자리 표시: 뒷면/);

    // 조립 가이드: 구멍 뚫기(cut)는 부품을 넣기 전에
    const cut = { title: "USB 구멍 뚫기", action: "뒷면에 표시한 자리를 뚫어요.", place: [], wires: [], check: "플러그가 걸리지 않는다", cards: [], actions: [{ kind: "cut", target: "tin", tools: ["송곳", "줄"], consumables: [] }] };
    const put = { title: "케이스에 넣기", action: "보드를 케이스 바닥에 대 보고 붙여요.", place: [], wires: [], check: "흔들어도 움직이지 않는다", cards: [], actions: [{ kind: "dry_fit", target: "U1", onto: "tin", tools: [], consumables: [] }, { kind: "join", target: "U1", onto: "tin", method: "tape", tools: [], consumables: ["폼 양면테이프"] }] };
    // 순서가 틀려도 저장하고 꼭 볼 것으로 알린다
    const wrong = s.text(await s.ok("set_assembly_guide", { projectId, guide: guide([wireStep, put, cut]) }));
    expect(wrong).toContain("부스러기와 날이 부품에 닿아요");
    const noCut = await s.ok("set_assembly_guide", { projectId, guide: guide([wireStep, put]) });
    expect(s.text(noCut)).toContain("구멍을 뚫는 동작이 없어요");
    const good = await s.ok("set_assembly_guide", { projectId, guide: guide([wireStep, cut, put]) });
    expect(s.text(good)).not.toContain("구멍을 뚫는 동작이 없어요");
    expect(s.text(good)).toMatch(/도구: .*송곳/);
    const check = (await s.ok("get_project", { projectId })).structuredContent!.assemblyPlanCheck as J;
    expect(check.materials.tools).toEqual(expect.arrayContaining(["송곳", "줄"]));
    // 가공에 도구를 안 적으면 알린다
    const bare = checkAssemblyPlan({ parts: [{ ref: "U1" }], steps: [{ title: "뚫기", actions: [{ kind: "cut", target: "tin", tools: [], consumables: [] }] }] }, { housing: p.housing });
    expect(bare.findings.map((f) => f.message).join()).toContain("칼·송곳·드릴");
  });
});

describe("6. 지침이 새 순서를 말한다", () => {
  it("서버 지침·규칙·도구 설명·다음 할 일에 재질 먼저·부품만 보기·세 갈래·기성품·다시 확인이 있다", async () => {
    for (const word of ["몸의 느낌", "bodyFeel", "부품 배치만 먼저 보여 드려도 될까요?", "partsOnly", "set_housing_options", "record_ready_made", "지어내지 않고", "다시 확인 필요"]) expect(SERVER_INSTRUCTIONS, word).toContain(word);
    const s = await session("지침");
    const guideText = s.text(await s.ok("dalgeurak_guide", {}));
    for (const word of ["재질 먼저", "딱딱함(rigid) / 말랑함(soft) / 천·밴드(fabric) / 기성품에 넣기(ready_made) / 아직 모름(undecided)", "부품 배치만 먼저 보여 드려도 될까요?", "하우징은 부품 설계 후에 다시 정할게요", "기성품에 넣기 / 손으로 만들기(PP 시트·폼보드·천) / 3D 프린트·주형", "상품명·가격·치수를 지어내지 않는다", "housingStatus.required", "housingStatus.openings", "cut(가공)", "다시 확인 필요"]) expect(guideText, word).toContain(word);
    const desc = (name: string) => TOOLS.find((t) => t.name === name)!.description;
    expect(desc("set_product_form")).toContain("첫 질문은 몸의 느낌");
    expect(desc("set_product_form")).toContain("부품 배치만 먼저 보여 드려도 될까요?");
    expect(desc("set_housing_plan")).toContain("세 갈래 비교(set_housing_options)");
    expect(desc("set_housing_options")).toContain("비용(원), 시간, 필요한 도구");
    expect(desc("record_ready_made")).toContain("상품명·가격·치수를 지어내지 않는다");
    expect(JSON.stringify(TOOLS.find((t) => t.name === "set_product_form")!.inputSchema)).toContain("partsOnly");
    // 새 프로젝트의 다음 할 일
    const projectId = await start(s, "지침 상자");
    const fresh = (await s.ok("get_project", { projectId })).structuredContent!;
    expect(fresh.next).toContain("몸의 느낌 먼저");
    expect(fresh.next).toContain("partsOnly");
    // 형태가 없어도 회로는 저장되고, 부품만 저장하는 길을 알려 준다
    await s.ok("set_build_plan", { projectId, plan: planArgs });
    expect(s.text(await s.ok("submit_circuit", { projectId, ...circuitArgs() }))).toContain("partsOnly=true로 부품 배치만 저장해도 돼요");
    // 저장한 도구의 결과에도 하우징의 다음 할 일이 실린다
    const saved = await s.ok("set_product_form", { projectId, form: partsOnlyArgs() });
    expect(s.text(saved)).toContain("하우징은 아직 안 정했어요(임시: 부품만)");
    expect((saved.structuredContent!.housingTodo as J).state).toContain("임시 (부품만)");
  });
});
