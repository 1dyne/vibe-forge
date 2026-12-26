import type { ConceptPart, ConceptSketch } from "./concept";

// 팔뚝에 차는 밴드의 그림: 대장이 어림으로 놓은 원통은 팔과 축이 어긋나 '팔 옆의 검은 덩어리'로 보였다.
// 사람 몸 에셋에서 잰 팔뚝의 축과 둘레로 밴드를 다시 감고, 나머지 작은 부품은 밴드 바깥 면에 긴 쪽을 팔과 나란히 올린다. 자리(팔뚝의 어디쯤)는 대장이 놓은 곳을 따른다.

type V = [number, number, number];
/** 왼 팔뚝에서 잰 가운데와 둘레 (public/assets/human/*.json의 segments.left_forearm). 오른쪽은 x만 뒤집는다 */
export const FOREARMS: Record<string, { heightMm: number; samples: Array<{ center: V; girthMm: number }> }> = {
  "human/male": { heightMm: 1730.4, samples: [{ center: [372.4, 44.4, 1170.3], girthMm: 257.4 }, { center: [419.5, 111.6, 1125.2], girthMm: 167 }, { center: [466.7, 178.8, 1080.2], girthMm: 165.9 }] },
  "human/female": { heightMm: 1589.8, samples: [{ center: [326.9, 44.8, 1072.5], girthMm: 212.4 }, { center: [365.1, 91.8, 1030.6], girthMm: 163.1 }, { center: [403.4, 138.8, 988.6], girthMm: 136.2 }] }
};
const BAND = /밴드|스트랩|띠|band|strap/i;
/** 팔뚝에서 이보다 멀면 팔에 찬 밴드가 아니다(mm) */
const NEAR = 130;
const sub = (a: V, b: V): V => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], mix = (a: V, b: V, k: number): V => [a[0] + b[0] * k, a[1] + b[1] * k, a[2] + b[2] * k];
const dot = (a: V, b: V) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], unit = (a: V): V => { const n = Math.hypot(...a) || 1; return [a[0] / n, a[1] / n, a[2] / n]; };
const cross = (a: V, b: V): V => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
/** 도형의 세 축(x·y·z 열)을 x → y → z 차례의 각도로 */
function angles(x: V, y: V, z: V): V { const deg = (r: number) => Math.round((r * 1800) / Math.PI) / 10; return [deg(Math.atan2(y[2], z[2])), deg(Math.asin(Math.max(-1, Math.min(1, -x[2])))), deg(Math.atan2(x[1], x[0]))]; }
const centerOf = (p: ConceptPart): V => [p.position[0], p.position[1], p.position[2] + p.size[2] / 2];

/** 팔뚝에 찬 밴드면 다시 감은 도형들, 아니면 받은 그대로 */
export function wrapBand(concept: Pick<ConceptSketch, "parts" | "assets">): ConceptPart[] {
  const parts = concept.parts ?? [], band = parts.findIndex((p) => BAND.test(p.name) && !p.anchor);
  const body = (concept.assets ?? []).find((a) => FOREARMS[a.asset]), arm = body && FOREARMS[body.asset];
  if (band < 0 || !body || !arm || body.rotation.some((r) => r !== 0) || Object.keys(body.model?.pose ?? {}).length) return parts;
  const at = centerOf(parts[band]), k = body.sizeMm[2] / arm.heightMm, side = at[0] >= body.position[0] ? 1 : -1;
  const line = arm.samples.map((s) => ({ c: [body.position[0] + s.center[0] * k * side, body.position[1] + s.center[1] * k, body.position[2] + s.center[2] * k] as V, r: (s.girthMm * k) / (2 * Math.PI) }));
  const axis = unit(sub(line[2].c, line[0].c)), long = Math.hypot(...sub(line[2].c, line[0].c)), t = Math.max(0.3, Math.min(0.75, dot(sub(at, line[0].c), axis) / long));
  const i = t < 0.5 ? 0 : 1, f = (t - i * 0.5) * 2, c = mix(line[i].c, sub(line[i + 1].c, line[i].c), f);
  if (Math.hypot(...sub(at, c)) > NEAR) return parts;
  // 팔은 둥글지 않다: 둘레에서 구한 반지름보다 조금 크게 감아야 살이 밴드를 뚫고 나오지 않는다
  const r = (line[i].r + (line[i + 1].r - line[i].r) * f) * 1.12 + 2, up = unit(mix([0, 0, 1], axis, -axis[2])), across = cross(up, axis);
  const placed = (p: ConceptPart, size: V, x: V, y: V, z: V, mid: V): ConceptPart => ({ ...p, size, position: [mid[0], mid[1], mid[2] - size[2] / 2].map((v) => Math.round(v * 10) / 10) as V, rotation: angles(x, y, z) });
  // 앞(+y)에서 보이는 쪽으로 돌아가며 놓는다: 가장 큰 것이 팔등, 다음 것이 그 옆
  const toFront = across[1] >= 0 ? 1 : -1, rest = parts.map((p, n) => ({ p, n })).filter((x) => x.n !== band && !x.p.anchor && Math.max(...x.p.size) < 120).sort((a, b) => b.p.size[0] * b.p.size[1] * b.p.size[2] - a.p.size[0] * a.p.size[1] * a.p.size[2]);
  const out = [...parts]; let turn = 0, last = 0;
  rest.forEach(({ p, n }, order) => {
    const [thick, mid, length] = [...p.size].sort((a, b) => a - b); if (order) turn += ((last + mid) / 2 + 4) / (r + thick / 2); last = mid;
    const a = turn * toFront, z = unit(mix([up[0] * Math.cos(a), up[1] * Math.cos(a), up[2] * Math.cos(a)], across, Math.sin(a)));
    out[n] = placed(p, [length, mid, thick], axis, cross(z, axis), z, mix(c, z, r + 2 + thick / 2));
  });
  const width = Math.min(70, Math.min(...[...parts[band].size].sort((a, b) => a - b).slice(0, 2)) < 20 ? [...parts[band].size].sort((a, b) => a - b)[1] : Math.min(...parts[band].size));
  out[band] = placed({ ...parts[band], primitive: "cylinder" }, [r * 2 + 4, r * 2 + 4, width], up, cross(axis, up), axis, c);
  return out;
}
