import type * as T from "three";

/** 달그락 mm 좌표의 돌림(x·y·z 차례, 도)을 장면의 돌림으로. 두 좌표는 거울상이라 축을 바꾸고 각도의 부호를 뒤집는다 */
export const toQuat = (three: typeof T, r: readonly number[]) => [[0, 1, 0, r[2]], [0, 0, 1, r[1]], [1, 0, 0, r[0]]].reduce((q, [x, y, z, d]) => q.multiply(new three.Quaternion().setFromAxisAngle(new three.Vector3(x, y, z), (-d * Math.PI) / 180)), new three.Quaternion());

/** STL을 한 변이 1인 상자에 맞춘 모양으로 읽는다: 도형과 같은 자리·크기 셈을 그대로 쓴다. 파일의 −y가 앞이다 */
export async function unitMesh(three: typeof T, url: string): Promise<T.BufferGeometry | null> {
  const res = await fetch(url); if (!res.ok) return null;
  const buf = await res.arrayBuffer(), view = new DataView(buf), count = buf.byteLength >= 84 ? view.getUint32(80, true) : 0;
  if (!count || 84 + count * 50 > buf.byteLength) return null;
  const pos = new Float32Array(count * 9);
  for (let t = 0; t < count; t++) for (let k = 0; k < 3; k++) { const o = 84 + t * 50 + 12 + k * 12, i = t * 9 + k * 3; pos[i] = view.getFloat32(o, true); pos[i + 1] = view.getFloat32(o + 8, true); pos[i + 2] = -view.getFloat32(o + 4, true); }
  const geo = new three.BufferGeometry(); geo.setAttribute("position", new three.BufferAttribute(pos, 3)); geo.computeBoundingBox();
  const size = geo.boundingBox!.getSize(new three.Vector3()); geo.center(); geo.scale(1 / (size.x || 1), 1 / (size.y || 1), 1 / (size.z || 1)); geo.computeVertexNormals();
  return geo;
}
