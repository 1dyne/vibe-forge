// 채팅창의 음성: 진짜 서버와 진짜 연결 앱에, 브라우저의 듣기·읽기만 가짜로 끼워 처음부터 끝까지 돌린다.
// 마이크 소리를 글로 옮기는 정확도와 실제 목소리는 여기서 확인하지 않는다(사람이 크롬·엣지에서 듣는다).
//
// 쓰는 법: NODE_PATH=$(npm root -g) node tests/e2e/voice-talk.e2e.mjs <연결 앱 폴더> <스크린샷 폴더> [--port 4171]   (E2E_BUILT=1: next build를 마친 서버로)
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const here = path.resolve(import.meta.dirname, "../.."); const argv = process.argv.slice(2);
const opt = (name, other) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : other);
const helper = path.resolve(argv[0]); const shots = path.resolve(argv[1]); const timing = false;
const forge = path.resolve(opt("--forge", here)); const port = opt("--port", "4171"); const base = `http://localhost:${port}`;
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
  const { token, id, cell } = JSON.parse(seeded.stdout.trim().split("\n").at(-1));
  app = start("서버", process.execPath, [path.join(forge, "node_modules/next/dist/bin/next"), process.env.E2E_BUILT ? "start" : "dev", path.join(forge, "apps/web"), "-p", port], { cwd: run, env });
  await until("서버 켜짐", async () => (await fetch(`${base}/api/health`).catch(() => null))?.status, 90_000);
  const cookie = `dalgeurak_session=u.${token}`; globalThis.e2eCookie = cookie; const web = (url, body) => fetch(`${base}${url}`, { method: body ? "POST" : "GET", headers: { cookie, origin: base, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });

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
  await web(`/api/projects/${id}/board`, { auto: { on: false } });
  const require = createRequire(import.meta.url); const { chromium } = require("playwright"); browser = await chromium.launch();
  const fake = () => {
    window.ears = []; window.said = []; window.sayMs = 700;
    window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { window.ears.push(this); } abort() { window.ears = window.ears.filter((r) => r !== this); } };
    window.hear = (text, isFinal = true) => { const r = window.ears.at(-1); if (!r) throw new Error("듣고 있지 않음"); r.results = [...(r.results ?? []).filter((x) => x.isFinal), { isFinal, 0: { transcript: text } }]; r.onresult({ resultIndex: 0, results: r.results }); };
    let now; const synth = { getVoices: () => [], resume() {}, speak(u) { window.said.push(u.text); now = setTimeout(() => u.onend?.(), window.sayMs); }, cancel() { clearTimeout(now); window.hushed = (window.hushed ?? 0) + 1; } };
    Object.defineProperty(window, "speechSynthesis", { value: synth }); window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
  };
  for (const width of [1440, 390]) {
    const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, ...(width === 390 ? { hasTouch: true, isMobile: true } : {}) }); await context.addInitScript(fake);
    const page = await context.newPage(); const errors = []; page.on("pageerror", (e) => errors.push(e.message));
    const first = await page.goto(`${base}/u/${token}?p=${id}`); must(first.headers()["permissions-policy"]?.includes("microphone=(self)"), `${width}: 이 사이트에서 마이크를 쓸 수 있음`);
    await page.locator(".composer-area textarea").first().waitFor({ timeout: 60_000 }); await sleep(2000); const tour = page.getByRole("button", { name: "이어 가기" }); if (await tour.count()) { await tour.first().click(); await sleep(500); }
    const shot = (name) => page.screenshot({ path: path.join(shots, `voice-${width}-${name}.png`) }); const bar = (state) => page.locator(`[data-voice=${state}]`).waitFor({ timeout: 15_000 }); const said = () => page.evaluate(() => window.said); const box = page.locator(".composer-area textarea").first();
    await shot("0"); const over = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth); must(over <= 1, `${width}: 옆으로 넘치지 않음`);
    // 받아쓰기: 입력창에 적기만 한다
    await page.getByRole("button", { name: "받아쓰기", exact: true }).click(); await page.evaluate(() => window.hear("케이블 길이")); await until("받아쓰기", async () => await box.inputValue() === "케이블 길이"); await shot("1-dictate");
    await page.getByRole("button", { name: "받아쓰기 끝내기" }).click(); must(await page.evaluate(() => window.ears.length) === 0, `${width}: 끝내면 마이크를 놓음`); await box.fill("");
    // 음성 대화: 말이 끝나면 저절로 보내고, 답을 읽고, 다시 듣는다
    await page.getByRole("button", { name: "음성 대화" }).click(); await bar("listen"); await page.evaluate(() => window.hear("모터 선은 몇 센티로", false)); await shot("2-listen"); await page.evaluate(() => window.hear("모터 선은 몇 센티로 잘라"));
    await bar("speak"); await shot("3-speak"); await until("답을 끝까지 읽음", async () => (await said()).length >= 3); must((await said())[0].startsWith("모터 선은 12cm로"), `${width}: 답을 문장마다 소리로 읽음`); await bar("listen");
    must(lines().filter((l) => l.what === "start").at(-1).aloud, `${width}: AI는 음성 대화인 줄 앎`);
    must((await project()).messages.filter((m) => m.role === "user").at(-1).text === "모터 선은 몇 센티로 잘라", `${width}: 대화에는 한 말만 남음`);
    // 찾아봐야 하는 말: 먼저 말하고 다녀온다
    await sleep(800); await page.evaluate(() => { window.said = []; window.hear("서보 전류 얼마나 써"); }); await bar("away"); must((await said()).join() === "잠시만요, 서보 전류를 알아보고 올게요.", `${width}: 다녀온다고 먼저 말함`); await shot("4-away");
    await until("돌아와서 답함", async () => (await said()).some((t) => t.includes("700mA"))); must((await said()).filter((t) => t.startsWith("잠시만요")).length === 1, `${width}: 다녀온다는 말은 한 번`);
    // 끼어들기: 컴퓨터는 말로, 휴대폰은 단추로
    await bar("listen"); await sleep(3000); await page.evaluate(() => { window.said = []; window.sayMs = 6000; window.hushed = 0; window.hear("모터 선 다시 알려 줘"); }); await bar("speak");
    if (width === 1440) await page.evaluate(() => window.hear("잠깐 노란 선은 어디야")); else { must(await page.evaluate(() => window.ears.length) === 0, "390: 말하는 동안에는 듣지 않음"); await page.getByRole("button", { name: "그만 듣기" }).click(); }
    await until("말을 멈춤", async () => page.evaluate(() => window.hushed > 0)); await page.locator("[data-voice=speak]").waitFor({ state: "detached", timeout: 3000 }); must(await page.evaluate(() => window.ears.length) === 1, `${width}: 멈추고 바로 들음`);
    if (width === 1440) await until("끼어든 말도 답을 받음", async () => (await project()).messages.some((m) => m.role === "user" && m.text === "잠깐 노란 선은 어디야"));
    await page.getByRole("button", { name: "마이크 끄기" }).click(); await bar("muted"); must(await page.evaluate(() => window.ears.length) === 0, `${width}: 마이크 끄기`);
    await page.getByRole("button", { name: "끝내기", exact: true }).click(); await page.locator(".voice-bar").waitFor({ state: "detached" }); must(!errors.length, `${width}: 화면 오류 없음 ${errors.join()}`); await sleep(6000); await context.close();
  }
  console.log("통과");
} catch (error) { console.error(error); console.error("가짜 AI:", JSON.stringify(lines().slice(-8))); process.exitCode = 1; }
finally { await browser?.close().catch(() => {}); for (const child of kids.reverse()) child.kill("SIGINT"); await sleep(1500); for (const child of kids) if (child.exitCode === null) child.kill("SIGKILL"); rmSync(run, { recursive: true, force: true }); process.exit(process.exitCode ?? 0); }
