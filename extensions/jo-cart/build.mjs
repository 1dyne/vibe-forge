// 조 장바구니 빌드.
//   node build.mjs         → dist/        (스토어용. 달그락 운영 주소만)
//   node build.mjs --dev   → dist/        (localhost:3000 도 받는다. '압축해제된 확장 프로그램 로드'로 써 볼 때)
//   node build.mjs --zip   → jo-cart-<버전>.zip (크롬 웹 스토어에 올리는 파일. dist/ 를 그대로 묶은 것)
// esbuild 는 저장소 루트의 node_modules 에 있는 것을 쓴다(루트에서 npm install 을 먼저 한다).
import { build } from "esbuild";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync } from "node:zlib";

const here = path.dirname(fileURLToPath(import.meta.url));
const dev = process.argv.includes("--dev");
const zip = process.argv.includes("--zip");
const out = path.join(here, "dist");
const { version } = JSON.parse(await readFile(path.join(here, "package.json"), "utf8"));

await rm(out, { recursive: true, force: true });
await mkdir(out, { recursive: true });
await build({
  entryPoints: ["background", "bridge", "shop", "popup", "onboarding", "confirm"].map((name) => path.join(here, "src", `${name}.ts`)),
  outdir: out, bundle: true, format: "iife", target: "chrome120", legalComments: "none", define: { __DEV__: String(dev) }, logLevel: "warning"
});
await cp(path.join(here, "static"), out, { recursive: true });
await cp(path.join(here, "icons"), path.join(out, "icons"), { recursive: true });

// 권한은 가게 표와 달그락 주소에서 만든다: 조가 담는 가게(mode: cart)와 달그락 주소만 들어간다.
// (가게 표는 TS 라서 esbuild 로 한 번 묶어 읽는다)
const tmp = path.join(out, "_shops.mjs");
await build({ stdin: { contents: `export { SHOPS } from "../../apps/web/lib/cart-shops"; export { APP_ORIGINS, DEV_ORIGINS } from "./src/config";`, resolveDir: here, loader: "ts" }, outfile: tmp, bundle: true, format: "esm", logLevel: "warning" });
const { SHOPS, APP_ORIGINS, DEV_ORIGINS } = await import(`${tmp}?${Date.now()}`);
await rm(tmp);
const shopMatches = SHOPS.filter((s) => s.mode === "cart").flatMap((s) => s.hosts.map((h) => `https://${h}/*`));
const appMatches = [...APP_ORIGINS, ...(dev ? DEV_ORIGINS : [])].map((o) => `${o}/*`);

const manifest = {
  manifest_version: 3,
  name: "조 장바구니",
  short_name: "조 장바구니",
  version,
  description: "달그락 대장간이 고른 부품을 가게 장바구니에 대신 담아 둬요. 결제는 하지 않아요.",
  icons: { 16: "icons/jo-16.png", 32: "icons/jo-32.png", 48: "icons/jo-48.png", 128: "icons/jo-128.png" },
  action: { default_title: "조 장바구니", default_popup: "popup.html", default_icon: { 16: "icons/jo-16.png", 32: "icons/jo-32.png" } },
  options_ui: { page: "onboarding.html", open_in_tab: true },
  background: { service_worker: "background.js" },
  permissions: ["storage"],
  host_permissions: [...shopMatches, ...appMatches],
  content_scripts: [
    { matches: appMatches, js: ["bridge.js"], run_at: "document_idle" },
    { matches: shopMatches, js: ["shop.js"], run_at: "document_idle" }
  ]
};
await writeFile(path.join(out, "manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`);
console.log(`dist/ 준비됨 (${dev ? "개발용" : "스토어용"}, ${version})`);

if (zip) {
  if (dev) throw new Error("--zip 은 스토어용 빌드에만 써요 (--dev 와 같이 쓰지 않아요)");
  const { readdir } = await import("node:fs/promises");
  const files = (await readdir(out, { recursive: true, withFileTypes: true })).filter((e) => e.isFile()).map((e) => path.relative(out, path.join(e.parentPath, e.name)).split(path.sep).join("/")).sort();
  const target = path.join(here, `jo-cart-${version}.zip`);
  await writeFile(target, await makeZip(files));
  console.log(`${path.basename(target)} (${files.length}개 파일)`);
}

// 의존성 없이 zip 을 만든다(deflate). 스토어에 올리는 파일은 manifest.json 이 맨 위에 있어야 한다.
async function makeZip(files) {
  const table = new Uint32Array(256).map((_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc32 = (buf) => { let c = 0xffffffff; for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const parts = [], central = [];
  let offset = 0;
  for (const name of files) {
    const data = await readFile(path.join(out, name));
    const packed = deflateRawSync(data, { level: 9 });
    const nameBuf = Buffer.from(name, "utf8");
    const head = Buffer.alloc(30);
    head.writeUInt32LE(0x04034b50, 0); head.writeUInt16LE(20, 4); head.writeUInt16LE(0x0800, 6); head.writeUInt16LE(8, 8);
    head.writeUInt16LE(0, 10); head.writeUInt16LE(0x21, 12); // 시각은 고정(같은 내용이면 같은 파일이 나오게)
    head.writeUInt32LE(crc32(data), 14); head.writeUInt32LE(packed.length, 18); head.writeUInt32LE(data.length, 22); head.writeUInt16LE(nameBuf.length, 26);
    const entry = Buffer.alloc(46);
    entry.writeUInt32LE(0x02014b50, 0); entry.writeUInt16LE(20, 4); head.copy(entry, 6, 4, 30); entry.writeUInt32LE(offset, 42);
    parts.push(head, nameBuf, packed); central.push(entry, nameBuf);
    offset += 30 + nameBuf.length + packed.length;
  }
  const dir = Buffer.concat(central);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10); end.writeUInt32LE(dir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...parts, dir, end]);
}
