import { weld } from "@dalgeurak/print-check";
import { meshToBinaryStl } from "./analyze";
import { UploadError } from "./types";
import { convertFormatOf, type ConvertFrom } from "./convert-note";

// GLB·OBJ로 올린 외형을 STL로 바꾼다(서버 전용). 달그락의 검사·미리보기·크기 맞추기는 모두 STL 하나를 읽으므로,
// 올릴 때 한 번 삼각형만 꺼내 이진 STL로 저장한다. 색·재질·뼈대·애니메이션은 버린다.
//
// 좌표: 달그락의 외형 파일은 mm, z가 위다. 스케치는 파일의 −y를 앞, +x를 (사람이면 그 사람의) 왼쪽으로 보고 세운다.
// - GLB(glTF 2.0)는 규격이 미터, y가 위, +z가 앞이라고 정한다 → (x, y, z)m 을 (x, −z, y)×1000 mm 로 옮긴다(뒤집지 않는 돌림).
// - OBJ에는 단위도 위쪽 방향도 적혀 있지 않다. 숫자를 mm로, y를 위로 보고 같은 돌림을 한다. 틀리면 사람이 화면에서 돌리고 크기를 맞춘다.

export { CONVERT_NOTE, convertFormatOf, type ConvertFrom } from "./convert-note";

type Mat = number[]; // 4×4, 열 우선(glTF와 같다)
const IDENT: Mat = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
const mul = (a: Mat, b: Mat): Mat => { const o = new Array<number>(16).fill(0); for (let c = 0; c < 4; c++) for (let r = 0; r < 4; r++) for (let k = 0; k < 4; k++) o[c * 4 + r] += a[k * 4 + r] * b[c * 4 + k]; return o; };
function trs(t = [0, 0, 0], q = [0, 0, 0, 1], s = [1, 1, 1]): Mat {
  const [x, y, z, w] = q;
  return [
    (1 - 2 * (y * y + z * z)) * s[0], 2 * (x * y + z * w) * s[0], 2 * (x * z - y * w) * s[0], 0,
    2 * (x * y - z * w) * s[1], (1 - 2 * (x * x + z * z)) * s[1], 2 * (y * z + x * w) * s[1], 0,
    2 * (x * z + y * w) * s[2], 2 * (y * z - x * w) * s[2], (1 - 2 * (x * x + y * y)) * s[2], 0,
    t[0], t[1], t[2], 1
  ];
}

type Gltf = {
  scene?: number; scenes?: Array<{ nodes?: number[] }>;
  nodes?: Array<{ children?: number[]; mesh?: number; skin?: number; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }>;
  meshes?: Array<{ primitives?: Array<{ attributes?: Record<string, number>; indices?: number; mode?: number; extensions?: Record<string, unknown> }> }>;
  accessors?: Array<{ bufferView?: number; byteOffset?: number; componentType: number; normalized?: boolean; count: number; type: string; sparse?: unknown }>;
  bufferViews?: Array<{ buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; extensions?: Record<string, unknown> }>;
  extensionsRequired?: string[];
};
const COMPONENT: Record<number, { size: number; read: (v: DataView, o: number) => number; max: number }> = {
  5120: { size: 1, read: (v, o) => v.getInt8(o), max: 127 }, 5121: { size: 1, read: (v, o) => v.getUint8(o), max: 255 },
  5122: { size: 2, read: (v, o) => v.getInt16(o, true), max: 32767 }, 5123: { size: 2, read: (v, o) => v.getUint16(o, true), max: 65535 },
  5125: { size: 4, read: (v, o) => v.getUint32(o, true), max: 4294967295 }, 5126: { size: 4, read: (v, o) => v.getFloat32(o, true), max: 1 }
};
const bad = (why: string) => new UploadError(`GLB로 읽지 못했어요. ${why}`);

/** GLB의 삼각형을 달그락 파일 좌표(mm, z 위)로 꺼낸다. 삼각형 하나에 숫자 9개 */
export function parseGlb(bytes: Uint8Array, limit: number): Float64Array {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  if (bytes.length < 20 || view.getUint32(0, true) !== 0x46546c67) throw bad("GLB 파일은 'glTF'로 시작해요. 파일이 잘렸거나 다른 형식일 수 있어요.");
  if (view.getUint32(4, true) !== 2) throw bad("glTF 2.0만 읽어요.");
  let json: Gltf | null = null; let bin: DataView | null = null;
  for (let o = 12; o + 8 <= bytes.length;) {
    const len = view.getUint32(o, true), type = view.getUint32(o + 4, true);
    if (o + 8 + len > bytes.length) throw bad("파일이 잘렸어요.");
    if (type === 0x4e4f534a && !json) { try { json = JSON.parse(new TextDecoder().decode(bytes.subarray(o + 8, o + 8 + len))) as Gltf; } catch { throw bad("안의 설명(JSON)이 깨졌어요."); } }
    else if (type === 0x004e4942 && !bin) bin = new DataView(bytes.buffer, bytes.byteOffset + o + 8, len);
    o += 8 + len + ((4 - (len % 4)) % 4);
  }
  if (!json) throw bad("안에 설명(JSON)이 없어요.");
  if (!bin) throw bad("안에 모양 데이터가 없어요. 데이터를 따로 둔 .gltf가 아니라 한 파일로 묶은 .glb로 내보내 주세요.");
  const packed = (json.extensionsRequired ?? []).find((e) => /draco|meshopt/i.test(e));
  if (packed) throw bad(`이 파일은 압축(${packed})돼 있어서 읽지 못해요. 압축 없이 내보내 주세요.`);
  const g = json; const data = bin;

  const accessor = (index: number, wantType: string) => {
    const a = g.accessors?.[index]; const comp = a && COMPONENT[a.componentType];
    if (!a || !comp || a.type !== wantType || a.sparse || a.bufferView == null) throw bad("모양 데이터의 형식을 읽지 못했어요.");
    const bv = g.bufferViews?.[a.bufferView];
    if (!bv || bv.buffer !== 0 || bv.extensions) throw bad("모양 데이터가 파일 밖에 있거나 압축돼 있어요.");
    const n = wantType === "VEC3" ? 3 : 1;
    const stride = bv.byteStride || comp.size * n;
    const start = (bv.byteOffset ?? 0) + (a.byteOffset ?? 0);
    if (a.count < 0 || start + (a.count - 1) * stride + comp.size * n > data.byteLength) throw bad("모양 데이터가 잘렸어요.");
    const scale = a.normalized && a.componentType !== 5126 ? 1 / comp.max : 1;
    return { count: a.count, get: (i: number, k = 0) => comp.read(data, start + i * stride + k * comp.size) * scale };
  };

  const out: number[] = []; let count = 0;
  const visit = (index: number, parent: Mat, depth: number) => {
    const node = g.nodes?.[index];
    if (!node || depth > 64) return;
    const local = node.matrix?.length === 16 ? node.matrix : trs(node.translation, node.rotation, node.scale);
    const world = mul(parent, local);
    // 뼈대에 묶인 메시는 규격상 노드의 자리를 쓰지 않는다(뼈가 자리를 정한다). 뼈를 움직이지 않은 기본 자세로 꺼낸다
    const m = node.skin != null ? IDENT : world;
    for (const prim of (node.mesh != null ? g.meshes?.[node.mesh]?.primitives : null) ?? []) {
      const mode = prim.mode ?? 4;
      if (mode < 4 || prim.attributes?.POSITION == null) continue;
      if (prim.extensions && Object.keys(prim.extensions).some((e) => /draco/i.test(e))) throw bad("이 파일은 압축(Draco)돼 있어서 읽지 못해요. 압축 없이 내보내 주세요.");
      const pos = accessor(prim.attributes.POSITION, "VEC3");
      const idx = prim.indices != null ? accessor(prim.indices, "SCALAR") : null;
      const n = idx ? idx.count : pos.count;
      const at = (i: number) => idx ? idx.get(i) : i;
      const push = (a: number, b: number, c: number) => {
        if (a === b || b === c || a === c) return;
        if (++count > limit) throw new UploadError(`삼각형이 ${limit.toLocaleString("ko-KR")}개를 넘어요. 면 수를 줄여(단순화) 다시 올려 주세요.`, 413);
        for (const v of [a, b, c]) {
          if (v >= pos.count) throw bad("모양 데이터의 번호가 맞지 않아요.");
          const x = pos.get(v, 0), y = pos.get(v, 1), z = pos.get(v, 2);
          const wx = m[0] * x + m[4] * y + m[8] * z + m[12], wy = m[1] * x + m[5] * y + m[9] * z + m[13], wz = m[2] * x + m[6] * y + m[10] * z + m[14];
          out.push(wx * 1000, -wz * 1000, wy * 1000);
        }
      };
      if (mode === 4) for (let i = 0; i + 2 < n; i += 3) push(at(i), at(i + 1), at(i + 2));
      else if (mode === 5) for (let i = 0; i + 2 < n; i++) i % 2 ? push(at(i + 1), at(i), at(i + 2)) : push(at(i), at(i + 1), at(i + 2));
      else for (let i = 1; i + 1 < n; i++) push(at(0), at(i), at(i + 1));
    }
    for (const child of node.children ?? []) visit(child, world, depth + 1);
  };
  const children = new Set((g.nodes ?? []).flatMap((n) => n.children ?? []));
  const roots = g.scenes?.[g.scene ?? 0]?.nodes ?? (g.nodes ?? []).map((_, i) => i).filter((i) => !children.has(i));
  for (const r of roots) visit(r, IDENT, 0);
  if (!count) throw bad("안에 삼각형이 없어요.");
  return Float64Array.from(out);
}

/** OBJ의 면을 삼각형으로 꺼낸다(여러 각형은 부채꼴로 가른다) */
export function parseObj(bytes: Uint8Array, limit: number): Float64Array {
  const text = new TextDecoder().decode(bytes);
  if (text.includes("\u0000")) throw new UploadError("OBJ로 읽지 못했어요. OBJ는 글로 된 파일이에요. 다른 형식일 수 있어요.");
  const vs: number[] = []; const out: number[] = []; let count = 0;
  for (const raw of text.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("v ")) { const p = line.split(/\s+/); vs.push(Number(p[1]), Number(p[2]), Number(p[3])); }
    else if (line.startsWith("f ")) {
      const total = vs.length / 3;
      const ids = line.split(/\s+/).slice(1).map((t) => { const n = parseInt(t, 10); return n < 0 ? total + n : n - 1; });
      if (ids.some((i) => !Number.isInteger(i) || i < 0 || i >= total)) throw new UploadError("OBJ로 읽지 못했어요. 면이 없는 꼭짓점을 가리켜요.");
      for (let i = 1; i + 1 < ids.length; i++) {
        if (++count > limit) throw new UploadError(`삼각형이 ${limit.toLocaleString("ko-KR")}개를 넘어요. 면 수를 줄여(단순화) 다시 올려 주세요.`, 413);
        for (const v of [ids[0], ids[i], ids[i + 1]]) out.push(vs[v * 3], -vs[v * 3 + 2], vs[v * 3 + 1]);
      }
    }
  }
  if (!count) throw new UploadError("OBJ 안에 면(f 줄)이 없어요.");
  return Float64Array.from(out);
}

/** GLB·OBJ를 이진 STL로. 이름은 .stl로 바꾼다 */
export function convertToStl(name: string, bytes: Uint8Array, limit: number): { name: string; bytes: Uint8Array; from: ConvertFrom } {
  const from = convertFormatOf(name);
  if (!from) throw new UploadError("바꿀 수 없는 형식이에요.", 415);
  if (!bytes.length) throw new UploadError("빈 파일이에요.");
  const triangles = from === "glb" ? parseGlb(bytes, limit) : parseObj(bytes, limit);
  if (triangles.some((x) => !Number.isFinite(x))) throw new UploadError("꼭짓점 좌표에 숫자가 아닌 값이 있어요. 파일이 깨졌을 수 있어요.");
  return { name: `${name.replace(/\.[^.]+$/, "")}.stl`, bytes: meshToBinaryStl(weld(triangles)), from };
}
