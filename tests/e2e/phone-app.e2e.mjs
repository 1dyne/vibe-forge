// 웹 화면을 (가짜) Cloudflare에 올리고, 올라간 파일을 크롬이 '설치할 수 있는 앱'으로 보는지 확인한다. 진짜 Cloudflare는 여기서 확인하지 않는다.
// 쓰는 법: E2E_BUILT=1 NODE_PATH=$(npm root -g) node tests/e2e/phone-app.e2e.mjs <스크린샷 폴더> [포트]
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createServer } from "node:http";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fakeCloudflare, FAKE_TOKEN } from "../fake-cloudflare.mjs";

const forge = path.resolve(import.meta.dirname, "../.."), shots = path.resolve(process.argv[2] ?? "test-results/phone-app"), port = process.argv[3] ?? "4172", base = `http://localhost:${port}`;
mkdirSync(shots, { recursive: true }); const run = mkdtempSync(path.join(tmpdir(), "dalgrak-phone-"));
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const cloud = fakeCloudflare(), api = createServer(cloud.handle), site = createServer((req, res) => { const p = new URL(req.url, "http://x").pathname; const f = cloud.sites.get("my-app")?.raw[p.endsWith("/") ? `${p}index.html` : p]; res.writeHead(f ? 200 : 404, { "content-type": f?.type ?? "text/plain" }); res.end(f?.body); });
await new Promise((r) => api.listen(0, "127.0.0.1", r)); await new Promise((r) => site.listen(0, "127.0.0.1", r));
const env = { ...process.env, APP_MODE: "mock", APP_PASSWORD: "e2e-only", SESSION_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: base, CLOUDFLARE_API_BASE: `http://127.0.0.1:${api.address().port}/client/v4` }; delete env.NODE_ENV; delete env.DATABASE_URL;
let app, browser, out = "";
try {
  const { chromium } = createRequire(import.meta.url)("playwright"); browser = await chromium.launch();
  const seed = () => { const r = spawnSync(path.join(forge, "node_modules/.bin/tsx"), [path.join(forge, "tests/e2e/four-results-seed.mts"), forge], { cwd: run, env, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr); return JSON.parse(r.stdout.trim().split("\n").at(-1)); };
  const people = [[390, 844, seed()], [1440, 900, seed()]];
  app = spawn(process.execPath, [path.join(forge, "node_modules/next/dist/bin/next"), process.env.E2E_BUILT ? "start" : "dev", path.join(forge, "apps/web"), "-p", port], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [app.stdout, app.stderr]) s.on("data", (c) => { out += c; });
  for (let i = 0; !(await fetch(`${base}/api/health`).catch(() => null)); i++) { if (i > 60) throw new Error("서버가 안 켜져요"); await sleep(1000); }
  for (const [width, height, { token, id }] of people) {
    cloud.reset();
    const tool = async (name, args) => (await fetch(`${base}/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { projectId: id, ...args } } }) })).json();
    await tool("code_write", { path: "web/index.html", content: '<!doctype html><html lang="ko"><head><title>자세</title></head><body><h1>자세 화면</h1><script src="./app.js"></script></body></html>' });
    await tool("code_write", { path: "web/app.js", content: "document.body.dataset.v='1'; const s = navigator.serial;\n" });
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2 }); await context.addCookies([{ name: "dalgeurak_session", value: `u.${token}`, url: base }]);
    await context.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch { /* 없어도 된다 */ } });
    const page = await context.newPage(), errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (d) => void d.accept());
    const shot = async (name) => { await page.locator(".phone-app").scrollIntoViewIfNeeded().catch(() => {}); await page.screenshot({ path: path.join(shots, `${name}-${width}.png`) }); }, wide = () => page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    try {
      const open = async () => { await page.goto(`${base}/?p=${id}&open=firmware`); await page.locator(".back-to-status").click({ timeout: 60_000 }); await page.locator("[data-result=screen]").click(); await page.locator(".phone-app").waitFor({ timeout: 30_000 }); };
      await open(); const box = page.locator(".phone-app"); await shot("1-start");
      await box.getByRole("button", { name: "Cloudflare 연결" }).click(); must((await box.getByRole("link", { name: /열쇠 만들기/ }).getAttribute("href")).includes("workers_scripts"), `${width}: 권한이 채워진 열쇠 화면으로 간다`); await shot("2-connect"); must(await wide() <= 0, `${width}: 가로 넘침 없음`);
      await box.getByLabel("Cloudflare 열쇠").fill("y".repeat(40)); await box.getByRole("button", { name: "연결", exact: true }).click(); await box.getByRole("alert").waitFor(); await shot("3-wrong"); must((await box.getByRole("alert").innerText()).includes("열쇠"), `${width}: 틀린 열쇠는 말로 알려 준다`);
      await box.getByLabel("Cloudflare 열쇠").fill(FAKE_TOKEN); await box.getByRole("button", { name: "연결", exact: true }).click(); await box.getByLabel("주소 이름").waitFor(); await box.getByLabel("주소 이름").fill("my-app"); await shot("4-name");
      await box.getByRole("button", { name: "올리기" }).click(); await box.locator(".phone-app-url").waitFor(); await sleep(400); await shot("5-done"); must((await box.locator(".phone-app-url").innerText()).startsWith("my-app."), `${width}: 주소가 나왔다`); must(await wide() <= 0, `${width}: 가로 넘침 없음`);
      must((await box.innerText()).includes("아이폰·아이패드에서는 USB"), `${width}: 아이폰의 한계를 말한다`);
      const tall = await box.locator("button:visible").evaluateAll((all) => all.filter((b) => !b.classList.contains("link-btn")).every((b) => b.getBoundingClientRect().height >= 44)); must(tall, `${width}: 단추가 손가락 크기다`);
      await tool("code_edit", { path: "web/app.js", edits: [{ old: "'1'", new: "'2'" }] }); await open(); await box.getByRole("button", { name: "새로 올리기" }).click(); await box.getByRole("button", { name: "최신" }).waitFor(); must(cloud.sites.get("my-app").raw["/app.js"].body.toString().includes("'2'"), `${width}: 고친 것이 같은 주소에 올라갔다`);
      // 올라간 파일을 진짜 크롬이 앱으로 보는가
      const phone = await context.newPage(), url = `http://localhost:${site.address().port}/`; await phone.goto(url); await phone.evaluate(() => navigator.serviceWorker.ready); await phone.reload();
      const cdp = await context.newCDPSession(phone), manifest = await cdp.send("Page.getAppManifest"), { installabilityErrors } = await cdp.send("Page.getInstallabilityErrors");
      const real = installabilityErrors.filter((e) => e.errorId !== "in-incognito"); must(!manifest.errors.length && !real.length, `${width}: 크롬이 설치할 수 있는 앱으로 본다 ${JSON.stringify([manifest.errors, real])}`);
      await sleep(500); await context.setOffline(true); await phone.reload(); must(await phone.locator("h1").innerText() === "자세 화면" && await phone.evaluate(() => document.body.dataset.v) === "2", `${width}: 인터넷이 끊겨도 열린다`); await context.setOffline(false); await phone.close();
      await box.getByRole("button", { name: "내리기" }).click(); await box.getByLabel("주소 이름").waitFor(); must(cloud.sites.size === 0, `${width}: 내렸다`);
      await box.getByRole("button", { name: "연결 끊기" }).click(); await box.getByRole("button", { name: "Cloudflare 연결" }).waitFor(); must(errors.length === 0, `${width}: 화면 오류 없음 ${errors.join(" / ")}`);
    } catch (e) { await shot("FAILED"); throw e; }
    await context.close();
  }
  console.log("전부 통과");
} catch (e) { console.error(e, out.slice(-1500)); process.exitCode = 1; } finally { await browser?.close(); app?.kill(); api.close(); site.close(); }
