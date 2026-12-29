import { createHash } from "node:crypto";
import { deflateSync } from "node:zlib";
import { buildPreview, DEVICE_SCRIPT, DEVICE_SCRIPT_SOURCE, previewEntries, type PreviewFile } from "../code-space/preview";

// 작업 공간의 웹 화면 하나를, 인터넷 주소에 올려 휴대폰에 앱으로 설치할 수 있는 파일 묶음으로 만든다. 순수 계산.
//
// - 올리는 것은 고른 화면의 폴더와 그 화면이 부르는 파일뿐이다. 펌웨어·설계 문서·비밀 값 파일은 올리지 않는다(주소를 알면 누구나 열 수 있다).
// - 앱으로 설치하는 데 필요한 것(매니페스트, 그림, 오프라인 저장)이 없으면 채운다. 만든 사람이 넣어 둔 것은 바꾸지 않는다.

export type SiteFile = { path: string; body: Buffer; type: string };
export type Site = { files: SiteFile[]; /** 주소 뒤에 붙는 길. 보통 "/" */ start: string; hash: string; notes: string[] };
export class PublishError extends Error {}

const TYPES: Record<string, string> = { html: "text/html; charset=utf-8", htm: "text/html; charset=utf-8", js: "text/javascript; charset=utf-8", mjs: "text/javascript; charset=utf-8", css: "text/css; charset=utf-8", json: "application/json; charset=utf-8", webmanifest: "application/manifest+json; charset=utf-8", svg: "image/svg+xml", csv: "text/csv; charset=utf-8", txt: "text/plain; charset=utf-8", xml: "application/xml; charset=utf-8", glsl: "text/plain; charset=utf-8" };
const extOf = (path: string) => /\.([a-z0-9]+)$/i.exec(path)?.[1].toLowerCase() ?? "";
const dirOf = (path: string) => path.slice(0, path.lastIndexOf("/") + 1);
/** 모르고 넣은 열쇠. 웹 파일은 누구나 볼 수 있어서 하나라도 있으면 올리지 않는다 */
const KEYS = /sk-ant-[\w-]{16,}|sk-(?:proj-)?[A-Za-z0-9_-]{32,}|AKIA[0-9A-Z]{16}|gh[pousr]_[A-Za-z0-9]{30,}|github_pat_\w{30,}|AIza[\w-]{35}|xox[abpr]-[\w-]{20,}|-----BEGIN [A-Z ]*PRIVATE KEY-----/;

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function chunk(name: string, data: Buffer): Buffer {
  const body = Buffer.concat([Buffer.from(name, "latin1"), data]); let crc = 0xffffffff;
  for (const byte of body) crc = crcTable[(crc ^ byte) & 255] ^ (crc >>> 8);
  const out = Buffer.alloc(body.length + 8); out.writeUInt32BE(data.length, 0); body.copy(out, 4); out.writeUInt32BE((crc ^ 0xffffffff) >>> 0, body.length + 4); return out;
}
/** 앱 그림이 없을 때 쓰는 그림: 민트 바탕에 흰 고리. 휴대폰이 모서리를 깎아도 잘리지 않는다 */
export function appIcon(size: number): Buffer {
  const rows = Buffer.alloc((size * 3 + 1) * size); const mid = (size - 1) / 2;
  for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
    const far = Math.abs(Math.hypot(x - mid, y - mid) - size * 0.21), white = Math.min(1, Math.max(0, size * 0.055 - far + 0.5)), at = y * (size * 3 + 1) + 1 + x * 3;
    [0x2f, 0x78, 0x68].forEach((base, i) => { rows[at + i] = Math.round(base + (255 - base) * white); });
  }
  const head = Buffer.alloc(13); head.writeUInt32BE(size, 0); head.writeUInt32BE(size, 4); head[8] = 8; head[9] = 2;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", head), chunk("IDAT", deflateSync(rows)), chunk("IEND", Buffer.alloc(0))]);
}

/** 한 번 연 화면을 인터넷 없이도 열게 한다. 인터넷이 있으면 늘 새것을 먼저 받는다 */
const offlineScript = (version: string) => `// 달그락이 넣은 파일: 한 번 연 화면을 인터넷 없이도 열어요. 인터넷이 있으면 새것을 먼저 받아요.
var KEEP="dalgrak-${version}";
self.addEventListener("install",function(){self.skipWaiting()});
self.addEventListener("activate",function(e){e.waitUntil(caches.keys().then(function(names){return Promise.all(names.filter(function(n){return n.indexOf("dalgrak-")===0&&n!==KEEP}).map(function(n){return caches.delete(n)}))}).then(function(){return self.clients.claim()}))});
self.addEventListener("fetch",function(e){
  if(e.request.method!=="GET"||!/^https?:/.test(e.request.url)||e.request.headers.has("range"))return;
  e.respondWith(fetch(e.request).then(function(r){if(r.ok||r.type==="opaque"){var copy=r.clone();e.waitUntil(caches.open(KEEP).then(function(c){return c.put(e.request,copy)}).catch(function(){}))}return r}).catch(function(err){return caches.match(e.request).then(function(hit){if(hit)return hit;throw err})}));
});
`;
const escape = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]!);
const intoHead = (html: string, add: string) => /<\/head\s*>/i.test(html) ? html.replace(/<\/head\s*>/i, (end) => `${add}\n${end}`) : /<body\b/i.test(html) ? html.replace(/<body\b/i, (start) => `${add}\n${start}`) : /<!doctype[^>]*>/i.test(html) ? html.replace(/<!doctype[^>]*>/i, (d) => `${d}\n${add}`) : `${add}\n${html}`;

export function buildSite(files: PreviewFile[], entry: string, title: string): Site {
  if (!previewEntries(files).includes(entry)) throw new PublishError("올릴 화면(HTML 파일)을 찾지 못했어요.");
  const preview = buildPreview(files, entry)!;
  if (preview.missing.length) throw new PublishError(`화면이 부르는 파일이 없어요: ${preview.missing.slice(0, 5).join(", ")}`);
  const used = new Set([entry, ...preview.inlined.filter((p) => !p.includes("#"))]);
  // 맨 위 폴더에 놓인 화면은 폴더째 올리지 않는다: 펌웨어와 문서까지 딸려 간다
  const folder = dirOf(entry);
  const picked = files.filter((f) => TYPES[extOf(f.path)] && !/(^|\/)(secrets?|credentials?|package(-lock)?|tsconfig)\.\w+$/i.test(f.path) && (used.has(f.path) || (folder !== "" && f.path.startsWith(folder))));
  const leaked = picked.find((f) => KEYS.test(f.content));
  if (leaked) throw new PublishError(`${leaked.path}에 비밀 열쇠로 보이는 글이 있어 올리지 않았어요. 올린 파일은 누구나 볼 수 있어요.`);
  let root = folder;
  for (const f of picked) while (!f.path.startsWith(root)) root = dirOf(root.slice(0, -1));
  const site = new Map<string, Buffer>(picked.map((f) => [f.path.slice(root.length), Buffer.from(f.content, "utf8")]));
  const at = entry.slice(root.length), here = dirOf(at);
  const put = (path: string, body: string | Buffer) => { site.set(path, Buffer.isBuffer(body) ? body : Buffer.from(body, "utf8")); };

  let html = files.find((f) => f.path === entry)!.content;
  const code = picked.filter((f) => /\.(m?js|html?)$/i.test(f.path)).map((f) => f.content).join("\n");
  const add: string[] = [];
  if (/dalgrak-device\.js/.test(html) && !site.has(`${here}${DEVICE_SCRIPT}`)) put(`${here}${DEVICE_SCRIPT}`, DEVICE_SCRIPT_SOURCE);
  if (!/<meta\b[^>]*name\s*=\s*["']?viewport/i.test(html)) add.push('<meta name="viewport" content="width=device-width,initial-scale=1">');
  if (!/<link\b[^>]*rel\s*=\s*["']?apple-touch-icon/i.test(html)) { put(`${here}dalgrak-icon-180.png`, appIcon(180)); add.push('<link rel="apple-touch-icon" href="./dalgrak-icon-180.png">'); }
  if (!/<link\b[^>]*rel\s*=\s*["']?manifest/i.test(html)) {
    const name = title.trim().slice(0, 45) || "내 앱";
    put(`${here}dalgrak-icon-192.png`, appIcon(192)); put(`${here}dalgrak-icon-512.png`, appIcon(512));
    put(`${here}dalgrak.webmanifest`, JSON.stringify({ name, short_name: name.slice(0, 12), lang: "ko", start_url: "./", scope: "./", display: "standalone", background_color: "#ffffff", theme_color: "#2f7868", icons: [192, 512].map((n) => ({ src: `./dalgrak-icon-${n}.png`, sizes: `${n}x${n}`, type: "image/png", purpose: "any" })) }, null, 1));
    add.push('<link rel="manifest" href="./dalgrak.webmanifest">', `<meta name="apple-mobile-web-app-title" content="${escape(name.slice(0, 12))}">`);
  }
  const version = createHash("sha256").update(JSON.stringify([...site].map(([p, b]) => [p, b.toString("base64")]))).digest("hex").slice(0, 12);
  if (!/serviceWorker[\s\S]{0,80}register/.test(code)) {
    put(`${here}dalgrak-offline.js`, offlineScript(version));
    add.push('<script>if("serviceWorker" in navigator)addEventListener("load",function(){navigator.serviceWorker.register("./dalgrak-offline.js").catch(function(){})})</script>');
  }
  if (add.length) html = intoHead(html, add.join("\n"));
  put(at, html);
  // 화면 파일 이름이 index.html이 아니면 폴더 주소로도 열리게 한다
  if (!/(^|\/)index\.html?$/i.test(at) && !site.has(`${here}index.html`)) put(`${here}index.html`, html);
  const start = /(^|\/)index\.html?$/i.test(at) || site.get(`${here}index.html`)?.equals(Buffer.from(html, "utf8")) ? `/${here}` : `/${at}`;

  const notes: string[] = [];
  if (/navigator\s*\.\s*(serial|usb|bluetooth)|dalgrak\s*\.\s*serial/.test(code)) notes.push("아이폰·아이패드에서는 USB·블루투스로 기기에 연결할 수 없어요. 안드로이드 크롬이나 PC의 크롬·엣지에서 돼요.");
  if (/["'`]ws:\/\/(?!localhost|127\.)|["'`]http:\/\/(?!localhost|127\.|www\.w3\.org)/.test(code)) notes.push("https 화면이라 암호화되지 않은 주소(http://, ws://)의 기기에는 연결이 막힐 수 있어요.");
  const list = [...site].filter(([, body]) => body.length).map(([path, body]): SiteFile => ({ path: `/${path}`, body, type: path.endsWith(".png") ? "image/png" : TYPES[extOf(path)] })).sort((a, b) => (a.path < b.path ? -1 : 1));
  return { files: list, start, hash: createHash("sha256").update(list.map((f) => `${f.path}\0${fileHash(f)}`).join("\n")).digest("hex").slice(0, 16), notes };
}
/** Cloudflare가 파일을 가리는 지문: 짝수 길이 16진수, 32자까지 */
export const fileHash = (file: SiteFile) => createHash("sha256").update(file.body).update(extOf(file.path)).digest("hex").slice(0, 32);
