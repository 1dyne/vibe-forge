// 확장 프로그램을 실제 크로미움에 올리고, 가짜 달그락 화면과 가짜 가게 페이지로 끝에서 끝까지 돌려 본다.
//   node build.mjs --dev && node test/e2e.mjs
// 진짜 네이버에는 접속하지 않는다: 모든 호스트 이름을 이 파일이 띄운 가짜 서버로 보내고 test/fixtures 로 답한다.
// 그래서 이 시험이 확인하는 것은 '확장 프로그램의 흐름'과 '어댑터가 우리가 가정한 모양의 페이지에서 맞게 움직이는가'이다.
// 진짜 네이버 페이지가 그 모양인지는 확인하지 못한다.
import assert from "node:assert/strict";
import { execFileSync } from "node:child_process";
import { createServer } from "node:https";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = createRequire("/opt/node-tools/")("playwright")); }

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "..", "dist");
const productHtml = await readFile(path.join(here, "fixtures", "product.html"), "utf8");
const appHtml = await readFile(path.join(here, "fixtures", "app.html"), "utf8");
const KINDS = { 1001: "plain", 1002: "options", 1003: "soldout", 1004: "login", 1005: "select", 1006: "plusonly", 1007: "gone", 1008: "silent", 1009: "captcha", 1010: "options" };
const product = (id) => `https://smartstore.naver.com/teststore/products/${id}`;

// 가짜 서버: 크로미움이 모든 호스트 이름을 이 서버로 보내게 한다(--host-resolver-rules). 그래서 밖으로는 아무 요청도 나가지 않는다.
const profile = await mkdtemp(path.join(tmpdir(), "jo-cart-e2e-"));
execFileSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", path.join(profile, "key.pem"), "-out", path.join(profile, "cert.pem"), "-days", "1", "-subj", "/CN=jo-cart-test"], { stdio: "ignore" });
const seen = { cart: [], buy: [], cartPage: 0, captcha: 0, loggedIn: false };
const server = createServer({ key: await readFile(path.join(profile, "key.pem")), cert: await readFile(path.join(profile, "cert.pem")) }, (req, res) => {
  const url = new URL(req.url, `https://${req.headers.host}`);
  const send = (type, body, status = 200) => { res.writeHead(status, { "content-type": type, "access-control-allow-origin": "*", "cache-control": "no-store" }); res.end(body); };
  const html = (body) => send("text/html; charset=utf-8", body);
  const json = (body) => send("application/json", JSON.stringify(body));
  if (url.hostname === "dalgrak.app" || url.hostname === "evil.example") return html(appHtml);
  if (url.hostname === "nid.naver.com") return html(`<!doctype html><meta charset="utf-8"><h1>가짜 로그인</h1><input type="password"><button id="login">로그인</button><script>document.querySelector("#login").onclick=async()=>{await fetch("https://smartstore.naver.com/__login");location.href=new URLSearchParams(location.search).get("url")}</script>`);
  if (url.hostname === "www.devicemart.co.kr") return html("<!doctype html><meta charset=utf-8><title>디바이스마트</title><h1>가짜 디바이스마트 상품</h1>");
  if (url.hostname === "smartstore.naver.com") {
    if (url.pathname === "/__cart") { seen.cart.push({ id: url.searchParams.get("id"), qty: url.searchParams.get("qty"), opt: url.searchParams.get("opt") }); return json({}); }
    if (url.pathname === "/__buy") { seen.buy.push(url.searchParams.get("id")); return json({}); }
    if (url.pathname === "/__login") { seen.loggedIn = true; return json({}); }
    if (url.pathname === "/__session") return json({ loggedIn: seen.loggedIn });
    if (url.pathname === "/__captcha_seen") { seen.captcha++; return json({}); }
    if (url.pathname === "/cart") { seen.cartPage++; return html("<h1>장바구니</h1>"); }
    const id = url.pathname.split("/").pop();
    if (KINDS[id]) return html(productHtml.replace("__KIND__", KINDS[id]));
  }
  send("text/plain", "not found", 404);
});
await new Promise((done) => server.listen(0, "127.0.0.1", done));
const context = await chromium.launchPersistentContext(path.join(profile, "chrome"), {
  headless: false,
  args: ["--headless=new", `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, "--no-sandbox", "--no-proxy-server", "--ignore-certificate-errors", `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}`]
});

const item = (id, over = {}) => ({ key: `n:part${id}`, name: `부품 ${id}`, refs: [], url: product(id), title: `상품 ${id}`, qty: 1, options: [], ...over });
const job = (id, items) => ({ id, projectId: "p1", shop: "naver", shopName: "네이버", mode: "cart", items });
const waitFor = async (probe, what, timeoutMs = 90_000) => { for (const end = Date.now() + timeoutMs; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) { const got = await probe(); if (got) return got; } throw new Error(`기다리다 끝남: ${what}`); };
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
  await context.close();
  server.close();
  await rm(profile, { recursive: true, force: true });
}
