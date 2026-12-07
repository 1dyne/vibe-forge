import { deflateRawSync } from "node:zlib";

// 테스트에서 직접 만드는 작은 시험 메시(상자). 진짜 파일을 저장소에 두지 않는다.
export const BOX_FACES = [[0, 2, 1], [0, 3, 2], [4, 5, 6], [4, 6, 7], [0, 1, 5], [0, 5, 4], [1, 2, 6], [1, 6, 5], [2, 3, 7], [2, 7, 6], [3, 0, 4], [3, 4, 7]];
const boxCorners = (w: number, d: number, h: number) => [[0, 0, 0], [w, 0, 0], [w, d, 0], [0, d, 0], [0, 0, h], [w, 0, h], [w, d, h], [0, d, h]];

/** 이진 STL 상자. faces를 줄이면 구멍 난(닫히지 않은) 메시가 된다 */
export function binaryBox(w: number, d: number, h: number, faces = BOX_FACES): Uint8Array {
  const v = boxCorners(w, d, h);
  const buf = Buffer.alloc(84 + faces.length * 50);
  buf.write("dalgeurak test mesh", 0, "ascii");
  buf.writeUInt32LE(faces.length, 80);
  faces.forEach((f, i) => { let o = 84 + i * 50 + 12; for (const idx of f) for (const c of v[idx]) { buf.writeFloatLE(c, o); o += 4; } });
  return new Uint8Array(buf);
}

/** 글(ASCII) STL 상자 */
export function asciiBox(w: number, d: number, h: number): Uint8Array {
  const v = boxCorners(w, d, h);
  const body = BOX_FACES.map((f) => `facet normal 0 0 0\n outer loop\n${f.map((i) => `  vertex ${v[i].join(" ")}`).join("\n")}\n endloop\nendfacet`).join("\n");
  return new TextEncoder().encode(`solid box\n${body}\nendsolid box\n`);
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
const crc32 = (b: Uint8Array) => { let c = 0xffffffff; for (const x of b) c = CRC[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

/** 파일 하나짜리 zip. deflate=false면 압축 없이 담는다 */
export function zipOne(name: string, content: Uint8Array, deflate = true): Uint8Array {
  const body = deflate ? deflateRawSync(content) : Buffer.from(content);
  const nameBytes = Buffer.from(name, "utf8");
  const local = Buffer.alloc(30); local.writeUInt32LE(0x04034b50, 0); local.writeUInt16LE(20, 4); local.writeUInt16LE(deflate ? 8 : 0, 8); local.writeUInt32LE(crc32(content), 14); local.writeUInt32LE(body.length, 18); local.writeUInt32LE(content.length, 22); local.writeUInt16LE(nameBytes.length, 26);
  const central = Buffer.alloc(46); central.writeUInt32LE(0x02014b50, 0); central.writeUInt16LE(20, 4); central.writeUInt16LE(20, 6); central.writeUInt16LE(deflate ? 8 : 0, 10); central.writeUInt32LE(crc32(content), 16); central.writeUInt32LE(body.length, 20); central.writeUInt32LE(content.length, 24); central.writeUInt16LE(nameBytes.length, 28); central.writeUInt32LE(0, 42);
  const end = Buffer.alloc(22); end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(1, 8); end.writeUInt16LE(1, 10); end.writeUInt32LE(46 + nameBytes.length, 12); end.writeUInt32LE(30 + nameBytes.length + body.length, 16);
  return new Uint8Array(Buffer.concat([local, nameBytes, body, central, nameBytes, end]));
}

/** 3MF 상자. unit과 놓는 자리(transform)를 줄 수 있다 */
export function threeMfBox(w: number, d: number, h: number, opts: { unit?: string; transform?: string; deflate?: boolean; path?: string } = {}): Uint8Array {
  const v = boxCorners(w, d, h);
  const xml = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="${opts.unit ?? "millimeter"}" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
 <resources><object id="1" type="model"><mesh>
  <vertices>${v.map((p) => `<vertex x="${p[0]}" y="${p[1]}" z="${p[2]}"/>`).join("")}</vertices>
  <triangles>${BOX_FACES.map((f) => `<triangle v1="${f[0]}" v2="${f[1]}" v3="${f[2]}"/>`).join("")}</triangles>
 </mesh></object></resources>
 <build><item objectid="1"${opts.transform ? ` transform="${opts.transform}"` : ""}/></build>
</model>`;
  return zipOne(opts.path ?? "3D/3dmodel.model", new TextEncoder().encode(xml), opts.deflate ?? true);
}

export const stepFile = () => new TextEncoder().encode("ISO-10303-21;\nHEADER;\nFILE_DESCRIPTION(('test'),'2;1');\nENDSEC;\nDATA;\nENDSEC;\nEND-ISO-10303-21;\n");
