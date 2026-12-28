import { loadKernel } from "../mockup-stl";
import { josa } from "../josa";
import { overhangArea } from "@dalgeurak/print-check";
import { turnMatrix, type Solid3 } from "./scad-run";
import type { BodyFinding, BodyMove, BodyPart, BodyPiece, BodyResult, BodyTouch, Side, Vec3 } from "./types";

// 만든 덩어리 그대로를 재는 검사(서버 전용). 모양의 틀을 보지 않으므로 어떤 모양에도 같다:
// 한 덩어리인가 · 가장 얇은 벽 · 조각끼리 겹침 · 부품이 들어가는가 · 꽂고 보는 쪽이 트였는가 · 움직이는 길 · 끼움 여유 · 판에 닿는 넓이.
// 힘·휨·내구성은 재지 않는다. 재지 못한 것은 unchecked에 남긴다.

/* eslint-disable @typescript-eslint/no-explicit-any */
const r1 = (n: number) => Math.round(n * 10) / 10, r2 = (n: number) => Math.round(n * 100) / 100;
const AX = { x: 0, y: 1, z: 2 } as const, WAY = ["좌우", "앞뒤", "위아래"];
const sideOf = (s: Side) => ({ k: AX[s[1] as "x"], sign: s[0] === "+" ? 1 : -1 });
const SIDE_KO: Record<Side, string> = { "+x": "오른쪽", "-x": "왼쪽", "+y": "뒤", "-y": "앞", "+z": "위", "-z": "아래" };
export const MIN_WALL = 1.2;
const nap = () => new Promise<void>((r) => setImmediate(r));

export type CheckInput = { solids: Map<string, Solid3>; /** 상자가 아닌 부품의 생김새 */ shapes?: Map<string, Solid3>; pieces: BodyPiece[]; parts: BodyPart[]; moves: BodyMove[]; touches: BodyTouch[]; printToleranceMm: number; bedMm?: Vec3 | null; ms?: number };

/** 판에 놓은 방향으로 돌리고 바닥을 z=0에, 가운데를 원점에 맞춘다 */
export function onBed(s: Solid3, piece: Pick<BodyPiece, "print">): Solid3 { const t = s.rotate(piece.print.turn), b = t.boundingBox(); return t.translate([-(b.min[0] + b.max[0]) / 2, -(b.min[1] + b.max[1]) / 2, -b.min[2]]); }
export const meshOf = (s: Solid3): { positions: number[]; indices: number[] } => { const m = s.getMesh(), n = m.numProp, v = m.vertProperties, out: number[] = []; for (let i = 0; i < v.length; i += n) out.push(v[i], v[i + 1], v[i + 2]); return { positions: out, indices: Array.from(m.triVerts as Uint32Array) }; };

export async function checkBody(input: CheckInput): Promise<Omit<BodyResult, "seconds">> {
  const { Manifold: M } = await loadKernel(), { solids, pieces, parts, moves, touches } = input, tol = input.printToleranceMm, until = Date.now() + (input.ms ?? 25_000);
  const findings: BodyFinding[] = [], facts: string[] = [], unchecked: string[] = [], out: BodyResult["pieces"] = [];
  const say = (severity: BodyFinding["severity"], code: string, refs: string[], text: string, fix: string) => { if (!findings.some((f) => f.text === text)) findings.push({ code, severity, refs, text, fix }); };
  const nameOf = (id: string) => pieces.find((p) => p.id === id)?.name ?? parts.find((p) => p.ref === id)?.name ?? id, late = () => Date.now() > until;
  const box = (at: Vec3, size: Vec3): Solid3 => M.cube(size, true).translate([at[0], at[1], at[2]]);
  /** 겹친 덩어리마다 가장 얇은 쪽의 두께: 얼마나 파고들었는지 */
  const depth = (s: Solid3): { mm: number; at: Vec3; mm3: number } | null => { if (s.isEmpty() || s.volume() < 0.02) return null; let best: { mm: number; at: Vec3; mm3: number } | null = null; for (const c of s.decompose()) { const b = c.boundingBox(), mm = Math.min(...[0, 1, 2].map((k) => b.max[k] - b.min[k])), mm3 = c.volume(); if (mm3 > 0.01 && (!best || mm > best.mm)) best = { mm, at: [0, 1, 2].map((k) => r1((b.min[k] + b.max[k]) / 2)) as Vec3, mm3 }; } return best; };
  /** 두 덩어리가 가장 가까운 자리: 반씩 잘라 가며 가까운 쪽을 고른다 */
  const closest = (a: Solid3, b: Solid3): Vec3 => { let s = a; for (let i = 0; i < 14; i++) { const q = s.boundingBox(), w = [0, 1, 2].map((k) => q.max[k] - q.min[k]), k = w.indexOf(Math.max(...w)); if (w[k] < 1) break; const n = [0, 1, 2].map((x) => (x === k ? 1 : 0)), [hi, lo] = s.splitByPlane(n, (q.min[k] + q.max[k]) / 2); s = hi.isEmpty() ? lo : lo.isEmpty() ? hi : hi.minGap(b, 5) <= lo.minGap(b, 5) ? hi : lo; } const q = s.boundingBox(); return [0, 1, 2].map((k) => r1((q.min[k] + q.max[k]) / 2)) as Vec3; };
  const spot = (at: Vec3) => `[${at.join(", ")}]`;
  const touchOf = (a: string, b: string) => touches.filter((t) => t.between.includes(a) && t.between.includes(b));
  /** 일부러 닿는 자리를 뺀 겹침. 그 자리는 정한 깊이까지만 봐준다 */
  const clash = (sa: Solid3, sb: Solid3, a: string, b: string): ReturnType<typeof depth> => { let x = sa.intersect(sb); if (x.isEmpty()) return null; for (const t of touchOf(a, b)) { const zone = box(t.atMm, t.sizeMm), d = depth(x.intersect(zone)); if (d && d.mm > t.maxMm + 0.02) return d; x = x.subtract(zone); } return depth(x); };

  // ── 조각마다 ──
  for (const p of pieces) {
    const s = solids.get(p.id)!, b = s.boundingBox(), lying = onBed(s, p), lb = lying.boundingBox(), mesh = meshOf(lying), all = s.decompose(), lumps = all.filter((x: Solid3) => x.volume() > 0), wall = thinnest(s, p.minWallMm ?? MIN_WALL), foot = lying.slice(0.05).area(), over = overhangArea(mesh, 46);
    out.push({ id: p.id, sizeMm: [0, 1, 2].map((k) => r2(b.max[k] - b.min[k])) as Vec3, printMm: [0, 1, 2].map((k) => r2(lb.max[k] - lb.min[k])) as Vec3, volumeMm3: Math.round(s.volume()), areaMm2: Math.round(s.surfaceArea()), triangles: s.numTri(), minWallMm: wall.mm == null ? null : r2(wall.mm), bedMm2: Math.round(foot), overhangMm2: Math.round(over) });
    if (lumps.length > 1) say("blocked", "shape-loose", [p.id], `${josa(p.name, "이가")} ${lumps.length}덩어리로 떨어져 있어요. 가장 작은 덩어리는 ${r1(Math.min(...lumps.map((x: Solid3) => x.volume())))}mm³예요.`, "떨어진 덩어리를 본체에 0.4mm 넘게 겹쳐 이어요.");
    if (all.length > lumps.length) say("warning", "shape-void", [p.id], `${p.name} 안에 사방이 막힌 빈 곳이 있어요.`, "부품이 들어갈 자리면 조각을 나누거나 여는 구멍을 내요. 일부러 비운 곳이면 그대로 둬요.");
    if (wall.thin.length) say(wall.thin[0].mm < 0.6 ? "blocked" : "warning", "shape-thin", [p.id], `${p.name}의 벽이 ${r2(wall.thin[0].mm)}mm로 얇은 곳이 있어요. 자리는 ${spot(wall.thin[0].at)}이에요.`, `${r1(p.minWallMm ?? MIN_WALL)}mm 넘게 두껍게 해요. 일부러 얇게 한 곳이면 그 조각의 minWallMm에 두께를 적어요.`);
    if (foot < 25) say("warning", "shape-bed", [p.id], `${josa(p.name, "이가")} 판에 닿는 넓이가 ${Math.round(foot)}mm²뿐이라 뽑다가 떨어질 수 있어요.`, "print.turn으로 넓은 면이 바닥에 오게 돌리거나 바닥을 넓혀요.");
    if (!p.print.supports && over > Math.max(60, foot * 0.35)) say("warning", "shape-overhang", [p.id], `${josa(p.name, "은는")} 이 방향으로 놓으면 아래가 빈 면이 ${Math.round(over)}mm²예요.`, "print.turn을 바꾸거나 45도로 깎아요. 서포트를 쓸 거면 print.supports를 true로 해요.");
    if (input.bedMm && lb.max.some((v: number, k: number) => v - lb.min[k] > input.bedMm![k])) say("blocked", "shape-bed-size", [p.id], `${p.name}의 크기가 프린터 판보다 커요.`, "조각을 둘로 나누거나 돌려 놓아요.");
    await nap();
  }

  // ── 조각끼리: 다 조립한 자리에서 ──
  const mover = new Map(moves.flatMap((m) => m.pieces.map((id) => [id, m.name] as const)));
  /** 한쪽으로 tol/2씩 밀었을 때 양쪽 다 걸리면, 그 방향의 여유가 tol보다 좁다 */
  const tight = (a: Solid3, b: Solid3, k: number, hit = (x: Solid3, y: Solid3) => { const q = x.intersect(y); return !q.isEmpty() && q.volume() > 0.05; }) => [1, -1].every((e) => hit(a.translate([0, 1, 2].map((i) => (i === k ? (e * tol) / 2 : 0))), b));
  for (let i = 0; i < pieces.length; i++) for (let j = i + 1; j < pieces.length; j++) {
    const a = pieces[i].id, b = pieces[j].id; let sa = solids.get(a)!; const sb = solids.get(b)!, d = clash(sa, sb, a, b);
    if (d) { say("blocked", "shape-overlap", [a, b], `${josa(pieces[i].name, "과와")} ${josa(pieces[j].name, "이가")} ${r2(d.mm)}mm 겹쳐요. 자리는 ${spot(d.at)}이에요.`, "한쪽에서 겹친 만큼 여유를 더해 빼요. 일부러 끼우는 자리면 touches에 적어요."); continue; }
    for (const t of touchOf(a, b)) sa = sa.subtract(box(t.atMm, t.sizeMm));
    const gap = sa.minGap(sb, 5), moving = mover.get(a) !== mover.get(b);
    if (moving) { if (gap < Math.min(tol, 0.2) - 0.005) say("warning", "shape-close", [a, b], `움직이는 ${josa(pieces[i].name, "과와")} ${pieces[j].name} 사이가 ${r2(gap)}mm예요. 프린터 오차 ${tol}mm보다 좁아 긁힐 수 있어요. 자리는 ${spot(closest(sa, sb))}이에요.`, `사이를 ${tol}mm 넘게 벌려요.`); facts.push(`${pieces[i].name} · ${pieces[j].name}: 가장 가까운 곳 ${gap >= 5 ? "5mm 넘게" : `${r2(gap)}mm`}`); }
    else if (gap < 0.5) for (const k of [0, 1, 2]) if (tight(sa, sb, k)) say("warning", "shape-tight", [a, b], `${josa(pieces[i].name, "과와")} ${pieces[j].name} 사이의 여유가 ${WAY[k]}로 ${tol}mm보다 좁아 안 끼워질 수 있어요.`, `한쪽을 ${WAY[k]}로 ${r1(tol)}mm 넘게 줄여요. 억지로 끼우는 자리면 touches에 적어요.`);
    await nap();
  }

  // ── 부품 ──
  const place = (p: BodyPart): Solid3 => { const own = input.shapes?.get(p.ref); if (own) return own; const s = M.cube(p.sizeMm, true).rotate([0, 0, p.turnDeg ?? 0]); return s.translate([p.atMm[0], p.atMm[1], p.atMm[2] + p.sizeMm[2] / 2]); }, put = new Map(parts.map((p) => [p.ref, place(p)])), skin = (p: BodyPart): Solid3 => { const s = put.get(p.ref)!, b = s.boundingBox(), c = [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2), f = [0, 1, 2].map((k) => { const w = b.max[k] - b.min[k]; return Math.max(0.5, (w - 0.04) / w); }); return s.translate(c.map((v) => -v)).scale(f).translate(c); };
  const cover = M.hull([...solids.values()]);
  for (const p of parts) {
    if (late()) { unchecked.push(`${p.name}의 자리`); continue; } const s = skin(p); let hit = false;
    for (const q of pieces) { if (p.pressed?.by === q.id) continue; const d = clash(s, solids.get(q.id)!, p.ref, q.id); if (d) { hit = true; say("blocked", "part-overlap", [p.ref, q.id], `${josa(p.name, "이가")} ${q.name}에 ${r2(d.mm)}mm 박혀요. 자리는 ${spot(d.at)}이에요.`, "부품을 옮기거나 그 자리를 더 파요."); } }
    for (const q of parts) if (q.ref > p.ref && !touchOf(p.ref, q.ref).length) { const d = depth(s.intersect(skin(q))); if (d) say("blocked", "part-clash", [p.ref, q.ref], `${josa(p.name, "과와")} ${josa(q.name, "이가")} ${r2(d.mm)}mm 겹쳐요.`, "한 부품을 옮겨요."); }
    const outside = s.subtract(cover), share = outside.isEmpty() ? 0 : outside.volume() / s.volume(); if (share > 0.05) say("warning", "part-outside", [p.ref], `${josa(p.name, "이가")} 몸체 밖으로 ${Math.round(share * 100)}% 나와 있어요.`, "부품의 atMm을 확인하거나 몸체를 키워요.");
    const near = pieces.filter((q) => q.id !== p.pressed?.by && !touchOf(p.ref, q.id).length); if (!hit && near.length) { const all = near.length > 1 ? M.union(near.map((q) => solids.get(q.id)!)) : solids.get(near[0].id)!; for (const k of [0, 1, 2]) if (tight(put.get(p.ref)!, all, k)) say("warning", "part-tight", [p.ref], `${p.name} 자리의 여유가 ${WAY[k]}로 ${tol}mm보다 좁아 안 들어갈 수 있어요.`, `자리를 ${WAY[k]}로 ${r1(tol)}mm 넘게 넓혀요.`); }
    for (const o of p.opens ?? []) {
      const { k, sign } = sideOf(o.to), b = put.get(p.ref)!.boundingBox(), all = cover.boundingBox(), size = [0, 1, 2].map((i) => b.max[i] - b.min[i]), rest = [0, 1, 2].filter((i) => i !== k), at = (o.atMm ?? [0, 1, 2].map((i) => (b.min[i] + b.max[i]) / 2)) as Vec3; if (o.sizeMm) rest.forEach((i, n) => (size[i] = o.sizeMm![n]));
      const from = sign > 0 ? b.max[k] : b.min[k], to = sign > 0 ? all.max[k] + 1 : all.min[k] - 1; if (sign * (to - from) < 0.5) continue; size[k] = Math.abs(to - from) - 0.02; const c = [...at] as Vec3; c[k] = (from + to) / 2 + sign * 0.01;
      const path = box(c, size as Vec3), area = path.volume() / size[k]; for (const q of pieces) { if (o.through?.includes(q.id)) continue; const x = path.intersect(solids.get(q.id)!); if (x.isEmpty() || x.volume() < 0.05) continue; const share = Math.min(1, shadow(x, k) / area); if (share > 0.02) say("blocked", "part-covered", [p.ref, q.id], `${p.name}의 ${josa(SIDE_KO[o.to], "을를")} ${josa(q.name, "이가")} ${Math.max(1, Math.round(share * 100))}% 가려요.`, `${q.name}에 ${rest.map((i) => r1(size[i])).join(" × ")}mm 구멍을 내요. 가운데는 ${spot(at.map(r1) as Vec3)}이에요.`); }
    }
    if (p.pressed) {
      const by = solids.get(p.pressed.by), { k, sign } = sideOf(p.pressed.from), b = put.get(p.ref)!.boundingBox(), x = by?.intersect(put.get(p.ref)!), hitBox = x && !x.isEmpty() ? x.boundingBox() : null, got = hitBox ? (sign > 0 ? b.max[k] - hitBox.min[k] : hitBox.max[k] - b.min[k]) : 0, { minMm, maxMm } = p.pressed;
      if (got < minMm - 0.005) say("blocked", "press-short", [p.ref, p.pressed.by], `${josa(nameOf(p.pressed.by), "이가")} ${josa(p.name, "을를")} ${r2(got)}mm만 눌러요. ${minMm}mm는 눌러야 해요.`, `누르는 끝을 ${r2(minMm - got)}mm 더 내려요.`); else if (got > maxMm + 0.005) say("blocked", "press-deep", [p.ref, p.pressed.by], `${josa(nameOf(p.pressed.by), "이가")} ${josa(p.name, "을를")} ${r2(got)}mm나 눌러요. ${maxMm}mm까지만 돼요.`, `누르는 끝을 ${r2(got - maxMm)}mm 올려요.`); else facts.push(`${p.name}: ${josa(nameOf(p.pressed.by), "이가")} ${r2(got)}mm 깊이로 눌러요`);
    }
    await nap();
  }

  // ── 움직임: 길을 따라 옮겨 보며 겹치는지 ──
  for (const m of moves) {
    const len = Math.hypot(...m.axis); if (!len) { say("blocked", "move-axis", m.pieces, `${m.name}의 축 방향이 비었어요.`, "axis에 [0, 1, 0]처럼 방향을 적어요."); continue; }
    const dir = m.axis.map((v) => v / len), at = m.atMm ?? [0, 0, 0], go = (s: Solid3, v: number): Solid3 => (m.kind === "turn" ? s.transform(turnMatrix(dir, v, at)) : s.translate(dir.map((x) => x * v)));
    const live = pieces.filter((p) => m.pieces.includes(p.id)), still = pieces.filter((p) => !m.pieces.includes(p.id)), riders = parts.filter((p) => m.parts?.includes(p.ref)), fixed = parts.filter((p) => !m.parts?.includes(p.ref)); if (!live.length) continue;
    let far = 0; for (const p of live) { const b = solids.get(p.id)!.boundingBox(); for (const x of [b.min, b.max]) far = Math.max(far, Math.hypot(...[0, 1, 2].map((i) => x[i] - at[i]))); }
    const way = m.kind === "turn" ? (Math.abs(m.to) * Math.PI * far) / 180 : Math.abs(m.to), n = Math.max(6, Math.min(48, Math.ceil(way / 3))); let done = 0, bad: { v: number; d: NonNullable<ReturnType<typeof depth>>; a: string; b: string } | null = null;
    const movers = [...live.map((p) => ({ id: p.id, s: solids.get(p.id)! })), ...riders.map((p) => ({ id: p.ref, s: skin(p) }))], others = [...still.map((p) => ({ id: p.id, s: solids.get(p.id)!, part: false })), ...fixed.map((p) => ({ id: p.ref, s: skin(p), part: true }))];
    const at1 = (v: number) => { for (const a of movers) { const s = go(a.s, v); for (const b of others) { if (parts.find((p) => p.ref === b.id)?.pressed?.by === a.id && Math.abs(v) < Math.abs(m.to) * 0.15) continue; const d = clash(s, b.s, a.id, b.id); if (d) return { v, d, a: a.id, b: b.id }; } } return null; };
    for (let i = 1; i <= n && !bad; i++) { if (late()) break; bad = at1((m.to * i) / n); done = i; await nap(); }
    const unit = m.kind === "turn" ? "도" : "mm";
    if (bad) say("blocked", "move-hit", [bad.a, bad.b], `${josa(m.name, "이가")} ${r1(bad.v)}${unit}에서 걸려요. ${josa(nameOf(bad.a), "과와")} ${josa(nameOf(bad.b), "이가")} ${r2(bad.d.mm)}mm 겹치고, 자리는 ${spot(bad.d.at)}이에요.`, "걸리는 쪽을 깎거나 축을 바깥으로 옮겨요.");
    else if (done < n) unchecked.push(`${m.name}: ${r1((m.to * done) / n)}${unit}까지만 움직여 봤어요`);
    else { facts.push(`${m.name}: 0에서 ${m.to}${unit}까지 ${n}자리에서 걸리지 않아요`); const past = m.kind === "turn" ? 8 : 1; if (Math.abs(m.to) + past < 360) facts.push(at1(m.to + Math.sign(m.to) * past) ? `${m.name}: ${m.to}${unit}를 조금 넘으면 몸체에 닿아 멈춰요` : `${m.name}: 멈추는 턱이 없어 ${m.to}${unit}를 넘어가요`); }
  }
  if (!parts.length) unchecked.push("부품이 들어가는지 (parts가 비었어요)");
  unchecked.push("힘·휨·오래 여닫는 것 (모양만 재요)", "실물 출력");
  return { pieces: out, findings: findings.sort((a, b) => Number(b.severity === "blocked") - Number(a.severity === "blocked")), facts, unchecked };
}

/** 한 방향에서 본 그림자의 넓이 */
const shadow = (s: Solid3, k: number): number => (k === 2 ? s : k === 0 ? s.rotate([0, 90, 0]) : s.rotate([90, 0, 0])).project().area();

/** 벽 두께: 면마다 안쪽으로 곧게 쏘아 마주 보는 면까지. 비스듬히 만나는 모서리는 벽이 아니라서 뺀다 */
function thinnest(s: Solid3, limit: number): { mm: number | null; thin: Array<{ mm: number; at: Vec3 }> } {
  const { positions: v, indices: t } = meshOf(s), n = t.length / 3, faces: Array<{ i: number; area: number; n: Vec3; pts: Vec3[] }> = [];
  for (let i = 0; i < n; i++) { const p = [0, 1, 2].map((k) => [v[t[i * 3 + k] * 3], v[t[i * 3 + k] * 3 + 1], v[t[i * 3 + k] * 3 + 2]] as Vec3), u = [0, 1, 2].map((k) => p[1][k] - p[0][k]), w = [0, 1, 2].map((k) => p[2][k] - p[0][k]), c = [u[1] * w[2] - u[2] * w[1], u[2] * w[0] - u[0] * w[2], u[0] * w[1] - u[1] * w[0]], len = Math.hypot(...c); if (len > 0.1) faces.push({ i, area: len / 2, n: c.map((x) => x / len) as Vec3, pts: p }); }
  faces.sort((a, b) => b.area - a.area); let least: number | null = null; const thin = new Map<string, { mm: number; at: Vec3; hits: number }>();
  let shots = 0; for (const f of faces) {
    // 넓은 면은 여러 곳에서 쏜다
    const m = Math.min(8, Math.max(1, Math.round(Math.sqrt(f.area) / 3))); for (let a = 0; a < m; a++) for (let b = 0; b < m - a; b++) { if (++shots > 5000) break; const q = (a + 1 / 3) / m, w = (b + 1 / 3) / m, from = [0, 1, 2].map((k) => f.pts[0][k] * (1 - q - w) + f.pts[1][k] * q + f.pts[2][k] * w) as Vec3;
      const start = from.map((x, k) => x - f.n[k] * 1e-3), end = from.map((x, k) => x - f.n[k] * (limit * 2 + 2)), hit = (s.rayCast(start, end) as Array<{ distance: number; position: Vec3; normal: Vec3 }>)[0]; if (!hit) continue;
      const mm = Math.hypot(...hit.position.map((x, k) => x - from[k])), facing = hit.normal[0] * f.n[0] + hit.normal[1] * f.n[1] + hit.normal[2] * f.n[2]; if (facing > -0.94 || mm < 0.02) continue; least = least == null ? mm : Math.min(least, mm);
      if (mm < limit - 0.03) { const key = from.map((x) => Math.round(x / 6)).join(), old = thin.get(key); if (!old) thin.set(key, { mm, at: from.map(r1) as Vec3, hits: 1 }); else { old.hits++; if (mm < old.mm) { old.mm = mm; old.at = from.map(r1) as Vec3; } } }
    }
  }
  return { mm: least, thin: [...thin.values()].sort((a, b) => a.mm - b.mm) };
}
