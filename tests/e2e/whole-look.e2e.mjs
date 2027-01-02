// 상상하기의 큰 그림 자리를 진짜 서버로 본다: 기본 도형만 있을 때와, 완성품의 전체 모습(show_concept의 html)이 온 뒤.
// 모습은 손으로 쓴 예시(tests/fixtures/pedal-look.html)다. 실제 AI가 얼마나 잘 그리는지는 여기서 확인하지 않는다.
// 쓰는 법: node tests/e2e/whole-look.e2e.mjs <스크린샷 폴더> [포트] [이름 앞머리]     BEFORE=1이면 확인 없이 찍기만 한다
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
const forge = path.resolve(import.meta.dirname, "../.."), shots = path.resolve(process.argv[2] ?? "test-results/whole-look"), port = process.argv[3] ?? "4197", tag = process.argv[4] ?? "after", base = `http://localhost:${port}`, before = !!process.env.BEFORE;
mkdirSync(shots, { recursive: true }); const run = mkdtempSync(path.join(tmpdir(), "dalgrak-look-")), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (ok, what) => { if (before) return; if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); };
const env = { ...process.env, APP_MODE: "mock", APP_PASSWORD: "e2e-only", SESSION_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: base }; delete env.NODE_ENV; delete env.DATABASE_URL; delete env.ANTHROPIC_API_KEY;
const html = readFileSync(path.join(forge, "tests/fixtures/pedal-look.html"), "utf8");
let app, browser, out = "";
try {
  const r = spawnSync(path.join(forge, "node_modules/.bin/tsx"), [path.join(forge, "tests/e2e/whole-look-seed.mts"), forge], { cwd: run, env, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr);
  const { token, id } = JSON.parse(r.stdout.trim().split("\n").at(-1));
  app = spawn(process.execPath, [path.join(forge, "node_modules/next/dist/bin/next"), process.env.E2E_BUILT ? "start" : "dev", path.join(forge, "apps/web"), "-p", port], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [app.stdout, app.stderr]) s.on("data", (c) => { out += c; });
  for (let i = 0; !(await fetch(`${base}/api/health`).catch(() => null)); i++) { if (i > 90) throw new Error("서버가 안 켜져요"); await sleep(1000); }
  const tool = async (name, args) => { const res = (await (await fetch(`${base}/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { projectId: id, ...args } } }) })).json()).result; if (!res || res.isError) throw new Error(`${name}: ${res?.content[0].text}`); return res.content[0].text; };
  const { chromium } = createRequire(import.meta.url)("playwright"); browser = await chromium.launch();
  const open = async (width, height) => {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 }); page.on("pageerror", (e) => console.log("pageerror:", e.message));
    await page.context().addCookies([{ name: "dalgeurak_session", value: `u.${token}`, url: base }]);
    await page.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: false })); } catch { /* 없어도 된다 */ } });
    await page.goto(`${base}/?p=${id}`); const slot = page.locator('[data-call="mockup"]'); await slot.waitFor({ state: "attached", timeout: 40_000 });
    // 휴대폰은 대화가 먼저 열린다: 상상하기 그림을 눌러 내용을 편다
    if (!(await slot.isVisible())) await page.getByRole("tab", { name: "상상하기" }).click(); await slot.waitFor({ timeout: 10_000 }); await page.waitForTimeout(3000); return page;
  };
  const shot = async (page, name) => { await page.screenshot({ path: path.join(shots, `${tag}-${name}.png`) }); console.log("  찍음:", `${tag}-${name}.png`); };
  const stage = (page) => page.locator("[data-main-3d]").first().getAttribute("data-main-3d").catch(() => null);
  /** 틀 안에 물건이 정말 그려졌나: 바탕은 밝은 그러데이션뿐이라, 진한 픽셀의 비율로 본다 */
  const inked = async (page) => { const png = (await page.locator('[data-main-3d="look"] iframe').screenshot()).toString("base64"); return page.evaluate(async (b64) => { const img = new Image(); img.src = `data:image/png;base64,${b64}`; await img.decode(); const c = document.createElement("canvas"); c.width = img.width; c.height = img.height; const g = c.getContext("2d"); g.drawImage(img, 0, 0); const d = g.getImageData(0, Math.round(c.height * 0.2), c.width, Math.round(c.height * 0.55)).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] + d[i + 1] + d[i + 2] < 300) n++; return n / (d.length / 4); }, png); };
  const drawn = async (page) => { for (let i = 0; i < 12; i++) { if (await inked(page) > 0.02) return true; await sleep(1000); } return false; };
  const sizes = [["desktop", 1440, 900], ["phone", 390, 844]];
  for (const [name, w, h] of sizes) { const page = await open(w, h); await shot(page, `1-shapes-${name}`); must(await page.getByRole("button", { name: "완성 모습 그리기" }).count() === 1, `${name}: 모습이 없으면 그려 달라는 단추가 있다`); await page.close(); }
  await tool("show_concept", { title: "페달 충전기 완성 모습", note: "치수는 어림이에요", html, keeps: ["페달은 몸통 양옆에 있어요"] });
  for (const [name, w, h] of sizes) {
    const page = await open(w, h); const shows = before || await drawn(page); await shot(page, `2-look-${name}`); must(shows, `${name}: 물건이 정말 그려졌다`);
    must(await stage(page) === "look", `${name}: 큰 자리에 완성품의 전체 모습이 먼저 보인다`);
    if (!before) {
      const frame = page.frameLocator('[data-main-3d="look"] iframe'); await frame.locator("canvas").waitFor();
      must(await frame.locator("#__dalgrak_err").count() === 0, `${name}: 틀 안에서 오류 없이 그려진다`);
      must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: 가로 넘침 없음`);
      const tabs = page.locator('[data-main-3d]').first().getByRole("tab"); must((await tabs.allInnerTexts()).join("·") === "모습·배치·치수", `${name}: 모습·배치·치수를 바꿔 본다`);
      if (name === "desktop") { await tabs.nth(1).click(); await page.waitForTimeout(1500); must(await stage(page) === "concept", "배치를 누르면 기본 도형 그림"); await tabs.nth(2).click(); await page.waitForTimeout(1500); must(await stage(page) === "mockup", "치수를 누르면 치수 3D"); await shot(page, "3-size-desktop"); }
    }
    if (name === "phone" && !before) {
      // 대화로 갔다가 돌아와도(칸의 폭이 0이 됐다가 돌아온다) 그대로 보인다
      await page.getByRole("button", { name: "상상하기 접기" }).click(); await page.waitForTimeout(800); must(!(await page.locator('[data-main-3d="look"]').isVisible()), "phone: 접으면 안 보인다");
      await page.getByRole("tab", { name: "상상하기" }).click(); must(await drawn(page), "phone: 접었다 펴도 그려져 있다");
    }
    await page.close();
  }
  console.log("끝");
} catch (e) { console.error(out.slice(-2500)); console.error(e); process.exitCode = 1; } finally { await browser?.close(); app?.kill(); }
