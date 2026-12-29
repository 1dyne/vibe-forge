// 앱 맡기기 두 갈래를 화면에서 끝까지 해 본다. 내 요청대로: 고르기 → 요청 적기 → 명세서 → 고침 → 확인 → 화면 쓰기. 알아서: 고르고 바로 만들기.
// AI가 할 일(명세서·코드 쓰기)은 같은 도구를 직접 불러 대신한다. 실제 AI는 여기서 확인하지 않는다.
// 쓰는 법: E2E_BUILT=1 NODE_PATH=$(npm root -g) node tests/e2e/sw-spec.e2e.mjs <스크린샷 폴더> [포트]
import { spawn, spawnSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const forge = path.resolve(import.meta.dirname, "../.."), shots = path.resolve(process.argv[2] ?? "test-results/sw-spec"), port = process.argv[3] ?? "4174", base = `http://localhost:${port}`;
mkdirSync(shots, { recursive: true }); const run = mkdtempSync(path.join(tmpdir(), "dalgrak-spec-"));
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, APP_MODE: "mock", APP_PASSWORD: "e2e-only", SESSION_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: base }; delete env.NODE_ENV; delete env.DATABASE_URL;
const SPEC = { title: "로봇 조종 화면", goal: "휴대폰으로 로봇을 움직이는 화면이에요.", pieces: [{ name: "조종 화면", kind: "web", purpose: "로봇을 움직여요" }], features: [{ name: "방향 단추", detail: "누르는 동안 움직여요." }, { name: "멈춤", detail: "화면 어디서나 눌러요." }], acceptance: ["단추를 놓으면 1초 안에 멈춘다", "휴대폰 화면에서 한 손으로 쓸 수 있다"] };
const HTML = '<!doctype html><html lang="ko"><title>조종</title><h1>조종</h1></html>';
let app, browser, out = "";
try {
  const { chromium } = createRequire(import.meta.url)("playwright"); browser = await chromium.launch();
  const seed = () => { const r = spawnSync(path.join(forge, "node_modules/.bin/tsx"), [path.join(forge, "tests/e2e/sw-spec-seed.mts"), forge], { cwd: run, env, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr); return JSON.parse(r.stdout.trim().split("\n").at(-1)); };
  const people = [[390, 844, seed()], [1440, 900, seed()]];
  app = spawn(process.execPath, [path.join(forge, "node_modules/next/dist/bin/next"), process.env.E2E_BUILT ? "start" : "dev", path.join(forge, "apps/web"), "-p", port], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [app.stdout, app.stderr]) s.on("data", (c) => { out += c; });
  for (let i = 0; !(await fetch(`${base}/api/health`).catch(() => null)); i++) { if (i > 60) throw new Error("서버가 안 켜져요"); await sleep(1000); }
  for (const [width, height, { token, mine, auto }] of people) {
    const on = (projectId) => async (name, args) => (await (await fetch(`${base}/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { projectId, ...args } } }) })).json()).result;
    const context = await browser.newContext({ viewport: { width, height }, deviceScaleFactor: 2, hasTouch: width < 600 }); await context.addCookies([{ name: "dalgeurak_session", value: `u.${token}`, url: base }]);
    await context.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch { /* 없어도 된다 */ } });
    const page = await context.newPage(), errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("dialog", (d) => void d.accept());
    const shot = async (name) => { await sleep(350); await page.screenshot({ path: path.join(shots, `${name}-${width}.png`) }); };
    const fits = async (what) => must(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 0, `${width}: ${what} 가로 넘침 없음`);
    const big = async (box, what) => must(await box.locator("button:visible").evaluateAll((all) => all.every((b) => b.getBoundingClientRect().height >= 44)), `${width}: ${what} 단추가 손가락 크기다`);
    const go = (id) => page.goto(`${base}/?p=${id}&tab=${id === mine ? "prepare" : "build"}`), sheet = page.locator(".spec-sheet"), ask = page.locator(".ask-card[data-call='ask:sw-way']");
    const write = async (tool, where = "web/index.html") => tool("code_write", { path: where, content: HTML });
    try {
      // ── 내 요청대로
      let tool = on(mine); must((await write(tool)).isError, `${width}: 고르기 전에는 화면 파일을 쓰지 못한다`);
      await go(mine); await ask.waitFor({ timeout: 60_000 }); await shot("1-folded");
      await ask.locator("summary").click(); await shot("2-ask"); await fits("갈래 고르기");
      await ask.getByRole("radio", { name: /내 요청대로/ }).click(); must(await ask.getByRole("button", { name: "보내기" }).isDisabled(), `${width}: 바라는 것을 적어야 보낼 수 있다`);
      await ask.getByLabel("바라는 것").fill("아이가 혼자 써요.\n멈춤 단추는 꼭 크게 있어야 해요."); await ask.getByLabel("디자인").fill("밝은 노랑, 둥근 모양"); await shot("3-words"); await big(ask, "갈래 고르기"); await fits("요청 적기");
      await ask.getByRole("button", { name: "보내기" }).click(); await ask.waitFor({ state: "detached" });
      must((await write(tool)).isError, `${width}: 명세서 전에는 화면 파일을 쓰지 못한다`);
      const wrote = await tool("write_dev_spec", { ...SPEC, design: "노란 바탕에 둥근 단추를 크게 놓아요." }); must(!wrote.isError, `${width}: 명세서를 썼다`);
      await go(mine); const confirm = page.locator(".ask-card[data-call='ask:sw-spec']"); await confirm.waitFor(); await confirm.locator("summary").click(); await shot("4-confirm-card");
      await confirm.getByRole("button", { name: "명세서 읽기" }).click(); await sheet.waitFor(); await shot("5-sheet"); await big(sheet, "명세서"); await fits("명세서");
      const read = await sheet.innerText(); for (const t of ["아이가 혼자 써요.", "멈춤 단추는 꼭 크게 있어야 해요.", "밝은 노랑, 둥근 모양", "방향 단추"]) must(read.includes(t), `${width}: 명세서에 '${t}'가 보인다`);
      await sheet.getByRole("button", { name: "고침 말하기" }).click(); await sheet.getByLabel("고칠 것").fill("글씨를 더 크게 해 주세요"); await shot("6-fix"); await sheet.getByRole("button", { name: "보내기" }).click();
      await sheet.getByText("고친 명세서를 준비하고 있어요").waitFor(); await shot("7-redo"); must(await sheet.getByRole("button", { name: "확인", exact: true }).count() === 0, `${width}: 고치는 동안에는 확인할 것이 없다`);
      await tool("write_dev_spec", { ...SPEC, design: "노란 바탕, 글씨는 20px부터예요." }); await go(mine);
      // 대화의 한 줄에서 여는 길
      if (width < 600) await page.getByRole("button", { name: /대장과 대화 열기/ }).click().catch(() => {});
      const line = page.locator(".doc-chips [data-spec-open]"); await line.first().scrollIntoViewIfNeeded(); await shot("8-chat"); must(await line.count() === 1, `${width}: 대화에 명세서 한 줄이 하나만 있다`);
      await line.click(); await sheet.waitFor(); must((await sheet.innerText()).includes("글씨를 더 크게 해 주세요"), `${width}: 고쳐 달라고 한 말이 실렸다`);
      must((await write(tool)).isError, `${width}: 확인 전에는 화면 파일을 쓰지 못한다`);
      await sheet.getByRole("button", { name: "확인", exact: true }).click(); await sheet.waitFor({ state: "detached" });
      must(!(await write(tool)).isError, `${width}: 확인한 뒤에는 화면 파일을 쓴다`);
      // 코드 화면에서 여는 길
      await page.goto(`${base}/?p=${mine}&open=firmware`); await page.getByRole("button", { name: "코드 보기" }).first().click({ timeout: 60_000 }); const code = page.locator(".code-top [data-spec-open]"); await code.waitFor({ timeout: 60_000 }); await code.scrollIntoViewIfNeeded(); await shot("9-code"); await fits("코드 화면"); await code.click(); await sheet.waitFor(); await page.keyboard.press("Escape"); await sheet.waitFor({ state: "detached" });
      // ── 알아서
      // 부품을 주문해 만들기 탭이 열린 뒤에는 그 탭에서 묻는다
      tool = on(auto); await page.goto(`${base}/?p=${auto}&tab=prepare`); await page.getByRole("button", { name: "다 주문했어요" }).click(); await page.getByRole("button", { name: "네, 다 주문했어요" }).click(); await page.getByRole("button", { name: "다 받았어요" }).waitFor({ timeout: 60_000 }).catch(() => {}); await go(auto); await ask.waitFor(); await ask.locator("summary").click(); await ask.getByRole("radio", { name: /알아서/ }).click(); await shot("a1-auto"); await ask.getByRole("button", { name: "정하기" }).click(); await ask.waitFor({ state: "detached" });
      must((await tool("update_work_card", { cardId: "app", by: "sw", turn: "done" })).isError, `${width}: 명세서 없이는 앱 카드를 끝내지 못한다`);
      must(!(await tool("write_dev_spec", { ...SPEC, decisions: [{ what: "초록 바탕", why: "로봇의 색과 맞아요" }] })).isError && !(await write(tool)).isError, `${width}: 확인을 기다리지 않고 바로 만든다`);
      must(!(await tool("update_work_card", { cardId: "app", by: "sw", turn: "done" })).isError, `${width}: 앱 카드를 끝냈다`);
      await go(auto); await page.locator(".ask-card[data-call='ask:sw-spec']").waitFor({ state: "detached" }); await page.waitForLoadState("networkidle").catch(() => {});
      if (width < 600) await page.getByRole("button", { name: /대장과 대화 열기/ }).click().catch(() => {});
      await line.click(); await sheet.waitFor(); must((await sheet.innerText()).includes("AI가 정한 것") && (await sheet.innerText()).includes("초록 바탕"), `${width}: AI가 정한 것이 따로 보인다`); must(await sheet.getByRole("button", { name: "확인", exact: true }).count() === 0, `${width}: 알아서면 확인을 묻지 않는다`); await shot("a2-sheet");
      await sheet.getByRole("button", { name: "바꾸기" }).click(); await sheet.getByRole("radio", { name: /내 요청대로/ }).click(); await shot("a3-change"); await sheet.getByLabel("바라는 것").fill("파란 바탕으로 바꿔 주세요"); await sheet.getByRole("button", { name: "보내기" }).click(); await sheet.getByText("고친 명세서를 준비하고 있어요").waitFor(); must(true, `${width}: 갈래를 나중에 바꾼다`);
      must(errors.length === 0, `${width}: 화면 오류 없음 ${errors.join(" / ")}`);
    } catch (e) { await shot("FAILED"); throw e; }
    await context.close();
  }
  console.log("전부 통과");
} catch (e) { console.error(e, out.slice(-1500)); process.exitCode = 1; } finally { await browser?.close(); app?.kill(); }
