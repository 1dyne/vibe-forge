// 펌웨어 올리기 화면 흐름을 처음부터 끝까지 돌린다 (가짜 시리얼 포트, 가짜 연결 앱).
//
// 실물 보드와 실제 arduino-cli 컴파일, 실제 esptool 통신은 여기서 확인하지 않는다.
// - 연결 앱 자리: 이 스크립트가 OAuth로 로그인해 /api/helper/poll·/api/helper/compile/next를 대신 돈다.
// - 시리얼 포트 자리: navigator.serial을 가짜로 세워 보드가 보내는 줄을 흘려보낸다.
// - 올리기 자리: window.__dalgrakFlasher에 진행률만 올리는 가짜 함수를 넣는다.
//
// 쓰는 법: 개발 서버를 APP_PASSWORD와 함께 띄우고
//   node tests/e2e/firmware-flash.e2e.mjs http://localhost:3100 <APP_PASSWORD> <스크린샷 폴더>
import { createHash, randomBytes } from "node:crypto";
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [base = "http://localhost:3100", password = process.env.APP_PASSWORD, shots = "test-results/firmware-e2e"] = process.argv.slice(2);
await mkdir(shots, { recursive: true });
const log = (...a) => console.log("•", ...a);
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); log("확인:", msg); };

// ── 준비: 운영자 로그인 → 참여자 만들기 → 사만다 시드 → 승인 세 번 → 펌웨어 설명 ──
const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "e2e 메이커" }) })).json();
const dash = new URL(invited.dashboardUrl);
const linkToken = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
const userCookie = `dalgeurak_session=u.${linkToken}`;
let n = 0;
const tool = async (name, args) => (await (await fetch(`${base}/api/mcp/${linkToken}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) })).json()).result;
const seed = JSON.parse(await readFile(path.resolve("apps/web/lib/bench/sam-seed.json"), "utf8"));
let projectId = "";
for (const call of seed.calls) {
  const r = await tool(call.tool, JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", projectId)));
  if (r.isError) throw new Error(`${call.tool}: ${r.content[0].text}`);
  if (call.tool === "create_project") projectId = r.structuredContent.id;
}
for (const action of ["approve_circuit", "approve_mockup", "enter_workshop"]) {
  const r = await fetch(`${base}/api/projects/${projectId}/workflow`, { method: "POST", headers: { cookie: userCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ action }) });
  must(r.ok, `사람의 승인: ${action}`);
}
const notes = await tool("set_firmware_notes", { projectId, summary: "로드셀 무게를 10번/초 재서 시리얼로 보내요.", version: "0.2.4", baud: 115200, onBoot: ["LED가 파랗게 켜져요", "1초 안에 [M] raw= 줄이 나오기 시작해요"], serialLines: [{ pattern: "READY", meaning: "펌웨어가 켜졌어요", kind: "normal" }, { pattern: "[M] raw=", meaning: "로드셀 원시값이에요. 누르면 숫자가 바뀌어요", kind: "normal" }, { pattern: "[ERR] hx711", meaning: "HX711과 말이 안 통해요", kind: "fault", next: "DT(G6)·SCK(G5) 선을 다시 꽂아요" }], normal: ["누르면 raw 숫자가 줄고, 떼면 돌아와요"], faults: [{ sign: "raw가 0에서 안 움직여요", meaning: "로드셀 선이 빠졌어요", next: "로드셀 네 선을 다시 꽂아요" }] });
must(!notes.isError, "에이전트가 펌웨어 설명을 남김");

// ── 가짜 연결 앱: OAuth 로그인 후 켜져 있다고 알리고, 컴파일이 오면 가짜 결과를 올린다 ──
const CALLBACK = "http://127.0.0.1:1466/callback";
const client = await (await fetch(`${base}/api/oauth/register`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ client_name: "달그락 도우미", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }) })).json();
const verifier = randomBytes(32).toString("base64url");
const allowed = await (await fetch(`${base}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/json", origin: base, cookie: userCookie }, body: JSON.stringify({ client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }) })).json();
const code = new URL(allowed.redirect).searchParams.get("code");
const tokens = await (await fetch(`${base}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code, redirect_uri: CALLBACK, code_verifier: verifier }).toString() })).json();
const bearer = { authorization: `Bearer ${tokens.access_token}`, "content-type": "application/json" };
let helperOn = false, compiled = null;
let failNext = false;
async function helperLoop() {
  while (helperOn) {
    await fetch(`${base}/api/helper/poll`, { method: "POST", headers: bearer, body: JSON.stringify({ wait: false, version: "e2e" }) });
    const { job } = await (await fetch(`${base}/api/helper/compile/next`, { method: "POST", headers: bearer, body: JSON.stringify({ wait: false }) })).json();
    if (job) {
      compiled = job;
      await fetch(`${base}/api/helper/compile/${job.id}`, { method: "POST", headers: bearer, body: JSON.stringify({ status: ["arduino-cli가 없어 설치하고 있어요", "보드 지원 파일(esp32:esp32)을 설치하고 있어요", "컴파일하고 있어요"] }) });
      await new Promise((r) => setTimeout(r, 600));
      const result = failNext
        ? { ok: false, log: `/tmp/x/${job.sketchName}/${job.sketchName}.ino:42:5: error: 'scale' was not declared in this scope\nexit status 1`, images: [] }
        : { ok: true, log: "Sketch uses 301234 bytes (9%)", images: [{ name: `${job.sketchName}.ino.bootloader.bin`, offset: job.layout.bootloader, base64: Buffer.alloc(15000, 1).toString("base64") }, { name: `${job.sketchName}.ino.partitions.bin`, offset: job.layout.partitions, base64: Buffer.alloc(3072, 2).toString("base64") }, { name: `${job.sketchName}.ino.bin`, offset: job.layout.app, base64: Buffer.alloc(301234, 3).toString("base64") }] };
      failNext = false;
      await fetch(`${base}/api/helper/compile/${job.id}`, { method: "POST", headers: bearer, body: JSON.stringify({ result }) });
    }
    await new Promise((r) => setTimeout(r, 400));
  }
}

// ── 브라우저: 가짜 시리얼 포트와 가짜 올리기 ──
const FAKE = () => {
  const lines = ["ESP-ROM:esp32s3-20210327", "SAM scale 0.2.4 READY", "[M] raw=84123 w=0.0", "[M] raw=84120 w=0.0", "[M] raw=80211 w=12.4", "[ERR] hx711 timeout", "[M] raw=84122 w=0.0"];
  const enc = new TextEncoder();
  const port = {
    opened: false,
    readable: null,
    async open() {
      this.opened = true;
      let i = 0;
      this.readable = new ReadableStream({ pull: async (ctl) => { await new Promise((r) => setTimeout(r, 250)); if (i < lines.length) ctl.enqueue(enc.encode(lines[i++] + "\r\n")); } });
    },
    writable: new WritableStream({ write: (chunk) => { window.__serialWrites.push(new TextDecoder().decode(chunk)); } }),
    async close() { this.opened = false; },
    getInfo() { return { usbVendorId: 0x303a, usbProductId: 0x1001 }; }
  };
  window.__serialWrites = [];
  Object.defineProperty(navigator, "serial", { value: { requestPort: async () => port, getPorts: async () => [port] } });
  window.__flashCalls = [];
  window.__dalgrakFlasher = async (_port, parts, hooks) => {
    window.__flashCalls.push(parts.map((p) => [p.name, p.offset, p.data.length]));
    for (let p = 1; p <= parts.length; p++) for (const pct of [0, 50, 100]) { hooks.progress({ part: p, parts: parts.length, percent: pct }); await new Promise((r) => setTimeout(r, 120)); }
    return { chip: "ESP32-S3" };
  };
};

const browser = await chromium.launch();
async function openTests(page) {
  await page.goto(`${base}/u/${linkToken}?p=${projectId}`);
  await page.waitForLoadState("networkidle");
  // 첫 방문 둘러보기 창을 닫고, 파일 → 테스트 탭으로 간다
  await page.keyboard.press("Escape").catch(() => {});
  await page.getByRole("button", { name: /^파일/ }).first().click();
  // 파일 목록에서 '테스트' 파일의 '보기'
  const card = page.locator("article, li, section, div").filter({ hasText: /테스트\.md/ }).filter({ has: page.getByRole("button", { name: "보기" }) }).last();
  await card.getByRole("button", { name: "보기" }).first().click();
  await page.locator(".fw-flash").waitFor({ timeout: 20000 });
}

try {
  // 1) 연결 앱 꺼짐: IDE 길로 보내고 이유를 말한다
  {
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage();
    await page.addInitScript(FAKE);
    await openTests(page);
    const banner = await page.locator(".fw-path").innerText();
    must(/Arduino IDE/.test(banner) && /연결 앱이 꺼져/.test(banner), "연결 앱이 꺼져 있으면 IDE 길로 보내고 이유를 말한다");
    must(await page.locator("[data-step=install]").count() === 1, "IDE 길의 첫 단계(설치)가 보인다");
    await page.screenshot({ path: `${shots}/1-helper-off-ide.png`, fullPage: true });
    await page.context().close();
  }
  // 2) 사파리처럼 Web Serial이 없는 브라우저
  {
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 1000 } })).newPage();
    helperOn = true; const loop = helperLoop();
    await page.addInitScript(() => { Object.defineProperty(navigator, "serial", { value: undefined }); });
    await openTests(page);
    await page.waitForTimeout(500);
    const banner = await page.locator(".fw-path").innerText();
    must(/크롬이나 엣지/.test(banner), "Web Serial이 없으면 크롬·엣지로 열라고 알린다");
    await page.context().close();
    helperOn = false; await loop;
  }
  // 3) 크롬 + 연결 앱 켜짐: 컴파일 실패 → 쉬운 말 → 다시 만들기 성공 → 올리기 → 시리얼 → 사람이 확인
  {
    helperOn = true; const loop = helperLoop();
    const page = await (await browser.newContext({ viewport: { width: 1400, height: 1100 } })).newPage();
    await page.addInitScript(FAKE);
    await openTests(page);
    await page.waitForFunction(() => /바로 올릴 수 있어요/.test(document.querySelector(".fw-path")?.textContent ?? ""), null, { timeout: 25000 });
    must(true, "크롬 + 연결 앱 켜짐 + ESP32-S3이면 이 화면에서 올리는 길");
    must(await page.locator(".fw-notes").innerText().then((t) => t.includes("로드셀 무게")), "펌웨어 설명이 옆에 보인다");
    await page.screenshot({ path: `${shots}/2-web-path.png`, fullPage: true });

    failNext = true;
    await page.getByRole("button", { name: "① 펌웨어 만들기" }).click();
    await page.locator(".fw-problems").waitFor({ timeout: 20000 });
    const prob = await page.locator(".fw-problems").innerText();
    must(prob.includes("‘scale’라는 이름을 찾지 못했어요") && prob.includes("42번째 줄"), "컴파일 오류를 쉬운 말로 보여 준다");
    await page.screenshot({ path: `${shots}/3-compile-error.png`, fullPage: true });

    await page.getByRole("button", { name: /펌웨어 만들기|다시 만들기/ }).click();
    await page.locator(".fw-ok", { hasText: "준비됐어요" }).waitFor({ timeout: 20000 });
    must(compiled?.fqbn?.includes("m5stack_atoms3") && compiled.layout.bootloader === 0, "연결 앱이 받은 일: ATOMS3 FQBN과 S3 배치");
    await page.getByRole("button", { name: "② 보드 연결하기" }).click();
    await page.getByText("연결됐어요", { exact: true }).waitFor();
    await page.getByRole("button", { name: "③ 보드에 올리기" }).click();
    await page.locator(".fw-ok", { hasText: "다 올렸어요" }).waitFor({ timeout: 15000 });
    const calls = await page.evaluate(() => window.__flashCalls);
    must(JSON.stringify(calls[0].map((c) => c[1])) === JSON.stringify([0, 0x8000, 0x10000]) && calls[0][2][2] === 301234, "브라우저가 받은 바이너리를 주소대로 올리기에 넘김");

    await page.locator(".fw-lines li").nth(5).waitFor({ timeout: 10000 });
    must(await page.locator(".fw-lines li.fault").count() >= 1, "고장 신호 줄에 설명서의 뜻과 할 일이 붙는다");
    const raw = page.locator('[data-case="t1-raw"]');
    must((await raw.innerText()).includes("✓ 이 줄이 나왔어요"), "기대 줄 [M] raw= 이 나왔다고 표시");
    const cal = page.locator('[data-case="t2-cal"]');
    must((await cal.innerText()).includes("아직 안 나왔어요"), "나오지 않은 기대 줄 [CAL] ok 는 아직이라고 표시");
    await page.getByLabel("보드에 보낼 명령").fill("log 2");
    await page.getByRole("button", { name: "보내기", exact: true }).click();
    await page.locator(".fw-lines code", { hasText: "> log 2" }).waitFor();
    must((await page.evaluate(() => window.__serialWrites)).join("") === "log 2\n", "시리얼 창에서 보드에 명령(log 2)을 보낸다");
    await page.screenshot({ path: `${shots}/4-serial.png`, fullPage: true });

    // 자동 통과가 없는지: 누르기 전에는 테스트 결과가 비어 있다
    const before = await (await fetch(`${base}/api/projects`, { headers: { cookie: userCookie } })).json();
    const pBefore = before.projects.find((p) => p.id === projectId);
    must(!pBefore.testPlan.cases.find((c) => c.id === "t1-raw").result, "사람이 누르기 전에는 테스트 결과가 없다(자동 통과 없음)");
    must(pBefore.firmware.flashes.at(-1).method === "web" && pBefore.firmware.flashes.at(-1).version === "0.2.4", "올린 버전과 시각이 프로젝트에 기록됨");

    await raw.getByRole("button", { name: "기대대로 돼요" }).click();
    await raw.getByText(/테스트 결과로 보냈어요/).waitFor();
    await page.waitForTimeout(800);
    const after = await (await fetch(`${base}/api/projects`, { headers: { cookie: userCookie } })).json();
    const res = after.projects.find((p) => p.id === projectId).testPlan.cases.find((c) => c.id === "t1-raw").result;
    must(res?.status === "pass" && res.by === "person" && res.evidence.includes("✓ 기대 “[M] raw=”"), "사람이 누른 결과가 근거와 함께 테스트에 남는다");
    await page.screenshot({ path: `${shots}/5-confirmed.png`, fullPage: true });
    await page.context().close();
    helperOn = false; await loop;
  }
  // 4) 휴대폰
  {
    const ctx = await browser.newContext({ ...require("playwright").devices["iPhone 13"] });
    const page = await ctx.newPage();
    await openTests(page).catch(() => {});
    const t = await page.locator(".fw-path").innerText().catch(() => "");
    must(/휴대폰/.test(t), "휴대폰에서는 컴퓨터에서 열라고 알린다");
    await page.screenshot({ path: `${shots}/6-phone.png`, fullPage: true });
    await ctx.close();
  }
  console.log("\n모두 통과했어요.");
} catch (error) {
  for (const ctx of browser.contexts()) for (const pg of ctx.pages()) { await pg.screenshot({ path: `${shots}/failure.png`, fullPage: true }).catch(() => {}); console.log((await pg.locator(".fw-flash").innerText().catch(() => "")).slice(0, 3000)); }
  throw error;
} finally {
  helperOn = false;
  await browser.close();
}
