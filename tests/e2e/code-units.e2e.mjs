// 코드 화면에서 장치를 고른다: 보드가 여러 개인 설계(로봇 = 모터 보드 + 라즈베리 파이)와
// 같은 장치 여러 대(트래커 = 센서 노드 5대, 코드 폴더 하나)를 1280·390폭으로 돌려 본다.
//
// 확인하는 것: 장치 고르기 단추, 고른 장치의 파일만 보임, 장치를 고르지 않으면 확인 단추가 없음,
// 리눅스 장치는 컴파일 대신 이유와 실행 안내, 고른 장치의 id가 컴파일 요청에 실려 감, 가로 넘침 없음.
// 컴파일 자체는 서버에 툴체인이 없으면 "지금은 쓸 수 없어요"가 보이는 것까지만 본다. 실물 보드는 여기서 확인하지 않는다.
//
// 쓰는 법: 개발 서버를 APP_MODE=mock, APP_PASSWORD와 함께 띄우고
//   node tests/e2e/code-units.e2e.mjs http://localhost:3100 <APP_PASSWORD> <스크린샷 폴더>
import { readdirSync } from "node:fs";
import { mkdir, readFile } from "node:fs/promises";
import path from "node:path";
import { createRequire } from "node:module";

let chromium;
try { ({ chromium } = createRequire(import.meta.url)("playwright")); } catch { ({ chromium } = createRequire("/")("playwright")); }
const [base = "http://localhost:3100", password = process.env.APP_PASSWORD, shots = "test-results/code-units-e2e"] = process.argv.slice(2);
await mkdir(shots, { recursive: true });
const log = (...a) => console.log("•", ...a);
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); log("확인:", msg); };

// ── 준비: 운영자 로그인 → 참여자 → 도구로 설계를 채운다 ──
const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "장치 코드 e2e" }) })).json();
const dash = new URL(invited.dashboardUrl);
const linkToken = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
const person = { cookie: `dalgeurak_session=u.${linkToken}`, origin: base, "content-type": "application/json" };
let n = 0;
const tool = async (name, args) => (await (await fetch(`${base}/api/mcp/${linkToken}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) })).json()).result;
const ok = async (name, args) => { const r = await tool(name, args); if (r.isError) throw new Error(`${name}: ${r.content[0].text}`); return r; };

const comp = (ref, type, valueOrModel, catalogId) => ({ ref, type, valueOrModel, reason: "이 설계에 필요해요", connection: "socket", ...(catalogId ? { catalogId } : {}) });
const net = (name, kind, ...members) => ({ name, kind, members });
const review = { summary: "첫 설계예요. 실물로 확인한 값은 아직 없어요.", hwVerdict: "unknown", hwFinding: "부품 카드가 없는 부품은 검사하지 못했어요.", measurement: "전원을 넣고 멀티미터 DC 20V로 보드의 3V3와 GND 사이를 재면 3.2~3.4V가 나와야 해요.", swVerdict: "unknown", swFinding: "만들어진 코드는 뼈대예요.", firmwareRun: "뼈대 코드를 올리고 시리얼 창에 줄이 찍히는지 봐요." };
const seed = (title, board, over = {}) => ({ title, board, supplyVoltage: 5, sensor: "없음", actuator: "없음", camera: "없음", enclosure: { widthMm: 120, depthMm: 90, heightMm: 60, wallMm: 2 }, behavior: "맡은 일을 해요", pinAssignments: [], loopSteps: ["읽기"], assumptions: ["실물로 확인한 값은 아직 없어요"], humanChecks: ["전원을 넣기 전에 배선을 다시 봐요"], ...over });
const unit = (id, name, boardRef, pins = [], extra = {}) => ({ id, name, role: `${name}가 맡은 일`, boardRef, behavior: `${name}가 맡은 일을 해요`, pinAssignments: pins, loopSteps: ["읽기", "보내기"], ...extra });
const robot = seed("찍는 로봇", "ESP32 DevKit V1 (모터 보드)", {
  supplyVoltage: 7.4, actuator: "기어 모터 2개", camera: "라즈베리파이용 카메라 모듈 (컴퓨터에 리본 선)", enclosure: { widthMm: 160, depthMm: 120, heightMm: 150, wallMm: 3 },
  components: [comp("MCU1", "board", "ESP32 DevKit V1", "esp32-devkit-v1"), comp("PI1", "computer", "Raspberry Pi 5 (8GB)", "raspberry-pi-5"), comp("CAM1", "camera", "라즈베리파이용 카메라 모듈", "rpi-camera-module-3"), comp("DRV1", "actuator", "DRV8833 모터 드라이버 모듈", "drv8833-driver"), comp("M1", "motor", "작은 기어 모터 (왼쪽)"), comp("M2", "motor", "작은 기어 모터 (오른쪽)"), comp("BAT1", "power", "2셀 리튬 전지 팩 7.4V (보호회로 내장)"), comp("BUCK1", "power", "5V 강압 모듈"), comp("SW1", "input", "슬라이드 스위치", "slide-switch-spdt")],
  nets: [net("VBAT", "power", "BAT1.+", "SW1.COM"), net("VM_7V4", "power", "SW1.1", "DRV1.VM", "BUCK1.IN+"), net("PI_5V", "power", "BUCK1.OUT+", "PI1.5V"), net("USB_5V", "power", "PI1.USB_5V", "MCU1.VIN"), net("GND", "ground", "BAT1.-", "DRV1.GND", "BUCK1.IN-", "BUCK1.OUT-", "PI1.GND", "MCU1.GND.1"),
    net("AIN1", "signal", "MCU1.D25", "DRV1.AIN1"), net("AIN2", "signal", "MCU1.D26", "DRV1.AIN2"), net("BIN1", "signal", "MCU1.D27", "DRV1.BIN1"), net("BIN2", "signal", "MCU1.D14", "DRV1.BIN2"), net("MA+", "signal", "DRV1.AOUT1", "M1.1"), net("MA-", "signal", "DRV1.AOUT2", "M1.2"), net("MB+", "signal", "DRV1.BOUT1", "M2.1"), net("MB-", "signal", "DRV1.BOUT2", "M2.2"), net("CSI", "signal", "PI1.CAM0", "CAM1.CSI")],
  units: [unit("motor", "모터 보드", "MCU1", [{ symbol: "MOTOR_A1", pin: 25, role: "pwm_output" }, { symbol: "MOTOR_A2", pin: 26, role: "pwm_output" }, { symbol: "MOTOR_B1", pin: 27, role: "pwm_output" }, { symbol: "MOTOR_B2", pin: 14, role: "pwm_output" }], { refs: ["MCU1", "DRV1", "M1", "M2"], behavior: "컴퓨터가 USB로 보내는 명령을 받아 두 모터의 속도를 바꿔요." }), unit("pi", "리눅스 컴퓨터", "PI1", [], { platform: "linux", refs: ["PI1", "CAM1"], behavior: "카메라로 찍고, 모터 보드에 갈 방향을 보내요." })],
  links: [{ from: "pi", to: "motor", kind: "usb", power: { from: "pi", net: "USB_5V", voltage: 5 }, note: "USB 선 하나로 명령과 전원이 함께 가요" }] });
const trackerBlueprint = seed("트래커 노드", "Seeed Studio XIAO ESP32S3 Sense", {
  sensor: "6축 움직임 센서",
  components: [comp("N1", "board", "Seeed Studio XIAO ESP32S3 Sense", "xiao-esp32s3-sense"), comp("IMU1", "sensor", "MPU-6050 GY-521", "mpu6050-gy521")],
  nets: [net("V3", "power", "N1.3V3", "IMU1.VCC"), net("GND", "ground", "N1.GND", "IMU1.GND"), net("SDA", "signal", "N1.D4", "IMU1.SDA"), net("SCL", "signal", "N1.D5", "IMU1.SCL")],
  units: [unit("node", "센서 노드", "N1", [], { count: 5, behavior: "움직임 센서를 읽어 같은 박자로 컴퓨터에 보내요." })],
  links: [{ from: "node", to: "pc", kind: "wifi", note: "같은 공유기의 컴퓨터가 값을 모아요" }] });

// 분석(set_project_scope)은 저장소의 기준 시드에 있는 것을 그대로 쓴다
const seedDir = path.resolve(path.dirname(new URL(import.meta.url).pathname), "../../apps/web/lib/bench");
const scope = JSON.parse(await readFile(path.join(seedDir, readdirSync(seedDir).find((f) => f.endsWith("-seed.json"))), "utf8")).calls.find((c) => c.tool === "set_project_scope").args.scope;

async function make(name, board, blueprint) {
  const idea = `${name}을 만들어요. 장치마다 코드를 따로 써요.`;
  const projectId = (await ok("create_project", { idea, plan: { projectName: name, oneLiner: idea.slice(0, 60), reply: "어떤 물건인지 먼저 자리를 잡아 볼게요.", slotUpdates: [], tasks: [] } })).structuredContent.id;
  const scoped = await tool("set_project_scope", { projectId, scope });
  if (scoped.isError) throw new Error(`set_project_scope: ${scoped.content[0].text}`);
  must((await fetch(`${base}/api/projects/${projectId}/workflow`, { method: "POST", headers: person, body: JSON.stringify({ action: "build_start" }) })).ok, `${name}: 사람이 빌드 시작을 누름`);
  await ok("set_maker_profile", { projectId, coreBehavior: idea.slice(0, 80), tools: ["납땜 도구", "멀티미터"], toolsConfirmed: true, firmwareExperience: "guided", solderingSkill: "tried", printerAccess: "makerspace" });
  await ok("set_product_form", { projectId, form: { summary: `${name}의 겉모습이에요.`, answers: [{ question: "어디서 쓰나요?", answer: "책상에서 써요." }], shape: [{ name: "몸통", primitive: "box", size: [120, 90, 60], position: [0, 0, 30] }], features: [{ name: "전원 구멍", kind: "port", facing: "back", position: [0, -45, 20], size: [12, 8] }], internals: [{ ref: blueprint.components[0].ref, label: "보드", size: [40, 25, 8], position: [-30, 0, 10], sizeBasis: "assumed" }], material: "PLA" } });
  await ok("set_build_plan", { projectId, plan: { track: "both", summary: `${name}을 단계로 나눠 만들어요.`, board: { ...board, why: "이 물건이 하는 일에 맞아요.", alternatives: "다른 보드는 값이나 크기가 달라요." }, connection: { method: "breadboard", why: "먼저 납땜 없이 확인해요." },
    modules: [{ function: "두뇌", part: board.model, why: "제어", connection: "꽂기", whereToBuy: "국내 전자부품 쇼핑몰", searchKeyword: board.model.slice(0, 40), estPriceKRW: 20000, difficulty: "보통" }], structure: [{ name: "두뇌", role: "읽고 판단해요", connectsTo: "다른 장치" }],
    stages: [{ title: "1. 하나씩 켜 보기", goal: "장치마다 혼자 켜져요", learn: "올리는 방법", practice: "예제 코드 한 번 돌리기", doneWhen: "장치마다 시작 줄이 나온다", parts: [board.model] }], prerequisites: [{ skill: "코드 올리기", why: "처음이에요", practice: "예제 올리기", timeEstimate: "30분" }],
    cost: { options: ["1단계만 먼저 하면 값이 줄어요."], marginNote: "" }, fabrication: { needs3DPrint: false, plan: "먼저 종이 상자에 담아요." }, risks: [] } });
  await ok("submit_circuit", { projectId, blueprint, review });
  return projectId;
}

const robotId = await make("찍는 로봇", { choice: "raspberry_pi", model: "Raspberry Pi 5 (8GB)" }, robot);
await ok("code_list", { projectId: robotId });
await ok("set_data_contract", { projectId: robotId, contract: { between: ["pi", "motor"], transport: "serial", format: "kv", baud: 115200, messages: [{ id: "drive", direction: "device_to_app", prefix: "left=", description: "두 바퀴의 속도", fields: [{ name: "left", type: "int", unit: "%", min: -100, max: 100 }, { name: "right", type: "int", unit: "%", min: -100, max: 100 }], example: "left=40;right=40" }] } });
// 승인 전 회로와 다른 핀을 일부러 적어 둔다: 장치 단추에 표시가 붙는지 본다
await ok("code_write", { projectId: robotId, path: "units/motor/drive.h", content: "#pragma once\n#define PIN_MOTOR_A1 32\n" });
const trackerId = await make("몸에 차는 트래커", { choice: "esp32", model: "Seeed Studio XIAO ESP32S3 Sense" }, trackerBlueprint);
await ok("code_list", { projectId: trackerId });

const overflow = (page) => page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
const tab = (page, name) => page.locator(".code-tabs").getByRole("tab", { name, exact: true }).click();
const chip = (page, name) => page.locator(".code-units").getByRole("button", { name });
const treeNames = async (page) => { if (!(await page.locator(".code-tree").isVisible().catch(() => false))) await page.locator(".code-tree-toggle").click(); const names = await page.locator(".code-tree summary").allInnerTexts(); if (await page.locator(".code-tree-toggle").isVisible().catch(() => false)) await page.locator(".code-tree-toggle").click(); return names.join(" "); };

const browser = await chromium.launch();
try {
  for (const [label, viewport] of [["1280", { width: 1280, height: 900 }], ["390", { width: 390, height: 844 }]]) {
    const context = await browser.newContext({ viewport, ...(label === "390" ? { isMobile: true, hasTouch: true } : {}) });
    await context.addCookies([{ name: "dalgeurak_session", value: `u.${linkToken}`, url: base }]);
    const page = await context.newPage();
    page.setDefaultTimeout(20000);
    const compileBodies = [];
    page.on("request", (request) => { if (request.method() === "POST" && /\/api\/code\/[^/]+\/compile$/.test(new URL(request.url()).pathname)) compileBodies.push(request.postData() ?? ""); });
    try {
      // ── 로봇: 장치 둘 ──
      await page.goto(`${base}/?p=${robotId}&open=code`);
      await page.waitForLoadState("load"); await page.waitForTimeout(2500);
      await page.keyboard.press("Escape").catch(() => {});
      await page.locator(".code-view .code-units").waitFor({ timeout: 30000 });
      must(await page.locator(".code-units button").count() === 3, `${label}폭: 장치 단추가 '전체'와 장치 둘로 보인다`);
      must(await chip(page, "전체").getAttribute("aria-pressed") === "true", `${label}폭: 처음에는 어느 장치도 골라져 있지 않다`);
      must(await chip(page, /모터 보드/).locator(".code-mark").count() === 1, `${label}폭: 핀이 어긋난 장치의 단추에 표시가 붙는다`);
      must(await overflow(page) <= 0, `${label}폭: 장치 고르기에서 가로 넘침이 없다`);
      must(/units\/motor/.test(await treeNames(page)) && /units\/pi/.test(await treeNames(page)), `${label}폭: 전체에서는 두 장치의 폴더가 다 보인다`);
      await page.screenshot({ path: `${shots}/${label}-1-all.png`, fullPage: true });

      // 고르지 않은 채로 컴파일 탭: 확인 단추 대신 장치를 고르라는 안내
      await tab(page, "코드 확인");
      await page.locator(".code-unit-list").waitFor();
      must(await page.getByRole("button", { name: /^확인$/ }).count() === 0, `${label}폭: 장치를 고르기 전에는 확인 단추가 없다`);
      must(await overflow(page) <= 0, `${label}폭: 장치 고르기 안내에서 가로 넘침이 없다`);
      await page.screenshot({ path: `${shots}/${label}-2-pick.png`, fullPage: true });

      // 모터 보드
      await chip(page, /모터 보드/).click();
      await page.getByRole("heading", { name: "코드 확인: 모터 보드" }).waitFor(); await page.locator(".code-more > summary").first().click();
      must((await page.locator(".code-facts").innerText()).includes("ESP32 DevKit V1"), `${label}폭: 모터 보드의 컴파일 칸에 그 장치의 보드가 보인다`);
      must((await page.locator(".code-facts").innerText()).includes("units/motor/motor_firmware.ino"), `${label}폭: 그 장치 폴더의 펌웨어가 보인다`);
      await page.getByRole("button", { name: /^확인$/ }).click();
      await page.locator(".code-pane .code-alert, .code-pane .code-ok").first().waitFor({ timeout: 120000 });
      must(compileBodies.length === 1 && JSON.parse(compileBodies[0]).unitId === "motor", `${label}폭: 컴파일 요청에 고른 장치(motor)가 실려 간다`);
      must(await overflow(page) <= 0, `${label}폭: 모터 보드 컴파일 결과에서 가로 넘침이 없다`);
      await page.screenshot({ path: `${shots}/${label}-3-motor-compile.png`, fullPage: true });
      await tab(page, "파일");
      const motorTree = await treeNames(page);
      must(/units\/motor/.test(motorTree) && !/units\/pi/.test(motorTree), `${label}폭: 모터 보드를 고르면 그 장치의 폴더만 보인다`);
      must(await overflow(page) <= 0, `${label}폭: 모터 보드 파일에서 가로 넘침이 없다`);
      await page.screenshot({ path: `${shots}/${label}-4-motor-files.png`, fullPage: true });

      // 리눅스 컴퓨터: 컴파일하지 않는 장치
      await chip(page, /리눅스 컴퓨터/).click();
      await tab(page, "코드 확인");
      await page.getByRole("heading", { name: "리눅스 컴퓨터: 컴파일하지 않는 장치예요" }).waitFor();
      const piPane = await page.locator(".code-pane").innerText();
      must(piPane.includes("리눅스 컴퓨터라 컴파일하지 않아요") && piPane.includes("units/pi/dalgeurak_app.py"), `${label}폭: 리눅스 장치는 이유와 앱 뼈대가 보인다`);
      must(piPane.includes("bash dalgeurak-setup.sh"), `${label}폭: 리눅스 장치의 실행 안내가 이어진다`);
      must(await page.getByRole("button", { name: /^확인$/ }).count() === 0 && compileBodies.length === 1, `${label}폭: 리눅스 장치에는 확인 단추가 없다`);
      must(await overflow(page) <= 0, `${label}폭: 리눅스 장치 칸에서 가로 넘침이 없다`);
      await page.screenshot({ path: `${shots}/${label}-5-pi.png`, fullPage: true });
      await tab(page, "파일");
      const piTree = await treeNames(page);
      must(/units\/pi/.test(piTree) && !/units\/motor/.test(piTree), `${label}폭: 리눅스 컴퓨터를 고르면 그 장치의 폴더만 보인다`);
      must(await overflow(page) <= 0, `${label}폭: 리눅스 장치 파일에서 가로 넘침이 없다`);
      // 다른 장치의 파일로 가는 고리를 누르면 그 장치로 옮겨 간다
      await page.locator(".code-alert .link-btn", { hasText: "units/motor/drive.h" }).first().click();
      must(await chip(page, /모터 보드/).getAttribute("aria-pressed") === "true", `${label}폭: 다른 장치의 파일을 열면 그 장치로 옮겨 간다`);
      await tab(page, "실행 안내");
      must((await page.locator(".code-pane").innerText()).includes("리눅스 컴퓨터 프로그램 돌리기"), `${label}폭: 실행 안내에 리눅스 장치의 순서가 있다`);
      must(await overflow(page) <= 0, `${label}폭: 실행 안내에서 가로 넘침이 없다`);
      await page.screenshot({ path: `${shots}/${label}-6-run.png`, fullPage: true });

      // ── 트래커: 같은 노드 5대 = 장치 하나 ──
      await page.goto(`${base}/?p=${trackerId}&open=code`);
      await page.waitForLoadState("load"); await page.waitForTimeout(2500);
      await page.keyboard.press("Escape").catch(() => {});
      await page.locator(".code-view .code-units").waitFor({ timeout: 30000 });
      must(await page.locator(".code-units button").count() === 1 && (await page.locator(".code-units button").innerText()).includes("×5"), `${label}폭: 트래커는 장치 단추가 하나(센서 노드 ×5)다`);
      must((await page.locator(".code-units-note").innerText()).includes("코드는 한 벌"), `${label}폭: 같은 것 5대, 코드는 한 벌이라고 알려 준다`);
      const trackerTree = await treeNames(page);
      must((trackerTree.match(/units\//g) ?? []).length === 1, `${label}폭: 트래커의 코드 폴더는 하나다`);
      await tab(page, "코드 확인");
      await page.getByRole("heading", { name: "코드 확인: 센서 노드" }).waitFor(); await page.locator(".code-more > summary").first().click();
      must(!(await page.locator(".code-facts").innerText()).includes("UNIT_INDEX"), `${label}폭: 번호를 고치라고 하지 않는다`);
      must(await page.getByRole("button", { name: /^확인$/ }).count() === 1, `${label}폭: 장치가 하나라 고르지 않아도 확인 단추가 있다`);
      must(await overflow(page) <= 0, `${label}폭: 트래커 화면에서 가로 넘침이 없다`);
      await page.screenshot({ path: `${shots}/${label}-7-tracker.png`, fullPage: true });
    } catch (error) { await page.screenshot({ path: `${shots}/${label}-FAILED.png`, fullPage: true }).catch(() => {}); throw error; }
    await context.close();
  }
  log("모두 통과");
} finally { await browser.close(); }
