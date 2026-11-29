// 3D 작업대 단계별 캡처 시트.
// 쓰는 법: 개발 서버를 띄운 뒤
//   node scripts/bench-stills.mjs --base=http://localhost:3100 --out=docs/bench-stills/after [--kits=solder-basics,sam-scale] [--phases=mid,end] [--w=390 --h=844] [--cols=4]
// 키트마다 한 장(<out>/<kit>.jpg)을 만든다. 칸마다 "단계 번호 · 순간"을 적는다.
// 페이지는 키트마다 한 번만 열고, window.__benchStill(i, u)로 다음 장면으로 간다 (헤드리스 3D는 느려서).
// 이미 설치된 Playwright를 쓴다 (다시 설치하지 않는다).
import { createRequire } from "node:module";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";

const args = process.argv.slice(2);
const opt = (k, d) => { const a = args.find((x) => x.startsWith(`--${k}=`)); return a ? a.slice(k.length + 3) : d; };
const BASE = opt("base", "http://localhost:3100");
const OUT = resolve(opt("out", "docs/bench-stills/after"));
const KITS = opt("kits", "solder-basics,sam-scale").split(",").filter(Boolean);
const PHASES = opt("phases", "mid,end").split(",").filter(Boolean);
const W = Number(opt("w", "390")), H = Number(opt("h", "844")), COLS = Number(opt("cols", "4"));
const SCALE = Number(opt("scale", "0.6"));
const ONLY = opt("steps", "").split(",").filter(Boolean).map(Number);
const U = { start: 0, mid: 0.5, end: 1 };
const PHASE_KO = { start: "시작", mid: "가운데", end: "끝" };

// 프로젝트에 없으면 전역에 설치된 Playwright를 찾는다
const require = createRequire(import.meta.url);
const pw = (() => { try { return require("playwright"); } catch { return require(join(execSync("npm root -g").toString().trim(), "playwright")); } })();
const { chromium } = pw;
mkdirSync(OUT, { recursive: true });
const browser = await chromium.launch({ args: ["--use-gl=angle", "--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] });
const ctx = await browser.newContext({ viewport: { width: W, height: H }, deviceScaleFactor: 1 });

for (const kit of KITS) {
  const page = await ctx.newPage();
  const errs = [];
  page.on("pageerror", (e) => errs.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") errs.push(m.text()); });
  const t0 = Date.now();
  await page.goto(`${BASE}/find/practice/${kit}?step=1&still=${PHASES[0]}`, { timeout: 240000, waitUntil: "domcontentloaded" });
  await page.waitForFunction(() => typeof window.__benchStill === "function" && !!window.__benchStillDone, null, { timeout: 240000 });
  const total = await page.evaluate(() => document.querySelector(".bench-card .eyebrow span:last-child")?.textContent?.split("/")[1]?.trim());
  const n = Number(total);
  console.log(`${kit}: 열림 ${((Date.now() - t0) / 1000).toFixed(1)}초, 단계 ${n}`);
  const shots = [];
  for (let i = 0; i < n; i++) for (const ph of PHASES) {
    if (ONLY.length && !ONLY.includes(i + 1)) continue;
    await page.evaluate(([i, u]) => window.__benchStill(i, u), [i, U[ph]]);
    await page.waitForFunction((key) => window.__benchStillDone === key, `${i}:${U[ph]}`, { timeout: 120000 });
    await page.waitForTimeout(250);
    // 겹침 점검: 화면 라벨끼리 겹치는 쌍의 수 (라벨 층이 있을 때만)
    const overlaps = await page.evaluate(() => (window.__benchLabelOverlaps ? window.__benchLabelOverlaps() : null));
    if (overlaps) console.log(`\n  ${i + 1}단계 ${PHASE_KO[ph]}: ${(await page.evaluate(() => window.__benchLabelWhy?.() ?? [])).join(" / ")}`);
    const buf = await page.screenshot({ type: "jpeg", quality: 80 });
    shots.push({ tag: `${i + 1}단계 · ${PHASE_KO[ph]}${overlaps != null ? ` · 겹침 ${overlaps}` : ""}`, src: `data:image/jpeg;base64,${buf.toString("base64")}`, overlaps });
    process.stdout.write(".");
  }
  // --compare=N: N단계에서 같은 자리 비교(틀리게·맞게·지나치게)의 가운데·끝
  const cmp = Number(opt("compare", "0"));
  if (cmp) {
    await page.evaluate((i) => window.__benchStill(i, 0), cmp - 1);
    await page.waitForFunction((key) => window.__benchStillDone === key, `${cmp - 1}:0`, { timeout: 120000 });
    for (const [id, name, ts] of [["wrong", "틀리게", [0.4, 3]], ["right", "맞게", [1.4, 4.5]], ["much", "지나치게", [7, 13]]]) for (const t of ts) {
      await page.evaluate(([id, t]) => window.__benchCompare(id, t), [id, t]);
      await page.waitForFunction((key) => window.__benchStillDone === key, `c:${id}:${t}`, { timeout: 120000 });
      await page.waitForTimeout(250);
      const overlaps = await page.evaluate(() => (window.__benchLabelOverlaps ? window.__benchLabelOverlaps() : null));
      const buf = await page.screenshot({ type: "jpeg", quality: 80 });
      shots.push({ tag: `${cmp}단계 비교 · ${name} ${t}초 · 겹침 ${overlaps}`, src: `data:image/jpeg;base64,${buf.toString("base64")}`, overlaps });
      process.stdout.write("c");
    }
  }
  process.stdout.write("\n");
  // 한 장으로 붙이기 (브라우저 캔버스로)
  const sheet = await page.evaluate(async ([shots, W, H, COLS, SCALE, title]) => {
    const w = Math.round(W * SCALE), h = Math.round(H * SCALE), head = 40, rows = Math.ceil(shots.length / COLS);
    const c = document.createElement("canvas"); c.width = w * COLS; c.height = head + h * rows;
    const x = c.getContext("2d");
    x.fillStyle = "#fff"; x.fillRect(0, 0, c.width, c.height);
    x.fillStyle = "#111"; x.font = "700 20px sans-serif"; x.fillText(title, 12, 27);
    for (let i = 0; i < shots.length; i++) {
      const img = new Image(); img.src = shots[i].src; await img.decode();
      const cx = (i % COLS) * w, cy = head + Math.floor(i / COLS) * h;
      x.drawImage(img, cx, cy, w, h);
      x.strokeStyle = "#999"; x.strokeRect(cx + 0.5, cy + 0.5, w - 1, h - 1);
      x.font = "700 14px sans-serif"; const tw = x.measureText(shots[i].tag).width + 12;
      x.fillStyle = shots[i].overlaps ? "rgba(180,20,20,.9)" : "rgba(0,0,0,.75)"; x.fillRect(cx, cy, tw, 22);
      x.fillStyle = "#fff"; x.fillText(shots[i].tag, cx + 6, cy + 16);
    }
    return c.toDataURL("image/jpeg", 0.82);
  }, [shots, W, H, COLS, SCALE, `${kit} · ${W}×${H} · ${new Date().toISOString().slice(0, 16)}`]);
  const file = join(OUT, `${kit}.jpg`);
  writeFileSync(file, Buffer.from(sheet.split(",")[1], "base64"));
  const bad = shots.filter((s) => s.overlaps);
  console.log(`  → ${file}${bad.length ? ` (겹침 있는 칸 ${bad.length})` : ""}${errs.length ? `\n  오류: ${[...new Set(errs)].slice(0, 5).join(" | ")}` : ""}`);
  await page.close();
}
await browser.close();
