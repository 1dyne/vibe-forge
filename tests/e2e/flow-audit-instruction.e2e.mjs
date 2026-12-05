// 사용자 흐름 점검 2: P2의 "내 조립 설명서"(/instruction)를 거쳐 대장간에 도착하는 두 길 (APP_MODE=mock).
// 가입 직후(온보딩 쪽지) → /instruction → 만들기 → "바꾸고 싶어요" → 대장간(완성품 칸, 둘러보기는 미룸)
//                                              → "이대로 만들게요" → 승인하고 시작하기 → 대장간
// 앞부분(초대·쪽지·도구 호출)은 flow-audit.e2e.mjs와 같다.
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
  for (const route of ["change", "asis", "step"]) {
    const user = await participant(`설명서 ${label} ${route}`);
    const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
    await context.addCookies([{ name: "dalgeurak_session", value: user.cookie.split("=")[1], url: base }]);
    const page = await context.newPage();
    page.on("pageerror", (e) => log("pageerror:", e.message));
    let n = 0;
    const shot = async (name) => { n += 1; const file = `${shots}/instruction-${label}-${route}-${String(n).padStart(2, "0")}-${name}.png`; await page.waitForTimeout(700); await page.screenshot({ path: file }); const wide = await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth + 2); if (wide) findings.push(`${label} ${route} ${name}: 가로 넘침`); log(file, wide ? "⚠ 가로 넘침" : ""); };
    const step = async (name, fn) => { try { await fn(); } catch (e) { findings.push(`${label} ${route} ${name}: 실패 ${e.message.split("\n")[0]}`); log(`✗ ${name}`, e.message.split("\n")[0]); await shot(`${name}-실패`).catch(() => {}); } };
    if (route === "step") {
      // 스스로 "하나씩 정하며 만들게요"를 고른 사람: 조립 설명서 카드 대신 대화형 체크리스트로
      await context.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch {} });
      await step("하나씩 정하며 만들게요", async () => {
        await page.goto(`${base}/?p=${user.projectId}`); await page.getByText("내 조립 설명서를 받아 볼까요?").waitFor({ timeout: 60000 });
        await shot("대장간-기본-조립설명서-카드");
        await page.getByRole("button", { name: "하나씩 정하며 만들게요" }).first().click(); await page.waitForTimeout(2500);
        await shot("하나씩-체크리스트");
        if (!(await page.getByText("체크리스트 작성하기").count())) findings.push(`${label} 하나씩: 체크리스트 카드가 안 보임`);
      });
      await context.close();
      continue;
    }
    await step("설명서 첫 화면", async () => { await page.goto(`${base}/instruction?p=${user.projectId}`); await page.waitForTimeout(2500); await shot("설명서-시작"); });
    await step("만들기", async () => { await page.locator(".ins-btn.primary").first().click({ timeout: 10000 }); await page.getByRole("button", { name: /바꾸고 싶어요/ }).first().waitFor({ timeout: 120000 }); await shot("설명서-완성"); });
    if (route === "change") {
      await step("바꾸고 싶어요", async () => { await page.getByRole("button", { name: /바꾸고 싶어요/ }).first().click(); await page.waitForURL((u) => u.pathname === "/", { timeout: 20000 }); await page.waitForTimeout(3000); await shot("대장간-도착");
        const tour = await page.getByText("1 / 5").count(); if (tour) findings.push(`${label} 바꾸고 싶어요: 둘러보기가 겹쳐 뜸`); log("둘러보기 보임:", tour > 0); });
      await step("다음 방문", async () => { await page.goto(`${base}/?p=${user.projectId}`); await page.waitForTimeout(2500); await shot("다음-방문-둘러보기"); log("다음 방문 둘러보기:", (await page.getByText("1 / 5").count()) > 0); });
    } else {
      await step("이대로 만들게요", async () => { await page.getByRole("button", { name: /이대로 만들게요/ }).first().click(); await page.waitForTimeout(800); await shot("확인");
        await page.getByRole("button", { name: /승인하고 시작하기/ }).first().click(); await page.waitForURL((u) => u.pathname === "/", { timeout: 60000 }); await page.waitForTimeout(3000); await shot("대장간-도착");
        const tour = await page.getByText("1 / 5").count(); if (tour) findings.push(`${label} 이대로 만들게요: 둘러보기가 겹쳐 뜸`); log("둘러보기 보임:", tour > 0); });
    }
    await context.close();
  }
}
await browser.close();
console.log("\n발견:\n" + (findings.length ? findings.map((f) => `- ${f}`).join("\n") : "- 없음"));
