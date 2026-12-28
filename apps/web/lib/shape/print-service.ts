// 프로젝트의 출력 정보를 모은다(서버 전용). 실제 제작 파일(메시)이 있으면 그것을 재고, 없으면 치수에서 어림한다.
//  1. 외형 기록의 몸체: 껍데기·뚜껑을 실제로 깎아(manifold) 그 메시를 잰다. 구멍과 둥근 모서리가 반영된다.
//  2. 몸체가 사람이 올린 외형 파일이면 그 파일을 잰다.
//  3. 하우징 계획이 따로 만든 조각(두 쪽 껍데기)이 있고 외형 기록이 옛 자리에서 읽어 온 어림이면, 그 조각을 잰다.
import { designFiles } from "../body/service";
import { madeByShape, wholeByShape } from "../body/plan";
import { wholePieces } from "../housing-body";
import { plannedPrintHours } from "../print-time";
import { withFilament } from "../filament/report";
import { binaryStl } from "../body/make";
import { parseStl } from "@dalgeurak/print-check";
import { printerFacts } from "../checkers/print";
import { buildRegion } from "../housing-solid";
import { isPrint } from "../housing-make";
import { regionStl } from "../housing";
import { hasLinkedUpload } from "../uploads/link";
import { partStl } from "../mockup-stl";
import type { LocalProject } from "../project-types";
import { analyzeUpload } from "../uploads/analyze";
import { readUpload } from "../uploads/service";
import { checkShape, type FitReport } from "./fit";
import { bedFit, measureMesh, measureShellPieces, printFact, printTotals, readBinaryStl, type BedFit, type PrintFact, type PieceFiles, type PrintMeasure, type PrintTotals } from "./print-estimate";
import { bodyHousingParts, lidPartId, shapeRecordOf, type ShapeBody, type ShapeRecord, type ShapeSource, type Vec3 } from "./record";

export type ProjectShape = {
  record: ShapeRecord | null; source: ShapeSource; fit: FitReport | null;
  facts: PrintFact[]; totals: PrintTotals | null;
  /** 이 프로젝트에 적힌 프린터 판(하우징 계획이나 메이커스페이스). 있으면 조각마다 올라가는지도 준다 */
  ownBed: { size: Vec3; fits: Record<string, BedFit> } | null;
};

function measureStl(bytes: Uint8Array): PrintMeasure | null {
  const fast = readBinaryStl(bytes);
  if (fast) return measureMesh(fast);
  const parsed = parseStl(bytes);
  return parsed.ok ? measureMesh(parsed.mesh) : null;
}

/** 몸체 하나의 껍데기·뚜껑을 실제로 깎아 잰 출력 정보. 깎지 못하면 치수에서 어림한 값을 쓴다 */
export async function bodyPrintFacts(body: ShapeBody, files?: PieceFiles): Promise<PrintFact[]> {
  const parts = bodyHousingParts(body);
  const out: PrintFact[] = [];
  for (const { piece, measure } of measureShellPieces(body)) {
    const part = parts.find((p) => (piece === "lid") === (p.id === lidPartId(body.id)));
    let real: PrintMeasure | null = null;
    try { if (part) { const { stl } = await partStl(part); real = measureStl(stl); if (real) files?.set(`${body.id}:${piece}`, stl); } } catch { /* 치수에서 어림한 값을 쓴다 */ }
    out.push(printFact({ id: `${body.id}:${piece}`, bodyId: body.id, name: `${body.name} ${piece === "lid" ? "뚜껑" : "몸통"}`, source: real ? "mesh" : "shape", measure: real ?? measure, count: body.count }));
  }
  return out;
}

export async function projectShape(project: LocalProject, /** 주면 조각마다의 제작 파일도 담는다 */ files?: PieceFiles): Promise<ProjectShape> {
  const { record, source } = shapeRecordOf(project, undefined, wholePieces(project));
  const units = (project.build?.blueprint?.units ?? []).map((u) => ({ id: u.id, name: u.name }));
  const fit = record ? checkShape(record, units) : null;
  const facts: PrintFact[] = [];

  // 출력 정보는 3D 프린터로 뽑는 설계에만 있다. 몸체를 시트·기성품·천으로 정했으면(출력하는 부위가 없으면) 프린터 값을 보이지 않는다.
  const regions = project.housing?.regions ?? [];
  const printed = regions.length ? regions.some((r) => isPrint(r.method)) : project.buildPlan?.fabrication.needs3DPrint !== false;

  for (const body of printed && !wholeByShape(project) ? record?.bodies ?? [] : []) {
    if (!body.printable) continue;
    if (body.shell.kind === "mesh") {
      try {
        const { upload, bytes } = await readUpload(project, body.shell.uploadId);
        const mesh = analyzeUpload(upload.name, new Uint8Array(bytes)).mesh;
        if (mesh) files?.set(`${body.id}:upload`, binaryStl({ positions: Array.from(mesh.positions), indices: Array.from(mesh.indices) }));
        if (mesh) facts.push(printFact({ id: `${body.id}:upload`, bodyId: body.id, name: body.name, source: "mesh", measure: measureMesh(mesh), count: body.count }));
      } catch { /* 파일을 열지 못하면 이 몸체의 출력 정보는 없다 */ }
      continue;
    }
    facts.push(...await bodyPrintFacts(body, files));
  }

  // 하우징 계획이 낸 두 쪽 껍데기: 외형 기록을 따로 저장하지 않은 프로젝트에서는 이것이 실제로 뽑을 파일이다
  if (source !== "record" && project.housing && project.productForm && !wholeByShape(project)) {
    const regionFacts: PrintFact[] = []; let some = false;
    for (const region of project.housing.regions) {
      if (!isPrint(region.method) || madeByShape(project, region)) continue;
      try {
        const built = await buildRegion(project, region.id);
        const pieces = built?.pieces ?? (hasLinkedUpload(region.id, project.uploads) ? [] : [{ piece: "body", label: "", stl: new TextEncoder().encode(regionStl(region, project.productForm)) }]); some ||= !!built;
        for (const piece of pieces) { const m = measureStl(piece.stl); if (m) files?.set(`housing:${region.id}:${piece.piece}`, piece.stl); if (m) regionFacts.push(printFact({ id: `housing:${region.id}:${piece.piece}`, bodyId: (record?.bodies.find((b) => b.name === region.name || b.name === piece.label) ?? record?.bodies[0])?.id ?? region.id, name: `${region.name} ${piece.label}`.trim(), source: "mesh", measure: m })); }
      } catch { /* 값이 모자라 만들지 못한 부위는 건너뛴다 */ }
    }
    if (some && regionFacts.length) facts.splice(0, facts.length, ...regionFacts);
  }

  // 대장이 직접 만든 조각: 뽑을 파일 그대로 잰다
  if (project.bodyDesign) try { for (const p of await designFiles(project)) { const m = measureStl(p.bed); if (m) files?.set(`body:${p.id}`, p.bed); if (m) facts.push(printFact({ id: `body:${p.id}`, bodyId: record?.bodies[0]?.id ?? "body", name: project.bodyDesign.pieces.find((x) => x.id === p.id)?.name ?? p.id, source: "mesh", measure: m })); } } catch { /* 만들지 못한 조각은 출력 정보가 없다 */ }

  // 하우징 계획에 출력 시간이 있으면 그것이 한 가지 답이다(준비하기·상상하기·만들기가 같은 숫자를 말한다). 조각마다의 시간은 어림의 비율로 나눈다
  const planned = plannedPrintHours(project.housing), rough = facts.reduce((n, f) => n + f.minutes.mid, 0);
  if (planned != null && rough > 0) { const k = (planned * 60) / rough; for (const [i, f] of facts.entries()) { const mid = f.minutes.mid * k; facts[i] = { ...f, minutes: { low: mid, mid, high: mid }, fastMinutes: Math.min(f.fastMinutes, mid) }; } }
  // 정한 필라멘트의 재질과 고른 프린터 빠르기를 넣는다. 정하지 않은 프로젝트의 값은 그대로다
  for (const [i, f] of facts.entries()) facts[i] = withFilament(project, f, planned != null);
  const bed = printerFacts(project).bed ?? null;
  return { record, source, fit, facts, totals: facts.length ? printTotals(facts) : null, ownBed: bed ? { size: bed as Vec3, fits: Object.fromEntries(facts.map((f) => [f.id, bedFit(f.sizeMm, bed as Vec3)])) } : null };
}
