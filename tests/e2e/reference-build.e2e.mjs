// 그대로 만들기 화면을 실제 브라우저로 돌려 본다: 원작과 출처(선택·라이선스·달라진 곳), 외형 파일(올리기·3D·연결), 원작 펌웨어 올리기.
//
// 쓰는 법: 개발 서버를 APP_MODE=mock, APP_PASSWORD와 함께 띄우고
//   node tests/e2e/reference-build.e2e.mjs http://localhost:3187 <APP_PASSWORD> <스크린샷 폴더>
import { mkdir, writeFile } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [base = "http://localhost:3187", password = process.env.APP_PASSWORD, shots = "test-results/reference-e2e"] = process.argv.slice(2);
await mkdir(shots, { recursive: true });
const log = (...a) => console.log("•", ...a);
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); log("확인:", msg); };

// ── 준비: 운영자 로그인 → 참여자 → 원작 들여오기 → 빌드 시작 → 설계 자리에 넣기 ──
const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "e2e 그대로" }) })).json();
const dash = new URL(invited.dashboardUrl);
const linkToken = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
const userCookie = `dalgeurak_session=u.${linkToken}`;
const personHeaders = { cookie: userCookie, origin: base, "content-type": "application/json" };
let n = 0;
const tool = async (name, args) => {
  const r = (await (await fetch(`${base}/api/mcp/${linkToken}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) })).json()).result;
  if (r.isError) throw new Error(`${name}: ${r.content[0].text.slice(0, 600)}`);
  return r;
};
const person = async (url, body, method = "POST") => { const r = await fetch(`${base}${url}`, { method, headers: personHeaders, body: JSON.stringify(body) }); if (!r.ok) throw new Error(`${url}: ${r.status} ${(await r.text()).slice(0, 300)}`); return r.json(); };

const REPO = "https://github.com/open-tracker/body-node";
const projectId = (await tool("create_project", { idea: "공개된 몸 착용 동작 추적기를 그대로 만들고 싶어요.", plan: { projectName: "동작 추적 노드", oneLiner: "몸에 차는 동작 추적기", reply: "같이 봐요.", slotUpdates: [], tasks: [] } })).structuredContent.id;
await tool("record_reference", { projectId, url: REPO, title: "Body node tracker", kind: "repo", license: "MIT", author: "open-tracker", parts: ["XIAO ESP32C3", "BNO085"], connections: [], summary: "몸 착용 추적기", readStatus: "read", mode: "as_is" });
await tool("set_project_scope", { projectId, scope: {
  motion: "none", brain: "onboard", why: "움직이는 곳이 없고 작은 보드가 혼자 일해요.",
  estimate: { minKRW: 30000, maxKRW: 60000, weeks: "1~2주", difficulty: 3, basis: "assumed" }, nextTier: { needs: ["노드를 여러 개로"], addedKRW: 30000 },
  blocks: [{ key: "brain", need: "센서 값을 읽어 보낸다", options: [{ name: "원작의 보드", costKRW: 9000, difficulty: 2, good: "원작 그대로예요", tradeoff: "납땜이 필요해요" }], recommended: 0, why: "원작이 쓴 보드예요" }, { key: "power", need: "전지로 켠다", options: [{ name: "리튬 전지", costKRW: 5000, difficulty: 3, good: "선이 없어요", tradeoff: "충전을 조심해야 해요" }], recommended: 0, why: "원작이 쓴 전원이에요" }],
  analysis: { areas: [
    { area: "ee", percent: 30, items: [{ name: "보드와 센서 납땜", desc: "원작 배선대로 이어요", flames: 2, kind: "circuit" }] },
    { area: "me", percent: 20, items: [{ name: "케이스", desc: "원작의 파일로 뽑아요", flames: 1, kind: "structure" }] },
    { area: "sw", percent: 40, items: [{ name: "펌웨어", desc: "원작 펌웨어를 올려요", flames: 2, kind: "firmware", whyHard: "빌드 환경을 처음 깔아야 해요", easierIf: "원작을 가져오면 새로 짜지 않아도 돼요" }] },
    { area: "id", percent: 10, items: [{ name: "모양", desc: "원작이 정했어요", flames: 1, kind: "form" }] }
  ], chief: { flames: 2, comment: "원작을 그대로 따라가면 설계는 거의 정해져 있어요.", easierIf: ["원작을 가져오면 펌웨어와 케이스가 쉬워져요"] } }
} });
await person(`/api/projects/${projectId}/workflow`, { action: "build_start" });
await tool("set_maker_profile", { projectId, coreBehavior: "몸에 차면 움직임과 발바닥 압력을 무선으로 보낸다", tools: ["인두"], toolsConfirmed: true, firmwareExperience: "guided", printerAccess: "own" });
const src = "docs/BOM.md", w = "docs/wiring.md";
await tool("import_reference_build", { projectId, url: REPO, commit: "a1b2c3d", readFrom: "read", summary: "허리와 다리에 차는 무선 동작 추적 노드예요.",
  board: { model: "Seeed Studio XIAO ESP32C3", supplyVoltage: 5, source: "README.md#hardware" },
  parts: [
    { ref: "U1", name: "Seeed Studio XIAO ESP32C3", role: "board", qty: 1, buyUrl: "https://www.seeedstudio.com/Seeed-XIAO-ESP32C3-p-5431.html", catalogId: "xiao-esp32c3", connection: "solder", sizeMm: null, source: src },
    { ref: "IMU1", name: "BNO085 IMU breakout", role: "sensor", qty: 1, buyUrl: null, catalogId: "bno08x-imu", connection: "solder", sizeMm: null, source: src },
    { ref: "FSR1", name: "FSR 402", role: "sensor", qty: 1, buyUrl: null, catalogId: "fsr-402", connection: "solder", sizeMm: null, source: src },
    { ref: "R1", name: "10k resistor", role: "passive", qty: 1, buyUrl: null, catalogId: "resistor", connection: "solder", sizeMm: null, source: src },
    { ref: "BAT1", name: "3.7V LiPo 400mAh", role: "power", qty: 1, buyUrl: null, catalogId: null, connection: "solder", sizeMm: [30, 20, 6], source: src },
    { ref: "M1", name: "elastic strap 25mm", role: "mechanical", qty: null, buyUrl: null, catalogId: null, connection: null, sizeMm: null, source: null }
  ],
  wiring: [
    { name: "IMU_PWR", kind: "power", pins: ["U1.5V", "IMU1.3V3"], source: w }, { name: "V3", kind: "power", pins: ["U1.3V3", "FSR1.1"], source: w },
    { name: "GND", kind: "ground", pins: ["U1.GND", "IMU1.GND", "R1.2", "BAT1.-"], source: w }, { name: "SDA", kind: "signal", pins: ["U1.D4", "IMU1.SDA"], source: w },
    { name: "SCL", kind: "signal", pins: ["U1.D5", "IMU1.SCL"], source: w }, { name: "FSR_OUT", kind: "signal", pins: ["U1.D0", "FSR1.2", "R1.1"], source: w }, { name: "VBAT", kind: "power", pins: ["U1.BAT", "BAT1.+"], source: w }
  ],
  firmware: { useOriginal: true, repoPath: "firmware/", buildMethod: "PlatformIO로 열고 env:xiao_c3를 빌드해 USB로 올려요", settings: [{ name: "WIFI_SSID", value: null, note: "내 공유기 이름" }, { name: "NODE_ID", value: "1", note: "" }], version: "v0.4.2", source: "firmware/README.md" },
  shapeFiles: [{ name: "case_top.stl", format: "stl", url: `${REPO}/blob/main/case/case_top.stl`, printNotes: "PLA, 0.2mm, 서포트 없음", what: "노드 케이스 윗부분", source: "case/README.md" }, { name: "strap_mold.stl", format: "stl", url: null, printNotes: null, what: "밴드 고리 주형", source: null }],
  assembly: [{ text: "IMU를 보드 위에 겹쳐 납땜해요", source: "docs/assembly.md" }],
  cautions: [{ text: "전지를 누르거나 구부리지 마세요", source: "README.md#safety" }],
  licenses: [
    { scope: "hardware", name: "CERN-OHL-S-2.0", status: "read", conditions: ["You must keep the notices intact and make the Complete Source available under this licence"], holder: "open-tracker contributors", source: "LICENSE-hardware" },
    { scope: "code", name: "MIT", status: "read", conditions: ["The above copyright notice and this permission notice shall be included in all copies or substantial portions of the Software"], holder: "open-tracker contributors", source: "LICENSE" },
    { scope: "shapes", name: null, status: "none", conditions: [], holder: null, source: "case/" }
  ] });
await tool("apply_reference_build", { projectId });
log("준비 끝:", projectId);

// 시험 메시: 작은 상자(이진 STL)
function box(wd, d, h) {
  const v = [[0, 0, 0], [wd, 0, 0], [wd, d, 0], [0, d, 0], [0, 0, h], [wd, 0, h], [wd, d, h], [0, d, h]];
  const f = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
  const buf = Buffer.alloc(84 + f.length * 50); buf.writeUInt32LE(f.length, 80);
  f.forEach((t, i) => { let o = 84 + i * 50 + 12; for (const idx of t) for (const c of v[idx]) { buf.writeFloatLE(c, o); o += 4; } });
  return buf;
}
const stlPath = path.resolve(shots, "case_top.stl");
await writeFile(stlPath, box(40, 30, 14));

const browser = await chromium.launch();
const SIZES = { desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } };
const errors = [];

async function openFile(page, fileRe) {
  await page.goto(`${base}/u/${linkToken}?p=${projectId}`);
  await page.waitForLoadState("networkidle");
  await page.keyboard.press("Escape").catch(() => {});
  await page.getByRole("button", { name: /^파일/ }).first().click();
  const card = page.locator("article, li, section, div").filter({ hasText: fileRe }).filter({ has: page.getByRole("button", { name: "보기" }) }).last();
  await card.getByRole("button", { name: "보기" }).first().click();
}
/** 가로로 넘치는 곳이 없는지: 문서 전체와 패널 안의 요소들 */
async function noOverflow(page, selector, label) {
  const r = await page.evaluate((sel) => {
    const root = document.querySelector(sel);
    const doc = document.documentElement.scrollWidth - window.innerWidth;
    if (!root) return { doc, missing: true, wide: [] };
    const box = root.getBoundingClientRect();
    const wide = [...root.querySelectorAll("*")].filter((el) => { const b = el.getBoundingClientRect(); return b.width > 0 && (b.right > box.right + 1.5 || b.left < box.left - 1.5); }).slice(0, 5).map((el) => `${el.tagName}.${el.className} ${Math.round(el.getBoundingClientRect().right - box.right)}px`);
    return { doc, missing: false, wide, inner: root.scrollWidth - root.clientWidth };
  }, selector);
  must(!r.missing, `${label}: 화면이 떴어요 (${selector})`);
  must(r.doc <= 1, `${label}: 문서가 가로로 넘치지 않아요 (${r.doc}px)`);
  must(r.wide.length === 0 && r.inner <= 1, `${label}: 패널 안에서 가로로 넘치는 요소가 없어요 ${JSON.stringify(r.wide)}`);
}
async function shootPanel(page, selector, name, size) {
  const panel = page.locator(selector).first();
  await panel.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/${name}-screen.png` });
  const h = (await panel.boundingBox())?.height ?? 800;
  await page.setViewportSize({ width: size.width, height: Math.min(9000, Math.ceil(h) + 400) });
  await panel.scrollIntoViewIfNeeded();
  await panel.screenshot({ path: `${shots}/${name}-panel.png` });
  await page.setViewportSize(size);
}

for (const [device, size] of Object.entries(SIZES)) {
  const page = await (await browser.newContext({ viewport: size, deviceScaleFactor: 2 })).newPage();
  page.on("pageerror", (e) => errors.push(`${device}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/favicon|Failed to load resource/.test(m.text())) errors.push(`${device} console: ${m.text().slice(0, 300)}`); });

  // ── 원작과 출처 ──
  await openFile(page, /원작과출처/);
  const ref = page.locator(".ref-view").first();
  await ref.waitFor({ timeout: 30000 });
  const text = await ref.innerText();
  must(/원작 그대로/.test(text), `${device}: '원작 그대로' 표시가 보여요`);
  must(/원작에서 확인하지 못함/.test(text), `${device}: 읽지 못한 값이 '원작에서 확인하지 못함'으로 보여요`);
  must(/CERN-OHL-S-2\.0/.test(text) && /You must keep the notices intact/.test(text), `${device}: 라이선스 원문이 그대로 보여요`);
  must(/혼자 만들어 쓰기/.test(text) && /고쳐서 공유/.test(text) && /판매/.test(text), `${device}: 세 쓰임이 나란히 보여요`);
  must(/원작자에게 확인/.test(text), `${device}: 라이선스가 없는 자리는 원작자에게 확인하라고 안내해요`);
  must(/달그락 서버는 원작 코드를 가져오거나 보관하지 않아요/.test(text), `${device}: 원작 펌웨어 올리기 안내가 보여요`);
  must(!/—/.test(text), `${device}: 긴 줄표가 없어요`);
  await noOverflow(page, ".ref-view", `${device} 원작과 출처`);
  await shootPanel(page, ".ref-view", `reference-${device}`, size);

  if (device === "desktop") {
    // 사람이 고른다: 원작대로 둘까요, 고칠까요?
    must(/원작대로 둘까요, 고칠까요\?/.test(text) || /5V가 들어가요/.test(text), "검사가 원작과 다르게 말한 곳이 보여요");
    const decision = ref.locator(".ref-decision").first();
    await decision.locator("input, textarea").first().fill("3V3 핀으로 옮길게요").catch(() => {});
    await decision.getByRole("button", { name: /고칠게요|고치기/ }).first().click();
    await page.waitForFunction(() => /고치기로/.test(document.querySelector(".ref-view")?.textContent ?? ""), null, { timeout: 15000 });
    must(true, "사람이 '고치기'를 고르면 화면에 기록돼요");
    // 원작 펌웨어: 원작의 방법으로 올렸어요
    const fw = ref.locator(".origin-fw").first();
    await fw.getByRole("button", { name: "원작의 방법으로 올렸어요" }).click();
    await page.waitForFunction(() => /마지막 원작 펌웨어 기록: 성공/.test(document.querySelector(".origin-fw")?.textContent ?? ""), null, { timeout: 15000 });
    must(/커밋 a1b2c3d/.test(await fw.innerText()), "원작 펌웨어 올리기 기록에 커밋이 남아요");
    await shootPanel(page, ".ref-view", "reference-desktop-decided", size);
  }

  // ── 외형 파일 ──
  await openFile(page, /외형파일|외형 파일/).catch(async () => { await page.getByRole("button", { name: /외형 파일/ }).first().click(); });
  const up = page.locator(".uploads-view").first();
  await up.waitFor({ timeout: 30000 });
  if (device === "desktop") {
    await up.evaluate((el) => el.querySelectorAll("details").forEach((d) => { d.open = true; }));
    must(/STEP/.test(await up.innerText()) && /보관과 내려받기만/.test(await up.innerText()) && /CAD 엔진/.test(await up.innerText()), "받는 형식과 STEP을 재지 못하는 이유가 보여요");
    must(/대신 내려받지 않아요/.test(await up.innerText()), "원작 파일은 직접 받아 올리라고 안내해요");
    await up.locator("input[type=file]").setInputFiles(stlPath);
    const send = up.getByRole("button", { name: /^올리기/ });
    if (await send.count()) await send.first().click();
    await up.locator(".upload-card").first().waitFor({ timeout: 20000 });
  }
  const card = up.locator(".upload-card").first();
  await card.waitFor({ timeout: 20000 });
  await card.locator(".upload3d canvas").waitFor({ timeout: 20000 });
  const cardText = await card.innerText();
  must(/40/.test(cardText) && /30/.test(cardText) && /14/.test(cardText), `${device}: 올린 파일의 치수가 보여요`);
  must(/닫힌 면/.test(cardText), `${device}: 닫힌 면 검사 결과가 보여요`);
  must(/바깥 상자/.test(cardText), `${device}: 들어가는지는 '바깥 상자 기준'이라고 적혀 있어요`);
  // 3D를 돌려 본다
  const canvas = card.locator(".upload3d canvas");
  await canvas.scrollIntoViewIfNeeded();
  const b = await canvas.boundingBox();
  must(b && b.width > 100 && b.height > 100, `${device}: 3D 화면이 그려져요 (${Math.round(b?.width ?? 0)}×${Math.round(b?.height ?? 0)})`);
  await canvas.scrollIntoViewIfNeeded();
  await page.waitForTimeout(500);
  const before = await canvas.screenshot({ path: `${shots}/canvas-${device}-before.png` });
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2); await page.mouse.down(); await page.mouse.move(b.x + b.width / 2 + 90, b.y + b.height / 2 + 40, { steps: 6 }); await page.mouse.up();
  await page.waitForTimeout(300);
  const after = await canvas.screenshot({ path: `${shots}/canvas-${device}-after.png` });
  must(!before.equals(after), `${device}: 끌면 3D가 돌아가요`);
  await noOverflow(page, ".uploads-view", `${device} 외형 파일`);
  await shootPanel(page, ".uploads-view", `uploads-${device}`, size);
  await page.context().close();
}
await browser.close();
must(errors.length === 0, `브라우저 오류가 없어요 ${JSON.stringify(errors).slice(0, 800)}`);
log("끝. 스크린샷:", shots);
