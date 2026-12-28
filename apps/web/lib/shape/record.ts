import { currentMockup, currentRecord } from "./current";
import { z } from "zod";
import { shapeBox, turnBox } from "../housing-geom";
import { solidBox, type MockupPart, type MockupSolid, type MockupSpec } from "../mockup";
import type { LocalProject, MeshRef, ShapePart } from "../project-types";

// 외형 기록(shape record): 물건의 모양을 한 군데에만 적는다.
//
// 모양이 스케치·완성품 형태·정밀 목업·하우징 계획·제작 파일·조립 가이드에 따로 적혀 있어서,
// 따로 떨어진 두 장치가 상자 하나(267×104×137mm)로 계산되는 일이 있었다. 여기서는
// - 손에 따로 잡히는 물건 하나가 몸체(body) 하나다. 장치가 둘이면 몸체도 둘이다.
// - 몸체마다 실제 치수(mm)의 껍데기와, 그 안에 놓인 부품(보드·전지·단자)과 구멍을 적는다.
// - 목업(화면), 정밀 목업(겹침 검사·STL), 출력 정보(크기·무게·시간), 조립 가이드가 이 기록을 읽는다.
//
// 좌표(mm): 몸체마다 자기 좌표를 쓴다. 원점은 바깥 바닥의 가운데, x 왼쪽(-)→오른쪽(+), y 뒤(-)→앞(+), z 위.
// 부품의 at은 그 부품의 "바닥 가운데"다(lib/mockup.ts와 같다).
// 이 파일은 브라우저도 읽는다(node 모듈을 쓰지 않는다).

export type Vec3 = [number, number, number];
export type Wall = "front" | "back" | "left" | "right";
export const WALL_LABEL: Record<Wall | "top", string> = { front: "앞", back: "뒤", left: "왼쪽", right: "오른쪽", top: "뚜껑" };

export type ItemKind = "board" | "battery" | "connector" | "display" | "sensor" | "actuator" | "other";
export const ITEM_LABEL: Record<ItemKind, string> = { board: "보드", battery: "전지", connector: "단자", display: "화면", sensor: "센서", actuator: "모터", other: "부품" };
/** 부품 둘레에 비워 둘 틈(mm)의 기본값. 전지는 부풀고 선이 지나가서 넉넉히 둔다 */
export const DEFAULT_CLEARANCE: Record<ItemKind, number> = { board: 1, battery: 1.5, connector: 0, display: 0.5, sensor: 0.5, actuator: 1, other: 0.5 };

export type ShapeItem = {
  id: string; name: string; kind: ItemKind;
  /** 놓인 그대로의 감싸는 크기 [x, y, z] */
  size: Vec3;
  /** 바닥 가운데의 자리 (몸체 좌표) */
  at: Vec3;
  basis: "measured" | "datasheet" | "assumed";
  /** 둘레에 비워 둘 틈. 없으면 종류별 기본값 */
  clearance?: number;
  /** 바깥에서 꽂거나 보거나 눌러야 하는 면. 그 벽(뚜껑)에 구멍이 있어야 한다 */
  port?: { wall: Wall | "top"; width?: number; height?: number };
  /** 회로의 부품 이름(REF)과 부품 카드 id */
  ref?: string; catalogId?: string;
};

export type ShapeOpening =
  /** 옆벽 구멍: offset은 벽 가운데에서 옆으로, bottom은 바깥 바닥에서 구멍 아랫변까지 */
  | { id: string; name: string; wall: Wall; offset: number; bottom: number; width: number; height: number }
  /** 뚜껑 구멍: x·y는 가운데 자리, width는 x쪽·depth는 y쪽 길이 */
  | { id: string; name: string; wall: "top"; x: number; y: number; width: number; depth: number };

export type ShapeShell =
  /** 속이 빈 상자. size는 뚜껑까지 포함한 바깥 크기 */
  | { kind: "box"; size: Vec3; wall: number; floor: number; radius?: number; lid: number }
  /** 속이 빈 원통. 서 있다 */
  | { kind: "cylinder"; diameter: number; height: number; wall: number; floor: number; lid: number }
  /** 올린 외형 파일(uploadId)이나 대장이 만든 조각(pieceId)이 곧 모양이다. size는 돌리기 전 그 파일의 감싸는 크기, rotation은 가운데를 축으로 x·y·z 차례로 돌리는 각도 */
  | { kind: "mesh"; uploadId?: string; pieceId?: string; size: Vec3; rotation?: Vec3 };

export type ShapeBody = {
  id: string; name: string;
  /** 이 몸체에 들어가는 장치들 (회로의 units id) */
  unitIds: string[];
  shell: ShapeShell;
  items: ShapeItem[];
  openings: ShapeOpening[];
  /** 3D 프린터로 뽑는 몸체인지. 기성품 통이나 천이면 false */
  printable: boolean;
  material?: string;
  /** 같은 것을 몇 개 만드는지 */
  count: number;
  /** 치수가 정해진 정도. sketch = 스케치에서 어림한 값 */
  basis: "design" | "sketch";
  color?: string;
};

export type ShapeRecord = { version: 1; bodies: ShapeBody[]; updatedAt: string };
/** 기록이 어디서 왔는지. record 말고는 옛 자리에서 읽어 온 어림이다 */
export type ShapeSource = "record" | "precise_mockup" | "product_form" | "none";

// ── 입력 ───────────────────────────────────────────────────────────────────

const mm = z.number().finite();
const pos = z.number().finite().min(0.1).max(5000);
const vec = z.tuple([mm, mm, mm]);
const size3 = z.tuple([pos, pos, pos]);
const id = z.string().trim().min(1).max(40).regex(/^[A-Za-z0-9_-]+$/);
const name = z.string().trim().min(1).max(60);
const WALLS = ["front", "back", "left", "right"] as const;

const ItemInput = z.object({
  id, name, kind: z.enum(["board", "battery", "connector", "display", "sensor", "actuator", "other"]).default("other"),
  size: size3, at: vec, basis: z.enum(["measured", "datasheet", "assumed"]).default("assumed"),
  clearance: z.number().min(0).max(50).optional(),
  port: z.object({ wall: z.enum([...WALLS, "top"]), width: pos.optional(), height: pos.optional() }).strict().optional(),
  ref: z.string().trim().max(40).optional(), catalogId: z.string().trim().max(80).optional()
}).strict();
const OpeningInput = z.union([
  z.object({ id, name: name.default("구멍"), wall: z.enum(WALLS), offset: mm, bottom: mm.min(0), width: pos, height: pos }).strict(),
  z.object({ id, name: name.default("구멍"), wall: z.literal("top"), x: mm, y: mm, width: pos, depth: pos }).strict()
]);
const ShellInput = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("box"), size: size3, wall: z.number().min(0.4).max(20), floor: z.number().min(0.4).max(20), radius: z.number().min(0).max(200).optional(), lid: z.number().min(0).max(20).default(0) }).strict(),
  z.object({ kind: z.literal("cylinder"), diameter: pos, height: pos, wall: z.number().min(0.4).max(20), floor: z.number().min(0.4).max(20), lid: z.number().min(0).max(20).default(0) }).strict(),
  z.object({ kind: z.literal("mesh"), uploadId: z.string().min(1).max(80).optional(), pieceId: z.string().min(1).max(80).optional(), size: size3, rotation: z.tuple([z.number().min(-360).max(360), z.number().min(-360).max(360), z.number().min(-360).max(360)]).optional() }).strict()
]);
export const BodyInput = z.object({
  id, name, unitIds: z.array(z.string().trim().min(1).max(60)).max(8).default([]),
  shell: ShellInput, items: z.array(ItemInput).max(40).default([]), openings: z.array(OpeningInput).max(24).default([]),
  printable: z.boolean().default(true), material: z.string().trim().max(40).optional(), count: z.number().int().min(1).max(50).default(1),
  basis: z.enum(["design", "sketch"]).default("design"), color: z.string().regex(/^#[0-9a-fA-F]{6}$/).optional()
}).strict();
export const ShapeRecordInput = z.object({ bodies: z.array(BodyInput).min(1).max(12) }).strict();
export type ShapeRecordInputT = z.infer<typeof ShapeRecordInput>;

/** 받은 값을 기록으로. 같은 id가 겹치면 이유를 돌려준다 */
export function buildShapeRecord(input: ShapeRecordInputT, now: string): { record?: ShapeRecord; errors: string[] } {
  const errors: string[] = [];
  const seen = new Set<string>();
  for (const b of input.bodies) {
    if (seen.has(b.id)) errors.push(`몸체 id ${b.id}가 겹쳐요.`); seen.add(b.id);
    const inner = new Set<string>();
    for (const x of [...b.items, ...b.openings]) { if (inner.has(x.id)) errors.push(`${b.name}: id ${x.id}가 겹쳐요.`); inner.add(x.id); }
    if (b.shell.kind === "mesh" && !b.shell.uploadId && !b.shell.pieceId) errors.push(`${b.name}: mesh에는 uploadId나 pieceId를 넣어 주세요.`);
    if (b.shell.kind === "box" && b.shell.lid >= b.shell.size[2]) errors.push(`${b.name}: 뚜껑 두께가 전체 높이보다 커요.`);
  }
  if (errors.length) return { errors };
  return { record: { version: 1, bodies: input.bodies as ShapeBody[], updatedAt: now }, errors };
}

// ── 치수 ───────────────────────────────────────────────────────────────────

const r1 = (n: number) => Math.round(n * 10) / 10;
/** 몸체의 바깥 크기 [x, y, z] */
export function outerSize(shell: ShapeShell): Vec3 {
  if (shell.kind === "mesh") return span(turnBox({ min: shell.size.map((v) => -v / 2) as Vec3, max: shell.size.map((v) => v / 2) as Vec3 }, shell.rotation)).map((v) => Math.round(v * 100) / 100) as Vec3;
  return shell.kind === "cylinder" ? [shell.diameter, shell.diameter, shell.height] : shell.size;
}
/** mesh 껍데기가 가리키는 파일 */
export const shellMesh = (shell: ShapeShell): MeshRef | null => (shell.kind !== "mesh" ? null : shell.pieceId ? { from: "piece", id: shell.pieceId } : shell.uploadId ? { from: "upload", id: shell.uploadId } : null);
/** 안쪽 빈 자리: 크기와 바닥 높이(z0). 올린 파일은 알 수 없어 null */
export function innerSpace(shell: ShapeShell): { size: Vec3; z0: number; round: boolean } | null {
  if (shell.kind === "mesh") return null;
  const [x, y, z] = outerSize(shell);
  return { size: [x - 2 * shell.wall, y - 2 * shell.wall, z - shell.floor - shell.lid], z0: shell.floor, round: shell.kind === "cylinder" };
}
export const sizeText = (s: Vec3) => `${r1(s[0])}×${r1(s[1])}×${r1(s[2])}mm`;

/** 몸체를 나란히 세울 자리(화면·정밀 목업용). 큰 것부터 왼쪽에, 사이를 띄운다 */
export function layoutBodies(bodies: ShapeBody[]): Record<string, Vec3> {
  const gap = Math.max(12, ...bodies.map((b) => Math.max(...outerSize(b.shell)) * 0.25));
  const total = bodies.reduce((s, b) => s + outerSize(b.shell)[0], 0) + gap * Math.max(0, bodies.length - 1);
  let x = -total / 2;
  const out: Record<string, Vec3> = {};
  for (const b of bodies) { const w = outerSize(b.shell)[0]; out[b.id] = [x + w / 2, 0, 0]; x += w + gap; }
  return out;
}

// ── 정밀 목업으로 (겹침 검사·STL·SCAD가 이 기록을 읽는 길) ───────────────────

const partId = (bodyId: string, what: string) => `${bodyId}--${what}`;
export const shellPartId = (bodyId: string) => partId(bodyId, "shell");
export const lidPartId = (bodyId: string) => partId(bodyId, "lid");

/** 몸체 하나의 껍데기·뚜껑을 정밀 목업 부위로. origin은 그 몸체를 놓을 자리 */
export function bodyHousingParts(body: ShapeBody, origin: Vec3 = [0, 0, 0]): MockupPart[] {
  const s = body.shell;
  if (s.kind === "mesh") {
    // 파일을 돌려 놓으면 감싸는 높이가 달라진다: 돌린 뒤의 바닥이 몸체 바닥에 닿게 놓는다
    const ref = shellMesh(s); if (!ref) return [];
    return [{ id: shellPartId(body.id), name: body.name, group: "housing", basis: "design", color: body.color, solids: [{ shape: "mesh", ...ref, size: s.size, at: [origin[0], origin[1], origin[2] + (outerSize(s)[2] - s.size[2]) / 2], ...(s.rotation ? { turn: s.rotation } : {}) }] }];
  }
  const [ox, oy, oz] = origin;
  const parts: MockupPart[] = [];
  const side = body.openings.filter((o): o is Extract<ShapeOpening, { offset: number }> => o.wall !== "top");
  const top = body.openings.filter((o): o is Extract<ShapeOpening, { wall: "top" }> => o.wall === "top");
  const [x, y, z] = outerSize(s);
  const trayH = z - s.lid;
  if (s.kind === "box") {
    parts.push({ id: shellPartId(body.id), name: `${body.name} 몸통`, group: "housing", basis: "design", color: body.color,
      solids: [{ shape: "hollowBox", size: [x, y, trayH], at: [ox, oy, oz], wall: s.wall, floor: s.floor, ...(s.radius ? { radius: s.radius } : {}), openings: side.map((o) => ({ wall: o.wall, offset: o.offset, bottom: o.bottom, width: o.width, height: o.height })) }] });
  } else {
    // 원통은 겉 원기둥에서 속을 파낸다. 옆 구멍은 벽을 뚫는 상자로 낸다.
    const cuts: NonNullable<MockupPart["cuts"]> = [{ shape: "cylinder", diameter: s.diameter - 2 * s.wall, length: trayH, at: [ox, oy, oz + s.floor] }];
    for (const o of side) {
      const along = o.wall === "front" || o.wall === "back";
      const sign = o.wall === "front" || o.wall === "right" ? 1 : -1;
      const reach = s.diameter / 2;
      cuts.push({ shape: "box", size: along ? [o.width, reach, o.height] : [reach, o.width, o.height], at: along ? [ox + o.offset, oy + sign * reach / 2, oz + o.bottom] : [ox + sign * reach / 2, oy + o.offset, oz + o.bottom] });
    }
    parts.push({ id: shellPartId(body.id), name: `${body.name} 몸통`, group: "housing", basis: "design", color: body.color, solids: [{ shape: "cylinder", diameter: s.diameter, length: trayH, at: [ox, oy, oz] }], cuts });
  }
  if (s.lid > 0) {
    const lid: MockupSolid = s.kind === "box" ? { shape: "box", size: [x, y, s.lid], at: [ox, oy, oz + trayH], ...(s.radius ? { radius: s.radius } : {}) } : { shape: "cylinder", diameter: s.diameter, length: s.lid, at: [ox, oy, oz + trayH] };
    parts.push({ id: lidPartId(body.id), name: `${body.name} 뚜껑`, group: "housing", basis: "design", color: body.color, solids: [lid], explode: [0, 0, Math.max(20, z * 0.6)],
      cuts: top.map((o) => ({ shape: "box" as const, size: [o.width, o.depth, s.lid + 1] as Vec3, at: [ox + o.x, oy + o.y, oz + trayH - 0.5] as Vec3 })) });
  }
  return parts;
}

/** 기록 전체를 정밀 목업 한 장으로. 몸체는 서로 띄워 놓는다(한 상자로 뭉치지 않는다) */
export function toMockupSpec(record: ShapeRecord, title = "외형 기록"): MockupSpec {
  const place = layoutBodies(record.bodies);
  const parts: MockupPart[] = [];
  const mates: Array<[string, string]> = [];
  for (const body of record.bodies) {
    const o = place[body.id];
    const housing = bodyHousingParts(body, o);
    parts.push(...housing);
    if (housing.length === 2) mates.push([housing[0].id, housing[1].id]);
    for (const item of body.items) {
      parts.push({ id: partId(body.id, item.id), name: item.name, group: "measured", basis: item.basis, ...(item.catalogId ? { catalogId: item.catalogId } : {}), solids: [{ shape: "box", size: item.size, at: [o[0] + item.at[0], o[1] + item.at[1], o[2] + item.at[2]] }], explode: [0, 0, Math.max(10, outerSize(body.shell)[2] * 0.3)] });
    }
  }
  return { title, summary: record.bodies.map((b) => `${b.name} ${sizeText(outerSize(b.shell))}`).join(" · "), parts, mates, updatedAt: record.updatedAt };
}

/** 완성품 형태(ShapePart[])로. 하우징 계획이 가리키는 도형 목록을 이 기록에서 만든다: 몸체마다 도형 하나 */
export function toProductShape(record: ShapeRecord): ShapePart[] {
  const place = layoutBodies(record.bodies);
  return record.bodies.map((b) => {
    const mesh = shellMesh(b.shell), at = place[b.id], turn = b.shell.kind === "mesh" ? b.shell.rotation : undefined;
    if (mesh && b.shell.kind === "mesh") return { name: b.name, primitive: "box" as const, size: b.shell.size, position: [at[0], at[1], at[2] + (outerSize(b.shell)[2] - b.shell.size[2]) / 2] as Vec3, mesh, ...(turn ? { rotation: turn } : {}), ...(b.color ? { color: b.color } : {}) };
    return { name: b.name, primitive: b.shell.kind === "cylinder" ? "cylinder" as const : "box" as const, size: outerSize(b.shell), position: place[b.id], ...(b.color ? { color: b.color } : {}) };
  });
}

/** 조립 가이드가 읽는 줄: 몸체마다 무엇이 어디에 들어가는지 */
export function assemblyBrief(record: ShapeRecord): Array<{ bodyId: string; name: string; size: string; unitIds: string[]; put: Array<{ name: string; where: string }>; openings: string[] }> {
  return record.bodies.map((b) => {
    const [x, y] = outerSize(b.shell);
    const where = (i: ShapeItem) => {
      const lr = Math.abs(i.at[0]) < x * 0.15 ? "가운데" : i.at[0] < 0 ? "왼쪽" : "오른쪽";
      const fb = Math.abs(i.at[1]) < y * 0.15 ? "" : i.at[1] < 0 ? " 뒤" : " 앞";
      return `${lr}${fb} · 바닥에서 ${r1(i.at[2])}mm`;
    };
    return { bodyId: b.id, name: b.name, size: sizeText(outerSize(b.shell)), unitIds: b.unitIds, put: b.items.map((i) => ({ name: i.name, where: where(i) })), openings: b.openings.map((o) => `${WALL_LABEL[o.wall]} ${o.name}`) };
  });
}

// ── 옛 자리에서 읽어 오기 ───────────────────────────────────────────────────

type B3 = { min: Vec3; max: Vec3 };
const span = (b: B3): Vec3 => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
const join = (a: B3, b: B3): B3 => ({ min: [Math.min(a.min[0], b.min[0]), Math.min(a.min[1], b.min[1]), Math.min(a.min[2], b.min[2])], max: [Math.max(a.max[0], b.max[0]), Math.max(a.max[1], b.max[1]), Math.max(a.max[2], b.max[2])] });
const near = (a: B3, b: B3, gap: number) => [0, 1, 2].every((k) => a.min[k] <= b.max[k] + gap && b.min[k] <= a.max[k] + gap);

/** 서로 닿은 것끼리 묶는다. 떨어져 있으면 다른 몸체다 */
export function clusterBoxes(boxes: B3[], gap = 1): number[][] {
  const parent = boxes.map((_, i) => i);
  const find = (i: number): number => (parent[i] === i ? i : (parent[i] = find(parent[i])));
  for (let i = 0; i < boxes.length; i++) for (let j = i + 1; j < boxes.length; j++) if (near(boxes[i], boxes[j], gap)) parent[find(i)] = find(j);
  const groups = new Map<number, number[]>();
  boxes.forEach((_, i) => { const r = find(i); groups.set(r, [...(groups.get(r) ?? []), i]); });
  return [...groups.values()];
}

const partBounds = (p: MockupPart): B3 => p.solids.map(solidBox).reduce(join);
const slug = (i: number) => `body${i + 1}`;
const DEFAULT_WALL = 2;
/** 이보다 얇게 튀어나온 것은 몸체가 아니라 겉의 무늬로 본다(mm) */
const SURFACE_MM = 1.5;

function fromMockup(spec: MockupSpec, units: string[], now: string): ShapeRecord | null {
  const housing = spec.parts.filter((p) => p.group === "housing" && p.solids.length);
  if (!housing.length) return null;
  const hb = housing.map(partBounds);
  const groups = clusterBoxes(hb).map((g) => ({ parts: g.map((i) => housing[i]), box: g.map((i) => hb[i]).reduce(join) })).sort((a, b) => a.box.min[0] - b.box.min[0]);
  const measured = spec.parts.filter((p) => p.group === "measured" && p.solids.length).map((p) => ({ part: p, box: partBounds(p) }));
  const bodies: ShapeBody[] = groups.map((g, gi) => {
    const hollow = g.parts.flatMap((p) => p.solids).filter((s): s is Extract<MockupSolid, { shape: "hollowBox" }> => s.shape === "hollowBox").sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1])[0];
    const [sx, sy, sz] = span(g.box);
    const origin: Vec3 = hollow ? hollow.at : [(g.box.min[0] + g.box.max[0]) / 2, (g.box.min[1] + g.box.max[1]) / 2, g.box.min[2]];
    const lid = hollow ? Math.max(0, r1(g.box.max[2] - (hollow.at[2] + hollow.size[2]))) : 0;
    const shell: ShapeShell = hollow ? { kind: "box", size: [hollow.size[0], hollow.size[1], hollow.size[2] + lid], wall: hollow.wall, floor: hollow.floor, ...(hollow.radius ? { radius: hollow.radius } : {}), lid } : { kind: "box", size: [sx, sy, sz], wall: DEFAULT_WALL, floor: DEFAULT_WALL, lid: 0 };
    const inside = measured.filter((m) => { const c = [0, 1, 2].map((k) => (m.box.min[k] + m.box.max[k]) / 2); return [0, 1, 2].every((k) => c[k] >= g.box.min[k] - 0.5 && c[k] <= g.box.max[k] + 0.5); });
    return {
      id: slug(gi), name: g.parts[0].name.replace(/\s*(몸통|바닥|뚜껑|케이스)$/, "") || `몸체 ${gi + 1}`, unitIds: groups.length === units.length ? [units[gi]] : [], shell,
      items: inside.map((m, i) => ({ id: `item${i + 1}`, name: m.part.name, kind: guessKind(m.part.name), size: span(m.box).map(r1) as Vec3, at: [r1((m.box.min[0] + m.box.max[0]) / 2 - origin[0]), r1((m.box.min[1] + m.box.max[1]) / 2 - origin[1]), r1(m.box.min[2] - origin[2])], basis: m.part.basis === "measured" ? "measured" : m.part.basis === "datasheet" ? "datasheet" : "assumed", ...(m.part.catalogId ? { catalogId: m.part.catalogId } : {}) })),
      openings: (hollow?.openings ?? []).map((o, i) => ({ id: `open${i + 1}`, name: "구멍", ...o })),
      printable: true, count: 1, basis: hollow ? "design" : "sketch"
    };
  });
  return { version: 1, bodies, updatedAt: spec.updatedAt ?? now };
}

export function guessKind(name: string): ItemKind {
  if (/BAT|배터리|전지|LiPo|리튬|18650|cell/i.test(name)) return "battery";
  if (/USB|단자|커넥터|잭|jack|connector|포트/i.test(name)) return "connector";
  if (/OLED|LCD|화면|디스플레이|display|screen/i.test(name)) return "display";
  if (/모터|서보|servo|motor/i.test(name)) return "actuator";
  if (/센서|sensor/i.test(name)) return "sensor";
  if (/보드|board|ESP|Arduino|아두이노|Pico|피코|라즈베리|Raspberry|PCB|기판/i.test(name)) return "board";
  return "other";
}

function fromForm(shape: ShapePart[], units: string[], now: string, pieces?: Array<{ name: string; shapes: number[] }>): ShapeRecord | null {
  if (!shape.length) return null;
  const boxes: B3[] = shape.map(shapeBox);
  // 뽑을 조각이 정해져 있으면 그 조각대로 나눈다. 닿은 것끼리 묶으면 몸통이 받침에 묻혀 이름도 수도 만들기와 달라진다
  const owned = (pieces ?? []).filter((p) => p.shapes.length && p.shapes.every((i) => boxes[i]));
  const sets: Array<{ idx: number[]; name?: string }> = owned.length > 1 ? [...owned.map((p) => ({ idx: p.shapes, name: p.name })), ...boxes.flatMap((_, i) => (owned.some((p) => p.shapes.includes(i)) ? [] : [{ idx: [i] }]))] : clusterBoxes(boxes).map((idx) => ({ idx }));
  const groups = sets.map((g) => ({ ...g, box: g.idx.map((i) => boxes[i]).reduce(join) })).sort((a, b) => a.box.min[0] - b.box.min[0]);
  const bodies: ShapeBody[] = groups.map((g, gi) => {
    const main = g.idx.map((i) => shape[i]).sort((a, b) => b.size[0] * b.size[1] * b.size[2] - a.size[0] * a.size[1] * a.size[2])[0];
    // 겉에 얇게 붙은 표시(바람 구멍 무늬, 단자 테두리)는 크기에 넣지 않는다: 케이스 35mm에 1mm짜리 무늬가 붙어 36mm로 보였다
    const s = span(g.box).map((v, k) => r1(v - main.size[k] <= SURFACE_MM ? main.size[k] : v)) as Vec3;
    const round = g.idx.length === 1 && main.primitive === "cylinder";
    const wall = Math.min(DEFAULT_WALL, Math.min(s[0], s[1], s[2]) / 4);
    const mesh = g.idx.length === 1 ? main.mesh : undefined;
    return { id: slug(gi), name: g.name || main.name || `몸체 ${gi + 1}`, unitIds: groups.length === units.length ? [units[gi]] : [], shell: mesh ? { kind: "mesh", ...(mesh.from === "piece" ? { pieceId: mesh.id } : { uploadId: mesh.id }), size: main.size, ...(main.rotation ? { rotation: main.rotation } : {}) } : round ? { kind: "cylinder", diameter: Math.min(s[0], s[1]), height: s[2], wall, floor: wall, lid: 0 } : { kind: "box", size: s, wall, floor: wall, lid: 0 }, items: [], openings: [], printable: true, count: 1, basis: "sketch", ...(main.color && /^#[0-9a-fA-F]{6}$/.test(main.color) ? { color: main.color } : {}) };
  });
  return { version: 1, bodies, updatedAt: now };
}

type ShapeHolder = Partial<Pick<LocalProject, "preciseMockup" | "productForm" | "build" | "shapeRecord" | "revision">>;

/** 프로젝트의 외형 기록. 따로 저장한 기록이 없으면 옛 자리(정밀 목업 → 완성품 형태)에서 읽어 오되, 떨어진 덩어리는 몸체를 나눈다 */
export function shapeRecordOf(project: ShapeHolder, now = new Date().toISOString(), /** 뽑을 조각(lib/housing-body.ts wholePieces) */ pieces?: Array<{ name: string; shapes: number[] }>): { record: ShapeRecord | null; source: ShapeSource } {
  const saved = currentRecord(project), mockup = currentMockup(project);
  if (saved) return { record: saved, source: "record" };
  const units = (project.build?.blueprint?.units ?? []).map((u) => u.id);
  const precise = mockup ? fromMockup(mockup, units, now) : null;
  if (precise) return { record: precise, source: "precise_mockup" };
  const form = project.productForm && !project.productForm.partsOnly ? fromForm(project.productForm.shape, units, project.productForm.updatedAt ?? now, pieces) : null;
  if (form) return { record: form, source: "product_form" };
  return { record: null, source: "none" };
}
