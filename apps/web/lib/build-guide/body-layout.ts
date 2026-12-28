import { frontOf, regionBox, shapeBox, type Box3 } from "../housing-geom";
import type { HousingRegion, LocalProject } from "../project-types";
import { joinTargets } from "./join-targets";
import { innersOf, leftoverMounts, piecesOf, type Inner, type Piece } from "./mounts";

// 몸체 안의 부품이 어느 조각에, 어느 쪽을 보고 들어가는지. 글(steps.ts)과 그림(body-stage.ts)이 같은 답을 쓴다. 계산만 한다.
//
//  - 자리·크기는 완성품 형태(productForm)에서, 두 쪽인지·무엇을 어디에 다는지는 하우징 계획(housing)에서 읽는다.
//  - 서보의 축은 그 서보에 다는 조각이 있는 쪽을 본다. 선은 몸체의 긴 변 끝에서 나온다(회로가 모인 쪽 끝).
//  - 화면·센서의 핀은 겉의 창 자리와 반대쪽 끝에 있다(창이 부품의 가운데보다 아래면 핀은 위).
//  - 형태에 적힌 자리가 벽 밖으로 나가 있으면 벽 안으로 밀어 넣는다. 서보의 축만 벽 밖으로 나온다.

type P = Pick<LocalProject, "build" | "productForm" | "housing">;
export type Axis = 0 | 1 | 2;
export type Dir = { axis: Axis; sign: 1 | -1 };
export type HalfId = "front" | "back" | "top" | "bottom";
export type BodyPart = Inner & {
  region: string;
  /** 부위 가운데 이 부품이 드는 도형 (productForm.shape의 차례) */ shape: number;
  /** 두 쪽으로 나뉜 부위면 어느 쪽에 드는지 */ half?: HalfId;
  /** 서보: 흰 날개가 보는 쪽 */ shaft?: Dir;
  /** 선이 나오는 쪽 */ lead?: Dir;
  /** 옆에 다른 부품이 붙어 있어 선을 옆으로 뺄 틈이 없다: 축의 반대쪽으로 꺾어 뺀다 */ drop?: true;
  /** 겉의 창으로 앞면이 보이는 부품 */ window?: { name: string; dir: Dir; at: [number, number, number] };
  /** 핀이 있는 쪽 */ pins?: Dir;
  /** 핀이 아래로 나온 보드: 벽에 세운다 / 핀이 위로 오게 뒤집는다 (settle.ts) */ pose?: "wall" | "up";
  /** 덮은 무게추 위에 놓는다 */ over?: true;
};
/** 선이 지나는 구멍: 두 부위가 맞닿는 면 */
export type Opening = { name: string; /** 같은 자리에서 아래 부위의 지붕을 지나는 구멍 */ roof?: string; at: [number, number, number]; from: string; to: string; /** 뚫는 방향 */ axis: Axis; /** 구멍의 크기(뚫는 방향은 0) */ size: [number, number, number]; /** 구멍을 내는 부위. 다른 부품과 겹치지 않는 자리가 없으면 빈다 */ in: string[] };
export type BodyLayout = {
  front: 1 | -1; parts: Map<string, BodyPart>;
  split: (region: HousingRegion) => [HalfId, HalfId] | null;
  /** 두 쪽이 맞닿는 자리(가르는 축의 좌표). 서보나 날개를 다는 자리가 가운데에 걸리면 그것을 비켜 간다 */ seam: (region: HousingRegion) => number;
  /** 서보의 날개에 다는 것: 부위와 그 도형들 */ carries: Map<string, { region: string; shapes: number[]; box: Box3 }>;
  box: (regionId: string) => Box3 | null;
  /** 이 부위에서 회로가 모인 부위까지 선이 지나는 구멍들 */ way: (regionId: string, part?: BodyPart) => Opening[];
  hub: string | null;
  /** 부위의 바닥에 놓는 쇠 무게추 (settle.ts가 채운다) */ weights: Map<string, Box3>;
  /** 쪽의 이름. 가운데에서 벗어난 조각(팔)에 든 부품이면 몸 안쪽·바깥쪽으로 부른다 */ sideWord: (d: Dir, part?: BodyPart) => string;
  /** 부위 안의 어디쯤인가: "왼쪽 앞", "가운데" */ placeWord: (part: BodyPart) => string;
};

const mid = (b: Box3, k: Axis) => (b.min[k] + b.max[k]) / 2;
const size = (b: Box3, k: Axis) => b.max[k] - b.min[k];
const gap = (a: Box3, b: Box3, k: Axis) => Math.max(a.min[k] - b.max[k], b.min[k] - a.max[k]);
const AXES: Axis[] = [0, 1, 2];
export const HALF_WORD: Record<HalfId, string> = { front: "앞쪽 조각", back: "뒤쪽 조각", top: "위쪽 조각", bottom: "아래쪽 조각" };
/** 벽 두께: 재료에 적힌 값, 없으면 2mm. 몸체를 새로 만들어 하우징 계획에 없는 부위도 2mm로 본다 */
export const wallOf = (r: HousingRegion | undefined) => Math.max(1.6, r?.material?.thicknessMm ?? 2);
/** 서보의 치수를 자리에 놓은 것. 귀의 끝에서 끝까지는 몸통보다 9mm 길다(크기에 이미 귀가 들어 있으면 그대로) */
/** 구멍의 이름. 이름이 이미 구멍·단자면 '구멍'을 한 번 더 붙이지 않는다 */
export const holeName = (name: string): string => (/(구멍|단자|자리|홈)$/.test(name.trim()) ? `'${name.trim()}'` : `'${name.trim()}' 구멍`);
export function servoSpots(p: BodyPart, room: Box3) {
  const k = p.shaft!.axis, up = p.shaft!.sign, l = p.lead!.axis, w = AXES.find((x) => x !== k && x !== l)!, h = size(p.box, k), base = up > 0 ? p.box.min[k] : p.box.max[k], L = size(p.box, l), W = size(p.box, w), span = L >= 30 ? L : L + 9;
  const at = (t: number, dl = 0, dw = 0): [number, number, number] => { const v = AXES.map((x) => mid(p.box, x)) as [number, number, number]; v[k] = base + up * t; v[l] += dl; v[w] += dw; return v; };
  const ear = Math.min(span, size(room, l) - 4.4), ex = Math.max(L / 2 - 1, ear / 2 - 2.2);
  return { k, up, l, w, h, L, W, span, ear, at, /** 나사 머리가 닿는 귀의 안쪽 면 */ ears: [at(h - 10, -ex), at(h - 10, ex)] as Array<[number, number, number]>, horn: at(h), roomy: size(room, l) - 4.4 >= span };
}
const SMALL = new Set(["cap", "diode", "resistor", "led", "adapter"]);

export function bodyLayout(project: P): BodyLayout | null {
  const form = project.productForm, regions = project.housing?.regions ?? [];
  if (!form?.shape.length || !regions.length) return null;
  const front = frontOf(form), inners = innersOf(project), boxes = new Map(regions.flatMap((r) => { const b = regionBox(r, form); return b ? [[r.id, b] as const] : []; }));
  const pieces = new Map<string, Piece[]>(regions.map((r) => [r.id, piecesOf(project, r)]));
  const split = (r: HousingRegion): [HalfId, HalfId] | null => { const j = r.join.find((x) => x.to === r.id); if (!j) return null; return /위\s?아래|윗|아랫/.test(j.detail ?? "") ? ["bottom", "top"] : ["back", "front"]; };
  // 어느 부위에 고정되는가: 이음의 글이 말한 것, 그다음은 자리로 찾은 것
  const home = new Map<string, string>();
  for (const r of regions) for (const j of r.join) if (j.to === "internal") { const t = joinTargets(project, r, j); if (!t.horn) for (const x of t.refs) if (!home.has(x.ref)) home.set(x.ref, r.id); }
  for (const [id, list] of leftoverMounts(project, regions)) for (const n of list) if (!home.has(n.ref)) home.set(n.ref, id);
  // 서보의 날개에 다는 것: 끝 조각(아래팔), 떨어진 조각(왼팔·오른팔), 부위 전체(머리)
  const bounds = (list: number[]): Box3 => { const bs = list.map((i) => shapeBox(form.shape[i])); return { min: AXES.map((k) => Math.min(...bs.map((b) => b.min[k]))) as Box3["min"], max: AXES.map((k) => Math.max(...bs.map((b) => b.max[k]))) as Box3["max"] }; };
  const carries: BodyLayout["carries"] = new Map();
  for (const r of regions) {
    const ps = pieces.get(r.id)!, horns = r.join.filter((j) => j.to === "internal").map((j) => joinTargets(project, r, j)).filter((t) => t.horn), many = ps.length > 1 && ps.every((p) => p.horn);
    for (const p of ps) if (p.joint) carries.set(p.joint.servo.ref, { region: r.id, shapes: [p.joint.shape], box: shapeBox(form.shape[p.joint.shape]) });
    if (!horns.length) continue;
    if (many) for (const p of ps) carries.set(p.horn!.ref, { region: r.id, shapes: p.shapes.filter((i) => i !== p.joint?.shape), box: bounds(p.shapes) });
    else for (const x of horns.flatMap((t) => t.refs)) if (!carries.has(x.ref) && boxes.has(r.id)) carries.set(x.ref, { region: r.id, shapes: r.shapeRefs, box: boxes.get(r.id)! });
  }
  const hubRef = inners.find((n) => n.kind === "breadboard" && home.has(n.ref)) ?? inners.find((n) => ["board", "stick"].includes(n.kind) && home.has(n.ref)), hub = hubRef ? home.get(hubRef.ref)! : null;
  const parts = new Map<string, BodyPart>();
  for (const n of inners) {
    const id = home.get(n.ref), region = regions.find((r) => r.id === id); if (!region || SMALL.has(n.kind)) continue;
    const c = AXES.map((k) => mid(n.box, k));
    const shape = region.shapeRefs.filter((i) => form.shape[i]).map((i) => { const b = shapeBox(form.shape[i]); return { i, b, d: Math.max(...AXES.map((k) => Math.max(b.min[k] - c[k], c[k] - b.max[k]))), v: AXES.reduce<number>((v, k) => v * size(b, k), 1) }; }).sort((a, b) => Math.max(0, a.d) - Math.max(0, b.d) || a.v - b.v)[0];
    if (!shape) continue;
    const part: BodyPart = { ...n, region: region.id, shape: shape.i, box: { min: [...n.box.min], max: [...n.box.max] } };
    if (n.kind === "servo") {
      const to = carries.get(n.ref)?.box;
      if (to) { const k = [...AXES].sort((a, b) => gap(to, shape.b, b) - gap(to, shape.b, a))[0]; part.shaft = { axis: k, sign: mid(to, k) >= mid(shape.b, k) ? 1 : -1 }; } else part.shaft = { axis: 2, sign: 1 };
      const rest = AXES.filter((k) => k !== part.shaft!.axis), hc = hubRef ? AXES.map((k) => mid(hubRef.box, k)) : [0, 0, 0];
      const away = (k: Axis) => { const box = hub && hub !== region.id ? boxes.get(hub)! : null; return (box ? mid(box, k) : hc[k]) - c[k] || hc[k] - c[k]; };
      const long = Math.abs(size(n.box, rest[0]) - size(n.box, rest[1])) > 2 ? (size(n.box, rest[0]) > size(n.box, rest[1]) ? rest[0] : rest[1]) : Math.abs(away(rest[0])) >= Math.abs(away(rest[1])) ? rest[0] : rest[1];
      part.lead = { axis: long, sign: away(long) >= 0 ? 1 : -1 };
    }
    const f = (form.features ?? []).find((x) => x.linkedRef === n.ref && x.kind !== "port" && ["front", "back"].includes(x.facing));
    if (f) {
      const sign = (f.facing === "front" ? front : -front) as 1 | -1, dz = f.position[2] - c[2];
      part.window = { name: f.name, dir: { axis: 1, sign }, at: [...f.position] };
      if (Math.abs(dz) >= 2) part.pins = { axis: 2, sign: dz < 0 ? 1 : -1 };
    }
    // 벽 안으로. 서보의 축 쪽 끝은 벽 밖으로 5mm 나온다(날개를 끼우는 자리)
    const wall = wallOf(region);
    for (const k of AXES) {
      const ear = part.lead?.axis === k && shape.b.max[k] - shape.b.min[k] - 2 * wall > size(part.box, k) + 9 ? 4.5 : 0, lo = shape.b.min[k] + wall + ear, hi = shape.b.max[k] - wall - ear, s = size(part.box, k); let at = part.box.min[k];
      if (part.shaft?.axis === k) at = part.shaft.sign > 0 ? shape.b.max[k] + 5 - s : shape.b.min[k] - 5;
      else if (part.window?.dir.axis === k) at = part.window.dir.sign > 0 ? hi - s : lo;
      else at = s >= hi - lo ? (lo + hi - s) / 2 : Math.min(Math.max(at, lo), hi - s);
      part.box.min[k] = at; part.box.max[k] = at + s;
    }
    parts.set(n.ref, part);
  }
  // 두 쪽이 맞닿는 자리: 가운데. 서보나 날개를 다는 자리를 가로지르면 앞(위)으로 옮겨 그것이 한쪽 조각에 온전히 들게 한다
  const seams = new Map<string, number>();
  for (const r of regions) {
    const halves = split(r), b = boxes.get(r.id); if (!halves || !b) continue;
    const k: Axis = halves[0] === "back" ? 1 : 2, up = k === 1 ? front : 1, wall = wallOf(r), m = mid(b, k), keep: Array<[number, number]> = [];
    for (const p of parts.values()) if (p.shaft) {
      const s = servoSpots(p, shapeBox(form.shape[p.shape])), grow = p.lead!.axis === k ? 5 : 0;
      if (p.region === r.id) keep.push([p.box.min[k] - grow, p.box.max[k] + grow]);
      if (carries.get(p.ref)?.region === r.id && s.k !== k) keep.push([s.horn[k] - 10, s.horn[k] + 10]);
    }
    const hit = keep.filter(([lo, hi]) => lo < m + wall * 2 + 1 && hi > m - wall * 2 - 1), far = hit.length ? Math.max(...hit.map(([lo, hi]) => (up > 0 ? hi : -lo))) + wall * 2 + 1 : null, edge = up > 0 ? b.max[k] : -b.min[k];
    seams.set(r.id, far != null && far <= edge - wall - 6 ? far * up : m);
    for (const p of parts.values()) if (p.region === r.id) { const c = mid(p.box, k), moved = seams.get(r.id) !== m, off = moved ? (c - seams.get(r.id)!) * up : ((c - mid(shapeBox(form.shape[p.shape]), k)) * up) / size(shapeBox(form.shape[p.shape]), k) - 0.2; p.half = off > 0 || (p.window && p.window.dir.sign === up && k === 1) ? halves[1] : halves[0]; }
  }
  for (const p of parts.values()) if (p.shaft && p.lead) {
    const k = p.lead.axis, tip = (s: 1 | -1): Box3 => { const b: Box3 = { min: [...p.box.min], max: [...p.box.max] }, h = p.shaft!.axis; b.min[k] = s > 0 ? p.box.max[k] : p.box.min[k] - 5; b.max[k] = b.min[k] + 5; if (p.shaft!.sign > 0) b.max[h] = b.min[h] + 7; else b.min[h] = b.max[h] - 7; return b; };
    const free = (s: 1 | -1) => { const t = tip(s); return ![...parts.values()].some((q) => q !== p && q.region === p.region && AXES.every((x) => t.min[x] < q.box.max[x] - 0.5 && t.max[x] > q.box.min[x] + 0.5)); };
    if (!free(p.lead.sign)) { if (free(-p.lead.sign as 1 | -1)) p.lead.sign = -p.lead.sign as 1 | -1; else p.drop = true; }
  }
  // 선이 지나는 길: 맞닿거나 서로 다는 부위를 따라 회로가 모인 부위까지
  const linked = (a: HousingRegion, b: HousingRegion) => { const x = boxes.get(a.id), y = boxes.get(b.id); if (!x || !y) return false; const horned = (r: HousingRegion, o: HousingRegion) => [...carries].some(([ref, c]) => c.region === r.id && home.get(ref) === o.id); return a.join.some((j) => j.to === b.id) || b.join.some((j) => j.to === a.id) || horned(a, b) || horned(b, a); };
  /** 선 구멍의 자리: 그 면의 바라는 곳에서 가장 가까운, 서보·날개·다른 부품과 겹치지 않는 곳 */
  const PLUGS: Array<readonly [number, number]> = [[14, 10], [10, 8], [9, 6], [6, 9]];
  const free = (ids: string[], k: Axis, at: Opening["at"], lim: Box3) => PLUGS.reduce<ReturnType<typeof seek>>((got, plug) => got ?? seek(ids, k, at, lim, plug), null);
  const seek = (ids: string[], k: Axis, at: Opening["at"], lim: Box3, PLUG: readonly [number, number]): { at: Opening["at"]; size: Opening["size"] } | null => {
    const [u, v] = AXES.filter((x) => x !== k), long: Axis = k === 2 ? 0 : v, sz: Opening["size"] = [0, 0, 0]; sz[u] = long === u ? PLUG[0] : PLUG[1]; sz[v] = long === v ? PLUG[0] : PLUG[1];
    const no: Box3[] = [...parts.values()].flatMap((p) => {
      const out: Box3[] = [], grow = (b: Box3, n: number): Box3 => ({ min: b.min.map((x) => x - n) as Box3["min"], max: b.max.map((x) => x + n) as Box3["max"] });
      if (ids.includes(p.region)) out.push(grow(p.box, 1));
      if (p.shaft && (ids.includes(p.region) || ids.includes(carries.get(p.ref)?.region ?? ""))) { const s = servoSpots(p, shapeBox(form.shape[p.shape])), c = s.horn, h: Box3 = { min: [...c], max: [...c] }; for (const x of AXES) { const n = x === s.k ? 12 : 10; h.min[x] -= n; h.max[x] += n; } out.push(h, ...s.ears.map((e): Box3 => { const b: Box3 = { min: [...e], max: [...e] }; for (const x of AXES) { const n = x === s.k ? 12 : 4; b.min[x] -= n; b.max[x] += n; } return b; })); }
      return out;
    });
    let best: { d: number; at: Opening["at"] } | null = null;
    for (let a = lim.min[u] + sz[u] / 2; a <= lim.max[u] - sz[u] / 2 + 0.01; a += 1) for (let b = lim.min[v] + sz[v] / 2; b <= lim.max[v] - sz[v] / 2 + 0.01; b += 1) {
      const c = [...at] as Opening["at"]; c[u] = Math.round(a * 10) / 10; c[v] = Math.round(b * 10) / 10;
      if (no.some((n) => AXES.every((x) => c[x] - (x === k ? 4 : sz[x] / 2) < n.max[x] && c[x] + (x === k ? 4 : sz[x] / 2) > n.min[x]))) continue;
      // 같은 거리면 뒤쪽(먼저 놓는 조각)
      const d = Math.hypot(c[u] - at[u], c[v] - at[v]) + c[1] * front * 0.001;
      if (!best || d < best.d - 1e-6) best = { d, at: c };
    }
    return best ? { at: best.at, size: sz } : null;
  };
  const inset = (id: string, k: Axis): Box3 => { const b = boxes.get(id)!, r = regions.find((x) => x.id === id)!, w = wallOf(r) + 1; return { min: AXES.map((x) => (x === k ? b.min[x] : b.min[x] + w)) as Box3["min"], max: AXES.map((x) => (x === k ? b.max[x] : b.max[x] - w)) as Box3["max"] }; };
  const both = (a: Box3, b: Box3): Box3 => ({ min: AXES.map((k) => Math.max(a.min[k], b.min[k])) as Box3["min"], max: AXES.map((k) => Math.min(a.max[k], b.max[k])) as Box3["max"] });
  const way = (id: string, part?: BodyPart): Opening[] => {
    if (!hub || id === hub) return [];
    const seen = new Map<string, string | null>([[id, null]]), queue = [id];
    while (queue.length && !seen.has(hub)) { const head = queue.shift()!, at = regions.find((r) => r.id === head)!; for (const r of regions) if (!seen.has(r.id) && linked(at, r)) { seen.set(r.id, at.id); queue.push(r.id); } }
    if (!seen.has(hub)) return [];
    const path: string[] = []; for (let at: string | null = hub; at; at = seen.get(at) ?? null) path.unshift(at);
    return path.slice(1).map((to, i): Opening => {
      const from = path[i], a = part && from === part.region ? shapeBox(form.shape[part.shape]) : boxes.get(from)!, b = boxes.get(to)!, k = [...AXES].sort((x, y) => gap(a, b, y) - gap(a, b, x))[0], down = mid(b, k) < mid(a, k);
      const at = AXES.map((x) => (x === k ? (down ? (a.min[k] + b.max[k]) / 2 : (a.max[k] + b.min[k]) / 2) : (Math.max(a.min[x], b.min[x]) + Math.min(a.max[x], b.max[x])) / 2)) as Opening["at"];
      const nameOf = (r: string) => regions.find((x) => x.id === r)!.name;
      // 팔처럼 작은 조각에서 몸통으로 가는 선은 몸통의 벽만 뚫는다. 위아래로 놓인 부위는 두 벽의 같은 자리를 뚫는다
      const small = k !== 2 && pieces.get(from)!.length > 1, ids = small ? [to] : [from, to], face = small ? (down ? b.max[k] : b.min[k]) : at[k], spot = free(ids, k, at.map((x, j) => (j === k ? face : x)) as Opening["at"], small ? inset(to, k) : both(inset(from, k), inset(to, k)));
      const cut = spot ? { at: spot.at, size: spot.size, in: ids } : { at, size: [0, 0, 0] as Opening["size"], in: [] };
      const low = down ? to : from, roof = k === 2 && ids.length > 1 && split(regions.find((x) => x.id === low)!) ? { roof: `${nameOf(low)} 위 구멍` } : {};
      return { from, to, axis: k, ...cut, ...roof, name: k === 2 ? `${nameOf(down ? from : to)} 바닥 구멍` : `${nameOf(size(a, 0) * size(a, 1) > size(b, 0) * size(b, 1) && regions.find((x) => x.id === from)!.shapeRefs.length < 2 ? from : to)} 옆 구멍` };
    });
  };
  const named = (sign: number) => { const x = regions.flatMap((r) => (pieces.get(r.id)!.length > 1 ? pieces.get(r.id)! : [])).filter((p) => /^(왼|오른)/.test(p.name)).find((p) => { const b = shapeBox(form.shape[p.shapes[0]]); return Math.sign(mid(b, 0)) === sign && /^왼/.test(p.name) === sign * front > 0; }); return x?.name; };
  const sideWord = (d: Dir, p?: BodyPart) => (p && d.axis === 0 && Math.abs(mid(shapeBox(form.shape[p.shape]), 0)) > size(shapeBox(form.shape[p.shape]), 0) ? (d.sign * mid(shapeBox(form.shape[p.shape]), 0) < 0 ? "몸 안쪽" : "몸 바깥쪽") : d.axis === 2 ? (d.sign > 0 ? "위" : "아래") : d.axis === 1 ? (d.sign === front ? "앞" : "뒤") : named(d.sign) ? `${named(d.sign)} 쪽` : `앞에서 볼 때 ${d.sign * front > 0 ? "오른쪽" : "왼쪽"}`);
  const placeWord = (p: BodyPart) => {
    const b = shapeBox(form.shape[p.shape]), rel = (k: Axis) => (mid(p.box, k) - mid(b, k)) / (size(b, k) / 2), x = rel(0) * front, y = rel(1) * front;
    // 그림에 적힌 쪽의 이름과 같은 말로 부른다
    const word = (s: 1 | -1, plain: string) => { const n = named(s * front); return n ? `${n} 쪽` : plain; }, side = x > 0.35 ? word(1, "오른쪽") : x < -0.35 ? word(-1, "왼쪽") : "", deep = y > 0.25 ? "앞" : y < -0.25 ? "뒤" : "";
    return side && deep ? `${side} ${deep}` : side || (deep ? `${deep}쪽 가운데` : "가운데");
  };
  return { front, parts, split, carries, seam: (r) => seams.get(r.id) ?? 0, box: (id) => boxes.get(id) ?? null, way, hub, weights: new Map(), sideWord, placeWord };
}

/** 이 부위에서 바깥 사람이 알아볼 앞쪽의 표시: 앞면의 창, 없으면 앞으로 튀어나온 도형("다리") */
export function frontSign(project: P, region: HousingRegion): string | null {
  const form = project.productForm; if (!form) return null;
  const front = frontOf(form), b = regionBox(region, form); if (!b) return null;
  const f = (form.features ?? []).find((x) => x.facing === "front" && x.kind !== "port" && AXES.every((k) => x.position[k] >= b.min[k] - 3 && x.position[k] <= b.max[k] + 3));
  if (f) return `'${f.name}'`;
  const list = region.shapeRefs.map((i) => form.shape[i]).filter(Boolean).map((s) => ({ name: s.name ?? "", y: front > 0 ? shapeBox(s).max[1] : -shapeBox(s).min[1] })), far = Math.max(...list.map((x) => x.y)), out = list.filter((x) => x.y > far - 1);
  return out.length < list.length && out[0]?.name ? out[0].name.replace(/^(왼|오른)쪽?\s?/, "") : null;
}
