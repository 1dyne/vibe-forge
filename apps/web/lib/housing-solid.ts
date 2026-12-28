// 주형 틀, 속 빈 두 쪽 껍데기, 부품 받침대를 실제로 뽑을 수 있는 STL로 만든다(서버 전용).
// 도형을 합치고 빼는 계산은 정밀 목업과 같은 manifold-3d(WASM)에 맡긴다. 결과는 항상 닫힌 덩어리다.
// 어떤 값으로 만들지는 lib/housing-make.ts가 정한다(값이 없으면 묻는 자리). 여기서는 그 값대로 깎기만 한다.
// 실물로 뽑거나 부어 확인한 것은 아니다. 만든 파일마다 print-check의 메시 검사를 돌려 결과를 함께 낸다.
import { checkMesh, type IndexedMesh } from "@dalgeurak/print-check";
import { printerFacts } from "./checkers/print";
import { footprint } from "./form-check";
import { regionBox } from "./housing-geom";
import { AXIS_INDEX, CAST_SPARE, isCast, moldSpec, shellSpec, solidFiles, type MoldSpec, type ShellSpec, type SolidFile } from "./housing-make";
import { bodyShape, type BodyRegion, type Solid } from "./housing-body";
import { loadKernel } from "./mockup-stl";
import type { HousingRegion, LocalProject, ProductForm, ProductInternal, ShapePart } from "./project-types";

/* eslint-disable @typescript-eslint/no-explicit-any */
type K = any; // manifold-3d의 Manifold 클래스
type Body = any;

const SEG = 64;
const cube = (M: K, x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Body => M.cube([x1 - x0, y1 - y0, z1 - z0]).translate([x0, y0, z0]);
/** 서 있는 원기둥·원뿔대 (z0→z1, 아래 반지름 → 위 반지름) */
const cyl = (M: K, cx: number, cy: number, z0: number, z1: number, rLow: number, rHigh = rLow): Body => M.cylinder(z1 - z0, rLow, rHigh, SEG).translate([cx, cy, z0]);
/** x축으로 누운 원기둥 (x0→x1) */
const cylX = (M: K, x0: number, x1: number, y: number, z: number, r: number): Body => M.cylinder(x1 - x0, r, r, SEG).rotate([0, 90, 0]).translate([x0, y, z]);
const union = (bodies: Body[]): Body => bodies.reduce((a, b) => a.add(b));
const radiusOf = (s: ShapePart) => Math.min(s.size[0], s.size[1]) / 2;

function outerOf(M: K, s: ShapePart): Body {
  const [sx, sy, sz] = s.size, [px, py, pz] = s.position;
  if (s.primitive === "box") return cube(M, px - sx / 2, py - sy / 2, pz, px + sx / 2, py + sy / 2, pz + sz);
  if (s.primitive === "cylinder") return cyl(M, px, py, pz, pz + sz, radiusOf(s));
  if (s.primitive === "cone") return cyl(M, px, py, pz, pz + sz, radiusOf(s), 0);
  return M.sphere(1, SEG).scale([sx / 2, sy / 2, sz / 2]).translate([px, py, pz + sz / 2]);
}

/** 타원체의 안쪽 면: 겉면에서 수직으로 t만큼 들어간 면(벽 두께가 어디서나 t). 너무 납작하면 만들 수 없어 null */
function ellipsoidInset(M: K, s: ShapePart, t: number): Body | null {
  const a = s.size[0] / 2, b = s.size[1] / 2, c = s.size[2] / 2;
  if (Math.min(a, b, c) - t < 0.5 || t >= (Math.min(a, b, c) ** 2) / Math.max(a, b, c) - 0.5) return null;
  return M.sphere(1, SEG).warp((v: number[]) => {
    const [x, y, z] = v, nx = x / a, ny = y / b, nz = z / c, l = Math.hypot(nx, ny, nz) || 1;
    v[0] = a * x - (t * nx) / l; v[1] = b * y - (t * ny) / l; v[2] = c * z - (t * nz) / l;
  }).translate([s.position[0], s.position[1], s.position[2] + c]);
}

/** 사방이 막힌 속(벽 두께 t만큼 모든 면에서 들어간 모양). 그 도형이 너무 작으면 null */
function closedInner(M: K, s: ShapePart, t: number): Body | null {
  const [sx, sy, sz] = s.size, [px, py, pz] = s.position;
  if (s.primitive === "box") return sx > 2 * t + 0.5 && sy > 2 * t + 0.5 && sz > 2 * t + 0.5 ? cube(M, px - sx / 2 + t, py - sy / 2 + t, pz + t, px + sx / 2 - t, py + sy / 2 - t, pz + sz - t) : null;
  if (s.primitive === "cylinder") return radiusOf(s) > t + 0.25 && sz > 2 * t + 0.5 ? cyl(M, px, py, pz + t, pz + sz - t, radiusOf(s) - t) : null;
  if (s.primitive === "cone") {
    // 비스듬한 면을 수직으로 t만큼 들인 작은 원뿔
    const r = radiusOf(s), alpha = Math.atan2(r, sz);
    const rBase = ((sz - t) * r) / sz - t / Math.cos(alpha), hTop = sz - t / Math.sin(alpha);
    return rBase > 0.5 && hTop > t + 0.5 ? cyl(M, px, py, pz + t, pz + hTop, rBase, 0) : null;
  }
  return ellipsoidInset(M, s, t);
}

/** 삼각형 → 이진 STL */
function toStl(body: Body, header: string): { stl: Uint8Array; mesh: IndexedMesh; triangles: number } {
  const mesh = body.getMesh();
  const stride = mesh.numProp, v = mesh.vertProperties, tri = mesh.triVerts, count = tri.length / 3;
  const out = new Uint8Array(84 + count * 50), view = new DataView(out.buffer);
  new TextEncoder().encodeInto(header.slice(0, 79), out);
  view.setUint32(80, count, true);
  for (let i = 0; i < count; i++) {
    const p = [0, 1, 2].map((k) => { const at = tri[i * 3 + k] * stride; return [v[at], v[at + 1], v[at + 2]]; });
    const [ux, uy, uz] = [p[1][0] - p[0][0], p[1][1] - p[0][1], p[1][2] - p[0][2]], [wx, wy, wz] = [p[2][0] - p[0][0], p[2][1] - p[0][1], p[2][2] - p[0][2]];
    let nx = uy * wz - uz * wy, ny = uz * wx - ux * wz, nz = ux * wy - uy * wx; const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
    [nx, ny, nz, ...p.flat()].forEach((value, k) => view.setFloat32(84 + i * 50 + k * 4, value, true));
  }
  const positions: number[] = [];
  for (let i = 0; i < v.length / stride; i++) positions.push(v[i * stride], v[i * stride + 1], v[i * stride + 2]);
  return { stl: out, mesh: { positions, indices: Array.from(tri as ArrayLike<number>) }, triangles: count };
}

/** 바닥이 z=0에 닿고 가운데가 원점에 오게 옮긴다 */
function toBed(body: Body): Body {
  const b = body.boundingBox();
  return body.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]);
}

export type MeshFinding = { ruleId: string; severity: "info" | "warning" | "blocked"; message: string; evidence: string; fix?: string };
export type BuiltPiece = SolidFile & { triangles: number; sizeMm: [number, number, number]; volumeMm3: number; stl: Uint8Array; findings: MeshFinding[]; skipped: string[] };

/** 만든 덩어리 하나를 STL로 바꾸고 메시 검사(print-check)를 돌린다. 프린터 값은 프로젝트에 있는 것만 쓴다(없으면 그 검사는 건너뛰고 이유를 남긴다) */
function finish(file: SolidFile, body: Body, project: LocalProject): BuiltPiece {
  if (body.isEmpty()) throw new SolidError(`${file.label}: 남는 모양이 없어요. 벽 두께나 틀 벽 여유를 확인해 주세요.`);
  // 도형의 좌표는 앞이 +y라 그대로 내보내면 화면과 거울상이다. 높이는 그대로라 뽑는 방향은 바뀌지 않는다
  const placed = toBed(body.mirror([0, 1, 0]));
  const { stl, mesh, triangles } = toStl(placed, `dalgrak forge ${file.piece}`);
  const b = placed.boundingBox();
  const facts = printerFacts(project);
  const result = checkMesh({ process: { kind: "fdm", ...(facts.bed ? { bedMm: facts.bed } : {}), ...(facts.nozzleMm != null ? { nozzleMm: facts.nozzleMm } : {}), ...(facts.layerHeightMm != null ? { layerHeightMm: facts.layerHeightMm } : {}) }, parts: [{ id: file.piece, name: file.label, mesh }] }, { locale: "ko" });
  return {
    ...file, triangles, sizeMm: [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]].map((x) => Math.round(x * 100) / 100) as [number, number, number], volumeMm3: placed.volume(), stl,
    findings: result.findings.map((f) => ({ ruleId: f.ruleId, severity: f.severity, message: f.message, evidence: f.evidence, ...(f.fix ? { fix: f.fix } : {}) })),
    skipped: result.skipped.map((s) => s.why)
  };
}

/** 사람에게 그대로 보일 "만들지 못했어요" */
export class SolidError extends Error {}

const shapesOf = (region: HousingRegion, form: ProductForm) => region.shapeRefs.map((index) => ({ index, shape: form.shape[index] })).filter((x): x is { index: number; shape: ShapePart } => !!x.shape);

// ───────────── 두 쪽으로 갈라지는 주형 틀 ─────────────

export type MoldBuild = { kind: "mold"; spec: MoldSpec; pieces: BuiltPiece[]; castMm3: number; castMl: number; hollow: boolean; moldMm3: number };

/**
 * 주형 틀 세 조각: 왼쪽·오른쪽 틀(가운데에서 갈라진다)과 밑판(+ 속심).
 * 부을 때는 밑판을 바닥에 놓고 두 쪽을 세워 맞춘 뒤 위의 붓는 구멍으로 붓는다(부품은 뒤집힌 채 만들어진다. 바닥이 위).
 * 틀 안쪽 좌표는 완성품 형태의 좌표와 같다.
 */
function buildMold(M: K, region: HousingRegion, form: ProductForm, project: LocalProject, spec: MoldSpec, files: SolidFile[]): MoldBuild {
  const box = regionBox(region, form)!;
  const [x0, y0, z0] = box.min, [x1, y1, z1] = box.max;
  const m = spec.marginMm, t = spec.wallMm ?? 0, over = 1, plateT = m / 2;
  const shapes = shapesOf(region, form);
  const outer = union(shapes.map((s) => outerOf(M, s.shape)));
  const tan = Math.tan((spec.draftDeg * Math.PI) / 180);
  const coreParts: Body[] = [];
  for (const c of spec.cores) {
    const s = shapes.find((x) => x.index === c.index)!.shape;
    const [sx, sy, sz] = s.size, [px, py, pz] = s.position;
    if (c.kind === "open") {
      // 위가 열린 그릇의 속: 바닥 두께 t 위에서 부위 맨 위까지. 기울기를 주면 아래로 갈수록 좁아진다(벽은 아래로 갈수록 두꺼워진다)
      const shrink = (sz - t) * tan;
      if (s.primitive === "box") {
        const hx = sx / 2 - t, hy = sy / 2 - t;
        if (hx - shrink < 0.5 || hy - shrink < 0.5) throw new SolidError(`${s.name}: 빼기 기울기 ${spec.draftDeg}도를 주면 속심 아래쪽이 남지 않아요. 기울기를 줄이거나 도형을 넓혀 주세요.`);
        const pts: number[][] = [];
        for (const [a, b] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) { pts.push([px + a * (hx - shrink), py + b * (hy - shrink), pz + t]); pts.push([px + a * hx, py + b * hy, pz + sz]); }
        coreParts.push(M.hull(pts), cube(M, px - hx, py - hy, pz + sz - 0.01, px + hx, py + hy, z1 + over));
      } else {
        const r = radiusOf(s) - t;
        if (r - shrink < 0.5) throw new SolidError(`${s.name}: 빼기 기울기 ${spec.draftDeg}도를 주면 속심 아래쪽이 남지 않아요. 기울기를 줄이거나 도형을 넓혀 주세요.`);
        coreParts.push(cyl(M, px, py, pz + t, pz + sz, r - shrink, r), cyl(M, px, py, pz + sz - 0.01, z1 + over, r));
      }
    } else if (c.kind === "neck") {
      const inner = ellipsoidInset(M, s, t);
      if (!inner) throw new SolidError(`${s.name}: 벽 두께 ${t}mm로 속을 비울 수 없어요.`);
      coreParts.push(inner, cyl(M, px, py, pz + sz / 2, z1 + over, c.neckRadiusMm!));
    }
  }
  const core = coreParts.length ? union(coreParts) : null;
  // 부을 재료가 차는 자리: 겉모양에서 속심을 뺀 것
  const cast = core ? outer.subtract(core) : outer;
  let block = cube(M, x0 - m, y0 - m, z0 - m, x1 + m, y1 + m, z1).subtract(outer);
  if (core) block = block.subtract(core);
  let plate = cube(M, x0 - m, y0 - m, z1, x1 + m, y1 + m, z1 + plateT);
  // 붓는 구멍과 공기 구멍: 가장 아래 도형의 바닥으로(부을 때는 이쪽이 위다). 붓는 구멍은 갈라지는 면 위에 둔다
  const low = [...shapes].sort((p, q) => p.shape.position[2] - q.shape.position[2] || q.shape.size[0] * q.shape.size[1] - p.shape.size[0] * p.shape.size[1])[0].shape;
  const [lx, ly, lz] = low.position, pr = spec.pourMm / 2, vr = spec.ventMm / 2;
  block = block.subtract(cyl(M, lx, ly, z0 - m - 1, lz + (low.primitive === "sphere" ? Math.min(low.size[2] / 2, pr + 0.5) : 0.5), pr));
  if (low.primitive !== "sphere") {
    const q = Math.max(vr + 0.5, t / 2, 1.5);
    const spots: Array<[number, number]> = low.primitive === "box"
      ? [[1, 1], [1, -1], [-1, 1], [-1, -1]].map(([a, b]) => [lx + a * (low.size[0] / 2 - q), ly + b * (low.size[1] / 2 - q)])
      : [45, 135, 225, 315].map((deg) => [lx + Math.cos((deg * Math.PI) / 180) * (radiusOf(low) - q), ly + Math.sin((deg * Math.PI) / 180) * (radiusOf(low) - q)]);
    for (const [vx, vy] of spots) if (Math.hypot(vx - lx, vy - ly) > pr + vr + 1) block = block.subtract(cyl(M, vx, vy, z0 - m - 1, lz + 0.5, vr));
  }
  // 가운데(붓는 구멍을 지나는 면)에서 두 쪽으로 가른다
  const [pos, neg] = block.splitByPlane([1, 0, 0], lx);
  let a: Body = neg, b: Body = pos;
  const c = spec.pinClearanceMm;
  if (c != null && spec.pinMm >= 2) {
    const pd = spec.pinMm, r = pd / 2, blockH = z1 - (z0 - m);
    // 맞춤 핀 둘: 높이를 다르게 둬서 두 쪽을 거꾸로 맞출 수 없다
    for (const [py, pz] of [[y0 - m / 2, z0 - m + blockH / 4], [y1 + m / 2, z0 - m + (3 * blockH) / 4]] as Array<[number, number]>) {
      a = a.add(cylX(M, lx - pd, lx + pd, py, pz, r));
      b = b.subtract(cylX(M, lx - 0.01, lx + pd + 1, py, pz, r + c));
    }
    // 밑판의 맞춤 핀: 두 쪽 틀을 밑판 위에 끼워 세운다
    const cy = (y0 + y1) / 2;
    for (const [px, half] of [[x0 - m / 2, "a"], [x1 + m / 2, "b"]] as Array<[number, "a" | "b"]>) {
      plate = plate.add(cyl(M, px, cy, z1 - pd, z1 + over, r));
      const hole = cyl(M, px, cy, z1 - pd - 1, z1 + 0.01, r + c);
      if (half === "a") a = a.subtract(hole); else b = b.subtract(hole);
    }
  }
  const corePiece = core ? plate.add(core) : plate;
  for (const [name, body] of [["틀 왼쪽", a], ["틀 오른쪽", b], ["밑판", corePiece]] as Array<[string, Body]>) if (body.decompose().length !== 1) throw new SolidError(`${name}이 한 덩어리로 나오지 않았어요. 벽 두께, 틀 벽 여유, 도형 배치를 확인해 주세요.`);
  // 뽑는 방향: 두 쪽 틀은 갈라지는 면이 위로(핀이 위로 서고 속이 위로 열린다), 밑판은 판이 바닥으로
  const bodies: Record<string, Body> = { "mold-a": a.rotate([0, -90, 0]), "mold-b": b.rotate([0, 90, 0]), "mold-core": corePiece.rotate([180, 0, 0]) };
  const pieces = files.map((f) => finish(f, bodies[f.piece], project));
  const castMm3 = cast.volume();
  return { kind: "mold", spec, pieces, castMm3, castMl: Math.ceil((castMm3 / 1000) * CAST_SPARE), hollow: !!core, moldMm3: pieces.reduce((s, p) => s + p.volumeMm3, 0) };
}

// ───────────── 속이 빈 두 쪽 껍데기 ─────────────

export type ShellBuild = { kind: "shell"; spec: ShellSpec; pieces: BuiltPiece[]; shellMm3: number; cavityMm3: number; lip: boolean; solidShapes: string[]; openings: number };

function buildShell(M: K, region: HousingRegion, form: ProductForm, project: LocalProject, spec: ShellSpec, files: SolidFile[]): ShellBuild {
  const box = regionBox(region, form)!;
  const shapes = shapesOf(region, form);
  const t = spec.wallMm;
  const outer = union(shapes.map((s) => outerOf(M, s.shape)));
  const inners = (inset: number) => shapes.map((s) => closedInner(M, s.shape, inset));
  const first = inners(t);
  const solidShapes = shapes.filter((_, i) => !first[i]).map((s) => s.shape.name);
  const hollow = first.filter(Boolean);
  if (!hollow.length) throw new SolidError(`${region.name}: 벽 두께 ${t}mm로 속을 비울 수 있는 도형이 없어요. 벽을 얇게 하거나 도형을 키워 주세요.`);
  const inner = union(hollow);
  let shell = outer.subtract(inner);
  // 겉 기능(단추·화면·케이블)의 구멍: 그 면의 벽을 뚫는다
  const pad = 6;
  const cuts: Body[] = [];
  for (const f of form.features) {
    const [fx, fy, fz] = f.position, [w, h] = f.size, depth = t + 1;
    if (fx < box.min[0] - pad || fx > box.max[0] + pad || fy < box.min[1] - pad || fy > box.max[1] + pad || fz < box.min[2] - pad || fz > box.max[2] + pad) continue;
    if (f.facing === "front" || f.facing === "back") cuts.push(cube(M, fx - w / 2, fy - depth, fz - h / 2, fx + w / 2, fy + depth, fz + h / 2));
    else if (f.facing === "left" || f.facing === "right") cuts.push(cube(M, fx - depth, fy - w / 2, fz - h / 2, fx + depth, fy + w / 2, fz + h / 2));
    else cuts.push(cube(M, fx - w / 2, fy - h / 2, fz - depth, fx + w / 2, fy + h / 2, fz + depth));
  }
  const k = AXIS_INDEX[spec.axis];
  const normal = [0, 0, 0]; normal[k] = 1;
  const [pos, neg] = shell.splitByPlane(normal, spec.atMm);
  let a: Body = neg, b: Body = pos, lip = false;
  const c = spec.clearanceMm;
  if (c != null) {
    // 맞춤 턱: 아래쪽 껍데기 안벽에서 올라와 위쪽 껍데기 안으로 들어가는 얇은 띠. 턱 두께는 벽 두께, 높이는 벽 두께의 두 배
    const mid = inners(t + c), deep = inners(t + c + t);
    if (shapes.every((_, i) => !first[i] || (mid[i] && deep[i]))) {
      const band = (from: number, to: number) => { const lo = [box.min[0] - 1, box.min[1] - 1, box.min[2] - 1], hi = [box.max[0] + 1, box.max[1] + 1, box.max[2] + 1]; lo[k] = from; hi[k] = to; return cube(M, lo[0], lo[1], lo[2], hi[0], hi[1], hi[2]); };
      const hole = union(deep.filter(Boolean));
      const lower = inner.subtract(hole).intersect(band(spec.atMm - 2 * t, spec.atMm + 0.01));
      const upper = union(mid.filter(Boolean)).subtract(hole).intersect(band(spec.atMm, spec.atMm + 2 * t));
      a = a.add(lower).add(upper); lip = true;
    }
  }
  if (cuts.length) { const all = union(cuts); a = a.subtract(all); b = b.subtract(all); shell = shell.subtract(all); }
  for (const [name, body] of [[files[0].label, a], [files[1].label, b]] as Array<[string, Body]>) {
    if (body.isEmpty()) throw new SolidError(`${name}: 가르는 자리(${spec.atMm}mm)가 모양 밖이에요. split.atMm을 고쳐 주세요.`);
  }
  // 뽑는 방향: 턱이 있는 쪽은 가른 면이 위로, 다른 쪽은 가른 면이 바닥으로
  const up: Record<string, number[]> = { x: [0, -90, 0], y: [90, 0, 0], z: [0, 0, 0] }, down: Record<string, number[]> = { x: [0, 90, 0], y: [-90, 0, 0], z: [180, 0, 0] };
  const pieces = [finish(files[0], a.rotate(up[spec.axis]), project), finish(files[1], b.rotate(down[spec.axis]), project)];
  return { kind: "shell", spec, pieces, shellMm3: shell.volume(), cavityMm3: inner.volume(), lip, solidShapes, openings: cuts.length };
}

// ───────────── 조립하는 몸체: 두 쪽 · 나사 구멍 · 서보와 선이 지나는 구멍 ─────────────

export type BodyBuild = { kind: "body"; pieces: BuiltPiece[]; missing: string[]; openings: number };

const solidOf = (M: K, s: Solid): Body => {
  if (s.kind === "box") return cube(M, ...s.box.min, ...s.box.max);
  const [x, y, z] = s.at, rod = M.cylinder(s.to - s.from, s.r, s.r, 48);
  return s.axis === 2 ? rod.translate([x, y, s.from]) : s.axis === 0 ? rod.rotate([0, 90, 0]).translate([s.from, y, z]) : rod.rotate([-90, 0, 0]).translate([x, s.from, z]);
};

/** 무엇을 어디에 낼지는 lib/housing-body.ts가 정한다. 여기서는 그대로 깎는다 */
function buildBody(M: K, region: HousingRegion, form: ProductForm, project: LocalProject, plan: BodyRegion): BodyBuild {
  const t = plan.wall, all = (list: Solid[]) => list.map((s) => solidOf(M, s)), minus = (a: Body, list: Body[]) => (list.length ? a.subtract(union(list)) : a), plus = (a: Body, list: Body[]) => (list.length ? a.add(union(list)) : a);
  const windows = form.features.map((f): Solid => { const [x, y, z] = f.position, [w, h] = f.size, d = t + 1; return { kind: "box", box: ["front", "back"].includes(f.facing) ? { min: [x - w / 2, y - d, z - h / 2], max: [x + w / 2, y + d, z + h / 2] } : ["left", "right"].includes(f.facing) ? { min: [x - d, y - w / 2, z - h / 2], max: [x + d, y + w / 2, z + h / 2] } : { min: [x - w / 2, y - h / 2, z - d], max: [x + w / 2, y + h / 2, z + d] } }; });
  const bodies: Body[] = [];
  if (plan.kind === "blocks") for (const p of plan.pieces) {
    const own = (list: Solid[]) => list.filter((s) => !s.shapes || s.shapes.some((i) => p.shapes.includes(i))), trim = (s: Solid) => s.kind === "box";
    // 날개 자리까지 깎은 다음 날개를 받는 턱을 붙이고, 홈과 구멍을 낸다
    const solid = union(p.shapes.map((i) => outerOf(M, form.shape[i])));
    bodies.push(minus(plus(minus(solid, all(own(plan.cut).filter(trim))), all(own(plan.add))), all(own(plan.cut))));
  } else {
    const outer = union(region.shapeRefs.filter((i) => form.shape[i]).map((i) => outerOf(M, form.shape[i])));
    const room = (inset: number) => union(plan.hollow.map((i) => { const s = form.shape[i], [sx, sy, sz] = s.size, [x, y, z] = s.position; return cube(M, x - sx / 2 + inset, y - sy / 2 + inset, z + inset, x + sx / 2 - inset, y + sy / 2 - inset, plan.kind === "tray" ? z + sz + 1 : z + sz - inset); }));
    const cuts = all([...plan.cut, ...windows]), shell = minus(plus(outer.subtract(room(t)), all(plan.add)), cuts);
    if (!plan.seam) bodies.push(shell);
    else {
      const { axis: k, at, halves } = plan.seam, face = plan.pieces[1], up = halves[1] === "front" ? plan.front : 1, normal = [0, 0, 0]; normal[k] = up; void face;
      const [front, back] = shell.splitByPlane(normal, at * up), c = plan.clearanceMm, box = regionBox(region, form)!;
      const band = (from: number, to: number) => { const lo = box.min.map((x) => x - 1) as [number, number, number], hi = box.max.map((x) => x + 1) as [number, number, number]; lo[k] = Math.min(from, to); hi[k] = Math.max(from, to); return cube(M, ...lo, ...hi); };
      const j = plan.joint ?? { back: [], face: [], cut: [] }, clear = [...plan.keep.map((b) => cube(M, ...b.min, ...b.max)), ...all(j.face.map((s) => (s.kind === "rod" ? { ...s, r: s.r + c, from: s.from - 1, to: s.to + 1 } : s)))];
      const deep = room(t * 2 + c), lip = minus(room(t - 0.01).subtract(deep).intersect(band(at - up * 2 * t, at + up * 0.01)).add(room(t + c).subtract(deep).intersect(band(at, at + up * 2 * t))), [...clear, ...cuts]);
      bodies.push(minus(plus(back.add(lip), all(j.back)), all(j.cut)), minus(plus(front, all(j.face)), all(j.cut)));
      if (k === 2 || k === 1) for (const i of [0, 1]) { const open = i ? -up : up; bodies[i] = k === 1 ? bodies[i].rotate([open > 0 ? 90 : -90, 0, 0]) : i ? bodies[i].rotate([180, 0, 0]) : bodies[i]; }
    }
  }
  bodies.forEach((b, i) => { if (b.isEmpty() || b.decompose().filter((x: Body) => x.volume() > 1).length !== 1) throw new SolidError(`${region.name} ${plan.pieces[i].label}: 한 덩어리로 나오지 않았어요. 벽 두께와 부품 자리를 확인해 주세요.`); });
  return { kind: "body", pieces: plan.pieces.map((f, i) => finish(f, bodies[i], project)), missing: plan.missing, openings: plan.cut.length };
}

export type RegionBuild = MoldBuild | ShellBuild | BodyBuild;

/** 부위 하나의 입체 파일을 만든다. 만들 것이 없으면 null, 값이 모자라 만들 수 없으면 SolidError */
export async function buildRegion(project: LocalProject, regionId: string): Promise<RegionBuild | null> {
  const form = project.productForm, region = project.housing?.regions.find((r) => r.id === regionId);
  if (!form || !region) return null;
  const body = bodyShape(project)?.regions.get(region.id);
  if (body) {
    const { Manifold: M } = await loadKernel();
    try { return buildBody(M, region, form, project, body); }
    catch (error) { if (error instanceof SolidError) throw error; throw new SolidError(`${region.name}: 도형을 깎다가 실패했어요. 도형의 크기와 벽 두께를 확인해 주세요.`); }
  }
  const tol = printerFacts(project).printToleranceMm ?? null;
  const plan = solidFiles(region, form, tol);
  if (plan.blocked) throw new SolidError(plan.blocked);
  if (!plan.files.length) return null;
  const { Manifold: M } = await loadKernel();
  try {
    return isCast(region.method) ? buildMold(M, region, form, project, moldSpec(region, form, tol), plan.files) : buildShell(M, region, form, project, shellSpec(region, form, tol), plan.files);
  } catch (error) {
    if (error instanceof SolidError) throw error;
    throw new SolidError(`${region.name}: 도형을 깎다가 실패했어요. 도형의 크기와 벽 두께를 확인해 주세요.`);
  }
}

// ───────────── 화면과 AI가 읽는 요약 ─────────────

export type PieceSummary = { id: string; piece: SolidFile["piece"]; label: string; sizeMm: [number, number, number]; volumeMm3: number; triangles: number; findings: MeshFinding[]; skipped: string[] };
export type RegionMakeSummary = {
  regionId: string; name: string; kind: "mold" | "shell";
  /** 사람이 정해야 하는 값 (묻는 자리) */
  questions: string[]; notes: string[];
  /** 만들지 못한 이유. 있으면 pieces는 비어 있다 */
  blocked: string | null;
  pieces: PieceSummary[];
  /** 주형: 부을 재료의 부피(서버가 잰 값)와 여유 10%를 더한 ml, 속 빈 모양으로 쟀는지 */
  cast?: { mm3: number; ml: number; hollow: boolean; moldMm3: number; draftDeg: number; marginMm: number; pourMm: number; ventMm: number; pinMm: number | null };
  /** 껍데기: 벽 부피, 빈 속 부피, 가른 자리, 턱이 있는지 */
  shell?: { shellMm3: number; cavityMm3: number; axis: string; atMm: number; wallMm: number; lip: boolean; openings: number; solidShapes: string[] };
};

const BODY_NOTES = ["나사 구멍은 M2 태핑 나사 기준이에요. 물리는 구멍은 1.7mm, 지나가는 구멍은 2.4mm예요.", "파일은 뽑는 방향으로 놓여 있어요. 벽 밖으로 나온 기둥과 턱의 아래에는 서포트가 필요할 수 있어요."];
/** 프로젝트의 주형 틀·속 빈 껍데기를 모두 만들어 보고 크기·부피·메시 검사 결과를 모은다. 파일 내용은 넣지 않는다 */
export async function housingMakeSummary(project: LocalProject): Promise<RegionMakeSummary[]> {
  const form = project.productForm, plan = project.housing;
  if (!form || !plan) return [];
  const tol = printerFacts(project).printToleranceMm ?? null;
  const out: RegionMakeSummary[] = [];
  for (const region of plan.regions) {
    const cast = isCast(region.method);
    const files = solidFiles(region, form, tol), body = bodyShape(project)?.regions.get(region.id);
    if (!cast && !files.files.length && !body) continue;
    if (!cast && (project.uploads ?? []).some((u) => u.regionId === region.id)) continue;
    const base = { regionId: region.id, name: region.name, kind: cast ? "mold" as const : "shell" as const, questions: body ? [] : files.questions, notes: body ? [...body.missing.map((m) => `${m}.`), ...BODY_NOTES] : files.notes };
    try {
      const built = await buildRegion(project, region.id);
      if (!built) continue;
      const pieces = built.pieces.map(({ stl: _stl, suffix: _suffix, ...p }) => ({ ...p, id: `housing:${region.id}:${p.piece}`, volumeMm3: Math.round(p.volumeMm3) }));
      if (built.kind === "mold") out.push({ ...base, blocked: null, pieces, cast: { mm3: Math.round(built.castMm3), ml: built.castMl, hollow: built.hollow, moldMm3: Math.round(built.moldMm3), draftDeg: built.spec.draftDeg, marginMm: built.spec.marginMm, pourMm: built.spec.pourMm, ventMm: built.spec.ventMm, pinMm: built.spec.pinClearanceMm != null ? built.spec.pinMm : null } });
      else if (built.kind === "body") out.push({ ...base, blocked: null, pieces });
      else out.push({ ...base, notes: [...base.notes, ...(built.lip ? [`맞춤 턱은 ${built.pieces[0].label}에 붙어 있어요.`] : built.spec.clearanceMm != null ? ["도형이 작아서 맞춤 턱을 넣지 못했어요. 테이프나 접착제로 맞춰 붙여야 해요."] : [])], blocked: null, pieces, shell: { shellMm3: Math.round(built.shellMm3), cavityMm3: Math.round(built.cavityMm3), axis: built.spec.axis, atMm: built.spec.atMm, wallMm: built.spec.wallMm, lip: built.lip, openings: built.openings, solidShapes: built.solidShapes } });
    } catch (error) {
      out.push({ ...base, blocked: error instanceof SolidError ? error.message : "이 부위는 파일로 만들지 못했어요.", pieces: [] });
    }
  }
  return out;
}

// ───────────── 올린 껍데기 안에 넣는 부품 받침대 ─────────────

export type TraySpec = { clearanceMm: number; screw: { name: string; mm: number } | null; questions: string[] };
/** 받침대 판·벽 두께 mm: 하우징 벽 권장 값 (print-check FDM_ENCLOSURE_WALL_MM) */
const TRAY_WALL_MM = 2;
/** 부품 자리를 두르는 낮은 턱의 두께 mm: 프린트 벽 하한 (checkHousing의 1.2mm) */
const TRAY_RIM_MM = 1.2;
const SCREW_MM: Record<string, number> = { M2: 2, "M2.5": 2.5, M3: 3, M4: 4 };

/** 받침대를 어떤 값으로 만들지. 끼움 여유가 없으면 만들지 않는다(SolidError) */
export function traySpec(project: LocalProject, regionId?: string): TraySpec {
  const region = project.housing?.regions.find((r) => r.id === regionId);
  const clearance = region?.toleranceMm ?? printerFacts(project).printToleranceMm ?? null;
  if (clearance == null) throw new SolidError("부품 자리의 끼움 여유를 몰라서 받침대를 만들지 못했어요. 이 파일을 이은 하우징 부위의 끼움 공차(toleranceMm)나 프린터 오차(printer.printToleranceMm)를 정해 주세요.");
  const detail = (region?.join ?? []).filter((j) => j.method === "screw").map((j) => j.detail).join(" ");
  const found = /M\s?(2\.5|2|3|4)(?![\d.])/i.exec(detail);
  const screw = found ? { name: `M${found[1]}`, mm: SCREW_MM[`M${found[1]}`] } : null;
  return { clearanceMm: clearance, screw, questions: screw ? [] : ["나사 기둥은 넣지 않았어요. 나사로 고정하려면 이은 하우징 부위의 결합(join)을 나사(screw)로 적고 규격(M2·M2.5·M3·M4)을 설명에 넣어 주세요."] };
}

export type TrayBuild = { spec: TraySpec; piece: BuiltPiece; pockets: string[]; skipped: string[] };

/**
 * 안 부품을 제자리에 앉히는 받침대: 바닥 판 + 부품마다 낮은 턱(자리) + (나사 규격이 있으면) 네 귀퉁이 나사 기둥.
 * 올린 껍데기의 속 모양은 달그락이 모르므로, 껍데기 안 어디에 어떻게 붙일지는 사람이 정한다.
 */
export async function buildTray(project: LocalProject, regionId?: string): Promise<TrayBuild> {
  const parts = project.productForm?.internals ?? [];
  if (!parts.length) throw new SolidError("안에 들어갈 부품 배치가 아직 없어서 받침대를 만들지 못했어요. 완성품 형태(set_product_form)에 안 부품을 넣어 주세요.");
  const spec = traySpec(project, regionId);
  const { Manifold: M } = await loadKernel();
  const c = spec.clearanceMm, w = TRAY_WALL_MM, rim = TRAY_RIM_MM;
  const floorZ = Math.min(...parts.map((p) => p.position[2]));
  // 맨 아래에 놓인 부품만 자리를 만든다. 다른 부품 위에 얹힌 부품은 받침대에 닿지 않는다
  const seated = parts.filter((p) => p.position[2] <= floorZ + 0.5), stacked = parts.filter((p) => p.position[2] > floorZ + 0.5);
  const rect = (p: ProductInternal, grow: number) => { const [sx, sy] = footprint(p); return [p.position[0] - sx / 2 - grow, p.position[1] - sy / 2 - grow, p.position[0] + sx / 2 + grow, p.position[1] + sy / 2 + grow]; };
  const outerRects = seated.map((p) => rect(p, c + rim));
  let bx0 = Math.min(...outerRects.map((r) => r[0])), by0 = Math.min(...outerRects.map((r) => r[1])), bx1 = Math.max(...outerRects.map((r) => r[2])), by1 = Math.max(...outerRects.map((r) => r[3]));
  let body: Body;
  const rims = union(seated.map((p) => { const r = rect(p, c + rim); return cube(M, r[0], r[1], w - 0.01, r[2], r[3], w + Math.min(p.size[2], 2 * w)); }));
  const pockets = union(seated.map((p) => { const r = rect(p, c); return cube(M, r[0], r[1], w, r[2], r[3], w + p.size[2] + 5); }));
  if (spec.screw) {
    // 나사 기둥: 구멍은 나사 지름에서 0.25mm를 뺀 값(나사가 물리게), 구멍 둘레 벽은 구멍 지름만큼 (print-check의 셀프 태핑 규칙과 같은 값)
    const pilot = spec.screw.mm - 0.25, od = 3 * pilot, height = 2 * spec.screw.mm + 1;
    bx0 -= od; bx1 += od;
    body = cube(M, bx0, by0, 0, bx1, by1, w).add(rims).subtract(pockets);
    for (const [px, py] of [[bx0 + od / 2, by0 + od / 2], [bx1 - od / 2, by0 + od / 2], [bx0 + od / 2, by1 - od / 2], [bx1 - od / 2, by1 - od / 2]]) body = body.add(cyl(M, px, py, w - 0.01, w + height, od / 2)).subtract(cyl(M, px, py, w, w + height + 1, pilot / 2));
  } else body = cube(M, bx0, by0, 0, bx1, by1, w).add(rims).subtract(pockets);
  const piece = finish({ piece: "shell-a", label: "부품 받침대", suffix: "부품받침대" }, body, project);
  return { spec, piece, pockets: seated.map((p) => `${p.ref} ${p.label}`), skipped: stacked.map((p) => `${p.ref} ${p.label}`) };
}
