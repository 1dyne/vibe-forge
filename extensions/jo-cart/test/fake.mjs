// 가짜 가게와 가짜 달그락 화면을 띄우고, 확장 프로그램을 올린 크로미움을 연다. e2e.mjs 와 card.mjs 가 같이 쓴다.
// 크로미움이 모든 호스트 이름을 이 서버로 보내게 해서(--host-resolver-rules) 밖으로는 아무 요청도 나가지 않는다.
import { execFileSync } from "node:child_process";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { createServer } from "node:https";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const require = createRequire(import.meta.url);
let chromium;
try { ({ chromium } = require("playwright")); } catch { ({ chromium } = createRequire("/opt/node-tools/")("playwright")); }

const here = path.dirname(fileURLToPath(import.meta.url));
const dist = path.join(here, "..", "dist");
export const KINDS = { 1001: "plain", 1002: "options", 1003: "soldout", 1004: "login", 1005: "select", 1006: "plusonly", 1007: "gone", 1008: "silent", 1009: "captcha", 1010: "options" };
export const product = (id) => `https://smartstore.naver.com/teststore/products/${id}`;
export const waitFor = async (probe, what, timeoutMs = 90_000) => { for (const end = Date.now() + timeoutMs; Date.now() < end; await new Promise((r) => setTimeout(r, 300))) { const got = await probe(); if (got) return got; } throw new Error(`기다리다 끝남: ${what}`); };

/** keepLocalhost: localhost 는 진짜로 둔다(달그락 개발 서버에 붙을 때) */
export async function startFake({ keepLocalhost = false } = {}) {
  const productHtml = await readFile(path.join(here, "fixtures", "product.html"), "utf8");
  const appHtml = await readFile(path.join(here, "fixtures", "app.html"), "utf8");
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
    headless: false, viewport: { width: 420, height: 800 },
    args: ["--headless=new", `--disable-extensions-except=${dist}`, `--load-extension=${dist}`, "--no-sandbox", "--no-proxy-server", "--ignore-certificate-errors", `--host-resolver-rules=MAP * 127.0.0.1:${server.address().port}${keepLocalhost ? ", EXCLUDE localhost" : ""}`]
  });
  return { context, seen, close: async () => { await context.close(); server.close(); await rm(profile, { recursive: true, force: true }); } };
}
