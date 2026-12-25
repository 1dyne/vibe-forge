// 호출하기 전에 입력 토큰을 어림한다(비용 상한을 미리 보는 데만 쓴다. 실제 비용은 응답의 사용량으로 센다).
//
// 글은 글자 수 ÷ 2로 넉넉히 센다. 사진과 PDF는 base64 글자 수로 세면 안 된다:
// 300KB 사진의 base64는 40만 자지만 실제로는 많아야 수천 토큰이라, 글자 수로 세면 한 장만 붙여도 호출 전에 상한에 걸린다.
// - 사진: 문서의 식 ceil(가로/28) × ceil(세로/28). 큰 사진은 줄여서 읽으므로 한 장의 상한(4784)을 넘지 않는다.
//   크기를 읽지 못하면 상한으로 센다.
// - PDF: 쪽마다 글과 그림으로 읽는다. 쪽수 × 넉넉한 쪽당 토큰. 쪽수를 읽지 못하면 크기로 어림한다.

export const IMAGE_MAX_TOKENS = 4784;
const IMAGE_MAX_EDGE = 2576;
const PATCH = 28;
export const PDF_TOKENS_PER_PAGE = 3000;
const PDF_MAX_PAGES = 600;
const PDF_BYTES_PER_PAGE = 20_000;

/** 사진 머리말에서 가로·세로를 읽는다(PNG, JPEG, GIF, WebP). 못 읽으면 null */
export function imageSize(base64: string): { width: number; height: number } | null {
  let b: Buffer;
  // 머리말만 푼다. JPEG는 크기 표시가 뒤쪽(EXIF 다음)에 있을 수 있어 넉넉히 읽는다
  try { b = Buffer.from(base64.slice(0, 350_000), "base64"); } catch { return null; }
  if (b.length < 24) return null;
  if (b.readUInt32BE(0) === 0x89504e47) return { width: b.readUInt32BE(16), height: b.readUInt32BE(20) };
  if (b.toString("latin1", 0, 3) === "GIF") return { width: b.readUInt16LE(6), height: b.readUInt16LE(8) };
  if (b.toString("latin1", 0, 4) === "RIFF" && b.toString("latin1", 8, 12) === "WEBP" && b.length >= 30) {
    const kind = b.toString("latin1", 12, 16);
    if (kind === "VP8X") return { width: 1 + b.readUIntLE(24, 3), height: 1 + b.readUIntLE(27, 3) };
    if (kind === "VP8 ") return { width: b.readUInt16LE(26) & 0x3fff, height: b.readUInt16LE(28) & 0x3fff };
    if (kind === "VP8L") { const bits = b.readUInt32LE(21); return { width: 1 + (bits & 0x3fff), height: 1 + ((bits >> 14) & 0x3fff) }; }
    return null;
  }
  if (b[0] === 0xff && b[1] === 0xd8) {
    let at = 2;
    while (at + 9 < b.length) {
      if (b[at] !== 0xff) { at += 1; continue; }
      const marker = b[at + 1];
      if (marker === 0xff) { at += 1; continue; }
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) return { width: b.readUInt16BE(at + 7), height: b.readUInt16BE(at + 5) };
      if (marker === 0xd8 || (marker >= 0xd0 && marker <= 0xd7) || marker === 0x01) { at += 2; continue; }
      at += 2 + b.readUInt16BE(at + 2);
    }
  }
  return null;
}

/** 사진 한 장의 토큰 어림 */
export function imageTokens(base64: string): number {
  const size = imageSize(base64);
  if (!size || !(size.width > 0) || !(size.height > 0)) return IMAGE_MAX_TOKENS;
  const count = (w: number, h: number) => Math.ceil(w / PATCH) * Math.ceil(h / PATCH);
  let { width, height } = size;
  const edge = Math.max(width, height);
  if (edge > IMAGE_MAX_EDGE) { width = width * IMAGE_MAX_EDGE / edge; height = height * IMAGE_MAX_EDGE / edge; }
  return Math.min(IMAGE_MAX_TOKENS, count(width, height));
}

/** PDF의 쪽수 어림: 쪽 표시를 세고, 못 세면(압축된 구조) 크기로 어림한다. 둘 가운데 큰 쪽 */
export function pdfPages(base64: string): number {
  const bytes = Math.floor(base64.length * 3 / 4);
  let counted = 0;
  try {
    const text = Buffer.from(base64, "base64").toString("latin1");
    counted = (text.match(/\/Type\s*\/Page(?![a-zA-Z])/g) ?? []).length;
    for (const m of text.matchAll(/\/Count\s+(\d{1,4})\b/g)) counted = Math.max(counted, Number(m[1]));
  } catch { /* 크기로 어림한다 */ }
  return Math.min(PDF_MAX_PAGES, Math.max(1, counted, Math.ceil(bytes / PDF_BYTES_PER_PAGE)));
}
export const pdfTokens = (base64: string) => pdfPages(base64) * PDF_TOKENS_PER_PAGE;

type Media = { type?: unknown; source?: { type?: unknown; media_type?: unknown; data?: unknown } };

/** 글은 글자 수 ÷ 2, 사진과 PDF는 위의 식으로 센다 */
export function approxTokens(value: unknown): number {
  let media = 0;
  const text = JSON.stringify(value ?? "", (_key, item: unknown) => {
    const block = item as Media | null;
    if (block && typeof block === "object" && (block.type === "image" || block.type === "document") && block.source?.type === "base64" && typeof block.source.data === "string") {
      media += block.type === "image" ? imageTokens(block.source.data) : block.source.media_type === "application/pdf" ? pdfTokens(block.source.data) : Math.ceil(block.source.data.length / 2);
      return { type: block.type };
    }
    return item;
  }) ?? "";
  return Math.ceil(text.length / 2) + media;
}
