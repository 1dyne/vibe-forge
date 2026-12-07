import type { IndexedMesh } from "@dalgeurak/print-check";
import { loadKernel } from "../apps/web/lib/mockup-stl";
import { stlBytes } from "../apps/web/lib/uploads/hollow-make";

// 속 비우기 시험 메시. 저장소에 진짜 파일을 두지 않고, 도형 엔진(manifold-3d)으로 그때 만든다.
/* eslint-disable @typescript-eslint/no-explicit-any */
function meshOf(body: any): IndexedMesh {
  const m = body.getMesh(), stride = m.numProp;
  const positions: number[] = [];
  for (let i = 0; i < m.vertProperties.length / stride; i++) positions.push(m.vertProperties[i * stride], m.vertProperties[i * stride + 1], m.vertProperties[i * stride + 2]);
  return { positions, indices: Array.from(m.triVerts as ArrayLike<number>) };
}
export const toStl = (mesh: IndexedMesh) => stlBytes(mesh.positions, mesh.indices, "dalgrak test mesh");

/** 공 (반지름 r mm). segments가 클수록 삼각형이 많다: 8 × (segments ÷ 4)² 개 */
export async function sphere(r: number, segments = 64): Promise<IndexedMesh> { const { Manifold: M } = await loadKernel(); return meshOf(M.sphere(r, segments)); }
/** 원환체: 큰 반지름 R, 관 반지름 r */
export async function torus(R: number, r: number, segments = 72): Promise<IndexedMesh> {
  const { Manifold: M } = await loadKernel();
  const ring: Array<[number, number]> = [];
  for (let i = 0; i < 48; i++) { const a = (i / 48) * Math.PI * 2; ring.push([R + r * Math.cos(a), r * Math.sin(a)]); }
  return meshOf(M.revolve([ring], segments));
}
/** 오목한 모양: 반지름 r인 공 두 개를 반지름 neck인 가는 목으로 이었다 (가운데 사이 거리 gap) */
export async function dumbbell(r: number, neck: number, gap: number): Promise<IndexedMesh> {
  const { Manifold: M } = await loadKernel();
  return meshOf(M.sphere(r, 64).add(M.sphere(r, 64).translate([gap, 0, 0])).add(M.cylinder(gap, neck, neck, 48).rotate([0, 90, 0])));
}
/** 얇은 판(귀)이 달린 모양: 상자 위에 두께 thin인 판이 서 있다 */
export async function finned(w: number, d: number, hgt: number, thin: number, finH: number): Promise<IndexedMesh> {
  const { Manifold: M } = await loadKernel();
  return meshOf(M.cube([w, d, hgt]).add(M.cube([w * 0.6, thin, finH + 1]).translate([w * 0.2, d / 2 - thin / 2, hgt - 1])));
}
export async function box(w: number, d: number, hgt: number): Promise<IndexedMesh> { const { Manifold: M } = await loadKernel(); return meshOf(M.cube([w, d, hgt])); }
