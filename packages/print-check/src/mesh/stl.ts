// STL parsing without Node APIs (no Buffer, no fs). Works on Uint8Array / ArrayBuffer / string.
import type { IndexedMesh } from "../types.js";

export type StlParseResult = { ok: true; triangles: number; mesh: IndexedMesh; format: "binary" | "ascii" } | { ok: false; error: string };

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";

/** Decode base64 to bytes (standard alphabet, padding optional, whitespace ignored). */
export function decodeBase64(s: string): Uint8Array {
  const clean = s.replace(/[\s=]/g, "");
  const out = new Uint8Array(Math.floor((clean.length * 3) / 4));
  let buf = 0, bits = 0, j = 0;
  for (let i = 0; i < clean.length; i++) {
    const v = B64.indexOf(clean[i]!);
    if (v < 0) throw new Error(`invalid base64 character at ${i}`);
    buf = (buf << 6) | v; bits += 6;
    if (bits >= 8) { bits -= 8; out[j++] = (buf >> bits) & 0xff; }
  }
  return out.subarray(0, j);
}

function bytesToAscii(bytes: Uint8Array, max = bytes.length): string {
  let s = "";
  const end = Math.min(max, bytes.length);
  for (let i = 0; i < end; i += 8192) s += String.fromCharCode(...bytes.subarray(i, Math.min(end, i + 8192)));
  return s;
}

/** Triangles as a flat array of 9 numbers each (no welding). */
function parseBinary(bytes: Uint8Array): Float64Array | string {
  if (bytes.length < 84) return "binary STL shorter than its 84-byte header";
  const dv = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const count = dv.getUint32(80, true);
  if (84 + count * 50 > bytes.length) return `binary STL says ${count} triangles but holds only ${Math.floor((bytes.length - 84) / 50)}`;
  const out = new Float64Array(count * 9);
  for (let t = 0; t < count; t++) {
    const o = 84 + t * 50 + 12; // skip normal
    for (let k = 0; k < 9; k++) out[t * 9 + k] = dv.getFloat32(o + k * 4, true);
  }
  return out;
}

function parseAscii(text: string): Float64Array | string {
  const nums: number[] = [];
  const re = /vertex\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)\s+([-+0-9.eE]+)/g;
  let m: RegExpExecArray | null;
  while ((m = re.exec(text))) nums.push(Number(m[1]), Number(m[2]), Number(m[3]));
  if (!nums.length) return "ASCII STL without any vertex lines";
  if (nums.length % 9 !== 0) return `ASCII STL has ${nums.length / 3} vertices, not a multiple of 3`;
  if (nums.some((x) => !Number.isFinite(x))) return "ASCII STL has a vertex that is not a number";
  return Float64Array.from(nums);
}

/** Weld identical vertices (quantised to `weld` mm) into an indexed mesh. */
export function weld(tris: ArrayLike<number>, weldMm = 1e-4): IndexedMesh {
  const map = new Map<string, number>();
  const positions: number[] = [], indices: number[] = [];
  const q = (x: number) => Math.round(x / weldMm);
  for (let i = 0; i < tris.length; i += 3) {
    const x = tris[i]!, y = tris[i + 1]!, z = tris[i + 2]!;
    const key = `${q(x)},${q(y)},${q(z)}`;
    let idx = map.get(key);
    if (idx === undefined) { idx = positions.length / 3; positions.push(x, y, z); map.set(key, idx); }
    indices.push(idx);
  }
  return { positions, indices };
}

/** Parse a binary or ASCII STL. Detects binary by the size implied by its triangle count. */
export function parseStl(data: Uint8Array | ArrayBuffer | string, weldMm = 1e-4): StlParseResult {
  try {
    if (typeof data === "string") {
      const r = parseAscii(data);
      return typeof r === "string" ? { ok: false, error: r } : { ok: true, triangles: r.length / 9, mesh: weld(r, weldMm), format: "ascii" };
    }
    const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
    if (bytes.length >= 84) {
      const count = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(80, true);
      if (84 + count * 50 === bytes.length) {
        const r = parseBinary(bytes);
        return typeof r === "string" ? { ok: false, error: r } : { ok: true, triangles: count, mesh: weld(r, weldMm), format: "binary" };
      }
    }
    const head = bytesToAscii(bytes, 512).trimStart();
    if (head.startsWith("solid")) {
      const r = parseAscii(bytesToAscii(bytes));
      if (typeof r !== "string") return { ok: true, triangles: r.length / 9, mesh: weld(r, weldMm), format: "ascii" };
    }
    const r = parseBinary(bytes);
    return typeof r === "string" ? { ok: false, error: r } : { ok: true, triangles: r.length / 9, mesh: weld(r, weldMm), format: "binary" };
  } catch (e) {
    return { ok: false, error: e instanceof Error ? e.message : String(e) };
  }
}
