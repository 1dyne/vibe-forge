// 몸체 조립 단계의 장면: 하우징 부위(받침·몸통·머리·팔, 밴드·패드)를 완성품 형태의 자리와 크기대로 놓고,
// 이번 단계가 다루는 부위와 그 안에 들어가는 부품을 짚는다. 단계마다 놓인 것·움직이는 것·보는 방향이 다르다.
//
// 계산만 한다(three 없음). 그리는 것은 app/build-guide/computer-scene.tsx(도형 장면 하나로 그린다).
//
// 근거: 완성품 형태(productForm.shape·internals), 하우징 계획(regions의 shapeRefs·join·assemblyOrder), 회로의 부품.
// 도형은 완성품 형태에 적힌 상자·원기둥 그대로다. 출력물의 속 모양(주머니·보스)은 모르므로 그리지 않는다.

import type { Prim, Stage, StageItem, Vec } from "../bench/computer-models";
import { regionOf } from "../bench/from-build";
import { regionBox, shapeBox, type Box3 } from "../housing-geom";
import type { LocalProject } from "../project-types";
import type { GuideStep } from "./types";
import { joinTargets } from "./join-targets";
import { innerPrims } from "./wire-stage";
import { kindOfPart } from "../bench/part-models";

type P = Pick<LocalProject, "build" | "housing" | "productForm">;
const TINT = ["#7fb7ad", "#e0b25c", "#9aa7d8", "#d99a9a", "#a9c98a", "#c3a2d4", "#8fc1dd", "#d8c08a"];
const JOIN_WORD: Record<string, string> = { screw: "나사", tape: "양면테이프", glue: "접착제", snap: "딸깍 끼움", slot: "끼움", magnet: "자석", velcro: "벨크로", sew: "바느질", heat_insert: "인서트", friction: "꼭 끼움", zip_tie: "케이블 타이", clip: "클립" };
/** 단계마다 보는 방향을 바꾼다(앞 단계와 같은 그림이 되지 않게) */
const DIRS: Vec[] = [[-0.55, -1, 0.75], [0.6, -1, 0.7], [-0.95, -0.55, 0.85], [0.35, -1, 1.25], [0.95, -0.6, 0.8], [-0.3, -1, 1.1]];

const center = (b: Box3): Vec => [(b.min[0] + b.max[0]) / 2, (b.min[1] + b.max[1]) / 2, (b.min[2] + b.max[2]) / 2];
const size = (b: Box3): Vec => [b.max[0] - b.min[0], b.max[1] - b.min[1], b.max[2] - b.min[2]];
const union = (boxes: Box3[]): Box3 => ({ min: [0, 1, 2].map((k) => Math.min(...boxes.map((b) => b.min[k]))) as Vec, max: [0, 1, 2].map((k) => Math.max(...boxes.map((b) => b.max[k]))) as Vec });
const inside = (p: Vec, b: Box3, pad = 4) => [0, 1, 2].every((k) => p[k] >= b.min[k] - pad && p[k] <= b.max[k] + pad);
const short = (name: string) => name.replace(/\s*\(.*$/, "").trim();

export type BodyStageInput = { project: P; step: Pick<GuideStep, "id" | "kind" | "title" | "action" | "lines" | "parts" | "regionId" | "phase">; /** 몸체 단계 가운데 몇 번째인가 */ ordinal: number };

/** 몸체 단계의 장면. 완성품 형태나 하우징 부위가 없어 그릴 것이 없으면 null */
export function bodyStage({ project, step, ordinal }: BodyStageInput): Stage | null {
  const form = project.productForm, regions = project.housing?.regions ?? [];
  if (!form?.shape.length || !regions.length) return null;
  const boxes = new Map<string, Box3>();
  for (const r of regions) { const b = regionBox(r, form); if (b) boxes.set(r.id, b); }
  const focusId = regionOf(project as never, step as GuideStep);
  const focus = regions.find((r) => r.id === focusId);
  if (!focus || !boxes.has(focus.id)) return null;
  const order = project.housing?.assemblyOrder?.length ? project.housing.assemblyOrder : regions.map((r) => r.id);
  const at = (id: string) => { const i = order.indexOf(id); return i < 0 ? order.length : i; };
  // 이 단계가 어떤 일인가: 대 보기(fit), 고정(join:n), 덮기(close), 그 밖(달기·붙이기)
  const joinNo = Number(/:join:(\d+)$/.exec(step.id)?.[1] ?? 0);
  const join = joinNo ? focus.join[joinNo - 1] : undefined;
  const fit = /:fit$/.test(step.id), closing = step.kind === "close";
  const partner = join && join.to !== "internal" && join.to !== "base" ? regions.find((r) => r.id === join.to) : undefined;

  // 이 부위 안에 들어가는 부품: 완성품 형태의 안 부품 가운데 이 부위의 상자 안에 있는 것, 그리고 단계가 이름으로 부른 부품
  const comps = project.build?.blueprint.components ?? [];
  const text = [step.title, step.action, ...(step.lines ?? [])].join(" ");
  const internals = (form.internals ?? []).map((n) => {
    const quarter = n.rotation === 90 || n.rotation === 270;
    const sz: Vec = quarter ? [n.size[1], n.size[0], n.size[2]] : [...n.size] as Vec;
    const name = short(comps.find((c) => c.ref === n.ref)?.valueOrModel ?? n.label);
    return { ref: n.ref, name: step.parts.find((p) => p.ref === n.ref)?.name ?? name, kind: kindOfPart(`${comps.find((c) => c.ref === n.ref)?.valueOrModel ?? ""} ${n.label}`, comps.find((c) => c.ref === n.ref)?.type), label: n.label, size: sz, at: [n.position[0], n.position[1], n.position[2] + sz[2] / 2] as Vec };
  });
  const fb = boxes.get(focus.id)!;
  const named = internals.filter((n) => step.parts.some((p) => p.ref === n.ref) || (n.label.length >= 2 && text.includes(n.label)));
  const within = internals.filter((n) => inside(n.at, fb));
  // 고정이 '안쪽 부품에'면 그 부품들이 주인공이다. 이름으로 부른 것이 있으면 그것만, 없으면 이 부위 안의 것 모두
  const joined = join?.to === "internal" ? joinTargets(project, focus, join) : null, targets = joined?.refs.map((r) => r.ref) ?? [];
  // 다른 부위에 든 서보의 날개에 이 부위를 다는 일(팔): 부위가 주인공이고 바깥에서 다가온다
  const horn = !!joined?.horn;
  const mounted = targets.length ? internals.filter((n) => targets.includes(n.ref)) : join?.to === "internal" || (!join && !fit && !closing) ? (named.length ? named : within) : named;

  const items: StageItem[] = []; const labels: Stage["labels"] = []; const marks: Stage["marks"] = []; const arrows: Stage["arrows"] = [];
  const regionPrims = (r: (typeof regions)[number], opacity: number, color: string): Prim[] => r.shapeRefs.map((i) => form.shape[i]).filter(Boolean).map((sh, k): Prim => {
    const b = shapeBox(sh);
    const round = sh.primitive === "cylinder" || sh.primitive === "sphere" || sh.primitive === "cone";
    return { id: `${r.id}-${k}`, at: center(b), size: size(b), color, opacity, ...(round ? { shape: "cyl" as const } : {}) };
  });
  const moving = fit || closing || !!partner;
  const lift: Vec = [0, 0, Math.max(18, size(fb)[2] * 0.7)];
  regions.forEach((r, i) => {
    if (!boxes.has(r.id)) return;
    const isFocus = r.id === focus.id, isPartner = r.id === partner?.id;
    // 아직 차례가 오지 않은 부위는 놓지 않는다(지금 손에 든 것과 이미 조립한 것만 보인다)
    if (!isFocus && !isPartner && at(r.id) > at(focus.id)) return;
    if (isFocus && horn) {
      regionPrims(r, 0.95, TINT[i % TINT.length]).forEach((p) => { const out = Math.sign(p.at[0] - center(boxes.get(r.id)!)[0]) || 1; items.push({ id: `region:${p.id}`, prims: [p], at: [0, 0, 0], from: [out * 34, 0, 0] }); marks.push({ at: p.at, size: [p.size[0] + 2, p.size[1] + 2, p.size[2] + 2] }); });
      return;
    }
    const opacity = isFocus ? (mounted.length || /무게추/.test(step.action) ? 0.42 : 0.92) : isPartner ? 0.8 : 0.22;
    items.push({ id: `region:${r.id}`, prims: regionPrims(r, opacity, TINT[i % TINT.length]), at: [0, 0, 0], ...(isFocus && moving ? { from: lift } : {}) });
  });
  for (const n of internals) {
    const hot = mounted.some((m) => m.ref === n.ref);
    const seen = hot || [...boxes.entries()].some(([id, b]) => (id === focus.id || at(id) <= at(focus.id)) && inside(n.at, b));
    if (!seen) continue;
    items.push({ id: `part:${n.ref}`, prims: innerPrims(n.kind, n.size, n.at, hot ? undefined : 0.45), at: [0, 0, 0], ...(hot && !moving ? { from: [0, 0, Math.max(14, n.size[2] * 1.5)] as Vec } : {}) });
    if (hot && horn) labels.push({ at: n.at, text: n.name, tone: "part" });
    else if (hot) { marks.push({ at: n.at, size: [n.size[0] + 2, n.size[1] + 2, n.size[2] + 2] }); labels.push({ at: [n.at[0], n.at[1], n.at[2] + n.size[2] / 2 + 12], text: n.name, tone: "do" }); }
  }
  const fc = center(fb), fs = size(fb);
  // 무게추(와셔)는 회로에 없는 물건이라 완성품 형태의 안 부품에도 없다: 고정하는 부위의 바닥에 그려 넣는다
  if (/무게추|와셔/.test(`${step.action} ${(step.lines ?? []).join(" ")}`)) {
    const at: Vec[] = [-1, 0, 1].map((k) => [fc[0] + k * Math.min(20, fs[0] * 0.24), fb.min[1] + fs[1] * 0.3, fb.min[2] + 5]);
    items.push({ id: "weights", at: [0, 0, 0], ...(moving ? {} : { from: [0, 0, 22] as Vec }), prims: at.flatMap((p, k): Prim[] => [{ id: `w${k}`, at: p, size: [16, 16, 6], color: "#9aa1a8", shape: "cyl" }, { id: `h${k}`, at: [p[0], p[1], p[2] + 3.1], size: [7, 7, 0.4], color: "#3a3d44", shape: "cyl" }]) });
    marks.push({ at: at[1], size: [Math.min(20, fs[0] * 0.24) * 2 + 18, 18, 8] }); labels.push({ at: [at[1][0], at[1][1], at[1][2] + 6], text: "무게추(와셔)", tone: "do" });
  }
  labels.push({ at: [fc[0], fc[1], fb.max[2] + 10], text: focus.name, tone: mounted.length && !horn ? "part" : "do" });
  if (partner) {
    const pb = boxes.get(partner.id)!, pc = center(pb);
    labels.push({ at: [pc[0], pc[1], pb.min[2] - 6], text: partner.name, tone: "part" });
    // 두 부위가 맞닿는 자리를 짚는다
    const lo: Vec = [0, 1, 2].map((k) => Math.max(fb.min[k], pb.min[k])) as Vec, hi: Vec = [0, 1, 2].map((k) => Math.min(fb.max[k], pb.max[k])) as Vec;
    const mid: Vec = [0, 1, 2].map((k) => (lo[k] + hi[k]) / 2) as Vec, span: Vec = [0, 1, 2].map((k) => Math.max(3, hi[k] - lo[k])) as Vec;
    marks.push({ at: mid, size: span });
  }
  if (join) labels.push({ at: [fb.max[0] + 6, fc[1], fc[2]], text: JOIN_WORD[join.method] ?? "고정", tone: "do" });
  if (moving) arrows.push({ from: [fc[0], fc[1], fb.max[2] + lift[2] + 14], to: [fc[0], fc[1], fb.max[2] + 4] });
  else if (!horn) for (const m of mounted.slice(0, 3)) arrows.push({ from: [m.at[0], m.at[1], m.at[2] + m.size[2] / 2 + 20], to: [m.at[0], m.at[1], m.at[2] + m.size[2] / 2 + 3] });

  // 볼 곳: 이 부위와 맞닿는 부위, 짚는 부품을 다 담는다. 부품이 주인공이면 가까이 다가간다
  const look = union([fb, ...(partner ? [boxes.get(partner.id)!] : []), ...mounted.map((m): Box3 => ({ min: [m.at[0] - m.size[0] / 2, m.at[1] - m.size[1] / 2, m.at[2] - m.size[2] / 2], max: [m.at[0] + m.size[0] / 2, m.at[1] + m.size[1] / 2, m.at[2] + m.size[2] / 2] }))]);
  const ls = size(look);
  // 작은 부위도 둘레의 이미 조립한 부위가 함께 보이게, 전체의 절반보다 좁게 다가가지 않는다
  const all = size(union([...boxes.entries()].filter(([id]) => at(id) <= at(focus.id) || id === partner?.id).map(([, b]) => b)));
  const radius = Math.max(24, Math.hypot(ls[0], ls[1], ls[2] + (moving ? lift[2] : 0)) / 2 + 8, Math.hypot(all[0], all[1], all[2]) * 0.3);
  // 납작하고 긴 것(밴드·패드)은 위에서, 그 밖에는 단계마다 돌려 가며 본다
  const flat = fs[2] < Math.max(fs[0], fs[1]) * 0.2;
  const dir = flat ? ([DIRS[ordinal % DIRS.length][0] * 0.6, -0.7, 1.4] as Vec) : DIRS[ordinal % DIRS.length];
  return { view: "seat", fit: true, ...(labels.length >= 3 ? { sideLabels: true } : {}), items, marks, arrows, labels, look: { center: [center(look)[0], center(look)[1], center(look)[2] + (moving ? lift[2] / 3 : 0)], radius, dir } };
}
