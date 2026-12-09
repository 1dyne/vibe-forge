// 웹 안의 AI: 링크 읽기 진행 표시, 출처 링크, 사진 거절 알림 (mock 개발 서버)
import { createHmac } from "node:crypto";
import { createRequire } from "node:module";
import { writeFileSync } from "node:fs";
const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const [base, password, shots] = process.argv.slice(2);
const secret = process.env.SESSION_SECRET;
const must = (cond, msg) => { if (!cond) throw new Error(`실패: ${msg}`); console.log("확인:", msg); };
const form = new FormData(); form.set("password", password);
const login = await fetch(`${base}/api/session`, { method: "POST", body: form, redirect: "manual" });
const opCookie = login.headers.get("set-cookie")?.split(";", 1)[0];
must(login.status === 303 && opCookie, "운영자 로그인");
async function participant(name) {
  const invited = await (await fetch(`${base}/api/admin/users`, { method: "POST", headers: { cookie: opCookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ name, webAi: true }) })).json();
  const dash = new URL(invited.dashboardUrl);
  const token = dash.hash ? dash.hash.slice(1) : dash.pathname.split("/").pop();
  const cookie = `dalgeurak_session=u.${token}`;
  const body = Buffer.from(JSON.stringify({ idea: "화분 흙이 마르면 알려 주는 작은 장치", kind: "hardware", sentence: "흙의 물기를 재서 마르면 불빛으로 알려 줘요.", fireId: null, fireName: null, forgeId: null, forgeName: null, at: Date.now() })).toString("base64url");
  const seed = `${body}.${createHmac("sha256", secret).update(`find-seed:${body}`).digest("base64url")}`;
  const made = await (await fetch(`${base}/api/me/seed`, { method: "POST", headers: { cookie, origin: base, "content-type": "application/json" }, body: JSON.stringify({ seed }) })).json();
  must(made.projectId, `${name}: 프로젝트 (${JSON.stringify(made).slice(0, 120)})`);
  return { cookie, projectId: made.projectId };
}
writeFileSync(`${shots}/memo.txt`, "사진이 아닌 파일");
writeFileSync(`${shots}/broken.png`, "이건 사진이 아니에요");
const browser = await chromium.launch();
const LINK = "https://github.com/example/scale-project/blob/main/docs/very-long-file-name-for-wrapping-check-README.md";
for (const [label, viewport] of [["desktop", { width: 1280, height: 860 }], ["mobile", { width: 390, height: 844 }]]) {
  const user = await participant(`웹 읽기 ${label}`);
  const context = await browser.newContext({ viewport, deviceScaleFactor: 1 });
  await context.addCookies([{ name: "dalgeurak_session", value: user.cookie.split("=")[1], url: base }]);
  await context.addInitScript(() => { try { localStorage.setItem("forge-workspace-v1", JSON.stringify({ tutorialSeen: true, projectsOpen: true })); } catch {} });
  const page = await context.newPage();
  page.on("pageerror", (e) => console.log("pageerror:", e.message));
  await page.goto(`${base}/?p=${user.projectId}`);
  const box = page.getByLabel("채팅 메시지");
  await box.waitFor({ timeout: 90_000 });
  await page.getByText("달그락 AI · 연습 모드").first().waitFor({ timeout: 30_000 });
  // 파일: 글 파일은 붙고(이름표가 보인다), 읽지 못하는 사진은 이유와 함께 알린다
  await page.locator('.composer-tools input[type=file]').setInputFiles([`${shots}/memo.txt`, `${shots}/broken.png`]);
  const alert = page.locator(".helper-live-error");
  await alert.waitFor({ timeout: 15_000 });
  const alertText = await alert.innerText();
  must(alertText.includes("‘broken.png’: 이 브라우저에서 읽지 못했어요") && !alertText.includes("memo.txt"), `${label}: 붙이지 못한 파일만 이유와 함께 알림 → ${alertText.replace(/\s+/g, " ").slice(0, 160)}`);
  must((await page.locator(".file-chip").innerText()).includes("memo.txt"), `${label}: 글 파일은 붙음`);
  await page.screenshot({ path: `${shots}/${label}-photo-rejected.png` });
  let overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  must(overflow <= 0, `${label}: 사진 알림에서 가로 넘침 없음 (${overflow})`);
  await alert.getByRole("button", { name: "닫기" }).click();
  await page.locator(".file-chip button").click();
  // 링크 읽기: 진행 표시 → 답 끝의 출처 링크
  await box.fill(`${LINK} 이 프로젝트를 참고하고 싶어요`);
  await box.press("Enter");
  await page.getByText("링크를 읽는 중이에요(github.com/example/scale-project", { exact: false }).first().waitFor({ timeout: 30_000 });
  await page.screenshot({ path: `${shots}/${label}-reading.png` });
  must(true, `${label}: '링크를 읽는 중이에요(주소)' 진행 표시`);
  const source = page.locator(`.message-text a.text-link[href="${LINK}"]`).last();
  await source.waitFor({ timeout: 30_000 });
  await page.getByText("출처").last().waitFor();
  must((await source.getAttribute("target")) === "_blank" && (await source.getAttribute("rel")).includes("noopener"), `${label}: 답 끝의 출처가 새 창으로 여는 링크`);
  await page.waitForTimeout(800);
  await source.scrollIntoViewIfNeeded();
  await page.screenshot({ path: `${shots}/${label}-sources.png` });
  overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  must(overflow <= 0, `${label}: 출처가 보일 때 가로 넘침 없음 (${overflow})`);
  const wide = await page.evaluate(() => [...document.querySelectorAll(".message-text")].some((el) => el.scrollWidth > el.clientWidth + 1));
  must(!wide, `${label}: 긴 주소가 말풍선 안에서 줄바꿈됨`);
  // 새로고침 뒤에도 기록에 출처가 남는다
  await page.reload();
  await page.locator(`.message-text a.text-link[href="${LINK}"]`).last().waitFor({ timeout: 60_000, state: "attached" });
  must(true, `${label}: 새로고침 뒤에도 출처 링크가 기록에 남음`);
  await context.close();
}
await browser.close();
console.log("끝");
