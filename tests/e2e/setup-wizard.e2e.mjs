// 설치 마법사(app/setup-wizard.tsx)를 진짜 연결 앱과 진짜 브라우저로 처음부터 끝까지 돌리고, 단계마다 화면을 찍는다.
//
// 가짜인 것: xdg-open(열라는 주소를 파일에 적기만 한다), curl(Claude 공식 설치 대신 가짜 claude를 놓는다), claude(로그인 여부를 파일로 바꾼다).
// ChatGPT는 로그인 화면을 여는 데까지만 보고 건너뛴다. 바깥 서비스는 부르지 않는다.
//
// 쓰는 법: 개발 서버를 APP_MODE=mock, APP_PASSWORD와 함께 띄우고
//   node tests/e2e/setup-wizard.e2e.mjs http://localhost:3187 <APP_PASSWORD> <dalgrak-helper 저장소 폴더> <화면을 둘 폴더>
import { spawn } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join } from "node:path";
const { chromium } = createRequire(import.meta.url)("playwright");

const [base, password, helperRepo, shots] = process.argv.slice(2);
mkdirSync(shots, { recursive: true });
const must = (ok, what) => { if (!ok) throw new Error(`실패: ${what}`); console.log("• 확인:", what); };
const until = async (look, what, ms = 40_000) => { const end = Date.now() + ms; while (Date.now() < end) { const v = await look(); if (v) return v; await new Promise((r) => setTimeout(r, 250)); } throw new Error(`실패: ${what}`); };

const form = new FormData(); form.set("password", password);
const op = (await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" })).headers.get("set-cookie").split(";", 1)[0];
const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: op, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name: "마법사 시험" }) })).json();
const dash = new URL(invited.dashboardUrl), session = `u.${dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop()}`;

const work = mkdtempSync(join(tmpdir(), "dalgrak-wizard-")), tools = join(work, "tools"), home = join(work, "home"), opened = join(work, "opened"), claude = join(work, "claude-here");
for (const dir of [tools, home]) mkdirSync(dir);
const tool = (path, body) => { writeFileSync(path, `#!/bin/bash\n${body}\n`); chmodSync(path, 0o755); };
tool(join(work, "claude-real"), `if [ "$1" = --version ]; then echo "9.9.9 (Claude Code)"; elif [ "$1 $2" = "auth status" ]; then [ -f "${work}/signed-in" ] && echo '{"loggedIn":true}' || echo '{"loggedIn":false}'; elif [ "$1 $2" = "auth login" ]; then while [ ! -f "${work}/signed-in" ]; do sleep .3; done; fi`);
tool(join(tools, "xdg-open"), `echo "$1" >> "${opened}"`);
tool(join(tools, "curl"), `sleep 6; echo 'cp "${work}/claude-real" "${claude}"'`);
const urls = () => { try { return readFileSync(opened, "utf8").trim().split("\n"); } catch { return []; } };
// 서버는 자기 주소를 늘 https로 알린다. 개발 서버는 http라 연결 앱의 요청만 바꿔 준다
writeFileSync(join(work, "http.mjs"), `const real = fetch; const host = ${JSON.stringify(new URL(base).host)}; globalThis.fetch = (url, init) => real(String(url).replace("https://" + host, "http://" + host), init);`);
const helper = spawn(process.execPath, ["--import", join(work, "http.mjs"), join(helperRepo, "bin", "dalgrak-helper.mjs"), "start", "--child"], { cwd: work, stdio: "ignore", env: { ...process.env, PATH: `${tools}:${process.env.PATH}`, HOME: home, DALGRAK_HELPER_HOME: join(home, "config"), DALGRAK_SERVER: base, DALGRAK_KEYCHAIN: "off", DALGRAK_CLAUDE_BIN: claude, DALGRAK_BACKGROUND: "1", DALGRAK_COMPILE: "off", DALGRAK_AUTOSTART: "0", DALGRAK_UPDATE: "off", DALGRAK_DEVICE_NAME: "내 노트북", NO_PROXY: "127.0.0.1,localhost" } });

const browser = await chromium.launch();
try {
  const context = await browser.newContext({ locale: "ko-KR", viewport: { width: 1100, height: 860 }, deviceScaleFactor: 2, userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36" });
  await context.addInitScript(() => { Object.defineProperty(navigator, "platform", { get: () => "Win32" }); });
  await context.addCookies([{ name: "dalgeurak_session", value: session, url: base }]);
  const page = await context.newPage(); let n = 0;
  const shot = async (name, from = page) => { await from.waitForTimeout(350); await from.screenshot({ path: join(shots, `${++n}-${name}.png`) }); };
  const heading = (text) => page.locator(".setup-wizard h3", { hasText: text }).waitFor({ timeout: 40_000 });

  await page.goto(`${base}/?setup=1`); await heading("설치 파일 받기");
  must(!/터미널|Node|cmd|npx/.test(await page.locator(".setup-wizard").innerText()), "첫 화면에 개발자 말이 없다");
  await shot("설치-파일-받기");
  const [download] = await Promise.all([page.waitForEvent("download"), page.getByRole("link", { name: "설치 파일 받기" }).click()]);
  must(download.suggestedFilename() === "dalgrak-setup.bat", "윈도우 설치 파일이 내려온다");
  await heading("파일 열기"); must(await page.getByRole("img", { name: /보안 경고/ }).count() === 1 && await page.getByRole("img", { name: /PC 보호/ }).count() === 1, "윈도우가 묻는 두 창을 모두 보여 준다"); await shot("파일-열기");
  await page.getByRole("button", { name: "로그인 화면이 열렸어요" }).click(); await heading("연결 허용"); await shot("연결-허용");

  const allow = await context.newPage(); await allow.goto((await until(() => urls()[0], "연결 앱이 달그락 로그인 화면을 연다")).replace(/^https:/, new URL(base).protocol));
  await shot("달그락-허용-화면", allow);
  await allow.getByRole("button", { name: /허용/ }).first().click(); await allow.getByRole("link", { name: "AI 고르기" }).waitFor(); await shot("연결됐어요", allow);

  await heading("AI 고르기"); const ai = (key) => page.locator(`.sw-ai[data-ai="${key}"]`);
  must(await page.getByRole("button", { name: "로그인 시작" }).isDisabled(), "하나도 고르지 않으면 시작할 수 없다");
  must(await page.getByRole("button", { name: "끝내기" }).count() === 0, "하나도 연결되지 않으면 끝낼 수 없다");
  await ai("claude").click(); await ai("chatgpt").click(); await shot("AI-고르기");
  await page.getByRole("button", { name: "로그인 시작" }).click();
  await until(() => urls().some((u) => u.startsWith("https://auth.openai.com/")), "ChatGPT 로그인 화면을 연다");
  await shot("ChatGPT-로그인"); const before = urls().length;
  await page.getByRole("button", { name: "로그인 화면 다시 열기" }).click(); await until(() => urls().length > before, "다시 누르면 새로 연다"); console.log("• 확인: 다시 누르면 로그인 화면을 새로 연다");
  await page.getByRole("button", { name: "건너뛰기" }).click();
  await page.getByText("Claude를 설치하고 있어요").waitFor({ timeout: 20_000 }); await shot("Claude-설치-중");
  await page.getByText(/브라우저에서 Claude에 로그인해요/).waitFor({ timeout: 40_000 }); must(existsSync(claude), "없던 Claude Code를 받았다"); await shot("Claude-로그인");
  writeFileSync(join(work, "signed-in"), ""); await heading("준비 끝"); await shot("준비-끝");
  await page.getByRole("button", { name: "대화 시작" }).click();

  const again = await context.newPage(); await again.goto(`${base}/?setup=ai`); await again.locator('.sw-ai[data-ai="claude"][data-state="ok"]').waitFor({ timeout: 20_000 });
  must(await again.getByRole("button", { name: "끝내기" }).count() === 1, "하나가 연결돼 있으면 다른 AI를 더 고르거나 바로 끝낼 수 있다"); await shot("다른-AI-더하기", again);
  await again.setViewportSize({ width: 390, height: 844 }); await shot("좁은-화면", again);
  must(await again.evaluate(() => document.documentElement.scrollWidth <= innerWidth), "좁은 화면에서 옆으로 넘치지 않는다");
} catch (error) { try { console.log(readFileSync(join(home, "config", "helper.log"), "utf8")); } catch { /* 없음 */ } throw error; }
finally { await browser.close(); helper.kill("SIGTERM"); setTimeout(() => helper.kill("SIGKILL"), 4000).unref(); }
