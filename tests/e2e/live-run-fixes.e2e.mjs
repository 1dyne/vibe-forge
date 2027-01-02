// 실제 AI로 돌려 보며 찾은 흠을 진짜 서버와 연습 모드로 다시 본다: 모습이 먼저, 바닥 아래로 안 돌기, '크게'에서 안 잘리기, 출력 시간,
// 이어서 하기 단추, 새 프로젝트로 옮겨 가기, 참여자에게 안 보이는 운영자 링크. 실제 AI가 얼마나 잘 그리고 말하는지는 여기서 확인하지 않는다.
// 쓰는 법: npm run build 한 뒤  node tests/e2e/live-run-fixes.e2e.mjs <스크린샷 폴더> [포트] [이름 앞머리] [저장소 폴더]     BEFORE=1이면 확인하지 않고 찍기만 한다
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
const here = path.resolve(import.meta.dirname, "../.."), forge = path.resolve(process.argv[5] ?? here), shots = path.resolve(process.argv[2] ?? "test-results/live-run-fixes"), port = process.argv[3] ?? "4198", tag = process.argv[4] ?? "after", base = `http://localhost:${port}`, before = !!process.env.BEFORE;
mkdirSync(shots, { recursive: true }); const run = mkdtempSync(path.join(tmpdir(), "dalgrak-fixes-")), sleep = (ms) => new Promise((r) => setTimeout(r, ms));
let wrong = 0; const must = (ok, what, note = "") => { console.log(ok ? "• 확인:" : before ? "• (전) 아님:" : "✗ 실패:", what, note); if (!ok && !before) wrong++; };
const env = { ...process.env, APP_MODE: "mock", APP_PASSWORD: "e2e-only", SESSION_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: base, PORT: port }; for (const k of ["NODE_ENV", "DATABASE_URL", "ANTHROPIC_API_KEY"]) delete env[k];
let app, browser, out = "";
try {
  const r = spawnSync(path.join(forge, "node_modules/.bin/tsx"), [path.join(here, "tests/e2e/live-run-fixes-seed.mts"), forge, path.join(here, "tests/fixtures/plain-look.html")], { cwd: run, env, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr);
  const { token, ids } = JSON.parse(r.stdout.trim().split("\n").at(-1));
  app = spawn(process.execPath, [path.join(forge, "node_modules/next/dist/bin/next"), "start", path.join(forge, "apps/web"), "-p", port], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [app.stdout, app.stderr]) s.on("data", (c) => { out += c; });
  for (let i = 0; !(await fetch(`${base}/api/health`).catch(() => null)); i++) { if (i > 60) throw new Error("서버가 안 켜져요"); await sleep(500); }
  const { chromium } = createRequire(import.meta.url)("playwright"); browser = await chromium.launch();
  const open = async (width, height, slow = 0) => {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 }); page.on("pageerror", (e) => console.log("pageerror:", e.message));
    await page.context().addCookies([{ name: "dalgeurak_session", value: `u.${token}`, url: base }]);
    await page.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch { /* 없어도 된다 */ } });
    if (slow) await page.route("**/api/projects", async (route) => { await sleep(slow); await route.continue(); });
    return page;
  };
  const shot = async (page, name) => { await page.waitForTimeout(400); await page.screenshot({ path: path.join(shots, `${tag}-${name}.png`) }); console.log("  찍음:", `${tag}-${name}.png`); };
  const sizes = [["phone", 390, 844], ["desktop", 1440, 900]].filter(([n]) => !process.env.ONLY || process.env.ONLY === n);
  for (const [name, w, h] of sizes) {
    const id = ids[name === "phone" ? 0 : 1];
    const first = await open(w, h, 3000); await first.goto(base, { waitUntil: "domcontentloaded" }); await first.waitForTimeout(1500);
    must(await first.locator(".admin-link").count() === 0, `${name}: 불러오는 동안 '참여자 관리'가 없다`);
    if (name === "phone") await first.getByRole("button", { name: "프로젝트 목록 열기" }).click(); await shot(first, `c4-loading-${name}`); await first.waitForTimeout(3000); must(await first.locator(".admin-link").count() === 0, `${name}: 불러온 뒤에도 없다`); await first.close();

    const page = await open(w, h); await page.goto(`${base}/?p=${id}`); const more = page.locator("[data-continue] button:visible"); await page.getByText("한 군데가 아직 막혀 있어요").first().waitFor({ timeout: 30_000 });
    must(await more.count() === 1, `${name}: 할 일을 남긴 답 아래에 '이어서 하기'가 있다`); await shot(page, `c3-continue-${name}`);
    const slot = page.locator('[data-call="mockup"]'); if (!(await slot.isVisible())) await page.getByRole("tab", { name: "상상하기" }).click(); await slot.waitFor(); await page.waitForTimeout(2500);
    const top = async (sel) => (await page.locator(sel).first().boundingBox({ timeout: 4000 }))?.y ?? NaN, look = await top('[data-call="mockup"]'), safety = await top('[data-call="safety"]'), power = await top('[data-call="ask:power-ask"]').catch(() => NaN);
    if (name === "phone") { must(look < safety && look < power, "phone: 모습이 안전 확인과 전원 끄는 법보다 위다", JSON.stringify({ look, safety, power })); must(await page.locator('[data-call="safety"]').isVisible() && await page.locator(".tab-primary.is-safety").isVisible(), "phone: 안전 확인 카드와 아래 단추가 그대로 보인다"); }
    must(await more.count() === 1 && await more.innerText() === "이어서 하기", `${name}: 상상하기 화면에서도 '이어서 하기'가 하나 보인다`); const chip = await more.boundingBox(); must(chip && chip.y > 0 && chip.y + chip.height < (name === "phone" ? 730 : h), `${name}: 내리지 않아도 첫 화면에 보인다`, JSON.stringify(chip));
    await shot(page, `b5-look-first-${name}`);
    const frame = () => page.frames().find((f) => f !== page.mainFrame() && f.url() === "about:srcdoc"), box = await page.locator(".concept-live-frame").boundingBox();
    must(!(await frame().locator("body").innerText()).includes("마우스로"), `${name}: 안내에 '마우스로'가 없다`);
    const start = await frame().evaluate(() => window.look()); must(start.edge < 1, `${name}: 처음에 물건이 다 보인다`, JSON.stringify(start));
    await page.locator(".look-stage").getByRole("button", { name: "크게" }).click(); await page.waitForTimeout(900);
    const big = await frame().evaluate(() => window.look()); must(big.edge < 1, `${name}: '크게'에서도 물건이 잘리지 않는다`, JSON.stringify(big)); await page.locator(".look-stage").scrollIntoViewIfNeeded(); await shot(page, `b2-big-${name}`);
    await page.locator(".look-stage").getByRole("button", { name: "작게" }).click(); await page.waitForTimeout(600); const small = await frame().evaluate(() => window.look()); must(Math.abs(small.edge - start.edge) < 0.02, `${name}: 작게 하면 처음대로다`);
    await page.locator(".concept-live-frame").scrollIntoViewIfNeeded(); const at = await page.locator(".concept-live-frame").boundingBox();
    await page.mouse.move(at.x + at.width / 2, at.y + at.height * .8); await page.mouse.down(); await page.mouse.move(at.x + at.width / 2, at.y + at.height * .1, { steps: 12 }); await page.mouse.up(); await page.waitForTimeout(500);
    const low = await frame().evaluate(() => window.look()); must(low.y > 0, `${name}: 끌어도 바닥 아래로 내려가지 않는다`, JSON.stringify(low)); await shot(page, `b2-floor-${name}`);
    await page.locator('[data-main-3d]').first().getByRole("tab", { name: "치수" }).click(); await page.waitForTimeout(2500); const facts = await page.locator("[data-main-3d]").first().innerText(); must(Math.max(...[...facts.matchAll(/([\d.]+)시간/g)].map((m) => Number(m[1])), 0) < 12, `${name}: 치수 탭의 출력 시간이 크기에 맞다`, facts.match(/[\d.~]+(시간|분)/g)?.join(" ") ?? "시간 글자 없음"); await page.locator("[data-main-3d]").first().scrollIntoViewIfNeeded(); await shot(page, `c5-size-${name}`);

    const back = page.getByRole("button", { name: "대장과 대화 열기" }); if (await back.count()) await back.first().click();
    const input = page.getByLabel("채팅 메시지"); await input.fill("이건 두고, 앉은 시간을 알려 주는 밴드를 새 프로젝트로 만들래요"); await input.press("Enter");
    await page.getByText("어디에 두고 쓸지 한마디만").first().waitFor({ timeout: 40_000 }).catch(() => {}); await page.waitForTimeout(2500);
    const now = new URL(page.url()).searchParams.get("p"); must(now && now !== id, `${name}: 화면이 새 프로젝트로 옮겨 간다`); must((await page.locator("h1").first().innerText()).includes("연습용 새 프로젝트"), `${name}: 제목도 새 프로젝트다`); await shot(page, `c1-moved-${name}`);
    await input.fill("손목에 찰 거예요"); await input.press("Enter"); await page.waitForTimeout(3500); must(new URL(page.url()).searchParams.get("p") === now, `${name}: 다음 말도 그 프로젝트에서 이어진다`);
    must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${name}: 가로 넘침 없음`);
    await page.close();
  }
  console.log(wrong ? `실패 ${wrong}개` : "끝"); if (wrong) process.exitCode = 1;
} catch (e) { console.error(out.slice(-1500)); console.error(e); process.exitCode = 1; } finally { await browser?.close(); app?.kill(); }
