import { EXT, REFUSED_TEXT, type CartItem, type CartItemResult, type CartJob, type ExtMessage, type PageMessage } from "../../../apps/web/lib/cart-protocol";
import { canAutoCart, isKnownShopUrl, shopOf } from "../../../apps/web/lib/cart-shops";
import type { StepResult } from "./adapters/types";
import { allowedOrigins } from "./config";
import { emptyRun, loadRun, loadStatus, saveRun, type RunRecord } from "./store";

// 조 장바구니의 일꾼(service worker).
// 달그락 화면이 보낸 가게별 목록을 받아, 상품을 하나씩 열고 담고 결과를 적는다.
//   - 한 번에 하나씩, 사이사이 짧게 쉰다.
//   - 결제로 넘어가지 않는다(어댑터가 구매 단추를 누르지 않는다).
//   - 목록을 받으면 바로 열지 않는다. 조의 창에 목록(이름·판매자·주소·수량)을 보이고, 사람이 거기서 '담기'를 눌러야 시작한다.
//     달그락 화면의 스크립트는 조의 창을 누를 수 없다(확장 프로그램의 페이지다).
//   - 아는 가게의 https 주소만 연다. 모르는 주소가 섞인 목록은 통째로 거절한다.
//   - 로그인이나 보안 확인이 나오면 멈추고 그 탭을 앞으로 가져온다. 사람이 끝내면 이어서 한다.
// 일꾼은 언제든 꺼졌다 켜질 수 있어서, 진행 상황은 단계마다 저장하고 kick()으로 이어 간다.

const sleep = (ms: number) => new Promise<void>((done) => setTimeout(done, ms));
const BETWEEN_ITEMS_MS = 1800;
const PAUSE_TEXT = { login: "로그인 필요", captcha: "보안 확인 필요" } as const;

const refused = (reason: Extract<ExtMessage, { type: "refused" }>["reason"]): ExtMessage => ({ from: EXT, type: "refused", reason, message: REFUSED_TEXT[reason] });
const statusMessage = async (): Promise<ExtMessage> => ({ from: EXT, type: "status", status: await loadStatus() });

/** 화면이 보낸 목록을 그대로 믿지 않는다: 모양과 주소를 다시 본다. 아는 가게의 https 주소가 아니면 받지 않는다 */
function cleanJob(raw: unknown): CartJob | null {
  const job = raw as Partial<CartJob> | null;
  if (!job || typeof job.id !== "string" || typeof job.projectId !== "string" || !Array.isArray(job.items) || !job.items.length || job.items.length > 40) return null;
  const items: CartItem[] = [];
  for (const it of job.items as Array<Partial<CartItem>>) {
    if (!it || typeof it.key !== "string" || typeof it.url !== "string" || typeof it.name !== "string" || !isKnownShopUrl(it.url)) return null;
    const qty = Math.round(Number(it.qty));
    if (!(qty >= 1 && qty <= 99)) return null;
    items.push({ key: it.key.slice(0, 160), name: it.name.slice(0, 120), refs: [], url: it.url.slice(0, 600), title: String(it.title ?? "").slice(0, 200), qty, options: (Array.isArray(it.options) ? it.options : []).filter((o): o is string => typeof o === "string").slice(0, 4).map((o) => o.slice(0, 80)) });
  }
  const shop = shopOf(items[0].url)!;
  return { id: job.id.slice(0, 80), projectId: job.projectId.slice(0, 80), shop: shop.shop, shopName: String(job.shopName ?? shop.name).slice(0, 40), mode: shop.mode, items };
}

async function start(raw: unknown): Promise<ExtMessage> {
  const status = await loadStatus();
  if (!status.consent) { void chrome.runtime.openOptionsPage(); return refused("consent"); }
  if (!status.enabled) return refused("disabled");
  if (status.state.phase === "running" || status.state.phase === "paused") return refused("busy");
  const job = cleanJob(raw);
  if (!job) return refused("invalid");
  // 아직 아무것도 열지 않는다. 사람이 조의 창에서 목록을 보고 '담기'를 누르면 approve()가 시작한다.
  const before = await loadRun();
  await saveRun({ job, tabId: null, attempts: 0, confirmWindowId: before.confirmWindowId ?? null, state: { phase: "confirm", jobId: job.id, projectId: job.projectId, shop: job.shop, shopName: job.shopName, index: 0, total: job.items.length, current: "", results: [] } });
  await openConfirm();
  return statusMessage();
}

/** 확인 창을 연다(이미 열려 있으면 앞으로 가져온다). 창은 한 번에 하나뿐이다 */
async function openConfirm(): Promise<void> {
  const run = await loadRun();
  if (run.confirmWindowId != null) {
    try { await chrome.windows.update(run.confirmWindowId, { focused: true }); return; } catch { /* 닫혔다. 새로 연다 */ }
  }
  try {
    const win = await chrome.windows.create({ url: chrome.runtime.getURL("confirm.html"), type: "popup", width: 420, height: 640, focused: true });
    await saveRun({ ...(await loadRun()), confirmWindowId: win.id ?? null });
  } catch { /* 창을 열지 못하면 팝업(아이콘)에서 확인한다 */ }
}

/** 사람이 조의 창(또는 팝업)에서 '담기'를 눌렀다. 확장 프로그램의 화면에서만 부른다 */
async function approve(jobId: unknown): Promise<void> {
  const run = await loadRun();
  if (run.state.phase !== "confirm" || !run.job || run.state.jobId !== jobId) return;
  // 기다리는 사이 저장된 목록이 바뀌었을 수 없지만, 여는 주소는 시작 직전에 한 번 더 본다
  if (!run.job.items.every((item) => isKnownShopUrl(item.url))) { await saveRun(emptyRun()); return; }
  await saveRun({ ...run, confirmWindowId: null, state: { ...run.state, phase: "running", current: run.job.items[0].name } });
  void kick();
}

async function reject(): Promise<void> {
  const run = await loadRun();
  if (run.state.phase === "confirm") await saveRun(emptyRun());
}

async function stop(): Promise<void> {
  const run = await loadRun();
  if (run.state.phase === "confirm") return reject();
  if (run.state.phase !== "running" && run.state.phase !== "paused") return;
  const { pause: _pause, ...state } = run.state;
  await saveRun({ ...run, state: { ...state, phase: "stopped" } });
}

async function resume(): Promise<void> {
  const run = await loadRun();
  if (run.state.phase !== "paused") return;
  const { pause: _pause, ...state } = run.state;
  await saveRun({ ...run, attempts: 0, state: { ...state, phase: "running" } });
  void kick();
}

// ── 담기 ─────────────────────────────────────────────────────────────────────

let busy = false;
async function kick(): Promise<void> {
  if (busy) return;
  busy = true;
  // 일꾼이 도는 동안 꺼지지 않게 한다
  const alive = setInterval(() => void chrome.runtime.getPlatformInfo(), 20_000);
  try {
    for (;;) {
      const run = await loadRun();
      if (run.state.phase !== "running" || !run.job) break;
      if (run.state.index >= run.job.items.length) { await saveRun({ ...run, tabId: null, state: { ...run.state, phase: "done", current: "" } }); break; }
      const item = run.job.items[run.state.index];
      const step = await runItem(run, item);
      const after = await loadRun();
      if (after.state.jobId !== run.state.jobId) break;
      if ("pause" in step) {
        // 그 사이 사람이 '그만'을 눌렀으면 멈춘 채로 둔다
        if (after.state.phase === "running") await saveRun({ ...after, state: { ...after.state, phase: "paused", pause: { kind: step.pause, message: PAUSE_TEXT[step.pause] } } });
        break;
      }
      const result: CartItemResult = { key: item.key, url: item.url, outcome: step.outcome, ...(step.reason ? { reason: step.reason.slice(0, 200) } : {}), at: new Date().toISOString() };
      const index = after.state.index + 1;
      await saveRun({ ...after, tabId: null, attempts: 0, state: { ...after.state, index, current: after.job?.items[index]?.name ?? "", results: [...after.state.results, result] } });
      await sleep(BETWEEN_ITEMS_MS);
    }
  } finally {
    clearInterval(alive);
    busy = false;
    void badge();
  }
}

type Step = { outcome: CartItemResult["outcome"]; reason?: string } | { pause: "login" | "captcha" };

const tabOf = async (tabId: number) => { try { return await chrome.tabs.get(tabId); } catch { return null; } };
const ask = async <T>(tabId: number, message: unknown, timeoutMs: number): Promise<T | null> => {
  try { return await Promise.race([chrome.tabs.sendMessage(tabId, message) as Promise<T>, sleep(timeoutMs).then(() => null)]); } catch { return null; }
};
async function waitLoaded(tabId: number, timeoutMs: number): Promise<"complete" | "slow" | "gone"> {
  for (const until = Date.now() + timeoutMs; Date.now() < until; await sleep(400)) {
    const tab = await tabOf(tabId);
    if (!tab) return "gone";
    if (tab.status === "complete") return "complete";
  }
  return "slow";
}
async function showTab(tabId: number): Promise<void> {
  try { const tab = await chrome.tabs.update(tabId, { active: true }); await chrome.windows.update(tab.windowId, { focused: true }); } catch { /* 탭이 닫혔다 */ }
}
const samePage = (a: string, b: string) => { try { const x = new URL(a), y = new URL(b); return x.hostname === y.hostname && x.pathname.replace(/\/$/, "") === y.pathname.replace(/\/$/, ""); } catch { return false; } };

async function runItem(run: RunRecord, item: CartItem): Promise<Step> {
  // 아는 가게가 아니면 열지 않는다(받을 때 걸렀지만, 여는 자리에서 한 번 더 본다)
  if (!isKnownShopUrl(item.url)) return { outcome: "failed", reason: "주소 오류" };
  // 조가 담지 못하는 가게: 링크만 연다
  if (!canAutoCart(item.url)) {
    try { await chrome.tabs.create({ url: item.url, active: false }); return { outcome: "opened" }; } catch { return { outcome: "failed", reason: "탭 열기 실패" }; }
  }
  let tabId = run.tabId;
  if (tabId == null || !(await tabOf(tabId))) {
    try { tabId = (await chrome.tabs.create({ url: item.url, active: false })).id ?? null; } catch { tabId = null; }
    if (tabId == null) return { outcome: "failed", reason: "탭 열기 실패" };
    await saveRun({ ...(await loadRun()), tabId });
  }
  for (let attempts = run.attempts; attempts < 4; attempts++) {
    await saveRun({ ...(await loadRun()), attempts: attempts + 1 });
    if ((await loadRun()).state.phase !== "running") return { pause: "login" };
    const loaded = await waitLoaded(tabId, 30_000);
    if (loaded === "gone") return { outcome: "failed", reason: "탭 닫힘" };
    const pong = await ask<{ ok: true; url: string }>(tabId, { kind: "ping" }, 3000);
    // 가게 페이지가 아니다: 로그인 화면으로 넘어갔거나 열리지 않았다. 사람이 볼 수 있게 탭을 앞으로 가져온다
    if (!pong) { await showTab(tabId); return { pause: "login" }; }
    // 로그인 뒤에 다른 페이지로 돌아왔으면 상품으로 다시 간다
    if (!samePage(pong.url, item.url)) { try { await chrome.tabs.update(tabId, { url: item.url }); } catch { return { outcome: "failed", reason: "탭 닫힘" }; } await sleep(1500); continue; }
    // 담는 동안 페이지가 살아 있는지 같이 본다: 페이지가 넘어가면(로그인 등) 답이 오지 않는다
    let finished = false;
    const lost = (async () => { for (let misses = 0; !finished && misses < 2; ) { await sleep(1500); if (finished) break; misses = (await ask(tabId!, { kind: "ping" }, 2500)) ? 0 : misses + 1; } return null; })();
    const result = await Promise.race([ask<StepResult>(tabId, { kind: "add", item }, 60_000), lost]);
    finished = true;
    // 답이 없다: 담는 도중에 페이지가 넘어갔다(로그인 등). 다시 살핀다
    if (!result) { await sleep(1500); continue; }
    if ("wall" in result) { await showTab(tabId); return { pause: result.wall }; }
    // 담았거나 품절이면 탭을 닫고, 사람이 손봐야 하는 것은 열어 둔다
    if (result.outcome === "added" || result.outcome === "sold_out") { try { await chrome.tabs.remove(tabId); } catch { /* 이미 닫힘 */ } }
    return result;
  }
  return { outcome: "failed", reason: "여러 번 실패" };
}

// 멈춰 있을 때 사람이 로그인을 마치면(그 탭이 다시 가게 페이지를 열면) 이어서 한다
chrome.tabs.onUpdated.addListener((tabId, change) => {
  if (change.status !== "complete") return;
  void (async () => {
    const run = await loadRun();
    if (run.tabId !== tabId) return;
    if (run.state.phase === "running") return void kick();
    if (run.state.phase === "paused" && (await ask(tabId, { kind: "ping" }, 3000))) await resume();
  })();
});

async function badge(): Promise<void> {
  const { state } = await loadRun();
  const text = state.phase === "running" ? `${Math.min(state.index + 1, state.total)}` : state.phase === "paused" ? "!" : state.phase === "confirm" ? "?" : "";
  try { await chrome.action.setBadgeBackgroundColor({ color: state.phase === "paused" ? "#d9534f" : "#1fa37a" }); await chrome.action.setBadgeText({ text }); } catch { /* 무시 */ }
}
chrome.storage.onChanged.addListener((changes, area) => { if (area === "local" && changes.run) void badge(); });

// ── 받는 말 ──────────────────────────────────────────────────────────────────

type UiMessage = { kind: "ui"; type: "status" | "stop" | "resume" | "clear" | "reject" | "show_confirm" } | { kind: "ui"; type: "consent" | "enable"; value: boolean } | { kind: "ui"; type: "approve"; jobId: string };

chrome.runtime.onMessage.addListener((message: { kind?: string; msg?: PageMessage } | UiMessage, sender, reply) => {
  if (sender.id !== chrome.runtime.id) return;
  void (async () => {
    if (message.kind === "page") {
      // 달그락 주소의 탭에서 온 것만 받는다
      const origin = sender.url ? new URL(sender.url).origin : "";
      const msg = (message as { msg?: PageMessage }).msg;
      if (!sender.tab || !allowedOrigins().includes(origin) || !msg) return reply(refused("invalid"));
      if (msg.type === "start") return reply(await start(msg.job));
      if (msg.type === "stop") await stop();
      if (msg.type === "resume") await resume();
      if (msg.type === "consent") void chrome.runtime.openOptionsPage();
      return reply(await statusMessage());
    }
    // 확장 프로그램 자신의 화면(팝업, 안내, 확인 창)에서 온 것만 받는다. 가게·달그락 페이지의 스크립트는 여기에 닿지 못한다
    if (message.kind === "ui" && sender.url?.startsWith(chrome.runtime.getURL(""))) {
      const ui = message as UiMessage;
      if (ui.type === "approve") await approve(ui.jobId);
      if (ui.type === "reject") await reject();
      if (ui.type === "show_confirm") await openConfirm();
      if (ui.type === "stop") await stop();
      if (ui.type === "resume") await resume();
      if (ui.type === "clear") { const run = await loadRun(); if (run.state.phase !== "running" && run.state.phase !== "paused") await saveRun(emptyRun()); }
      if (ui.type === "consent") await chrome.storage.local.set({ consent: ui.value === true });
      if (ui.type === "enable") { await chrome.storage.local.set({ enabled: ui.value === true }); if (!ui.value) await stop(); }
      return reply(await loadStatus());
    }
    reply(null);
  })();
  return true;
});

// 확인 창을 닫으면 기다리던 목록을 버린다(사람이 누르지 않았다)
chrome.windows.onRemoved.addListener((windowId) => {
  void (async () => { const run = await loadRun(); if (run.confirmWindowId === windowId) { if (run.state.phase === "confirm") await saveRun(emptyRun()); else await saveRun({ ...run, confirmWindowId: null }); } })();
});

// 처음 설치하면 조가 하는 일을 먼저 보여 준다
chrome.runtime.onInstalled.addListener((details) => { if (details.reason === "install") void chrome.runtime.openOptionsPage(); });
// 일꾼이 다시 켜지면 하던 일을 잇는다
chrome.runtime.onStartup.addListener(() => void kick());
void kick();
