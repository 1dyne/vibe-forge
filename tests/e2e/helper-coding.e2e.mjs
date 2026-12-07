// 연결 앱의 코드 작업을 화면이 어떻게 보여 주는지 처음부터 끝까지 돌린다 (가짜 연결 앱).
//
// 실제 Claude Code·Codex·보드는 여기서 확인하지 않는다. 연결 앱 자리에는 이 스크립트가 서서
// OAuth로 로그인하고 /api/helper/poll·/api/helper/jobs/[id]를 대신 돈다.
//   - 코딩 권한 상태(아직 안 물음 → 켜짐)
//   - "연결 앱 창에서 확인을 기다리고 있어요" (approval 사건, 그리고 옛 연결 앱의 진행 글)
//   - 마지막 소식 시각
//   - 그 턴의 답 아래 접힌 "내 컴퓨터에서 한 일" (끝난 화면: 명령 원문까지 · 새로 고친 뒤: 요약만)
//   - 1280폭과 390폭에서 가로 넘침이 없는지
//
// 쓰는 법: 개발 서버를 APP_MODE=mock, APP_PASSWORD와 함께 띄우고
//   node tests/e2e/helper-coding.e2e.mjs http://localhost:3100 <APP_PASSWORD> <스크린샷 폴더>
import { createHash, randomBytes } from "node:crypto";
import { mkdir } from "node:fs/promises";
import { createRequire } from "node:module";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [base = "http://localhost:3100", password = process.env.APP_PASSWORD, shots = "test-results/helper-coding-e2e"] = process.argv.slice(2);
await mkdir(shots, { recursive: true });
const log = (...a) => console.log("•", ...a);
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); log("확인:", msg); };
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "코드 작업 e2e" }) })).json();
const dash = new URL(invited.dashboardUrl);
const linkToken = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
const userCookie = `dalgeurak_session=u.${linkToken}`;
const created = (await (await fetch(`${base}/api/mcp/${linkToken}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "create_project", arguments: { idea: "화분이 마르면 알려 주는 장치", plan: { projectName: "코드 작업 화분", oneLiner: "흙이 마르면 알려 줘요", reply: "좋아요", slotUpdates: [], tasks: [] } } } }) })).json()).result;
const projectId = created.structuredContent.id;
must(projectId, "프로젝트 만들기");

// ── 가짜 연결 앱 ──
const CALLBACK = "http://127.0.0.1:1466/callback";
const client = await (await fetch(`${base}/api/oauth/register`, { method: "POST", headers: { "content-type": "application/json", origin: base }, body: JSON.stringify({ client_name: "달그락 연결 앱", redirect_uris: [CALLBACK], token_endpoint_auth_method: "none" }) })).json();
const verifier = randomBytes(32).toString("base64url");
const allowed = await (await fetch(`${base}/api/oauth/authorize`, { method: "POST", headers: { "content-type": "application/json", origin: base, cookie: userCookie }, body: JSON.stringify({ client_id: client.client_id, redirect_uri: CALLBACK, code_challenge: createHash("sha256").update(verifier).digest("base64url"), state: "s", decision: "allow" }) })).json();
const code = new URL(allowed.redirect).searchParams.get("code");
const tokens = await (await fetch(`${base}/api/oauth/token`, { method: "POST", headers: { "content-type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ grant_type: "authorization_code", client_id: client.client_id, code, redirect_uri: CALLBACK, code_verifier: verifier }).toString() })).json();
const bearer = { authorization: `Bearer ${tokens.access_token}`, "content-type": "application/json" };
let coding = "ask"; let helperOn = true; let job = null; let script = null;
const hello = async () => (await fetch(`${base}/api/helper/poll`, { method: "POST", headers: bearer, body: JSON.stringify({ wait: false, version: "e2e", model: "claude:sonnet", models: [{ slug: "claude:sonnet", name: "Claude Sonnet" }], coding }) })).json();
const send = async (events) => { const r = await fetch(`${base}/api/helper/jobs/${job.id}`, { method: "POST", headers: bearer, body: JSON.stringify({ events }) }); if (!r.ok) throw new Error(`사건 올리기 ${r.status}`); };
(async () => { while (helperOn) { if (!job) { const got = await hello().catch(() => null); if (got?.job) { job = got.job; if (script) void script(); } } await sleep(400); } })();
const first = await hello();
must(first.features?.includes("activity") && first.features.includes("approval"), "서버가 activity·approval을 받는다고 알림");

const SECRET = "curl -H 'Authorization: Bearer sk-live-SECRET123' https://example.com/api/v1/devices/register";
const ACTIVITY = { type: "activity",
  commands: [{ command: "ls firmware/esp32_devkit_v1", by: "ai" }, { command: "python3 tools/check_pins.py --board esp32_devkit_v1 --verbose --strict --output build/report-with-a-very-long-name.json", by: "ai" }, { command: SECRET, by: "ai" }],
  ops: [{ op: "bench_compile", ok: true, summary: "컴파일: arduino-cli compile --fqbn=esp32:esp32:esp32 firmware/esp32_devkit_v1" }, { op: "bench_upload", ok: true, summary: "보드에 올림: arduino-cli upload -p /dev/cu.usbserial-0001 (firmware/esp32_devkit_v1, 버전 0.1.0)" }, { op: "bench_serial", ok: false, summary: "시리얼: 포트를 열지 못했어요" }],
  denied: [{ what: "rm -rf build", why: "사용자가 허락하지 않았어요" }],
  files: ["firmware/esp32_devkit_v1/esp32_devkit_v1.ino", "firmware/esp32_devkit_v1/config.h", "firmware/esp32_devkit_v1/src/sensors/moisture_sensor_with_a_long_file_name.cpp"], removed: ["firmware/esp32_devkit_v1/old_sketch.ino"] };
const REPORT = `연결 앱이 한 일\n- ✓ 컴파일\n\n실행한 명령 (작업 폴더 안에서)\n- \`${SECRET}\`\n\n만들거나 바꾼 파일 (내 컴퓨터의 /Users/me/Dalgrak/코드 작업 화분)\n- firmware/esp32_devkit_v1/esp32_devkit_v1.ino`;

const browser = await chromium.launch();
const overflow = (page) => page.evaluate(() => ({ doc: document.documentElement.scrollWidth - window.innerWidth, wide: [...document.querySelectorAll(".chat-scroll *, .composer-area *")].filter((el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.right > window.innerWidth + 1; }).slice(0, 3).map((el) => el.className || el.tagName) }));

for (const width of [1280, 390]) {
  const context = await browser.newContext({ viewport: { width, height: width === 390 ? 844 : 900 } });
  const page = await context.newPage();
  const open = async () => { await page.goto(`${base}/u/${linkToken}?p=${projectId}`); await page.waitForLoadState("networkidle"); await page.keyboard.press("Escape").catch(() => {}); };
  const noOverflow = async (what) => { const o = await overflow(page); must(o.doc <= 1 && !o.wide.length, `${width}폭 가로 넘침 없음 (${what})${o.wide.length ? ` → ${o.wide.join(", ")}` : ""}`); };
  coding = "ask"; job = null; await hello();
  await open();
  await page.locator(".helper-coding").waitFor({ timeout: 20_000 });
  must((await page.locator(".helper-coding").innerText()).includes("아직 안 물음"), `${width}폭: 코딩 권한 '아직 안 물음'`);
  await page.screenshot({ path: `${shots}/${width}-1-coding-ask.png` });

  const panelsBefore = await page.locator(".helper-work").count();
  let stage = 0;
  script = async () => {
    await send([{ type: "status", text: "달그락의 설계를 작업 폴더에 내려놓는 중" }, { type: "approval", state: "waiting", kind: "coding", label: "" }]);
    stage = 1; while (stage < 2) await sleep(100);
    coding = "on";
    await send([{ type: "approval", state: "allowed", kind: "coding", label: "" }, { type: "status", text: "펌웨어 컴파일 중" }, { type: "delta", text: "펌웨어를 만들고 있어요. " }]);
    await send([{ type: "approval", state: "waiting", kind: "upload", label: "firmware/esp32_devkit_v1 → /dev/cu.usbserial-0001 (ESP32 DevKit V1) 에 arduino-cli upload 로 올려요" }]);
    stage = 3; while (stage < 4) await sleep(100);
    // 옛 연결 앱처럼 진행 글로만 알리는 경우
    await send([{ type: "approval", state: "allowed", kind: "upload", label: "" }, { type: "status", text: "컴퓨터의 연결 앱 창에서 확인해 주세요: 명령 실행" }]);
    stage = 5; while (stage < 6) await sleep(100);
    await send([{ type: "status", text: "시리얼 읽는 중" }, ACTIVITY, { type: "done", text: `펌웨어를 만들어 보드에 올렸어요.\n\n시리얼은 읽지 못했어요. USB를 다시 꽂고 말해 주세요.\n\n${REPORT}` }]);
    stage = 7;
  };
  await page.getByRole("textbox").first().fill("펌웨어를 만들어서 보드에 올려 줘");
  await page.getByRole("button", { name: "메시지 보내기" }).click();
  await page.locator(".helper-waiting").waitFor({ timeout: 20_000 });
  must((await page.locator(".helper-waiting").innerText()).includes("연결 앱 창에서 확인을 기다리고 있어요") && (await page.locator(".helper-waiting").innerText()).includes("코딩 권한"), `${width}폭: 코딩 권한 확인을 기다리는 표시`);
  must(await page.getByRole("button", { name: /승인|허락/ }).count() === 0, `${width}폭: 웹에는 승인 단추가 없음`);
  await page.screenshot({ path: `${shots}/${width}-2-waiting-coding.png` }); await noOverflow("코딩 권한 기다림");
  stage = 2;
  await page.locator(".helper-waiting", { hasText: "보드에 펌웨어 올리기" }).waitFor({ timeout: 20_000 });
  must((await page.locator(".helper-coding").innerText()).includes("켜짐"), `${width}폭: 허락 뒤 코딩 권한 '켜짐'`);
  // 마지막 소식 표시는 30초 넘게 조용하면 나온다
  await page.locator(".helper-live-age").waitFor({ timeout: 45_000 });
  must(/마지막 소식 \d+초 전/.test(await page.locator(".helper-live-age").innerText()), `${width}폭: 마지막 소식 시각 (${(await page.locator(".helper-live-age").innerText()).trim()})`);
  await page.screenshot({ path: `${shots}/${width}-3-waiting-upload.png` }); await noOverflow("올리기 기다림");
  stage = 4;
  await page.locator(".helper-waiting", { hasText: "명령 실행" }).waitFor({ timeout: 20_000 });
  log(`${width}폭: 옛 연결 앱의 진행 글로도 기다림 표시`);
  stage = 6;
  await page.waitForFunction((n) => document.querySelectorAll(".helper-work").length > n, panelsBefore, { timeout: 20_000 });
  const panel = page.locator(".helper-work").last();
  must(!(await page.locator(".chat-scroll").innerText()).includes("실행한 명령 (작업 폴더 안에서)"), `${width}폭: 답 끝의 글 목록은 떼어 냄`);
  must(await panel.evaluate((el) => !el.open), `${width}폭: 한 일 상자는 접혀 있음`);
  await page.screenshot({ path: `${shots}/${width}-4-work-closed.png` });
  await panel.locator("summary").click();
  const text = await panel.innerText();
  must(["실행한 명령", "한 일", "하지 않은 것", "바뀐 파일", "SECRET123", "rm -rf build", "config.h"].every((t) => text.includes(t)), `${width}폭: 끝난 화면에서는 네 갈래와 명령 원문이 보임`);
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/${width}-5-work-open.png` }); await noOverflow("한 일 상자 펼침");
  await open();
  const saved = page.locator(".helper-work").last();
  await saved.waitFor({ timeout: 20_000 });
  await saved.locator("summary").click();
  const after = await saved.innerText();
  must(!after.includes("SECRET123") && !after.includes("rm -rf build") && after.includes("명령 3개") && after.includes("config.h"), `${width}폭: 새로 고친 뒤에는 요약만 (명령 원문 없음)`);
  await saved.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/${width}-6-work-saved.png` }); await noOverflow("저장된 요약");
  await context.close();
}
helperOn = false;
await browser.close();
log("끝");
