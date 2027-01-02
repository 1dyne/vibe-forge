// 만들기 화면의 실시간 대화: 켜기 → 말로 묻기 → 보여 주기 → 확인 중 말 → 답 → 끝내기, 그리고 허락을 거절한 경우.
// 진짜 서버(APP_MODE=mock)에, 카메라는 크로미움의 가짜 카메라, 말을 글로 옮기기와 목소리는 가짜로 끼운다.
// 실제 휴대폰, 실제 목소리와 받아쓰기, 실제 AI의 빠르기는 여기서 확인하지 않는다.
//
// 쓰는 법: npm run build 뒤에 NODE_PATH=$(npm root -g) node tests/e2e/live-call.e2e.mjs <스크린샷 폴더> --path server|helper [--only 390|1440|denied] [--port 4181]
//   server: 웹 안의 AI(연습 모드의 가짜 모델) · helper: 연결 앱 자리에 선 가짜(같은 주소로 일을 받고 답을 올린다)
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes, randomUUID } from "node:crypto";
import { mkdirSync, mkdtempSync, rmSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const here = path.resolve(import.meta.dirname, "../.."), argv = process.argv.slice(2), opt = (name, other) => (argv.includes(name) ? argv[argv.indexOf(name) + 1] : other);
const shots = path.resolve(argv[0]), way = opt("--path", "server"), only = opt("--only", ""), port = opt("--port", way === "server" ? "4181" : "4182"), base = `http://localhost:${port}`;
mkdirSync(shots, { recursive: true }); const run = mkdtempSync(path.join(tmpdir(), "dalgrak-live-call-"));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); };
const until = async (what, fn, ms = 20_000) => { const end = Date.now() + ms; for (;;) { const v = await fn(); if (v) return v; if (Date.now() > end) throw new Error(`기다리다 멈춤: ${what}`); await sleep(80); } };
const env = { ...process.env, APP_MODE: "mock", APP_PASSWORD: "e2e-only", SESSION_SECRET: randomBytes(32).toString("hex"), APP_BASE_URL: base, WEB_AI_MOCK_STEP_MS: "4500" }; delete env.NODE_ENV; delete env.DATABASE_URL; delete env.ANTHROPIC_API_KEY;
let app, browser, over = false, log = "";
const jobs = []; // 가짜 연결 앱이 받은 일
try {
  const seeded = spawnSync(path.join(here, "node_modules/.bin/tsx"), [path.join(here, "tests/e2e/places-seed.mts"), here], { cwd: run, env, encoding: "utf8" });
  if (seeded.status !== 0) throw new Error(seeded.stderr);
  const { token, id } = JSON.parse(seeded.stdout.trim().split("\n").at(-1));
  app = spawn(process.execPath, [path.join(here, "node_modules/next/dist/bin/next"), "start", path.join(here, "apps/web"), "-p", port], { cwd: run, env, stdio: ["ignore", "pipe", "pipe"] }); for (const out of [app.stdout, app.stderr]) out.on("data", (c) => { log += c; });
  await until("서버 켜짐", async () => (await fetch(`${base}/api/health`).catch(() => null))?.status, 60_000);
  const cookie = `dalgeurak_session=u.${token}`, web = (url, body) => fetch(`${base}${url}`, { method: body ? "POST" : "GET", headers: { cookie, origin: base, "content-type": "application/json" }, ...(body ? { body: JSON.stringify(body) } : {}) });
  await web(`/api/projects/${id}/board`, { auto: { on: false } });
  if (way === "helper") {
    const CALLBACK = "http://127.0.0.1:1466/callback", verifier = randomBytes(32).toString("base64url");
    const client = await (await web("/api/oauth/register", { client_name: "달그락 연결 앱", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" })).json();
    const allowed = await (await web("/api/oauth/authorize", { client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" })).json();
    const tokens = await (await fetch(`${base}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code: new URL(allowed.redirect).searchParams.get("code"), redirect_uri: CALLBACK, code_verifier: verifier }) })).json();
    const call = (url, body) => fetch(`${base}${url}`, { method: "POST", headers: { authorization: `Bearer ${tokens.access_token}`, "content-type": "application/json" }, body: JSON.stringify(body) }).then((r) => r.json());
    const device = { id: randomUUID(), startedAt: Date.now(), label: "연습용 컴퓨터" };
    void (async () => { while (!over) {
      const got = await call("/api/helper/poll", { version: "0.9.3", model: "claude-opus", account: "연습", coding: "on", device, wait: true }).catch(() => null); const job = got?.job; if (!job) { await sleep(300); continue; }
      jobs.push(job); const say = (...events) => call(`/api/helper/jobs/${job.id ?? job.jobId}`, { events }), photo = JSON.stringify(job.images ?? []).length > 100;
      await sleep(600); await say({ type: "status", text: "만들기 가이드 읽기" }); await sleep(3600);
      const answer = photo ? "가운데 핀을 볼게요. 납이 옆 핀까지 번져 있어요. 전원을 빼고, 붙은 납을 다시 녹여 끌어내요." : "빨간 선이에요. 보드의 3V3 자리에 이어요.";
      for (const part of answer.split(/(?<=\. )/)) { await say({ type: "delta", text: part }); await sleep(700); }
      await say({ type: "done", text: answer });
    } })();
    await until("연결 앱 켜짐", async () => (await (await web("/api/helper/status")).json()).online);
  }
  const { chromium } = createRequire(import.meta.url)("playwright");
  const device = ["--use-fake-device-for-media-stream"]; browser = await chromium.launch({ args: [...device, "--use-fake-ui-for-media-stream"] });
  const fake = ([denyMic]) => {
    window.states = []; new MutationObserver(() => { const now = document.querySelector("[data-live-call]")?.dataset.liveCall; if (now && now !== window.states.at(-1)) window.states.push(now); }).observe(document, { subtree: true, childList: true, attributes: true, attributeFilter: ["data-live-call"] });
    window.ears = []; window.said = []; window.tracks = [];
    window.SpeechRecognition = window.webkitSpeechRecognition = class { start() { if (denyMic) { setTimeout(() => this.onerror?.({ error: "not-allowed" }), 50); return; } window.ears.push(this); } abort() { window.ears = window.ears.filter((r) => r !== this); } };
    window.hear = (text) => { const r = window.ears.at(-1); r.onresult({ resultIndex: 0, results: [{ isFinal: true, 0: { transcript: text } }] }); };
    let now; Object.defineProperty(window, "speechSynthesis", { value: { getVoices: () => [], resume() {}, speak(u) { if (!u.text.trim()) return; window.said.push(u.text); now = setTimeout(() => u.onend?.(), 650); }, cancel() { clearTimeout(now); } } }); window.SpeechSynthesisUtterance = class { constructor(text) { this.text = text; } };
    const real = navigator.mediaDevices?.getUserMedia.bind(navigator.mediaDevices); if (real) navigator.mediaDevices.getUserMedia = async (want) => { window.wanted = want; if (denyMic) throw new DOMException("Permission denied", "NotAllowedError"); const got = await real(want); window.tracks.push(...got.getTracks()); return got; };
    try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: false })); } catch { /* 첫 빈 창 */ }
  };
  const open = async (from, width, deny = false) => {
    const context = await from.newContext({ viewport: { width, height: width === 390 ? 844 : 900 }, deviceScaleFactor: width === 390 ? 2 : 1, ...(width === 390 ? { hasTouch: true, isMobile: true } : {}) }); await context.addInitScript(fake, [deny]);
    const page = await context.newPage(); page.setDefaultTimeout(15_000); const errors = [], sent = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("request", (r) => { if (r.url().endsWith("/api/helper/chat") && r.method() === "POST") sent.push(r.postDataJSON()); });
    const first = await page.goto(`${base}/u/${token}?p=${id}`); must(/camera=\(self\)/.test(first.headers()["permissions-policy"] ?? ""), `${width}: 이 사이트 안에서만 카메라를 쓸 수 있음`);
    const button = page.getByRole("button", { name: "실시간 대화" }); const tab = page.getByRole("tab", { name: /만들기/ }).or(page.getByRole("button", { name: /^만들기/ })); await button.or(tab).first().waitFor({ timeout: 40_000 }); if (!await button.count()) { await tab.first().click(); }
    await button.waitFor(); const shot = (name) => page.screenshot({ path: path.join(shots, `${way}-${width}-${name}.png`) }), state = (name, ms = 15_000) => page.locator(`[data-live-call=${name}]`).waitFor({ timeout: ms }), passed = (name, ms) => until(`지나간 상태 ${name}`, () => page.evaluate((n) => window.states.includes(n), name), ms), said = () => page.evaluate(() => window.said);
    const hear = async (text) => { await until("듣는 중", () => page.evaluate(() => window.ears.length > 0)); await page.evaluate((t) => { window.states = []; window.hear(t); }, text); };
    return { context, page, errors, sent, button, shot, state, passed, said, hear };
  };
  for (const width of [390, 1440].filter((w) => !only || only === String(w))) {
    const t = await open(browser, width), { page, shot, state, passed, said, hear } = t;
    must(await page.evaluate(() => window.tracks.length + window.ears.length) === 0, `${width}: 켜기 전에는 카메라도 마이크도 쓰지 않음`);
    await t.button.scrollIntoViewIfNeeded(); await shot("0-step"); await t.button.click(); await page.getByRole("button", { name: "시작" }).waitFor(); await shot("1-lobby"); must(await page.evaluate(() => window.tracks.length) === 0, `${width}: 시작을 누르기 전에는 허락을 묻지 않음`);
    await page.getByRole("button", { name: "시작" }).click(); await state("listen"); await page.locator("[data-camera=on]").waitFor();
    const want = await page.evaluate(() => window.wanted); must(want.audio === false && want.video.facingMode.ideal === "environment", `${width}: 뒤쪽 카메라, 소리는 안 받음`);
    await sleep(600); await shot("2-listen"); must(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth) <= 1, `${width}: 옆으로 넘치지 않음`);
    // 말로 묻기
    await hear("빨간 선은 어디에 이어"); await state("check"); await until("하는 일을 말함", async () => (await said()).some((x) => x.endsWith("고 있어요.") && !x.includes("확인하고")));
    await page.locator("[data-doing]").waitFor(); await passed("check"); await shot("3-check");
    await passed("speak"); await page.locator("[data-live-call] [data-answer]").first().waitFor(); await shot("4-speak"); await state("listen");
    must(t.sent.length === 1 && t.sent[0].voice && t.sent[0].live && !t.sent[0].images && t.sent[0].text.includes("빨간 선은 어디에 이어") && /물음 id: /.test(t.sent[0].text) && /\n할 일: /.test(t.sent[0].text), `${width}: 말과 단계의 맥락만 감`);
    // 봐 줘: 세고, 한 장 찍고, 다시 찍고, 보낸다
    await page.evaluate(() => { window.said = []; }); await hear("이거 맞게 됐는지 봐 줘"); await state("count"); await shot("5-count"); must((await said())[0].startsWith("가만히 있어 주세요"), `${width}: 가만히 있어 달라고 말함`);
    await page.getByAltText("찍은 사진").waitFor(); await page.getByRole("button", { name: "다시 찍기" }).click(); await state("count"); await page.getByAltText("찍은 사진").waitFor(); must(t.sent.length === 1, `${width}: 다시 찍는 동안 보내지 않음`); await shot("6-shot");
    await until("저절로 보냄", () => t.sent.length === 2); must(t.sent[1].images.length === 1 && t.sent[1].images[0].dataUrl.startsWith("data:image/jpeg"), `${width}: 사진은 한 장`);
    await until("사진을 받았다고 말함", async () => (await said()).includes("사진 받았어요. 확인하고 있어요.")); await passed("speak"); await until("답 둘", async () => await page.locator("[data-live-call] [data-answer]").count() === 2); await sleep(500); await shot("7-feedback"); await state("listen", 20_000);
    if (way === "helper") { must((await said()).includes("가운데 핀을 볼게요.") && (await said()).some((x) => x.includes("전원을 빼고")), `${width}: 답을 문장마다, 주의도 그대로 읽음`); must(JSON.stringify(jobs.at(-1)).includes("실시간 대화예요"), `${width}: AI는 실시간 대화인 줄 앎`); }
    // 단계로 돌아갔다가 다시 크게
    await page.getByRole("button", { name: /^단계 보기/ }).click(); await page.locator("[data-small=true]").waitFor(); await sleep(300); await shot("8-small"); must(await page.evaluate(() => window.tracks.at(-1).readyState) === "live", `${width}: 단계를 보는 동안에도 이어짐`); await page.getByRole("button", { name: "대화 크게 보기" }).click();
    await page.getByRole("button", { name: "카메라 앞뒤 바꾸기" }).click(); await until("앞쪽", () => page.evaluate(() => window.wanted.video.facingMode.ideal === "user" && window.tracks[0].readyState === "ended"));
    await page.locator("[data-camera=on]").waitFor(); await page.getByRole("button", { name: "끝내기", exact: true }).click(); await page.locator("[data-live-call]").waitFor({ state: "detached" });
    must(await page.evaluate(() => window.tracks.every((x) => x.readyState === "ended") && window.ears.length === 0), `${width}: 끝내면 카메라와 마이크를 바로 놓음`); await sleep(1500); must(t.sent.length === 2, `${width}: 저절로 더 보낸 것이 없음`); must(!t.errors.length, `${width}: 화면 오류 없음 ${t.errors.join()}`); await t.context.close();
  }
  // 둘 다 거절: 글로 묻고 답은 화면과 소리로
  if (!only || only === "denied") {
  await browser.close(); browser = await chromium.launch({ args: device }); 
  const t = await open(browser, 390, true), { page } = t; await t.button.click(); await page.getByRole("button", { name: "시작" }).click(); await page.locator("[data-camera=denied]").waitFor(); await t.state("muted"); await t.shot("9-denied");
  await page.getByLabel("글로 묻기").fill("다음은 뭐야"); await page.getByLabel("글로 묻기").press("Enter"); await t.passed("speak", 25_000); must(t.sent.length === 1, "거절해도 글로 묻고 소리로 답을 들음"); await t.state("muted", 20_000);
  await page.getByRole("button", { name: "보여 주기" }).click(); await page.getByText("사진 고르기").waitFor(); await t.shot("10-pick"); must(t.sent.length === 1, "카메라가 없으면 사진을 고르게 함"); must(!t.errors.length, `거절: 화면 오류 없음 ${t.errors.join()}`);
  }
  console.log(`통과 (${way}${only ? ` ${only}` : ""})`);
} catch (error) { console.error(error); console.error(log.slice(-1500)); const pages = browser?.contexts().flatMap((c) => c.pages()) ?? []; await pages[0]?.screenshot({ path: path.join(shots, `${way}-failed.png`) }).catch(() => {}); console.error("한 말:", await pages[0]?.evaluate(() => window.said).catch(() => null)); process.exitCode = 1; }
finally { over = true; await browser?.close().catch(() => {}); app?.kill("SIGINT"); await sleep(800); if (app?.exitCode === null) app.kill("SIGKILL"); rmSync(run, { recursive: true, force: true }); process.exit(process.exitCode ?? 0); }
