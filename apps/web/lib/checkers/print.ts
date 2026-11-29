import { checkMesh, checkPrint, RULES, type Feature, type Fit, type PrintInput, type PrintPart, type ProcessSpec, type Vec3 } from "@dalgeurak/print-check";
import { regionBox, regionStl } from "../housing";
import type { MockupPart } from "../mockup";
import type { HousingRegion, LocalProject } from "../project-types";
import { PRINT_METHODS, slotFits } from "./geometry";
import { report } from "./severity";
import type { CheckerReport } from "./types";
import { CHECKER_VERSION } from "./version";

// 하우징 계획(부위·제작 방식·재료 두께·결합·toleranceMm) + 완성품 형태 + 정밀 목업 → print-rule-check 입력.
// 달그락 모델에 없는 값(노즐, 층 높이, 구멍·핀 치수…)은 넣지 않는다. 검사기가 skipped로 돌려준다.
// 베드 크기는 메이커스페이스의 maxPrintMm가 있을 때만 쓴다.

const KIND: Partial<Record<HousingRegion["method"], ProcessSpec["kind"]>> = { print_fdm: "fdm", print_resin: "resin" };

/** process[] 글에서 서포트 허용 여부. 적혀 있지 않으면 모른다(undefined) */
export function supportsAllowed(process: string[]): boolean | undefined {
  const text = process.join(" ");
  if (/서포트\s*(없|안|X|금지)|no\s*support/i.test(text)) return false;
  if (/서포트|support/i.test(text)) return true;
  return undefined;
}

/** 메이커스페이스 프린터 크기. 여러 곳이면 가장 작은 것(어디서 뽑아도 들어가게) */
export function bedFromProfile(project: LocalProject): { bed?: Vec3; note?: string } {
  const spaces = (project.workflow?.profile.makerspaces ?? []).filter((m) => m.maxPrintMm);
  if (!spaces.length) return {};
  const pick = [...spaces].sort((a, b) => a.maxPrintMm!.reduce((x, y) => x * y, 1) - b.maxPrintMm!.reduce((x, y) => x * y, 1))[0]!;
  return { bed: [...pick.maxPrintMm!] as Vec3, note: spaces.length > 1 ? `베드 크기는 메이커스페이스 ${spaces.length}곳 가운데 가장 작은 ${pick.name}(${pick.maxPrintMm!.join("×")}mm) 기준이에요.` : undefined };
}

/** 정밀 목업의 하우징 부위에서 꺼낼 수 있는 형상(벽·바닥·나사 기둥·구멍·창) */
export function mockupFeatures(part: MockupPart): Feature[] {
  const out: Feature[] = [];
  part.solids.forEach((s, i) => {
    if (s.shape === "hollowBox") {
      out.push({ id: `wall-${i}`, type: "wall", thicknessMm: s.wall, heightMm: s.size[2] - s.floor, note: "정밀 목업 hollowBox 벽" });
      out.push({ id: `floor-${i}`, type: "wall", thicknessMm: s.floor, note: "정밀 목업 hollowBox 바닥" });
      (s.openings ?? []).forEach((o, k) => out.push({ id: `opening-${i}-${k}`, type: "opening", widthMm: o.width, heightMm: o.height, note: `정밀 목업 ${o.wall} 벽 구멍` }));
    } else if (s.shape === "standoff") {
      out.push({ id: `boss-${i}`, type: "boss", outerDiameterMm: s.diameter, holeDiameterMm: s.hole, heightMm: s.height, note: "정밀 목업 나사 기둥" });
    }
  });
  (part.cuts ?? []).forEach((c, k) => {
    if (c.shape === "cylinder") out.push({ id: `hole-${k}`, type: "hole", diameterMm: c.diameter, axis: (c.axis ?? "z") === "z" ? "vertical" : "horizontal", depthMm: c.length, note: "정밀 목업 원기둥 파냄" });
  });
  return out;
}

const mockupSize = (part: MockupPart): Vec3 | undefined => {
  const boxes = part.solids.map((s) => s.shape === "box" || s.shape === "hollowBox" ? s.size : s.shape === "standoff" ? [s.diameter, s.diameter, s.height] : (s.axis ?? "z") === "z" ? [s.diameter, s.diameter, s.length] : null);
  if (part.solids.length !== 1 || !boxes[0]) return undefined; // 여러 도형이면 감싸는 크기를 여기서 다시 계산하지 않는다
  return [...boxes[0]] as Vec3;
};

export function printInputs(project: LocalProject): { inputs: Array<{ input: PrintInput; where: string }>; notBuilt: string[] } {
  const notBuilt: string[] = [];
  const housing = project.housing, form = project.productForm;
  if (!housing) return { inputs: [], notBuilt: ["하우징 계획(set_housing_plan)이 없어 프린트 검사를 하지 않았어요."] };
  const printed = housing.regions.filter((r) => PRINT_METHODS.has(r.method));
  if (!printed.length) return { inputs: [], notBuilt: ["3D 프린트로 만드는 부위가 없어 프린트 검사를 하지 않았어요."] };
  const { bed, note } = bedFromProfile(project);
  if (note) notBuilt.push(note);
  const { fits: slots, notBuilt: slotNotes } = slotFits(project);
  notBuilt.push(...slotNotes);
  const inputs: Array<{ input: PrintInput; where: string }> = [];
  for (const kind of ["fdm", "resin"] as const) {
    const regions = printed.filter((r) => KIND[r.method] === kind);
    if (!regions.length) continue;
    const parts: PrintPart[] = regions.map((r) => {
      const box = regionBox(r, form);
      const part: PrintPart = { id: r.id, name: r.name, material: r.material.name };
      if (box) part.sizeMm = [box.max[0] - box.min[0], box.max[1] - box.min[1], box.max[2] - box.min[2]].map((x) => Math.round(x * 100) / 100) as Vec3;
      if (r.process.length) part.orientation = r.process.join(", ");
      if (r.toleranceMm != null) part.toleranceMm = r.toleranceMm;
      const features: Feature[] = [];
      if (r.material.thicknessMm != null) features.push({ id: "wall", type: "wall", thicknessMm: r.material.thicknessMm, ...(box ? { heightMm: box.max[2] - box.min[2] } : {}), note: "하우징 계획 material.thicknessMm" });
      for (const j of r.join) if (j.method === "snap") features.push({ id: `snap-${j.to}`, type: "snap", note: `${j.to}와 스냅 결합: ${j.detail} (걸쇠 치수는 달그락 데이터에 없음)` });
      const mock = project.preciseMockup?.parts.find((p) => p.group === "housing" && (p.id === r.id || p.name === r.name));
      if (mock) features.push(...mockupFeatures(mock).map((f) => ({ ...f, id: `mockup-${f.id}` })));
      if (features.length) part.features = features;
      return part;
    });
    // 정밀 목업에만 있는 하우징 부위
    for (const m of project.preciseMockup?.parts ?? []) {
      if (m.group !== "housing" || housing.regions.some((r) => r.id === m.id || r.name === m.name)) continue;
      if (kind !== "fdm") continue;
      const size = mockupSize(m);
      parts.push({ id: `mockup-${m.id}`, name: `${m.name}(정밀 목업)`, ...(size ? { sizeMm: size } : {}), features: mockupFeatures(m) });
      notBuilt.push(`정밀 목업의 ${m.name}은 하우징 계획에 없는 부위라 FDM으로 보고 검사했어요.`);
    }
    const fits: Fit[] = [];
    for (const s of slots) {
      if (KIND[s.shaft.method] !== kind) continue;
      const tol = s.shaft.toleranceMm ?? s.hole.toleranceMm ?? undefined;
      fits.push({ id: s.id, kind: "slot", hole: { part: s.hole.id, sizeMm: s.gapMm }, shaft: { part: s.shaft.id, sizeMm: s.heightMm }, ...(tol != null ? { toleranceMm: tol } : {}), retention: s.retention, note: `${s.hole.name} 바닥과 ${s.above.ref}(${s.above.label}) 밑면 사이에 ${s.shaft.name}을(를) 끼움: ${s.detail}` });
    }
    const process: ProcessSpec = { kind };
    const materials = [...new Set(regions.map((r) => r.material.name).filter(Boolean))];
    if (materials.length === 1) process.material = materials[0];
    if (bed) process.bedMm = bed;
    const sup = regions.map((r) => supportsAllowed(r.process));
    if (sup.every((x) => x === false)) process.supportsAllowed = false;
    else if (sup.every((x) => x === true)) process.supportsAllowed = true;
    inputs.push({ input: { process, parts, ...(fits.length ? { fits } : {}) }, where: kind === "fdm" ? "FDM 부위" : "레진 부위" });
  }
  if (printed.some((r) => r.toleranceMm != null)) notBuilt.push("하우징의 toleranceMm(끼워 맞춤 공차)를 프린터 오차(±)로 넣었어요. 달그락에는 프린터 오차를 따로 적는 칸이 없어서, 실제보다 엄하게 나올 수 있어요.");
  notBuilt.push("노즐 지름·층 높이는 달그락에 적는 곳이 없어 넣지 않았어요. 이 값이 필요한 검사는 '건너뛴 검사'에 있어요.");
  return { inputs, notBuilt };
}

/** 하우징 STL이 만들어지는 부위(regionStl)를 그대로 메시 검사한다 */
export function meshInputs(project: LocalProject) {
  const housing = project.housing, form = project.productForm;
  if (!housing || !form) return [];
  const { bed } = bedFromProfile(project);
  return housing.regions.filter((r) => PRINT_METHODS.has(r.method) && r.shapeRefs.some((i) => form.shape[i])).map((r) => ({
    where: `${r.name} STL`,
    input: { process: { kind: KIND[r.method]!, ...(bed ? { bedMm: bed } : {}), ...(r.material.name ? { material: r.material.name } : {}), ...(supportsAllowed(r.process) != null ? { supportsAllowed: supportsAllowed(r.process) } : {}) }, parts: [{ id: `${r.id}-stl`, name: `${r.name} STL`, stlAscii: regionStl(r, form) }] }
  }));
}

export function printReport(project: LocalProject): CheckerReport | null {
  if (!project.housing) return null;
  const { inputs, notBuilt } = printInputs(project);
  const meshes = meshInputs(project);
  const results = [
    ...inputs.map(({ input, where }) => ({ result: checkPrint(input, { locale: "ko" }), where })),
    ...meshes.map(({ input, where }) => ({ result: checkMesh(input, { locale: "ko" }), where }))
  ];
  if (meshes.length) notBuilt.push("STL 검사는 완성품 도형으로 만든 상자 STL(작업대 내려받기)을 본 거예요. 실제 CAD 파일과 다를 수 있어요.");
  return report("print", CHECKER_VERSION.print, RULES, results, notBuilt);
}
