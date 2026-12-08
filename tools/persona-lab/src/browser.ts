import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import type { LabConfig } from "./config";
import type { Account } from "./dalgrak";
import { SEL, SKIP_TOUR, projectUrl } from "./selectors";
import type { Persona, PressName, Shot, UxFinding } from "./types";

/* eslint-disable @typescript-eslint/no-explicit-any */
type Page = any;

// Playwright로 그 사람의 기기 크기로 화면을 연다. 화면을 찾는 이름은 selectors.ts에만 있다.

let browserPromise: Promise<any> | null = null;
function loadPlaywright(): any {
  const tries = [import.meta.url, "file:///"];
  for (const from of tries) { try { return createRequire(from)("playwright"); } catch { /* 다음 자리 */ } }
  throw new Error("playwright를 찾지 못했어요. `npm i -D playwright` 뒤 `npx playwright install chromium`을 해 주세요.");
}
export const getBrowser = () => (browserPromise ??= loadPlaywright().chromium.launch());
export async function closeBrowser() { if (browserPromise) { await (await browserPromise).close().catch(() => {}); browserPromise = null; } }

export async function openPage(config: LabConfig, account: Account, persona: Persona): Promise<{ page: Page; close: () => Promise<void>; errors: string[] }> {
  const browser = await getBrowser();
  const { width, height, mobile } = persona.device;
  const context = await browser.newContext({ viewport: { width, height }, isMobile: mobile, hasTouch: mobile, locale: "ko-KR" });
  await context.addCookies([{ name: "dalgeurak_session", value: account.cookieValue, url: config.baseUrl }]);
  await context.addInitScript(`try { localStorage.setItem(${JSON.stringify(SKIP_TOUR.key)}, ${JSON.stringify(SKIP_TOUR.value)}); } catch {}`);
  const page = await context.newPage();
  const errors: string[] = [];
  page.on("pageerror", (error: Error) => { if (errors.length < 20) errors.push(String(error.message).slice(0, 300)); });
  return { page, close: () => context.close().catch(() => {}), errors };
}

export async function gotoProject(page: Page, config: LabConfig, projectId: string | null) {
  await page.goto(projectUrl(config.baseUrl, projectId), { waitUntil: "domcontentloaded", timeout: 90_000 });
  // 대화 칸이 뜨면 화면이 준비된 것이다. 커넥터만 쓰는 계정처럼 대화 칸이 없는 화면도 있어, 못 찾으면 잠깐 기다린 뒤 그대로 간다
  await SEL.ready(page).first().waitFor({ timeout: 60_000 }).catch(() => {});
  await page.waitForTimeout(1500);
}

// 브라우저 안에서 도는 코드는 글(문자열)로 넘긴다. tsx가 함수에 끼워 넣는 도우미(__name)가 브라우저에는 없기 때문이다.
const DIGEST_JS = `(() => {
  const visible = (el) => { const r = el.getBoundingClientRect(); const s = getComputedStyle(el); return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none" && r.bottom > 0 && r.top < innerHeight && r.right > 0 && r.left < innerWidth; };
  const text = (el) => (el.innerText || "").replace(/\\s+/g, " ").trim();
  const pick = (selector, max, cut) => [...document.querySelectorAll(selector)].filter(visible).map(text).filter(Boolean).slice(0, max).map((t) => t.slice(0, cut));
  const buttons = [...new Set(pick("button, [role=button], [role=tab], a[href]", 40, 40))];
  const headings = [...new Set(pick("h1, h2, h3, strong", 20, 60))];
  return ("창 크기 " + innerWidth + "×" + innerHeight + ". 지금 보이는 제목: " + (headings.join(" | ") || "(없음)") + ". 지금 보이는 단추: " + (buttons.join(" | ") || "(없음)")).slice(0, 1800);
})()`;
const OVERFLOW_JS = `(() => {
  const px = Math.max(0, document.documentElement.scrollWidth - innerWidth);
  const offenders = [];
  if (px > 1) for (const el of document.querySelectorAll("body *")) {
    const r = el.getBoundingClientRect();
    if (r.width > 0 && r.right > innerWidth + 1 && r.left < innerWidth) {
      const label = el.tagName.toLowerCase() + (el.getAttribute("role") ? "[role=" + el.getAttribute("role") + "]" : "") + ' "' + (el.innerText || "").replace(/\\s+/g, " ").trim().slice(0, 40) + '" (오른쪽으로 ' + Math.round(r.right - innerWidth) + "px)";
      if (!offenders.includes(label)) offenders.push(label);
      if (offenders.length >= 5) break;
    }
  }
  return { px, offenders };
})()`;

/** 지금 화면에서 사람 눈에 들어오는 것을 글로 줄인다(사용자 역할 AI에게 준다) */
export const screenDigest = async (page: Page): Promise<string> => String(await page.evaluate(DIGEST_JS));

/** 가로로 넘치는지 잰다. 넘친 만큼(px)과 넘친 요소 몇 개 */
export const overflowOf = async (page: Page): Promise<{ px: number; offenders: string[] }> => await page.evaluate(OVERFLOW_JS);

export async function takeShot(page: Page, dir: string, screen: string, label: string, note = ""): Promise<Shot> {
  mkdirSync(dir, { recursive: true });
  const file = `${String(Date.now()).slice(-8)}-${screen}.jpg`;
  await page.screenshot({ path: path.join(dir, file), type: "jpeg", quality: 70 });
  const overflow = await overflowOf(page).catch(() => ({ px: 0, offenders: [] as string[] }));
  return { screen, label, file: path.join(path.basename(dir), file), at: new Date().toISOString(), overflowPx: overflow.px, note: [note, overflow.px > 1 ? `가로 넘침 ${overflow.px}px: ${overflow.offenders.join(" / ")}` : ""].filter(Boolean).join(" ") };
}

const clickIfThere = async (locator: any): Promise<boolean> => {
  try { const first = locator.first(); if (!(await first.isVisible({ timeout: 1500 }))) return false; await first.click({ timeout: 4000 }); return true; } catch { return false; }
};

/**
 * 화면 걷기: 대화 → 설계 정리 → 작업대(지금 할 일) → 파일과 작업물 탭 몇 개.
 * 찾지 못한 화면은 건너뛰고 note에 적는다(찾지 못한 것 자체가 화면이 바뀌었다는 신호다).
 */
export async function screenWalk(page: Page, config: LabConfig, projectId: string | null, dir: string, moment: string, maxTabs = 4): Promise<{ shots: Shot[]; missing: string[] }> {
  const shots: Shot[] = []; const missing: string[] = [];
  const add = async (screen: string, label: string) => { shots.push(await takeShot(page, dir, `${moment}-${screen}`, label)); };
  await gotoProject(page, config, projectId);
  await add("chat", "대화");
  if (!projectId) return { shots, missing };
  if (await clickIfThere(SEL.openDesignDoc(page))) { await page.waitForTimeout(900); await add("design-doc", "설계 정리"); } else missing.push("설계 정리 단추");
  // 좁은 화면에서는 옆 판이 화면을 다 덮는다. 다음 단추를 누르기 전에 화면을 다시 연다
  await gotoProject(page, config, projectId);
  if (await clickIfThere(SEL.openWorkbench(page))) { await page.waitForTimeout(900); await add("workbench", "작업대(지금 할 일·진행 단계)"); } else missing.push("작업대 단추");
  await gotoProject(page, config, projectId);
  // 넓은 화면은 머리의 파일 단추로, 좁은 화면은 작업대 안의 파일 목록으로 들어간다
  let inFiles = await clickIfThere(SEL.openFiles(page));
  if (inFiles) { await page.waitForTimeout(900); await add("files", "파일"); }
  else inFiles = await clickIfThere(SEL.openWorkbench(page));
  if (inFiles) {
    await page.waitForTimeout(600);
    // 파일 목록의 첫 항목을 열어 작업물 탭을 차례로 본다
    // 첫 줄은 보통 설계 정리라 이미 찍었다. 둘 이상이면 둘째 것을 연다
    const items = SEL.fileItems(page); const firstItem = (await items.count().catch(() => 0)) > 1 ? items.nth(1) : items.first();
    await firstItem.scrollIntoViewIfNeeded({ timeout: 2000 }).catch(() => undefined);
    if (await clickIfThere(firstItem)) {
      await page.waitForTimeout(900);
      const tabs = SEL.workbenchTabs(page); const count = Math.min(maxTabs, await tabs.count().catch(() => 0));
      if (!count) await add("item-1", "작업물 1");
      for (let i = 0; i < count; i++) {
        const name = String(await tabs.nth(i).innerText().catch(() => `작업물 ${i + 1}`)).replace(/\s+/g, " ").trim().slice(0, 30);
        if (await clickIfThere(tabs.nth(i))) { await page.waitForTimeout(800); await add(`item-${i + 1}`, `작업물: ${name}`); }
      }
    } else if (!(await SEL.noFilesYet(page).first().isVisible().catch(() => false))) missing.push("파일 목록의 항목");
  } else missing.push("파일 단추");
  return { shots, missing };
}

/** 가로 넘침처럼 기계로 잴 수 있는 것은 비평 AI 없이 바로 찾아낸다 */
export function checkFindings(shots: Shot[], missing: string[], pageErrors: string[]): UxFinding[] {
  const out: UxFinding[] = [];
  for (const shot of shots) if (shot.overflowPx > 1) out.push({ screen: shot.label, severity: "높음", where: shot.note, problem: `화면이 가로로 ${shot.overflowPx}px 넘쳐요.`, suggestion: "넘치는 요소의 너비를 화면 폭에 맞춰 주세요.", shot: shot.file, source: "check" });
  for (const item of [...new Set(missing)]) out.push({ screen: "화면 걷기", severity: "중간", where: item, problem: `${item}를 화면에서 찾지 못했어요. 이 시점에 아직 없는 것일 수도 있고, 이름이 바뀌었을 수도 있어요.`, suggestion: "tools/persona-lab/src/selectors.ts의 이름을 지금 화면과 맞춰 주세요.", shot: null, source: "check" });
  for (const error of [...new Set(pageErrors)].slice(0, 5)) out.push({ screen: "화면 오류", severity: "높음", where: "브라우저 오류", problem: error, suggestion: "브라우저 콘솔 오류를 확인해 주세요.", shot: null, source: "check" });
  return out;
}

/** 사람만 누르는 단추를 화면에서 찾아 누른다. 못 찾으면 false */
export async function pressOnScreen(page: Page, name: PressName): Promise<boolean> {
  const locator = SEL.press[name](page).first();
  try {
    if (!(await locator.isVisible({ timeout: 2500 }))) return false;
    await locator.scrollIntoViewIfNeeded({ timeout: 3000 });
    await locator.click({ timeout: 5000 });
    await page.waitForTimeout(1500);
    return true;
  } catch { return false; }
}

/** 말 한 줄의 머리에 붙는 이름·시각 줄을 떼어 낸다 */
export function stripMeta(text: string): string {
  const lines = text.split("\n");
  while (lines.length && (lines[0].trim() === "" || SEL.messageMetaLine.test(lines[0].trim()))) lines.shift();
  return lines.join("\n").trim();
}

const lastMessageText = async (page: Page): Promise<string> => {
  const items = SEL.messages(page); const count = await items.count();
  if (!count) return "";
  return String(await items.nth(count - 1).innerText()).trim();
};

/**
 * 연결 앱 쪽: 진짜 입력칸에 말을 적어 보내고 답이 끝나기를 기다린다.
 * 끝났다고 보는 때: "답하는 중" 표시가 사라지고, 대화 줄 수가 2초 동안 그대로일 때. 알림(전송 실패)이 뜨면 그 글을 오류로 돌려준다.
 */
export async function sendInChat(page: Page, text: string, timeoutMs: number): Promise<{ reply: string; ms: number; error: string | null }> {
  const started = Date.now();
  const box = SEL.chatBox(page).first();
  const before = await SEL.messages(page).count();
  await box.click({ timeout: 10_000 });
  await box.fill(text);
  // 휴대폰에서는 Enter가 줄바꿈이라 보내지지 않는다. 사람처럼 보내기 단추를 누른다
  await SEL.sendButton(page).first().click({ timeout: 10_000 });
  let sawBusy = false; let stableSince = 0; let lastCount = before;
  while (Date.now() - started < timeoutMs) {
    await page.waitForTimeout(500);
    const alert = SEL.alerts(page).first();
    if (await alert.isVisible().catch(() => false)) return { reply: "", ms: Date.now() - started, error: String(await alert.innerText()).replace(/\s+/g, " ").trim().slice(0, 400) };
    const placeholder = String(await SEL.chatBox(page).first().getAttribute("placeholder").catch(() => "") ?? "");
    const busy = SEL.busyPlaceholder.test(placeholder);
    const count = await SEL.messages(page).count().catch(() => lastCount);
    if (busy) { sawBusy = true; stableSince = 0; lastCount = count; continue; }
    if (count !== lastCount) { lastCount = count; stableSince = Date.now(); continue; }
    // 내 말과 답, 두 줄이 늘어야 한 턴이 끝난 것이다
    if (count >= before + 2 || (sawBusy && count >= before + 1)) {
      if (!stableSince) stableSince = Date.now();
      if (Date.now() - stableSince >= 2000) {
        const reply = stripMeta(await lastMessageText(page));
        return { reply, ms: Date.now() - started, error: null };
      }
    }
  }
  return { reply: "", ms: Date.now() - started, error: `답을 기다리다 시간이 지났어요(${Math.round(timeoutMs / 1000)}초).` };
}
