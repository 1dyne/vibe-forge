// 작업대의 설계 검사(검사기 3종) 화면을 캡처한다: 회로 · 하우징 · 정밀 목업.
//
// 프로젝트 둘을 만든다.
// - 사만다(최종): 시드 그대로. 회로 화면에 G7 접지 경고, 하우징 화면에 프린트·공차와 건너뛴 검사.
// - 사만다(처음 설계): 받침대를 테이프가 아니라 보드 밑 슬롯에 끼우던 때(cc4ff63 이전). 정밀 목업도 넣는다.
//
// 쓰는 법: 개발 서버를 APP_PASSWORD와 함께 띄우고
//   node tests/e2e/checker-ui.e2e.mjs http://localhost:3100 <APP_PASSWORD> docs/checker-ui-stills
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [base = "http://localhost:3100", password = process.env.APP_PASSWORD, shots = "docs/checker-ui-stills"] = process.argv.slice(2);
await mkdir(shots, { recursive: true });
const log = (...a) => console.log("•", ...a);
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); log("확인:", msg); };

const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "검사기 화면" }) })).json();
const dash = new URL(invited.dashboardUrl);
const linkToken = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
let n = 0;
const tool = async (name, args) => (await (await fetch(`${base}/api/mcp/${linkToken}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) })).json()).result;
const seed = JSON.parse(await readFile(path.resolve("apps/web/lib/bench/sam-seed.json"), "utf8"));

async function load(name, edit) {
  let id = "";
  for (const call of seed.calls) {
    const args = JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id));
    if (call.tool === "create_project") args.plan.projectName = name;
    edit?.(call.tool, args);
    const r = await tool(call.tool, args);
    if (r.isError) throw new Error(`${call.tool}: ${r.content[0].text}`);
    if (call.tool === "create_project") id = r.structuredContent.id;
    // 사람이 아이디어 정리를 보고 '빌드 시작'을 누른다 (그 전에는 설계 도구가 거절된다)
    if (call.tool === "set_project_scope") must((await fetch(`${base}/api/projects/${id}/workflow`, { method: "POST", headers: { "content-type": "application/json", origin: base, cookie: `dalgeurak_session=u.${linkToken}` }, body: JSON.stringify({ action: "build_start" }) })).status === 200, "빌드 시작 누르기");
  }
  return id;
}

const finalId = await load("사만다 (최종)");
const firstId = await load("사만다 (처음 설계)", (tool, args) => {
  if (tool !== "set_housing_plan") return;
  const ped = args.plan.regions.find((r) => r.id === "ped");
  ped.join = [{ to: "body", method: "slot", detail: "보드 한쪽 밑에 끼움 (cc4ff63 이전)" }];
  delete ped.easy;
});
// 처음 설계의 정밀 목업: 몸통(속 빈 상자)·받침대·보드. 벽 두께와 USB 구멍이 프린트 검사로 간다.
const mock = await tool("set_precise_mockup", { projectId: firstId, mockup: {
  title: "사만다 처음 설계", summary: "몸통·받침대·보드만 실제 치수로 놓았어요.",
  parts: [
    { id: "body", name: "몸통", group: "housing", basis: "design", solids: [{ shape: "hollowBox", size: [88, 58, 21], at: [0, 0, 0], wall: 2, floor: 2, openings: [{ wall: "front", offset: 0, bottom: 14, width: 13, height: 6 }] }] },
    { id: "ped", name: "받침대", group: "housing", basis: "design", solids: [{ shape: "box", size: [15.5, 24, 6.8], at: [-4.25, 14.5, 2] }] },
    { id: "atom", name: "ATOMS3 Lite", group: "measured", basis: "measured", catalogId: "m5stack-atoms3-lite", solids: [{ shape: "box", size: [24, 24, 9.5], at: [0, 14.5, 8.8] }] }
  ],
  mates: [["ped", "atom"]]
} });
must(!mock.isError, `정밀 목업 저장${mock.isError ? `: ${mock.content[0].text}` : ""}`);

const browser = await chromium.launch();
const SIZES = { desktop: { width: 1400, height: 1000 }, phone: { width: 390, height: 844 } };
const TECH = /ped-in-body|fit-clearance|fit-retention|ground-via-gpio|process\.|bedMm|nozzleMm|sizeMm|mesh-/;

async function open(projectId, fileRe, shot, expectRe, device = "desktop") {
  const size = SIZES[device];
  const page = await (await browser.newContext({ viewport: size, deviceScaleFactor: 2 })).newPage();
  await page.goto(`${base}/u/${linkToken}?p=${projectId}`);
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Escape").catch(() => {});
  await page.getByRole("button", { name: /^파일/ }).first().click();
  const card = page.locator("article, li, section, div").filter({ hasText: fileRe }).filter({ has: page.getByRole("button", { name: "보기" }) }).last();
  await card.getByRole("button", { name: "보기" }).first().click();
  const panel = page.locator("section[aria-label='설계 검사']");
  await panel.waitFor({ timeout: 30000 });
  const folded = await panel.innerText();
  must(expectRe.test(folded), `${shot}-${device}: ${expectRe}`);
  must(!TECH.test(folded), `${shot}-${device}: 접힌 화면에 규칙 id·필드 이름이 없어요`);
  must(!/을\(를\)|이\(가\)|은\(는\)|와\(과\)/.test(folded), `${shot}-${device}: 조사가 이름에 맞게 붙었어요`);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/${shot}-${device}-screen.png` });
  // 작업대는 스스로 스크롤하는 칸이라, 패널 전체를 찍을 때는 화면을 패널 높이만큼 늘린다
  const shoot = async (name) => {
    const h = (await panel.boundingBox())?.height ?? 800;
    await page.setViewportSize({ width: size.width, height: Math.min(9000, Math.ceil(h) + 300) });
    await panel.scrollIntoViewIfNeeded();
    await panel.screenshot({ path: `${shots}/${shot}-${device}-${name}.png` });
    return h;
  };
  const h = await shoot("folded");
  log(`${shot}-${device}: 접힌 패널 높이 ${Math.round(h)}px (화면 ${size.height}px)`);
  // 접어 둔 것(알아 두면 좋아요·확인하지 못한 것·자세히 보기)을 모두 펼친다
  await panel.evaluate((el) => el.querySelectorAll("details").forEach((d) => { if (!d.querySelector(":scope > summary")?.textContent?.includes("숫자로 보기")) d.open = true; }));
  const opened = await panel.innerText();
  must(!/ped-in-body|ground-via-gpio|process\.|bedMm|nozzleMm/.test(opened), `${shot}-${device}: 펼친 화면에도 id·필드 이름이 없어요`);
  await shoot("open");
  await page.context().close();
  return opened;
}

try {
  for (const device of ["desktop", "phone"]) {
    const circuit = await open(finalId, /circuit-plan\.md/, "1-circuit-sam", /고쳐야 저장돼요 0 · 한 번 봐 주세요 1 · 확인하지 못했어요 3[\s\S]*출처를 확인하지 못한 기준[\s\S]*U1\.G7/, device);
    // 2026-12-07: HX711 카드에 데이터시트 전류(1.5mA)가 들어가, 전원 핀 전류 검사가 돌고 추정 오프셋이 카드 값으로 어림된다.
    must(/추정: GND가 약 27mV 떠 있을 수 있어요/.test(circuit) && /로드셀에 흐르는 전류 등\)가 있으면 더 커져요/.test(circuit), `1-circuit-sam-${device}: 추정 오프셋과 '카드에 없는 부하' 안내가 보여요`);
    await open(finalId, /하우징\.md/, "2-housing-sam", /고쳐야 저장돼요 0 · 한 번 봐 주세요 2 · 확인하지 못했어요 \d+[\s\S]*앞쪽 띠를 몸통에 끼우는 자리[\s\S]*이렇게 고쳐요/, device);
    await open(firstId, /하우징\.md/, "3-housing-first-design", /같은 자리에서 나온 것[\s\S]*받침대를 몸통에 끼우는 자리[\s\S]*설계상 틈이 0이에요[\s\S]*붙잡아 주는 것이 없어요[\s\S]*받침대가 ATOMS3 Lite 밑에 들어가지 않아요[\s\S]*이렇게 고쳐요[\s\S]*자리를 잡아 주는 턱/, device);
    await open(firstId, /정밀목업\.json/, "4-mockup-first-design", /설계 검사/, device);
  }
  log("캡처:", shots);
} finally {
  await browser.close();
}
