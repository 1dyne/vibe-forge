// 달그락이 펌웨어를 쓰는 동안 사람이 대장에게 묻고 답을 받는지, 진짜 서버와 진짜 연결 앱으로 처음부터 끝까지 돌린다.
// AI 자리에만 느린 가짜(fake-slow-engine.mjs)가 선다. 실제 AI·보드는 여기서 확인하지 않는다.
//
// 쓰는 법: NODE_PATH=$(npm root -g) node tests/e2e/helper-lanes.e2e.mjs <연결 앱 폴더> <스크린샷 폴더> [--timing] [--forge <서버 폴더>] [--port 4170]
//   E2E_BUILT=1: next build를 마친 서버로 (화면이 실제에 가까운 빠르기로 돈다)
//   --timing: 화면 없이 첫마디까지의 시간과 도구 호출만 잰다 (옛 서버·옛 연결 앱과 견줄 때)
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const here = path.resolve(import.meta.dirname, "../.."); const argv = process.argv.slice(2);
const opt = (name, other) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : other);
const helper = path.resolve(argv[0]); const shots = path.resolve(argv[1]); const timing = argv.includes("--timing");
const forge = path.resolve(opt("--forge", here)); const port = opt("--port", "4170"); const base = `http://localhost:${port}`;
const run = mkdtempSync(path.join(tmpdir(), "dalgrak-lanes-e2e-")); mkdirSync(shots, { recursive: true });
const engineLog = path.join(run, "engine.jsonl"); const helperHome = path.join(run, "helper"); mkdirSync(helperHome, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); };
const until = async (what, fn, ms = 60_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(100); } };
const lines = () => (existsSync(engineLog) ? readFileSync(engineLog, "utf8").trim().split("\n").filter(Boolean).map((l) => JSON.parse(l)) : []);
const kids = []; const start = (name, command, args, options) => { const child = spawn(command, args, { stdio: ["ignore", "pipe", "pipe"], ...options }); let text = ""; for (const s of [child.stdout, child.stderr]) s.on("data", (c) => { text += c; }); kids.push(child); return { child, text: () => text, name }; };
const WORK = process.env.FAKE_WORK_MS ?? (timing ? "20000" : "45000");

const env = { ...process.env, APP_MODE: "mock", APP_PASSWORD: "e2e-only", SESSION_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: base, NODE_ENV: undefined, DATABASE_URL: undefined }; delete env.NODE_ENV; delete env.DATABASE_URL;
let app; let browser = null;
try {
  const seeded = spawnSync(path.join(here, "node_modules/.bin/tsx"), [path.join(here, "tests/e2e/lanes-seed.mts"), forge], { cwd: run, env, encoding: "utf8" });
  if (seeded.status !== 0) throw new Error(seeded.stderr);
  const { token, id } = JSON.parse(seeded.stdout.trim().split("\n").at(-1));
  app = start("서버", process.execPath, [path.join(forge, "node_modules/next/dist/bin/next"), process.env.E2E_BUILT ? "start" : "dev", path.join(forge, "apps/web"), "-p", port], { cwd: run, env });
  await until("서버 켜짐", async () => (await fetch(`${base}/api/health`).catch(() => null))?.status, 90_000);
  const cookie = `dalgeurak_session=u.${token}`; const web = (url, body) => fetch(`${base}${url}`, { method: body ? "POST" : "GET", headers: { cookie, origin: base, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });

  // 연결 앱 로그인(사람이 화면에서 '허용'을 누르는 것까지)
  const CALLBACK = "http://127.0.0.1:1466/callback"; const verifier = randomBytes(32).toString("base64url");
  const client = await (await web("/api/oauth/register", { client_name: "달그락 연결 앱", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" })).json();
  const allowed = await (await web("/api/oauth/authorize", { client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" })).json();
  const tokens = await (await fetch(`${base}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code: new URL(allowed.redirect).searchParams.get("code"), redirect_uri: CALLBACK, code_verifier: verifier }) })).json();
  writeFileSync(path.join(helperHome, "dalgrak.json"), JSON.stringify({ server: base, client_id: client.client_id, token_endpoint: `${base}/api/oauth/token`, ...tokens, saved_at: new Date().toISOString() }));
  // 첫 화면의 컴파일 시간이 재는 값에 섞이지 않게 길을 한 번씩 데운다
  for (const url of ["/api/projects", "/api/helper/status", "/api/helper/jobs/none", `/api/helper/workspace?projectId=${id}`]) await web(url).catch(() => {});
  await web("/api/helper/chat", { projectId: id, text: "" }); await fetch(`${base}/api/helper/poll`, { method: "POST", body: "{}" }); await fetch(`${base}/api/mcp`, { method: "POST", body: "{}" });
  const connect = start("연결 앱", process.execPath, [path.join(helper, "bin/dalgrak-helper.mjs"), "--no-compile"], { cwd: run, env: { ...process.env, HOME: run, DALGRAK_HELPER_HOME: helperHome, DALGRAK_SERVER: base, DALGRAK_KEYCHAIN: "off", DALGRAK_CODING: "on", DALGRAK_WORK_DIR: path.join(run, "work"), DALGRAK_CLAUDE_BIN: path.join(here, "tests/e2e/fake-slow-engine.mjs"), FAKE_ENGINE_LOG: engineLog, FAKE_PROJECT: id, FAKE_WORK_MS: WORK } });
  await until("연결 앱 켜짐", async () => (await (await web("/api/helper/status")).json()).online).catch((e) => { throw new Error(`${e.message}\n${connect.text()}`); });
  await sleep(1500); // 연결 앱의 첫 인사(이름표 없음)가 지나가게
  const project = async () => (await (await web("/api/projects")).json()).projects.find((p) => p.id === id);
  // 물은 뒤 첫마디가 화면이 읽는 자리에 닿기까지
  const ask = async (text) => { const from = Date.now(); const r = await web("/api/helper/chat", { projectId: id, text }); const body = await r.json(); if (!r.ok) return { refused: r.status, body, ms: Date.now() - from };
    let at = 0; for (;;) { const s = await (await web(`/api/helper/jobs/${body.jobId}?from=${at}`)).json(); if (s.events?.some((e) => e.type === "delta" && e.text.trim())) return { ms: Date.now() - from, jobId: body.jobId }; if (s.finished) return { ms: null }; at += s.events?.length ?? 0; await sleep(50); } };
  const callsOf = (part) => { const all = lines(); const starts = all.filter((l) => l.what === "start" && l.text.includes(part)); return starts.flatMap((s) => all.filter((l) => l.pid === s.pid)); };

  if (timing) {
    const Q = "케이블은 몇 cm로 잘라요?"; const out = {};
    if (forge === here) await web(`/api/projects/${id}/board`, { auto: { on: false } });
    out.quiet = await ask(Q); await until("끝", () => callsOf(Q).some((l) => l.what === "end")); await sleep(800);
    out.quietEngine = callsOf(Q).map(({ what, name, size, fed, brief, coding }) => ({ what, name, size, fed, brief, coding }));
    if (forge === here) await web(`/api/projects/${id}/board`, { auto: { on: true } });
    const Q2 = "그럼 빨간 선은 어디에 꽂아요?"; void ask("펌웨어를 써 주세요"); await until("펌웨어 시작", () => lines().some((l) => l.name === "report_progress")); await sleep(1000);
    const from = Date.now(); let tries = 0; for (;;) { out.busy = await ask(Q2); tries++; if (!out.busy.refused) break; await sleep(500); }
    out.busy.ms = Date.now() - from; out.busy.tries = tries; await sleep(300); out.busyEngine = callsOf(Q2).map(({ what, name, size, fed, brief, coding }) => ({ what, name, size, fed, brief, coding }));
    console.log(JSON.stringify(out, null, 1)); console.log(connect.text().split("\n").slice(-12).join("\n"));
  } else {
    // 켜자마자: 지금 조립에 필요한 펌웨어 카드 하나가 단추 없이 뒤에서 시작한다. '나중에' 카드와 부르지 않은 카드는 가만히 있다
    await until("펌웨어가 뒤에서 시작", () => lines().some((l) => l.background && l.name === "report_progress"));
    must(lines().filter((l) => l.what === "start").length === 1, "저절로 시작한 일은 펌웨어 하나");
    const require = createRequire(import.meta.url); const { chromium } = require("playwright"); browser = await chromium.launch();
    const Q = "모터 선은 몇 cm로 잘라요?"; const open = async (width) => { const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } }); const page = await context.newPage(); if (process.env.TRACE) page.on("response", (r) => { if (/helper\/(chat|jobs)/.test(r.url())) console.log("  ", width, Date.now() % 1e6, r.request().method(), r.url().slice(-14), Math.round(r.request().timing().responseStart)); }); page.on("pageerror", (e) => console.log("화면 오류:", e.message)); await page.goto(`${base}/u/${token}?p=${id}`); await page.locator(".composer-area textarea").first().waitFor({ timeout: 60_000 }); await sleep(2000); const tour = page.getByRole("button", { name: "이어 가기" }); if (await tour.count()) { await tour.first().click(); await sleep(500); } return page; };
    const shot = (page, name) => page.screenshot({ path: path.join(shots, `${name}.png`) });
    const wide = await open(1440); const phone = await open(390);
    for (const [page, w] of [[wide, 1440], [phone, 390]]) { await page.locator(".behind-now").waitFor({ timeout: 20_000 }); must((await page.locator(".behind-now").innerText()).includes("펌웨어 작업 중"), `${w}: 짧은 표시 '펌웨어 작업 중'`); must(await page.locator(".composer-area textarea").first().isEnabled(), `${w}: 뒤에서 일하는 동안에도 말 칸을 쓸 수 있음`); await shot(page, `${w}-1-behind`); }
    await phone.locator(".composer-area textarea").first().fill(Q); const from = Date.now(); await phone.getByRole("button", { name: "메시지 보내기" }).click();
    await phone.getByText("모터 선은 12cm로").first().waitFor({ timeout: 20_000 }); must(await phone.locator(".tp-now").count() === 1 && !(await project()).messages.some((m) => m.text.includes("여유를 둔 길이예요")), "직접 쓴 말에도 답이 흐르는 동안 보임"); console.log(`• 물은 뒤 화면의 첫마디까지 ${Date.now() - from}ms`); await shot(phone, "390-2-answering");
    // 다른 기기: 새로 고치지 않아도 같은 턴이 보인다
    await wide.getByText("모터 선은 12cm로").first().waitFor({ timeout: 20_000 }); must(true, "다른 기기에도 같은 답이 보임"); await shot(wide, "1440-2-joined");
    const order = (page) => page.evaluate((q) => { const text = document.querySelector(".chat-scroll")?.innerText ?? ""; return { ask: text.indexOf(q), answer: text.indexOf("모터 선은 12cm로"), over: document.documentElement.scrollWidth - innerWidth }; }, Q);
    for (const [page, w] of [[wide, 1440], [phone, 390]]) { const o = await order(page); must(o.ask >= 0 && o.answer > o.ask, `${w}: 답이 물은 말 아래에 있음`); must(o.over <= 1, `${w}: 가로 넘침 없음`); }
    must(!lines().some((l) => l.background && l.what === "end"), "그동안 펌웨어 일은 아직 돌고 있음");
    await until("답 저장", async () => (await project()).messages.some((m) => m.role === "assistant" && m.text.includes("여유를 둔 길이예요")));
    const mine = callsOf(Q); must(mine.length && mine.every((l) => !l.coding) && !mine.some((l) => l.what === "tool"), "답하기 전에 get_project도 작업 폴더 열기도 하지 않음");
    // 답하는 중에 새로 고침
    // 화면 안에서 잰다: 단추를 누른 때부터 새 답의 첫 글자가 그려질 때까지
    await wide.evaluate(() => { const box = document.querySelector(".chat-scroll"); const count = () => box.innerText.split("모터 선은").length; const had = count(); let from = 0; addEventListener("click", () => { from ||= performance.now(); }, true); new MutationObserver(() => { if (from && !window.__first && count() > had) window.__first = performance.now() - from; }).observe(box, { subtree: true, childList: true, characterData: true }); });
    await wide.locator(".composer-area textarea").first().fill("서보 나사는 어느 것을 써요?"); await wide.getByRole("button", { name: "메시지 보내기" }).click(); await until("둘째 답 시작", () => lines().some((l) => l.what === "first" && callsOf("서보 나사").some((s) => s.pid === l.pid)));
    void wide.waitForFunction(() => window.__first).then(async () => console.log(`• 둘째 물음: 보내기를 누른 뒤 화면의 첫마디까지 ${await wide.evaluate(() => Math.round(window.__first))}ms ${process.env.E2E_BUILT ? "" : " (개발 서버)"}`), () => {});
    await phone.reload(); await phone.getByText("서보 나사는 어느 것을").first().waitFor({ timeout: 20_000 }); await until("새로 고친 화면의 답", async () => (await phone.locator(".chat-scroll").innerText()).split("서보 나사는 어느 것을")[1]?.includes("모터 선은 12cm로")); must(true, "새로 고쳐도 하던 답이 물은 말 아래에 보임"); await shot(phone, "390-3-reloaded");
    // 말하다가 한도에 닿아 멈춤: 한 말이 남는다
    await until("둘째 답 끝", async () => !(await (await web("/api/helper/status")).json()).turns.length);
    await phone.locator(".composer-area textarea").first().fill("멈춰 보는 시험이에요"); await phone.getByRole("button", { name: "메시지 보내기" }).click(); await until("멈춘 답", async () => (await project()).messages.some((m) => m.cut)); await sleep(1500);
    for (const [page, w] of [[phone, 390], [wide, 1440]]) { await page.getByText("먼저 전원을 끄고").first().waitFor({ timeout: 20_000 }); await shot(page, `${w}-4-cut`); } must(true, "멈춰도 하던 말이 남음");
    // 펌웨어가 끝남: 한 줄
    await until("펌웨어 끝", async () => (await project()).messages.some((m) => m.outcome), 90_000); 
    for (const [page, w] of [[phone, 390], [wide, 1440]]) { await page.locator(".behind-row").first().waitFor({ timeout: 20_000 }); await until(`${w}: 끝난 줄이 보이면 작업 중 표시는 사라짐`, async () => !(await page.locator(".behind-now").count()), 1500); must(await page.locator(".behind-row").count() === 1, `${w}: 끝난 일은 한 줄 (${(await page.locator(".behind-row").innerText()).replace(/\s+/g, " ").slice(0, 80)})`); must((await order(page)).over <= 1, `${w}: 가로 넘침 없음`); await shot(page, `${w}-5-finished`); }
    must((await project()).messages.at(-1).outcome, "끝난 일은 물음과 답 사이에 끼지 않음");
    await browser.close(); console.log("• 끝");
  }
} catch (error) { console.error(error); for (const k of [app]) if (k) console.error(k.text().slice(-3000)); process.exitCode = 1; }
finally { await browser?.close().catch(() => {}); for (const child of kids.reverse()) child.kill("SIGINT"); await sleep(1500); for (const child of kids) if (child.exitCode === null) child.kill("SIGKILL"); rmSync(run, { recursive: true, force: true }); }
