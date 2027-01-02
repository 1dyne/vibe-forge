// 로그인에서 막히는 두 자리를 화면으로 따라간다(휴대폰과 데스크톱).
// 1. 가입 기록이 없는 구글 계정으로 로그인 → 로그인 화면에서 고른 계정을 알려 줌 → 다시 로그인하거나 가입
// 2. 메일 설정이 없을 때 개인 링크 계정을 이메일로 바꾸기 → 거절되고, 링크와 지금 세션이 그대로
//
// 쓰는 법: 메일 설정(RESEND_API_KEY·MAIL_FROM·MAIL_MODE) 없이
//   NODE_OPTIONS="--import ./tests/e2e/fake-google.mjs" GOOGLE_CLIENT_ID=fake GOOGLE_CLIENT_SECRET=fake SIGNUP_MODE=open EMAIL_SIGNUP=on
//   APP_MODE=mock APP_PASSWORD=… SESSION_SECRET=… VAULT_MASTER_KEY=… 로 개발 서버를 띄우고
//   node tests/e2e/login-guard.e2e.mjs http://localhost:3190 <APP_PASSWORD> <화면을 둘 폴더>
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");
const [base, password, shots] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); };
const headers = { origin: base, "content-type": "application/json" };

const form = new FormData(); form.set("password", password);
const operator = (await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" })).headers.get("set-cookie").split(";", 1)[0];
const browser = await chromium.launch();
try {
  for (const [label, viewport] of [["휴대폰", { width: 360, height: 800 }], ["데스크톱", { width: 1280, height: 860 }]]) {
    const context = await browser.newContext({ viewport, deviceScaleFactor: 2, locale: "ko-KR" }), page = await context.newPage();
    page.setDefaultTimeout(20_000);
    const fits = async (what) => must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${label}: ${what} 화면이 옆으로 넘치지 않는다`);
    // 구글의 계정 고르기 화면 대신 바로 돌아온다
    const stamp = Date.now(), email = `practice-long-name-for-small-screens-${stamp}@example.com`;
    await page.route("**/api/auth/google/start?**", async (route) => {
      const start = await route.fetch({ maxRedirects: 0 }), url = new URL(start.headers().location), back = new URL(url.searchParams.get("redirect_uri"));
      back.searchParams.set("code", email); back.searchParams.set("state", url.searchParams.get("state"));
      return route.fulfill({ status: 200, headers: { "content-type": "text/html", "set-cookie": start.headers()["set-cookie"] }, body: `<script>location.replace(${JSON.stringify(back.toString())})</script>` });
    });
    await page.goto(`${base}/login`); must(await page.getByText("방금 고른 계정은").count() === 0, `${label}: 평소 로그인 화면은 그대로다`);
    await page.getByRole("link", { name: "구글로 로그인" }).click(); await page.waitForURL(/error=google_noaccount/);
    must(await page.getByText("이 구글 계정으로 가입한 기록이 없어요.").isVisible() && await page.getByText(email).isVisible(), `${label}: 고른 계정을 로그인 화면에서 알려 준다`);
    await fits("안내"); await page.screenshot({ path: join(shots, `${label}-1-구글-기록-없음.png`), fullPage: true });
    await page.getByRole("link", { name: "가입하기" }).click(); await page.waitForURL(/\/join\?google=consent/); await page.waitForTimeout(700);
    for (const box of await page.locator("[data-agree]").all()) await box.check();
    await page.getByRole("button", { name: "구글로 가입하기" }).click(); await page.waitForURL(/\/welcome/);
    must(true, `${label}: 처음인 사람은 거기서 가입까지 이어진다`);
    await context.clearCookies(); await page.goto(`${base}/login`); await page.getByRole("link", { name: "구글로 로그인" }).click();
    await page.waitForURL((url) => url.pathname !== "/login" && url.origin === base);
    must(!page.url().includes("error="), `${label}: 가입한 계정은 바로 로그인된다`);

    await context.clearCookies();
    const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { ...headers, cookie: operator }, body: JSON.stringify({ name: `연습 ${label}`, webAi: false }) })).json();
    const token = invited.dashboardUrl.split(/[#/]/).pop();
    await context.addCookies([{ name: "dalgeurak_session", value: `u.${token}`, url: base }]);
    await context.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch { /* 없어도 된다 */ } });
    await page.goto(`${base}/?open=account`); await page.locator("#acc-email").waitFor();
    await page.locator("#acc-email").fill(`link-${stamp}@example.com`); await page.locator("#acc-password").fill("moon-river-4821"); await page.locator("#acc-confirm").fill("moon-river-4821");
    await page.getByRole("button", { name: "설정하기" }).click();
    const refused = page.getByText("메일 발송이 아직 준비되지 않았어요."); await refused.waitFor(); await refused.scrollIntoViewIfNeeded();
    await page.screenshot({ path: join(shots, `${label}-2-메일-없음.png`) });
    const me = await (await context.request.get(`${base}/api/me`)).json(); must(me.auth === "link" && me.email === null, `${label}: 지금 세션과 계정이 그대로다`);
    must((await fetch(`${base}/api/link`, { method: "POST", headers, body: JSON.stringify({ token }) })).status === 200, `${label}: 개인 링크로 다시 들어올 수 있다`);
    await context.close();
  }
} finally { await browser.close(); }
console.log("끝");
