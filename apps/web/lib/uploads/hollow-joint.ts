import type { IndexedMesh, ProcessSpec } from "@dalgeurak/print-check";
import { loadKernel } from "../mockup-stl";
import { AXIS_K, checkPiece, fromManifold, HALF_LABEL, HollowError, toManifold, type SplitAxis } from "./hollow-make";
import { mm2 as mm, type HollowJoint, type HollowPiece } from "./types";

// 속을 비워 두 쪽으로 가른 조각에 맞춤 턱과 맞춤 핀을 넣는다(서버 전용).
// 모든 계산은 가르는 방향을 높이(z)로 돌려 놓고 한다. 아래쪽 조각(a)에 턱과 핀이 서고, 위쪽 조각(b)에 홈과 구멍이 파인다.
//   턱: 가른 면의 벽 단면에서, 겉 윤곽에서 (바깥 벽 + 끼움 여유)만큼 들어간 안쪽 부분을 곧게 세운 띠.
//       위쪽 조각에는 그 띠를 끼움 여유만큼 키운 홈을 판다. 곧게 서 있어서 위아래로 곧게 끼우고 뺄 수 있다.
//       턱이 서는 높이 안에서 겉면이 안으로 기울면 그만큼 턱이 좁아지고, 너무 좁아진 구간은 끊는다.
//   핀: 지름 d인 원기둥과, 끼움 여유만큼 큰 구멍. 구멍 둘레에 덧살(보스)을 붙여 벽이 얇아도 둘 수 있다.
//       두 핀의 가운데를 단면의 가운데에서 비켜 놓아, 위쪽 조각을 반 바퀴 돌려서는 끼워지지 않게 한다.
// 만든 뒤에는 조각을 다시 읽어 닫힘·부피를 재고, 홈과 구멍 둘레에 벽이 남는지, 맞댔을 때 겹치는 곳이 없는지,
// 곧게 들어 올려지는지, 옆으로는 걸리는지, 돌려 끼우면 걸리는지를 도형 엔진의 교집합 부피로 확인한다.
// 하나라도 틀리면 그 조합을 버리고 더 단순한 조합(턱만 → 핀만)으로 내려간다. 다 안 되면 HollowError를 던지고, 부르는 쪽이 평평한 조각을 낸다.

/** 기본값과 그 값이 온 곳. 끼움 여유는 여기에 없다(부위의 toleranceMm, 프린터 오차, 사람이 적은 값에서만 온다) */
export const JOINT_RULES = {
  /** 턱 높이 = 벽 두께 × 2. 기본 도형 껍데기의 맞춤 턱과 같다 (lib/housing-solid.ts buildShell: "높이는 벽 두께의 두 배") */
  lipHeightWalls: 2,
  /** 벽이 기울어 있으면 높은 턱은 좁아진다. 턱의 평균 폭이 제 폭의 lipRetryCover보다 좁거나, 선 길이가 낮은 턱(벽 두께 × 1)의 lipRetryCover보다 짧으면 낮은 턱을 쓴다 (달그락이 정한 값) */
  lipLowWalls: 1, lipRetryCover: 0.8,
  /** 핀 지름 mm 후보. 5mm는 주형 틀의 맞춤 핀(lib/housing-make.ts MOLD_PIN_MM)과 같고, "5mm보다 가는 핀은 약하다"(print-check FDM_PIN_WARN_MM)의 경계다. 자리가 없으면 줄여 보고, 줄였다고 적는다 */
  pinMm: [5, 4, 3], pinWeakMm: 5,
  /** 핀 높이 = 핀 지름, 구멍은 핀보다 1mm 깊게. 주형 틀의 맞춤 핀과 같다 (lib/housing-solid.ts buildMold) */
  holeExtraMm: 1,
  /** 구멍 둘레 덧살의 벽 = 껍데기 벽 두께, 다만 하우징 벽 권장 값 2mm까지 (print-check FDM_ENCLOSURE_WALL_MM) */
  bossWallMaxMm: 2,
  /** FDM에서 한 줄로 뽑히는 가장 얇은 벽 = 노즐 × 1.125, 두 줄 = 노즐 × 2.25 (print-check FDM_WALL_BLOCK_LINES · FDM_WALL_WARN_LINES) */
  fdmOneLine: 1.125, fdmTwoLines: 2.25,
  /** 레진의 가장 얇은 벽 mm (print-check RESIN_WALL_SUPPORTED_MM) */
  resinWallMm: 0.2,
  /** 홈과 구멍 둘레에 남아야 하는 벽: 계획한 값의 85%. 속 비우기의 벽 두께 검증과 같은 비율이다 (hollow-make.ts) */
  keepRatio: 0.85,
  /** 덧살 아랫면의 기울기 45도: 받침 없이 뽑히는 기울기의 경계 (print-check FDM_OVERHANG_DEG) */
  bossSlopeDeg: 45
};

type V2 = [number, number];
type V3 = [number, number, number];
/* eslint-disable @typescript-eslint/no-explicit-any */
type Body = any;
type Sect = any;

export type JointBoss = { centerMm: V3; radiusMm: number; halfMm: number };
export type JointInput = {
  /** 올린 겉면 (닫힌 덩어리 하나) 과 속 빈 한 덩어리. 좌표는 파일 그대로 */
  solid: IndexedMesh; whole: IndexedMesh;
  axis: SplitAxis; atMm: number;
  wallMm: number; clearanceMm: number;
  /** 평평하게 가른 두 조각의 부피 [a, b] mm³ */
  flatMm3: [number, number];
  process?: Partial<ProcessSpec>; name: string;
  /** 덧살이 안 부품 자리를 막지 않는지 (막으면 false) */
  bossesFit?: (bosses: JointBoss[]) => boolean;
  tick?: () => Promise<void>;
  /** 시험용: 턱만(lip), 핀만(pins) 만들어 본다. breakVerify는 홈과 구멍을 파지 않아 검증(맞대면 겹침)에서 떨어지게 한다 */
  only?: "lip" | "pins"; breakVerify?: boolean;
};
export type JointResult = { halves: [Uint8Array, Uint8Array]; pieces: [HollowPiece, HollowPiece]; joint: Pick<HollowJoint, "lip" | "pins" | "checks" | "fellBack"> };

const SEG = 48;

// ───────────── 평면 도형 (단면) ─────────────

type Poly = { pts: Float64Array; n: number; x0: number; y0: number; x1: number; y1: number };
function polysOf(cs: Sect): Poly[] {
  return (cs.toPolygons() as Array<Array<[number, number]>>).filter((p) => p.length >= 3).map((p) => {
    const pts = new Float64Array(p.length * 2);
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    p.forEach(([x, y], i) => { pts[i * 2] = x; pts[i * 2 + 1] = y; if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; });
    return { pts, n: p.length, x0, y0, x1, y1 };
  });
}
/** 점이 도형 안인지 (윤곽을 지난 횟수의 홀짝) */
function inside(polys: Poly[], x: number, y: number): boolean {
  let odd = false;
  for (const p of polys) {
    if (x < p.x0 || x > p.x1 || y < p.y0 || y > p.y1) continue;
    for (let i = 0, j = p.n - 1; i < p.n; j = i++) {
      const xi = p.pts[i * 2], yi = p.pts[i * 2 + 1], xj = p.pts[j * 2], yj = p.pts[j * 2 + 1];
      if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) odd = !odd;
    }
  }
  return odd;
}
/** 점에서 윤곽까지의 거리 (limit보다 멀면 limit) */
function edgeDist(polys: Poly[], x: number, y: number, limit: number): number {
  let best = limit * limit;
  for (const p of polys) {
    if (x < p.x0 - limit || x > p.x1 + limit || y < p.y0 - limit || y > p.y1 + limit) continue;
    for (let i = 0, j = p.n - 1; i < p.n; j = i++) {
      const ax = p.pts[j * 2], ay = p.pts[j * 2 + 1], bx = p.pts[i * 2] - ax, by = p.pts[i * 2 + 1] - ay;
      const len2 = bx * bx + by * by;
      let t = len2 ? ((x - ax) * bx + (y - ay) * by) / len2 : 0;
      t = t < 0 ? 0 : t > 1 ? 1 : t;
      const dx = x - ax - t * bx, dy = y - ay - t * by, d = dx * dx + dy * dy;
      if (d < best) best = d;
    }
  }
  return Math.sqrt(best);
}
/** 윤곽을 따라 step마다 점과 왼쪽(도형 안쪽) 방향을 낸다 */
function walk(p: Poly, step: number, each: (x: number, y: number, nx: number, ny: number) => void): number {
  let length = 0, carry = step / 2;
  for (let i = 0, j = p.n - 1; i < p.n; j = i++) {
    const ax = p.pts[j * 2], ay = p.pts[j * 2 + 1], dx = p.pts[i * 2] - ax, dy = p.pts[i * 2 + 1] - ay, len = Math.hypot(dx, dy);
    if (!len) continue;
    for (; carry < len; carry += step) each(ax + (dx * carry) / len, ay + (dy * carry) / len, -dy / len, dx / len);
    carry -= len; length += len;
  }
  return length;
}
const perimeter = (p: Poly) => { let s = 0; for (let i = 0, j = p.n - 1; i < p.n; j = i++) s += Math.hypot(p.pts[i * 2] - p.pts[j * 2], p.pts[i * 2 + 1] - p.pts[j * 2 + 1]); return s; };
/** 넓이로 잰 가운데 */
function centroid(polys: Poly[]): V2 {
  let a = 0, cx = 0, cy = 0;
  for (const p of polys) for (let i = 0, j = p.n - 1; i < p.n; j = i++) {
    const cross = p.pts[j * 2] * p.pts[i * 2 + 1] - p.pts[i * 2] * p.pts[j * 2 + 1];
    a += cross; cx += (p.pts[j * 2] + p.pts[i * 2]) * cross; cy += (p.pts[j * 2 + 1] + p.pts[i * 2 + 1]) * cross;
  }
  return a ? [cx / (3 * a), cy / (3 * a)] : [0, 0];
}

// ───────────── 맞춤 턱과 핀 ─────────────

type Pin = { p: V2; n: V2 | null; q: V2 };
type PinPlan = { d: number; rp: number; rb: number; bw: number; hp: number; hb: number; pins: Pin[]; asymMm: number };
type Gap = { why: "thin" | "pin"; lengthMm: number; at: V2 };
/** cover: 핀 자리를 빼고 턱이 선 비율, meanMm: 선 턱의 평균 폭 */
type LipPlan = { T: Sect; h: number; seamMm: number; coveredMm: number; gaps: Gap[]; cover: number; meanMm: number };

export async function addJoint(input: JointInput): Promise<JointResult> {
  const { Manifold: M, CrossSection: CS } = await loadKernel();
  const k = AXIS_K[input.axis], at = input.atMm, w = input.wallMm, c = input.clearanceMm;
  const tick = input.tick ?? (async () => {});
  const trash: Array<{ delete?: () => void }> = [];
  const keep = <T,>(o: T): T => { trash.push(o as { delete?: () => void }); return o; };
  /** 가르는 방향이 높이가 되게 좌표를 돌린다 (x → [y, z, x], y → [z, x, y]) */
  const turned = (m: IndexedMesh): IndexedMesh => {
    if (k === 2) return m;
    const out = new Array<number>(m.positions.length);
    for (let i = 0; i < m.positions.length; i += 3) { out[i] = m.positions[i + ((k + 1) % 3)]; out[i + 1] = m.positions[i + ((k + 2) % 3)]; out[i + 2] = m.positions[i + k]; }
    return { positions: out, indices: m.indices };
  };
  const back = (x: number, y: number, z: number): V3 => { const out: V3 = [0, 0, 0]; out[(k + 1) % 3] = x; out[(k + 2) % 3] = y; out[k] = z; return out; };
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const kind = input.process?.kind ?? "fdm", nozzle = input.process?.nozzleMm ?? null;
  /** 뽑히는 가장 얇은 벽 (모르면 null) */
  const oneLine = kind === "resin" ? JOINT_RULES.resinWallMm : nozzle != null ? nozzle * JOINT_RULES.fdmOneLine : null;
  const twoLines = kind === "resin" ? JOINT_RULES.resinWallMm : nozzle != null ? nozzle * JOINT_RULES.fdmTwoLines : null;

  try {
    const solid = keep(await toManifold(turned(input.solid)));
    const W = keep(await toManifold(turned(input.whole)));
    const cut = W.splitByPlane([0, 0, 1], at);
    const B0 = keep(cut[0]), A0 = keep(cut[1]);
    const sAt = keep(W.slice(at)), outAt = keep(solid.slice(at)), cavAt = keep(outAt.subtract(sAt));
    const outPolys = polysOf(outAt), center = centroid(outPolys);
    const round = (cs: Sect, delta: number): Sect => keep(cs.offset(delta, "Round", 2, SEG));
    /** 높이 여러 곳의 단면이 모두 겹치는 곳 */
    const through = (body: Body, base: Sect, heights: number[]): Sect => heights.reduce((acc, z) => keep(acc.intersect(keep(body.slice(z)))), base);
    await tick();

    // 턱: 바깥에 남기는 벽 f와 턱의 폭을 똑같이 나눈다 (벽 = f + 끼움 여유 + 턱)
    const f = (w - c) / 2;
    const minTw = Math.max(f / 2, oneLine ?? 0), flush = Math.min(0.05, c / 2);
    /** 겉 윤곽의 점에서 이 거리 안에 턱이 있으면 그 자리에는 턱이 선 것으로 본다 (모서리에서는 대각선으로, 기운 벽에서는 좁아진 만큼 멀다) */
    const reach = Math.max((f + c) * Math.SQRT2, w - minTw) + 0.15;
    const lipWhy = f <= 0 ? `끼움 여유 ${mm(c)}mm가 벽 ${mm(w)}mm보다 커서 턱을 넣지 못했어요.`
      : oneLine != null && f < oneLine ? `벽 ${mm(w)}mm에서 끼움 여유 ${mm(c)}mm를 빼고 반으로 나누면 턱과 바깥 벽이 ${mm(f)}mm예요. ${kind === "resin" ? "레진으로" : `노즐 ${mm(nozzle!)}mm로`} 뽑히는 가장 얇은 벽(${mm(oneLine)}mm)보다 얇아서 턱을 넣지 못했어요. 벽을 ${mm(Math.ceil((2 * oneLine + c) * 10) / 10)}mm 이상으로 하면 넣을 수 있어요.` : "";

    const planLip = (h: number, keepout: Sect | null, pins: PinPlan | null): LipPlan | null => {
      const safe = through(solid, outAt, [1, 2, 3].map((j) => at + (j * (h + c)) / 3));
      // 턱의 안쪽 면이 안벽과 한 면으로 겹치지 않게 아주 조금(flush) 들여 놓는다. 거의 겹친 두 면은 닫힌 덩어리로 합쳐지지 않을 수 있다
      let T = keep(round(sAt, -flush).intersect(round(safe, -(f + c))));
      if (keepout) T = keep(T.subtract(keepout));
      // 너무 좁은 곳은 끊는다: minTw보다 좁은 띠는 줄였다 키우면 사라진다
      T = keep(keep(round(round(T, -minTw / 2), minTw / 2).intersect(T)).simplify(0.002));
      if (T.isEmpty() || T.area() < minTw * minTw) return null;
      const tPolys = polysOf(T);
      // 가른 둘레(겉 윤곽)를 따라가며 그 안쪽에 턱이 있는지 본다
      const total = outPolys.reduce((s, p) => s + perimeter(p), 0);
      const step = Math.max(0.5, total / 6000);
      const gaps: Gap[] = [];
      let covered = 0, seam = 0;
      for (const poly of outPolys) {
        const marks: Array<{ x: number; y: number; ok: boolean; pin: boolean }> = [];
        seam += walk(poly, step, (x, y) => {
          const ok = edgeDist(tPolys, x, y, reach + 1) <= reach;
          const pin = !ok && !!pins && pins.pins.some((pn) => Math.hypot(pn.p[0] - x, pn.p[1] - y) < pins.rb + c + reach + Math.hypot(pn.p[0] - pn.q[0], pn.p[1] - pn.q[1]));
          marks.push({ x, y, ok, pin });
        });
        if (!marks.length) { gaps.push({ why: "thin", lengthMm: perimeter(poly), at: [poly.pts[0], poly.pts[1]] }); continue; }
        covered += marks.filter((m) => m.ok).length * step;
        if (marks.every((m) => !m.ok)) { gaps.push({ why: marks.every((m) => m.pin) ? "pin" : "thin", lengthMm: marks.length * step, at: [marks[0].x, marks[0].y] }); continue; }
        // 닫힌 윤곽이라 턱이 있는 점에서 시작해 한 바퀴 돈다
        const start = marks.findIndex((m) => m.ok);
        let run: typeof marks = [];
        const flush = () => { if (run.length) { const mid = run[run.length >> 1]; gaps.push({ why: run.filter((m) => m.pin).length * 2 >= run.length ? "pin" : "thin", lengthMm: run.length * step, at: [mid.x, mid.y] }); run = []; } };
        for (let i = 1; i <= marks.length; i++) { const m = marks[(start + i) % marks.length]; if (m.ok) flush(); else run.push(m); }
        flush();
      }
      const pinMm = gaps.filter((g) => g.why === "pin").reduce((s, g) => s + g.lengthMm, 0);
      return { T, h, seamMm: seam, coveredMm: Math.min(seam, covered), gaps, cover: seam ? Math.min(1, (covered + pinMm) / seam) : 0, meanMm: covered ? T.area() / covered : 0 };
    };

    // 핀: 구멍 둘레의 덧살까지 겉면 안에 들어가는 자리를 찾고, 가장 멀리 떨어진 두 곳을 고른다
    const planPins = (d: number): PinPlan | string => {
      const rp = d / 2, bw = Math.min(w, JOINT_RULES.bossWallMaxMm), rb = rp + c + bw, hp = d, hb = hp + JOINT_RULES.holeExtraMm + bw;
      // 구멍의 깊이 안에서는 덧살이 겉면 안에 온전히 들어 있어야 한다 (그 위아래는 겉면에 맞춰 잘려도 된다)
      const safePolys = polysOf(through(solid, outAt, [0.5, 1].map((s) => at + s * (hp + JOINT_RULES.holeExtraMm))));
      if (!safePolys.length) return "가른 자리 위아래로 덧살이 들어갈 만큼 겉면이 이어지지 않아요.";
      const cands: Pin[] = [];
      const ok = (x: number, y: number) => inside(safePolys, x, y) && edgeDist(safePolys, x, y, rb + 1) >= rb;
      // 벽이 이미 두꺼운 곳 (덧살이 필요 없다)
      const thick = round(through(W, sAt, [0.5, 1].map((s) => at + s * (hp + JOINT_RULES.holeExtraMm))), -(rb + 0.05));
      for (const poly of polysOf(thick)) walk(poly, 1.5, (x, y) => { if (ok(x, y)) cands.push({ p: [x, y], n: null, q: [x, y] }); });
      // 빈 속의 둘레: 안벽에 덧살을 붙인다. 구멍은 안벽에서 덧살 벽의 절반만큼 떨어진다
      for (const poly of polysOf(cavAt)) walk(poly, 1.5, (x, y, nx, ny) => { const px = x + nx * (rp + c + bw / 2), py = y + ny * (rp + c + bw / 2); if (ok(px, py)) cands.push({ p: [px, py], n: [nx, ny], q: [x, y] }); });
      if (cands.length < 2) return `지름 ${mm(d)}mm 핀과 그 둘레 덧살(지름 ${mm(2 * rb)}mm)이 겉면 안에 들어가는 자리가 두 곳이 안 돼요.`;
      const list = cands.length > 400 ? cands.filter((_, i) => i % Math.ceil(cands.length / 400) === 0) : cands;
      let best: [Pin, Pin] | null = null, bestScore = -1, bestAsym = 0;
      const minSep = 2 * rb + 1;
      for (const strict of [true, false]) {
        for (let i = 0; i < list.length; i++) for (let j = i + 1; j < list.length; j++) {
          const a = list[i], b = list[j], dist = Math.hypot(a.p[0] - b.p[0], a.p[1] - b.p[1]);
          if (dist < minSep) continue;
          const asym = Math.hypot((a.p[0] + b.p[0]) / 2 - center[0], (a.p[1] + b.p[1]) / 2 - center[1]);
          if (strict && asym < d) continue;
          const score = (strict ? dist : Math.min(dist, 4 * asym)) * (1 + 0.15 * ((a.n ? 0 : 1) + (b.n ? 0 : 1)));
          if (score > bestScore) { bestScore = score; best = [a, b]; bestAsym = asym; }
        }
        if (best) break;
      }
      if (!best) return `지름 ${mm(d)}mm 핀 두 개를 덧살이 겹치지 않게(${mm(minSep)}mm 넘게 떨어뜨려) 둘 자리가 없어요.`;
      return { d, rp, rb, bw, hp, hb, pins: best, asymMm: bestAsym };
    };

    type Built = { A: Body; B: Body; stlA: Uint8Array; stlB: Uint8Array; a: HollowPiece; b: HollowPiece; checks: string[]; flipBlocked: boolean | null };
    const labels = HALF_LABEL[input.axis];
    const count = (body: Body) => { const parts = body.decompose() as Body[]; for (const p of parts) p.delete?.(); return parts.length; };
    const vol = (body: Body) => { const v = body.volume(); body.delete?.(); return v as number; };
    const stuck = (v: number) => v > 1e-3;

    /** 조각을 만들고 검증한다. 틀리면 HollowError(verify) */
    const build = async (lip: LipPlan | null, pins: PinPlan | null): Promise<Built> => {
      let A: Body = A0, B: Body = B0, Bfull: Body = B0;
      const added: Body[] = [];
      const checks: string[] = [];
      if (pins) {
        const bossA: Body[] = [], bossB: Body[] = [];
        for (const pin of pins.pins) {
          if (!pin.n) continue;
          // 덧살: 구멍 둘레의 원기둥을 겉면 안쪽만 남기고, 아랫면은 안벽에서 45도로 올라오게 깎는다(받침 없이 뽑히게)
          const far = pins.rp + c + pins.bw / 2 + pins.rb, deep = pins.hb + far + pins.bw;
          const slope = Math.tan((JOINT_RULES.bossSlopeDeg * Math.PI) / 180), len = Math.hypot(pin.n[0] * slope, pin.n[1] * slope, 1);
          const qn = (pin.q[0] * pin.n[0] + pin.q[1] * pin.n[1]) * slope;
          const disc = keep(CS.circle(pins.rb, SEG).translate(pin.p));
          const low = keep(keep(keep(M.extrude(disc, deep).translate([0, 0, at - deep])).trimByPlane([-pin.n[0] * slope, -pin.n[1] * slope, 1], (at - qn - pins.hb - far * slope) / len)).intersect(solid));
          const high = keep(keep(keep(M.extrude(disc, deep).translate([0, 0, at])).trimByPlane([-pin.n[0] * slope, -pin.n[1] * slope, -1], -(at + qn + pins.hb + far * slope) / len)).intersect(solid));
          bossA.push(low); bossB.push(high);
        }
        if (bossA.length) { A = keep(A.add(keep(M.union(bossA)))); Bfull = B = keep(B.add(keep(M.union(bossB)))); }
        const posts = keep(M.union(pins.pins.map((pin) => keep(M.cylinder(pins.hp + 0.01, pins.rp, pins.rp, SEG).translate([pin.p[0], pin.p[1], at - 0.01])))));
        const holes = keep(M.union(pins.pins.map((pin) => keep(M.cylinder(pins.hp + JOINT_RULES.holeExtraMm + 0.01, pins.rp + c, pins.rp + c, SEG).translate([pin.p[0], pin.p[1], at - 0.01])))));
        A = keep(A.add(posts)); added.push(posts);
        if (!input.breakVerify) B = keep(B.subtract(holes));
        // 구멍 둘레에 벽이 남는지: 구멍보다 (덧살 벽의 85%)만큼 큰 원기둥이 구멍을 뚫기 전의 조각 안에 다 들어 있어야 한다
        const around = keep(M.union(pins.pins.map((pin) => keep(M.cylinder(pins.hp + JOINT_RULES.holeExtraMm - 0.1, pins.rp + c + JOINT_RULES.keepRatio * pins.bw, pins.rp + c + JOINT_RULES.keepRatio * pins.bw, SEG).translate([pin.p[0], pin.p[1], at + 0.05])))));
        const outside = vol(around.subtract(Bfull));
        if (outside > 1e-3 * around.volume() + 0.05) throw new HollowError(`핀 구멍 둘레에 벽이 ${mm(JOINT_RULES.keepRatio * pins.bw)}mm보다 얇게 남는 곳이 있어요(모자란 부피 ${mm(outside)}mm³).`, "verify");
        checks.push(`핀 구멍 둘레의 벽: 구멍마다 둘레 ${mm(JOINT_RULES.keepRatio * pins.bw)}mm 안이 모두 재료로 차 있어요(계획한 값 ${mm(pins.bw)}mm의 85%까지 확인).`);
        await tick();
      }
      if (lip) {
        const tongue = keep(M.extrude(lip.T, lip.h + 0.01).translate([0, 0, at - 0.01]));
        const slot = round(lip.T, c);
        const groove = keep(M.extrude(slot, lip.h + c + 0.01).translate([0, 0, at - 0.01]));
        A = keep(A.add(tongue)); added.push(tongue);
        if (!input.breakVerify) B = keep(B.subtract(groove));
        // 홈 바깥에 벽이 남는지: 홈을 (바깥 벽의 85%)만큼 키운 기둥이 올린 겉면 안에 다 들어 있어야 한다
        const guard = keep(M.extrude(round(slot, JOINT_RULES.keepRatio * f), lip.h + c - 0.1).translate([0, 0, at + 0.05]));
        const outside = vol(guard.subtract(solid));
        if (outside > 1e-3 * guard.volume() + 0.05) throw new HollowError(`홈 바깥에 남는 벽이 ${mm(JOINT_RULES.keepRatio * f)}mm보다 얇은 곳이 있어요(모자란 부피 ${mm(outside)}mm³).`, "verify");
        checks.push(`홈 바깥의 벽: 홈의 높이(${mm(lip.h + c)}mm) 어디서나 겉면까지 ${mm(JOINT_RULES.keepRatio * f)}mm 넘게 남아요(계획한 값 ${mm(f)}mm의 85%까지 확인).`);
        await tick();
      }

      // 1. 닫힘과 부피: 내보낼 파일 바이트를 다시 읽어 잰다
      const stlA = fromManifold(A, `dalgrak forge hollow ${input.axis}-low joint`, k), stlB = fromManifold(B, `dalgrak forge hollow ${input.axis}-high joint`, k);
      const a = checkPiece(stlA, "a", labels[0], input.process, `${input.name} ${labels[0]}`), b = checkPiece(stlB, "b", labels[1], input.process, `${input.name} ${labels[1]}`);
      if (!a.piece.closed || !b.piece.closed) throw new HollowError(`턱과 핀을 붙인 조각이 닫힌 덩어리로 나오지 않았어요(열린 모서리 ${a.piece.openEdges + b.piece.openEdges}개).`, "verify");
      if (count(A) !== count(A0) || count(B) !== count(B0)) throw new HollowError("턱과 핀을 붙였더니 조각의 덩어리 수가 달라졌어요(떨어져 나간 곳이나 따로 뜬 곳이 있어요).", "verify");
      const va = A.volume() as number, vb = B.volume() as number, [fa, fb] = input.flatMm3;
      const addMax = added.reduce((s, x) => s + (x.volume() as number), 0), bossMax = pins ? pins.pins.filter((p) => p.n).length * Math.PI * pins.rb ** 2 * (pins.hb + 3 * pins.rb + pins.bw) : 0;
      const cutMax = (lip ? keep(M.extrude(round(lip.T, c), lip.h + c + 0.01)).volume() : 0) + (pins ? 2 * Math.PI * (pins.rp + c) ** 2 * (pins.hp + JOINT_RULES.holeExtraMm + 0.01) : 0);
      const slack = Math.max(1, (fa + fb) * 2e-3);
      if (Math.abs(a.piece.volumeMm3 - va) > slack || Math.abs(b.piece.volumeMm3 - vb) > slack) throw new HollowError("턱과 핀을 붙인 조각을 다시 읽으니 부피가 계산한 값과 달라요.", "verify");
      if (va < fa - slack || va > fa + addMax + bossMax + slack || vb > fb + bossMax + slack || vb < fb - cutMax - slack) throw new HollowError(`턱과 핀을 붙인 조각의 부피(${mm(va)}mm³, ${mm(vb)}mm³)가 계산 범위를 벗어났어요.`, "verify");
      checks.push(`닫힘과 부피: 두 조각 모두 닫힌 덩어리예요. 평평하게 가른 것보다 ${labels[0]}은 ${mm(Math.abs(va - fa))}mm³ ${va >= fa ? "늘고" : "줄고"}, ${labels[1]}은 ${mm(Math.abs(fb - vb))}mm³ ${vb <= fb ? "줄었어요" : "늘었어요"}. 턱·핀·홈·구멍·덧살의 부피로 계산한 범위 안이에요.`);
      await tick();

      // 2. 맞댔을 때 겹치는 곳이 없는지
      const overlap = vol(A.intersect(B));
      if (stuck(overlap)) throw new HollowError(`두 조각을 맞대면 겹치는 곳이 있어요(겹친 부피 ${mm(overlap)}mm³).`, "verify");
      // 3. 턱과 핀이 위쪽 조각 안으로 들어가는지, 곧게 들어 올려지는지, 옆으로는 걸리는지
      const entered = vol(A.intersect(Bfull));
      if (!stuck(entered)) throw new HollowError("턱과 핀이 위쪽 조각 안으로 들어가지 않아요(맞물리는 부피가 0이에요).", "verify");
      const height = Math.max(lip?.h ?? 0, pins?.hp ?? 0);
      // 아래쪽 조각의 몸은 가른 면 아래에, 위쪽 조각은 위에 있다. 위쪽 조각을 옮겼을 때 닿을 수 있는 것은 가른 면 위로 올라온 턱과 핀뿐이라,
      // 옮겨 보는 검사는 턱과 핀만 떼어 견준다(큰 파일에서 훨씬 빠르다). 맞댄 그대로의 겹침은 위에서 조각 전체로 봤다
      const risen = keep(M.union(added));
      const lifted = vol(risen.intersect(keep(B.translate([0, 0, height / 2]))));
      if (stuck(lifted)) throw new HollowError(`위쪽 조각을 곧게 들어 올리면 걸려요(겹친 부피 ${mm(lifted)}mm³). 끼울 수 없는 모양이에요.`, "verify");
      await tick();
      const shift = 2 * c;
      const held = ([[1, 0], [-1, 0], [0, 1], [0, -1]] as V2[]).map(([dx, dy]) => stuck(vol(risen.intersect(keep(B.translate([dx * shift, dy * shift, 0]))))));
      const holds = held.filter(Boolean).length;
      if (!holds || (pins && holds < 4)) throw new HollowError(`옆으로 ${mm(shift)}mm 밀었을 때 걸리지 않는 방향이 있어요(네 방향 가운데 ${holds}곳만 걸려요).`, "verify");
      checks.push(`맞물림: 맞대면 겹친 부피 ${mm(overlap)}mm³, 턱·핀이 ${labels[1]} 안으로 ${mm(entered)}mm³ 들어가요. 가르는 방향으로 곧게 ${mm(height / 2)}mm 들어 올려도 걸리지 않고, 옆으로 ${mm(shift)}mm(끼움 여유의 두 배) 밀면 네 방향 가운데 ${holds}곳에서 걸려요.`);
      await tick();
      // 4. 반 바퀴 돌려 끼우면 걸리는지
      const pivot: V2 = pins ? [(pins.pins[0].p[0] + pins.pins[1].p[0]) / 2, (pins.pins[0].p[1] + pins.pins[1].p[1]) / 2] : center;
      const flipped = vol(risen.intersect(keep(keep(B.rotate([0, 0, 180])).translate([2 * pivot[0], 2 * pivot[1], 0]))));
      const flipBlocked = stuck(flipped);
      checks.push(flipBlocked ? `거꾸로 끼우기: ${labels[1]}을 반 바퀴 돌려${pins ? " 핀과 구멍을 바꿔" : ""} 맞대면 ${mm(flipped)}mm³가 겹쳐서 끼워지지 않아요.` : `거꾸로 끼우기: ${labels[1]}을 반 바퀴 돌려도 겹치는 곳이 없어요. 턱과 핀만으로는 방향을 막지 못하니 겉모양을 보고 방향을 맞춰 주세요.`);
      return { A, B, stlA, stlB, a: a.piece, b: b.piece, checks, flipBlocked };
    };

    // 계획: 핀 → 턱
    const fellBack: string[] = [];
    let pinPlan: PinPlan | null = null, pinWhy = "";
    if (input.only !== "lip") {
      for (const d of JOINT_RULES.pinMm) {
        const plan = planPins(d);
        if (typeof plan === "string") { pinWhy = plan; continue; }
        const bosses = plan.pins.filter((p) => p.n).map((p): JointBoss => ({ centerMm: back(p.p[0], p.p[1], at), radiusMm: plan.rb, halfMm: plan.hb + 3 * plan.rb }));
        if (bosses.length && input.bossesFit && !input.bossesFit(bosses)) { pinWhy = `지름 ${mm(d)}mm 핀의 덧살(지름 ${mm(2 * plan.rb)}mm)을 안벽에 붙이면 안 부품 묶음이 들어갈 자리가 없어져요.`; continue; }
        pinPlan = plan; break;
      }
      if (!pinPlan) pinWhy = `${pinWhy} 핀 지름 ${JOINT_RULES.pinMm.map(mm).join("·")}mm를 차례로 해 봤어요.`;
      await tick();
    } else pinWhy = "핀 없이 만들었어요.";
    const keepoutOf = (plan: PinPlan | null) => plan ? keep(CS.union(plan.pins.map((p) => keep(CS.circle(plan.rb + c, SEG).translate(p.p))))) : null;
    const lipFor = (plan: PinPlan | null): LipPlan | null => {
      if (lipWhy || input.only === "pins") return null;
      const keepout = keepoutOf(plan);
      const tall = planLip(JOINT_RULES.lipHeightWalls * w, keepout, plan);
      const low = planLip(JOINT_RULES.lipLowWalls * w, keepout, plan);
      // 높은 턱이 제 폭에 가깝게, 낮은 턱 못지않게 길게 서면 높은 턱을 쓴다. 벽이 기울어 좁아지거나 많이 끊기면 낮은 턱을 쓴다
      if (tall && (!low || (tall.meanMm >= JOINT_RULES.lipRetryCover * f && tall.coveredMm >= JOINT_RULES.lipRetryCover * low.coveredMm))) return tall;
      return low;
    };
    let lipPlan = lipFor(pinPlan);
    let lipFail = lipWhy || (input.only === "pins" ? "턱 없이 만들었어요." : lipPlan ? "" : `가른 자리의 벽에 폭 ${mm(minTw)}mm 넘는 턱이 설 곳이 없어요. 벽이 얇거나, 턱이 서는 높이(${mm(JOINT_RULES.lipLowWalls * w)}mm) 안에서 겉면이 많이 기울어 있어요.`);
    await tick();
    if (!lipPlan && !pinPlan) throw new HollowError(`${lipFail} ${pinWhy}`, "input");

    // 만들기: 턱과 핀 → 턱만 → 핀만
    const tries: Array<{ lip: boolean; pins: boolean }> = [{ lip: !!lipPlan, pins: !!pinPlan }];
    if (lipPlan && pinPlan) tries.push({ lip: true, pins: false }, { lip: false, pins: true });
    let built: Built | null = null, used = tries[0], lastError = "";
    for (const t of tries) {
      const lip = t.lip ? (t.pins ? lipPlan : lipFor(null)) : null;
      if (t.lip && !lip) continue;
      try { built = await build(lip, t.pins ? pinPlan : null); used = t; if (t.lip) lipPlan = lip; break; }
      catch (error) {
        if (!(error instanceof HollowError)) throw error;
        lastError = error.message;
        fellBack.push(`${t.lip && t.pins ? "턱과 핀을 함께 넣은" : t.lip ? "턱만 넣은" : "핀만 넣은"} 조각이 검증에서 떨어졌어요: ${error.message}`);
      }
    }
    if (!built) throw new HollowError(lastError || "턱과 핀을 넣은 조각이 검증을 통과하지 못했어요.", "verify");
    if (!used.lip && lipPlan) lipFail = "턱을 넣은 조각이 검증에서 떨어져서 뺐어요.";
    if (!used.pins && pinPlan) pinWhy = "핀을 넣은 조각이 검증에서 떨어져서 뺐어요.";

    const lipOut: HollowJoint["lip"] = used.lip && lipPlan ? (() => {
      const lp = lipPlan!, thin = lp.gaps.filter((g) => g.why === "thin"), atPins = lp.gaps.filter((g) => g.why === "pin");
      const tw = lp.meanMm;
      return {
        ok: true as const, onPiece: "a" as const, heightMm: r2(lp.h), widthMm: r2(f), flankMm: r2(f), minWidthMm: r2(minTw), meanWidthMm: r2(tw),
        lowered: lp.h < JOINT_RULES.lipHeightWalls * w - 1e-9,
        seamMm: r2(lp.seamMm), coveredMm: r2(lp.coveredMm),
        thinGaps: thin.length, thinGapMm: r2(thin.reduce((s, g) => s + g.lengthMm, 0)), pinGaps: atPins.length, pinGapMm: r2(atPins.reduce((s, g) => s + g.lengthMm, 0)),
        gaps: [...lp.gaps].sort((p, q) => q.lengthMm - p.lengthMm).slice(0, 12).map((g) => ({ why: g.why, lengthMm: r2(g.lengthMm), atMm: back(g.at[0], g.at[1], at).map(r2) as V3 })),
        weak: twoLines != null && f < twoLines ? `턱과 바깥 벽이 ${mm(f)}mm로, ${kind === "resin" ? "레진의 가장 얇은 벽" : `노즐 ${mm(nozzle!)}mm의 두 줄 두께(${mm(twoLines)}mm)`}보다 얇아요. 뽑히기는 하지만 약할 수 있어요.` : oneLine == null ? `노즐 지름을 몰라서 턱과 바깥 벽 ${mm(f)}mm가 뽑히는 두께인지 확인하지 못했어요.` : null
      };
    })() : { ok: false as const, why: lipFail };
    const pinsOut: HollowJoint["pins"] = used.pins && pinPlan ? {
      ok: true as const, count: pinPlan.pins.length, diameterMm: pinPlan.d, heightMm: pinPlan.hp, holeMm: r2(pinPlan.d + 2 * c), holeDepthMm: pinPlan.hp + JOINT_RULES.holeExtraMm,
      bosses: pinPlan.pins.filter((p) => p.n).length, bossMm: r2(2 * pinPlan.rb), bossReachMm: r2(pinPlan.rp + c + pinPlan.bw / 2 + pinPlan.rb),
      atMm: pinPlan.pins.map((p) => back(p.p[0], p.p[1], at).map(r2) as V3), offCenterMm: r2(pinPlan.asymMm), flipBlocked: built.flipBlocked === true,
      weak: pinPlan.d < JOINT_RULES.pinWeakMm ? `자리가 좁아서 핀을 ${mm(pinPlan.d)}mm로 줄였어요. ${JOINT_RULES.pinWeakMm}mm보다 가는 핀은 약해요.` : null
    } : { ok: false as const, why: pinWhy.trim() };
    return { halves: [built.stlA, built.stlB], pieces: [built.a, built.b], joint: { lip: lipOut, pins: pinsOut, checks: built.checks, fellBack } };
  } finally {
    for (const o of trash) { try { o.delete?.(); } catch { /* 이미 지운 것 */ } }
  }
}
