import { inflateRawSync } from "node:zlib";

// 3MF 읽기(서버 전용). 3MF는 압축 묶음(zip) 안에 3D/3dmodel.model 이라는 글 파일이 있고,
// 그 안에 꼭짓점과 삼각형이 적혀 있다. 여기서는 그 삼각형만 읽는다:
//   - 읽는 것: 메시 물체, 물체를 묶은 것(components)과 놓는 자리(build item)의 옮김·돌림, 단위
//   - 읽지 않는 것: 색·재질·슬라이서 설정, 여러 파일로 나뉜 모델(production extension), 빔 격자
// 읽지 못하면 이유를 돌려준다. 짐작해서 채우지 않는다.

const MAX_MODEL_BYTES = 80_000_000;

function findEntry(zip: Uint8Array, want: RegExp): { name: string; data: Uint8Array } | string {
  const dv = new DataView(zip.buffer, zip.byteOffset, zip.byteLength);
  let eocd = -1;
  for (let i = zip.length - 22; i >= Math.max(0, zip.length - 65_557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) return "압축 묶음(zip)의 끝 표시를 찾지 못했어요. 3MF 파일이 잘렸거나 다른 형식이에요.";
  const count = dv.getUint16(eocd + 10, true);
  let at = dv.getUint32(eocd + 16, true);
  const text = new TextDecoder();
  for (let n = 0; n < count; n++) {
    if (at + 46 > zip.length || dv.getUint32(at, true) !== 0x02014b50) return "압축 묶음의 목록을 읽지 못했어요.";
    const method = dv.getUint16(at + 10, true);
    const compressed = dv.getUint32(at + 20, true), size = dv.getUint32(at + 24, true);
    const nameLen = dv.getUint16(at + 28, true), extraLen = dv.getUint16(at + 30, true), commentLen = dv.getUint16(at + 32, true);
    const local = dv.getUint32(at + 42, true);
    const name = text.decode(zip.subarray(at + 46, at + 46 + nameLen));
    if (want.test(name)) {
      if (size > MAX_MODEL_BYTES) return "3MF 안의 모델이 너무 커요. 슬라이서에서 STL로 내보내 올려 주세요.";
      if (local + 30 > zip.length || dv.getUint32(local, true) !== 0x04034b50) return "압축 묶음 안의 모델 자리를 찾지 못했어요.";
      const start = local + 30 + dv.getUint16(local + 26, true) + dv.getUint16(local + 28, true);
      const body = zip.subarray(start, start + compressed);
      if (method === 0) return { name, data: body };
      if (method !== 8) return "이 3MF는 달그락이 풀지 못하는 방식으로 압축돼 있어요. 슬라이서에서 STL로 내보내 올려 주세요.";
      try { return { name, data: inflateRawSync(body, { maxOutputLength: MAX_MODEL_BYTES }) }; }
      catch { return "3MF 안의 모델을 풀지 못했어요. 파일이 깨졌을 수 있어요."; }
    }
    at += 46 + nameLen + extraLen + commentLen;
  }
  return "3MF 안에서 모델(3D/3dmodel.model)을 찾지 못했어요.";
}

/** 3MF의 옮김·돌림: 숫자 12개 (m00 m01 m02 m10 m11 m12 m20 m21 m22 m30 m31 m32). 점은 가로 벡터로 곱한다 */
type M = number[];
const IDENTITY: M = [1, 0, 0, 0, 1, 0, 0, 0, 1, 0, 0, 0];
const parseM = (s: string | undefined): M | null => { if (!s) return IDENTITY; const v = s.trim().split(/\s+/).map(Number); return v.length === 12 && v.every(Number.isFinite) ? v : null; };
const apply = (m: M, x: number, y: number, z: number): [number, number, number] => [x * m[0] + y * m[3] + z * m[6] + m[9], x * m[1] + y * m[4] + z * m[7] + m[10], x * m[2] + y * m[5] + z * m[8] + m[11]];
/** a를 먼저 하고 b를 한다 */
const mul = (a: M, b: M): M => {
  const lin = (i: number) => { const p = apply(b, a[i * 3], a[i * 3 + 1], a[i * 3 + 2]); return [p[0] - b[9], p[1] - b[10], p[2] - b[11]]; };
  return [...lin(0), ...lin(1), ...lin(2), ...apply(b, a[9], a[10], a[11])];
};
const attr = (tag: string, name: string) => new RegExp(`(?:^|\\s)${name}\\s*=\\s*"([^"]*)"`).exec(tag)?.[1];
const UNIT: Record<string, number> = { micron: 0.001, millimeter: 1, centimeter: 10, inch: 25.4, foot: 304.8, meter: 1000 };

export type ThreeMfResult = { ok: true; triangles: Float64Array; count: number } | { ok: false; error: string };

/** 3MF에서 삼각형(삼각형마다 숫자 9개, mm)을 꺼낸다 */
export function parse3mf(bytes: Uint8Array, maxTriangles: number): ThreeMfResult {
  const entry = findEntry(bytes, /^\/?3D\/[^/]+\.model$/i);
  if (typeof entry === "string") return { ok: false, error: entry };
  const xml = new TextDecoder().decode(entry.data);
  const head = /<model\b[^>]*>/.exec(xml)?.[0] ?? "";
  const scale = UNIT[attr(head, "unit") ?? "millimeter"];
  if (!scale) return { ok: false, error: "3MF의 길이 단위를 알 수 없어요." };
  type Obj = { verts: number[]; tris: number[]; comps: Array<{ id: string; m: M }> };
  const objects = new Map<string, Obj>();
  const objectRe = /<object\b([^>]*)>([\s\S]*?)<\/object>/g;
  let o: RegExpExecArray | null;
  while ((o = objectRe.exec(xml))) {
    const id = attr(o[1], "id"); if (!id) continue;
    const obj: Obj = { verts: [], tris: [], comps: [] };
    const body = o[2];
    const vRe = /<vertex\b([^>]*?)\/?>/g; let v: RegExpExecArray | null;
    while ((v = vRe.exec(body))) obj.verts.push(Number(attr(v[1], "x")), Number(attr(v[1], "y")), Number(attr(v[1], "z")));
    const tRe = /<triangle\b([^>]*?)\/?>/g; let t: RegExpExecArray | null;
    while ((t = tRe.exec(body))) obj.tris.push(Number(attr(t[1], "v1")), Number(attr(t[1], "v2")), Number(attr(t[1], "v3")));
    const cRe = /<component\b([^>]*?)\/?>/g; let c: RegExpExecArray | null;
    while ((c = cRe.exec(body))) {
      if (attr(c[1], "p:path") || attr(c[1], "path")) return { ok: false, error: "이 3MF는 모델이 여러 파일로 나뉘어 있어요. 달그락은 그 방식을 아직 읽지 못해요. 슬라이서에서 STL로 내보내 올려 주세요." };
      const m = parseM(attr(c[1], "transform")); const cid = attr(c[1], "objectid");
      if (!m || !cid) return { ok: false, error: "3MF 안의 놓는 자리(transform)를 읽지 못했어요." };
      obj.comps.push({ id: cid, m });
    }
    if (obj.verts.some((x) => !Number.isFinite(x)) || obj.tris.some((x) => !Number.isInteger(x) || x < 0 || x >= obj.verts.length / 3)) return { ok: false, error: "3MF 안의 꼭짓점이나 삼각형 번호가 올바르지 않아요." };
    objects.set(id, obj);
  }
  if (!objects.size) return { ok: false, error: "3MF 안에 물체가 없어요." };
  const out: number[] = [];
  let count = 0;
  const emit = (id: string, m: M, depth: number): string | null => {
    const obj = objects.get(id);
    if (!obj) return "3MF가 가리키는 물체를 찾지 못했어요.";
    if (depth > 8) return "3MF의 물체 묶음이 너무 깊어요.";
    count += obj.tris.length / 3;
    if (count > maxTriangles) return `삼각형이 ${maxTriangles.toLocaleString("ko-KR")}개를 넘어요. 슬라이서나 CAD에서 줄여서(단순화) 다시 올려 주세요.`;
    for (const i of obj.tris) { const p = apply(m, obj.verts[i * 3], obj.verts[i * 3 + 1], obj.verts[i * 3 + 2]); out.push(p[0] * scale, p[1] * scale, p[2] * scale); }
    for (const c of obj.comps) { const e = emit(c.id, mul(c.m, m), depth + 1); if (e) return e; }
    return null;
  };
  const build = /<build\b[^>]*>([\s\S]*?)<\/build>/.exec(xml)?.[1] ?? "";
  const items = [...build.matchAll(/<item\b([^>]*?)\/?>/g)];
  if (items.length) {
    for (const it of items) {
      const m = parseM(attr(it[1], "transform")); const id = attr(it[1], "objectid");
      if (!m || !id) return { ok: false, error: "3MF 안의 놓는 자리(transform)를 읽지 못했어요." };
      const e = emit(id, m, 0); if (e) return { ok: false, error: e };
    }
  } else {
    // 놓는 자리가 없으면 다른 물체에 들어 있지 않은 물체를 모두 그린다
    const used = new Set([...objects.values()].flatMap((x) => x.comps.map((c) => c.id)));
    for (const id of objects.keys()) if (!used.has(id)) { const e = emit(id, IDENTITY, 0); if (e) return { ok: false, error: e }; }
  }
  if (!count) return { ok: false, error: "3MF 안에 삼각형이 없어요." };
  return { ok: true, triangles: Float64Array.from(out), count };
}
