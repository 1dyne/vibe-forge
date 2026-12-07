// '부품 값 미검증' 스티커와 낮은 단계 표시 '치수는 직접 재 주세요'가 따로 보이는지 화면으로 확인한다.
//
// 저울 시드 회로에 치수만 못 읽은 카드(DS18B20 방수 온도 센서)를 하나 더해 제출하고, 회로 파일을 연다.
//   - 노란 스티커(바뀔 수 있어요)에는 "부품 값 미검증"이 있고 "치수는 직접"은 없다
//   - 옅은 쪽지에 "치수는 직접 재 주세요"가 따로 있고, 누르면 어떤 카드의 치수인지 펼쳐진다
//   - 1280폭과 390폭에서 가로 넘침이 없다
//
// 쓰는 법: 개발 서버를 APP_MODE=mock, APP_PASSWORD와 함께 띄우고
//   node tests/e2e/measure-sticker.e2e.mjs http://localhost:3100 <APP_PASSWORD> <스크린샷 폴더>
import { readFile, mkdir } from "node:fs/promises";
import { createRequire } from "node:module";
import path from "node:path";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [base = "http://localhost:3100", password = process.env.APP_PASSWORD, shots = "test-results/measure-sticker-e2e"] = process.argv.slice(2);
await mkdir(shots, { recursive: true });
const log = (...a) => console.log("•", ...a);
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); log("확인:", msg); };

const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "치수 쪽지 화면" }) })).json();
const dash = new URL(invited.dashboardUrl);
const linkToken = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
let n = 0;
const tool = async (name, args) => (await (await fetch(`${base}/api/mcp/${linkToken}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ jsonrpc: "2.0", id: ++n, method: "tools/call", params: { name, arguments: args } }) })).json()).result;
const seed = JSON.parse(await readFile(path.resolve("apps/web/lib/bench/sam-seed.json"), "utf8"));

let id = "";
for (const call of seed.calls) {
  const args = JSON.parse(JSON.stringify(call.args).replaceAll("$PROJECT", id));
  if (call.tool === "create_project") args.plan.projectName = "치수 쪽지 확인용 저울";
  // 치수만 못 읽은 카드를 하나 더한다 (전압·핀은 데이터시트로 확인된 카드)
  if (call.tool === "submit_circuit") args.blueprint.components.push({ ref: "T1", type: "sensor", valueOrModel: "DS18B20 방수 온도 센서", reason: "온도 보정", connection: "solder", catalogId: "ds18b20-waterproof" });
  if (call.tool === "submit_circuit") {
    const net = (kind) => args.blueprint.nets.find((x) => x.kind === kind);
    net("power").members.push("T1.VCC"); net("ground").members.push("T1.GND");
    args.blueprint.nets.push({ name: "TEMP_DQ", kind: "signal", members: ["U1.G8", "T1.DQ"] });
  }
  const r = await tool(call.tool, args);
  if (r.isError) throw new Error(`${call.tool}: ${r.content[0].text}`);
  if (call.tool === "create_project") id = r.structuredContent.id;
  // 사람이 아이디어 정리를 보고 '빌드 시작'을 누른다 (그 전에는 설계 도구가 거절된다)
  if (call.tool === "set_project_scope") must((await fetch(`${base}/api/projects/${id}/workflow`, { method: "POST", headers: { "content-type": "application/json", origin: base, cookie: `dalgeurak_session=u.${linkToken}` }, body: JSON.stringify({ action: "build_start" }) })).status === 200, "빌드 시작 누르기");
}
must(id, "프로젝트와 회로 저장");
const got = await tool("get_project", { projectId: id });
const keys = got.structuredContent.provisional.map((r) => `${r.key}${r.level ? `(${r.level})` : ""}`);
must(keys.includes("parts") && keys.includes("dimensions(low)"), `get_project의 provisional: ${keys.join(", ")}`);

const browser = await chromium.launch();
try {
  for (const [device, size] of Object.entries({ desktop: { width: 1280, height: 900 }, phone: { width: 390, height: 844 } })) {
    const page = await (await browser.newContext({ viewport: size, deviceScaleFactor: 2 })).newPage();
    page.on("pageerror", (e) => log(`${device} 화면 오류:`, e.message.slice(0, 500)));
    page.on("console", (m) => { if (m.type() === "error") log(`${device} 콘솔 오류:`, m.text().slice(0, 500)); });
    await page.goto(`${base}/u/${linkToken}?p=${id}`);
    await page.waitForLoadState("networkidle");
    await page.keyboard.press("Escape").catch(() => {});
    await page.getByRole("button", { name: /^파일/ }).first().click();
    const card = page.locator("article, li, section, div").filter({ hasText: /circuit-plan\.md/ }).filter({ has: page.getByRole("button", { name: "보기" }) }).last();
    await card.getByRole("button", { name: "보기" }).first().click();
    const sticker = page.locator(".change-sticker").first(), note = page.locator(".measure-note").first();
    await note.waitFor({ timeout: 30000 });
    const stickerText = await sticker.innerText(), noteText = await note.innerText();
    must(/바뀔 수 있어요/.test(stickerText) && /부품 값 미검증/.test(stickerText), `${device}: 노란 스티커에 '부품 값 미검증'이 있어요`);
    must(!/치수는 직접/.test(stickerText), `${device}: 노란 스티커에는 치수 표시가 섞이지 않아요`);
    must(/치수는 직접 재 주세요/.test(noteText), `${device}: 옅은 쪽지에 '치수는 직접 재 주세요'가 따로 있어요`);
    await note.scrollIntoViewIfNeeded();
    await page.screenshot({ path: `${shots}/${device}-folded.png` });
    await note.getByRole("button").click();
    await sticker.getByRole("button").click();
    const opened = await note.innerText();
    must(/DS18B20[^/]*치수/.test(opened) && /실물을 자로 재서/.test(opened), `${device}: 펼치면 어떤 카드의 치수인지 보여요`);
    must(!/DS18B20/.test((await sticker.innerText()).replace(/치수는 직접[\s\S]*/, "")), `${device}: 치수만 빈 카드는 노란 스티커의 미검증 목록에 없어요`);
    await page.screenshot({ path: `${shots}/${device}-open.png` });
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    must(overflow <= 1, `${device}: 가로 넘침이 없어요 (넘침 ${overflow}px)`);
    const wide = await note.evaluate((el) => { const r = el.getBoundingClientRect(); return r.right - window.innerWidth; });
    must(wide <= 1, `${device}: 쪽지가 화면 오른쪽을 넘지 않아요 (${Math.round(wide)}px)`);
    await page.context().close();
  }
} finally { await browser.close(); }
log("끝");
