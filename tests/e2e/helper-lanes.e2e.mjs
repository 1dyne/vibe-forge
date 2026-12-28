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
    // 하위 달그락의 채팅: 프로젝트 아래의 줄로 뜨고, 열면 하는 말이 흐른다. 대장과의 대화와 입력칸은 가려지지 않는다
    const apart = (page) => page.evaluate(() => { const r = (q) => { const b = [...document.querySelectorAll(q)].map((e) => e.getBoundingClientRect()).find((b) => b.height); return b && { top: Math.round(b.top), bottom: Math.round(b.bottom), h: Math.round(b.height) }; }; return { crew: r(".crew-chat"), view: r(".chat-scroll,.tab-scroll"), box: r(".composer-area"), type: r(".composer-area textarea"), high: innerHeight, over: document.documentElement.scrollWidth - innerWidth }; });
    const clear = (o) => o.crew.h > 100 && o.view.h > 180 && o.view.bottom <= o.crew.top + 1 && o.crew.bottom <= o.box.top + 1 && o.box.bottom <= o.high + 1 && o.over <= 1;
    const row = wide.locator(".active-folder .crew-row[data-crew=hw]"); await row.waitFor(); const said = await row.innerText(); must(/HW/.test(said) && said.includes("로봇 펌웨어 쓰기") && said.includes("작업 중"), "1440: 프로젝트 아래에 HW 달그락의 채팅이 작업 중으로 보임");
    must(await wide.locator(".crew-row").count() === 1, "일하지 않는 달그락은 줄이 없음"); must((await row.locator("img").first().getAttribute("src")).startsWith("/characters/hw/"), "만들어 둔 HW 캐릭터 그림");
    await row.click(); await wide.locator(".crew-chat").getByText("코드를 채웠어요").first().waitFor({ timeout: 15_000 }); await shot(wide, "1440-1b-crew"); const big = await apart(wide); must(clear(big), `1440: 채팅을 열어도 대화와 입력칸이 가려지지 않음 ${JSON.stringify(big)}`);
    await phone.locator("button.behind-now").click(); await phone.locator(".crew-chat").getByText("코드를 채웠어요").first().waitFor({ timeout: 15_000 }); await shot(phone, "390-1b-crew"); const seen = await apart(phone); must(clear(seen), `390: 대화가 가려지지 않음 ${JSON.stringify(seen)}`);
    await phone.getByRole("button", { name: /채팅 닫기/ }).click(); await phone.getByRole("button", { name: "프로젝트 목록 열기" }).click(); await phone.locator(".active-folder .crew-row[data-crew=hw]").waitFor(); await sleep(400); await shot(phone, "390-1c-list");
    await phone.locator(".active-folder .crew-row[data-crew=hw]").click(); await phone.locator(".crew-chat").waitFor(); must(!(await phone.locator(".forge-app.nav-open").count()), "390: 목록에서 고르면 목록이 닫히고 채팅이 열림"); await phone.getByRole("button", { name: /채팅 닫기/ }).click();
    // 하위 달그락에게 직접 말한다: 일하는 도중에 읽고 그 자리에서 답한다. 대장과의 대화에는 섞이지 않는다
    if (process.env.CREW !== "off") { const box = wide.locator(".crew-write textarea"), T = "왼쪽 모터부터 돌게 해 주세요"; await box.fill(T); await box.press("Enter"); await wide.locator(".crew-said.is-mine", { hasText: T }).waitFor(); await wide.locator(".crew-chat").getByText(`알겠어요, 바꿀게요: ${T}`).first().waitFor({ timeout: 15_000 });
      const told = lines().find((l) => l.what === "told"); must(told?.background && told.text.startsWith("[사용자가 직접 한 말]") && !lines().some((l) => l.what === "end" && l.pid === told.pid), "1440: 일하는 도중에 한 말을 하던 일 안에서 읽고 답함"); await until("읽은 말에는 기다림 표시가 없음", async () => !(await wide.locator(".crew-said.is-mine [role=status]").count())); await shot(wide, "1440-1e-crew-talk");
      must(await box.inputValue() === "" && !(await wide.locator(".chat-scroll").innerText()).includes(T), "보낸 칸은 비고, 대장과의 대화에는 섞이지 않음"); await phone.locator("button.behind-now").click(); await phone.locator(".crew-said.is-mine", { hasText: T }).waitFor({ timeout: 15_000 }); await sleep(500); await shot(phone, "390-1e-crew-talk"); must(clear(await apart(phone)), `390: 말하는 칸이 있어도 가려지지 않음 ${JSON.stringify(await apart(phone))}`); await phone.getByRole("button", { name: /채팅 닫기/ }).click(); }
    // 대장이 컴파일을 직접 하려 해도 담당에게 넘어가고, 답은 바로 온다
    await wide.locator(".composer-area textarea").first().fill("서버 컴파일이 안 돼요"); const handFrom = Date.now(); await wide.getByRole("button", { name: "메시지 보내기" }).click();
    await wide.getByText("컴파일은 HW 달그락에게 맡겼어요").first().waitFor({ timeout: 20_000 }); console.log(`• 컴파일을 물은 뒤 '맡겼어요'까지 ${Date.now() - handFrom}ms`); await shot(wide, "1440-1d-handed");
    must((await project()).board.cards.some((c) => c.owner === "hw" && c.turn === "agent"), "넘긴 일은 HW의 카드"); await until("맡긴 답 끝", async () => !(await (await web("/api/helper/status")).json()).turns.length);
    await phone.locator(".composer-area textarea").first().fill(Q); const from = Date.now(); await phone.getByRole("button", { name: "메시지 보내기" }).click();
    await phone.getByText("모터 선은 12cm로").first().waitFor({ timeout: 20_000 }); must(await phone.locator(".tp-now").count() === 1 && !(await project()).messages.some((m) => m.text.includes("여유를 둔 길이예요")), "직접 쓴 말에도 답이 흐르는 동안 보임"); console.log(`• 물은 뒤 화면의 첫마디까지 ${Date.now() - from}ms`); await shot(phone, "390-2-answering");
    // 다른 기기: 새로 고치지 않아도 같은 턴이 보인다
    await wide.getByText("모터 선은 12cm로").first().waitFor({ timeout: 20_000 }); must(true, "다른 기기에도 같은 답이 보임"); await shot(wide, "1440-2-joined");
    const order = (page) => page.evaluate((q) => { const text = document.querySelector(".chat-scroll")?.innerText ?? ""; return { ask: text.indexOf(q), answer: text.indexOf("모터 선은 12cm로"), over: document.documentElement.scrollWidth - innerWidth }; }, Q);
    for (const [page, w] of [[wide, 1440], [phone, 390]]) { const o = await order(page); must(o.ask >= 0 && o.answer > o.ask, `${w}: 답이 물은 말 아래에 있음`); must(o.over <= 1, `${w}: 가로 넘침 없음`); }
    // 확인하는 순간이 아니라 기록된 시각으로 본다: 화면을 찍는 동안 뒤의 일이 끝날 수 있다
    { const all = lines(), ask = all.find((x) => x.what === "start" && x.text?.includes(Q)), said = all.find((l) => l.pid === ask?.pid && l.what === "first"); const busy = [...new Set(all.filter((l) => l.background && l.at <= said?.at).map((l) => l.pid))].filter((pid) => !all.some((l) => l.pid === pid && l.what === "end" && l.at <= said.at)); if (!busy.length) console.error("시작한 일:", JSON.stringify(all.filter((l) => l.what === "start" || l.what === "end"))); must(said && busy.length, "그동안 펌웨어 일은 아직 돌고 있음"); }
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
    // 넘긴 컴파일은 같은 방의 앞일이 끝난 뒤 스스로 시작해 끝난다: 끝난 일마다 한 줄, 모두 두 줄
    await until("넘긴 컴파일도 끝", async () => (await project()).messages.filter((m) => m.outcome).length === 2, 60_000); { const p = await project(), card = p.board.cards.find((c) => c.id.startsWith("do-")); if (card?.turn !== "done") console.error("카드:", JSON.stringify(p.board.cards.map((c) => [c.id, c.title, c.turn, c.status, c.updatedAt])), "끝난 말:", JSON.stringify(p.messages.filter((m) => m.outcome).map((m) => [m.text.slice(0, 80), m.outcome, m.at ?? m.createdAt])), "일:", JSON.stringify(lines().filter((l) => ["start", "end"].includes(l.what)).map((l) => [l.at, l.pid, l.what, l.text?.slice(0, 40)]))); must(card?.turn === "done", "넘긴 카드가 끝남"); }
    for (const [page, w] of [[phone, 390], [wide, 1440]]) { await page.locator(".behind-row").first().waitFor({ timeout: 20_000 }); await until(`${w}: 끝난 줄이 보이면 작업 중 표시는 사라짐`, async () => !(await page.locator(".behind-now").count()), 15_000); await until(`${w}: 두 줄`, async () => await page.locator(".behind-row").count() === 2, 12_000); must(true, `${w}: 끝난 일은 한 줄씩 (${(await page.locator(".behind-row").first().innerText()).replace(/\s+/g, " ").slice(0, 80)})`); must((await order(page)).over <= 1, `${w}: 가로 넘침 없음`); await shot(page, `${w}-5-finished`); }
    must((await project()).messages.at(-1).outcome, "끝난 일은 물음과 답 사이에 끼지 않음");
    // 끝난 채팅은 흐리게 남고, 열면 한 말이 있다
    must(/끝남/.test(await wide.locator(".active-folder .crew-rows").innerText()) && await wide.locator(".active-folder .crew-row").count() === 1, "끝난 채팅은 달그락마다 한 줄, '끝남'"); await shot(wide, "1440-6-settled");
    // 쉬고 있는 달그락에게 말하면 바로 새 턴으로 답한다
    { /* 옛 연결 앱(CREW=off)은 방의 보통 대화로 답한다 */ const REPLY = process.env.CREW === "off" ? "여유를 둔 길이예요" : "왼쪽 모터부터 돌게 해 뒀어요", box = wide.locator(".crew-write textarea"); if (!(await box.count())) await wide.locator(".active-folder .crew-row[data-crew=hw]").click(); await box.fill("어디까지 했어요?"); await wide.locator(".crew-write button").click(); await wide.locator(".crew-chat").getByText(REPLY).first().waitFor({ timeout: 20_000 }); await until("직접 한 말의 답 저장", async () => (await project()).messages.some((m) => m.direct && m.outcome)); await sleep(800); await shot(wide, "1440-6b-crew-answer");
      must(await wide.locator(".behind-row").count() === 2 && await wide.locator(".crew-chat").getByText(REPLY).count() === 1, "쉬던 달그락이 바로 답함: 답은 한 번, 대장과의 대화에는 줄이 늘지 않음"); }
    // 전지를 바로 이은 프로젝트: 이미 조립 중이어도 끄는 법을 묻는다
    for (const [page, w] of [[phone, 390], [wide, 1440]]) { if (w === 390) await page.getByRole("button", { name: "프로젝트 목록 열기" }).click(); await page.locator(".folder-name", { hasText: "전지 로봇" }).click(); if (w === 390) await page.locator(".forge-app:not(.nav-open)").waitFor();
      if (w === 390) await page.locator(".chat-swap").click(); const pick = page.getByText("스위치 없이 자동 잠자기").first(); await pick.waitFor({ timeout: 15_000 }).catch(async (e) => { await shot(page, `${w}-7-fail`); throw e; }); await pick.scrollIntoViewIfNeeded(); await sleep(400); await shot(page, `${w}-7-power`); }
    must(true, "전원 끄는 법 카드가 두 폭에서 보임"); await wide.getByText("스위치 달기").first().click(); await sleep(300); const go = wide.getByRole("button", { name: "이 길로 가기" }).first(); await go.click();
    const power = async () => (await (await web("/api/projects")).json()).projects.find((p) => p.id === cell); await until("고른 답 저장", async () => (await power()).known?.some((k) => k.topic === "전원 스위치" && k.text === "스위치 달기"));
    await wide.getByText("전원 스위치를 설계에 넣을게요").first().waitFor({ timeout: 25_000 }); await shot(wide, "1440-8-power-answered"); must((await power()).board.cards.filter((c) => c.id === "power-switch").length === 1, "한 번만 묻고, 고른 답이 대장에게 감");
    await browser.close(); console.log("• 끝");
  }
} catch (error) { console.error(error); console.error("가짜 AI:", JSON.stringify(lines().slice(-14))); try { console.error("상태:", await (await fetch(`${base}/api/helper/status`, { headers: { cookie: globalThis.e2eCookie } })).text()); } catch { /* 서버가 꺼졌으면 넘어간다 */ } for (const k of [app]) if (k) console.error(k.text().slice(-3000)); process.exitCode = 1; }
finally { await browser?.close().catch(() => {}); for (const child of kids.reverse()) child.kill("SIGINT"); await sleep(1500); for (const child of kids) if (child.exitCode === null) child.kill("SIGKILL"); rmSync(run, { recursive: true, force: true }); process.exit(process.exitCode ?? 0); }
