import { kindOfPart, type ModelKind } from "../bench/part-models";
import { shapeBox, type Box3 } from "../housing-geom";
import type { HousingRegion, LocalProject } from "../project-types";
import { breadboardOf, breadPlan } from "./breadboard";
import { innerName, joinTargets } from "./join-targets";
import { partKind, servoPlugs } from "./wiring-words";

// 몸체 안에 들어가는 부품이 어느 부위에 고정되는지. 하우징 계획의 이음(join) 글에 나오지 않는 부품도 자리(productForm.internals)로 부위를 찾아
// 고정 단계를 하나씩 갖게 한다. 글(steps.ts)과 그림(body-stage.ts)이 같은 답을 쓴다. 계산만 한다.

type P = Pick<LocalProject, "build" | "productForm" | "housing">;
export type Inner = { ref: string; name: string; kind: ModelKind; box: Box3 };
type V3 = [number, number, number];
const gap = (a: Box3, b: Box3) => Math.max(...[0, 1, 2].map((k) => Math.max(a.min[k] - b.max[k], b.min[k] - a.max[k])));
const mid = (b: Box3): V3 => [0, 1, 2].map((k) => (b.min[k] + b.max[k]) / 2) as V3;
const holds = (b: Box3, p: V3) => [0, 1, 2].every((k) => p[k] >= b.min[k] && p[k] <= b.max[k]);
const volume = (b: Box3) => [0, 1, 2].reduce((n, k) => n * (b.max[k] - b.min[k]), 1);

export function innersOf(project: P): Inner[] {
  const comps = project.build?.blueprint.components ?? [];
  return (project.productForm?.internals ?? []).map((n) => {
    const c = comps.find((x) => x.ref === n.ref), turn = n.rotation === 90 || n.rotation === 270, s = turn ? [n.size[1], n.size[0], n.size[2]] : n.size;
    const box: Box3 = { min: [n.position[0] - s[0] / 2, n.position[1] - s[1] / 2, n.position[2]], max: [n.position[0] + s[0] / 2, n.position[1] + s[1] / 2, n.position[2] + s[2]] };
    return { ref: n.ref, name: innerName(n.label, c?.valueOrModel, c?.type).name, kind: c ? partKind(project, c.ref) : kindOfPart(n.label), box };
  });
}

/** 한 부위 안의 떨어진 조각들: 왼팔(위·아래)과 오른팔(위·아래). name은 도형 이름의 앞부분, shapes는 productForm.shape의 차례 */
/** "오른팔 위에"가 팔의 위로 읽히지 않게 조각 이름은 '위쪽'·'아래쪽'으로 부른다 */
const side = (name: string) => name.replace(/ (위|아래)$/, " $1쪽");
export type Piece = { name: string; shapes: number[]; /** 이 조각을 다는 서보(다른 부위에 든 것) */ horn?: Inner; /** 조각 안에 드는 서보와 그 날개에 다는 끝 도형 */ joint?: { servo: Inner; shape: number; name: string; stay: string } };
export function piecesOf(project: P, region: HousingRegion): Piece[] {
  const form = project.productForm; if (!form) return [];
  const list = region.shapeRefs.filter((i) => form.shape[i]).map((i) => ({ i, name: form.shape[i].name ?? "", box: shapeBox(form.shape[i]) }));
  const groups: Array<typeof list> = [];
  for (const s of list) { const near = groups.filter((g) => g.some((x) => gap(x.box, s.box) <= 3)); const merged = [...near.flat(), s]; for (const g of near) groups.splice(groups.indexOf(g), 1); groups.push(merged); }
  groups.sort((a, b) => Math.min(...a.map((x) => x.i)) - Math.min(...b.map((x) => x.i)));
  const servos = innersOf(project).filter((n) => n.kind === "servo");
  return groups.map((g) => {
    const words = g.map((x) => x.name.split(/\s+/)); let k = 0; while (words[0][k] && words.every((w) => w[k] === words[0][k])) k++;
    const name = words[0].slice(0, k).join(" ") || (groups.length > 1 ? g[0].name : region.name) || region.name;
    const inside = servos.find((s) => g.some((x) => holds(x.box, mid(s.box))));
    const horn = servos.filter((s) => s !== inside && !g.some((x) => holds(x.box, mid(s.box)))).map((s) => ({ s, d: Math.min(...g.map((x) => gap(x.box, s.box))) })).filter((x) => x.d <= 8).sort((a, b) => a.d - b.d)[0]?.s;
    const own = inside && g.find((x) => holds(x.box, mid(inside.box))), other = own && g.filter((x) => x !== own).sort((a, b) => gap(a.box, inside!.box) - gap(b.box, inside!.box))[0];
    return { name, shapes: g.map((x) => x.i), ...(horn ? { horn } : {}), ...(inside && own && other ? { joint: { servo: inside, shape: other.i, name: side(other.name), stay: side(own.name) } } : {}) };
  });
}

/** 이음의 글에 나오지 않아 따로 고정해야 하는 부품: 부위 id → 부품들. 브레드보드에 꽂힌 작은 부품은 판과 함께 움직이니 뺀다 */
export function leftoverMounts(project: P, regions: HousingRegion[]): Map<string, Inner[]> {
  const form = project.productForm, out = new Map<string, Inner[]>();
  if (!form || !project.build) return out;
  const taken = new Set<string>(), hornOf = new Map<string, string>();
  for (const r of regions) for (const j of r.join) if (j.to === "internal") { const t = joinTargets(project, r, j); for (const x of t.refs) if (t.horn) hornOf.set(x.ref, r.id); else taken.add(x.ref); }
  const comps = new Set(project.build.blueprint.components.filter((c) => c.connection !== "builtin").map((c) => c.ref));
  // 브레드보드에 꽂힌 것은 판과 함께 움직인다
  const seated = new Set(breadPlan(project)?.seats.map((s) => s.ref) ?? []);
  for (const n of innersOf(project)) {
    if (seated.has(n.ref) || taken.has(n.ref) || !comps.has(n.ref) || ["cap", "diode", "resistor", "led", "adapter"].includes(n.kind)) continue;
    const at = mid(n.box), pool = regions.flatMap((r) => r.shapeRefs.filter((i) => form.shape[i]).map((i) => ({ r, box: shapeBox(form.shape[i]) }))).filter((x) => hornOf.get(n.ref) !== x.r.id || piecesOf(project, x.r).some((p) => p.joint?.servo.ref === n.ref));
    const hit = pool.filter((x) => holds(x.box, at)).sort((a, b) => volume(a.box) - volume(b.box))[0] ?? pool.map((x) => ({ x, d: gap(x.box, n.box) })).filter((x) => x.d <= 6).sort((a, b) => a.d - b.d)[0]?.x;
    if (hit) out.set(hit.r.id, [...(out.get(hit.r.id) ?? []), n]);
  }
  return out;
}

/** 책상 회로를 몸으로 옮길 때 브레드보드·드라이버에서 떼었다가 다시 꽂을 부품. 판과 같은 부위에 드는 것은 떼지 않는다 */
export function movingParts(project: P, regions: HousingRegion[]): { servos: Array<Inner & { channel: number }>; loose: Inner[] } | null {
  const form = project.productForm; if (!form || !project.build) return null;
  const spec = breadboardOf(project); if (!spec || !breadPlan(project) || regions.length < 2) return null;
  const inners = innersOf(project), hub = inners.find((n) => n.kind === "breadboard") ?? inners.find((n) => n.kind === "board"); if (!hub) return null;
  const regionAt = (n: Inner) => regions.map((r) => ({ r, d: Math.min(...r.shapeRefs.filter((i) => form.shape[i]).map((i) => { const b = shapeBox(form.shape[i]); return holds(b, mid(n.box)) ? -1 / volume(b) - 1 : Math.max(0, gap(b, n.box)); })) })).sort((a, b) => a.d - b.d)[0]?.r.id;
  const home = regionAt(hub), plugs = servoPlugs(project);
  const away = inners.filter((n) => regionAt(n) !== home && project.build!.blueprint.nets.some((x) => x.members.some((m) => m.startsWith(`${n.ref}.`))));
  const servos = away.filter((n) => plugs.has(n.ref)).map((n) => ({ ...n, channel: plugs.get(n.ref)!.channel })), loose = away.filter((n) => !plugs.has(n.ref) && !["cap", "diode", "resistor", "adapter"].includes(n.kind));
  return servos.length + loose.length ? { servos, loose } : null;
}
