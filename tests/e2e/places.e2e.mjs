// 만들기의 자리 이름과 도구별 묶음을 진짜 서버와 브라우저로 돌린다. AI와 보드는 여기서 확인하지 않는다.
// 쓰는 법: NODE_PATH=$(npm root -g) node tests/e2e/places.e2e.mjs <스크린샷 폴더> [포트]
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const forge = path.resolve(import.meta.dirname, "../.."), shots = path.resolve(process.argv[2] ?? "test-results/places"), port = process.argv[3] ?? "4197", base = `http://localhost:${port}`;
mkdirSync(shots, { recursive: true }); const run = mkdtempSync(path.join(tmpdir(), "dalgrak-places-"));
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, APP_MODE: "mock", APP_PASSWORD: "e2e-only", SESSION_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: base }; delete env.NODE_ENV; delete env.DATABASE_URL;
let app, browser, out = "", helperOn = true;
const FAKE = () => {
  // 보드 두 개가 꽂혀 있다. __plug로 어느 것을 고르는지, __say로 켜질 때 무엇을 찍는지 정한다
  window.__say = ["fw=0.1.0 leg unit=2"]; window.__plug = 0; window.__chooser = 0; window.__flashed = [];
  const make = (n) => ({ n, readable: null, async open() { const say = window.__say; this.readable = new ReadableStream({ start(c) { for (const l of ["ESP-ROM:esp32s3-20210327", ...say]) c.enqueue(new TextEncoder().encode(l + "\r\n")); } }); }, async close() { this.readable = null; }, async setSignals() {}, getInfo: () => ({ usbVendorId: 0x303a, usbProductId: 0x1001 + n }) });
  const all = [make(0), make(1)];
  Object.defineProperty(navigator, "serial", { value: { requestPort: async () => { window.__chooser++; return all[window.__plug]; }, getPorts: async () => all } });
  window.__dalgrakFlasher = async (_p, parts, hooks) => { if (window.__fail) throw new Error("Failed to connect with the device"); for (const percent of [0, 50, 100]) { hooks.progress({ part: 1, parts: 1, percent }); await new Promise((r) => setTimeout(r, 150)); } window.__flashed.push(parts.length); return { chip: "ESP32-S3" }; };
  try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch { /* 없어도 된다 */ }
};
try {
  const { chromium } = createRequire(import.meta.url)("playwright"); browser = await chromium.launch();
  const seed = () => { const r = spawnSync(path.join(forge, "node_modules/.bin/tsx"), [path.join(forge, "tests/e2e/places-seed.mts"), forge], { cwd: run, env, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr); return JSON.parse(r.stdout.trim().split("\n").at(-1)); };
  const people = [[390, 844, seed()], [1440, 900, seed()]];
  app = spawn(process.execPath, [path.join(forge, "node_modules/next/dist/bin/next"), process.env.E2E_BUILT ? "start" : "dev", path.join(forge, "apps/web"), "-p", port], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [app.stdout, app.stderr]) s.on("data", (c) => { out += c; });
  for (let i = 0; !(await fetch(`${base}/api/health`).catch(() => null)); i++) { if (i > 90) throw new Error("서버가 안 켜져요"); await sleep(1000); }
  for (const [width, height, { token, id }] of people) {
    const web = (url, body) => fetch(base + url, { method: body ? "POST" : "GET", headers: { cookie: `dalgeurak_session=u.${token}`, origin: base, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) }), guide = async (body) => { const r = await web(`/api/projects/${id}/build-guide`, body), d = await r.json(); if (!r.ok) throw new Error(JSON.stringify(d)); return d; };
    // 가짜 연결 앱(컴파일)과 올릴 코드
    const cookie = `dalgeurak_session=u.${token}`, json = { "content-type": "application/json", origin: base };
    const wrote = await (await fetch(`${base}/api/mcp/${token}`, { method: "POST", headers: json, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "code_write", arguments: { projectId: id, path: "units/leg/leg.ino", content: `#include "unit_config.h"\n#define FIRMWARE_VERSION "0.1.0"\nvoid setup(){Serial.begin(115200);Serial.println(UNIT_INDEX);}\nvoid loop(){}\n` } } }) })).json(); if (wrote.result?.isError) throw new Error(wrote.result.content[0].text);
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
    for (const url of [`/?p=${id}`, "/api/projects", `/api/projects/${id}/build-guide`]) await web(url).catch(() => null);
    const context = await browser.newContext({ viewport: { width, height } }); await context.addCookies([{ name: "dalgeurak_session", value: `u.${token}`, url: base }]); await context.addInitScript(FAKE);
    const page = await context.newPage(), errors = []; page.on("pageerror", (e) => errors.push(e.message)); const step = page.locator('section[aria-label="지금 단계"]'), open = async () => { await page.goto(`${base}/?p=${id}&tab=build`); await step.waitFor({ timeout: 60_000 }); await sleep(1500); };
    const shot = async (name, at) => { if (at) { await at.evaluate((el) => el.scrollIntoView({ block: "start" })); await sleep(400); } await page.screenshot({ path: path.join(shots, `${name}-${width}.png`) }); };
    /** 조건이 맞는 단계까지 서버에서 끝낸다 */
    const until = async (want) => { for (let i = 0; i < 80; i++) { const s = (await guide()).view.current.step; if (s.id === want) return s; for (const u of s.again?.units ?? []) await guide({ action: "tick", stepId: s.id, key: `${s.repeat.battery ? "made" : "safe"}:${u.key}`, on: true }); await guide({ action: "done", stepId: s.id }); } throw new Error(`${want}에 못 갔어요`); };
    await open(); const ask = async () => { const fold = page.locator("[data-to-check]"); if (!(await fold.evaluate((el) => el.open))) await fold.locator("summary").first().click(); }; must(await step.evaluate((el) => el.getBoundingClientRect().top < innerHeight), `${width}: 지금 단계가 첫 화면에 있다`); await ask(); const form = page.locator('[data-names="leg"]'); must(await form.isVisible() && !(await step.innerText()).includes("앞다리"), `${width}: 확인하기 전에는 번호로 부르고, 짝을 한 번 묻는다`); await shot("1-names"); await shot("1-names-card", form);
    await form.getByLabel("1번 이름").selectOption("왼쪽 뒷다리 센서"); must(await form.getByLabel("3번 이름").inputValue() === "왼쪽 앞다리 센서", `${width}: 쓰던 이름을 고르면 맞바뀐다`);
    await form.getByRole("button", { name: "맞아요" }).click(); await form.waitFor({ state: "detached" }); must(await step.locator('[data-unit="leg"]').innerText() === "왼쪽 뒷다리 센서 1번", `${width}: 단계에 자리 이름과 번호`);
    await ask(); await page.locator('[data-names="tail"]').getByRole("button", { name: "번호로 둘게요" }).click(); await page.locator('[data-names="tail"]').waitFor({ state: "detached" }); await open(); must(await page.locator("[data-names]").count() === 0, `${width}: 다시 묻지 않는다`); await shot("2-first");
    // 3D 작업대는 어느 단계에서든 한 번에 열리고, 지금 단계에서 시작한다
    const door = page.locator("[data-bench-open]"), bench = page.locator(".bench-overlay"); await door.click(); await bench.locator("canvas").first().waitFor({ timeout: 30_000 }); must(await bench.getByText(/STEP \d+ OF/).isVisible(), `${width}: 3D 작업대가 열린다`); await shot("2b-bench"); await page.keyboard.press("Escape"); await bench.waitFor({ state: "detached" });
    // 문서를 닫으면 결과로 돌아간다 (옛 작업대 화면으로 가지 않는다)
    await page.evaluate(() => window.dispatchEvent(new CustomEvent("forge:open-qa"))); await page.getByText("← 문서").first().click(); await page.locator("#workbench-panel h2", { hasText: "결과" }).waitFor(); must(!(await page.locator("#workbench-panel").innerText()).includes("공방"), `${width}: 문서를 닫으면 결과`); await open();
    const board = page.locator('section[aria-label="자리마다의 진행"]'); must(await board.locator("[data-place]").count() === 8 && (await board.innerText()).includes("꼬리 센서 2번"), `${width}: 자리마다 한 줄`); await shot("3-board", board);
    await until("repeat@leg#rest"); await open(); must((await page.locator("[data-batch-ended]").innerText()).includes("하나 완성") && await step.locator("canvas").count() === 0, `${width}: 하나 완성, 되풀이는 그림 없이 카드로`); must(await page.locator("[data-bench-open]").isVisible(), `${width}: 되풀이 단계에도 3D 작업대가 있다`); await shot("4-repeat");
    const box = (n) => step.getByRole("checkbox", { name: n, exact: true }), confirm = step.locator("[data-confirm]"), work = (n) => step.getByRole("group", { name: "체크할 일" }).getByRole("button", { name: n }); must(await confirm.isDisabled(), `${width}: 체크하기 전에는 확인할 것이 없다`);
    await box("오른쪽 앞다리 센서 2번 납땜").check(); await sleep(700); must(await box("오른쪽 앞다리 센서 2번 납땜").isChecked() && /1개 납땜 완료/.test(await confirm.innerText()) && !(await guide()).view.current.step.again.units.some((u) => u.sold), `${width}: 확인을 누르기 전에는 적지 않는다`); await confirm.click(); await work(/납땜 4개 남음/).waitFor();
    await work(/안전 테스트/).click(); await box("왼쪽 앞다리 센서 3번 안전 테스트").check(); await confirm.click(); await work(/안전 테스트 4개 남음/).waitFor();
    const mark = (key) => board.locator(`[data-place="${key}"]`).getAttribute("aria-label"); must((await mark("leg#2")).includes("납땜 끝, 안전 남음") && (await mark("leg#3")).includes("납땜 끝, 안전 끝, 코드 남음"), `${width}: 누른 대로 자리마다 바뀐다`); await shot("5-repeat-units", step.locator("[data-repeat]"));
    await board.locator('[data-place="leg#3"]').click(); const peek = page.locator('section[aria-label="끝낸 단계"]'); await peek.waitFor(); must((await peek.innerText()).includes("왼쪽 앞다리 센서 3번"), `${width}: 줄을 누르면 그 자리의 단계`); await shot("6-open"); await peek.getByRole("button", { name: "지금 단계로" }).click();
    // 남은 것을 모두 체크하고 한 번에: 납땜 → 안전 테스트 → 다음 단계
    await work(/납땜/).click(); await box("모두").check(); await shot("5-all", step.locator("ul[aria-label='납땜']")); must(/3개 납땜 완료/.test(await confirm.innerText()), `${width}: 남은 셋만 센다`); await confirm.click(); await work(/^납땜$/).waitFor(); await box("오른쪽 앞다리 센서 2번 안전 테스트").waitFor(); must(await work(/안전 테스트/).getAttribute("aria-pressed") === "true", `${width}: 납땜을 다 하면 안전 테스트로`);
    await box("모두").check(); await shot("5-safe", step.locator("[data-repeat]")); await shot("5-safe-list", step.locator("ul[aria-label='안전 테스트']")); await confirm.click(); await step.locator("[data-repeat]").waitFor({ state: "detached" }); { const now = (await guide()).view.current.step; must(now.id !== "repeat@leg#rest", `${width}: 다 확인하면 다음을 또 누르지 않는다 → ${now.id}`); }
    await until("flash@leg#2"); await open(); must((await page.locator("[data-batch-ended]").innerText()).includes("납땜 끝"), `${width}: 납땜 끝, 남은 것`); must((await step.innerText()).includes("오른쪽 앞다리 센서"), `${width}: 올릴 것의 이름`); await shot("7-code"); const pick = page.locator(".upload-pick select"); must((await pick.innerText()).includes("오른쪽 앞다리 센서 (2번)"), `${width}: 올릴 장치에도 이름과 번호`); await shot("7-code-pick", pick);
    const flashed = await (await web(`/api/projects/${id}/firmware`, { action: "flash", method: "ide", ok: true, version: "0.1.0", unitId: "leg", instance: "2" })).json(); must(/오른쪽 앞다리 센서\(2번\)/.test(flashed.project?.messages?.at(-1)?.text ?? ""), `${width}: 대화에도 이름으로 적힌다 → ${flashed.project?.messages?.at(-1)?.text ?? JSON.stringify(flashed).slice(0, 200)}`);
    if (width > 1000) { // 이어서 올리기: 결과를 보고 '됐어요'를 누르면 바로 다음 보드다
      const upload = () => step.locator(".upload-card .tab-row .tab-primary").first().click(); await upload(); await step.getByText("보드에서 확인됐어요 · 0.1.0").waitFor({ timeout: 40_000 }); await shot("7-seen"); must((await step.locator('[data-unit="leg"]').innerText()).includes("2번") && (await mark("leg#2")).includes("코드 남음"), `${width}: 답하기 전에는 그 보드에 머문다`);
      await step.getByRole("button", { name: /됐어요/ }).first().click(); await step.locator('[data-unit="leg"]', { hasText: "3번" }).waitFor({ timeout: 5000 }); await upload(); const same = step.getByRole("alertdialog", { name: "보드 확인" }); await same.waitFor({ timeout: 10_000 }); must((await same.innerText()).includes("지금 이 보드: 오른쪽 앞다리 센서 · 2번") && (await same.innerText()).includes("올릴 것: 왼쪽 앞다리 센서 · 3번"), `${width}: 보드를 안 바꿨으면 이름으로 말한다`); await shot("7-same");
      await page.evaluate(() => { window.__plug = 1; window.__say = ["fw=0.1.0 leg unit=3"]; }); await same.getByRole("button", { name: "다른 보드 고르기" }).click(); await step.getByText("보드에서 확인됐어요 · 0.1.0").waitFor({ timeout: 40_000 }); await step.getByRole("button", { name: /됐어요/ }).first().click(); await step.locator('[data-unit="leg"]', { hasText: "4번" }).waitFor({ timeout: 5000 }); must(jobs.at(-1).files.some((f) => /#define UNIT_INDEX 2\b/.test(f.content)), `${width}: 3번에는 3번의 번호가 들어갔다`); }
    await page.goto(`${base}/?p=${id}&open=firmware`); const shelf = page.locator(".fw-shelf"); await shelf.waitFor({ timeout: 60_000 }); await sleep(500); must((await shelf.innerText()).replace(/\s+/g, " ").includes("왼쪽 뒷다리 센서 1번"), `${width}: 펌웨어 자리에도 이름과 번호`); await shot("7-shelf");
    await until("repeat@leg#power"); await open(); must(/^전지$/.test(await step.locator("h2").innerText()), `${width}: 전지는 코드 뒤에`); await shot("8-power"); await box("모두").check(); await shot("8-power-all", step.locator("[data-repeat]")); await confirm.click(); await step.locator("[data-repeat]").waitFor({ state: "detached" }); must((await guide()).view.current.step.id !== "repeat@leg#power", `${width}: 전지도 한 번에`);
    await until("check:all@link"); await open(); await box("조종기 켜짐").check(); await confirm.click(); await page.waitForFunction(() => document.querySelector('[data-place="pad"]')?.getAttribute("aria-label")?.includes("켜 보기 끝")); must((await mark("pad")).includes("켜 보기 끝") && (await mark("base")).includes("켜 보기 남음"), `${width}: 켜진 것을 하나씩`); await shot("9-on"); await shot("9-board", board);
    await page.getByRole("button", { name: "이름 고치기" }).click(); await page.locator('[data-names="tail"]').getByLabel("1번 이름").selectOption({ label: "직접 쓰기" }); await page.locator('[data-names="tail"]').getByLabel("1번 이름").fill("꼬리 뿌리 센서"); await page.locator('[data-names="tail"]').getByRole("button", { name: "저장" }).click(); await page.waitForFunction(() => document.querySelector('[data-place="tail#1"]')?.textContent?.includes("꼬리 뿌리")); must(true, `${width}: 나중에도 이름을 고친다`);
    await shot("10-list", page.locator('section[aria-label="자리 목록"]')); must(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) && !errors.length, `${width}: 넘침과 오류 없음 ${errors.join(" / ")}`); helperOn = false; await loop; await context.close();
  }
} catch (e) { console.error(out.slice(-2500)); throw e; } finally { helperOn = false; await browser?.close(); app?.kill("SIGTERM"); }
