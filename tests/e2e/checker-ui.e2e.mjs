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
async function open(projectId, fileRe, shot, expectRe) {
  const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 }, deviceScaleFactor: 2 })).newPage();
  await page.goto(`${base}/u/${linkToken}?p=${projectId}`);
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Escape").catch(() => {});
  await page.getByRole("button", { name: /^파일/ }).first().click();
  const card = page.locator("article, li, section, div").filter({ hasText: fileRe }).filter({ has: page.getByRole("button", { name: "보기" }) }).last();
  await card.getByRole("button", { name: "보기" }).first().click();
  const panel = page.locator("section[aria-label='설계 검사']");
  await panel.waitFor({ timeout: 30000 });
  const text = await panel.innerText();
  must(expectRe.test(text), `${shot}: ${expectRe}`);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/${shot}-page.png` });
  // 작업대는 스스로 스크롤하는 칸이라, 화면보다 긴 블록은 화면을 늘려서 블록마다 찍는다
  const blocks = panel.locator(":scope > div");
  for (let i = 0; i < await blocks.count(); i++) {
    const h = (await blocks.nth(i).boundingBox())?.height ?? 800;
    await page.setViewportSize({ width: 1400, height: Math.min(9000, Math.ceil(h) + 400) });
    await blocks.nth(i).scrollIntoViewIfNeeded();
    await blocks.nth(i).screenshot({ path: `${shots}/${shot}-${i + 1}.png` });
  }
  await page.context().close();
  return text;
}

try {
  await open(finalId, /circuit-plan\.md/, "1-circuit-sam", /U1\.G7[\s\S]*출처를 확인하지 못한 기준[\s\S]*건너뛴 검사\(자료 없음\) 4/);
  await open(finalId, /하우징\.md/, "2-housing-sam", /3D 프린트 검사[\s\S]*건너뛴 검사\(자료 없음\)[\s\S]*공차 검사/);
  await open(firstId, /하우징\.md/, "3-housing-first-design", /설계상 틈이 0이에요[\s\S]*붙잡아 주는 것이 없어요[\s\S]*검사기는 '막힘'으로 봤지만/);
  await open(firstId, /정밀목업\.json/, "4-mockup-first-design", /3D 프린트 검사/);
  log("캡처:", shots);
} finally {
  await browser.close();
}
