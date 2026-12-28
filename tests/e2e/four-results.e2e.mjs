// 결과 넷과 펌웨어 자리를 진짜 서버로 돌린다: 대장의 말 → 펌웨어 → 올리기 → 켜짐 확인 → 됐어요.
// 연결 앱(컴파일), 시리얼 포트, 올리기 프로그램은 가짜다. 실제 보드와 실제 컴파일은 여기서 확인하지 않는다.
// 쓰는 법: NODE_PATH=$(npm root -g) node tests/e2e/four-results.e2e.mjs <스크린샷 폴더> [포트]
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const forge = path.resolve(import.meta.dirname, "../.."), shots = path.resolve(process.argv[2] ?? "test-results/four-results"), port = process.argv[3] ?? "4193", base = `http://localhost:${port}`;
mkdirSync(shots, { recursive: true }); const run = mkdtempSync(path.join(tmpdir(), "dalgrak-four-"));
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, APP_MODE: "mock", APP_PASSWORD: "e2e-only", SESSION_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: base }; delete env.NODE_ENV; delete env.DATABASE_URL;
let app, browser, out = "", helperOn = true;
const FAKE = () => {
  // 보드 두 개가 꽂혀 있다. __plug로 어느 것을 고르는지, __say로 켜질 때 무엇을 찍는지 정한다
  window.__say = ["fw=0.1.0 receiver radio=ok"]; window.__plug = 0; window.__chooser = 0; window.__flashed = [];
  const make = (n) => ({ n, readable: null, async open() { const say = window.__say; this.readable = new ReadableStream({ start(c) { for (const l of ["ESP-ROM:esp32s3-20210327", ...say]) c.enqueue(new TextEncoder().encode(l + "\r\n")); } }); }, async close() { this.readable = null; }, async setSignals() {}, getInfo: () => ({ usbVendorId: 0x303a, usbProductId: 0x1001 + n }) });
  const all = [make(0), make(1)];
  Object.defineProperty(navigator, "serial", { value: { requestPort: async () => { window.__chooser++; return all[window.__plug]; }, getPorts: async () => all } });
  window.__dalgrakFlasher = async (_p, parts, hooks) => { if (window.__fail) throw new Error("Failed to connect with the device"); for (const percent of [0, 50, 100]) { hooks.progress({ part: 1, parts: 1, percent }); await new Promise((r) => setTimeout(r, 150)); } window.__flashed.push(parts.length); return { chip: "ESP32-S3" }; };
  try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch { /* 없어도 된다 */ }
};
try {
  const { chromium } = createRequire(import.meta.url)("playwright"); browser = await chromium.launch();
  const seed = () => { const r = spawnSync(path.join(forge, "node_modules/.bin/tsx"), [path.join(forge, "tests/e2e/four-results-seed.mts"), forge], { cwd: run, env, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr); return JSON.parse(r.stdout.trim().split("\n").at(-1)); };
  const people = [[390, 844, seed()], [1440, 900, seed()]];
  app = spawn(process.execPath, [path.join(forge, "node_modules/next/dist/bin/next"), process.env.E2E_BUILT ? "start" : "dev", path.join(forge, "apps/web"), "-p", port], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [app.stdout, app.stderr]) s.on("data", (c) => { out += c; });
  for (let i = 0; !(await fetch(`${base}/api/health`).catch(() => null)); i++) { if (i > 90) throw new Error("서버가 안 켜져요"); await sleep(1000); }
  for (const [width, height, { token, id, cell }] of people.filter((p) => !process.env.ONLY || String(p[0]) === process.env.ONLY)) {
    const cookie = `dalgeurak_session=u.${token}`, json = { "content-type": "application/json", origin: base };
    const tool = async (name, args) => { const r = (await (await fetch(`${base}/api/mcp/${token}`, { method: "POST", headers: json, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { projectId: id, ...args } } }) })).json()).result; if (r?.isError) throw new Error(`${name}: ${r.content[0].text}`); return r; };
    for (const unit of ["receiver", "pod", "shin", "remote"]) await tool("code_write", { path: `units/${unit}/${unit}.ino`, content: `// ${unit}\n#define FIRMWARE_VERSION "0.1.0"\nvoid setup(){Serial.begin(115200);Serial.println("fw=0.1.0");}\nvoid loop(){}\n` }).catch((e) => console.log("  (코드)", e.message.slice(0, 160)));
    await tool("code_write", { path: "web/index.html", content: "<!doctype html><title>자세</title><h1>자세 화면</h1>" });
    // 가짜 연결 앱
    const back = "http://127.0.0.1:1466/callback", verifier = randomBytes(32).toString("base64url");
    const client = await (await fetch(`${base}/api/oauth/register`, { method: "POST", headers: json, body: JSON.stringify({ client_name: "달그락 도우미", redirect_uris: [back], token_endpoint_auth_method: "none" }) })).json();
    const allowed = await (await fetch(`${base}/api/oauth/authorize`, { method: "POST", headers: { ...json, cookie }, body: JSON.stringify({ client_id: client.client_id, redirect_uri: back, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }) })).json();
    const tokens = await (await fetch(`${base}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code: new URL(allowed.redirect).searchParams.get("code"), redirect_uri: back, code_verifier: verifier }).toString() })).json();
    const bearer = { authorization: `Bearer ${tokens.access_token}`, "content-type": "application/json" }, jobs = []; helperOn = true;
    const loop = (async () => { while (helperOn) { try {
      await fetch(`${base}/api/helper/poll`, { method: "POST", headers: bearer, body: JSON.stringify({ wait: false, version: "e2e" }) });
      const { job } = await (await fetch(`${base}/api/helper/compile/next`, { method: "POST", headers: bearer, body: JSON.stringify({ wait: false }) })).json();
      if (job) { jobs.push(job); await sleep(900); await fetch(`${base}/api/helper/compile/${job.id}`, { method: "POST", headers: bearer, body: JSON.stringify({ result: { ok: true, log: "", images: [{ name: `${job.sketchName}.ino.bin`, offset: job.layout?.app ?? 0, base64: Buffer.alloc(9000, 3).toString("base64") }] } }) }); }
    } catch { /* 서버가 바쁘다 */ } await sleep(400); } })();
    for (const url of [`/?p=${id}`, "/api/projects", `/api/projects/${id}/build-guide`]) await fetch(base + url, { headers: { cookie } }).catch(() => null);
    const context = await browser.newContext({ viewport: { width, height }, acceptDownloads: true }); await context.addCookies([{ name: "dalgeurak_session", value: `u.${token}`, url: base }]); await context.addInitScript(FAKE);
    const page = await context.newPage(), errors = []; page.on("pageerror", (e) => errors.push(`${e.message} ${(e.stack ?? "").split("\n")[1] ?? ""}`));
    const shot = (name) => page.screenshot({ path: path.join(shots, `${name}-${width}.png`) }), wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    try {
      // 1) 대장의 말에서 두 번: 자리 → 올리기
      await page.goto(`${base}/?p=${id}`); const link = page.locator(".place-link", { hasText: "펌웨어 · 수신기" }); await link.first().waitFor({ timeout: 60_000 }); await sleep(800); await shot("1-chat"); must(await link.first().isVisible(), `${width}: 대장의 말에 펌웨어 단추`);
      await link.first().click(); const shelf = page.locator(".fw-shelf"); await shelf.waitFor(); await sleep(400);
      must(await shelf.locator(".fw-row").count() === 11, `${width}: 보드 열한 줄`); must(await shelf.locator(".fw-row[data-open] b").first().innerText() === "수신기", `${width}: 수신기 줄이 펴져 있다`); await shot("2-firmware"); must(await wide() <= 0, `${width}: 가로 넘침 없음`);
      if (width === 390) { must(!(await shelf.innerText()).includes("UNIT_INDEX"), "휴대폰: 번호 이야기가 없다"); }
      else {
        const receiver = shelf.locator(".fw-row").first(), who = shelf.locator(".fw-row", { has: page.locator("b", { hasText: /^포드 3번$/ }) });
        await receiver.locator(".upload-card .tab-primary").click(); await receiver.getByText("보드에서 확인됐어요 · 0.1.0").waitFor({ timeout: 40_000 }); await shot("3-seen");
        must((await receiver.locator('.upload-run li[data-state="done"]').count()) === 3, "컴파일·올림·켜짐 확인 세 가지가 남아 있다"); await sleep(3000); must(await receiver.getByText("보드에서 확인됐어요 · 0.1.0").isVisible(), "결과가 저절로 사라지지 않는다");
        // 만들기의 단계도 그대로
        await page.goto(`${base}/?p=${id}&tab=build`); const step = page.locator('section[aria-label="지금 단계"]'); await step.waitFor({ timeout: 60_000 }); await sleep(800); must((await step.innerText()).includes("보드에서 확인됐어요"), "새로 열어도 만들기는 그 단계에 있고 결과가 보인다"); await step.locator(".board-answer").scrollIntoViewIfNeeded(); await shot("4-guide-held");
        const title = await step.locator("h2").first().innerText(); await step.getByRole("button", { name: /됐어요/ }).first().click(); await sleep(1500); must(await step.locator("h2").first().innerText() !== title || !(await step.innerText()).includes("보드에서 확인됐어요"), "'됐어요'를 눌러야 다음으로 간다"); must(await step.locator(".board-signs").isVisible() && (await step.innerText()).includes("초록 불이 1초에 한 번 깜빡여요") && await step.locator("details canvas, canvas").first().isVisible().catch(() => false) === false, "동작 확인은 볼 것이 글로 먼저, 그림은 접혀 있다"); await shot("5-next");
        // 다른 보드를 꽂지 않은 채 포드 3번
        await page.goto(`${base}/?p=${id}&open=firmware`); await shelf.waitFor({ timeout: 60_000 }); await sleep(500); const before = await page.evaluate(() => window.__chooser);
        await page.evaluate(() => { window.__plug = 1; window.__say = []; }); await who.locator(".fw-go").click(); must(await page.evaluate(() => window.__chooser) === before + 1, "포드에는 보드를 다시 고르게 한다");
        await who.getByText("올렸지만 보드의 답은 못 받았어요").waitFor({ timeout: 60_000 }); must(await who.getByRole("button", { name: "다시 확인" }).isVisible(), "답이 없으면 그대로 말하고 다시 확인을 준다"); await who.scrollIntoViewIfNeeded(); await shot("6-silent");
        must(jobs.at(-1).files.some((f) => /#define UNIT_INDEX 2\b/.test(f.content)), "포드 3번에는 번호 2가 저절로 들어갔다");
        // 실패는 남는다
        const four = shelf.locator(".fw-row", { has: page.locator("b", { hasText: /^포드 4번$/ }) }); await page.evaluate(() => { window.__fail = true; window.__say = ["fw=0.1.0 pod unit=3"]; }); await four.locator(".fw-go").click();
        await four.getByRole("button", { name: "이 보드에 올리기" }).waitFor({ timeout: 10_000 }); must((await four.innerText()).includes("지금 이 보드: 포드 3번"), "다른 보드가 꽂혀 있으면 쓰기 전에 멈춘다"); await four.scrollIntoViewIfNeeded(); await shot("7-same-board"); await four.getByRole("button", { name: "이 보드에 올리기" }).click();
        await four.locator('.upload-run li[data-state="bad"]').waitFor({ timeout: 40_000 }); await sleep(2500); must(await four.locator('.upload-run li[data-state="bad"]').isVisible() && (await four.locator(".fw-pill").innerText()) === "안 됨", "실패가 남는다"); await four.scrollIntoViewIfNeeded(); await shot("8-failed");
        // 리모컨: 받기
        const remote = shelf.locator(".fw-row").last(), got = page.waitForEvent("download", { timeout: 40_000 }); await remote.locator(".fw-go").click(); console.log("  받은 파일:", (await got).suggestedFilename()); await remote.locator(".upload-fix").first().waitFor(); await remote.scrollIntoViewIfNeeded(); await shot("9-remote");
        const zip = page.waitForEvent("download", { timeout: 40_000 }); await who.locator(".fw-row-name").click(); await who.getByRole("button", { name: "파일 받기" }).click(); await who.getByRole("button", { name: "스케치 폴더" }).click(); const body = readFileSync(await (await zip).path()).toString("latin1"), m = /([\w-]+)\/\1\.ino/.exec(body); must(!!m && /unit_config\.h/.test(body), `스케치 폴더가 그대로 열린다: ${m?.[0]}`);
      }
      // 2) 문서: 넷이 먼저
      await page.goto(`${base}/?p=${id}&open=firmware`); await page.locator(".back-to-status").click(); const docs = page.locator(".docs-panel"); await docs.locator(".results-list").waitFor(); must(await docs.locator("[data-result]").count() === 4, `${width}: 결과 넷`);
      const rest = Number(await docs.locator(".docs-more > summary small").innerText()), seen = await docs.locator("button:visible").count(); console.log(`  ${width}: 보이는 결과 4, 더 보기 안 ${rest} (보이는 단추 ${seen})`); await shot("10-docs"); must(await wide() <= 0, `${width}: 문서 가로 넘침 없음`);
      await docs.locator(".docs-more > summary").click(); await shot("11-more");
      for (const [r, name] of [["print", "12-print"], ["screen", "13-screen"], ["mockup", "14-mockup"]]) { await page.goto(`${base}/?p=${id}&open=firmware`); await page.locator(".back-to-status").click(); await page.locator(`[data-result=${r}]`).click(); await sleep(2500); await shot(name); must(await wide() <= 0, `${width}: ${r} 가로 넘침 없음`); }
      await page.goto(`${base}/?p=${id}&tab=build`); await page.locator(".firmware-bar").waitFor({ timeout: 60_000 }); await sleep(800); await shot("15-build"); must(await page.locator(".firmware-bar").isVisible(), `${width}: 만들기 위에 펌웨어 줄`);
      // 전원 끄는 법은 한 줄로 접혀 지금 하는 납땜을 밀어내지 않는다. 누르면 그 자리에서 고른다
      await page.goto(`${base}/?p=${cell}&tab=build`); const line = page.locator(".ask-fold"), now = page.locator('section[aria-label="지금 단계"]'); await line.waitFor({ timeout: 60_000 }); await now.waitFor(); await sleep(800); await shot("16-power-line");
      const pick = page.getByText("스위치 없이 자동 잠자기").first(), box = await now.boundingBox(); must((await line.boundingBox()).height < 60 && !(await pick.isVisible()) && box.y < page.viewportSize().height * 0.6, `${width}: 전원 물음은 한 줄, 납땜 단계가 첫 화면에 있다 (${Math.round(box.y)}px)`);
      await line.locator("summary").click(); await pick.waitFor(); await sleep(300); await shot("17-power-open"); must(await wide() <= 0, `${width}: 펼쳐도 가로 넘침 없음`);
      must(errors.length === 0, `${width}: 화면 오류 없음 ${errors.join(" / ")}`);
    } catch (e) { await shot("FAILED"); throw e; }
    helperOn = false; await loop; await context.close();
  }
  console.log("끝");
} catch (e) { console.error(e); console.error(out.slice(-1500)); process.exitCode = 1; } finally { helperOn = false; await browser?.close(); app?.kill(); }
