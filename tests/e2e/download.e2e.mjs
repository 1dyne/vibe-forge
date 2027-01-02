// 로그인 없이 열리는 설치 안내(/download)부터 쓸 AI를 고르는 자리까지를 진짜 연결 앱과 진짜 브라우저로 따라가고, 단계마다 화면을 찍는다.
//
// 보는 것: 로그인하지 않은 윈도우·맥·휴대폰의 /download, 받기 단추로 내려온 파일, 연결 앱이 연 허용 화면 → 로그인 → 허용 → 'AI 고르기',
// 로그인이 풀린 사람이 /?setup=auto로 들어왔을 때, 바탕화면 바로가기처럼 첫 화면(/)으로 들어왔을 때.
// 가짜인 것은 xdg-open뿐이다(열라는 주소를 파일에 적기만 한다). 윈도우 설치 자체는 여기서 돌리지 않는다.
//
// 쓰는 법: 개발 서버를 APP_MODE=mock APP_PASSWORD=… SESSION_SECRET=… SIGNUP_MODE=open EMAIL_SIGNUP=on MAIL_MODE=outbox 로 띄우고
//   node tests/e2e/download.e2e.mjs http://localhost:3187 <서버의 사용자 파일(.data/…/users.json)> <dalgrak-helper 저장소 폴더> <화면을 둘 폴더>
import { spawn } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium, devices } = createRequire(import.meta.url)("playwright");

const [base, usersFile, helperRepo, shots] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); };
const until = async (look, what, ms = 30_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await look(); if (v) return v; await new Promise((r) => setTimeout(r, 250)); } throw new Error(`실패: ${what}`); };

// 이메일로 가입한 사람 하나. 메일 대신 사용자 파일에 인증했다고 적는다
const email = `dl-${Date.now()}@example.com`, password = "moon-river-4821";
const signup = await fetch(`${base}/api/auth/signup`, { method: "POST", headers: { origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "받기 시험", email, password, agreeTerms: true, agreePrivacy: true, age14: true }) });
if (signup.status !== 201) throw new Error(`가입 실패: ${await signup.text()}`);
const saved = JSON.parse(readFileSync(usersFile, "utf8"));
const mark = (o) => { for (const v of Object.values(o)) if (v && typeof v === "object") { if (v.email === email) v.emailVerifiedAt = new Date().toISOString(); else mark(v); } };
mark(saved); writeFileSync(usersFile, JSON.stringify(saved));

const work = mkdtempSync(join(tmpdir(), "dalgrak-download-")), tools = join(work, "tools"), home = join(work, "home"), opened = join(work, "opened");
for (const dir of [tools, home]) mkdirSync(dir);
writeFileSync(join(tools, "xdg-open"), `#!/bin/bash\necho "$1" >> "${opened}"\n`); chmodSync(join(tools, "xdg-open"), 0o755);
const urls = () => { try { return readFileSync(opened, "utf8").trim().split("\n"); } catch { return []; } };
writeFileSync(join(work, "http.mjs"), `const real = fetch; const host = ${JSON.stringify(new URL(base).host)}; globalThis.fetch = (url, init) => real(String(url).replace("https://" + host, "http://" + host), init);`);

const browser = await chromium.launch(); let helper, n = 0;
const shot = async (page, name, fullPage = false) => { await page.waitForTimeout(350); await page.screenshot({ path: join(shots, `${++n}-${name}.png`), fullPage }); };
const noOverflow = async (page, what) => must(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth), `${what}: 옆으로 넘치지 않는다`);
const WIN = { locale: "ko-KR", viewport: { width: 1280, height: 900 }, deviceScaleFactor: 2, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36" };
const open = async (options, platform) => { const c = await browser.newContext(options); await c.addInitScript((p) => { Object.defineProperty(navigator, "platform", { get: () => p }); }, platform); return c; };
const signIn = async (page) => {
  await page.waitForURL(/\/login/); const by = page.getByRole("button", { name: "이메일로 로그인" }); if (await by.count()) await by.click();
  await page.waitForTimeout(700); await page.getByLabel("이메일").fill(email); await page.getByLabel("비밀번호", { exact: true }).fill(password); await page.getByRole("button", { name: "로그인", exact: true }).click();
};
try {
  // 1. 로그인하지 않은 윈도우
  const win = await open(WIN, "Win32"), page = await win.newPage();
  const errors = []; page.on("pageerror", (e) => errors.push(e.message)); page.on("console", (m) => { if (m.type() === "error" && /hydrat/i.test(m.text())) errors.push(m.text()); });
  await page.goto(`${base}/landing`); await page.waitForTimeout(500); await shot(page, "랜딩");
  await page.getByRole("link", { name: "내 AI로 쓰기" }).first().click(); await page.waitForURL(`${base}/download`);
  await page.getByRole("heading", { name: "내 AI로 쓰기" }).waitFor(); await page.waitForTimeout(500);
  must(!/터미널|스크립트|PowerShell|Node|cmd|npx/i.test(await page.locator("main").innerText()), "윈도우 첫 화면에 개발자 말이 없다");
  must(await page.getByRole("img", { name: /보안 경고/ }).isVisible() && await page.getByRole("img", { name: /PC 보호/ }).isVisible(), "윈도우가 묻는 두 창을 모두 보여 준다");
  await shot(page, "윈도우"); await shot(page, "윈도우-전체", true);
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "설치 파일 받기" }).click()]);
  const bat = readFileSync(await file.path(), "utf8");
  must(file.suggestedFilename() === "dalgrak-setup.bat" && bat.startsWith("@echo off\r\n") && bat.includes("dalgrak-helper/main/install/install.ps1"), "로그인 없이 받기 단추로 설치 파일이 내려온다");
  await page.getByText("받고 있어요.").waitFor(); await shot(page, "윈도우-받은-뒤");
  must(errors.length === 0, `화면 오류가 없다 ${errors.join(" ")}`);
  await page.setViewportSize({ width: 360, height: 800 }); await noOverflow(page, "좁은 윈도우 창");
  await page.goto(`${base}/landing`); await noOverflow(page, "360px 랜딩"); await page.setViewportSize(WIN.viewport);
  await page.goto(`${base}/login`); await shot(page, "로그인-화면"); must(await page.getByRole("link", { name: "내 AI로 쓰기" }).count() === 1, "로그인 화면에 링크가 있다");

  // 2. 맥과 휴대폰
  const mac = await open({ ...WIN, userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 Chrome/130.0 Safari/537.36", permissions: ["clipboard-read", "clipboard-write"] }, "MacIntel"), m = await mac.newPage();
  await m.goto(`${base}/download`); await m.waitForTimeout(700); await m.getByRole("button", { name: "설치 줄 복사" }).click(); await m.getByText("복사했어요.").waitFor();
  must((await m.evaluate(() => navigator.clipboard.readText())).includes("install/install.sh | bash"), "맥은 한 줄이 복사된다"); await shot(m, "맥", true); await mac.close();
  const phone = await open({ ...devices["iPhone 13"], locale: "ko-KR" }, "iPhone"), p = await phone.newPage();
  await p.goto(`${base}/download`); await p.getByRole("heading", { name: "컴퓨터에서 열어 주세요" }).waitFor(); await p.waitForTimeout(500);
  must(!/터미널/.test(await p.locator("main").innerText()), "휴대폰에 개발자 말이 없다"); must(await p.getByText(`${base}/download`).count() === 1 && await p.getByRole("link", { name: "설치 파일 받기" }).count() === 0, "휴대폰은 주소만 보이고 받기 단추가 없다"); await noOverflow(p, "휴대폰"); await shot(p, "휴대폰", true);
  await p.goto(`${base}/landing`); await p.waitForTimeout(500); await noOverflow(p, "휴대폰 랜딩"); must((await p.locator(".l-top").evaluate((e) => Math.max(...[...e.querySelectorAll("nav a")].map((a) => a.getBoundingClientRect().height)))) < 50, "휴대폰 랜딩의 윗줄이 깨지지 않는다"); must(await p.locator(".l-foot a[href='/download']").count() === 1, "휴대폰 랜딩 맨 아래에 링크가 있다"); await shot(p, "휴대폰-랜딩"); await phone.close();

  // 3. 설치가 끝나면 연결 앱이 허용 화면을 연다 → 로그인 → 허용 → AI 고르기
  helper = spawn(process.execPath, ["--import", join(work, "http.mjs"), join(helperRepo, "bin", "dalgrak-helper.mjs"), "start", "--child"], { cwd: work, stdio: "ignore", env: { ...process.env, PATH: `${tools}:${process.env.PATH}`, HOME: home, DALGRAK_HELPER_HOME: join(home, "config"), DALGRAK_SERVER: base, DALGRAK_KEYCHAIN: "off", DALGRAK_CLAUDE_BIN: join(work, "no-claude"), DALGRAK_BACKGROUND: "1", DALGRAK_COMPILE: "off", DALGRAK_AUTOSTART: "0", DALGRAK_UPDATE: "off", DALGRAK_DEVICE_NAME: "내 노트북", NO_PROXY: "127.0.0.1,localhost" } });
  await page.goto((await until(() => urls()[0], "연결 앱이 허용 화면을 연다")).replace(/^https:/, new URL(base).protocol)); await shot(page, "허용-로그인-전");
  await page.getByRole("link", { name: "로그인하고 계속" }).click(); await signIn(page);
  await page.waitForURL(/\/oauth\/authorize/); await shot(page, "허용"); await page.getByRole("button", { name: "허용", exact: true }).click();
  const next = page.getByRole("link", { name: "AI 고르기" }); await next.waitFor(); await next.click();
  await page.locator(".sw-ai").first().waitFor({ timeout: 30_000 }); must(new URL(page.url()).pathname === "/", "허용 뒤 마법사가 'AI 고르기'에서 열린다"); await shot(page, "AI-고르기");

  // 4. 로그인이 풀린 사람: 설치 안내의 '달그락 열기'
  const back = await open(WIN, "Win32"), b = await back.newPage();
  await b.goto(`${base}/download`); await b.waitForTimeout(500); await b.getByRole("link", { name: "달그락 열기" }).click(); await signIn(b);
  await b.locator(".sw-ai").first().waitFor({ timeout: 30_000 }); must(true, "로그인을 거쳐 마법사가 'AI 고르기'에서 열린다"); await shot(b, "로그인-뒤-마법사"); await back.close();

  // 5. 바탕화면 바로가기: 표시 없는 첫 화면. 로그인 전에는 소개 화면이고, 로그인하면 한 번 열린다
  const icon = await open(WIN, "Win32"), i = await icon.newPage();
  await i.goto(base); await i.getByRole("link", { name: "로그인", exact: true }).first().click(); await signIn(i);
  await i.locator(".sw-ai").first().waitFor({ timeout: 30_000 }); must(true, "바로가기로 와서 로그인하면 'AI 고르기'가 열린다");
  await i.getByRole("button", { name: "닫기" }).click(); await i.goto(base); await i.waitForTimeout(4000); must(await i.locator(".setup-wizard").count() === 0, "닫은 뒤에는 다시 띄우지 않는다"); await icon.close();
} finally { await browser.close(); helper?.kill("SIGTERM"); setTimeout(() => helper?.kill("SIGKILL"), 3000).unref(); }
