import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { inflateSync } from "node:zlib";

// 전개도에 쓰는 글꼴(IBM Plex Sans KR Regular, SIL OFL 1.1)을 읽고, 쓰는 글자만 남긴 작은 글꼴을 만든다.
// 서버에서만 쓴다(node 모듈을 읽는다). 글꼴 파일은 @ibm/plex-sans-kr 1.1.0 에 든 것을 고치지 않고 그대로 두었다:
//   apps/web/assets/fonts/IBMPlexSansKR-Regular.woff (+ IBMPlexSansKR-LICENSE.txt)
// 같은 작은 글꼴을 PDF에 넣고(FontFile2) SVG에도 넣어(@font-face) 두 파일의 글자 모양과 폭이 같게 한다.

export const UNFOLD_FONT_FILE = "IBMPlexSansKR-Regular.woff";
/** PDF 안에서 부르는 글꼴 이름 (PostScript 이름) */
export const UNFOLD_FONT_PS_NAME = "IBMPlexSansKR-Regular";

type Tables = Map<string, Buffer>;
export type UnfoldFont = {
  tables: Tables; unitsPerEm: number; numGlyphs: number; numHMetrics: number; longLoca: boolean;
  /** 글자(코드포인트) → 글리프 번호. 글꼴에 없는 글자는 0 */
  glyphOf: (cp: number) => number;
  ascent: number; descent: number; capHeight: number; bbox: [number, number, number, number];
};
export type FontSubset = {
  /** 쓰는 글자만 남긴 TrueType 글꼴 */
  ttf: Buffer;
  /** 글자 → 작은 글꼴 안의 글리프 번호 (없는 글자는 0) */
  gidOf: Map<number, number>;
  /** 작은 글꼴의 글리프마다 폭 (1000 단위) */
  widths: number[];
  /** 글꼴에 없어 빈 네모로 나오는 글자 */
  missing: string[];
  /** 글자 집합마다 달라지는 여섯 글자 꼬리표 (PDF 부분 글꼴 이름 앞에 붙인다) */
  tag: string;
  font: UnfoldFont;
};

let cached: UnfoldFont | null = null;

/** 글꼴 파일이 있는 자리: 저장소 루트에서 띄울 때(개발·Docker·테스트)와 apps/web 에서 띄울 때 */
export function unfoldFontPath(): string | null {
  const dirs = [path.join(process.cwd(), "apps", "web", "assets", "fonts"), path.join(process.cwd(), "assets", "fonts")];
  for (const dir of dirs) { const file = path.join(dir, UNFOLD_FONT_FILE); if (existsSync(file)) return file; }
  return null;
}

/** 글꼴을 읽는다(한 번 읽으면 기억해 둔다). 파일이 없으면 이유를 말하며 던진다 */
export function loadUnfoldFont(): UnfoldFont {
  if (cached) return cached;
  const file = unfoldFontPath();
  if (!file) throw new Error(`전개도 글꼴 파일(${UNFOLD_FONT_FILE})을 찾지 못했어요. apps/web/assets/fonts 폴더가 서버에 함께 있는지 확인해 주세요.`);
  cached = parseFont(readFileSync(file));
  return cached;
}

/** WOFF(표마다 zlib으로 눌러 둔 것) 또는 TTF에서 표를 꺼낸다 */
function readTables(file: Buffer): Tables {
  const tables: Tables = new Map();
  const sig = file.toString("latin1", 0, 4);
  if (sig === "wOFF") {
    const n = file.readUInt16BE(12);
    for (let i = 0; i < n; i++) {
      const o = 44 + i * 20, off = file.readUInt32BE(o + 4), comp = file.readUInt32BE(o + 8), orig = file.readUInt32BE(o + 12);
      const data = file.subarray(off, off + comp);
      tables.set(file.toString("latin1", o, o + 4), comp < orig ? inflateSync(data) : Buffer.from(data));
    }
  } else {
    const n = file.readUInt16BE(4);
    for (let i = 0; i < n; i++) { const o = 12 + i * 16, off = file.readUInt32BE(o + 8); tables.set(file.toString("latin1", o, o + 4), Buffer.from(file.subarray(off, off + file.readUInt32BE(o + 12)))); }
  }
  for (const need of ["head", "hhea", "maxp", "hmtx", "loca", "glyf", "cmap", "name", "OS/2", "post"]) if (!tables.has(need)) throw new Error(`전개도 글꼴에 ${need} 표가 없어요. 윤곽선이 TrueType(glyf)인 글꼴만 쓸 수 있어요.`);
  return tables;
}

export function parseFont(file: Buffer): UnfoldFont {
  const tables = readTables(file);
  const head = tables.get("head")!, hhea = tables.get("hhea")!, os2 = tables.get("OS/2")!;
  const unitsPerEm = head.readUInt16BE(18);
  return {
    tables, unitsPerEm, numGlyphs: tables.get("maxp")!.readUInt16BE(4), numHMetrics: hhea.readUInt16BE(34), longLoca: head.readInt16BE(50) === 1,
    glyphOf: cmapLookup(tables.get("cmap")!),
    ascent: hhea.readInt16BE(4), descent: hhea.readInt16BE(6),
    capHeight: os2.readUInt16BE(0) >= 2 && os2.length >= 90 ? os2.readInt16BE(88) : hhea.readInt16BE(4),
    bbox: [head.readInt16BE(36), head.readInt16BE(38), head.readInt16BE(40), head.readInt16BE(42)]
  };
}

/** cmap 표에서 글자 → 글리프 찾기 (형식 12가 있으면 그것, 없으면 형식 4) */
function cmapLookup(cmap: Buffer): (cp: number) => number {
  const n = cmap.readUInt16BE(2);
  let f12 = -1, f4 = -1;
  for (let i = 0; i < n; i++) {
    const off = cmap.readUInt32BE(4 + i * 8 + 4), format = cmap.readUInt16BE(off);
    if (format === 12 && f12 < 0) f12 = off;
    if (format === 4 && f4 < 0) f4 = off;
  }
  if (f12 >= 0) {
    const groups = cmap.readUInt32BE(f12 + 12);
    return (cp) => {
      let lo = 0, hi = groups - 1;
      while (lo <= hi) {
        const mid = (lo + hi) >> 1, o = f12 + 16 + mid * 12, start = cmap.readUInt32BE(o), end = cmap.readUInt32BE(o + 4);
        if (cp < start) hi = mid - 1; else if (cp > end) lo = mid + 1; else return cmap.readUInt32BE(o + 8) + (cp - start);
      }
      return 0;
    };
  }
  if (f4 >= 0) {
    const segs = cmap.readUInt16BE(f4 + 6) / 2, ends = f4 + 14, starts = ends + segs * 2 + 2, deltas = starts + segs * 2, ranges = deltas + segs * 2;
    return (cp) => {
      if (cp > 0xffff) return 0;
      for (let i = 0; i < segs; i++) {
        if (cp > cmap.readUInt16BE(ends + i * 2)) continue;
        const start = cmap.readUInt16BE(starts + i * 2);
        if (cp < start) return 0;
        const delta = cmap.readInt16BE(deltas + i * 2), range = cmap.readUInt16BE(ranges + i * 2);
        if (!range) return (cp + delta) & 0xffff;
        const g = cmap.readUInt16BE(ranges + i * 2 + range + (cp - start) * 2);
        return g ? (g + delta) & 0xffff : 0;
      }
      return 0;
    };
  }
  throw new Error("전개도 글꼴의 글자 표(cmap)를 읽지 못했어요.");
}

const glyphData = (font: UnfoldFont, gid: number): Buffer => {
  const loca = font.tables.get("loca")!, glyf = font.tables.get("glyf")!;
  const at = (i: number) => (font.longLoca ? loca.readUInt32BE(i * 4) : loca.readUInt16BE(i * 2) * 2);
  return glyf.subarray(at(gid), at(gid + 1));
};
/** 여러 조각을 모아 만든 글리프(composite)가 가리키는 글리프 번호들과 그 번호가 적힌 자리 */
function componentRefs(data: Buffer): Array<{ at: number; gid: number }> {
  if (data.length < 10 || data.readInt16BE(0) >= 0) return [];
  const refs: Array<{ at: number; gid: number }> = [];
  let o = 10;
  for (;;) {
    const flags = data.readUInt16BE(o);
    refs.push({ at: o + 2, gid: data.readUInt16BE(o + 2) });
    o += 4 + (flags & 1 ? 4 : 2) + (flags & 8 ? 2 : flags & 0x40 ? 4 : flags & 0x80 ? 8 : 0);
    if (!(flags & 0x20)) break;
  }
  return refs;
}
const advanceOf = (font: UnfoldFont, gid: number): [number, number] => {
  const hmtx = font.tables.get("hmtx")!, n = font.numHMetrics;
  return gid < n ? [hmtx.readUInt16BE(gid * 4), hmtx.readInt16BE(gid * 4 + 2)] : [hmtx.readUInt16BE((n - 1) * 4), hmtx.readInt16BE(n * 4 + (gid - n) * 2)];
};

function checksum(data: Buffer): number {
  let sum = 0;
  const full = data.length - (data.length % 4);
  for (let i = 0; i < full; i += 4) sum = (sum + data.readUInt32BE(i)) >>> 0;
  if (full < data.length) { const tail = Buffer.alloc(4); data.copy(tail, 0, full); sum = (sum + tail.readUInt32BE(0)) >>> 0; }
  return sum;
}

/** 글자 집합마다 달라지는 여섯 글자 꼬리표(A~Z). 같은 글자 집합이면 늘 같다 */
function tagOf(cps: number[]): string {
  let h = 2166136261;
  for (const cp of cps) { h ^= cp; h = Math.imul(h, 16777619) >>> 0; }
  let tag = "";
  for (let i = 0; i < 6; i++) { tag += String.fromCharCode(65 + (h % 26)); h = Math.floor(h / 26) + 7919 * (i + 1); }
  return tag;
}

/** 쓰는 글자만 남긴 글꼴을 만든다. 글리프 번호는 0(빈 네모)부터 다시 매긴다 */
export function subsetFont(text: string, font: UnfoldFont = loadUnfoldFont()): FontSubset {
  const cps = [...new Set([...text].map((ch) => ch.codePointAt(0)!))].sort((a, b) => a - b);
  const missing: string[] = [];
  const oldOf = new Map<number, number>();
  for (const cp of cps) { const g = font.glyphOf(cp); if (!g || g >= font.numGlyphs) missing.push(String.fromCodePoint(cp)); oldOf.set(cp, g && g < font.numGlyphs ? g : 0); }
  // 쓰는 글리프와, 그 글리프가 조각으로 쓰는 글리프까지 모은다
  const keep = new Set<number>([0, ...oldOf.values()]);
  const queue = [...keep];
  while (queue.length) for (const ref of componentRefs(glyphData(font, queue.pop()!))) if (!keep.has(ref.gid) && ref.gid < font.numGlyphs) { keep.add(ref.gid); queue.push(ref.gid); }
  const olds = [...keep].sort((a, b) => a - b), newOf = new Map(olds.map((g, i) => [g, i]));
  const n = olds.length;

  const glyphs = olds.map((g) => {
    const data = Buffer.from(glyphData(font, g));
    for (const ref of componentRefs(data)) data.writeUInt16BE(newOf.get(ref.gid) ?? 0, ref.at);
    return data;
  });
  const loca = Buffer.alloc((n + 1) * 4), hmtx = Buffer.alloc(n * 4);
  const parts: Buffer[] = [];
  let at = 0;
  glyphs.forEach((data, i) => {
    loca.writeUInt32BE(at, i * 4);
    const pad = (4 - (data.length % 4)) % 4;
    parts.push(data, Buffer.alloc(pad)); at += data.length + pad;
    const [adv, lsb] = advanceOf(font, olds[i]);
    hmtx.writeUInt16BE(adv, i * 4); hmtx.writeInt16BE(lsb, i * 4 + 2);
  });
  loca.writeUInt32BE(at, n * 4);
  const glyf = Buffer.concat(parts);

  const head = Buffer.from(font.tables.get("head")!); head.writeUInt32BE(0, 8); head.writeInt16BE(1, 50);
  const hhea = Buffer.from(font.tables.get("hhea")!); hhea.writeUInt16BE(n, 34);
  const maxp = Buffer.from(font.tables.get("maxp")!); maxp.writeUInt16BE(n, 4);
  const post = Buffer.alloc(32); font.tables.get("post")!.copy(post, 4, 4, 16); post.writeUInt32BE(0x00030000, 0);
  // 글자 표(cmap): 형식 12 하나를 유니코드(0/4)와 윈도우(3/10) 두 이름으로 가리킨다
  const mapped = cps.filter((cp) => oldOf.get(cp)! > 0);
  const cmap = Buffer.alloc(4 + 16 + 16 + mapped.length * 12);
  cmap.writeUInt16BE(2, 2);
  cmap.writeUInt16BE(0, 4); cmap.writeUInt16BE(4, 6); cmap.writeUInt32BE(20, 8);
  cmap.writeUInt16BE(3, 12); cmap.writeUInt16BE(10, 14); cmap.writeUInt32BE(20, 16);
  cmap.writeUInt16BE(12, 20); cmap.writeUInt32BE(16 + mapped.length * 12, 24); cmap.writeUInt32BE(mapped.length, 32);
  mapped.forEach((cp, i) => { const o = 36 + i * 12; cmap.writeUInt32BE(cp, o); cmap.writeUInt32BE(cp, o + 4); cmap.writeUInt32BE(newOf.get(oldOf.get(cp)!)!, o + 8); });

  const out: Array<[string, Buffer]> = [["OS/2", font.tables.get("OS/2")!], ["cmap", cmap], ["glyf", glyf], ["head", head], ["hhea", hhea], ["hmtx", hmtx], ["loca", loca], ["maxp", maxp], ["name", font.tables.get("name")!], ["post", post]];
  const count = out.length, es = Math.floor(Math.log2(count));
  const dir = Buffer.alloc(12 + count * 16);
  dir.writeUInt32BE(0x00010000, 0); dir.writeUInt16BE(count, 4); dir.writeUInt16BE(16 * 2 ** es, 6); dir.writeUInt16BE(es, 8); dir.writeUInt16BE(count * 16 - 16 * 2 ** es, 10);
  const body: Buffer[] = [];
  let off = dir.length, headAt = 0;
  out.forEach(([tag, data], i) => {
    const o = 12 + i * 16;
    dir.write(tag, o, "latin1"); dir.writeUInt32BE(checksum(data), o + 4); dir.writeUInt32BE(off, o + 8); dir.writeUInt32BE(data.length, o + 12);
    if (tag === "head") headAt = off;
    const pad = (4 - (data.length % 4)) % 4;
    body.push(data, Buffer.alloc(pad)); off += data.length + pad;
  });
  const ttf = Buffer.concat([dir, ...body]);
  ttf.writeUInt32BE((0xb1b0afba - checksum(ttf)) >>> 0, headAt + 8);

  const gidOf = new Map(cps.map((cp) => [cp, newOf.get(oldOf.get(cp)!)!]));
  const widths = olds.map((g) => Math.round((advanceOf(font, g)[0] * 1000) / font.unitsPerEm));
  return { ttf, gidOf, widths, missing, tag: tagOf(cps), font };
}

/** 글의 폭 (글자 크기 1일 때). 글자 사이를 좁히는 조정(커닝)은 넣지 않는다: 작은 글꼴에 그 표를 넣지 않아 SVG도 같다 */
export function textWidth(text: string, sub: FontSubset): number {
  let w = 0;
  for (const ch of text) w += sub.widths[sub.gidOf.get(ch.codePointAt(0)!) ?? 0] ?? 0;
  return w / 1000;
}
