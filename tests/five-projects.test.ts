import { AREAS, gateState } from "../apps/web/lib/analysis";
import { scopeMarkdown } from "../apps/web/lib/scope-markdown";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { NextRequest } from "next/server";
// mcp-tools를 먼저 불러야 tool-kit의 공용 함수가 채워진다.
import { callTool, SERVER_INSTRUCTIONS } from "../apps/web/lib/mcp-tools";
import { POST as workflowPost } from "../apps/web/app/api/projects/[id]/workflow/route";
import { POST as boardPost } from "../apps/web/app/api/projects/[id]/board/route";
import { POST as qaPost } from "../apps/web/app/api/projects/[id]/qa/route";
import { POST as releasePost } from "../apps/web/app/api/projects/[id]/release/route";
import { POST as revisionPost } from "../apps/web/app/api/projects/[id]/revision/route";
import { getProject } from "../apps/web/lib/local-project-store";
import { createUser } from "../apps/web/lib/users";
import { userSessionValue } from "../apps/web/lib/session";
import { vaultFor, withVault } from "../apps/web/lib/vault";
import { guideToKit } from "../apps/web/lib/bench/from-guide";
import { housingFiles, housingMarkdown, FAB_LABEL, fabIcon, SOFT_METHODS, checkHousing, generatedKinds } from "../apps/web/lib/housing";
import { moduleLineKRW } from "../apps/web/lib/plan-cost";
import { findCard } from "../apps/web/lib/parts/catalog";
import { checkPower, computePower } from "../apps/web/lib/power";
import { pendingSafety, requiredSafety } from "../apps/web/lib/safety";
const s5text = (r: { content?: Array<{ text: string }> }) => r.content?.[0]?.text ?? "";
import { provisionalReasons } from "../apps/web/lib/provisional";
import { RISK_DOMAINS } from "../apps/web/lib/scope";
import { INSTRUCTION_NOTE } from "../apps/web/lib/web-ai/prompt";
import { sectionFor } from "../apps/web/lib/bench/section";
import type { LocalProject } from "../apps/web/lib/project-types";

// 내일 실제로 설계할 다섯 가지 물건을, 꼼꼼한 AI가 하듯 진짜 도구로 처음부터 끝까지 기록해 본다.
//  1. 몸에 차는 동작 센서(재활 운동 피드백) — 말랑한 하우징, 같은 노드 여러 개
//  2. 필기구에 끼우는 필기 인식 장치 — 아주 작은 몸통, 작은 전지
//  3. 캐릭터 모양 열쇠고리 컴퓨터 — 리눅스 보드, 계정이 로그인된 AI 에이전트
//  4. 스스로 찍는 로봇 — 리눅스 컴퓨터 + 모터용 마이크로컨트롤러, 전원 두 갈래, 카메라
//  5. 이미 완성한 저울의 v2 — 완성 → v2 → v1 읽기 → 설계 변경 → 보정·측정 기록
// 서버가 거절하면 그 이유가 정당한 안전·검증 규칙인지 본다. 정당하면 입력을 고치고, 표현할 수 없는 설계였으면 서버를 고쳤다.

const SECRET = "test-secret-for-five-projects-0123456789ab";
let folder: string;
beforeAll(async () => {
  folder = await mkdtemp(path.join(tmpdir(), "forge-five-"));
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
  // 실제 서버(MCP 경로)처럼 사용자의 금고 안에서 도구를 부른다. 그래야 사람이 화면에서 승인한 뒤에도 같은 프로젝트를 읽는다
  const vault = vaultFor(token, user.id);
  const call = (tool: string, args: J) => withVault(vault, () => callTool(tool, args, context));
  const failures: string[] = [];
  const text = (r: Result) => r.content?.[0]?.text ?? "";
  /** 도구가 받아들여야 하는 호출. 거절되면 이유를 모아 둔다(한 번에 다 보려고) */
  const ok = async (tool: string, args: J): Promise<Result> => {
    const r = await call(tool, args);
    if (r.isError) failures.push(`${tool}: ${text(r).slice(0, 700)}`);
    return r;
  };
  /** 거절되어야 하는 호출(정당한 규칙). 이유 문장을 돌려준다 */
  const rejected = async (tool: string, args: J): Promise<string> => {
    const r = await call(tool, args);
    expect(r.isError, `${tool}은 거절되어야 해요: ${text(r).slice(0, 300)}`).toBe(true);
    return text(r);
  };
  const cookie = "dalgeurak_session=" + userSessionValue(token);
  const headers = { "content-type": "application/json", origin: "http://localhost:3000", cookie };
  const person = async (route: typeof workflowPost, kind: string, id: string, body: unknown) => {
    const res = await route(new NextRequest(`http://localhost:3000/api/projects/${id}/${kind}`, { method: "POST", headers, body: JSON.stringify(body) }), { params: Promise.resolve({ id }) });
    return { status: res.status, body: await res.json() as J };
  };
  const read = (id: string) => withVault(vault, () => getProject(id));
  return { context, ok, rejected, failures, text, person, read };
}

// ── 입력을 짧게 쓰기 위한 틀 ──────────────────────────────────────────────
const opt = (name: string, costKRW: number | null, difficulty: number, good: string, tradeoff: string) => ({ name, costKRW, difficulty, good, tradeoff });
const block = (key: string, need: string, options: ReturnType<typeof opt>[], why: string, recommended = 0) => ({ key, need, options, recommended, why });
const mod = (fn: string, part: string, estPriceKRW: number | null, connection: string, why: string, extra: J = {}) => ({ function: fn, part, why, connection, whereToBuy: "국내 전자부품 쇼핑몰", searchKeyword: part.slice(0, 40), estPriceKRW, difficulty: "보통", ...extra });
const line = (item: string, kind: string, amountKRW: number | null, why: string, swap?: { to: string; saveKRW: number; lose: string }) => ({ item, kind, amountKRW, why, required: !swap, ...(swap ? { swap } : {}) });
const comp = (ref: string, type: string, valueOrModel: string, connection: string, reason: string, catalogId?: string) => ({ ref, type, valueOrModel, reason, connection, ...(catalogId ? { catalogId } : {}) });
const net = (name: string, kind: "power" | "ground" | "signal", ...members: string[]) => ({ name, kind, members });
const review = (hwFinding: string) => ({ summary: "첫 설계예요. 실물로 확인한 값은 아직 없어요.", hwVerdict: "unknown", hwFinding, measurement: "전원을 넣고 멀티미터 DC 20V로 보드의 3V3와 GND 사이를 재면 3.2~3.4V가 나와야 해요.", swVerdict: "unknown", swFinding: "만들어진 코드는 뼈대예요. 실제 동작 코드는 따로 써야 해요.", firmwareRun: "뼈대 코드를 올리고 시리얼 창에 줄이 찍히는지 봐요." });
const stage = (title: string, goal: string, doneWhen: string, parts: string[]) => ({ title, goal, learn: goal, practice: "예제 코드로 한 번 돌려 보기", doneWhen, parts });
const region = (id: string, name: string, shapeRefs: number[], method: string, material: { name: string; thicknessMm: number | null }, join: Array<{ to: string; method: string; detail: string }>, process: string[], extra: J = {}) => ({ id, name, role: `${name} 역할`, shapeRefs, method, why: "이 물건의 쓰임과 가진 도구에 맞아요.", material, join, toleranceMm: null, outputs: [], process, costKRW: null, timeHours: null, ...extra });
const env = (over: J = {}) => ({ indoorOutdoor: "indoor", water: "none", heatSources: [], skinContact: false, childUse: false, ...over });
const profileArgs = (projectId: string, coreBehavior: string, extra: J = {}) => ({ projectId, coreBehavior, tools: ["납땜 도구", "멀티미터", "니퍼"], toolsConfirmed: true, firmwareExperience: "guided", solderingSkill: "tried", printerAccess: "makerspace", ...extra });
const idea = (projectName: string, oneLiner: string, text: string) => ({ idea: text, plan: { projectName, oneLiner, reply: "어떤 물건인지 먼저 자리를 잡아 볼게요.", slotUpdates: [], tasks: [] } });

/** 안전 검토: 서버가 요구한 필수 항목을 같은 id로 모두 답한다(모르는 것은 unknown 그대로) */
async function answerSafety(s: Awaited<ReturnType<typeof session>>, projectId: string, extra: Array<{ id: string; topic: string; text: string; status: string }> = []) {
  const project = await s.ok("get_project", { projectId });
  const required = (project.structuredContent?.safetyRequired ?? []) as Array<{ id: string; topic: string; text: string }>;
  const saved = await s.ok("set_safety_review", { projectId, items: [...required.map((r) => ({ id: r.id, topic: r.topic, text: r.text, status: "unknown" })), ...extra] });
  return { required, saved };
}

/** 사람의 승인 세 번: 회로 → 3D → 대장간 입장 */
async function approve(s: Awaited<ReturnType<typeof session>>, projectId: string): Promise<LocalProject> {
  let last: J = {};
  // 전지를 쓰는데 스위치가 회로에 없으면 사람이 끄는 법을 고르기 전에는 회로가 확정되지 않는다 (lib/power-switch.ts)
  if ((await s.ok("get_project", { projectId })).structuredContent?.powerOff?.state === "ask") {
    expect((await s.person(workflowPost, "workflow", projectId, { action: "approve_circuit" })).body.code).toBe("power_undecided");
    expect((await s.person(boardPost, "board", projectId, { action: "answer", cardId: "power-switch", choice: "sleep" })).body.error).toBeUndefined();
  }
  for (const action of ["approve_circuit", "approve_mockup", "enter_workshop"]) {
    // 대장간 문 앞: 사람이 안전 목록을 읽고 확인한다(필수 항목은 AI가 답했어도 사람의 확인이 있어야 열린다)
    const pending = action === "enter_workshop" && last.project ? pendingSafety(last.project as LocalProject) : [];
    if (pending.length) {
      const blocked = (await s.person(workflowPost, "workflow", projectId, { action })).body;
      expect(blocked.error).toContain("안전 확인");
      expect((await s.person(workflowPost, "workflow", projectId, { action: "safety_confirm", itemIds: pending.map((i) => i.id) })).body.error).toBeUndefined();
    }
    last = (await s.person(workflowPost, "workflow", projectId, { action })).body; expect(last.error, `${action}: ${last.error}`).toBeUndefined();
  }
  return last.project as LocalProject;
}

// ── 아이디어 분석: 전체를 100으로 놓은 영역별 비율, 항목과 불꽃, 대장 총평 ─────────────
const item = (name: string, desc: string, flames: number, kind: string, whyHard?: string, easierIf?: string) => ({ name, desc, flames, kind, ...(whyHard ? { whyHard } : {}), ...(easierIf ? { easierIf } : {}) });
const ANALYSES = {
  wearable: {
    areas: [
      { area: "ee", percent: 25, items: [
        item("센서 노드 회로", "노드마다 보드와 자이로 센서, 전지를 이어요", 3, "circuit", "같은 노드를 여러 개 만들어 납땜이 많아요", "센서가 이미 올라간 보드를 쓰면 배선이 줄어요"),
        item("노드 전원과 충전", "작은 리튬 전지와 보호형 충전 모듈을 달아요", 3, "power") ] },
      { area: "me", percent: 20, items: [
        item("말랑한 노드 주머니와 밴드", "몸에 차도 아프지 않은 주머니와 벨크로 밴드를 만들어요", 3, "structure", "말랑한 재료는 출력이 까다로워요", "딱딱한 작은 케이스에 밴드만 달면 쉬워져요") ] },
      { area: "sw", percent: 45, items: [
        item("노드 펌웨어", "센서를 읽어 같은 박자로 무선으로 보내요", 4, "firmware", "노드 여러 개의 시간을 맞춰야 해요", "공개된 전신 트래커 펌웨어를 가져오면 쉬워져요"),
        item("자세 계산", "노드 값을 모아 팔다리의 각도로 바꿔요", 5, "algorithm", "자이로 값이 시간이 지나면 틀어져요", "방향을 스스로 계산해 주는 9축 센서를 쓰면 쉬워져요"),
        item("자세 화면", "컴퓨터 웹 화면에 자세를 그려요", 3, "app"),
        item("값 받는 프로그램", "컴퓨터에서 노드들의 값을 받아 모아요", 3, "server") ] },
      { area: "id", percent: 10, items: [ item("차는 자리와 착용감", "어디에 어떻게 차는지와 벗기 쉬운지를 정해요", 2, "experience") ] }
    ],
    chief: { flames: 4, comment: "노드 하나는 어렵지 않은데, 여러 개를 같은 박자로 맞추고 자세로 바꾸는 소프트웨어가 가장 큰 덩어리예요. 노드 하나부터 값이 나오게 한 뒤 수를 늘려 가요.",
      easierIf: ["공개된 전신 트래커의 펌웨어와 받는 프로그램을 출발점으로 삼으면 소프트웨어가 크게 줄어요", "방향을 스스로 계산하는 9축 센서를 쓰면 자세 계산이 쉬워져요", "처음에는 노드 2개로 한 관절만 읽어 보면 빨리 확인돼요"] }
  },
  pen: {
    areas: [
      { area: "ee", percent: 25, items: [
        item("움직임 센서 회로", "광학 움직임 센서와 누름 스위치를 작은 보드에 이어요", 4, "circuit", "펜에 달 만큼 작게 배선해야 해요", "센서가 올라간 모듈을 쓰면 쉬워져요"),
        item("작은 전지 전원", "아주 작은 리튬 전지로 한 시간쯤 돌려요", 3, "power") ] },
      { area: "me", percent: 20, items: [
        item("펜에 끼우는 몸통", "펜 굵기가 달라도 단단히 물리는 몸통을 만들어요", 4, "structure", "센서가 종이를 보는 높이와 각도가 맞아야 해요", "한 가지 펜에만 맞추면 쉬워져요") ] },
      { area: "sw", percent: 45, items: [
        item("센서 읽기 펌웨어", "움직임과 눌림을 읽어 블루투스로 보내요", 3, "firmware"),
        item("획 복원", "센서 값을 펜 끝이 지나간 길로 바꿔요", 5, "algorithm", "센서가 펜 끝에서 떨어져 있어 기울기에 따라 어긋나요", "펜을 세워 쓰는 조건으로 좁히거나 기울기 센서를 더하면 쉬워져요"),
        item("웹 화면", "웹 블루투스로 받아 획을 그려요", 3, "app") ] },
      { area: "id", percent: 10, items: [ item("쥐는 느낌", "달아도 글씨 쓰기가 불편하지 않게 무게와 자리를 정해요", 3, "experience") ] }
    ],
    chief: { flames: 5, comment: "작은 몸통 안에서 펜 끝의 길을 정확히 읽는 일이 가장 어려워요. 그래도 길은 있어요. 먼저 큰 시험판으로 획이 그려지는 것부터 확인하고 작게 줄여 가요.",
      easierIf: ["처음에는 펜에 달지 않고 손바닥만 한 시험판으로 획 복원부터 확인하면 쉬워져요", "펜을 세워서 쓰는 조건으로 좁히면 어긋남이 줄어요", "공개된 마우스 센서 예제 코드를 가져오면 센서 읽기가 바로 돼요"] }
  },
  keyring: {
    areas: [
      { area: "ee", percent: 25, items: [
        item("전지와 5V 전원", "리튬 전지를 5V로 올리고 충전하는 보드를 달아요", 4, "power", "작은 컴퓨터는 전류를 많이 써요", "보조배터리에 선으로 이으면 가장 쉬워져요"),
        item("화면과 부저 연결", "작은 화면과 부저를 컴퓨터의 핀에 이어요", 2, "circuit") ] },
      { area: "me", percent: 20, items: [
        item("캐릭터 껍데기", "둥근 캐릭터 모양 안에 부품을 넣어요", 4, "structure", "둥근 모양은 속을 비우고 고정 자리를 만드는 일이 따로 필요해요", "네모난 속 상자에 캐릭터 얼굴판만 붙이면 쉬워져요") ] },
      { area: "sw", percent: 40, items: [
        item("리눅스 설정", "작은 컴퓨터에 리눅스를 깔고 원격 접속을 열어요", 3, "server"),
        item("코딩 에이전트 실행", "코딩 에이전트 CLI를 깔고 권한 범위를 정해요", 3, "app", "계정 열쇠를 안전하게 넣어야 해요", "권한이 좁은 열쇠를 따로 만들어 넣으면 쉬워져요"),
        item("알림 화면 프로그램", "알림을 얼굴 화면과 소리로 알려요", 3, "app") ] },
      { area: "id", percent: 15, items: [ item("캐릭터 얼굴과 들고 다니기", "얼굴 화면 자리와 열쇠고리 고리를 정해요", 3, "form") ] }
    ],
    chief: { flames: 4, comment: "부품 수는 적지만 작은 몸 안에 전원과 컴퓨터를 넣는 일, 그리고 계정이 든 기기를 안전하게 다루는 일이 큰 덩어리예요. 책상 위에서 먼저 돌려 보고 껍데기에 넣어요.",
      easierIf: ["처음에는 보조배터리에 선으로 이어 전원 고민을 미루면 쉬워져요", "화면이 붙은 확장 보드를 쓰면 배선이 없어져요", "껍데기는 네모난 속 상자부터 만들면 치수가 쉬워요"] }
  },
  robot: {
    areas: [
      { area: "ee", percent: 25, items: [
        item("전원 두 갈래", "모터용과 컴퓨터용 전원을 나눠 줘요", 4, "power", "모터가 돌 때 컴퓨터가 꺼지지 않아야 해요", "컴퓨터는 보조배터리, 모터는 따로 주면 쉬워져요"),
        item("모터 드라이버와 배선", "바퀴 모터 두 개를 드라이버로 돌려요", 3, "circuit") ] },
      { area: "me", percent: 15, items: [
        item("2층 몸체", "아크릴 판 2층에 부품을 싣고 머리를 달아요", 3, "structure") ] },
      { area: "sw", percent: 50, items: [
        item("모터 보드 펌웨어", "컴퓨터의 명령을 받아 바퀴를 돌려요", 3, "firmware"),
        item("로컬 언어 모델 돌리기", "몸 안의 컴퓨터에서 작은 언어 모델을 돌려요", 5, "algorithm", "작은 컴퓨터에서는 작은 모델만 느리게 돌아요", "처음에는 같은 공유기의 PC에서 돌리면 쉬워져요"),
        item("기억 구조", "본 것과 한 일을 저장하고 다시 꺼내요", 4, "algorithm", undefined, "공개된 기억 저장 코드를 가져오면 쉬워져요"),
        item("촬영과 영상 저장", "카메라로 세로 영상을 찍고 저장해요", 3, "app") ] },
      { area: "id", percent: 10, items: [ item("찍는 중 표시와 얼굴", "찍는 동안 켜지는 표시등과 로봇의 인상을 정해요", 2, "experience") ] }
    ],
    chief: { flames: 5, comment: "바퀴로 다니는 몸은 흔한 구성이라 따라갈 자료가 많아요. 큰 덩어리는 몸 안에서 도는 AI와 기억이에요. 몸과 두뇌를 따로 만들어 나중에 합쳐요.",
      easierIf: ["두뇌를 처음에는 같은 공유기의 PC에서 돌리면 몸부터 빨리 움직여요", "공개된 로봇 바닥판 설계를 가져오면 몸체가 쉬워져요", "컴퓨터와 모터의 전원을 따로 주면 전원 문제가 줄어요"] }
  }
};

/** 분석이 저장된 뒤: 사람이 누르기 전에는 영역별 설계가 거절되고, 누르면 항목이 영역별 방의 작업 카드로 나뉜다 */
async function reviewAndStart(s: Awaited<ReturnType<typeof session>>, projectId: string): Promise<LocalProject> {
  const before = (await s.read(projectId))!;
  const analysis = before.scope!.analysis!;
  expect(analysis.areas.map((a) => a.area)).toEqual(["ee", "me", "sw", "id"]);
  expect(analysis.areas.reduce((sum, a) => sum + a.percent, 0)).toBe(100);
  expect(analysis.chief.easierIf.length).toBeGreaterThan(0);
  expect(gateState(before)).toBe("need_person");
  // 화면에 보이는 글(내려받기와 같은 내용): 총평, 비율, 항목. "추정"이라는 말은 없다
  const shown = scopeMarkdown(before);
  expect(shown).toContain(`대장 달그락의 총평 · 난이도 5 중 ${analysis.chief.flames}`);
  for (const a of analysis.areas) expect(shown).toContain(`${AREAS[a.area].short} ${AREAS[a.area].label}: ${a.percent}%`);
  expect(shown.slice(0, shown.indexOf("## 이건"))).not.toMatch(/추정|어림/);
  // 사람이 누르기 전: 영역별 설계 도구는 거절된다
  for (const tool of ["set_product_form", "set_build_plan", "submit_circuit"]) expect(await s.rejected(tool, { projectId })).toContain("아이디어 정리를 보고 설계 받기를 눌러 주세요");
  const pressed = await s.person(workflowPost, "workflow", projectId, { action: "build_start" });
  expect(pressed.status, String(pressed.body.error)).toBe(200);
  const after = pressed.body.project as LocalProject;
  expect(after.buildStart?.startedAt).toBeTruthy();
  expect(after.buildStart?.by).toBe("person");
  for (const a of analysis.areas) for (const it of a.items) {
    const card = after.board!.cards.find((c) => c.title === it.name);
    expect(card?.owner, `${it.name} 카드가 ${AREAS[a.area].room} 방에 있어야 해요`).toBe(AREAS[a.area].room);
    expect(after.workflow!.activeAgents).toContain(AREAS[a.area].room);
  }
  return after;
}

describe("내일 설계할 다섯 가지", () => {
  it("1. 몸에 차는 동작 센서: 말랑한 하우징·같은 노드 여러 개·몸에 닿는 것의 위험 영역", async () => {
    const s = await session("웨어러블");
    const created = await s.ok("create_project", idea("동작 센서 밴드", "팔다리에 차는 센서 여러 개로 자세를 읽어 운동 자세를 알려 줘요.", "재활 운동을 할 때 팔다리와 몸통에 작은 센서를 차고, 움직임을 컴퓨터가 읽어서 자세가 맞는지 알려 주는 장치를 만들고 싶어요. 딱딱한 플라스틱 말고 PP나 말랑한 재질로 몸에 차게 하고 싶어요. 발바닥 압력도 재고 싶어요."));
    const projectId = created.structuredContent!.id as string;

    // 급 안내: 몸에 붙이는 것·건강 관련 위험 영역이 있어야 한다(막지 않고, 정직하게)
    expect(Object.keys(RISK_DOMAINS)).toEqual(expect.arrayContaining(["wearable"]));
    const scope = await s.ok("set_project_scope", { projectId, scope: {
      analysis: ANALYSES.wearable,
      motion: "none", brain: "external", label: "몸에 차는 센서 묶음", why: "움직이는 부품은 없고, 센서 노드들이 값을 무선으로 보내면 자세 계산은 컴퓨터가 해요.",
      examples: ["오픈소스 전신 트래커", "스마트 밴드"], estimate: { minKRW: 120000, maxKRW: 300000, weeks: "4~8주", difficulty: 4, basis: "assumed" },
      risks: ["자이로 값은 시간이 지나면 조금씩 틀어져요", "땀이 들어가면 고장 날 수 있어요"], domains: ["lithium", "wearable"],
      nextTier: { needs: ["틀린 자세일 때 떨리는 진동 모터", "모터용 전원 분리"], addedKRW: 20000 },
      blocks: [
        block("sense", "팔다리의 기울기와 회전을 읽고, 발바닥 압력을 잰다", [opt("MPU-6050 모듈", 3000, 2, "싸고 자료가 많아요", "방향이 천천히 틀어져요"), opt("9축 융합 센서 모듈(값 미검증)", 25000, 3, "방향이 덜 틀어져요", "비싸고 부품 카드가 없어요")], "첫 시제품은 싼 것으로 흐름부터 확인해요"),
        block("brain", "노드마다 값을 읽어 보낸다. 자세 계산은 컴퓨터가 한다", [opt("XIAO ESP32S3 (노드마다 1개)", 12000, 3, "작고 무선이 들어 있어요", "노드 수만큼 사야 해요")], "작아서 몸에 차기 좋아요"),
        block("connect", "노드 여러 개가 선 없이 컴퓨터로 값을 보낸다", [opt("와이파이로 컴퓨터에 직접", 0, 3, "공유기만 있으면 돼요", "전지를 더 써요"), opt("블루투스", 0, 4, "전지를 덜 써요", "여러 개를 동시에 잇기 까다로워요")], "참고한 오픈소스 트래커가 쓰는 방식이에요"),
        block("power", "노드마다 몇 시간씩 간다", [opt("작은 리튬폴리머 전지 + 보호형 충전 모듈", 8000, 3, "가볍고 다시 충전해요", "리튬 전지 주의가 필요해요")], "몸에 차려면 가벼워야 해요"),
        block("body", "몸에 차도 아프지 않고 땀에 버틴다", [opt("말랑한 TPU 3D 프린트 주머니 + 벨크로 밴드", 6000, 3, "말랑하고 모양을 맞출 수 있어요", "말랑한 재료는 출력이 까다로워요"), opt("실리콘 주형", 15000, 4, "피부에 부드러워요", "틀을 먼저 만들어야 해요"), opt("두꺼운 PP 판을 잘라 굽힘", 4000, 3, "싸고 땀에 강해요", "모서리를 다듬어야 해요")], "프린터를 빌릴 수 있고, 모양을 여러 번 고치기 쉬워요"),
        block("show", "자세를 화면으로 보여 준다", [opt("컴퓨터 화면의 웹 페이지", 0, 3, "화면을 따로 안 사요", "컴퓨터가 켜져 있어야 해요")], "두뇌가 컴퓨터에 있어요")
      ] } });
    await reviewAndStart(s, projectId);
    const checkAt = (scope.structuredContent?.scope?.checkAt ?? []) as Array<{ domain: string; where: string[] }>;
    expect(checkAt.find((c) => c.domain === "wearable")?.where.join(" ")).toMatch(/식품의약품안전처/);
    expect((scope.structuredContent?.safetyRequired as Array<{ id: string }>).map((i) => i.id)).toEqual(expect.arrayContaining(["wear-claim", "wear-skin", "wear-strap", "wear-battery"]));

    await s.ok("record_reference", { projectId, url: "https://docs.slimevr.dev/", title: "오픈소스 전신 트래커 문서", kind: "project", mode: "modify", changes: "재활 운동 피드백용으로 화면을 바꾸고, 발바닥 압력 센서를 더해요.", license: null, author: null, parts: [], connections: [], summary: "", readStatus: "not_read" });
    await s.ok("set_maker_profile", profileArgs(projectId, "센서 노드를 팔다리에 차면 기울기와 회전을 컴퓨터로 보내고, 컴퓨터가 자세를 그려서 운동 자세가 맞는지 알려 준다", { budgetKRW: 200000 }));
    await s.ok("set_product_form", { projectId, form: {
      summary: "성냥갑보다 조금 큰 말랑한 주머니에 보드와 전지가 들어가고, 넓은 벨크로 밴드로 팔다리에 감아요. 같은 노드를 여섯 개 만들어요.",
      answers: [{ question: "어디에 쓰나요?", answer: "팔, 다리, 허리에 벨크로 밴드로 감아요." }, { question: "재질은요?", answer: "딱딱하지 않은 말랑한 재질이에요." }],
      shape: [{ name: "센서 주머니", primitive: "box", size: [52, 40, 20], position: [0, 0, 2] }, { name: "밴드", primitive: "box", size: [300, 38, 2], position: [0, 0, 0] }],
      features: [{ name: "충전 구멍", kind: "port", facing: "front", position: [0, 20, 12], size: [12, 6] }],
      internals: [
        { ref: "U1", label: "XIAO ESP32S3", size: [21, 17.8, 5], position: [-10, 6, 5], sizeBasis: "assumed" },
        { ref: "IMU1", label: "MPU-6050 모듈", size: [21, 16, 3], position: [14, 6, 5], sizeBasis: "assumed" },
        { ref: "BAT1", label: "리튬폴리머 전지", size: [30, 20, 6], position: [0, -8, 11], sizeBasis: "assumed" }
      ],
      material: "말랑한 TPU 주머니와 벨크로 밴드" } });

    const plan = await s.ok("set_build_plan", { projectId, plan: {
      track: "both", summary: "노드마다 작은 보드가 센서 값을 읽어 와이파이로 컴퓨터에 보내요. 컴퓨터의 프로그램이 여섯 노드의 값을 모아 자세를 그려요. 노드끼리는 선이 없어요.",
      board: { choice: "esp32", model: "Seeed Studio XIAO ESP32S3 Sense", catalogId: "xiao-esp32s3-sense", why: "와이파이가 필요하고 몸에 찰 만큼 작아요.", alternatives: "참고한 오픈소스 트래커는 다른 보드와 센서도 지원해요. 값은 원문에서 확인해야 해요." },
      connection: { method: "solder", why: "몸에 차고 움직이니 점퍼선은 빠져요. 짧은 선으로 납땜해요." },
      io: { inputs: ["기울기·회전", "발바닥 압력"], outputs: ["와이파이로 값 보내기"], wireless: "wifi" },
      units: [{ name: "센서 노드", count: 6, role: "팔·다리·허리에 하나씩. 모두 같은 회로예요.", link: "와이파이로 컴퓨터에 직접 (선 없음)" }, { name: "컴퓨터", count: 1, role: "값을 모아 자세를 계산하고 화면에 그려요. 이미 가진 것을 써요.", link: "공유기" }],
      preBuyChecks: [{ item: "보드 뒷면의 전지 패드와 충전 기능", status: "unknown", source: "" }, { item: "센서 모듈의 동작 전압", status: "unknown", source: "" }],
      modules: [
        mod("두뇌·무선", "Seeed Studio XIAO ESP32S3 Sense", 12000, "납땜", "노드마다 하나", { qty: 6 }),
        mod("기울기·회전", "MPU-6050 모듈", 3000, "납땜 (I2C 4선)", "노드마다 하나", { qty: 6 }),
        mod("발바닥 압력", "FSR 402 압력 센서", 9000, "납땜 (저항과 분압)", "발 노드 둘에만", { qty: 2 }),
        mod("전지", "리튬폴리머 1셀 전지", 5000, "충전 모듈에 납땜", "노드마다 하나", { qty: 6 }),
        mod("충전", "TP4056 보호형 충전 모듈", 1500, "납땜", "노드마다 하나", { qty: 6 }),
        mod("5V 만들기", "MT3608 승압 모듈", 1500, "납땜", "전지 전압을 보드의 5V로", { qty: 6 })
      ],
      structure: [{ name: "센서 노드", role: "기울기·회전·압력을 읽어 보내요", connectsTo: "컴퓨터 (와이파이, 선 없음)" }, { name: "컴퓨터 프로그램", role: "자세를 계산해 그려요", connectsTo: "화면" }],
      stages: [stage("1. 노드 하나", "센서 값이 시리얼에 찍혀요", "기울이면 숫자가 바뀐다", ["XIAO ESP32S3", "MPU-6050"]), stage("2. 무선으로 보내기", "컴퓨터에서 값이 보여요", "선 없이 값이 온다", ["전지"]), stage("3. 여섯 개로 늘리기", "온몸 자세가 그려져요", "화면의 사람이 따라 움직인다", ["노드 5개 더"])],
      prerequisites: [{ skill: "가는 선 납땜", why: "노드마다 선을 열 가닥쯤 붙여요", practice: "핀 헤더 납땜 연습", timeEstimate: "1시간" }],
      cost: { options: ["먼저 노드 2개만 만들면 약 50,000원으로 흐름을 확인할 수 있어요."], marginNote: "", priceBand: "lowest", receipt: [
        line("XIAO ESP32S3 ×6", "part", 72000, "노드마다 두뇌와 무선이 있어야 해요"), line("MPU-6050 ×6", "part", 18000, "노드마다 센서가 있어야 해요"),
        line("FSR 402 ×2", "part", 18000, "발바닥 압력을 재요", { to: "압력 센서 없이 시작", saveKRW: 18000, lose: "발에 실린 무게를 못 봐요" }),
        line("전지 ×6", "part", 30000, "선 없이 차려면 전지가 있어야 해요"), line("충전 모듈 ×6", "part", 9000, "리튬 전지는 보호형 충전 모듈로만 충전해요"), line("승압 모듈 ×6", "part", 9000, "전지 전압을 보드가 쓰는 5V로 올려요"),
        line("TPU 필라멘트·벨크로", "other", null, "말랑한 주머니와 밴드 재료예요")
      ] },
      fabrication: { needs3DPrint: true, plan: "말랑한 TPU로 주머니를 뽑고 벨크로 밴드를 꿰매요." },
      risks: ["이 장치는 운동 자세를 참고로 보여 줄 뿐이에요. 진단하거나 치료하지 않아요.", "노드 여섯 개를 한꺼번에 맞추는 일이 가장 오래 걸려요."] } });
    // 수량이 합계에 들어간다: 12000×6 + 3000×6 + 9000×2 + 5000×6 + 1500×6 + 1500×6 = 156,000원
    expect(plan.structuredContent?.buildPlan?.cost?.totalKRW).toBe(156000);
    expect(plan.structuredContent?.buildPlan?.units?.[0]).toMatchObject({ name: "센서 노드", count: 6 });

    const circuit = await s.ok("submit_circuit", { projectId, blueprint: {
      title: "센서 노드 1개 (여섯 개가 모두 같아요)", board: "Seeed Studio XIAO ESP32S3 Sense", supplyVoltage: 5, sensor: "MPU-6050 + FSR 402", actuator: "없음", camera: "없음",
      enclosure: { widthMm: 52, depthMm: 40, heightMm: 20, wallMm: 2 }, behavior: "1초에 50번 기울기와 회전을 읽고 발바닥 압력을 더해 와이파이로 컴퓨터에 보내요.",
      pinAssignments: [{ symbol: "FSR", pin: 0, role: "analog_input" }], loopSteps: ["센서 읽기", "압력 읽기", "와이파이로 보내기"],
      assumptions: ["핀 번호와 전지 연결은 보드 공식 문서로 다시 확인해야 해요", "MPU-6050 모듈이 3.3V로 도는지는 모듈마다 달라요"], humanChecks: ["승압 모듈 출력이 5V로 맞춰졌는지 보드를 잇기 전에 재기"],
      components: [
        comp("U1", "board", "Seeed Studio XIAO ESP32S3 Sense", "solder", "두뇌·무선", "xiao-esp32s3-sense"), comp("IMU1", "sensor", "MPU-6050 모듈 (GY-521)", "solder", "기울기·회전", "mpu6050-gy521"),
        comp("FSR1", "sensor", "FSR 402 압력 센서", "solder", "발바닥 압력", "fsr-402"), comp("R1", "resistor", "10kΩ", "solder", "압력 센서와 분압", "resistor"),
        comp("BAT1", "power", "리튬폴리머 1셀 전지 (보호회로 있는 것)", "solder", "전원", "lipo-1s-jstph"), comp("CHG1", "power", "TP4056 보호형 충전 모듈", "solder", "충전과 보호", "tp4056-protected"),
        comp("BST1", "power", "MT3608 승압 모듈", "solder", "5V 만들기", "mt3608-boost"), comp("SW1", "input", "슬라이드 스위치", "solder", "전원 끄고 켜기", "slide-switch-spdt")
      ],
      nets: [
        net("BAT+", "power", "BAT1.+", "CHG1.B+"), net("SW_IN", "power", "CHG1.OUT+", "SW1.COM"), net("SW_OUT", "power", "SW1.1", "BST1.VIN+"), net("5V", "power", "BST1.VOUT+", "U1.5V"),
        net("3V3", "power", "U1.3V3", "IMU1.VCC", "FSR1.1"), net("GND", "ground", "BAT1.-", "CHG1.B-", "CHG1.OUT-", "BST1.VIN-", "BST1.VOUT-", "U1.GND", "IMU1.GND", "R1.2"),
        net("SDA", "signal", "U1.D4", "IMU1.SDA"), net("SCL", "signal", "U1.D5", "IMU1.SCL"), net("FSR_OUT", "signal", "U1.D0", "FSR1.2", "R1.1")
      ] }, review: review("전지 → 충전 모듈 → 스위치 → 승압 → 보드 순서예요. 승압 모듈의 출력을 먼저 5V로 맞추지 않으면 보드가 상할 수 있어요.") });
    expect(circuit.structuredContent?.blockedChecks).toEqual([]);

    // 말랑한 하우징은 이름이 따로 있는 방식으로 받는다
    const housing = await s.ok("set_housing_plan", { projectId, plan: {
      summary: "말랑한 TPU 주머니에 보드와 전지를 넣고, 벨크로 밴드를 꿰매 팔다리에 감아요.",
      regions: [
        region("pod", "센서 주머니", [0], "print_flex", { name: "TPU 95A", thicknessMm: 2 }, [{ to: "strap", method: "sew", detail: "주머니 양옆 날개의 구멍으로 밴드에 꿰매요" }], ["바닥을 아래로 두고 출력, 서포트 없음", "천천히(느린 속도로) 출력"], { toleranceMm: 0.4, access: { purpose: "charging", how: "앞쪽 구멍으로 충전 선을 꽂아요" } }),
        region("strap", "밴드", [1], "fabric_sew", { name: "신축 밴드 38mm", thicknessMm: 2 }, [{ to: "pod", method: "velcro", detail: "끝에 벨크로 5cm를 꿰매 길이를 조절해요" }], ["팔 둘레보다 10cm 길게 자르기", "끝에 벨크로 꿰매기"])
      ], environment: env({ water: "splash", skinContact: true }), assemblyOrder: ["pod", "strap"] } });
    const saved = (await s.read(projectId))!;
    expect(saved.housing!.regions[0].method).toBe("print_flex");
    expect(saved.housing!.risks.join(" ")).toMatch(/땀|피부/);
    // 말랑한 부위는 딱딱한 껍데기 STL인 척하지 않는다: 파일은 나오되 "모양 참고용"이라고 적힌다
    const podOutputs = saved.housing!.regions[0].outputs;
    expect(podOutputs.find((o) => o.kind === "stl")?.note).toMatch(/말랑|TPU|확인/);
    expect(housingFiles(saved).some((f) => f.regionId === "pod" && f.kind === "stl")).toBe(true);
    expect(housingMarkdown(saved)).toContain(FAB_LABEL.print_flex);
    void housing;

    // 전지 용량을 모르면 모른다고 남는다(시간을 지어내지 않는다)
    const power = await s.ok("set_power_budget", { projectId, budget: { source: { kind: "battery", part: "리튬폴리머 1셀", capacityMah: null, voltage: 3.7, maxCurrentMa: null }, modes: [{ name: "보내는 중", dutyPct: 100, loads: [{ ref: "U1", currentMa: 120, basis: "assumed" }, { ref: "IMU1", currentMa: 3.9, basis: "card_typical" }] }], regulatorEfficiency: 0.85, derating: 0.8 } });
    expect(power.structuredContent?.power?.result).toMatchObject({ hours: null, estimated: true });

    const safety = await answerSafety(s, projectId, [{ id: "sweat", topic: "땀", text: "땀이 주머니 안으로 들어가지 않는지 30분 운동 뒤 열어 봐요", status: "unknown" }]);
    expect(safety.required.map((r) => r.id)).toEqual(expect.arrayContaining(["bat-protect", "skin-temp", "wear-claim", "wear-strap"]));

    await s.ok("set_test_plan", { projectId, cases: [
      { id: "t1-imu", stage: 1, title: "기울이면 숫자가 바뀐다", setup: "노드를 USB로 컴퓨터에 꽂고 시리얼 창을 열어요", do: "노드를 천천히 기울여요", expect: { observe: "기울기 숫자가 따라 바뀐다" } },
      { id: "t2-web", stage: 2, title: "선 없이 화면에 보인다", setup: "노드를 전지로 켜고, 컴퓨터에서 자세 화면(웹 페이지)을 열어요", do: "노드를 찬 팔을 들어요", expect: { observe: "화면 속 팔이 1초 안에 따라 올라간다" } },
      { id: "t3-wear", stage: 3, title: "30분 차도 아프지 않다", setup: "밴드를 손가락 하나 들어갈 만큼만 조여요", do: "30분 동안 차고 움직여요", expect: { observe: "자국·가려움·뜨거움이 없다" } }
    ] });

    const guide = await s.ok("set_assembly_guide", { projectId, guide: {
      stage: "센서 노드 1개 조립 (같은 것을 여섯 번 해요)", base: { name: "TPU 주머니 바닥 (52×40mm)", kind: "board", width: 52, height: 40 },
      parts: [
        { ref: "U1", label: "XIAO ESP32S3", x: 4, y: 4, width: 21, height: 17.8, catalogId: "xiao-esp32s3-sense" },
        { ref: "IMU1", label: "MPU-6050", x: 28, y: 4, width: 21, height: 16, catalogId: "mpu6050-gy521" }
      ],
      steps: [
        { title: "센서를 보드에 납땜", action: "센서의 **VCC → 3V3**, **GND → GND**, **SDA → D4**, **SCL → D5**를 짧은 선으로 납땜해요.", place: ["U1", "IMU1"], wires: [{ from: "U1.3V3", to: "IMU1.VCC", color: "#d64545" }, { from: "U1.GND", to: "IMU1.GND", color: "#333333" }, { from: "U1.D4", to: "IMU1.SDA", color: "#2e7fd6" }, { from: "U1.D5", to: "IMU1.SCL", color: "#e0a800" }], check: "선 네 가닥이 서로 닿지 않는다", cards: [{ symptom: "센서를 못 찾는다고 나온다", check: "SDA와 SCL이 바뀌지 않았는지 눈으로 봐요", expected: "SDA는 D4, SCL은 D5", ifNot: "두 선을 바꿔 다시 납땜해요." }], actions: [{ kind: "solder", target: "IMU1", tools: ["인두"], consumables: ["실납", "가는 전선"] }] },
        { title: "주머니에 넣고 밴드에 꿰매기", action: "보드와 센서를 **말랑한 주머니**에 넣고, 주머니 날개를 밴드에 꿰매요.", place: [], wires: [], check: "흔들어도 안에서 덜그럭거리지 않는다", cards: [], actions: [{ kind: "join", target: "pod", onto: "strap", method: "sew", tools: ["바늘"], consumables: ["튼튼한 실"] }], requires: [1] }
      ] } });
    void guide;
    expect(s.failures).toEqual([]);

    // 3D 작업대가 깨지지 않는다
    const approved = await approve(s, projectId);
    const kit = guideToKit(approved)!;
    expect(kit.parts.filter((p) => p.kind === "module").map((p) => p.ref).sort()).toEqual(["IMU1", "U1"]);
    expect(kit.parts.some((p) => p.kind === "housing_shape" && p.label.includes(FAB_LABEL.print_flex))).toBe(true);
    for (let i = 0; i < kit.steps.length; i++) expect(() => sectionFor(kit, i)).not.toThrow();
  });

  it("2. 필기구에 끼우는 필기 인식 장치: 작은 몸통·작은 전지·카드 없는 센서·웹 화면 테스트", async () => {
    const s = await session("펜");
    const created = await s.ok("create_project", idea("필기 따라 그리기 클립", "샤프나 볼펜에 끼우면 종이에 쓴 획이 웹 화면에 바로 그려져요.", "실제 샤프나 볼펜에 작은 장치를 끼워서, 종이에 쓰는 글씨가 웹 화면에 실시간으로 그려지게 하고 싶어요. 공부한 손글씨를 타이핑이나 사진 없이 AI가 볼 수 있게요."));
    const projectId = created.structuredContent!.id as string;
    await s.ok("set_project_scope", { projectId, scope: {
      analysis: ANALYSES.pen,
      motion: "none", brain: "onboard", label: "필기구에 끼우는 센서 장치", why: "움직이는 부품은 없고, 끼운 장치가 펜 끝의 움직임을 읽어 블루투스로 웹 화면에 보내요.",
      estimate: { minKRW: 40000, maxKRW: 120000, weeks: "4~10주", difficulty: 5, basis: "assumed" },
      risks: ["펜 끝의 정확한 위치를 작은 센서로 읽는 일은 취미 제작으로는 아주 어려워요. 글자가 어긋나게 그려질 수 있어요.", "펜을 기울이는 각도에 따라 값이 달라져요"], domains: ["lithium"],
      nextTier: null,
      blocks: [
        block("sense", "종이 위에서 펜 끝이 움직인 길과, 펜이 종이에 닿았는지를 읽는다", [opt("광학 움직임 센서 모듈(마우스 센서) + 누름 스위치", 15000, 5, "종이 위 움직임을 직접 읽어요", "펜 끝에서 떨어진 자리를 읽어 돌리면 어긋나요. 부품 카드가 없어요"), opt("기울기·회전 센서만", 3000, 5, "작고 싸요", "위치가 금방 틀어져 글씨가 되기 어려워요"), opt("책상 위 카메라로 종이를 찍기", 0, 2, "가장 쉬워요", "끼우는 장치가 아니에요")], "끼우는 장치로 해 볼 수 있는 방법 가운데 종이 위 움직임을 직접 읽어요"),
        block("brain", "센서를 읽어 획으로 묶어 보낸다", [opt("XIAO ESP32S3", 12000, 3, "작고 블루투스가 들어 있어요", "펜에 달기엔 그래도 커요")], "살 수 있는 보드 가운데 작은 편이에요"),
        block("connect", "웹 화면으로 획을 보낸다", [opt("블루투스(웹 블루투스)", 0, 3, "선이 없어요", "크롬 계열 브라우저에서만 돼요")], "보드에 들어 있어요"),
        block("power", "한 시간쯤 쓴다", [opt("아주 작은 리튬폴리머 전지", 5000, 3, "가벼워요", "용량이 작아요")], "펜에 달려면 가벼워야 해요"),
        block("body", "펜에 단단히 물리되 펜을 상하게 하지 않는다", [opt("딱딱한 3D 프린트 몸통 + 말랑한 고리", 4000, 3, "펜 굵기가 달라도 물려요", "말랑한 재료 출력이 까다로워요")], "펜마다 굵기가 달라요"),
        block("show", "획을 화면에 그린다", [opt("웹 페이지", 0, 3, "AI에게 바로 보여 줄 수 있어요", "페이지를 따로 만들어야 해요")], "원하신 쓰임이에요")
      ] } });
    await reviewAndStart(s, projectId);
    await s.ok("set_maker_profile", profileArgs(projectId, "펜에 끼운 장치가 종이 위 펜의 움직임을 읽어 블루투스로 보내고, 웹 화면이 그 획을 실시간으로 그린다"));
    const form = await s.ok("set_product_form", { projectId, form: {
      summary: "엄지손가락만 한 상자가 펜 옆에 붙고, 말랑한 고리 두 개가 펜을 감싸 물어요. 센서 창은 펜 끝 쪽 바닥에 있어요.",
      answers: [{ question: "어디에 다나요?", answer: "펜 끝에서 3cm쯤 위, 손가락에 닿지 않는 쪽이에요." }],
      shape: [{ name: "몸통", primitive: "box", size: [26, 22, 46], position: [0, 0, 0] }, { name: "펜 고리", primitive: "cylinder", size: [16, 16, 12], position: [0, -19, 4] }],
      features: [{ name: "센서 창", kind: "other", facing: "bottom", position: [0, 0, 0], size: [8, 8] }, { name: "충전 구멍", kind: "port", facing: "top", position: [0, 0, 46], size: [10, 5] }],
      internals: [
        { ref: "U1", label: "XIAO ESP32S3", size: [17.8, 5, 21], position: [0, 5, 22], sizeBasis: "assumed" },
        { ref: "FLOW1", label: "광학 움직임 센서 모듈", size: [20, 16, 8], position: [0, 0, 2], sizeBasis: "assumed" },
        { ref: "BAT1", label: "작은 리튬폴리머 전지", size: [18, 5, 22], position: [0, -5, 20], sizeBasis: "assumed" }
      ],
      material: "PLA 몸통과 TPU 고리" } });
    // 추정 치수는 사람이 재야 할 일로 남는다(지어낸 값이 확정처럼 지나가지 않는다)
    expect(s.text(form)).toMatch(/재|측정|추정|assumed/);
    await s.ok("set_build_plan", { projectId, plan: {
      track: "both", summary: "마우스 안에 들어가는 광학 센서가 종이 위 움직임을 읽고, 누름 스위치가 펜이 종이에 닿았는지 알려 줘요. 보드가 그 둘을 묶어 블루투스로 웹 화면에 보내요.",
      board: { choice: "esp32", model: "Seeed Studio XIAO ESP32S3 Sense", catalogId: "xiao-esp32s3-sense", why: "블루투스가 필요하고 펜에 달 만큼 작아야 해요.", alternatives: "더 작은 보드는 납땜이 어려워요." },
      connection: { method: "solder", why: "펜에 달아 흔들리니 납땜해요." }, io: { inputs: ["종이 위 움직임", "펜 누름"], outputs: ["블루투스로 획 보내기"], wireless: "bluetooth" },
      units: [{ name: "펜 클립", count: 1, role: "움직임을 읽어 보내요", link: "블루투스 (선 없음)" }, { name: "웹 화면", count: 1, role: "획을 그려요. 휴대폰이나 노트북의 브라우저예요.", link: "블루투스" }],
      preBuyChecks: [{ item: "광학 움직임 센서 모듈의 동작 전압과 핀 이름", status: "unknown", source: "" }, { item: "센서가 종이에서 몇 mm 떨어져야 읽히는지", status: "unknown", source: "" }, { item: "보드 뒷면 전지 패드의 충전 기능", status: "unknown", source: "" }],
      modules: [mod("두뇌·블루투스", "Seeed Studio XIAO ESP32S3 Sense", 12000, "납땜", "작아요"), mod("종이 위 움직임", "광학 움직임 센서 모듈 (마우스 센서, 값 미검증)", 15000, "납땜 (SPI 6선)", "움직임을 직접 읽어요"), mod("펜 누름", "작은 누름 스위치", 500, "납땜", "획의 시작과 끝"), mod("전지", "리튬폴리머 1셀 전지 (작은 것)", 5000, "보드 전지 패드", "가벼워요")],
      structure: [{ name: "펜 클립", role: "움직임과 누름을 읽어요", connectsTo: "웹 화면 (블루투스, 선 없음)" }, { name: "웹 화면", role: "획을 그리고 저장해요", connectsTo: "사람·AI" }],
      stages: [stage("1. 센서 값 보기", "센서를 종이 위에서 밀면 숫자가 바뀌어요", "밀면 x·y 숫자가 바뀐다", ["XIAO ESP32S3", "광학 움직임 센서"]), stage("2. 웹에 선 그리기", "민 대로 화면에 선이 그려져요", "네모를 그리면 네모가 보인다", ["웹 화면"]), stage("3. 펜에 달기", "글씨를 써 봐요", "한 글자를 알아볼 수 있다", ["클립 몸통"])],
      prerequisites: [{ skill: "가는 선 납땜", why: "센서 선이 여섯 가닥이에요", practice: "핀 헤더 납땜 연습", timeEstimate: "1시간" }],
      cost: { options: [], marginNote: "", receipt: [line("XIAO ESP32S3", "part", 12000, "두뇌와 블루투스"), line("광학 움직임 센서 모듈", "part", 15000, "움직임을 읽어요"), line("누름 스위치", "part", 500, "획의 시작과 끝"), line("작은 전지", "part", 5000, "선 없이 쓰려면 있어야 해요")] },
      fabrication: { needs3DPrint: true, plan: "몸통은 PLA, 고리는 TPU로 뽑아요." },
      risks: ["글씨가 알아볼 만큼 그려지지 않을 수 있어요. 1·2단계에서 먼저 확인하고 3단계로 가요."] } });
    const circuit = await s.ok("submit_circuit", { projectId, blueprint: {
      title: "필기 클립", board: "Seeed Studio XIAO ESP32S3 Sense", supplyVoltage: 5, sensor: "광학 움직임 센서 + 누름 스위치", actuator: "없음", camera: "없음",
      enclosure: { widthMm: 26, depthMm: 22, heightMm: 46, wallMm: 1.6 }, behavior: "펜이 눌린 동안 움직임 센서의 x·y 변화를 모아 블루투스로 보내요.",
      pinAssignments: [{ symbol: "PEN_DOWN", pin: 1, role: "digital_input" }, { symbol: "FLOW_CS", pin: 7, role: "digital_output" }], loopSteps: ["누름 읽기", "움직임 읽기", "블루투스로 보내기"],
      assumptions: ["센서 모듈의 핀 이름과 전압은 판매 페이지에서 확인해야 해요", "첫 시험은 USB 전원으로 해요. 전지 연결은 보드 공식 문서를 확인한 뒤 정해요"], humanChecks: ["센서 모듈이 3.3V로 도는지 판매 페이지에서 확인"],
      components: [comp("U1", "board", "Seeed Studio XIAO ESP32S3 Sense", "solder", "두뇌", "xiao-esp32s3-sense"), comp("FLOW1", "sensor", "광학 움직임 센서 모듈 (마우스 센서)", "solder", "종이 위 움직임"), comp("TIP1", "input", "작은 누름 스위치", "solder", "펜 누름")],
      nets: [net("3V3", "power", "U1.3V3", "FLOW1.VIN"), net("GND", "ground", "U1.GND", "FLOW1.GND", "TIP1.2"), net("SCK", "signal", "U1.D8", "FLOW1.SCK"), net("MISO", "signal", "U1.D9", "FLOW1.MISO"), net("MOSI", "signal", "U1.D10", "FLOW1.MOSI"), net("CS", "signal", "U1.D7", "FLOW1.CS"), net("PEN_DOWN", "signal", "U1.D1", "TIP1.1")]
    }, review: review("센서 모듈은 부품 카드가 없어 전압과 핀을 검사하지 못했어요. 판매 페이지의 값으로 사람이 확인해야 해요.") });
    expect(circuit.structuredContent?.blockedChecks).toEqual([]);
    // 카드 없는 부품은 '값 미검증'으로 사람에게 보인다
    const pen = (await s.read(projectId))!;
    expect(provisionalReasons(pen).find((r) => r.key === "parts")?.detail).toMatch(/광학 움직임 센서 모듈.*부품 카드가 없어/);

    await s.ok("set_housing_plan", { projectId, plan: {
      summary: "딱딱한 몸통에 부품을 넣고, 말랑한 고리가 펜을 물어요.",
      regions: [
        region("body", "몸통", [0], "print_fdm", { name: "PLA", thicknessMm: 1.6 }, [{ to: "ring", method: "slot", detail: "몸통 옆의 홈에 고리의 턱을 밀어 끼워요" }], ["세워서 출력, 서포트 없음"], { toleranceMm: 0.2, access: { purpose: "charging", how: "위쪽 구멍으로 USB-C를 꽂아요" } }),
        region("ring", "펜 고리", [1], "print_flex", { name: "TPU 95A", thicknessMm: 1.6 }, [{ to: "body", method: "slot", detail: "고리의 턱을 몸통 홈에 밀어 끼워요" }], ["눕혀서 출력, 서포트 없음"])
      ], environment: env(), assemblyOrder: ["body", "ring"] } });
    await s.ok("set_power_budget", { projectId, budget: { source: { kind: "usb", voltage: 5, maxCurrentMa: null }, modes: [{ name: "쓰는 중", dutyPct: 100, loads: [{ ref: "U1", currentMa: 100, basis: "assumed" }, { ref: "FLOW1", currentMa: 20, basis: "assumed" }] }], regulatorEfficiency: 0.85, derating: 0.8 } });
    await answerSafety(s, projectId);
    await s.ok("set_test_plan", { projectId, cases: [
      { id: "t1-flow", stage: 1, title: "밀면 숫자가 바뀐다", setup: "센서를 종이 위에 대고 시리얼 창을 열어요", do: "오른쪽으로 2cm 밀어요", expect: { observe: "x 숫자만 커진다" } },
      { id: "t2-web", stage: 2, title: "웹 화면에 네모가 그려진다", setup: "노트북 크롬에서 그리기 페이지를 열고 '연결'을 눌러 장치를 골라요", do: "종이에 3cm 네모를 그려요", expect: { observe: "화면에 닫힌 네모가 보인다" } },
      { id: "t3-drift", stage: 3, title: "한 줄을 써도 어긋나지 않는다", setup: "펜에 달아요", do: "10cm 직선을 긋고 처음 자리로 돌아와요", expect: { measure: { what: "화면에서 시작점과 끝점의 거리", min: 0, max: 5, unit: "mm" } } }
    ] });
    await s.ok("set_assembly_guide", { projectId, guide: {
      stage: "필기 클립 조립", base: { name: "몸통 안쪽 (26×46mm)", kind: "board", width: 26, height: 46 },
      parts: [{ ref: "U1", label: "XIAO ESP32S3", x: 2, y: 22, width: 21, height: 17.8, catalogId: "xiao-esp32s3-sense" }, { ref: "FLOW1", label: "광학 움직임 센서", x: 3, y: 2, width: 20, height: 16, pins: [{ name: "VIN", x: 2, y: 2 }, { name: "GND", x: 5, y: 2 }, { name: "SCK", x: 8, y: 2 }, { name: "MISO", x: 11, y: 2 }, { name: "MOSI", x: 14, y: 2 }, { name: "CS", x: 17, y: 2 }] }],
      steps: [
        { title: "센서를 보드에 납땜", action: "센서의 선 여섯 가닥을 보드에 납땜해요. **VIN → 3V3**, **GND → GND**가 먼저예요.", place: ["U1", "FLOW1"], wires: [{ from: "U1.3V3", to: "FLOW1.VIN", color: "#d64545" }, { from: "U1.GND", to: "FLOW1.GND", color: "#333333" }, { from: "U1.D8", to: "FLOW1.SCK", color: "#2e7fd6" }], check: "선이 서로 닿지 않는다", cards: [{ symptom: "센서가 대답하지 않는다", check: "VIN과 GND가 바뀌지 않았는지 봐요", expected: "VIN은 3V3, GND는 GND", ifNot: "USB를 빼고 다시 납땜해요." }], actions: [{ kind: "solder", target: "FLOW1", tools: ["인두"], consumables: ["실납", "가는 전선"] }] },
        { title: "고리를 몸통에 끼우기", action: "말랑한 고리의 턱을 몸통 홈에 밀어 끼우고, 펜을 고리에 넣어요.", place: [], wires: [], check: "펜을 흔들어도 돌아가지 않는다", cards: [], actions: [{ kind: "join", target: "ring", onto: "body", method: "slot", tools: [], consumables: [] }], requires: [1] }
      ] } });
    expect(s.failures).toEqual([]);
    const kit = guideToKit(await approve(s, projectId))!;
    expect(kit.parts.find((p) => p.ref === "FLOW1")).toBeTruthy();
  });

  it("3. 캐릭터 열쇠고리 컴퓨터: 리눅스 보드·카드 없는 부품·계정이 든 기기의 위험 영역", async () => {
    const s = await session("열쇠고리");
    const created = await s.ok("create_project", idea("달그락 열쇠고리", "주머니 속 작은 리눅스 컴퓨터가 코딩 에이전트를 돌리고, 알림을 얼굴 화면에 보여 줘요.", "캐릭터 모양 열쇠고리 안에 라즈베리파이 같은 작은 리눅스 컴퓨터를 넣어서, 코딩 에이전트 CLI를 그 안에서 돌리고 휴대폰으로 조종하고 싶어요. 달그락 에이전트의 알림이나 버그 제보가 오면 열쇠고리가 알려 주면 좋겠어요."));
    const projectId = created.structuredContent!.id as string;
    const scope = await s.ok("set_project_scope", { projectId, scope: {
      analysis: ANALYSES.keyring,
      motion: "none", brain: "onboard", label: "주머니 컴퓨터", why: "움직이는 부품은 없고, 작은 리눅스 컴퓨터가 몸 안에서 프로그램을 돌려요.",
      estimate: { minKRW: 60000, maxKRW: 150000, weeks: "3~6주", difficulty: 4, basis: "assumed" },
      risks: ["작은 컴퓨터는 전지를 빨리 써요", "잃어버리면 안에 로그인된 계정도 함께 넘어가요"], domains: ["lithium", "accounts"],
      nextTier: { needs: ["알림 때 흔드는 작은 모터", "모터 드라이버"], addedKRW: 8000 },
      blocks: [
        block("brain", "코딩 에이전트 CLI와 알림 프로그램을 돌린다", [opt("Raspberry Pi Zero 2 W", 25000, 4, "작고 리눅스가 돌아요", "메모리가 작아 무거운 프로그램은 느려요. 부품 카드가 없어요"), opt("더 큰 라즈베리파이", 90000, 3, "넉넉해요", "열쇠고리로는 커요")], "열쇠고리 크기에 맞아요"),
        block("show", "알림을 짧게 보여 준다", [opt("0.96인치 OLED", 6000, 2, "작고 자료가 많아요", "글자가 작아요")], "얼굴 자리에 맞아요"),
        block("speak", "알림이 오면 소리로 알린다", [opt("능동 부저", 1000, 1, "가장 쉬워요", "소리가 한 가지예요")], "작아요"),
        block("connect", "휴대폰에서 조종한다", [opt("와이파이 + 원격 접속(SSH)", 0, 4, "어디서든 접속해요", "보안 설정을 직접 해야 해요")], "휴대폰 앱으로 터미널을 열 수 있어요"),
        block("power", "주머니에서 몇 시간 간다", [opt("리튬폴리머 전지 + 5V 승압·충전 보드", 15000, 3, "한 몸에 들어가요", "보드마다 값이 달라 확인이 필요해요"), opt("보조배터리에 선으로", 0, 1, "가장 안전해요", "열쇠고리 안에 안 들어가요")], "들고 다니려면 한 몸이어야 해요"),
        block("body", "캐릭터 모양 껍데기", [opt("3D 프린트", 5000, 3, "모양을 마음대로", "둥근 모양은 속을 비우는 작업이 따로 필요해요")], "캐릭터 모양이에요")
      ] } });
    await reviewAndStart(s, projectId);
    expect((scope.structuredContent?.safetyRequired as Array<{ id: string }>).map((i) => i.id)).toEqual(expect.arrayContaining(["acct-loss", "acct-scope", "acct-lock", "acct-agent"]));
    await s.ok("set_maker_profile", profileArgs(projectId, "열쇠고리 안의 작은 컴퓨터가 코딩 에이전트를 돌리고, 휴대폰으로 접속해 조종하며, 알림이 오면 화면과 소리로 알려 준다", { firmwareExperience: "independent" }));
    await s.ok("set_product_form", { projectId, form: {
      summary: "신용카드 반만 한 납작한 몸에 귀 두 개가 달린 캐릭터예요. 얼굴 자리에 작은 화면이 있고 위에 열쇠고리 구멍이 있어요.",
      answers: [{ question: "얼마나 큰가요?", answer: "가로 78mm, 세로 44mm, 두께 24mm쯤이에요." }],
      shape: [{ name: "몸통", primitive: "box", size: [78, 44, 24], position: [0, 0, 0] }, { name: "왼쪽 귀", primitive: "cone", size: [14, 14, 12], position: [-24, 0, 24] }, { name: "오른쪽 귀", primitive: "cone", size: [14, 14, 12], position: [24, 0, 24] }],
      features: [{ name: "얼굴 화면", kind: "screen", facing: "front", position: [0, 22, 14], size: [26, 14] }, { name: "충전 구멍", kind: "port", facing: "right", position: [39, 0, 6], size: [10, 5] }, { name: "버튼", kind: "button", facing: "top", position: [0, 0, 24], size: [8, 8] }],
      internals: [
        { ref: "PI1", label: "Raspberry Pi Zero 2 W", size: [65, 30, 5], position: [0, -4, 3], sizeBasis: "assumed" },
        { ref: "PWR1", label: "5V 승압·충전 보드", size: [60, 28, 4], position: [0, -4, 9], sizeBasis: "assumed" },
        { ref: "BAT1", label: "리튬폴리머 전지", size: [50, 26, 6], position: [0, -4, 14], sizeBasis: "assumed" }
      ],
      material: "PLA 3D 프린트" } });
    await s.ok("set_build_plan", { projectId, plan: {
      track: "both", summary: "작은 리눅스 컴퓨터가 와이파이로 이어져 있고, 휴대폰에서 원격으로 접속해 코딩 에이전트를 돌려요. 알림 프로그램이 새 알림을 받아 화면에 글자를 띄우고 부저를 울려요.",
      board: { choice: "raspberry_pi", model: "Raspberry Pi Zero 2 W", why: "리눅스 프로그램을 직접 돌려야 해요.", alternatives: "더 큰 라즈베리파이는 넉넉하지만 열쇠고리에 안 들어가요." },
      connection: { method: "solder", why: "핀 헤더 없는 보드에 화면·버튼·부저 선을 짧게 납땜해요." }, io: { inputs: ["버튼", "알림(네트워크)"], outputs: ["작은 화면", "부저"], wireless: "wifi" },
      units: [{ name: "열쇠고리", count: 1, role: "프로그램을 돌리고 알림을 보여 줘요", link: "와이파이 (선 없음)" }, { name: "휴대폰", count: 1, role: "원격 접속 앱으로 조종해요. 이미 가진 것이에요.", link: "와이파이·사설망" }],
      preBuyChecks: [{ item: "5V 승압·충전 보드가 이 컴퓨터가 쓰는 전류를 낼 수 있는지", status: "unknown", source: "" }, { item: "코딩 에이전트 CLI가 이 보드의 메모리에서 도는지", status: "unknown", source: "" }],
      modules: [mod("두뇌", "Raspberry Pi Zero 2 W", 25000, "핀에 납땜", "리눅스가 돌아요"), mod("저장", "microSD 카드 32GB", 8000, "꽂기", "운영체제가 들어가요"), mod("화면", "SSD1306 0.96인치 OLED", 6000, "납땜 (I2C 4선)", "알림 보기"), mod("소리", "능동 부저", 1000, "납땜", "알림 소리"), mod("버튼", "택트 스위치", 300, "납땜", "알림 끄기"), mod("전지", "리튬폴리머 1셀 전지", 8000, "승압 보드에 꽂기", "들고 다녀요"), mod("전원", "리튬 전지용 5V 승압·충전 보드 (값 미검증)", 15000, "납땜", "전지로 5V를 만들고 충전해요")],
      structure: [{ name: "작은 컴퓨터", role: "에이전트와 알림 프로그램을 돌려요", connectsTo: "휴대폰 (와이파이, 선 없음)" }, { name: "알림 프로그램", role: "새 알림을 받아 화면·부저로 알려요", connectsTo: "화면·부저 (선)" }],
      stages: [stage("1. 컴퓨터 켜기", "운영체제를 넣고 휴대폰에서 접속해요", "휴대폰 터미널에 글자가 보인다", ["Raspberry Pi Zero 2 W", "microSD"]), stage("2. 화면과 부저", "글자를 띄우고 소리를 내요", "화면에 안녕이 보인다", ["OLED", "부저"]), stage("3. 전지로", "선 없이 켜요", "30분 동안 꺼지지 않는다", ["전지", "승압 보드"])],
      prerequisites: [{ skill: "리눅스 첫 설정", why: "화면 없이 원격으로만 쓰는 컴퓨터예요", practice: "Raspberry Pi Imager로 와이파이와 원격 접속을 미리 넣기", timeEstimate: "1시간" }],
      cost: { options: [], marginNote: "", receipt: [line("Raspberry Pi Zero 2 W", "part", 25000, "리눅스가 돌아야 해요"), line("microSD", "part", 8000, "운영체제 자리"), line("OLED·부저·버튼", "part", 7300, "알림을 알려요"), line("전지와 승압·충전 보드", "part", 23000, "들고 다니려면 있어야 해요", { to: "보조배터리에 선으로 연결", saveKRW: 23000, lose: "한 몸 열쇠고리가 아니게 돼요" }), line("AI 서비스 구독", "software", null, "코딩 에이전트를 쓰는 비용이에요. 이미 내고 있으면 0원이에요")] },
      fabrication: { needs3DPrint: true, plan: "캐릭터 껍데기를 앞뒤 두 쪽으로 뽑아요." },
      risks: ["이 기기를 잃어버리면 로그인된 계정도 함께 넘어가요. 권한이 좁은 열쇠만 넣어요.", "작은 보드에서 에이전트가 느릴 수 있어요."] } });
    const circuit = await s.ok("submit_circuit", { projectId, blueprint: {
      title: "달그락 열쇠고리", board: "Raspberry Pi Zero 2 W", supplyVoltage: 5, sensor: "버튼", actuator: "부저", camera: "없음", platform: "linux",
      enclosure: { widthMm: 78, depthMm: 44, heightMm: 24, wallMm: 2 }, behavior: "알림 프로그램이 새 알림을 받으면 화면에 한 줄을 띄우고 부저를 짧게 울려요. 버튼을 누르면 꺼요.",
      pinAssignments: [{ symbol: "BUTTON", pin: 17, role: "digital_input" }, { symbol: "BUZZER", pin: 18, role: "digital_output" }], loopSteps: ["알림 확인", "화면에 띄우기", "부저 울리기"],
      assumptions: ["핀 번호는 BCM 번호예요. 보드 공식 핀 그림으로 확인해야 해요", "승압·충전 보드의 단자 이름은 제품마다 달라요"], humanChecks: ["승압 보드 출력이 5V인지 컴퓨터를 잇기 전에 재기"],
      components: [comp("PI1", "board", "Raspberry Pi Zero 2 W", "solder", "두뇌"), comp("DISP1", "display", "SSD1306 0.96인치 OLED", "solder", "알림 보기", "ssd1306-oled-128x64"), comp("BZ1", "audio", "능동 부저", "solder", "알림 소리", "active-buzzer"), comp("BTN1", "input", "택트 스위치", "solder", "알림 끄기", "tact-switch-12mm"), comp("PWR1", "power", "리튬 전지용 5V 승압·충전 보드", "solder", "5V 만들기·충전"), comp("BAT1", "power", "리튬폴리머 1셀 전지 (보호회로 있는 것)", "socket", "전원", "lipo-1s-jstph")],
      nets: [net("5V", "power", "PWR1.5V", "PI1.5V"), net("3V3", "power", "PI1.3V3", "DISP1.VIN"), net("BAT+", "power", "BAT1.+", "PWR1.BAT+"), net("GND", "ground", "PWR1.GND", "PI1.GND", "DISP1.GND", "BZ1.2", "BTN1.2.l", "BAT1.-"), net("SDA", "signal", "PI1.GPIO2", "DISP1.DATA"), net("SCL", "signal", "PI1.GPIO3", "DISP1.CLK"), net("BUTTON", "signal", "PI1.GPIO17", "BTN1.1.l"), net("BUZZER", "signal", "PI1.GPIO18", "BZ1.1")]
    }, review: review("컴퓨터와 승압·충전 보드는 부품 카드가 없어 전압·전류를 검사하지 못했어요. 승압 보드가 낼 수 있는 전류를 꼭 확인해야 해요.") });
    expect(circuit.structuredContent?.blockedChecks).toEqual([]);
    // 리눅스 보드: 만들어 주는 코드는 핀을 다루는 시작 코드뿐이라는 것을 숨기지 않는다
    const key = (await s.read(projectId))!;
    expect(key.build!.blueprint.firmware.platform).toBe("linux");
    expect(key.build!.checks.find((c) => c.id === "FIRMWARE_PLATFORM")!.message).toMatch(/원격 접속|서비스|따로/);
    expect(provisionalReasons(key).find((r) => r.key === "parts")?.detail).toMatch(/Raspberry Pi Zero 2 W/);

    const housing = await s.ok("set_housing_plan", { projectId, plan: {
      summary: "캐릭터 껍데기를 뽑아 컴퓨터·승압 보드·전지를 층층이 넣어요.",
      regions: [region("shell", "캐릭터 껍데기", [0, 1, 2], "print_fdm", { name: "PLA", thicknessMm: 2 }, [{ to: "internal", method: "screw", detail: "M2.5×6 나사 4개로 컴퓨터를 바닥 기둥에 고정" }], ["앞뒤 두 쪽으로 나눠 눕혀서 출력, 서포트 있음"], { toleranceMm: 0.3, access: { purpose: "charging", how: "오른쪽 구멍으로 충전 선을 꽂아요" } })],
      environment: env({ heatSources: ["작은 컴퓨터의 칩"] }), assemblyOrder: ["shell"] } });
    expect(s.text(housing)).toMatch(/공·원뿔 모양은 속이 빈 두 쪽 껍데기 STL로 따로 내요/);
    await s.ok("set_power_budget", { projectId, budget: { source: { kind: "battery", part: "리튬폴리머 1셀 + 승압 보드", capacityMah: null, voltage: 3.7, maxCurrentMa: null }, modes: [{ name: "에이전트 도는 중", dutyPct: 30, loads: [{ ref: "PI1", currentMa: 400, basis: "assumed" }, { ref: "DISP1", currentMa: 20, basis: "assumed" }] }, { name: "기다리는 중", dutyPct: 70, loads: [{ ref: "PI1", currentMa: 150, basis: "assumed" }] }], regulatorEfficiency: 0.85, derating: 0.8 } });
    const safety = await answerSafety(s, projectId, [{ id: "pocket-heat", topic: "발열", text: "주머니 안에서 뜨거워지지 않는지 30분 켜 두고 만져 봐요", status: "unknown" }]);
    expect(safety.required.map((r) => r.id)).toEqual(expect.arrayContaining(["bat-protect", "acct-loss", "heat-vent"]));
    await s.ok("set_test_plan", { projectId, cases: [
      { id: "t1-ssh", stage: 1, title: "휴대폰에서 접속된다", setup: "열쇠고리를 USB 전원으로 켜고 2분 기다려요", do: "휴대폰의 원격 접속 앱에서 열쇠고리 이름으로 접속해요", expect: { observe: "터미널에 글자를 칠 수 있다" } },
      { id: "t2-notify", stage: 2, title: "알림이 화면에 뜬다", setup: "알림 프로그램을 켜요", do: "시험 알림을 하나 보내요", expect: { observe: "5초 안에 화면에 글자가 뜨고 부저가 한 번 울린다" } },
      { id: "t3-5v", stage: 3, title: "전지로 5V가 나온다", setup: "컴퓨터를 잇지 않은 채 승압 보드에 전지를 꽂아요", do: "멀티미터 DC 20V로 5V 단자와 GND 사이를 재요", expect: { measure: { what: "승압 보드 출력", min: 4.9, max: 5.25, unit: "V" } } }
    ] });
    await s.ok("set_assembly_guide", { projectId, guide: {
      stage: "열쇠고리 조립", base: { name: "껍데기 뒤쪽 안 (78×44mm)", kind: "board", width: 78, height: 44 },
      parts: [{ ref: "PI1", label: "Raspberry Pi Zero 2 W", x: 6, y: 7, width: 65, height: 30, pins: [{ name: "3V3", x: 3.5, y: 3.5 }, { name: "5V", x: 3.5, y: 6 }, { name: "GPIO2", x: 6, y: 3.5 }, { name: "GPIO3", x: 8.5, y: 3.5 }, { name: "GND", x: 8.5, y: 6 }, { name: "GPIO17", x: 16, y: 3.5 }, { name: "GPIO18", x: 16, y: 6 }] }, { ref: "DISP1", label: "OLED", x: 20, y: 0, width: 39.16, height: 30.16, catalogId: "ssd1306-oled-128x64", lift: 8 }],
      steps: [
        { title: "화면 선 네 가닥 납땜", action: "화면의 **VIN → 3V3**, **GND → GND**, **DATA → GPIO2**, **CLK → GPIO3**을 납땜해요. 핀 위치는 보드 공식 핀 그림으로 다시 확인해요.", place: ["PI1", "DISP1"], wires: [{ from: "PI1.3V3", to: "DISP1.VIN", color: "#d64545" }, { from: "PI1.GND", to: "DISP1.GND", color: "#333333" }, { from: "PI1.GPIO2", to: "DISP1.DATA", color: "#2e7fd6" }, { from: "PI1.GPIO3", to: "DISP1.CLK", color: "#e0a800" }], check: "선 네 가닥이 서로 닿지 않는다", cards: [{ symptom: "화면이 안 켜진다", check: "DATA와 CLK가 바뀌지 않았는지 봐요", expected: "DATA는 GPIO2, CLK는 GPIO3", ifNot: "두 선을 바꿔요." }], actions: [{ kind: "solder", target: "DISP1", tools: ["인두"], consumables: ["실납", "가는 전선"] }] },
        { title: "컴퓨터를 껍데기에 나사로 고정", action: "컴퓨터를 뒤쪽 껍데기의 기둥 네 개에 올리고 **M2.5×6 나사 4개**로 조여요.", place: [], wires: [], check: "흔들어도 움직이지 않는다", cards: [], actions: [{ kind: "join", target: "shell", onto: "internal", method: "screw", tools: ["십자드라이버"], consumables: ["M2.5×6 나사 4개"] }], requires: [1] }
      ] } });
    expect(s.failures).toEqual([]);
    // 카드 없는 리눅스 보드가 있어도 3D 작업대가 깨지지 않고, 이름이 그대로 보인다
    const kit = guideToKit(await approve(s, projectId))!;
    expect(kit.parts.find((p) => p.ref === "PI1")!.label).toContain("Raspberry Pi Zero 2 W");
    for (let i = 0; i < kit.steps.length; i++) expect(() => sectionFor(kit, i)).not.toThrow();
  });

  it("4. 스스로 찍는 로봇: 리눅스 컴퓨터 + 모터 보드, 전원 두 갈래, 카메라의 위험 영역", async () => {
    const s = await session("로봇");
    const created = await s.ok("create_project", idea("찍는 로봇", "카메라로 세로 영상을 직접 찍고, 몸 안의 AI가 기억하며 일을 돕는 작은 바퀴 로봇이에요.", "짧은 세로 영상을 스스로 찍을 수 있는 로봇을 만들고 싶어요. 몸 안에서 로컬 LLM이 돌고, 기억 구조가 있어서 업무 보조와 AI 실험용 몸으로 쓰려고 해요."));
    const projectId = created.structuredContent!.id as string;
    const scope = await s.ok("set_project_scope", { projectId, scope: {
      analysis: ANALYSES.robot,
      motion: "mobile", brain: "onboard", label: "스스로 다니는 작은 로봇", why: "바퀴로 돌아다니고, 생각하는 컴퓨터가 몸 안에 있어요.",
      estimate: { minKRW: 250000, maxKRW: 900000, weeks: "8~16주", difficulty: 5, basis: "assumed" },
      risks: ["몸 안의 작은 컴퓨터로 돌릴 수 있는 AI는 작고 느려요", "찍는 영상에 다른 사람이 들어올 수 있어요"], domains: ["lithium", "recording"],
      nextTier: { needs: ["배운 동작을 위한 학습용 컴퓨터", "더 좋은 모터와 센서"], addedKRW: null },
      blocks: [
        block("see", "세로 영상을 찍는다", [opt("라즈베리파이용 카메라 모듈", 40000, 3, "리본 선 하나로 이어져요", "부품 카드가 없어요"), opt("USB 웹캠", 30000, 2, "꽂으면 돼요", "크고 무거워요")], "몸에 넣기 좋아요"),
        block("brain", "작은 언어 모델과 기억을 돌린다", [opt("Raspberry Pi 5 (8GB)", 130000, 4, "리눅스와 카메라 자료가 많아요", "작은 모델만 느리게 돌아요"), opt("그래픽 칩이 있는 작은 컴퓨터", 500000, 5, "더 큰 모델이 돌아요", "비싸고 전기를 많이 먹어요"), opt("두뇌는 바깥 PC에", 0, 3, "큰 모델을 써요", "와이파이가 끊기면 멈춰요")], "먼저 싼 쪽으로 흐름을 확인해요"),
        block("move", "바퀴 두 개로 다닌다", [opt("작은 기어 모터 2개 + DRV8833", 15000, 3, "작고 조용해요", "힘이 약해요")], "책상 위 로봇이에요"),
        block("hear", "말을 듣는다", [opt("USB 마이크", 10000, 1, "꽂으면 돼요", "크기가 있어요")], "리눅스에서 바로 잡혀요"),
        block("speak", "말한다", [opt("USB 스피커", 10000, 1, "꽂으면 돼요", "크기가 있어요")], "리눅스에서 바로 잡혀요"),
        block("power", "컴퓨터와 모터에 따로 준다", [opt("2셀 리튬 전지 팩(보호회로 내장) + 5V 강압 모듈", 45000, 4, "한 전지로 둘 다 줘요", "리튬 전지 주의가 필요해요"), opt("컴퓨터는 보조배터리, 모터는 건전지", 30000, 2, "안전하고 쉬워요", "무겁고 전지가 둘이에요")], "한 몸에 넣기 좋아요"),
        block("body", "부품을 싣는 몸", [opt("아크릴 판 2층 + 3D 프린트 머리", 20000, 3, "층층이 쌓기 쉬워요", "레이저 커팅 대행이 필요해요")], "고치기 쉬워요")
      ] } });
    await reviewAndStart(s, projectId);
    expect((scope.structuredContent?.safetyRequired as Array<{ id: string }>).map((i) => i.id)).toEqual(expect.arrayContaining(["rec-consent", "rec-light", "rec-store"]));
    await s.ok("set_maker_profile", profileArgs(projectId, "바퀴로 다니며 카메라로 세로 영상을 찍고, 몸 안의 작은 AI가 말을 알아듣고 기억하며 대답한다", { budgetKRW: 400000 }));
    await s.ok("set_product_form", { projectId, form: {
      summary: "도시락통만 한 2층 몸에 바퀴 두 개가 달리고, 위에 카메라가 든 머리가 있어요.",
      answers: [{ question: "어디서 쓰나요?", answer: "책상과 방바닥에서 써요." }, { question: "카메라는 어디를 보나요?", answer: "머리 앞을 보고, 세로 영상으로 찍어요." }],
      shape: [{ name: "아래층 판", primitive: "box", size: [160, 120, 40], position: [0, 0, 20] }, { name: "위층 판", primitive: "box", size: [160, 120, 40], position: [0, 0, 60] }, { name: "머리", primitive: "box", size: [60, 50, 50], position: [0, 30, 100] }],
      features: [{ name: "카메라 눈", kind: "camera", facing: "front", position: [0, 55, 125], size: [12, 12], linkedRef: "CAM1" }, { name: "촬영 표시등", kind: "light", facing: "front", position: [15, 55, 140], size: [5, 5] }, { name: "충전 구멍", kind: "port", facing: "back", position: [0, -60, 35], size: [14, 10] }],
      internals: [
        { ref: "BAT1", label: "2셀 리튬 전지 팩", size: [70, 40, 20], position: [-35, -30, 24], sizeBasis: "assumed" },
        { ref: "DRV1", label: "DRV8833 모터 드라이버", size: [20, 18, 4], position: [40, -30, 24], sizeBasis: "assumed" },
        { ref: "MCU1", label: "ESP32 모터 보드", size: [28.2, 54.05, 8], position: [40, 20, 24], sizeBasis: "assumed" },
        { ref: "PI1", label: "Raspberry Pi 5", size: [85, 56, 18], position: [-20, 0, 64], sizeBasis: "assumed" },
        { ref: "CAM1", label: "카메라 모듈", size: [25, 12, 24], position: [0, 48, 113], sizeBasis: "assumed" }
      ],
      material: "아크릴 판과 PLA 머리" } });
    const plan = await s.ok("set_build_plan", { projectId, plan: {
      track: "both", summary: "리눅스 컴퓨터가 카메라·마이크·스피커와 AI를 맡고, 작은 모터 보드가 바퀴를 맡아요. 둘은 USB 선 하나로 이야기해요. 전지 하나에서 모터용 전기와 컴퓨터용 5V가 갈라져요.",
      board: { choice: "raspberry_pi", model: "Raspberry Pi 5 (8GB)", why: "카메라와 AI 프로그램을 직접 돌려야 해요.", alternatives: "그래픽 칩이 있는 작은 컴퓨터는 더 큰 모델이 돌지만 값이 몇 배예요." },
      connection: { method: "mixed", why: "컴퓨터와 주변 기기는 꽂고, 모터 쪽은 납땜해요." }, io: { inputs: ["카메라", "마이크"], outputs: ["바퀴 모터", "스피커", "촬영 표시등"], wireless: "wifi" },
      units: [{ name: "리눅스 컴퓨터", count: 1, role: "카메라·소리·AI·기억을 맡아요", link: "모터 보드와 USB 선 (시리얼)" }, { name: "모터 보드", count: 1, role: "컴퓨터의 명령대로 바퀴를 돌려요", link: "컴퓨터와 USB 선, 모터 드라이버와 납땜 선" }],
      preBuyChecks: [{ item: "5V 강압 모듈이 컴퓨터가 쓰는 전류를 낼 수 있는지", status: "unknown", source: "" }, { item: "이 컴퓨터에서 돌릴 언어 모델의 크기와 속도", status: "unknown", source: "" }, { item: "전지 팩에 보호회로가 들어 있는지", status: "unknown", source: "" }],
      modules: [mod("두뇌", "Raspberry Pi 5 (8GB)", 130000, "꽂기", "카메라와 AI"), mod("보기", "라즈베리파이용 카메라 모듈", 40000, "리본 선", "세로 영상"), mod("바퀴 제어", "ESP32 DevKit V1", 8000, "USB 선", "모터를 실시간으로 다뤄요"), mod("모터 드라이버", "DRV8833 모터 드라이버 모듈", 3000, "납땜", "모터에 전기를 줘요"), mod("바퀴", "작은 기어 모터 + 바퀴", 5000, "납땜", "다녀요", { qty: 2 }), mod("듣기·말하기", "USB 마이크와 USB 스피커", 20000, "꽂기", "대화"), mod("전지", "2셀 리튬 전지 팩 (보호회로 내장)", 30000, "커넥터", "전원"), mod("5V 만들기", "5V 강압 모듈 (값 미검증)", 15000, "납땜", "컴퓨터용 5V")],
      structure: [{ name: "리눅스 컴퓨터", role: "보고 듣고 생각해요", connectsTo: "모터 보드 (USB 선)" }, { name: "모터 보드", role: "바퀴를 돌려요", connectsTo: "모터 드라이버 (선)" }, { name: "전원", role: "전지에서 모터용과 5V로 갈라져요", connectsTo: "컴퓨터·모터 드라이버" }],
      stages: [stage("1. 바퀴 굴리기", "모터 보드만으로 앞뒤로 가요", "명령을 보내면 앞으로 간다", ["ESP32 DevKit V1", "DRV8833", "모터"]), stage("2. 카메라로 찍기", "세로 영상을 저장해요", "10초 영상이 저장된다", ["Raspberry Pi 5", "카메라"]), stage("3. 작은 AI 돌리기", "말에 대답해요", "질문에 한 문장으로 대답한다", ["마이크", "스피커"]), stage("4. 합치기", "말로 시키면 움직이며 찍어요", "찍어 줘라고 하면 돌면서 찍는다", ["전지"])],
      prerequisites: [{ skill: "리눅스 첫 설정", why: "컴퓨터에 운영체제를 넣어야 해요", practice: "Raspberry Pi Imager로 설치", timeEstimate: "1시간" }],
      cost: { options: ["먼저 1단계(바퀴)만 하면 약 21,000원이에요."], marginNote: "", receipt: [
        line("Raspberry Pi 5 (8GB)", "compute", 130000, "몸 안에서 AI를 돌릴 계산 자원이에요", { to: "두뇌를 바깥 PC에 두기", saveKRW: 100000, lose: "와이파이가 끊기면 멈춰요" }), line("카메라 모듈", "part", 40000, "영상을 찍어요"), line("모터 보드·드라이버·모터", "part", 21000, "다녀요"),
        line("마이크·스피커", "part", 20000, "대화해요"), line("전지 팩과 5V 강압 모듈", "part", 45000, "선 없이 다녀요"), line("아크릴 레이저 커팅 대행", "service", null, "몸 판을 잘라요")] },
      fabrication: { needs3DPrint: true, plan: "몸 판은 아크릴 레이저 커팅 대행, 머리는 3D 프린트예요." },
      risks: ["작은 컴퓨터에서 도는 언어 모델은 작고 느려요. 기대한 대화가 안 될 수 있어요.", "다른 사람이 찍힐 수 있으면 먼저 알리고 동의를 받아요."] } });
    expect(s.text(plan)).toMatch(/보드가 둘 이상|덩어리/);

    // 회로의 board는 '만들어 주는 코드가 올라가는 보드'(모터 보드)다. 리눅스 컴퓨터는 부품으로 들어가고, 그 프로그램은 SW 명세로 간다.
    const circuit = await s.ok("submit_circuit", { projectId, blueprint: {
      title: "찍는 로봇 · 모터 쪽 회로", board: "ESP32 DevKit V1 (모터 보드)", supplyVoltage: 7.4, sensor: "없음", actuator: "기어 모터 2개", camera: "라즈베리파이용 카메라 모듈 (컴퓨터에 리본 선)",
      enclosure: { widthMm: 160, depthMm: 120, heightMm: 150, wallMm: 3 }, behavior: "컴퓨터가 USB로 보내는 명령(앞·뒤·왼·오·멈춤)을 받아 두 모터의 속도를 바꿔요. 1초 동안 명령이 없으면 멈춰요.",
      pinAssignments: [{ symbol: "MOTOR_A1", pin: 25, role: "pwm_output" }, { symbol: "MOTOR_A2", pin: 26, role: "pwm_output" }, { symbol: "MOTOR_B1", pin: 27, role: "pwm_output" }, { symbol: "MOTOR_B2", pin: 14, role: "pwm_output" }], loopSteps: ["명령 읽기", "모터 속도 바꾸기", "명령이 끊기면 멈추기"],
      assumptions: ["전지 팩은 보호회로가 든 2셀(7.4V)로 가정했어요", "5V 강압 모듈의 단자 이름과 전류는 제품마다 달라요", "컴퓨터의 전원 핀 이름은 공식 핀 그림으로 확인해야 해요"], humanChecks: ["강압 모듈 출력이 5V인지 컴퓨터를 잇기 전에 재기", "모터 드라이버에 걸리는 전압이 허용 범위 안인지"],
      components: [
        comp("MCU1", "board", "ESP32 DevKit V1", "socket", "바퀴 제어", "esp32-devkit-v1"), comp("PI1", "computer", "Raspberry Pi 5 (8GB)", "socket", "카메라·AI"), comp("CAM1", "camera", "라즈베리파이용 카메라 모듈", "socket", "영상"),
        comp("DRV1", "actuator", "DRV8833 모터 드라이버 모듈", "solder", "모터 구동", "drv8833-driver"), comp("M1", "motor", "작은 기어 모터 (왼쪽)", "solder", "왼쪽 바퀴"), comp("M2", "motor", "작은 기어 모터 (오른쪽)", "solder", "오른쪽 바퀴"),
        comp("BAT1", "power", "2셀 리튬 전지 팩 7.4V (보호회로 내장)", "socket", "전원"), comp("BUCK1", "power", "5V 강압 모듈", "solder", "컴퓨터용 5V"), comp("SW1", "input", "슬라이드 스위치", "solder", "전원 스위치", "slide-switch-spdt")
      ],
      nets: [
        net("VBAT", "power", "BAT1.+", "SW1.COM"), net("VM_7V4", "power", "SW1.1", "DRV1.VM", "BUCK1.IN+"), net("PI_5V", "power", "BUCK1.OUT+", "PI1.5V"), net("USB_5V", "power", "PI1.USB_5V", "MCU1.VIN"),
        net("GND", "ground", "BAT1.-", "DRV1.GND", "BUCK1.IN-", "BUCK1.OUT-", "PI1.GND", "MCU1.GND.1"),
        net("AIN1", "signal", "MCU1.D25", "DRV1.AIN1"), net("AIN2", "signal", "MCU1.D26", "DRV1.AIN2"), net("BIN1", "signal", "MCU1.D27", "DRV1.BIN1"), net("BIN2", "signal", "MCU1.D14", "DRV1.BIN2"),
        net("MA+", "signal", "DRV1.AOUT1", "M1.1"), net("MA-", "signal", "DRV1.AOUT2", "M1.2"), net("MB+", "signal", "DRV1.BOUT1", "M2.1"), net("MB-", "signal", "DRV1.BOUT2", "M2.2"), net("CSI", "signal", "PI1.CAM0", "CAM1.CSI")
      ] }, review: review("전지에서 모터용 7.4V와 컴퓨터용 5V가 갈라져요. 컴퓨터·카메라·전지 팩·강압 모듈은 부품 카드가 없어 검사하지 못했어요.") });
    expect(circuit.structuredContent?.blockedChecks).toEqual([]);
    const robot = (await s.read(projectId))!;
    // 보드가 둘이어도 펌웨어 핀은 회로의 board(모터 보드)에 맞춰 본다: 컴퓨터에 잘못 붙지 않는다
    expect(robot.build!.blueprint.firmware.platform).toBe("arduino");
    expect(robot.build!.checks.filter((c) => c.id === "wiring:firmware-wiring-mismatch")).toEqual([]);
    expect(provisionalReasons(robot).find((r) => r.key === "parts")?.detail).toMatch(/Raspberry Pi 5/);

    await s.ok("set_housing_plan", { projectId, plan: {
      summary: "아크릴 판 두 층에 부품을 싣고, 머리는 3D 프린트해 카메라를 넣어요.",
      regions: [
        region("deck1", "아래층 판", [0], "laser_cut", { name: "아크릴", thicknessMm: 3 }, [{ to: "deck2", method: "screw", detail: "M3 기둥 4개와 M3×8 나사 8개로 위층과 이어요" }], ["대행에 재단 파일을 보내요"], { access: { purpose: "charging", how: "뒤쪽 구멍으로 전지 충전 선을 꽂아요" } }),
        region("deck2", "위층 판", [1], "laser_cut", { name: "아크릴", thicknessMm: 3 }, [{ to: "head", method: "screw", detail: "M3×8 나사 2개" }], ["대행에 재단 파일을 보내요"]),
        region("head", "머리", [2], "print_fdm", { name: "PLA", thicknessMm: 2 }, [{ to: "deck2", method: "screw", detail: "M3×8 나사 2개" }], ["바닥을 아래로 두고 출력, 서포트 없음"], { toleranceMm: 0.3 })
      ], environment: env({ heatSources: ["컴퓨터의 칩", "모터 드라이버"] }), assemblyOrder: ["deck1", "deck2", "head"] } });
    // 전원 두 갈래: 갈래마다 전압과 부하를 적고, 전지 용량을 모르면 시간도 모른다고 남는다
    const power = await s.ok("set_power_budget", { projectId, budget: {
      source: { kind: "battery", part: "2셀 리튬 전지 팩", capacityMah: null, voltage: 7.4, maxCurrentMa: null, cells: 2 },
      rails: [{ name: "모터", voltage: 7.4, from: "전지에서 바로", refs: ["DRV1", "M1", "M2"] }, { name: "컴퓨터", voltage: 5, from: "5V 강압 모듈", refs: ["PI1", "CAM1", "MCU1"] }],
      modes: [{ name: "다니며 찍는 중", dutyPct: 40, loads: [{ ref: "PI1", currentMa: 1500, basis: "assumed" }, { ref: "M1", currentMa: 200, basis: "assumed" }, { ref: "M2", currentMa: 200, basis: "assumed" }] }, { name: "서서 듣는 중", dutyPct: 60, loads: [{ ref: "PI1", currentMa: 800, basis: "assumed" }] }],
      regulatorEfficiency: 0.85, derating: 0.8 } });
    expect(power.structuredContent?.power).toMatchObject({ rails: [{ name: "모터", voltage: 7.4 }, { name: "컴퓨터", voltage: 5 }], result: { hours: null, estimated: true } });
    const safety = await answerSafety(s, projectId);
    expect(safety.required.map((r) => r.id)).toEqual(expect.arrayContaining(["bat-protect", "rec-consent", "pack-balance"]));
    await s.ok("set_test_plan", { projectId, cases: [
      { id: "t1-drive", stage: 1, title: "앞으로 간다", setup: "바퀴를 띄워 놓고 모터 보드를 USB로 노트북에 꽂아요", do: "시리얼 창에 f 를 보내요", expect: { serial: ["[MOTOR] forward"], observe: "두 바퀴가 같은 쪽으로 돈다" } },
      { id: "t2-video", stage: 2, title: "세로 영상이 저장된다", setup: "컴퓨터에 원격으로 접속해요", do: "10초 녹화 명령을 실행해요", expect: { observe: "세로로 긴 영상 파일이 생기고, 찍는 동안 표시등이 켜진다" } },
      { id: "t3-5v", stage: 4, title: "강압 모듈이 5V를 낸다", setup: "컴퓨터를 잇지 않은 채 전지를 켜요", do: "멀티미터 DC 20V로 강압 모듈 출력을 재요", expect: { measure: { what: "강압 모듈 출력", min: 5, max: 5.25, unit: "V" } } }
    ] });
    await s.ok("set_assembly_guide", { projectId, guide: {
      stage: "1단계: 모터 쪽 조립", base: { name: "아래층 판 (160×120mm)", kind: "board", width: 160, height: 120 },
      parts: [{ ref: "MCU1", label: "ESP32 모터 보드", x: 105, y: 50, width: 28.2, height: 54.05, catalogId: "esp32-devkit-v1" }, { ref: "DRV1", label: "DRV8833", x: 110, y: 20, width: 20, height: 18, catalogId: "drv8833-driver" }, { ref: "PI1", label: "Raspberry Pi 5 (위층)", x: 20, y: 30, width: 85, height: 56, lift: 40 }],
      steps: [
        { title: "모터 보드와 드라이버 잇기", action: "모터 보드의 **D25 → AIN1**, **D26 → AIN2**, **D27 → BIN1**, **D14 → BIN2**를 이어요.", place: ["MCU1", "DRV1"], wires: [{ from: "MCU1.D25", to: "DRV1.AIN1", color: "#2e7fd6" }, { from: "MCU1.D26", to: "DRV1.AIN2", color: "#2e9e5b" }, { from: "MCU1.D27", to: "DRV1.BIN1", color: "#e0a800" }, { from: "MCU1.D14", to: "DRV1.BIN2", color: "#8e44ad" }], check: "선 네 가닥이 맞는 글자에 갔다", cards: [{ symptom: "한쪽 바퀴가 거꾸로 돈다", check: "그 모터의 선 두 가닥을 봐요", expected: "양쪽이 같은 방향", ifNot: "그 모터의 두 선을 서로 바꿔요." }], actions: [{ kind: "solder", target: "DRV1", tools: ["인두"], consumables: ["실납", "전선"] }] },
        { title: "컴퓨터를 위층에 올리기", action: "위층 판에 컴퓨터를 올리고, **USB 선**으로 모터 보드와 이어요.", place: ["PI1"], wires: [], check: "USB 선이 바퀴에 닿지 않는다", cards: [], actions: [{ kind: "place", target: "PI1", onto: "deck2", method: "screw", tools: ["십자드라이버"], consumables: ["M2.5×6 나사 4개"] }], requires: [1] }
      ] } });
    expect(s.failures).toEqual([]);
    const kit = guideToKit(await approve(s, projectId))!;
    // 보드가 둘인 프로젝트: 둘 다 제 이름으로 보이고, 깨지지 않는다
    expect(kit.parts.filter((p) => p.kind === "module").map((p) => p.ref).sort()).toEqual(["DRV1", "MCU1", "PI1"]);
    expect(kit.parts.find((p) => p.ref === "PI1")!.label).toContain("Raspberry Pi 5");
    for (let i = 0; i < kit.steps.length; i++) expect(() => sectionFor(kit, i)).not.toThrow();
  });

  it("5. 이미 완성한 저울의 v2: 완성 → v2 → v1 읽기 → 설계 변경 → 보정·측정 기록", async () => {
    const s = await session("저울 v2");
    // v1은 실물로 확인된 시드 그대로 넣는다. 이름만 일반적인 말로 바꾼다.
    const raw = (await readFile(path.join(__dirname, "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8")).replace(/셈\(SAM\) 재고 저울 '\uC0AC\uB9CC\uB2E4'|\uC0AC\uB9CC\uB2E4 재고 저울|\uC0AC\uB9CC\uB2E4/g, "이미 완성한 저울");
    const seed = JSON.parse(raw) as { calls: Array<{ tool: string; args: J }> };
    let projectId = "";
    for (const call of seed.calls) {
      const r = await s.ok(call.tool, JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", projectId)));
      if (call.tool === "create_project") projectId = r.structuredContent!.id as string;
      if (call.tool === "set_project_scope") await reviewAndStart(s, projectId);
    }
    expect(s.failures).toEqual([]);
    await approve(s, projectId);

    // v1 QA: 사람이 켜고, 보정 항목을 정하고, 잰 값을 적는다
    expect((await s.person(qaPost, "qa", projectId, { action: "toggle", enabled: true })).status).toBe(200);
    const qaItems = [
      { id: "cal-100g", area: "calibration", title: "100g 추 올리기", how: "영점을 잡고 100g 추를 판 가운데에 올려요.", expect: "99.5~100.5g이 보여요.", measure: { what: "100g 추를 올렸을 때 표시", unit: "g", min: 99.5, max: 100.5 } },
      { id: "cal-factor", area: "calibration", title: "보정 계수 적어 두기", how: "보정을 마친 뒤 시리얼 창에 찍힌 보정 계수를 읽어요.", expect: "숫자가 하나 찍혀요.", measure: { what: "보정 계수(counts/g)", unit: "c/g" } }
    ];
    await s.ok("set_qa_checklist", { projectId, items: qaItems });
    // 값이 없으면 통과가 아니다
    expect(await s.rejected("record_qa_result", { projectId, itemId: "cal-100g", status: "pass" })).toContain("잰 값이 필요");
    const drift = await s.ok("record_qa_result", { projectId, itemId: "cal-100g", value: 101.2, note: "따뜻한 방에서 1.2g 더 나왔어요" });
    expect(s.text(drift)).toContain("실패");
    await s.ok("record_qa_result", { projectId, itemId: "cal-factor", status: "pass", value: 418.6, note: "v1에서 100g 추로 잡은 값" });
    const qa1 = (await s.ok("get_qa", { projectId })).structuredContent!.qa as { items: Array<{ id: string; result?: { value?: number } }> };
    expect(qa1.items.find((i) => i.id === "cal-factor")!.result!.value).toBe(418.6);
    for (const item of qa1.items.filter((i) => !i.result)) expect((await s.person(qaPost, "qa", projectId, { action: "result", itemId: item.id, status: "pass", note: "기대한 대로였어요" })).status, item.id).toBe(200);
    const done = await s.person(releasePost, "release", projectId, { action: "complete", note: "v1 완성" });
    expect(done.status).toBe(200);
    expect(done.body.release).toMatchObject({ version: 1, status: "complete" });

    // 완성된 동안에는 설계가 잠긴다(정당한 규칙). v2를 시작하면 풀린다
    const circuit = seed.calls.find((c) => c.tool === "submit_circuit")!.args;
    const changed = JSON.parse(JSON.stringify({ blueprint: circuit.blueprint, review: circuit.review })) as J;
    changed.blueprint.behavior = `${changed.blueprint.behavior} 켤 때마다 저장된 보정 계수를 읽고, 버튼을 길게 누르면 100g 추로 다시 보정해요.`.slice(0, 300);
    expect(await s.rejected("propose_design_change", { projectId, by: "hw", title: "보정 다시 하기 넣기", reason: "따뜻한 방에서 100g 추가 101.2g으로 나왔어요.", changes: { circuit: changed } })).toMatch(/v2 시작|완성/);
    const v2 = await s.person(releasePost, "release", projectId, { action: "next_version" });
    expect(v2.body.release).toMatchObject({ version: 2, status: "building" });

    // v1 읽기: 설계, 보정 실패, 적어 둔 보정 계수가 보인다
    const before = await s.ok("get_version_context", { projectId });
    // 다음 버전의 아이디어 분석: 이미 만든 물건이라 문은 열려 있다. 이전 분석은 기록에 남고, 새 항목은 영역별 방으로 들어간다
    const seedScope = (seed.calls.find((c) => c.tool === "set_project_scope")!.args as J).scope as J;
    const v1Analysis = (await s.read(projectId))!.scope!.analysis!;
    const v2Analysis = {
      areas: [
        { area: "ee", percent: 20, items: [item("온도 센서 추가", "저울 안 온도를 재는 작은 센서를 달아요", 2, "circuit")] },
        { area: "me", percent: 15, items: [item("센서 자리", "로드셀 가까이에 온도 센서를 고정해요", 2, "structure")] },
        { area: "sw", percent: 55, items: [
          item("온도 보정", "온도에 따라 달라지는 무게 값을 바로잡아요", 4, "algorithm", "방 온도마다 값을 재서 표를 만들어야 해요", "따뜻한 방과 서늘한 방 두 곳에서만 재도 대부분 잡혀요"),
          item("보정 다시 하기 화면", "휴대폰에서 영점과 보정을 다시 해요", 3, "app")] },
        { area: "id", percent: 10, items: [item("보정 안내 문구", "언제 다시 보정할지 화면에 알려요", 1, "experience")] }
      ],
      chief: { flames: 3, comment: "몸과 회로는 그대로 두고 소프트웨어를 고치는 버전이에요. 온도에 따른 값의 차이를 재는 일에 시간이 들어요.", easierIf: ["v1에서 잰 값과 문제 기록을 그대로 쓰면 어디를 고칠지 바로 보여요", "온도 센서가 든 보드로 바꾸면 회로를 덜 고쳐요"] }
    };
    const rescoped = await s.ok("set_project_scope", { projectId, scope: { ...seedScope, analysis: v2Analysis } });
    expect(s.text(rescoped)).toContain("새 항목 5개를 영역별 방의 작업 카드로 나눠 넣었어요");
    const v2Project = (await s.read(projectId))!;
    expect(gateState(v2Project)).toBe("started");
    expect(v2Project.scope!.analysis!.areas.find((x) => x.area === "sw")!.percent).toBe(55);
    const kept = v2Project.history!.filter((h) => h.field === "scope");
    expect(kept.length).toBeGreaterThan(0);
    expect((JSON.parse(kept.at(-1)!.snapshot) as { analysis: typeof v1Analysis }).analysis.chief.comment).toBe(v1Analysis.chief.comment);
    expect(v2Project.board!.cards.find((c) => c.title === "온도 보정")?.owner).toBe("sw");
    expect(scopeMarkdown(v2Project)).toContain("SW 소프트웨어: 55%");
    expect(s.text(before)).toContain("v1");
    expect(s.text(before)).toContain("100g 추 올리기");
    expect(s.text(before)).toContain("418.6");
    expect(before.structuredContent!.design.blueprint.components.length).toBeGreaterThan(0);
    expect(before.structuredContent!.issues.length).toBeGreaterThan(0);

    // 승인된 회로는 submit_circuit이 아니라 수정안으로 바꾼다(정당한 규칙)
    expect(await s.rejected("submit_circuit", { projectId, ...changed })).toContain("propose_design_change");
    const proposal = await s.ok("propose_design_change", { projectId, by: "hw", title: "보정 다시 하기 넣기", reason: "따뜻한 방에서 100g 추가 101.2g으로 나왔어요.", changes: { circuit: changed } });
    expect(s.text(proposal)).toContain("아직 적용되지 않았어요");
    const proposals = proposal.structuredContent!.designChanges as Array<{ id: string; status: string }>;
    const applied = await s.person(revisionPost, "revision", projectId, { action: "approve", proposalId: proposals.at(-1)!.id });
    expect(applied.status, JSON.stringify(applied.body).slice(0, 300)).toBe(200);
    expect((applied.body.project as LocalProject).build!.blueprint.firmware.behavior).toContain("다시 보정");

    // v2의 보정·측정: QA 결과는 비워졌고, 다시 재서 적는다. 테스트 결과에도 근거를 남긴다
    const qa2 = (await s.ok("get_qa", { projectId })).structuredContent!.qa as { items: Array<{ id: string; result?: unknown }>; issues: Array<{ id: string; itemId?: string; status: string }> };
    expect(qa2.items.find((i) => i.id === "cal-100g")!.result).toBeUndefined();
    const again = await s.ok("record_qa_result", { projectId, itemId: "cal-100g", value: 100.1, note: "다시 보정한 뒤" });
    expect(s.text(again)).toContain("통과");
    await s.ok("record_qa_result", { projectId, itemId: "cal-factor", status: "pass", value: 414.2, note: "v2에서 다시 잡은 값" });
    await s.ok("record_test_result", { projectId, caseId: "t2-cal", status: "pass", evidence: "100g 추 → 100.1g, 보정 계수 414.2 (시리얼 창)" });
    const issue = qa2.issues.find((x) => x.itemId === "cal-100g" && x.status === "open")!;
    await s.ok("resolve_qa_issue", { projectId, issueId: issue.id, status: "fixed", resolution: "다시 보정하는 동작을 넣고 100g 추로 다시 쟀어요." });
    const after = (await s.ok("get_project", { projectId })).structuredContent!;
    expect(after.release).toMatchObject({ version: 2, status: "building" });
    expect(s.failures).toEqual([]);
  });
});

describe("고친 것 하나씩", () => {
  it("새 위험 영역 세 가지가 있고, 영역마다 사람이 확인할 곳과 안전 항목이 있다", () => {
    for (const id of ["wearable", "recording", "accounts"]) {
      const d = (RISK_DOMAINS as Record<string, { label: string; safety: string[]; checkAt: string[] }>)[id];
      expect(d, id).toBeTruthy();
      expect(d.checkAt.length).toBeGreaterThanOrEqual(1);
      expect(d.safety.length).toBeGreaterThanOrEqual(3);
      // scopeSafety가 ": "로 id와 글을 나누므로 글 안에 ": "가 또 있으면 안 된다
      for (const line of d.safety) expect(line.split(": ").length, line).toBe(2);
    }
  });

  it("같은 부품 여러 개는 줄 합계로 비용에 들어가고, 일부만 가졌으면 가진 것으로 치지 않는다", () => {
    expect(moduleLineKRW({ estPriceKRW: 9000, qty: 6 })).toBe(54000);
    expect(moduleLineKRW({ estPriceKRW: 9000 })).toBe(9000);
    // 가격을 모르면 0원이 아니라 모름이다
    expect(moduleLineKRW({ estPriceKRW: null, qty: 6 })).toBeNull();
  });

  it("말랑한 제작 방법: 이름표·아이콘이 있고, 서버가 만들지 못하는 파일을 만든 척하지 않는다", () => {
    for (const m of ["print_flex", "soft_cast", "plastic_form"] as const) { expect(FAB_LABEL[m]).toBeTruthy(); expect(fabIcon(m)).not.toBe("🔧"); expect(SOFT_METHODS.has(m)).toBe(true); }
    expect(SOFT_METHODS.has("print_fdm")).toBe(false);
  });

  it("말랑한 주형과 두꺼운 판: 두께·공정이 빠지면 알리고, 갖추면 틀 파일과 전개도가 산출물에 들어간다", () => {
    const form = { summary: "손목 밴드", answers: [{ question: "크기", answer: "손목" }], shape: [{ name: "밴드", primitive: "box", size: [60, 30, 12], position: [0, 0, 0] }], features: [], internals: [], material: "말랑한 재료", updatedAt: "" };
    const project = { productForm: form } as unknown as LocalProject;
    const plan = (method: string, thicknessMm: number | null, process: string[]) => ({ regions: [region("band", "밴드", [0], method, { name: "재료", thicknessMm }, [], process)], environment: env({ skinContact: true, water: "splash" }), assemblyOrder: ["band"] }) as unknown as Parameters<typeof checkHousing>[0];
    // 말랑한 주형: 두께 없음·공정 한 줄 → 알린다
    expect(checkHousing(plan("soft_cast", null, ["붓기"]), project).warnings.join(" ")).toMatch(/1\.5mm 초과 6mm 이하|두께/);
    const cast = checkHousing(plan("soft_cast", 3, ["원형을 뽑아요", "틀을 만들어요", "재료를 섞어 부어요", "굳으면 꺼내요"]), project);
    expect(cast.problems).toEqual([]);
    expect(cast.warnings.join(" ")).toMatch(/피부/);
    expect(generatedKinds("soft_cast")).toEqual(["stl", "mold_plan", "mold_stl"]);
    // 두꺼운 판: 1.5mm 이하(얇은 시트 영역)와 6mm 초과는 알리고, 3mm는 그대로다
    expect(checkHousing(plan("plastic_form", 1, ["자르기", "굽히기"]), project).warnings.join(" ")).toMatch(/1\.5mm 초과 6mm 이하|두께/);
    expect(checkHousing(plan("plastic_form", 8, ["자르기", "굽히기"]), project).warnings.join(" ")).toMatch(/1\.5mm 초과 6mm 이하|두께/);
    expect(checkHousing(plan("plastic_form", 3, ["종이 본 뜨기", "자르기", "열로 굽히기"]), project).problems).toEqual([]);
    expect(generatedKinds("plastic_form")).toEqual(["dxf_unfold", "pdf_unfold"]);
    // 딱딱한 프린트의 벽 두께 규칙은 그대로다
    expect(checkHousing(plan("print_fdm", 0.8, ["뽑기"]), project).warnings.join(" ")).toMatch(/1\.2/);
  });

  it("XIAO ESP32S3의 D0~D5·D8~D10은 아날로그 입력이 되고 D6·D7은 안 된다", () => {
    const card = findCard("xiao-esp32s3-sense")!;
    const roles = (name: string) => card.pins.find((p) => p.name === name)!.roles;
    for (const name of ["D0", "D1", "D5", "D8", "D10"]) expect(roles(name), name).toContain("analog");
    for (const name of ["D6", "D7"]) expect(roles(name), name).not.toContain("analog");
  });

  it("여러 셀 전지 팩은 전용 충전기 항목이 붙고, 전원 갈래는 전지 쪽 전류로 환산된다", () => {
    const project = { build: { blueprint: { components: [{ ref: "BT1", type: "battery", valueOrModel: "리튬 전지 팩", reason: "", connection: "" }, { ref: "PI1", type: "computer", valueOrModel: "작은 컴퓨터", reason: "", connection: "" }], nets: [] } } } as unknown as LocalProject;
    const input = { source: { kind: "battery" as const, voltage: 7.4, capacityMah: 2000, cells: 2 }, regulatorEfficiency: 0.9, derating: 0.8, rails: [{ name: "컴퓨터", voltage: 5, from: "5V 강압 모듈", refs: ["PI1"] }], modes: [{ name: "켜짐", dutyPct: 100, loads: [{ ref: "PI1", currentMa: 1000, basis: "assumed" as const }] }] };
    expect(checkPower(input, project)).toEqual([]);
    const power = computePower(input, project);
    // 5V 1000mA → 7.4V 전지에서 1000 × 5 ÷ 7.4 ÷ 0.9 ≈ 751mA (그냥 더하면 1111mA로 틀린다)
    expect(power.result.avgCurrentMa).toBeGreaterThan(740);
    expect(power.result.avgCurrentMa).toBeLessThan(760);
    expect(power.result.railWarnings.join(" ")).toMatch(/전용 충전기/);
    expect(requiredSafety({ ...project, power } as LocalProject).map((r) => r.id)).toContain("pack-balance");
    // 없는 부품을 갈래에 넣으면 받지 않는다
    expect(checkPower({ ...input, rails: [{ name: "x", voltage: 5, from: "y", refs: ["ZZ9"] }] }, project).join(" ")).toContain("ZZ9");
    // 전지 용량을 모르면 시간은 모름으로 남는다
    const unknown = computePower({ ...input, source: { ...input.source, capacityMah: null } }, project);
    expect(unknown.result.hours).toBeNull();
  });

  it("AI에게 주는 안내문과 화면 글에 소유자의 개인 프로젝트 이름이 새로 들어가지 않았다", async () => {
    const guide = s5text(await callTool("dalgeurak_guide", {}, { user: (await createUser("안내 읽기", false)).user, dashboardUrl: "https://forge.example/" }));
    for (const word of ["몸에 붙이는", "print_flex", "units", "rails", "보정 계수"]) expect(guide, word).toContain(word);
    expect(JSON.stringify(RISK_DOMAINS)).not.toMatch(/\uC0AC\uB9CC\uB2E4|S[a]mantha/i);
    for (const file of ["lib/housing.ts", "lib/power.ts", "lib/safety.ts", "lib/tools/scope-tools.ts", "lib/tools/qa-tools.ts", "lib/plan-cost.ts", "lib/provisional.ts", "lib/checkers/print.ts", "lib/checkers/tolerance.ts", "lib/checkers/wiring.ts"]) {
      expect(await readFile(path.join(__dirname, "..", "apps", "web", file), "utf8"), file).not.toMatch(/\uC0AC\uB9CC\uB2E4|S[a]mantha/i);
    }
    expect(SERVER_INSTRUCTIONS.length).toBeGreaterThan(100);
    expect(INSTRUCTION_NOTE.length).toBeGreaterThan(10);
  });
});
