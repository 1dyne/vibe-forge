// 사용자 흐름 점검: 처음 가입한 비개발자가 되어 끝까지 눌러 본다 (APP_MODE=mock, 유료 호출 없음).
// 가입 → 아이디어(온보딩 쪽지, 추천 프로젝트 포함) → 조립 설명서 받기 → 첫 대화(급·블록·링크·영수증)
// → 회로·목업 확인과 승인 → 대장간 → 조립 가이드·3D 작업대 → 펌웨어 올리기 화면 → 테스트
// → QA 켜기·답하기·문제 적기 → 완성 → v2 시작. 데스크톱(1280)과 휴대폰(390)에서 캡처한다.
// 가입은 구글만 열려 있어 실제 가입은 할 수 없다: 가입 화면만 찍고, 참여자는 운영자 초대로 만든다.
// 데이터가 필요한 곳(테스트 계획·팀·영수증)은 사만다 시드와 같은 도구 호출(MCP)로 채운다.
//
// 쓰는 법: APP_MODE=mock APP_PASSWORD=… SESSION_SECRET=… 로 개발 서버를 띄우고
//   SESSION_SECRET=… node tests/e2e/flow-audit.e2e.mjs http://localhost:3100 <APP_PASSWORD> docs/flow-audit
import { createHmac } from "node:crypto";
import { mkdir, readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [base = "http://localhost:3100", password = process.env.APP_PASSWORD, shots = "docs/flow-audit"] = process.argv.slice(2);
const secret = process.env.SESSION_SECRET;
const only = process.env.ONLY; // desktop | mobile
await mkdir(shots, { recursive: true });
const log = (...a) => console.log("•", ...a);
const seedFile = JSON.parse(await readFile(path.join(import.meta.dirname, "..", "..", "apps", "web", "lib", "bench", "sam-seed.json"), "utf8"));

const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
if (!opCookie) throw new Error("운영자 로그인 실패");

async function participant(name) {
  const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name, webAi: true }) })).json();
  const dash = new URL(invited.dashboardUrl);
  const token = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
  const cookie = `dalgeurak_session=u.${token}`;
  // 온보딩(/find)이 만드는 것과 같은 서명된 쪽지. 닮은 공개 프로젝트(refs)도 함께 온다
  const body = Buffer.from(JSON.stringify({ idea: "작은 부품을 올리면 무게로 개수를 세 주는 저울", kind: "hardware", sentence: "무게를 재서 휴대폰으로 보내요.", fireId: null, fireName: null, forgeId: null, refs: ["hydration-device-oled-ir"], at: Date.now() })).toString("base64url");
  const seed = `${body}.${createHmac("sha256", secret).update(`find-seed:${body}`).digest("base64url")}`;
  const made = await (await fetch(`${base}/api/me/seed`, { method: "POST", headers: { cookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ seed }) })).json();
  return { id: invited.user.id, token, cookie, projectId: made.projectId };
}
let rpc = 0;
async function mcp(user, name, args) {
  const r = await (await fetch(`${base}/api/mcp/${user.token}`, { method: "POST", headers: { "content-type": "application/json", accept: "application/json, text/event-stream" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++rpc, method: "tools/call", params: { name, arguments: args } }) })).json();
  if (r.result?.isError) log(`도구 거절 ${name}:`, r.result.content[0].text.slice(0, 200));
  return r.result;
}
const seedArgs = (tool, id) => JSON.parse(JSON.stringify(seedFile.calls.find((c) => c.tool === tool).args).replaceAll("$PROJECT", id));
async function act(user, body) {
  const r = await fetch(`${base}/api/projects/${user.projectId}/workflow`, { method: "POST", headers: { cookie: user.cookie, origin: base, "content-type": "application/json" }, body: JSON.stringify(body) });
  if (!r.ok) log(`workflow ${body.action} → ${r.status}`, (await r.text()).slice(0, 200));
  return r;
}

const browser = await chromium.launch();
const findings = [];
for (const [label, viewport] of [["desktop", { width: 1280, height: 860 }], ["mobile", { width: 390, height: 844 }]]) {
  if (only && only !== label) continue;
  const user = await participant(`흐름 점검 ${label}`);
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await context.addCookies([{ name: "dalgeurak_session", value: user.cookie.split("=")[1], url: base }]);
  const page = await context.newPage();
  page.on("pageerror", (e) => log("pageerror:", e.message));
  let n = 0;
  async function shot(name, note = "") {
    n += 1;
    const file = `${shots}/${label}-${String(n).padStart(2, "0")}-${name}.png`;
    await page.waitForTimeout(700);
    await page.screenshot({ path: file });
    const overflow = await page.evaluate(() => {
      const w = document.documentElement.clientWidth;
      const wide = [...document.querySelectorAll("body *")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > w + 2 && getComputedStyle(el).position !== "fixed"; }).slice(0, 3).map((el) => `${el.tagName.toLowerCase()}.${String(el.className).split(" ")[0]}`);
      return { scroll: document.documentElement.scrollWidth > w + 2, wide };
    });
    if (overflow.scroll) findings.push(`${label} ${name}: 가로 넘침 (${overflow.wide.join(", ")})`);
    log(file, note, overflow.scroll ? `⚠ 가로 넘침 ${overflow.wide.join(", ")}` : "");
  }
  async function step(name, fn) { try { await fn(); } catch (e) { findings.push(`${label} ${name}: 실패 ${e.message.split("\n")[0]}`); log(`✗ ${name}`, e.message.split("\n")[0]); await shot(`${name}-실패`).catch(() => {}); } }
  // 휴대폰에서는 파일 화면이 대화를 덮는다: 사람처럼 '대화로'(파일 화면) 또는 '×'(작업대·파일 목록)로 대화에 돌아온다
  const toChat = async () => {
    for (const name of ["대화로", "작업대 접기", "닫기"]) { const b = page.getByRole("button", { name, exact: true }).first(); if (await b.isVisible().catch(() => false)) { await b.click(); await page.waitForTimeout(400); } }
  };
  const openItem = async (label) => {
    if (label !== "QA") await toChat();
    const back = page.getByRole("button", { name: "← 작업대" }).first();
    if (await back.isVisible().catch(() => false)) await back.click();
    if (!(await page.locator(".ft-view").first().isVisible().catch(() => false))) await page.getByRole("button", { name: /^파일/ }).first().click({ timeout: 8000 });
    const row = page.locator(".ft-version", { hasText: label }).first();
    await row.scrollIntoViewIfNeeded({ timeout: 8000 }); await row.getByRole("button", { name: "보기" }).click({ timeout: 8000 });
    await page.waitForTimeout(800);
  };
  const reopen = async () => { await page.goto(`${base}/?p=${user.projectId}`); await page.waitForTimeout(2000); };
  const click = async (text, opts = {}) => { if (viewport.width < 600 && !["QA 체크리스트 켜기"].includes(text)) await toChat(); const el = page.getByRole(opts.role ?? "button", { name: text, exact: opts.exact ?? false }).first(); await el.scrollIntoViewIfNeeded(); await el.click({ timeout: 8000 }); };

  await step("가입", async () => { await page.goto(`${base}/join`); await shot("가입-화면"); });
  await step("아이디어", async () => {
    await page.goto(`${base}/?p=${user.projectId}`);
    await page.getByText("내 조립 설명서를 받아 볼까요?").waitFor({ timeout: 60_000 });
    await shot("아이디어-첫화면", "처음 들어온 화면(둘러보기 포함)");
    // 처음 오는 사람의 둘러보기는 한 번 찍고 닫는다. 이후로는 열리지 않게 한다
    await context.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch {} });
    await page.goto(`${base}/?p=${user.projectId}`);
    await page.getByText("내 조립 설명서를 받아 볼까요?").waitFor({ timeout: 60_000 });
    await shot("아이디어-조립설명서-카드");
  });
  await step("조립 설명서", async () => {
    await click("내 조립 설명서 받기");
    await page.getByText("예시 조립 설명서를 채웠어요").first().waitFor({ timeout: 120_000 });
    await shot("조립설명서-받음");
  });
  // 첫 대화의 영수증을 보이게: 예산을 적게 넣고 영수증이 있는 설계도로 다시 저장
  await step("첫 대화 데이터", async () => {
    await mcp(user, "set_maker_profile", { ...seedArgs("set_maker_profile", user.projectId), budgetKRW: 30000 });
    const plan = seedArgs("set_build_plan", user.projectId);
    plan.plan.modules = plan.plan.modules.map((m, i) => ({ ...m, estPriceKRW: [19800, 4500, 9900, 1200][i] ?? 1000, grade: "lowest" }));
    plan.plan.cost = { options: ["예산을 4만 원으로 올리면 모두 살 수 있어요", "받침대를 기성 상자로 바꾸면 5천 원이 줄어요"], marginNote: "", priceBand: "lowest", receipt: [
      { item: "M5Stack ATOMS3 Lite", kind: "part", amountKRW: 19800, why: "무게를 읽고 블루투스로 보내는 두뇌", required: true },
      { item: "HX711 앰프 모듈", kind: "part", amountKRW: 4500, why: "로드셀의 아주 작은 신호를 키워요", required: true },
      { item: "5kg 바형 로드셀", kind: "part", amountKRW: 9900, why: "무게를 재는 센서 자체예요", required: true },
      { item: "3D 출력 대행 (몸통·받침)", kind: "service", amountKRW: 8000, why: "프린터가 없을 때 출력 대행", required: false, swap: { to: "기성 플라스틱 상자", saveKRW: 5000, lose: "로드셀 고정이 덜 단단해요" } }
    ] };
    await mcp(user, "set_build_plan", plan);
    await reopen();
  });
  await step("첫 대화 화면", async () => {
    await openItem("첫대화");
    await shot("첫대화-급안내");
    await page.locator(".scope-block").first().scrollIntoViewIfNeeded(); await shot("첫대화-기능블록");
    await page.locator(".scope-option").nth(1).click(); await page.waitForTimeout(800);
    await page.locator(".scope-ref").first().scrollIntoViewIfNeeded(); await shot("첫대화-참고링크");
    await page.locator(".receipt").first().scrollIntoViewIfNeeded(); await shot("첫대화-영수증");
  });
  await step("회로 확인", async () => {
    await openItem("circuit"); await shot("회로");
  });
  await step("목업 확인", async () => {
    await openItem("완성품"); await shot("완성품-미리보기");
  });
  await step("회로 승인", async () => { await click("회로 방향 승인"); await page.waitForTimeout(2500); await shot("회로-승인-뒤"); });
  await step("3D 승인", async () => { await click("3D 방향 승인"); await page.waitForTimeout(2500); await shot("3D-승인-뒤"); });
  await step("대장간 준비", async () => {
    for (const tool of ["set_test_plan", "set_team"]) await mcp(user, tool, seedArgs(tool, user.projectId));
    const p = (await (await fetch(`${base}/api/projects`, { headers: { cookie: user.cookie } })).json()).projects.find((x) => x.id === user.projectId);
    for (const i of p.safety?.items ?? []) if (i.status === "risk" && !i.ackAt) await act(user, { action: "safety_ack", itemId: i.id });
    await reopen();
    await shot("대장간-입장-전");
  });
  await step("대장간 입장", async () => { await click("대장간 입장"); await page.waitForTimeout(2500); await shot("대장간"); });
  await step("조립 가이드", async () => { await openItem("조립가이드"); await shot("조립가이드"); });
  await step("3D 작업대", async () => {
    const link = page.getByText("3D 작업대에서 따라 하기").first();
    await link.scrollIntoViewIfNeeded();
    const [popup] = await Promise.all([context.waitForEvent("page", { timeout: 4000 }).catch(() => null), link.click()]);
    const bench = popup ?? page;
    await bench.waitForTimeout(4000);
    await bench.screenshot({ path: `${shots}/${label}-${String(++n).padStart(2, "0")}-3D작업대.png` });
    log("3D 작업대 캡처", bench.url());
    if (popup) await popup.close(); else await page.goBack();
  });
  await step("펌웨어 올리기", async () => {
    await reopen(); await openItem("테스트");
    await shot("테스트-펌웨어올리기");
    await page.locator(".test-case").first().scrollIntoViewIfNeeded().catch(() => {}); await shot("테스트-결과적기");
  });
  await step("QA", async () => {
    await openItem("QA"); await shot("QA-끔");
    await click("QA 체크리스트 켜기"); await page.waitForTimeout(1500);
    await shot("QA-켬");
  });
  await step("QA 답하기", async () => {
    const p = (await (await fetch(`${base}/api/projects`, { headers: { cookie: user.cookie } })).json()).projects.find((x) => x.id === user.projectId);
    const items = p.qa?.items ?? [];
    for (const [i, item] of items.entries()) {
      const status = i === 0 ? "fail" : "pass";
      const r = await fetch(`${base}/api/projects/${user.projectId}/qa`, { method: "POST", headers: { cookie: user.cookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ action: "result", itemId: item.id, status, ...(item.measure ? { value: item.measure.min ?? 0 } : {}), note: i === 0 ? "값이 0.1g 자리에서 흔들려요" : "" }) });
      if (!r.ok) log("qa result", r.status, (await r.text()).slice(0, 160));
    }
    await reopen(); await openItem("QA"); await shot("QA-답함");
  });
  await step("문제 적기", async () => {
    const b = page.locator("#workbench-panel").getByRole("button", { name: /문제 적기/ }).first();
    await b.scrollIntoViewIfNeeded(); await b.click({ timeout: 8000 }); await page.waitForTimeout(800);
    await shot("문제적기-창");
    await page.keyboard.press("Escape").catch(() => {});
  });
  await step("완성", async () => {
    const b = page.getByRole("button", { name: /^완성/ }).first();
    await b.scrollIntoViewIfNeeded(); await shot("완성-전");
    await b.click({ timeout: 8000 }); await page.waitForTimeout(1500);
    const confirm = page.getByRole("button", { name: /완성할게요|완성하기|네/ }).first();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await page.waitForTimeout(1500); await shot("완성-뒤");
  });
  await step("v2 시작", async () => {
    const b = page.getByRole("button", { name: /v2|다음 버전/ }).first();
    await b.scrollIntoViewIfNeeded(); await b.click({ timeout: 8000 }); await page.waitForTimeout(800);
    const confirm = page.getByRole("button", { name: /시작|네/ }).first();
    if (await confirm.isVisible().catch(() => false)) await confirm.click();
    await page.waitForTimeout(1500); await shot("v2-시작-뒤");
  });
  await context.close();
}
await browser.close();
console.log("\n발견:\n" + (findings.length ? findings.map((f) => `- ${f}`).join("\n") : "- 없음"));
