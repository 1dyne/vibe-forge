// 코드 화면을 처음부터 끝까지 돌린다: 파일 나무, 바뀐 줄, 되돌리기, 직접 고치기, 컴파일, 올리기(가짜), 미리보기(가둔 틀), 실행 안내.
//
// 컴파일은 서버에 툴체인이 있으면 진짜로 돈다(CODE_COMPILE_TOOLCHAIN_DIR). 없으면 그 사실이 화면에 보이는지만 확인한다.
// 보드에 올리기는 가짜다: navigator.serial과 window.__dalgrakFlasher를 가짜로 세운다. 실물 보드는 여기서 확인하지 않는다.
//
// 쓰는 법: 개발 서버를 APP_PASSWORD와 함께 띄우고
//   node tests/e2e/code-space.e2e.mjs http://localhost:3100 <APP_PASSWORD> <스크린샷 폴더>
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [base = "http://localhost:3100", password = process.env.APP_PASSWORD, shots = "test-results/code-e2e"] = process.argv.slice(2);
await mkdir(shots, { recursive: true });
const log = (...a) => console.log("•", ...a);
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); log("확인:", msg); };

// ── 준비: 운영자 로그인 → 참여자 → 기준 시드(회로까지) → 달그락(AI)이 도구로 코드를 쓴다 ──
const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "코드 e2e" }) })).json();
const dash = new URL(invited.dashboardUrl);
const linkToken = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
const userCookie = `dalgeurak_session=u.${linkToken}`;
const person = { cookie: userCookie, origin: base, "content-type": "application/json" };
let n = 0;
const tool = async (name, args) => (await (await fetch(`${base}/api/mcp/${linkToken}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) })).json()).result;
const ok = async (name, args) => { const r = await tool(name, args); if (r.isError) throw new Error(`${name}: ${r.content[0].text}`); return r; };
const seedDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../apps/web/lib/bench");
const seed = JSON.parse(await readFile(path.join(seedDir, (await import("node:fs")).readdirSync(seedDir).find((f) => f.endsWith("-seed.json"))), "utf8"));
let projectId = "";
for (const call of seed.calls) {
  const r = await ok(call.tool, JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", projectId)));
  if (call.tool === "create_project") projectId = r.structuredContent.id;
  if (call.tool === "set_project_scope") must((await fetch(`${base}/api/projects/${projectId}/workflow`, { method: "POST", headers: person, body: JSON.stringify({ action: "build_start" }) })).ok, "사람이 빌드 시작을 누름");
  if (call.tool === "submit_circuit") break;
}
await ok("set_data_contract", { projectId, contract: { transport: "serial", format: "kv", baud: 115200, messages: [{ id: "weight", direction: "device_to_app", prefix: "w=", description: "무게", fields: [{ name: "w", type: "float", unit: "g" }], example: "w=12.5" }] } });
const list = await ok("code_list", { projectId });
const ino = list.structuredContent.firmware.main;
// 사람이 먼저 화면에서 만든 것처럼 웹 화면을 하나 두고(사람의 묶음), 그 뒤에 달그락이 고친다(AI의 묶음)
must((await fetch(`${base}/api/code/${projectId}`, { method: "POST", headers: person, body: JSON.stringify({ action: "write", path: "web/index.html", content: `<!doctype html>\n<html lang="ko">\n<head>\n<meta charset="utf-8">\n<title>저울</title>\n<link rel="stylesheet" href="style.css">\n<script src="https://cdn.example.com/chart.js"></script>\n</head>\n<body>\n<h1>저울</h1>\n<p id="weight">기기를 기다리는 중이에요</p>\n<button id="tare">영점</button>\n<script src="dalgrak-device.js"></script>\n<script src="app.js"></script>\n</body>\n</html>\n` }) })).ok, "사람이 화면에서 web/index.html을 만듦");
await ok("code_write", { projectId, path: "web/style.css", content: "body{font-family:sans-serif;padding:24px}\n#weight{font-size:40px;font-weight:700}\n" });
await ok("code_write", { projectId, path: "web/app.js", content: `// 기기가 보낸 줄(w=12.5)을 읽어 화면에 보여 줘요\nconst out = document.getElementById("weight");\ndalgrak.serial.onLine((line) => {\n  const m = line.match(/^w=([0-9.]+)/);\n  if (m) out.textContent = m[1] + " g";\n  console.log("받음", line);\n});\ndocument.getElementById("tare").addEventListener("click", () => dalgrak.serial.send("tare"));\ntry { window.__cookie = document.cookie; } catch (e) { window.__cookie = "막힘"; }\ntry { window.__storage = String(localStorage.length); } catch (e) { window.__storage = "막힘"; }\nfetch("/api/projects").then((r) => console.log("fetch 됨", r.status)).catch(() => console.log("fetch 막힘"));\nconsole.log("쿠키=[" + window.__cookie + "] 저장소=" + window.__storage + " 시리얼권한=" + (document.featurePolicy ? document.featurePolicy.allowsFeature("serial") + "/" + document.featurePolicy.allowsFeature("bluetooth") + "/" + document.featurePolicy.allowsFeature("camera") : "모름"));\n` });
await ok("code_write", { projectId, path: "server/main.py", content: "# 저울 값을 파일에 적는 작은 프로그램\nimport time\nwhile True:\n    print('tick')\n    time.sleep(1)\n" });
await ok("code_write", { projectId, path: "server/requirements.txt", content: "pyserial\n" });
await ok("code_edit", { projectId, path: "web/index.html", edits: [{ old: "<h1>저울</h1>", new: "<h1>재고 저울</h1>\n<p class=\"hint\">물건을 올리면 무게가 보여요</p>" }], note: "제목과 안내를 고쳐요" });
await ok("code_edit", { projectId, path: ino, edits: [{ old: "void loop() {", new: "void loop() {\n  missingFunction();" }], note: "일부러 오류를 넣어요(e2e)" });

const FAKE = () => {
  const lines = ["w=0.0", "w=12.5", "w=250.0"];
  const enc = new TextEncoder();
  const port = { async open() { let i = 0; this.readable = new ReadableStream({ pull: async (ctl) => { await new Promise((r) => setTimeout(r, 200)); if (i < lines.length) ctl.enqueue(enc.encode(lines[i++] + "\r\n")); } }); }, readable: null, writable: new WritableStream({ write: (chunk) => { window.__serialWrites.push(new TextDecoder().decode(chunk)); } }), async close() {}, getInfo() { return {}; } };
  window.__serialWrites = [];
  Object.defineProperty(navigator, "serial", { value: { requestPort: async () => port, getPorts: async () => [port] } });
  window.__flashCalls = [];
  window.__dalgrakFlasher = async (_port, parts, hooks) => { window.__flashCalls.push(parts.map((p) => [p.name, p.offset, p.data.length])); for (let p = 1; p <= parts.length; p++) { hooks.progress({ part: p, parts: parts.length, percent: 100 }); await new Promise((r) => setTimeout(r, 80)); } return { chip: "ESP32-S3" }; };
};
const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
// 좁은 칸에서는 파일 나무가 접혀 있다. 접혀 있으면 펴고 고른다.
const pick = async (page, name) => { const item = page.locator(".code-tree").getByRole("button", { name }); if (!(await item.isVisible().catch(() => false))) await page.locator(".code-tree-toggle").click(); await item.click(); };
const tab = (page, name) => page.locator(".code-tabs").getByRole("tab", { name }).click();

const browser = await chromium.launch();
try {
  for (const [label, viewport] of [["1280", { width: 1280, height: 900 }], ["390", { width: 390, height: 844 }]]) {
    // 앞 바퀴에서 되돌렸으니, 달그락이 같은 곳을 다시 고친 상태로 시작한다
    if (label === "390") await ok("code_edit", { projectId, path: "web/index.html", edits: [{ old: "<h1>저울</h1>", new: "<h1>재고 저울</h1>\n<p class=\"hint\">물건을 올리면 무게가 보여요</p>" }], note: "제목과 안내를 다시 고쳐요" });
    const context = await browser.newContext({ viewport, ...(label === "390" ? { isMobile: true, hasTouch: true } : {}) });
    await context.addCookies([{ name: "dalgeurak_session", value: `u.${linkToken}`, url: base }]);
    const page = await context.newPage();
    if (label === "1280") await page.addInitScript(FAKE);
    await page.goto(`${base}/?p=${projectId}&open=code`);
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Escape").catch(() => {});
    await page.locator(".code-view .code-tabs").waitFor({ timeout: 30000 });
    must(await overflow(page) <= 0, `${label}폭: 코드 화면에 가로 넘침이 없다`);

    page.setDefaultTimeout(15000);
    try {
    // 파일: 나무, 줄 번호, 문법 색, 달그락이 바꾼 줄
    if (label === "390") { await page.locator(".code-tree-toggle").click(); await page.screenshot({ path: `${shots}/${label}-0-tree.png` }); }
    await pick(page, /index\.html/);
    await page.locator(".code-lines li.chg").first().waitFor();
    must(await page.locator(".code-lines li.chg").count() === 2, `${label}폭: 달그락이 이번에 바꾼 두 줄이 표시된다`);
    must(await page.locator(".code-lines .tk-tag").count() > 3 && await page.locator(".code-lines .ln").first().innerText() === "1", `${label}폭: 줄 번호와 문법 색이 있다`);
    must(await overflow(page) <= 0, `${label}폭: 파일 내용에서 가로 넘침이 없다`);
    await page.screenshot({ path: `${shots}/${label}-1-file.png` });

    // 바뀐 내용: 전·후 차이, 파일 하나만 되돌리기(1280에서만 실제로 누른다)
    await tab(page, /바뀐 내용/);
    must(await page.locator(".code-diff li.add").count() >= 2 && await page.locator(".code-diff li.del").count() >= 1, `${label}폭: 바꾸기 전과 후의 차이가 보인다`);
    must(await overflow(page) <= 0, `${label}폭: 바뀐 내용에서 가로 넘침이 없다`);
    await page.screenshot({ path: `${shots}/${label}-2-changes.png` });

    // 컴파일
    await tab(page, "컴파일·올리기");
    const facts = await page.locator(".code-facts").innerText();
    const serverCompile = /쓸 수 있어요/.test(facts);
    log(`서버 컴파일: ${serverCompile ? "켜짐" : "꺼짐"}`);
    await page.screenshot({ path: `${shots}/${label}-3-compile.png` });
    if (serverCompile && label === "1280") {
      await page.getByRole("button", { name: "컴파일", exact: true }).click();
      await page.locator(".code-problems li").first().waitFor({ timeout: 180000 });
      const problem = await page.locator(".code-problems li").first().innerText();
      must(problem.includes(ino) && /missingFunction/.test(problem), "컴파일 오류가 파일·줄·그 줄의 내용과 함께 보인다");
      await page.screenshot({ path: `${shots}/${label}-3-compile-error.png` });
      // 오류 줄로 가서 사람이 직접 고친다
      await page.locator(".code-problems li .link-btn").first().click();
      await page.locator(".code-lines li.focus").waitFor();
      must((await page.locator(".code-lines li.focus").innerText()).includes("missingFunction"), "오류를 누르면 그 줄로 간다");
      await page.getByRole("button", { name: "직접 고치기" }).click();
      const editor = page.locator(".code-editor");
      await editor.fill((await editor.inputValue()).replace("  missingFunction();\n", ""));
      await page.getByRole("button", { name: "저장" }).click();
      await page.locator(".code-lines").waitFor();
      await tab(page, "컴파일·올리기");
      await page.getByRole("button", { name: /컴파일/ }).first().click();
      await page.locator(".code-ok").waitFor({ timeout: 300000 });
      must(/컴파일이 됐어요/.test(await page.locator(".code-ok").innerText()), "고친 뒤에는 컴파일이 된다");
      await page.getByRole("button", { name: /보드 연결하기/ }).click();
      await page.getByRole("button", { name: /보드에 올리기/ }).click();
      await page.getByText("다 올렸어요").waitFor({ timeout: 20000 });
      const calls = await page.evaluate(() => window.__flashCalls);
      must(calls.length === 1 && calls[0].length === 4 && calls[0][3][1] === 0x10000, "컴파일한 네 조각이 주소와 함께 올리기로 넘어간다(올리기는 가짜)");
      await page.screenshot({ path: `${shots}/${label}-3-compile-ok.png` });
    }

    // 미리보기: 가둔 틀
    await tab(page, "미리보기");
    const frame = page.locator("iframe.code-preview");
    await frame.waitFor();
    must(await frame.getAttribute("sandbox") === "allow-scripts" && /serial 'none'/.test(await frame.getAttribute("allow")), `${label}폭: 미리보기 틀은 스크립트만 허용하고 기기 권한이 없다`);
    await page.locator(".code-console summary").click();
    await page.locator(".code-console li", { hasText: "쿠키=" }).waitFor({ timeout: 15000 });
    const consoleText = await page.locator(".code-console").innerText();
    must(/쿠키=\[(막힘)?\]/.test(consoleText) && /저장소=막힘/.test(consoleText), `${label}폭: 미리보기 코드는 달그락의 쿠키와 저장소에 닿지 못한다`);
    must(/fetch 막힘/.test(consoleText) && !/fetch 됨/.test(consoleText), `${label}폭: 미리보기 코드는 달그락 API를 부르지 못한다(CSP)`);
    must(/시리얼권한=false\/false\/false/.test(consoleText), `${label}폭: 미리보기 틀 안에서는 시리얼·블루투스·카메라 권한이 꺼져 있다`);
    must((await page.locator("ul.code-note").innerText()).includes("바깥 스크립트"), `${label}폭: 바깥 스크립트를 뺐다고 알려 준다`);
    if (label === "1280") {
      await page.getByRole("button", { name: /기기 연결/ }).click();
      await page.frameLocator("iframe.code-preview").locator("#weight", { hasText: "250.0 g" }).waitFor({ timeout: 15000 });
      await page.frameLocator("iframe.code-preview").locator("#tare").click();
      await page.waitForFunction(() => window.__serialWrites.join("").includes("tare"));
      log("확인: 달그락 화면이 이어 준 시리얼 줄이 미리보기에 보이고, 미리보기가 보낸 줄이 기기로 간다");
    }
    must(await overflow(page) <= 0, `${label}폭: 미리보기에서 가로 넘침이 없다`);
    await page.screenshot({ path: `${shots}/${label}-4-preview.png` });

    // 실행 안내
    await tab(page, "실행 안내");
    const run = await page.locator(".code-pane").innerText();
    must(/달그락 서버에서 실행하지 않아요/.test(run) && /python3 main\.py/.test(run) && /pip install -r requirements\.txt/.test(run), `${label}폭: 서버 프로그램은 실행하지 않는다는 것과 실행 순서가 보인다`);
    must(await overflow(page) <= 0, `${label}폭: 실행 안내에서 가로 넘침이 없다`);
    await page.screenshot({ path: `${shots}/${label}-5-run.png` });

    // 되돌리기와 묶음 내려받기 (1280에서만 실제로 누른다)
    if (label === "1280") {
      await tab(page, /바뀐 내용/);
      await page.locator(".code-history li", { hasText: "web/index.html" }).first().getByRole("button", { name: "이 변경 전으로" }).click();
      await page.waitForFunction(() => !document.querySelector(".code-view button[disabled]"));
      await page.locator(".code-tabs").getByRole("tab", { name: "파일", exact: true }).click();
      await pick(page, /index\.html/);
      await page.locator(".code-lines").getByText("<h1>저울</h1>").waitFor();
      log("확인: 되돌리면 파일이 바꾸기 전 내용으로 돌아온다");
      const [download] = await Promise.all([page.waitForEvent("download"), page.locator(".code-zip").click()]);
      must((await readFile(await download.path())).subarray(0, 2).toString() === "PK", "묶음 내려받기가 zip 파일을 준다");
    }
    } catch (error) { console.log(await page.locator(".code-console").innerText().catch(() => "")); await page.screenshot({ path: `${shots}/${label}-fail.png` }).catch(() => {}); console.log((await page.locator(".code-view").innerText().catch(() => "")).slice(0, 1500)); throw error; }
    await context.close();
  }
  log("끝: 코드 화면 e2e 통과");
} finally { await browser.close(); }
