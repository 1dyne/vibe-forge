// 확장 프로그램을 실제 크로미움에 올리고, 가짜 달그락 화면과 가짜 가게 페이지로 끝에서 끝까지 돌려 본다.
//   node build.mjs --dev && node test/e2e.mjs
// 진짜 네이버에는 접속하지 않는다: 모든 호스트 이름을 이 파일이 띄운 가짜 서버로 보내고 test/fixtures 로 답한다.
// 그래서 이 시험이 확인하는 것은 '확장 프로그램의 흐름'과 '어댑터가 우리가 가정한 모양의 페이지에서 맞게 움직이는가'이다.
// 진짜 네이버 페이지가 그 모양인지는 확인하지 못한다.
import assert from "node:assert/strict";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { product, startFake, waitFor } from "./fake.mjs";

const here = path.dirname(fileURLToPath(import.meta.url));
const { context, seen, close } = await startFake();

const item = (id, over = {}) => ({ key: `n:part${id}`, name: `부품 ${id}`, refs: [], url: product(id), title: `상품 ${id}`, qty: 1, options: [], ...over });
const job = (id, items) => ({ id, projectId: "p1", shop: "naver", shopName: "네이버", mode: "cart", items });
const status = (page) => page.evaluate(() => window.lastStatus());
const phase = (page, ...want) => waitFor(async () => { const s = await status(page); if (process.env.DEBUG) console.log(JSON.stringify(s?.state), context.pages().map((p) => p.url()).join(" ")); return s && want.includes(s.state.phase) ? s : null; }, `phase ${want.join("/")}`);
const outcomes = (s) => Object.fromEntries(s.state.results.map((r) => [r.key.replace("n:part", ""), r.reason ? `${r.outcome}: ${r.reason}` : r.outcome]));
let step = 0;
const t0 = Date.now();
const ok = (text) => console.log(`  ok ${++step}. ${text} (${Math.round((Date.now() - t0) / 1000)}초)`);

try {
  // 처음 설치하면 안내가 열린다
  const onboarding = await waitFor(() => context.pages().find((p) => p.url().includes("onboarding.html")), "설치 뒤 안내 화면");
  ok("설치하면 안내 화면이 열린다");

  const app = await context.newPage();
  await app.goto("https://dalgrak.app/project");
  const first = await waitFor(() => status(app), "확장 프로그램의 첫 인사");
  assert.equal(first.consent, false); assert.equal(first.enabled, true); assert.deepEqual(first.shops, ["naver"]);
  ok(`달그락 화면이 확장 프로그램을 알아본다 (버전 ${first.version})`);

  // 동의 전에는 담지 않는다
  await app.evaluate((j) => window.say("start", { job: j }), job("j0", [item(1001)]));
  await waitFor(() => app.evaluate(() => window.received.some((m) => m.type === "refused" && m.reason === "consent")), "동의 전 거절");
  assert.equal(seen.cart.length, 0);
  ok("동의 전에는 거절한다");

  await onboarding.bringToFront();
  await onboarding.waitForSelector("body[data-ready]");
  await onboarding.click("#agree");
  await waitFor(async () => (await status(app))?.consent, "동의 반영");
  ok("안내 화면에서 동의하면 달그락 화면에 반영된다");

  // 다른 사이트는 다리가 없어서 말을 걸 수 없다
  const evil = await context.newPage();
  await evil.goto("https://evil.example/");
  await evil.evaluate((j) => window.say("start", { job: j }), job("jx", [item(1001)]));
  await new Promise((r) => setTimeout(r, 1500));
  assert.equal(await evil.evaluate(() => window.received.length), 0);
  assert.equal(seen.cart.length, 0);
  await evil.close();
  ok("달그락이 아닌 사이트의 메시지는 받지 않는다");

  // 가게가 아닌 주소가 섞인 목록은 통째로 거절한다
  await app.evaluate((j) => window.say("start", { job: j }), job("jbad", [item(1001), { ...item(1001), key: "n:x", url: "javascript:alert(1)" }]));
  await waitFor(() => app.evaluate(() => window.received.some((m) => m.type === "refused" && m.reason === "invalid")), "잘못된 주소 거절");
  ok("http(s)가 아닌 주소가 든 목록은 거절한다");

  // 한 번에: 그냥 담기, 옵션 고르기, 품절, 옵션 못 찾음, + 단추로 수량, 없는 상품, 확인 안 됨, 옵션 품절, 링크만 여는 가게
  await app.evaluate((j) => window.say("start", { job: j }), job("j1", [
    item(1001, { qty: 3 }),
    item(1002, { qty: 2, options: ["5V", "핀헤더 포함"] }),
    item(1003),
    item(1005, { options: ["초록"] }),
    item(1006, { qty: 4 }),
    item(1007),
    item(1008),
    item(1010, { options: ["12V", "핀헤더 포함"] }),
    { ...item(2001), url: "https://www.devicemart.co.kr/goods/view?no=2001" }
  ]));
  const done = await phase(app, "done");
  const got = outcomes(done);
  console.log("    결과:", JSON.stringify(got));
  assert.equal(got[1001], "added");
  assert.equal(got[1002], "added");
  assert.equal(got[1003], "sold_out");
  assert.match(got[1005], /^needs_option/);
  assert.equal(got[1006], "added");
  assert.match(got[1007], /^failed/);
  assert.match(got[1008], /^failed/);
  assert.match(got[1010], /^sold_out/);
  assert.equal(got[2001], "opened");
  assert.deepEqual(seen.cart, [{ id: "1001", qty: "3", opt: "" }, { id: "1002", qty: "2", opt: "5V (+500원)|핀헤더 포함" }, { id: "1006", qty: "4", opt: "" }]);
  ok("담기·옵션·수량·품절·실패를 가려 적는다 (가짜 가게가 받은 수량과 옵션이 맞다)");
  assert.deepEqual(seen.buy, []); assert.equal(seen.cartPage, 0);
  ok("구매 단추와 장바구니 가기 링크는 누르지 않는다");
  const open = context.pages().map((p) => p.url());
  assert.ok(!open.some((u) => u.includes("/products/1001")) && open.some((u) => u.includes("/products/1005")) && open.some((u) => u.includes("devicemart")));
  ok("담은 탭은 닫고, 사람이 손볼 탭은 열어 둔다");

  // 담는 중에는 새 목록을 받지 않고, 로그인 화면이 나오면 멈춘다
  await app.evaluate((j) => window.say("start", { job: j }), job("j2", [item(1004, { qty: 2 }), item(1001)]));
  const paused = await phase(app, "paused");
  assert.equal(paused.state.pause.kind, "login"); assert.equal(paused.state.results.length, 0);
  await app.evaluate((j) => window.say("start", { job: j }), job("j3", [item(1001)]));
  await waitFor(() => app.evaluate(() => window.received.some((m) => m.type === "refused" && m.reason === "busy")), "담는 중 거절");
  ok("로그인이 필요하면 멈추고, 그동안 다른 목록은 받지 않는다");
  const loginTab = await waitFor(() => context.pages().find((p) => p.url().startsWith("https://nid.naver.com/")), "로그인 탭");
  await loginTab.click("#login");
  const resumed = await phase(app, "done");
  assert.deepEqual(outcomes(resumed), { 1004: "added", 1001: "added" });
  assert.deepEqual(seen.cart.slice(-2), [{ id: "1004", qty: "2", opt: "" }, { id: "1001", qty: "1", opt: "" }]);
  ok("사람이 로그인하면 이어서 담는다");

  // 보안 확인이 나오면 멈추고, 사람이 '그만'을 누르면 끝난다
  await app.evaluate((j) => window.say("start", { job: j }), job("j4", [item(1009), item(1001)]));
  const captcha = await phase(app, "paused");
  assert.equal(captcha.state.pause.kind, "captcha");
  await app.evaluate(() => window.say("stop"));
  const stopped = await phase(app, "stopped");
  assert.equal(stopped.state.results.length, 0);
  ok("보안 확인이 나오면 멈추고, 그만 누르면 끝난다");

  // 끄면 받지 않는다
  const [worker] = context.serviceWorkers();
  const extId = new URL(worker.url()).host;
  const popup = await context.newPage();
  await popup.goto(`chrome-extension://${extId}/popup.html`);
  await popup.waitForSelector("#body *");
  await popup.screenshot({ path: path.join(here, "popup.png") });
  await popup.click(".switch input", { force: true });
  await waitFor(async () => (await status(app))?.enabled === false, "끄기 반영");
  await app.evaluate((j) => window.say("start", { job: j }), job("j5", [item(1001)]));
  await waitFor(() => app.evaluate(() => window.received.some((m) => m.type === "refused" && m.reason === "disabled")), "꺼졌을 때 거절");
  ok("끄기 스위치를 끄면 담지 않는다");
  await onboarding.screenshot({ path: path.join(here, "onboarding.png"), fullPage: true });

  console.log(`\n통과 ${step}개`);
} finally {
  await close();
}
