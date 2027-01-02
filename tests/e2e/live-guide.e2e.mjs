// 납땜하면서 쓰는 화면을 진짜 서버로 돌린다: 선 길이, 단계에서 바로 물어보기, 내 차례 모으기와 새 확인 알림.
// AI는 연습 모드(가짜)다. 실제 AI·보드는 여기서 확인하지 않는다.
// 쓰는 법: NODE_PATH=$(npm root -g) node tests/e2e/live-guide.e2e.mjs <스크린샷 폴더> [포트]
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const forge = path.resolve(import.meta.dirname, "../.."), shots = path.resolve(process.argv[2] ?? "test-results/live-guide"), port = process.argv[3] ?? "4192", base = `http://localhost:${port}`;
mkdirSync(shots, { recursive: true }); const run = mkdtempSync(path.join(tmpdir(), "dalgrak-live-guide-"));
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); }, sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const env = { ...process.env, APP_MODE: "mock", APP_PASSWORD: "e2e-only", SESSION_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: base, WEB_AI_MOCK_STEP_MS: "1500" }; delete env.NODE_ENV; delete env.DATABASE_URL;
let app, browser, out = "";
try {
  const { chromium } = createRequire(import.meta.url)("playwright"); browser = await chromium.launch();
  const seed = () => { const r = spawnSync(path.join(forge, "node_modules/.bin/tsx"), [path.join(forge, "tests/e2e/live-guide-seed.mts"), forge], { cwd: run, env, encoding: "utf8" }); if (r.status !== 0) throw new Error(r.stderr); return JSON.parse(r.stdout.trim().split("\n").at(-1)); };
  const people = [[390, 844, seed()], [1440, 900, seed()]];
  app = spawn(process.execPath, [path.join(forge, "node_modules/next/dist/bin/next"), process.env.E2E_BUILT ? "start" : "dev", path.join(forge, "apps/web"), "-p", port], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] });
  for (const s of [app.stdout, app.stderr]) s.on("data", (c) => { out += c; });
  for (let i = 0; !(await fetch(`${base}/api/health`).catch(() => null)); i++) { if (i > 90) throw new Error("서버가 안 켜져요"); await sleep(1000); }
  for (const [width, height, { token, id }] of people) {
    const cookie = `dalgeurak_session=u.${token}`, web = (url, body, more = {}) => fetch(base + url, { method: body ? "POST" : "GET", headers: { cookie, origin: base, "content-type": "application/json", ...more }, ...(body ? { body: JSON.stringify(body) } : {}) });
    const tool = async (name, args) => { const r = await (await fetch(`${base}/api/mcp/${token}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: { projectId: id, ...args } } }) })).json(); if (r.result?.isError || r.error) throw new Error(JSON.stringify(r).slice(0, 500)); return r.result; };
    for (const url of [`/?p=${id}`, "/api/projects", "/api/helper/status", `/api/projects/${id}/build-guide`]) await web(url).catch(() => null); // 처음 짓는 시간이 화면을 다시 읽게 하지 않게 데운다
    const context = await browser.newContext({ viewport: { width, height } }); await context.addCookies([{ name: "dalgeurak_session", value: `u.${token}`, url: base }]);
    await context.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch { /* 없어도 된다 */ } });
    const page = await context.newPage(), errors = []; page.on("pageerror", (e) => errors.push(e.message)); const shot = (name) => page.screenshot({ path: path.join(shots, `${name}-${width}.png`) });
    await page.goto(`${base}/?p=${id}&tab=build`); const step = page.locator('section[aria-label="지금 단계"]'); await step.waitFor({ timeout: 60_000 }).catch(async (e) => { await shot("0-failed"); throw e; });
    // 1) 선 길이
    const cuts = await step.locator('[data-join="prep"]').innerText(); must(/\d(\.5)?cm/.test(cuts) && cuts.includes("3mm") && cuts.includes("함께 꼬아"), `${width}: 전선 준비에 길이와 꼬을 선 → ${cuts.replace(/\s+/g, " ")}`); await shot("1-cut");
    // 2) 물어보기: 종류를 고르지 않고 보내고, 답이 그 단계에서 보인다
    const row = step.locator("[data-ask-row]"); must(await row.isVisible(), `${width}: 물어보기 칸이 바로 보인다`);
    const box = await row.boundingBox(); if (width === 390) must(box.y + box.height <= height, "휴대폰: 구르지 않아도 물어보기 칸이 화면 안에 있다");
    const title = await step.locator("h2").innerText(); await row.getByLabel("물어보기").fill("핀헤더 없이 연결해?"); await row.getByRole("button", { name: "보내기" }).click();
    const talk = step.locator("[data-talk]"); await talk.waitFor(); must((await talk.innerText()).includes("핀헤더 없이 연결해?"), `${width}: 물은 말이 단계 안에 보인다`); await shot("2-asking");
    await talk.locator("[data-answer]").waitFor({ timeout: 60_000 }); must(await step.locator("h2").innerText() === title && await step.getByRole("button", { name: "막혔어요" }).count() === 1, `${width}: 단계는 멈추지 않는다`); await shot("3-answer");
    const kept = (await (await web("/api/projects")).json()).projects.find((p) => p.id === id); must(!kept.buildGuide.state.stuck.length && !kept.messages.some((m) => m.text.includes("막혔어요")), `${width}: 막힘으로 적히지 않는다`);
    must(kept.messages.filter((m) => m.role === "user").length === 1, `${width}: 물음은 한 번만 간다`);
    await step.getByRole("button", { name: "뜨겁거나 냄새" }).click(); must((await step.innerText()).includes("전원을 바로 뽑아요"), `${width}: 냄새는 한 번 누르면 할 일이 보인다`); await shot("4-hot"); await step.getByRole("button", { name: "닫기" }).click();
    // 3) 새 확인: 만들기를 하던 중에 알림이 오고, 모아 볼 수 있다
    const badge = page.locator(".my-workshop"), before = Number(await badge.locator(".turn-badge").innerText().catch(() => "0"));
    await tool("set_work_board", { cards: [{ id: "cell", title: "전지 방향 확인", owner: "hw", detail: "전지 커넥터", turn: "person", ask: "전지 커넥터의 빨간 선이 보드의 + 쪽인지 보고 알려 주세요." }, { id: "fw", title: "펌웨어 쓰기", owner: "hw", detail: "코드", turn: "agent" }] });
    const notice = page.locator(".call-notice"); await notice.waitFor({ timeout: 40_000 }); must((await notice.innerText()).includes("전지 방향 확인"), `${width}: 새 확인 알림`); { const n = await notice.boundingBox(), t = await page.locator(".tab-bar").first().boundingBox(); must(n.y + n.height <= t.y || n.x >= t.x + t.width, `${width}: 알림이 단계와 탭을 덮지 않는다`); } await shot("5-notice");
    must(Number(await badge.locator(".turn-badge").innerText()) === before + 1, `${width}: 수가 하나 는다(일하는 중인 카드는 세지 않는다)`);
    // 연결 앱의 허락 물음도 같은 곳에 모인다
    const CALLBACK = "http://127.0.0.1:1466/callback", verifier = randomBytes(32).toString("base64url"), client = await (await web("/api/oauth/register", { client_name: "달그락 연결 앱", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" })).json();
    const allowed = await (await web("/api/oauth/authorize", { client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" })).json();
    const tokens = await (await fetch(`${base}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code: new URL(allowed.redirect).searchParams.get("code"), redirect_uri: CALLBACK, code_verifier: verifier }) })).json();
    const asked = await fetch(`${base}/api/helper/asks`, { method: "POST", headers: { authorization: `Bearer ${tokens.access_token}`, "content-type": "application/json" }, body: JSON.stringify({ open: { kind: "library", label: "보드 도구를 내려받을까요?", detail: "", always: false, projectId: id } }) }); must(asked.ok, `${width}: 연결 앱이 허락을 묻는다 (${asked.status})`);
    const card = page.locator(".helper-ask"); await card.waitFor({ timeout: 30_000 }); await card.getByRole("button", { name: "나중에" }).click(); must(!(await card.isVisible()), `${width}: 나중으로 접는다`);
    await badge.click(); const list = page.locator(".calls-modal"); await list.waitFor(); const said = await list.innerText(); must(said.includes("내려받기 허락") && said.includes("전지 방향 확인") && said.includes("빨간 선이 보드의") && !said.includes("펌웨어 쓰기"), `${width}: 확인할 것만 한곳에`); must(!(await notice.isVisible()), `${width}: 목록을 열면 알림은 거둔다`); await shot("6-list");
    await list.getByRole("button", { name: /내려받기 허락/ }).click(); await card.waitFor(); await card.getByRole("button", { name: "허락", exact: true }).click(); await card.waitFor({ state: "detached" });
    await badge.click(); if (await list.isVisible()) await list.getByRole("button", { name: /전지 방향 확인/ }).click();
    const spot = page.locator('[data-call^="ask:"]'); await spot.waitFor(); await sleep(700); must(await spot.isVisible(), `${width}: 누르면 그 카드로 간다`); await shot("7-card");
    must(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)), `${width}: 옆으로 넘치지 않는다`); must(!errors.length, `${width}: 화면 오류 없음 ${errors.join(" / ")}`);
    // 4) 몰아서 하는 납땜: 구멍을 하나씩 표시하고, 다음은 기판마다 한 번. 안전 테스트는 따로 보인다
    await page.goto(`${base}/?p=${id}&tab=build`); await step.waitFor(); const go = async (want) => { await step.getByRole("button", { name: /^다음/ }).click(); await page.waitForFunction((t) => document.querySelector('section[aria-label="지금 단계"] h2')?.textContent?.includes(t), want, { timeout: 30_000 }); await sleep(1800); };
    await go("XIAO 납땜"); const spots = step.locator('[data-join="side"] li > button'); const n = await spots.count(); must(n === 4, `${width}: 보드의 구멍이 한 단계에 모두 (${n}곳)`);
    for (let i = 0; i < n; i++) await spots.nth(i).click(); await page.waitForFunction(() => document.querySelectorAll('[data-join="side"] li[data-done="true"]').length === 4); await sleep(1500); await shot("8-side");
    await page.reload(); await step.waitFor(); must(await step.locator('[data-join="side"] li[data-done="true"]').count() === n, `${width}: 새로 고쳐도 표시가 남는다`);
    await go("움직임 센서 납땜"); must((await step.innerText()).includes("바로 옆 AD0"), `${width}: 센서 위에서 짧게 잇는다`); await shot("9-sensor"); await step.locator("canvas, svg").first().scrollIntoViewIfNeeded(); await shot("9-sensor-picture");
    await go("안전 테스트"); must(await step.getAttribute("data-safety") === "true" && /^안전 테스트 · /.test(await step.locator("h2").innerText()), `${width}: 안전 테스트로 표시된다`); await shot("10-safety");
    // 5) 첫 대를 끝내면 나머지 여덟 대(코드만 다른 정강이 포드 포함)는 카드 한 장이다. 그림은 열 때만 나온다
    const all = async () => (await (await web(`/api/projects/${id}/build-guide`, { action: "session_minutes", minutes: 120 })).json()).view.steps;
    for (const s of await all()) { if (s.repeat) break; if (s.status === "done") continue; const r = await web(`/api/projects/${id}/build-guide`, { action: "done", stepId: s.id }); must(r.ok, `${width}: 끝냄 ${s.title} (${r.status})`); }
    await page.reload(); await step.waitFor(); await sleep(1500); const card2 = step.locator("[data-repeat]"), text = await card2.innerText(); must(await step.locator("h2").innerText() === "같은 작업" && /8개남음/.test(text.replace(/\s/g, "")) && text.includes("정강이 포드 2번") && !text.includes("NODE_ID"), `${width}: 같은 작업 8개 남음`);
    must(await step.locator("canvas").count() === 0 && await step.getByRole("button", { name: "다음" }).count() === 0, `${width}: 3D를 먼저 보이지 않고, 남았으면 넘어가지 않는다`); await shot("11-repeat"); await card2.getByRole("button", { name: "안전 테스트 · 합선" }).click(); must((await card2.innerText()).includes("3V3과 GND"), `${width}: 차례를 누르면 하는 법이 나온다`); await card2.evaluate((el) => el.scrollIntoView({ block: "start" })); await sleep(400); await shot("11-repeat-card");
    const pick = (name) => card2.getByRole("button", { name, exact: true }); /* 하루에 담기는 만큼이 먼저 정해져 있다. 네 대로 맞춘다 */ for (let i = 0; i < 9; i++) { const n = Number(/(\d+)개/.exec(await card2.getByRole("group", { name: "이번에 만들 개수" }).innerText())[1]); if (n === 4 && i) break; await pick(n > 4 || !i ? "하나 적게" : "하나 더").click(); await page.waitForFunction((was) => !document.querySelector('[aria-label="이번에 만들 개수"]')?.textContent?.includes(`${was}개`), n); await sleep(300); }
    must((await card2.locator('[data-cut="list"]').innerText()).includes("남은 4대"), `${width}: 오늘 만들 네 대의 선`);
    const tickBox = (name) => card2.getByRole("checkbox", { name, exact: true }), confirm = step.locator("[data-confirm]"); await card2.getByRole("group", { name: "체크할 일" }).getByRole("button", { name: /안전 테스트/ }).click();
    for (const n of [2, 3, 4]) await tickBox(`포드 ${n}번 안전 테스트`).check(); await confirm.scrollIntoViewIfNeeded(); await shot("12-units"); await confirm.click(); await page.waitForFunction(() => /^5개 남음/.test(document.querySelector("[data-repeat]")?.textContent ?? ""));
    await page.reload(); await step.waitFor(); must(/^5개남음/.test((await card2.innerText()).replace(/\s/g, "")), `${width}: 새로 고쳐도 세 대가 끝나 있다`);
    await pick("그림 보기").click(); await sleep(2500); await shot("13-picture");
    await card2.getByRole("group", { name: "체크할 일" }).getByRole("button", { name: /안전 테스트/ }).click(); await tickBox("포드 5번 안전 테스트").check(); await confirm.click(); await page.waitForFunction(() => !document.querySelector("[data-repeat]")); await sleep(1200); const later = (await all()).find((x) => x.repeat); must(later.status === "todo" && later.again.made === 4 && /코드 올리기/.test(await step.locator("h2").innerText()), `${width}: 남은 네 대는 끝난 것이 아니고, 다음은 만든 대의 코드 올리기`); await shot("14-next");
    // 전지는 코드를 올린 뒤 따로 한 장이다. 안전 테스트를 안 한 것에는 못 누른다
    for (const n of [2, 3, 4, 5]) must((await web(`/api/projects/${id}/build-guide`, { action: "done", stepId: `flash@pod#${n}` })).ok, `${width}: ${n}번 코드`);
    await page.reload(); await step.waitFor(); await sleep(1500); must(/^전지$/.test(await step.locator("h2").innerText()) && await tickBox("포드 6번 전지").isDisabled() && await tickBox("포드 2번 전지").isEnabled(), `${width}: 전지는 안전 테스트를 한 것만`); await shot("15-power");
    must(!(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth)) && !errors.length, `${width}: 넘침과 오류 없음 ${errors.join(" / ")}`);
    await context.close();
  }
} catch (e) { console.error(out.slice(-2500)); throw e; } finally { await browser?.close(); app?.kill("SIGTERM"); }
