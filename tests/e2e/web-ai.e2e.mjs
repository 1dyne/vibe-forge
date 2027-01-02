// 웹 안의 AI 화면 흐름 (APP_MODE=mock: 유료 호출 없이 가짜 모델이 답한다).
// 1. 온보딩에서 온 아이디어 프로젝트 → 대장이 아이디어를 정리한다 → '설계 받기' → 형태·설계도·회로·하우징·조립 가이드가 찬다
//    (예전의 "내 조립 설명서를 받아 볼까요?" 카드는 대장간 화면에서 없어졌다. 지금은 이 단추 하나로 시작한다)
// 2. 대화 아래의 연습 모드 표시
// 3. 내 계정 → AI 연결: 쓰는 길과 잔액 줄
// 4. 잔액이 0일 때: 턴을 시작하지 않고 한 줄과 갈 곳을 보인다. 쓴 말은 입력칸에 남는다
// 5. /admin: 전체 지출과 잔액 더하기
// 데스크톱(1280px)과 휴대폰(390px)에서 캡처한다.
//
// 쓰는 법: APP_MODE=mock APP_PASSWORD=… SESSION_SECRET=… 로 개발 서버를 띄우고
//   SESSION_SECRET=… node tests/e2e/web-ai.e2e.mjs http://localhost:3100 <APP_PASSWORD> docs/web-ai-stills
import { createHmac } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [base = "http://localhost:3100", password = process.env.APP_PASSWORD, shots = "docs/web-ai-stills"] = process.argv.slice(2);
const secret = process.env.SESSION_SECRET;
await mkdir(shots, { recursive: true });
const log = (...a) => console.log("•", ...a);
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); log("확인:", msg); };

// ── 준비: 운영자 로그인 → 웹 AI가 켜진 참여자 → 온보딩 쪽지로 첫 프로젝트 ──
const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
async function participant(name) {
  const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name, webAi: true }) })).json();
  const dash = new URL(invited.dashboardUrl);
  const token = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
  const cookie = `dalgeurak_session=u.${token}`;
  // 온보딩(/find)이 만드는 것과 같은 서명된 쪽지
  const body = Buffer.from(JSON.stringify({ idea: "화분 흙이 마르면 알려 주는 작은 장치", kind: "hardware", sentence: "흙의 물기를 재서 마르면 불빛으로 알려 줘요.", fireId: null, fireName: null, forgeId: null, at: Date.now() })).toString("base64url");
  const seed = `${body}.${createHmac("sha256", secret).update(`find-seed:${body}`).digest("base64url")}`;
  const made = await (await fetch(`${base}/api/me/seed`, { method: "POST", headers: { cookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ seed }) })).json();
  must(made.projectId, `${name}: 온보딩 아이디어로 프로젝트`);
  return { id: invited.user.id, token, cookie, projectId: made.projectId };
}

const browser = await chromium.launch();
async function pageFor(user, viewport) {
  const context = await browser.newContext({ viewport, deviceScaleFactor: 2 });
  await context.addCookies([{ name: "dalgeurak_session", value: user.cookie.split("=")[1], url: base }]);
  // 처음 오는 사람의 화면 둘러보기는 이 흐름에서 건너뛴다
  await context.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch {} });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  return page;
}

for (const [label, viewport] of [["desktop", { width: 1280, height: 860 }], ["mobile", { width: 390, height: 844 }]]) {
  const user = await participant(`웹 AI ${label}`);
  const page = await pageFor(user, viewport);
  await page.goto(`${base}/?p=${user.projectId}`);
  // 첫 화면을 열면 온보딩의 아이디어가 대장에게 가고, 정리가 끝나면 '설계 받기'가 열린다
  const start = page.locator('button[data-call="primary"]', { hasText: "설계 받기" });
  await start.waitFor({ timeout: 60_000 });
  await page.getByText("연습 모드").first().waitFor({ timeout: 20_000 });
  await page.screenshot({ path: `${shots}/${label}-1-design-button.png` });
  const fresh = (await (await fetch(`${base}/api/projects`, { headers: { cookie: user.cookie } })).json()).projects.find((x) => x.id === user.projectId);
  must(fresh.scope?.analysis && !fresh.productForm && !fresh.build, `${label}: 아이디어 정리가 먼저고, 누르기 전에는 설계를 만들지 않는다`);

  await start.click();
  await page.getByText("예시 설계(재고 저울)를 넣었어요").first().waitFor({ timeout: 90_000 });
  await page.waitForTimeout(1500);
  await page.screenshot({ path: `${shots}/${label}-2-instruction-done.png` });
  const project = await (await fetch(`${base}/api/projects`, { headers: { cookie: user.cookie } })).json();
  const p = project.projects.find((x) => x.id === user.projectId);
  must(p.productForm && p.buildPlan && p.build?.blueprint && p.housing && p.assembly?.steps?.length, `${label}: 형태·설계도·회로·하우징·조립 가이드가 프로젝트에 들어감`);
  must(p.liveStatus?.plan?.length === 5 && p.liveStatus.plan.every((s) => s.status === "done"), `${label}: 진행 표시에 조립 설명서 다섯 조각이 다 됨`);
  must(!(await start.count()), `${label}: 설계가 나온 뒤에는 '설계 받기' 단추가 사라짐`);

  // 내 계정 → AI 연결
  await page.goto(`${base}/?p=${user.projectId}&open=ai`);
  await page.getByRole("heading", { name: "답하는 AI" }).waitFor({ timeout: 30_000 });
  await page.locator(".ai-balance").getByText(/잔액/).first().waitFor();
  await page.locator(".ai-lines summary").click().catch(() => {});
  await page.screenshot({ path: `${shots}/${label}-3-account-path.png`, fullPage: false });
  must(true, `${label}: 내 계정의 답하는 AI와 잔액 줄`);

  // 잔액 0 → 막고 두 길 안내
  const r = await fetch(`${base}/api/admin/users/${user.id}/credit`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ usd: -1, note: "e2e: 잔액 비우기" }) });
  must(r.ok, `${label}: 운영자가 잔액을 0으로`);
  await page.goto(`${base}/?p=${user.projectId}`);
  const box = page.getByLabel("채팅 메시지");
  await box.waitFor({ timeout: 30_000 });
  await box.fill("이어서 해 주세요");
  await box.press("Enter");
  await page.getByText("잔액 없음").first().waitFor({ timeout: 20_000 });
  must(await page.getByRole("button", { name: "요금 보기" }).first().isVisible(), `${label}: 잔액이 없으면 갈 곳(요금 보기)을 준다`);
  must((await box.inputValue()) === "이어서 해 주세요", `${label}: 보내지 못한 말은 입력칸에 남는다`);
  await page.screenshot({ path: `${shots}/${label}-4-credit-exhausted.png` });
  must(true, `${label}: 잔액 부족 안내`);
  await page.context().close();
}

// 운영자 화면
const admin = await browser.newContext({ viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2 });
await admin.addCookies([{ name: opCookie.split("=")[0], value: opCookie.split("=").slice(1).join("="), url: base }]);
const ap = await admin.newPage();
await ap.goto(`${base}/admin`);
await ap.getByText("웹 안의 AI 지출").waitFor({ timeout: 30_000 });
await ap.getByText("잔액").first().waitFor();
await ap.screenshot({ path: `${shots}/desktop-5-admin.png`, fullPage: true });
must(true, "운영자 화면의 지출과 잔액 더하기");
await browser.close();
log("끝");
