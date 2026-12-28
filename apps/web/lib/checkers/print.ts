import { madeByShape } from "../body/plan";
import { currentMockup } from "../shape/current";
import { checkPrint, RULES, type Feature, type Fit, type PrintInput, type PrintPart, type ProcessSpec, type Vec3 } from "@dalgeurak/print-check";
import { regionBox, SOFT_METHODS } from "../housing";
import { turned } from "../housing-geom";
import { fabLabel, knownFab, UNCHECKED } from "../housing-words";
import type { MockupPart } from "../mockup";
import type { HousingRegion, LocalProject } from "../project-types";
import { eulReul, fitName, PRINT_METHODS, slotFits } from "./geometry";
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

export type PrinterFacts = { bed?: Vec3; nozzleMm?: number; layerHeightMm?: number; printToleranceMm?: number; notes: string[] };

/**
 * 하우징을 뽑을 프린터의 값. 하우징 계획의 printer가 먼저, 없는 값은 메이커스페이스에서.
 * 메이커스페이스가 여럿이면 출력 크기가 가장 작은 곳(어디서 뽑아도 들어가게)의 값을 쓴다.
 */
export function printerFacts(project: LocalProject): PrinterFacts {
  const out: PrinterFacts = { notes: [] };
  const own = project.housing?.printer;
  const spaces = project.workflow?.profile.makerspaces ?? [];
  const sized = spaces.filter((m) => m.maxPrintMm);
  const pick = sized.length ? [...sized].sort((a, b) => a.maxPrintMm!.reduce((x, y) => x * y, 1) - b.maxPrintMm!.reduce((x, y) => x * y, 1))[0]! : spaces[0];
  const bed = own?.bedMm ?? pick?.maxPrintMm ?? null;
  if (bed) out.bed = [...bed] as Vec3;
  const nozzle = own?.nozzleMm ?? pick?.nozzleMm ?? null; if (nozzle != null) out.nozzleMm = nozzle;
  const layer = own?.layerHeightMm ?? pick?.layerHeightMm ?? null; if (layer != null) out.layerHeightMm = layer;
  const tol = own?.printToleranceMm ?? pick?.printToleranceMm ?? null; if (tol != null) out.printToleranceMm = tol;
  if (!own?.bedMm && sized.length > 1 && pick) out.notes.push(`출력 크기는 등록한 메이커스페이스 ${sized.length}곳 가운데 가장 작은 ${pick.name}(${pick.maxPrintMm!.join("×")}mm) 기준으로 봤어요.`);
  return out;
}

/** 정밀 목업의 하우징 부위에서 꺼낼 수 있는 형상(벽·바닥·나사 기둥·구멍·창) */
export function mockupFeatures(part: MockupPart): Feature[] {
  const out: Feature[] = [];
  part.solids.forEach((s, i) => {
    if (s.shape === "hollowBox") {
      out.push({ id: `wall-${i}`, name: "벽", type: "wall", thicknessMm: s.wall, heightMm: s.size[2] - s.floor, note: "정밀 목업 hollowBox 벽" });
      out.push({ id: `floor-${i}`, name: "바닥", type: "wall", thicknessMm: s.floor, note: "정밀 목업 hollowBox 바닥" });
      (s.openings ?? []).forEach((o, k) => out.push({ id: `opening-${i}-${k}`, name: `${({ front: "앞", back: "뒤", left: "왼쪽", right: "오른쪽" } as const)[o.wall]}벽 구멍`, type: "opening", widthMm: o.width, heightMm: o.height, note: `정밀 목업 ${o.wall} 벽 구멍` }));
    } else if (s.shape === "standoff") {
      out.push({ id: `boss-${i}`, name: "나사 기둥", type: "boss", outerDiameterMm: s.diameter, holeDiameterMm: s.hole, heightMm: s.height, note: "정밀 목업 나사 기둥" });
    }
  });
  (part.cuts ?? []).forEach((c, k) => {
    if (c.shape === "cylinder") out.push({ id: `hole-${k}`, name: "구멍", type: "hole", diameterMm: c.diameter, axis: (c.axis ?? "z") === "z" ? "vertical" : "horizontal", depthMm: c.length, note: "정밀 목업 원기둥 파냄" });
  });
  return out;
}

const mockupSize = (part: MockupPart): Vec3 | undefined => {
  const boxes = part.solids.map((s) => turned(s.turn) || s.shape === "mesh" ? null : s.shape === "box" || s.shape === "hollowBox" ? s.size : s.shape === "standoff" ? [s.diameter, s.diameter, s.height] : (s.axis ?? "z") === "z" ? [s.diameter, s.diameter, s.length] : null);
  if (part.solids.length !== 1 || !boxes[0]) return undefined; // 여러 도형이면 감싸는 크기를 여기서 다시 계산하지 않는다
  return [...boxes[0]] as Vec3;
};

export function printInputs(project: LocalProject): { inputs: Array<{ input: PrintInput; where: string }>; notBuilt: string[] } {
  const notBuilt: string[] = [];
  const housing = project.housing, form = project.productForm;
  if (!housing) return { inputs: [], notBuilt: ["하우징 계획(set_housing_plan)이 없어 프린트 검사를 하지 않았어요."] };
  // 직접 만든 조각은 상자가 아니라 만든 모양을 쟀다(lib/body/check.ts)
  const printed = housing.regions.filter((r) => PRINT_METHODS.has(r.method) && !madeByShape(project, r));
  // 말랑하거나 휘는 부위: 규칙이 딱딱한 재료 기준이라 검사하지 않는다. 통과가 아니라 '확인하지 못한 것'이다
  for (const r of housing.regions) if (SOFT_METHODS.has(r.method) && !madeByShape(project, r)) notBuilt.push(`${r.name}(${fabLabel(r.method)})은 말랑하거나 휘는 부위라 프린트 규칙 검사를 하지 않았어요. 검사 규칙이 딱딱한 재료 기준이에요. 시험 조각으로 직접 확인해 주세요.`);
  for (const r of housing.regions) if (!knownFab(r.method) && !madeByShape(project, r)) notBuilt.push(`${r.name}(${fabLabel(r.method)}): ${UNCHECKED}. 달그락에 이 방식의 규칙이 없어요.`);
  if (!printed.length) return { inputs: [], notBuilt: [...notBuilt, "3D 프린트로 만드는 부위가 없어 프린트 검사를 하지 않았어요."] };
  const printer = printerFacts(project);
  notBuilt.push(...printer.notes);
  const { fits: slots, loose, notBuilt: slotNotes } = slotFits(project);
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
      const features: Feature[] = [];
      if (r.material.thicknessMm != null) features.push({ id: "wall", name: "벽", type: "wall", thicknessMm: r.material.thicknessMm, ...(box ? { heightMm: box.max[2] - box.min[2] } : {}), note: "하우징 계획 material.thicknessMm" });
      for (const j of r.join) if (j.method === "snap") features.push({ id: `snap-${j.to}`, name: "걸쇠", type: "snap", note: `${j.to}와 스냅 결합: ${j.detail} (걸쇠 치수는 달그락 데이터에 없음)` });
      const mock = currentMockup(project)?.parts.find((p) => p.group === "housing" && (p.id === r.id || p.name === r.name));
      if (mock) features.push(...mockupFeatures(mock).map((f) => ({ ...f, id: `mockup-${f.id}`, name: f.name ?? "형상" })));
      if (features.length) part.features = features;
      return part;
    });
    // 정밀 목업에만 있는 하우징 부위
    for (const m of currentMockup(project)?.parts ?? []) {
      if (m.group !== "housing" || housing.regions.some((r) => r.id === m.id || r.name === m.name)) continue;
      if (kind !== "fdm") continue;
      const size = mockupSize(m);
      parts.push({ id: `mockup-${m.id}`, name: `${m.name}(정밀 목업)`, ...(size ? { sizeMm: size } : {}), features: mockupFeatures(m) });
      notBuilt.push(`정밀 목업의 ${m.name}은(는) 하우징 계획에 없는 부위라 FDM 프린트로 보고 검사했어요.`);
    }
    const fits: Fit[] = [];
    for (const s of slots) {
      if (KIND[s.shaft.method] !== kind) continue;
      // 크기를 아는 끼움: 틈은 크기에서 계산된다. 프린터 오차는 process.dimensionalErrorMm (아래)
      fits.push({ id: s.id, name: fitName(s.shaft, s.hole), kind: "slot", hole: { part: s.hole.id, sizeMm: s.gapMm }, shaft: { part: s.shaft.id, sizeMm: s.heightMm }, retention: s.retention, note: `${s.hole.name} 바닥과 ${s.above.ref}(${s.above.label}) 밑면 사이에 ${eulReul(s.shaft.name)} 끼움: ${s.detail}` });
    }
    for (const l of loose) {
      if (KIND[l.shaft.method] !== kind) continue;
      // 크기를 모르는 끼움: 부위의 toleranceMm는 설계 여유라 designClearanceMm로 넘긴다 (프린터 오차가 아니다)
      const clearance = l.shaft.toleranceMm ?? l.hole.toleranceMm;
      fits.push({ id: l.id, name: l.name, kind: "slot", hole: { part: l.hole.id }, shaft: { part: l.shaft.id }, ...(clearance != null ? { designClearanceMm: clearance } : {}), retention: l.retention, note: l.detail });
    }
    const process: ProcessSpec = { kind };
    const materials = [...new Set(regions.map((r) => r.material.name).filter(Boolean))];
    if (materials.length === 1) process.material = materials[0];
    if (printer.bed) process.bedMm = printer.bed;
    if (kind === "fdm" && printer.nozzleMm != null) process.nozzleMm = printer.nozzleMm;
    if (printer.layerHeightMm != null) process.layerHeightMm = printer.layerHeightMm;
    if (printer.printToleranceMm != null) process.dimensionalErrorMm = printer.printToleranceMm;
    const sup = regions.map((r) => supportsAllowed(r.process));
    if (sup.every((x) => x === false)) process.supportsAllowed = false;
    else if (sup.every((x) => x === true)) process.supportsAllowed = true;
    inputs.push({ input: { process, parts, ...(fits.length ? { fits } : {}) }, where: kind === "fdm" ? "FDM 부위" : "레진 부위" });
  }
  return { inputs, notBuilt };
}

// 메시 검사(checkMesh)는 돌리지 않는다: 달그락에 사람이 올린 실제 STL이 없고, 작업대의 STL(regionStl)은
// 완성품 도형의 상자를 겹쳐 만든 것이라 "틈·겹친 면", "받침 없는 아랫면" 경고가 생성 방식 때문에 늘 나온다.
// 닫힌 덩어리로 만드는 파일에는 checkMesh를 돌린다: 사람이 올린 외형 파일(lib/uploads/analyze.ts)과
// 주형 틀·속 빈 두 쪽 껍데기(lib/housing-solid.ts). 그 결과는 하우징 화면과 get_housing_files에 나온다.

export function printReport(project: LocalProject): CheckerReport | null {
  if (!project.housing) return null;
  const { inputs, notBuilt } = printInputs(project);
  const results = inputs.map(({ input, where }) => ({ result: checkPrint(input, { locale: "ko" }), where }));
  if (results.length) notBuilt.push("STL 파일 검사는 하지 않았어요. 작업대의 STL은 완성품 모양을 상자로 대강 만든 것이라, 검사하면 실제와 상관없는 경고가 나와요. 주형 틀과 속 빈 두 쪽 껍데기 STL, 직접 올린 외형 파일은 닫힌 덩어리라 따로 검사해요(하우징 화면, 외형 파일 화면).");
  return report("print", CHECKER_VERSION.print, RULES, results, notBuilt);
}
