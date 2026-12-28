import { buildKit, regionOf, spreadOut, type BuildBench } from "../bench/from-build";
import { guideToKit } from "../bench/from-guide";
import type { BenchLabel } from "../bench/labels";
import type { BenchKit, BenchOp, BenchPart, BenchStep } from "../bench/types";
import { findCard, type PartCard } from "../parts/catalog";
import { backPadOf, resolvePin } from "../parts/rules";
import wokwiSizes from "../parts/wokwi-pins.json";
import type { LocalProject } from "../project-types";
import { isWearable } from "../scope";
import { KNOWN_KINDS, WIRE_HEX } from "./diagram";
import type { ComputerRole, GuideConnection, GuidePin, GuideStep, StepKind, WireColor } from "./types";
import { partKind } from "./wiring-words";
import { computerPlan } from "./computer";
import { computerStage, DEFAULT_CASE, PI5, type CaseSize, type ComputerView, type Stage, type StageInput } from "../bench/computer-models";
import { bodyStage } from "./body-stage";
import { bodyLines, mountedBy } from "./body-lines";
import { wireStages } from "./wire-stage";

// 만들기 단계 → 3D 장면.
//
// 만들기 탭의 단계는 서버가 회로 기록에서 다시 만든다(제목을 고치고, 선을 한 가닥씩 나누고, 확인 단계를 끼운다).
// 그래서 조립 책상의 단계와 번호로 맞추지 않는다. 단계가 '무엇을 잇는지'(connections·parts·check)에서
// 책상 단계를 그 자리에서 짓는다: 한 만들기 단계 = 한 책상 단계. 번호가 밀리거나 단계가 빠져도 그림이 어긋나지 않는다.
//
// 부품 자리는 조립 가이드(set_assembly_guide)가 있으면 그 좌표를 쓰고, 없으면 실제 크기로 나란히 놓는다.
// 계산만 한다(three 없음). 그리는 것은 app/build-guide/step-scene.tsx.

type P = Pick<LocalProject, "id" | "name" | "build" | "assembly" | "buildPlan" | "housing" | "productForm" | "scope"> & Partial<Pick<LocalProject, "concepts" | "unitSetup">>;

/** 이 단계를 무엇으로 보여 주는지 */
export type SceneKind =
  | "layout"   // 부품을 늘어놓고 이름을 단다
  | "wiring"   // 이번에 잇는 선과 두 핀
  | "placing"  // 이번에 놓는 부품
  | "probe"    // 리드를 대는 두 자리
  | "power"    // 다 이어진 회로에서 보드
  | "body"     // 하우징에 넣기·덮기 (외형 3D)
  | "worn"     // 몸에 찬 모습
  | "computer" // 리눅스 컴퓨터 조립: 보드·케이스·카드·전원을 실제 모양으로 (lib/bench/computer-models)
  | "howto"    // 노트북에서 하는 단계: 번호 붙은 따라 하기 카드
  | "picture"; // 그림 한 장 (코드 올리기·동작 확인·출력·기다리기)

export type FlatPart = { ref: string; label: string; x: number; y: number; width: number; height: number; catalogId?: string; rotation?: number; color?: string; pins?: Array<{ name: string; x: number; y: number }> };
export type FlatWire = { from: string; to: string; stroke: string; fresh: boolean };

export type StepScene = {
  stepId: string;
  kind: SceneKind;
  /** 책상 장면의 단계 번호. 책상으로 보이지 않는 단계면 null */
  bench: number | null;
  /** 이 단계에서 빛나는 부품 (나머지는 흐리게) */
  focus: string[];
  /** 이 단계에서 짚는 핀: 보드에 인쇄된 이름 그대로 */
  pins: Array<{ anchor: string; partName: string; label: string }>;
  /** 책상 위 이름표 */
  labels: BenchLabel[];
  /** 평면 그림(3D를 못 쓸 때): 이 단계까지 놓인 부품과 선 */
  flat: { placed: string[]; fresh: string[]; wires: FlatWire[]; activePins: string[] } | null;
  /** 짚는 핀 가운데 자리를 몰라 어림으로 놓은 부품의 이름. 그림 밑에 '글자로 찾아요'라고 적는다 */
  approx?: string[];
  /** 하우징 단계: 어느 부위인지 */
  regionId?: string;
  /** 리눅스 컴퓨터 조립 단계: 무엇을 어떻게 보일지 */
  computer?: StageInput;
  /** 도형 장면: 몸체 조립(body-stage.ts), 빵판·케이블·전원·코드·확인·착용(wire-stage.ts) */
  stage?: Stage;
  /** 줄마다 다른 그림(글의 줄과 같은 차례). 없으면 stage 한 장 */
  stages?: Array<Stage | null>;
};

export type BuildScene = {
  kit: BenchKit | null;
  steps: Record<string, StepScene>;
  /** 평면 그림의 받침과 부품 자리 */
  board: { base: { kind: string; width: number; height: number }; parts: FlatPart[] } | null;
  /** 몸에 차는 물건인지 */
  wearable: boolean;
  /** 하우징에 들어가는 부품(실제 크기 mm: 가로·세로·높이). 외형 기록에 부품 자리가 없을 때 넣어 보인다 */
  inner: InnerPart[];
  /** 외형 기록이 없을 때 몸체 단계를 보일 책상 장면(하우징 계획의 도형을 씌운다). lib/bench/from-build */
  alt: BuildBench | null;
};
export type InnerPart = { ref: string; name: string; kind: "board" | "battery" | "connector" | "display" | "sensor" | "actuator" | "other"; size: [number, number, number] };

type BodyLike = { id: string; shell: { kind: string; size?: [number, number, number]; diameter?: number; height?: number; wall?: number; floor?: number }; items: unknown[] };
/**
 * 외형 기록에 부품 자리가 하나도 없으면(스케치에서 만든 기록) 회로의 부품을 가장 넓은 몸체 바닥에 실제 크기로 늘어놓는다.
 * 자리는 어림이다. 정밀 목업이 있으면 그 자리를 그대로 쓴다(이 함수는 아무것도 바꾸지 않는다).
 */
export function withInnerParts<R extends { bodies: BodyLike[] }>(record: R, inner: InnerPart[]): R {
  if (!inner.length || record.bodies.some((b) => b.items.length)) return record;
  const floorOf = (b: BodyLike): [number, number] => (b.shell.kind === "cylinder" ? [(b.shell.diameter ?? 0) * 0.7, (b.shell.diameter ?? 0) * 0.7] : [b.shell.size?.[0] ?? 0, b.shell.size?.[1] ?? 0]);
  const tall = (b: BodyLike) => (b.shell.kind === "cylinder" ? b.shell.height ?? 0 : b.shell.size?.[2] ?? 0);
  // 납작한 판(뚜껑·받침)이 아니라 속이 있는 몸체에 넣는다
  const host = [...record.bodies].sort((a, b) => tall(b) * floorOf(b)[0] * floorOf(b)[1] - tall(a) * floorOf(a)[0] * floorOf(a)[1])[0];
  if (!host) return record;
  const wall = host.shell.wall ?? 2;
  const [fw, fd] = floorOf(host).map((v) => Math.max(10, v - wall * 2));
  const gap = 2;
  // 큰 것부터 줄을 채운다
  const sorted = [...inner].sort((a, b) => b.size[0] * b.size[1] - a.size[0] * a.size[1]);
  const rows: Array<{ parts: InnerPart[]; w: number; d: number }> = [];
  for (const part of sorted) {
    const row = rows[rows.length - 1];
    if (row && row.w + gap + part.size[0] <= fw) { row.parts.push(part); row.w += gap + part.size[0]; row.d = Math.max(row.d, part.size[1]); }
    else rows.push({ parts: [part], w: part.size[0], d: part.size[1] });
  }
  const depth = rows.reduce((n, r) => n + r.d, 0) + gap * (rows.length - 1);
  // 바닥보다 크면 한 층 위로 쌓는다(겹쳐 놓이는 물건: 화면 달린 보드 아래의 모터처럼)
  const k = Math.min(1, fd / Math.max(depth, 1));
  let y = -Math.min(depth, fd) / 2;
  const items = rows.flatMap((row, ri) => {
    let x = -row.w / 2;
    const out = row.parts.map((part) => {
      const at: [number, number, number] = [Math.round((x + part.size[0] / 2) * 10) / 10, Math.round((y + (row.d * k) / 2) * 10) / 10, (host.shell.floor ?? wall) + (k < 1 ? ri * 2 : 0)];
      x += part.size[0] + gap;
      return { id: `in-${part.ref}`, name: part.name, kind: part.kind, size: part.size, at, basis: "assumed" as const, ref: part.ref };
    });
    y += (row.d + gap) * k;
    return out;
  });
  return { ...record, bodies: record.bodies.map((b) => (b.id === host.id ? { ...b, items } : b)) };
}

export const wireHex = (c: WireColor) => WIRE_HEX[c] ?? "#e0b024";

const BASE = "BASE";
const anchorOf = (p: GuidePin) => `${p.ref}.${p.pin}`;
// 이름표는 단계의 글과 같은 말로 쓴다: "ESP32 VIN" (글은 부품의 짧은 이름 + 보드에 인쇄된 핀 이름)
const pinLine = (p: GuidePin) => (p.lead ? `${p.partName} ${LEAD_KO[p.label.toUpperCase()] ?? p.label} 선` : `${p.partName}${/\d$/.test(p.partName) && /^\d/.test(p.label) ? " ·" : ""} ${p.label}`);
const LEAD_KO: Record<string, string> = { RED: "빨간", 빨강: "빨간", BLK: "검은", BLACK: "검은", 검정: "검은", WHT: "흰", WHITE: "흰", 흰색: "흰", GRN: "초록", GREEN: "초록", 초록: "초록", YEL: "노란", YELLOW: "노란", 노랑: "노란", BLU: "파란", BLUE: "파란", 파랑: "파란" };

/** 컴퓨터 조립의 일 → 3D로 보일 모습. 노트북에서 하는 일은 3D가 아니다 */
export const ROLE_VIEW: Partial<Record<ComputerRole, ComputerView>> = { layout: "layout", insert_card: "card", seat_board: "seat", fan_cable: "fan", close_lid: "lid", power: "power" };

/** 케이스 크기: 완성품 형태에 적힌 가장 큰 상자가 보드를 담을 만하면 그것, 아니면 어림 */
export function caseSizeOf(project: Pick<LocalProject, "productForm">): CaseSize {
  const box = [...(project.productForm?.shape ?? [])].filter((s) => s.primitive === "box").sort((a, b) => b.size[0] * b.size[1] * b.size[2] - a.size[0] * a.size[1] * a.size[2])[0];
  if (!box) return DEFAULT_CASE;
  const [w, d] = box.size[0] >= box.size[1] ? [box.size[0], box.size[1]] : [box.size[1], box.size[0]];
  const h = box.size[2];
  return w >= PI5.width + 4 && w <= 150 && d >= PI5.depth + 4 && d <= 110 && h >= 22 && h <= 80 ? { width: w, depth: d, height: h } : DEFAULT_CASE;
}

/** 단계 종류 → 장면 종류. 단계 자료가 덜 차 있어도(다른 쪽에서 고치는 중) 그림 한 장으로 물러난다 */
export function sceneKindOf(step: Pick<GuideStep, "kind"> & Partial<Pick<GuideStep, "connections" | "parts" | "check" | "phase" | "title" | "action">>, o: { wearable?: boolean; /** 몸 위에 올려 본 스케치가 있다 */ worn?: boolean; known?: (ref: string) => boolean } = {}): SceneKind {
  const known = o.known ?? (() => true);
  const role = (step as { role?: ComputerRole }).role;
  if (!role && (step as { howto?: unknown }).howto) return "howto";
  if (role) return ROLE_VIEW[role] ? "computer" : (step as { howto?: unknown }).howto ? "howto" : "picture";
  const connections = (step.connections ?? []).filter((c) => known(c.from.ref) && known(c.to.ref));
  const parts = (step.parts ?? []).filter((p) => known(p.ref));
  const kind: StepKind = step.kind;
  if (kind === "prepare") return parts.length ? "layout" : "picture";
  // 몸에 차는 물건을 '차는' 단계는 찬 모습을 먼저 보인다
  if (o.wearable && o.worn && (kind === "housing" || kind === "close" || step.phase === "body") && /차고|차요|착용|차 봐|채워|두르고|둘러/.test(`${step.title ?? ""} ${step.action ?? ""}`)) return "worn";
  if (kind === "housing" || kind === "close") return "body";
  // 달그락이 쓴 몸체 조립 단계(둘째 걸음)에서 선을 잇지 않는 것은 몸체에 넣고 덮는 일이다
  if (step.phase === "body" && kind === "place" && !connections.length) return "body";
  if (kind === "tryout") return o.wearable ? "worn" : "picture";
  if (kind === "wire" || kind === "solder") return connections.length ? "wiring" : "picture";
  if (kind === "place") return connections.length ? "wiring" : parts.length ? "placing" : "picture";
  if (kind === "check") {
    const probes = (step.check?.probes ?? []).filter((x) => known(x.a.ref) && known(x.b.ref));
    if (probes.length) return "probe";
    if (step.check?.how === "power_on" && parts.length) return "power";
    return "picture";
  }
  // 종류를 자유롭게 적은 단계: 이을 선이나 다룰 부품이 있으면 그것을 보인다
  if (!KNOWN_KINDS.has(kind)) return connections.length ? "wiring" : parts.length ? "placing" : "picture";
  return "picture";
}

export type Renderer = "bench" | "flat" | "body" | "computer" | "howto" | "picture";
/** 무엇으로 그릴지: 3D가 안 되면 같은 강조의 평면 그림, 그것도 없으면 그림 한 장. 빈 자리는 없다 */
export function pickRenderer(scene: (Pick<StepScene, "kind" | "bench" | "flat"> & Partial<Pick<StepScene, "stage">>) | null | undefined, env: { webgl: boolean; hasKit: boolean; hasShape: boolean }): Renderer {
  if (!scene) return "picture";
  // 몸체 단계에 부위·부품 장면이 있으면 그것으로 그린다(모든 단계가 같은 상자로 보이지 않게)
  // 빵판·케이블·전원·코드·써 보기 단계의 도형 장면(wire-stage.ts)도 같은 렌더러가 그린다
  if (scene.stage && env.webgl) return "computer";
  if (scene.kind === "body" || scene.kind === "worn") return env.webgl && env.hasShape ? "body" : "picture";
  if (scene.kind === "computer") return env.webgl ? "computer" : "picture";
  if (scene.kind === "howto") return "howto";
  if (scene.kind === "picture") return "picture";
  if (env.webgl && env.hasKit && scene.bench != null) return "bench";
  return scene.flat ? "flat" : "picture";
}

// ── 부품 자리 ──────────────────────────────────────────────────────────────

type Laid = FlatPart & { card: PartCard | null; w: number; h: number; rough: boolean };

const sizeOf = (card: PartCard | null): [number, number] | null => {
  const tag = card?.renderer.type === "wokwi" ? card.renderer.ref.replace(/^wokwi-/, "") : null;
  const size = tag ? (wokwiSizes as Record<string, { widthMm: number; heightMm: number }>)[tag] : null;
  if (size) return [size.widthMm, size.heightMm];
  const d = card?.dimensionsMm;
  return d && d[0] > 0 && d[1] > 0 ? [d[0], d[1]] : null;
};

/**
 * 카드에 자리가 없는 핀을 놓을 곳. 자리를 모르는 핀을 비워 두면 선이 모두 부품 한가운데로 간다: 위쪽 가장자리에 핀마다 한 자리씩 준다.
 * 모듈은 카드에 적힌 핀을 그 차례로 모두 놓는다(이번 회로가 쓰는 차례로 놓으면 SDA와 SCL이 뒤바뀐다). 그래도 어림이라 그림 밑에 글자로 찾으라고 적는다(StepScene.approx)
 */
function guessPins(card: PartCard | null, used: string[], w: number, h: number): Array<{ name: string; x: number; y: number }> {
  const known = (n: string) => { const cp = resolvePin(card, n); return !!cp && cp.xMm != null && cp.yMm != null; }, canon = (n: string) => resolvePin(card, n)?.name ?? n;
  const missing = used.filter((n) => !backPadOf(card, n) && !known(n)); if (!missing.length) return [];
  const row = card && card.type !== "board" && card.pins.length <= 12 ? card.pins.map((p) => p.name).filter((n) => !known(n)) : [];
  const slots = [...row, ...missing.map(canon).filter((n, i, l) => !row.includes(n) && l.indexOf(n) === i)];
  return missing.map((name) => ({ name, x: ((slots.indexOf(canon(name)) + 0.5) * w) / slots.length, y: Math.min(2, h / 4) }));
}

/** 조립 가이드가 없을 때: 보드를 왼쪽에 두고 나머지를 오른쪽에 실제 크기로 세로로 늘어놓는다 */
function autoLayout(project: P, usedPins: Map<string, Set<string>>): { base: BuildScene["board"] & {}; laid: Laid[] } | null {
  const components = project.build?.blueprint.components ?? [];
  if (!components.length) return null;
  const sized = components.map((c) => {
    // 값만 적힌 저항(330Ω)은 카드가 없어도 저항 모양으로 보인다: 초록 기판이 아니다
    const card = findCard(c.catalogId) ?? (!c.catalogId && partKind(project, c.ref) === "resistor" ? findCard("resistor") : null);
    // 실제 크기: 부품 카드 → 완성품 형태에 적어 둔 안쪽 부품 치수 → 없으면 어림
    const inner = project.productForm?.internals?.find((i) => i.ref === c.ref)?.size;
    const real = sizeOf(card) ?? (inner && inner[0] > 0 && inner[1] > 0 ? [inner[0], inner[1]] as [number, number] : null);
    const board = card?.type === "board" || c.type === "board";
    const [w, h] = real ?? (board ? [52, 26] : [24, 18]);
    return { c, card, w, h, board, rough: !real };
  });
  const boards = sized.filter((s) => s.board), rest = sized.filter((s) => !s.board);
  const M = 10, GAP = 12;
  const laid: Laid[] = [];
  let y = M, boardW = 0;
  const put = (s: (typeof sized)[number], x: number, yy: number) => {
    // 핀 자리: 부품 카드에 있으면 그대로. 없으면 위쪽 가장자리에 고르게 놓는다(이름은 인쇄된 그대로, 자리는 대략)
    const pins = guessPins(s.card, [...(usedPins.get(s.c.ref) ?? [])], s.w, s.h);
    laid.push({ ref: s.c.ref, label: (s.card?.id === "resistor" ? s.c.valueOrModel : s.card?.model ?? s.c.valueOrModel) ?? s.c.ref, x, y: yy, width: s.w, height: s.h, w: s.w, h: s.h, card: s.card, rough: s.rough, ...(s.c.catalogId ? { catalogId: s.c.catalogId } : {}), ...(pins.length ? { pins } : {}) });
  };
  for (const b of boards) { put(b, M, y); y += b.h + GAP; boardW = Math.max(boardW, b.w); }
  const colH = Math.max(y - GAP - M, 96);
  let x = M + boardW + (boards.length ? 30 : 0), colW = 0; y = M;
  for (const r of rest) {
    if (y > M && y + r.h > M + colH) { x += colW + GAP * 1.5; y = M; colW = 0; }
    put(r, x, y); y += r.h + GAP; colW = Math.max(colW, r.w);
  }
  const width = Math.max(...laid.map((p) => p.x + p.w)) + M, height = Math.max(...laid.map((p) => p.y + p.h)) + M;
  return { base: { base: { kind: "canvas", width, height }, parts: laid }, laid };
}

const localPin = (p: Laid, pin: string): [number, number] | null => {
  const cp = resolvePin(p.card, pin);
  if (cp && cp.xMm != null && cp.yMm != null) return [cp.xMm, cp.yMm];
  const own = p.pins?.find((x) => x.name === pin);
  return own ? [own.x, own.y] : null;
};

function partsFromLayout(laid: Laid[], usedPins: Map<string, Set<string>>, width: number, height: number): BenchPart[] {
  const parts: BenchPart[] = [{ ref: BASE, kind: "plate", label: "작업판", about: `${Math.round(width)}×${Math.round(height)}mm`, spec: { widthMm: width, heightMm: height } }];
  for (const p of laid) {
    const names = new Set<string>([...(usedPins.get(p.ref) ?? []), ...(p.card?.pins ?? []).map((c) => c.name)]);
    const pinXY = [...names].flatMap((name) => { const xy = localPin(p, name); return xy ? [{ name, x: p.x + xy[0], y: p.y + xy[1] }] : []; });
    parts.push({
      ref: p.ref, kind: "module", label: p.label,
      about: p.rough ? `${p.label} · 실제 모양이 없어 크기만 맞춘 상자로 보여요` : p.label,
      spec: { catalogId: p.card?.id, partType: p.card?.type, model: p.card?.id === "resistor" ? p.label : p.card?.model ?? p.label, foot: { x: p.x, y: p.y, w: p.w, h: p.h, rotation: 0 }, pinXY }
    });
  }
  return parts;
}

// ── 장면 짓기 ──────────────────────────────────────────────────────────────

const benchStep = (title: string, phase: BenchStep["phase"], ops: BenchOp[], view: BenchStep["view"]): BenchStep => ({ phase, title, action: "", why: "", ops, view, tapHint: "", doneWhen: "" });

/**
 * 만들기 단계 전부에서 3D 장면을 짓는다. steps는 화면에 보이는 순서 그대로(고치기 단계 포함).
 * 단계마다 한 장면이고, 책상 단계는 '그 단계가 잇는 것'에서 만든다.
 */
export function buildScene(project: P, steps: GuideStep[]): BuildScene {
  const wearable = isWearable(project);
  const usedPins = new Map<string, Set<string>>();
  const use = (p: GuidePin | undefined) => { if (!p?.ref) return; if (!usedPins.has(p.ref)) usedPins.set(p.ref, new Set()); usedPins.get(p.ref)!.add(p.pin); };
  for (const s of steps) {
    for (const c of s.connections ?? []) { use(c.from); use(c.to); }
    for (const x of s.check?.probes ?? []) { use(x.a); use(x.b); }
  }
  for (const n of project.build?.blueprint.nets ?? []) for (const m of n.members) { const [ref, ...rest] = m.split("."); use({ ref, pin: rest.join("."), label: "", partName: "" }); }

  // 부품 자리: 조립 가이드의 좌표가 이 단계들이 닿는 부품을 모두 담고 있으면 그것을, 아니면 나란히 놓는다
  const wired = new Set(steps.flatMap((s) => [...(s.connections ?? []).flatMap((c) => [c.from.ref, c.to.ref]), ...(s.check?.probes ?? []).flatMap((x) => [x.a.ref, x.b.ref])]));
  // 겹쳐 놓인 자리표(완성품 안의 자리)는 책상 위에 나란히 편다
  const laidOut = project.assembly?.parts.length ? spreadOut(project.assembly) : null, cardFor = (ref: string) => findCard(project.build?.blueprint.components.find((c) => c.ref === ref)?.catalogId);
  // 조립 가이드에도 자리가 없는 핀은 어림으로 놓는다
  const spread = laidOut ? { ...laidOut, parts: laidOut.parts.map((p) => { const own = p.pins ?? [], add = guessPins(cardFor(p.ref), [...(usedPins.get(p.ref) ?? [])].filter((n) => !own.some((o) => o.name === n)), p.width, p.height); return add.length ? { ...p, pins: [...own, ...add] } : p; }) } : null;
  const fromGuide = spread ? guideToKit({ ...(project as LocalProject), assembly: spread }) : null;
  const guideRefs = new Set((fromGuide?.parts ?? []).map((p) => p.ref));
  let parts: BenchPart[] | null = null;
  let board: BuildScene["board"] = null;
  if (fromGuide && spread && [...wired].every((r) => guideRefs.has(r))) {
    parts = fromGuide.parts.filter((p) => p.kind !== "housing_shape");
    const catalogOf = (ref: string) => project.build?.blueprint.components.find((c) => c.ref === ref)?.catalogId;
    board = { base: { kind: spread.base.kind, width: spread.base.width, height: spread.base.height }, parts: spread.parts.map((p) => ({ ref: p.ref, label: p.label, x: p.x, y: p.y, width: p.width, height: p.height, rotation: p.rotation, color: p.color, pins: p.pins, catalogId: p.catalogId ?? catalogOf(p.ref) })) };
  } else {
    const auto = autoLayout(project, usedPins);
    if (auto) { parts = partsFromLayout(auto.laid, usedPins, auto.base.base.width, auto.base.base.height); board = auto.base; }
  }
  const refs = new Set((parts ?? []).filter((p) => p.kind === "module").map((p) => p.ref));
  const known = (ref: string) => refs.has(ref);
  // 보드 뒷면의 전지 자리: 앞면이 보이는 책상에는 그리지 않는다(뒤집은 그림은 wire-stage.ts가 그린다)
  const cards = new Map((project.build?.blueprint.components ?? []).map((c) => [c.ref, findCard(c.catalogId)]));
  const onBack = (a: GuidePin, b: GuidePin) => [a, b].some((p) => backPadOf(cards.get(p.ref), p.pin));

  // 카드에 핀 자리가 없는 부품: 책상 그림의 핀 자리는 어림이다
  const guessed = (p: GuidePin) => { const card = cards.get(p.ref) ?? null, cp = resolvePin(card, p.pin); return partKind(project, p.ref) !== "resistor" && !backPadOf(card, p.pin) && !(cp && cp.xMm != null) && !project.assembly?.parts.find((x) => x.ref === p.ref)?.pins?.some((x) => x.name === p.pin); };

  const kitSteps: BenchStep[] = [];
  const out: Record<string, StepScene> = {};
  const seated: string[] = [];
  const wiresSoFar: FlatWire[] = [];
  let basePlaced = false;
  const seat = (ops: BenchOp[], wanted: string[]) => {
    const fresh: string[] = [];
    for (const ref of wanted) if (known(ref) && !seated.includes(ref)) { seated.push(ref); fresh.push(ref); ops.push({ op: "seat", ref, onto: BASE }); }
    return fresh;
  };
  const push = (step: GuideStep, bs: BenchStep): number => {
    if (!basePlaced) { bs.ops.unshift({ op: "place", ref: BASE, at: [0, -6] }); basePlaced = true; }
    kitSteps.push(bs);
    return kitSteps.length - 1;
  };
  const label = (id: string, at: BenchLabel["at"], lines: string[], tone: BenchLabel["tone"], priority: number): BenchLabel => ({ id, at, lines, tone, priority });

  const plan = computerPlan(project);
  const done = { seated: false, closed: false, cardIn: false };
  let bodyCount = 0;
  const hasWorn = (project.concepts ?? []).some((c) => c.kind === "3d" && (!!c.mannequinMm || (c.assets ?? []).some((a) => /^human\//.test((a as { asset?: string }).asset ?? "") || /사람|몸|human|body/i.test(a.name))));
  const mounted = new Set<string>(), ownStage = new Set<string>();
  const benchWires = steps.flatMap((s) => (s.bread?.bus ? [] : s.bread?.wires ?? []));
  for (const step of steps) {
    const kind = sceneKindOf(step, { wearable, worn: hasWorn, known });
    const scene: StepScene = { stepId: step.id, kind, bench: null, focus: [], pins: [], labels: [], flat: null, ...(kind === "body" && regionOf(project, step) ? { regionId: regionOf(project, step)! } : {}) };
    const connections = (step.connections ?? []).filter((c) => known(c.from.ref) && known(c.to.ref) && !onBack(c.from, c.to));
    if (kind === "computer" || kind === "howto") {
      const view = step.role ? ROLE_VIEW[step.role] : undefined;
      if (view && plan) {
        const name = (k: string) => plan.parts.find((p) => p.kind === k)?.name;
        scene.computer = { view, ...done, ...(plan.officialCase ? { kit: true } : {}), hasCase: plan.hasCase, hasFan: plan.hasFan, hasReader: plan.hasReader, hasLan: plan.parts.some((p) => p.kind === "lan"), caseSize: caseSizeOf(project), names: { board: plan.parts[0].name, case: name("case")?.replace(/\(.*\)$/, ""), card: name("storage"), adapter: name("power_adapter"), reader: name("card_reader"), fan: name("fan"), lan: name("lan") } };
        scene.focus = (step.parts ?? []).map((p) => p.ref);
        // 랜선과 전원을 줄마다 꽂는 단계: 지금 꽂는 단자를 크게 보인다
        if (view === "power" && step.lines && step.lines.length > 1) {
          const all = computerStage(scene.computer), near = (re: RegExp): Stage => { const at = all.labels.find((l) => re.test(l.text) && l.tone === "do")?.at; return at ? { ...all, labels: all.labels.filter((l) => Math.hypot(l.at[0] - at[0], l.at[1] - at[1]) < 46 && (l.tone !== "do" || re.test(l.text))), near: [[at[0] - 34, at[1] - 34, 0], [at[0] + 34, at[1] + 30, at[2] + 26]] } : all; };
          scene.stages = step.lines.map((l) => (/^랜선|랜 단자/.test(l) ? near(/랜 단자/) : /어댑터|전원 단자/.test(l) ? near(/전원 단자/) : all));
        }
      } else if (kind === "computer") scene.kind = "picture";
      if (step.role === "seat_board") done.seated = true;
      if (step.role === "close_lid") done.closed = true;
      if (step.role === "insert_card") done.cardIn = true;
      out[step.id] = scene;
      continue;
    }
    if (parts && kind === "layout") {
      const all = (step.parts ?? []).filter((p) => known(p.ref));
      scene.focus = all.map((p) => p.ref);
      scene.labels = all.map((p, i) => label(`${step.id}:p${i}`, { part: p.ref }, [p.name], "part", 6));
      scene.bench = push(step, benchStep(step.title, "준비", [{ op: "check", how: "look", targets: scene.focus, expected: step.doneLook ?? "" }], "34"));
      scene.flat = { placed: scene.focus, fresh: scene.focus, wires: [], activePins: [] };
    } else if (parts && kind === "wiring" && !connections.length) {
      scene.focus = [...new Set(step.connections.flatMap((c) => [c.from.ref, c.to.ref]))];
      scene.pins = step.connections.flatMap((c) => [c.from, c.to]).map((p) => ({ anchor: anchorOf(p), partName: p.partName, label: p.label }));
    } else if (parts && kind === "wiring") {
      const ops: BenchOp[] = [];
      // 중심(보드) 쪽을 먼저 놓는다: 선은 놓인 부품 사이에만 그려진다
      const fresh = seat(ops, [...new Set(connections.flatMap((c) => [c.from.ref, c.to.ref]))]);
      const plug = step.kind === "place";
      // 몰아서 하는 납땜: 이 기판의 구멍만 인두로 짚고, 앞 단계에서 이미 그린 선은 또 그리지 않는다
      const side = step.join?.stage === "side" ? step.join.holes.flatMap((h) => { const w = h.wires.find((x) => x.c != null), c = w && step.connections[w.c!]; if (!c) return []; const mine = [c.from, c.to].filter((p) => p.ref === h.ref); return mine.length ? [mine.find((p) => h.hole.startsWith(p.label)) ?? mine[0]] : []; }).filter((p) => known(p.ref) && !onBack(p, p)) : null;
      const drawnWire = (c: GuideConnection) => wiresSoFar.some((w) => w.from === anchorOf(c.from) && w.to === anchorOf(c.to));
      for (const c of connections) if (!step.join || !drawnWire(c)) ops.push({ op: "jumper", from: anchorOf(c.from), to: anchorOf(c.to), color: wireHex(c.color) });
      if (step.kind === "solder" && step.join?.stage !== "prep") ops.push({ op: "solder", joints: side ? [...new Set(side.map(anchorOf))] : [...new Set(connections.flatMap((c) => [anchorOf(c.from), anchorOf(c.to)]))], side: "top" });
      scene.focus = [...new Set(connections.flatMap((c) => [c.from.ref, c.to.ref]))];
      // 꽂기(여러 핀을 한 번에)는 첫 쌍만 이름을 단다: 그 쌍부터 맞추면 나머지가 따라온다
      const named = plug ? connections.slice(0, 1) : connections.slice(0, 3);
      scene.pins = named.flatMap((c) => [c.from, c.to]).map((p) => ({ anchor: anchorOf(p), partName: p.partName, label: p.label }));
      scene.labels = named.flatMap((c, i) => [
        label(`${step.id}:f${i}`, { anchor: anchorOf(c.from), side: "top" }, [pinLine(c.from)], "do", 9),
        label(`${step.id}:t${i}`, { anchor: anchorOf(c.to), side: "top" }, [pinLine(c.to)], "do", 9)
      ]);
      if (side) {
        const each = [...new Map(side.map((p) => [anchorOf(p), p])).values()];
        scene.pins = each.map((p) => ({ anchor: anchorOf(p), partName: p.partName, label: p.label }));
        scene.labels = each.map((p, i) => label(`${step.id}:s${i}`, { anchor: anchorOf(p), side: "top" }, [p.label], "do", 9));
      } else if (step.join) { scene.pins = []; scene.labels = [...new Map(connections.flatMap((c) => [c.from, c.to]).map((p) => [p.ref, p])).values()].map((p, i) => label(`${step.id}:p${i}`, { part: p.ref }, [p.partName], "part", 7)); }
      if (!ops.length) ops.push({ op: "check", how: "look", targets: scene.focus, expected: step.doneLook ?? "" });
      scene.bench = push(step, benchStep(step.title, step.kind === "solder" ? "납땜" : "전선", ops, "tilt"));
      const mine: FlatWire[] = connections.map((c) => ({ from: anchorOf(c.from), to: anchorOf(c.to), stroke: wireHex(c.color), fresh: true }));
      scene.flat = { placed: [...seated], fresh, wires: [...wiresSoFar.filter((w) => !mine.some((m) => m.from === w.from && m.to === w.to)), ...mine], activePins: side || step.join ? scene.pins.map((p) => p.anchor) : named.flatMap((c) => [anchorOf(c.from), anchorOf(c.to)]) };
      wiresSoFar.push(...mine.map((w) => ({ ...w, fresh: false })));
    } else if (parts && kind === "placing") {
      const ops: BenchOp[] = [];
      const wanted = (step.parts ?? []).map((p) => p.ref).filter(known);
      const fresh = seat(ops, wanted);
      if (!ops.length) ops.push({ op: "check", how: "look", targets: wanted, expected: step.doneLook ?? "" });
      scene.focus = wanted;
      scene.labels = (step.parts ?? []).filter((p) => known(p.ref)).map((p, i) => label(`${step.id}:p${i}`, { part: p.ref }, [p.name], "part", 7));
      scene.bench = push(step, benchStep(step.title, "꽂기", ops, "34"));
      scene.flat = { placed: [...seated], fresh: fresh.length ? fresh : wanted, wires: [...wiresSoFar], activePins: [] };
    } else if (parts && kind === "probe") {
      const every = (step.check?.probes ?? []).filter((x) => known(x.a.ref) && known(x.b.ref)), front = every.filter((x) => !onBack(x.a, x.b)), probes = front.length ? front : every;
      const ops: BenchOp[] = [];
      seat(ops, [...new Set(probes.flatMap((x) => [x.a.ref, x.b.ref]))]);
      const meter = step.check?.how === "continuity" || step.check?.how === "voltage";
      const first = probes[0];
      // 리드는 첫 쌍에 대고, 나머지 쌍은 고리로만 표시한다
      if (meter) ops.push({ op: "check", how: step.check!.how as "continuity" | "voltage", targets: [anchorOf(first.a), anchorOf(first.b)], expected: step.check?.expect ?? "" });
      const more = (meter ? probes.slice(1) : probes).flatMap((x) => [anchorOf(x.a), anchorOf(x.b)]);
      if (more.length || !meter) ops.push({ op: "check", how: "look", targets: more.length ? more : [anchorOf(first.a), anchorOf(first.b)], expected: step.check?.expect ?? "" });
      scene.focus = [...new Set(probes.flatMap((x) => [x.a.ref, x.b.ref]))];
      const named = probes.slice(0, 2);
      scene.pins = named.flatMap((x) => [x.a, x.b]).map((p) => ({ anchor: anchorOf(p), partName: p.partName, label: p.label }));
      const seen = new Set<string>();
      scene.labels = named.flatMap((x, i) => [x.a, x.b].flatMap((p, j) => { const a = anchorOf(p); if (seen.has(a)) return []; seen.add(a); return [label(`${step.id}:c${i}${j}`, { anchor: a, side: "top" }, [pinLine(p)], "do", 9)]; }));
      scene.bench = push(step, benchStep(step.title, "검사", ops, "tilt"));
      scene.flat = { placed: [...seated], fresh: [], wires: [...wiresSoFar], activePins: scene.pins.map((p) => p.anchor) };
    } else if (parts && kind === "power") {
      const wanted = (step.parts ?? []).map((p) => p.ref).filter(known);
      const ops: BenchOp[] = [];
      seat(ops, wanted);
      // 전원을 넣고는 회로 전체를 본다(뜨거운 부품이 없는지). 이름표는 USB를 꽂는 보드에만 단다
      const all = seated.length ? [...seated] : wanted;
      ops.push({ op: "check", how: "power_on", targets: all, expected: step.check?.expect ?? "" });
      scene.focus = all;
      scene.labels = (step.parts ?? []).filter((p) => known(p.ref)).map((p, i) => label(`${step.id}:p${i}`, { part: p.ref }, [p.name], "part", 7));
      scene.bench = push(step, benchStep(step.title, "검사", ops, "34"));
      scene.flat = { placed: [...seated], fresh: wanted, wires: [...wiresSoFar], activePins: [] };
    }
    // 부품 자리를 못 잡았으면(회로가 비었다) 그림 한 장으로
    let lined: Stage | null = null;
    try { lined = step.views?.length ? bodyLines(project, step, mounted, benchWires) : null; } catch (e) { console.error(`몸체 그림: ${step.id}`, e); }
    if (lined) { scene.stage = lined; ownStage.add(step.id); bodyCount++; }
    else if (kind === "body") { const stage = bodyStage({ project, step, ordinal: bodyCount++, mounted }); if (stage) scene.stage = stage; }
    for (const v of step.views ?? []) for (const r of mountedBy(v, step.regionId)) mounted.add(r);
    const vague = [...new Set([...connections.flatMap((c) => [c.from, c.to]), ...(step.check?.probes ?? []).flatMap((x) => [x.a, x.b])].filter(guessed).map((p) => p.partName))]; if (scene.bench != null && vague.length) scene.approx = vague;
    if (scene.bench == null && kind !== "body" && kind !== "worn") scene.kind = "picture";
    out[step.id] = scene;
  }

  // 도형 장면이 있는 단계는 그것으로 보인다. 책상 장면(bench)과 평면 그림은 3D를 못 쓸 때와 납땜 설계를 위해 그대로 둔다
  let drawn: Record<string, Stage> = {}; const lined: Record<string, Array<Stage | null>> = {};
  try { drawn = wireStages(project as LocalProject, steps, { wearable }, lined); } catch (e) { console.error(e); }
  for (const [id, stage] of Object.entries(drawn)) if (out[id] && !ownStage.has(id)) out[id].stage = stage;
  for (const [id, stages] of Object.entries(lined)) if (out[id] && !ownStage.has(id)) out[id].stages = stages;
  // 컴퓨터의 써 보기: 뚜껑을 닫고 전원을 꽂은 모습 그대로
  const lit = steps.map((s) => out[s.id]?.computer).find((c) => c?.view === "power"), last = steps.find((s) => s.kind === "tryout" && !s.howto && out[s.id]);
  if (lit && last) { const st = computerStage(lit); out[last.id].stage = { ...st, view: "tryout", fit: true, items: st.items.map(({ from: _from, ...i }) => i), arrows: [], marks: [], labels: [{ at: [st.look.center[0], st.look.center[1], st.look.center[2] + 34], text: "쓸 자리에 두고 써 봐요", tone: "part" }] }; }

  // 브레드보드에 꽂는 설계: 부품 자리만 아는 책상 그림은 줄과 구멍을 모른다(선 끝이 브레드보드 밖에 꽂힌다). 장면이 없는 단계는 책상 그림 대신 줄 번호가 있는 그림 한 장으로 보인다
  const bread = steps.some((s) => s.bread);
  if (bread) for (const x of Object.values(out)) { x.bench = null; x.flat = null; }
  const kit: BenchKit | null = !bread && parts && kitSteps.length ? {
    id: `build-${project.id}`, title: project.name, subtitle: "", level: "처음", minutes: 0, learn: [], parts, tools: [], safety: [], steps: kitSteps, faq: []
  } : null;
  // 하우징에 들어가는 부품: 완성품 형태에 적어 둔 치수가 있으면 그것, 없으면 책상에 놓인 크기에 어림 높이
  const KIND: Record<string, InnerPart["kind"]> = { board: "board", power: "battery", sensor: "sensor", actuator: "actuator", display: "display", connector: "connector" };
  const inner: InnerPart[] = (project.build?.blueprint.components ?? []).flatMap((c) => {
    const form = project.productForm?.internals?.find((i) => i.ref === c.ref);
    const flat = board?.parts.find((p) => p.ref === c.ref);
    const size: [number, number, number] | null = form && form.size.every((v) => v > 0) ? [form.size[0], form.size[1], form.size[2]] : flat ? [flat.width, flat.height, 6] : null;
    if (!size) return [];
    return [{ ref: c.ref, name: flat?.label ?? form?.label ?? c.valueOrModel, kind: KIND[c.type] ?? "other", size }];
  });
  let alt: BuildBench | null = null;
  try { alt = buildKit(project, steps); } catch { alt = null; }
  return { kit, steps: out, board, wearable, inner, alt };
}

/** 장면이 바뀌어야 하는지 보는 지문: 부품 자리와 단계의 동작이 같으면 3D를 다시 짓지 않는다 */
export function sceneKey(scene: BuildScene): string {
  if (!scene.kit) return "none";
  return JSON.stringify([scene.kit.parts.map((p) => [p.ref, p.spec?.foot, p.spec?.widthMm, p.spec?.heightMm]), scene.kit.steps.map((s) => s.ops)]);
}

/** 외형 기록에서 이 하우징 부위가 속한 몸체를 고른다. 이름이 맞는 것이 없으면 전체(빈 목록) */
export function bodyForRegion(bodies: Array<{ id: string; name: string }>, region: { id: string; name: string } | null | undefined): string[] {
  if (!region || bodies.length <= 1) return bodies.length === 1 ? [bodies[0].id] : [];
  const norm = (s: string) => s.replace(/\s+/g, "").toLowerCase();
  const hit = bodies.find((b) => b.id === region.id) ?? bodies.find((b) => norm(b.name) === norm(region.name)) ?? bodies.find((b) => norm(region.name).includes(norm(b.name)) || norm(b.name).includes(norm(region.name)));
  return hit ? [hit.id] : [];
}
