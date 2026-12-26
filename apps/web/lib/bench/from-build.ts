import type { AssemblyGuide, LocalProject } from "../project-types";
import { findCard } from "../parts/catalog";
import type { GuideStep, WireColor } from "../build-guide/types";
import { guideToKit } from "./from-guide";
import type { BenchKit, BenchOp, BenchStep } from "./types";

// 만들기 화면의 단계(lib/build-guide/steps.ts) → 3D 조립 책상 입력.
// 단계마다 그 단계까지 놓인 모습 위에 이번 단계의 동작(놓기, 선 잇기, 확인, 몸체 씌우기)을 보여 준다.
// 부품의 자리는 달그락이 쓴 조립 가이드의 좌표를 쓰고, 가이드가 없으면 부품 카드의 크기로 나란히 놓는다.
// 회로 기록과 하우징 계획에 없는 것은 그리지 않는다. 그릴 것이 하나도 없으면 null(화면이 2D 그림으로 돌아간다).

// ── 바깥에서 쓰는 것(이 이름과 모양은 바꾸지 않는다. 만들기 화면 app/build-guide/build-tab.tsx · current-step.tsx가 쓴다) ──
//   buildKit(project, steps) → { kit, index } | null
//     steps: 만들기 화면의 단계를 번호 순으로(viewBuildGuide의 sessions[].steps). kit.steps[i]가 steps[i]와 같은 단계다.
//     index[step.id]: 그 단계의 3D 단계 번호. 없으면(꺼내 놓기·출력 걸기처럼 책상이 빈 단계) 화면이 2D 그림을 쓴다.
//     null: 그릴 부품도 몸체도 없다.
//   highlightOf(step) → 이번 단계에서 빛나게 할 부품 ref 목록 (GuideBench의 highlight로 넘긴다)
//   spreadOut(layout) · autoLayout(project): 자리표 도우미. 겹친 자리표를 책상 위에 나란히 펴거나, 가이드가 없을 때 자리표를 만든다.
//   BenchStep.focus(lib/bench/types.ts): 카메라가 통째로 볼 부품. 단계마다 여기서 채운다.

type P = Pick<LocalProject, "id" | "name" | "build" | "assembly" | "housing" | "productForm" | "buildPlan"> & Partial<LocalProject>;

const WIRE_HEX: Record<WireColor, string> = { red: "#d8322a", black: "#1c1c1e", yellow: "#e2b521", green: "#3d9a55", blue: "#2f6fd0", orange: "#e6832a", white: "#e9e9e4", purple: "#8a56c9" };

/** 조립 가이드가 없을 때: 회로의 부품을 카드 크기로 나란히 놓은 자리표 */
export function autoLayout(project: P): AssemblyGuide | null {
  const components = project.build?.blueprint.components ?? [];
  if (!components.length) return null;
  const gap = 12, perRow = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(components.length))));
  let x = gap, y = gap, rowH = 0, width = 0;
  const parts = components.map((c, i) => {
    const card = findCard(c.catalogId);
    const [w, h] = card?.dimensionsMm ? [Math.max(8, card.dimensionsMm[0]), Math.max(8, card.dimensionsMm[1])] : [24, 18];
    if (i > 0 && i % perRow === 0) { x = gap; y += rowH + gap; rowH = 0; }
    const placed = { ref: c.ref, label: c.valueOrModel.replace(/\s*\(.*$/, "").slice(0, 18), x, y, width: w, height: h, ...(c.catalogId ? { catalogId: c.catalogId } : {}) };
    x += w + gap; rowH = Math.max(rowH, h); width = Math.max(width, x);
    return placed;
  });
  return { stage: "책상 위", base: { name: "작업판", kind: "board", width: Math.max(60, width), height: Math.max(40, y + rowH + gap) }, parts, steps: [], updatedAt: "" };
}

/**
 * 겹쳐 놓인 자리표는 책상 위에 나란히 편다. 달그락의 자리표는 완성품 안의 자리(LED 판이 보드 위에 떠 있는 식)일 수 있는데,
 * 그대로 그리면 아래 부품과 케이블이 가려져 '무엇을 어디에 꽂는지'가 안 보인다. 크기는 그대로 두고 자리만 옮긴다.
 */
export function spreadOut(layout: AssemblyGuide): AssemblyGuide {
  const ps = layout.parts;
  const overlaps = ps.some((a, i) => ps.some((b, j) => j > i && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height));
  if (!overlaps) return layout;
  const gap = 14;
  let x = gap, height = 0;
  const parts = [...ps].sort((a, b) => a.x - b.x || a.y - b.y).map((p) => { const { lift: _lift, ...rest } = p; const placed = { ...rest, x, y: gap }; x += p.width + gap; height = Math.max(height, p.height); return placed; });
  return { ...layout, base: { ...layout.base, name: "책상 위", width: Math.max(layout.base.width, x), height: Math.max(40, height + gap * 2) }, parts };
}

const anchor = (pin: { ref: string; pin: string }) => `${pin.ref}.${pin.pin}`;

/** 이 단계가 다루는 하우징 부위 id. 서버가 만든 하우징 단계는 regionId가 있고, 달그락이 쓴 몸체 단계는 글에 부위 이름이 나온다 */
export function regionOf(project: P, step: GuideStep): string | null {
  if (step.regionId) return step.regionId;
  const regions = project.housing?.regions ?? [];
  if (step.phase !== "body" && step.kind !== "housing" && step.kind !== "close") return null;
  const byPart = regions.find((r) => step.parts.some((p) => p.ref === r.id));
  if (byPart) return byPart.id;
  // 이름이 긴 부위부터 본다("LED 판 받침"이 "받침"보다 먼저). 제목에 나온 부위가 먼저다("갓 씌우기"의 글에 '받침'이 나와도 갓이다)
  const byLength = [...regions].sort((a, b) => b.name.length - a.name.length);
  const text = `${step.action} ${(step.lines ?? []).join(" ")}`;
  return (byLength.find((r) => step.title.includes(r.name)) ?? byLength.find((r) => r.name.length >= 2 && text.includes(r.name)))?.id ?? null;
}

export type BuildBench = { kit: BenchKit; /** 단계 id → 3D 단계 번호 */ index: Record<string, number> };

export function buildKit(project: P, steps: GuideStep[]): BuildBench | null {
  if (!steps.length) return null;
  const layout = project.assembly?.parts.length ? spreadOut(project.assembly) : autoLayout(project);
  if (!layout) return null;
  const base = guideToKit({ ...(project as LocalProject), assembly: { ...layout, steps: [] } });
  if (!base) return null;
  const modules = new Set(base.parts.filter((p) => p.kind === "module").map((p) => p.ref));
  const shapesOf = (regionId: string) => base.parts.filter((p) => p.kind === "housing_shape" && p.ref.startsWith(`H_${regionId}_`)).map((p) => p.ref);
  const allShapes = base.parts.filter((p) => p.kind === "housing_shape").map((p) => p.ref);
  if (!modules.size && !allShapes.length) return null;

  const seated = new Set<string>();
  const enclosed = new Set<string>();
  const wired = new Set<string>();
  const index: Record<string, number> = {};
  const out: BenchStep[] = steps.map((step, i) => {
    // 꺼내 놓기·출력 걸기처럼 책상 위에 아직 아무것도 없는 단계는 3D로 보이지 않는다(빈 판만 보인다). 화면이 2D 그림을 쓴다
    if (step.kind !== "prepare" && step.kind !== "print_start" && step.kind !== "print_watch" && step.kind !== "print_collect" && step.kind !== "wait") index[step.id] = i;
    const ops: BenchOp[] = [];
    if (i === 0) ops.push({ op: "place", ref: "BASE", at: [0, -6] });
    const seat = (ref: string) => { if (modules.has(ref) && !seated.has(ref)) { seated.add(ref); ops.push({ op: "seat", ref, onto: "BASE" }); } };
    const working = step.kind !== "prepare" && step.kind !== "print_start" && step.kind !== "print_watch" && step.kind !== "print_collect";
    if (working) {
      for (const c of step.connections) { seat(c.from.ref); seat(c.to.ref); }
      if (step.kind === "place" || step.kind === "wire" || step.kind === "solder" || step.kind === "housing" || step.kind === "close") for (const p of step.parts) seat(p.ref);
      // 확인·코드 올리기·써 보기는 그때까지 다룬 부품이 다 놓여 있어야 한다
      if (step.kind === "check" || step.kind === "flash" || step.kind === "tryout") for (const p of step.parts) seat(p.ref);
    }
    if (step.kind !== "check") for (const c of step.connections) {
      const key = `${anchor(c.from)}>${anchor(c.to)}`;
      if (wired.has(key) || !modules.has(c.from.ref) || !modules.has(c.to.ref)) continue;
      wired.add(key);
      ops.push({ op: "jumper", from: anchor(c.from), to: anchor(c.to), color: WIRE_HEX[c.color], label: c.net || undefined });
    }
    if (step.kind === "solder") { const joints = [...new Set(step.connections.flatMap((c) => [anchor(c.from), anchor(c.to)]).filter((a) => modules.has(a.split(".")[0])))]; if (joints.length) ops.push({ op: "solder", joints, side: "top" }); }
    const region = regionOf(project, step);
    // 대 보기는 씌우지 않는다(아직 붙이지 않았다). 고정·덮기·씌우기·달그락이 쓴 몸체 단계에서 그 부위를 씌운다
    if (region && !/:fit$/.test(step.id) && step.kind !== "wait") {
      const refs = shapesOf(region).filter((r) => !enclosed.has(r));
      if (refs.length) { refs.forEach((r) => enclosed.add(r)); ops.push({ op: "enclose", refs }); }
    }
    // 마지막(써 보기)에는 완성품이 보인다: 아직 안 씌운 부위를 다 씌운다
    if (step.kind === "tryout") { for (const ref of [...modules]) seat(ref); const rest = allShapes.filter((r) => !enclosed.has(r)); if (rest.length) { rest.forEach((r) => enclosed.add(r)); ops.push({ op: "enclose", refs: rest }); } }
    if (step.check || !ops.length) {
      const targets = step.check?.probes.length ? [...new Set(step.check.probes.flatMap((p) => [anchor(p.a), anchor(p.b)]).filter((a) => modules.has(a.split(".")[0])))] : step.parts.map((p) => p.ref).filter((r) => modules.has(r));
      const how = step.check?.how === "continuity" ? "continuity" : step.check?.how === "voltage" ? "voltage" : step.check?.how === "power_on" ? "power_on" : "look";
      ops.push({ op: "check", how, targets: targets.length ? targets : seated.size ? [...seated].slice(0, 1) : ["BASE"], expected: step.check?.expect ?? step.doneLook });
    }
    const wires = ops.some((o) => o.op === "jumper" || o.op === "solder");
    // 몸체 단계는 그 부위가 통째로 보이게, 써 보기는 완성품 전체가 보이게 맞춘다
    const bodyFocus = step.kind === "tryout" ? [...allShapes, ...modules] : region ? shapesOf(region) : [];
    return {
      phase: step.kind === "solder" ? "납땜" : wires ? "전선" : step.kind === "place" ? "꽂기" : step.kind === "prepare" ? "준비" : "검사",
      title: step.title, action: step.action, why: "", ops, view: "34",
      // 이번 단계의 부품이 통째로 보이게 맞춘다(핀 두 개만 보면 다른 부품 밑으로 들어가 버린다)
      focus: [...new Set([...step.parts.map((p) => p.ref), ...step.connections.flatMap((c) => [c.from.ref, c.to.ref])])].filter((r) => modules.has(r)).concat(bodyFocus),
      tapHint: "", doneWhen: step.doneLook, ...(step.prepared ? { prepared: true } : {}), ...(step.lines?.length ? { easy: step.lines } : {})
    };
  });
  return { kit: { ...base, id: `build-${project.id}`, steps: out, minutes: steps.reduce((sum, s) => sum + s.minutes, 0) }, index };
}

/** 이 단계에서 빛나게 할 부품(3D의 이름표): 이번 단계가 다루는 부품과 선의 양 끝 */
export function highlightOf(step: GuideStep): string[] {
  return [...new Set([...step.parts.map((p) => p.ref), ...step.connections.flatMap((c) => [c.from.ref, c.to.ref])])];
}
