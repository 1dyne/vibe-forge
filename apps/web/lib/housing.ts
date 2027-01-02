import { housingTimeText, regionTimeText } from "./housing-time";
import { madeByShape, ownPiece } from "./body/plan";
import { regionMesh, regionMeshNotes } from "./shape-mesh";
import type { FabMethod, HousingPlan, HousingRegion, LocalProject, MakerProfile, ProductForm, ShapePart } from "./project-types";
import { BATTERY_CLOSED, batteryClosed, feelMismatch, holdsBattery } from "./housing-fit";
import { fabIcon, fabLabel, joinLabel, knownFab, purposeLabel, uncheckedWays } from "./housing-words";
import { freeShape, frontOf, outsideUV, turned, turnPoint, regionBox, shapeVolumeMm3, type Box3 } from "./housing-geom";
import { castVolumeMm3, isCast, isPrint, moldSpec, printToleranceOf, shellSpec, solidFiles, CAST_SPARE, type SolidFile } from "./housing-make";
import { netSvg, pdfPages, unfoldNet } from "./housing-unfold";
import { hasLinkedUpload, uploadOutputsFor } from "./uploads/link";
import { bodyFiles, bodyShape } from "./housing-body";

// 하우징 부위별 제작 방식 (명세서 2차 v0.1 §6): 서버 검증·계산과 산출물 생성.
// 산출물은 ProductForm 도형에서 그대로 만든다(값을 지어내지 않음). 단위 mm.

export { FAB_LABEL, fabIcon, fabLabel, joinLabel, knownFab } from "./housing-words";
/** 말랑하거나 휘는 방식. 딱딱한 프린트용 검사(벽·끼움 공차)는 이 부위에 맞지 않아 돌리지 않고, 그렇다고 알린다 */
export const SOFT_METHODS = new Set<FabMethod>(["print_flex", "soft_cast", "plastic_form", "fabric_sew"]);

const BATTERY = /BAT|배터리|전지|LiPo|리튬|18650|cell/i;
const SEAL = /오링|O-?ring|실리콘|가스켓|gasket|실링|seal/i;

export { regionBox, shapeBox, shapeVolumeMm3, type Box3 } from "./housing-geom";

/** 사용자 도구·접근성으로 이 방식을 직접 할 수 있는지 */
export function feasibility(method: FabMethod, profile: MakerProfile | undefined): HousingRegion["feasible"] {
  const printer = profile?.printerAccess ?? "unanswered";
  if (method === "print_fdm") return printer === "own" || printer === "makerspace_have" || printer === "makerspace" ? "yes" : printer === "service" ? "needs_service" : "unknown";
  if (method === "print_resin") return printer === "service" ? "needs_service" : "unknown";
  // 말랑한 필라멘트는 프린터마다 되는 곳과 안 되는 곳이 있어, 프린터가 있어도 '확인 필요'다
  if (method === "print_flex") return printer === "service" ? "needs_service" : "unknown";
  if (method === "soft_cast") return "unknown";
  if (method === "plastic_form") return (profile?.tools ?? []).some((t) => /열풍기|히팅건|heat ?gun/i.test(t)) ? "yes" : "unknown";
  if (method === "laser_cut") return "needs_service";
  if (method === "resin_cast") return "unknown";
  return knownFab(method) ? "yes" : "unknown";
}

export type HousingCheck = { problems: string[]; warnings: string[] };

/** 저장할 때의 검사. problems는 계획이 무엇을 가리키는지 알 수 없는 것(겹친 id, 없는 도형)뿐이고, 나머지는 저장한 뒤 warnings로 알린다. */
export function checkHousing(plan: Omit<HousingPlan, "totals" | "updatedAt" | "risks"> & { risks?: string[] }, project: LocalProject): HousingCheck {
  const problems: string[] = [], warnings: string[] = [];
  const form = project.productForm;
  if (!form) problems.push("먼저 set_product_form으로 완성품 형태를 정하세요. 부위는 그 도형(shape)을 가리켜요.");
  const ids = new Set<string>();
  const used = new Map<number, string>();
  for (const r of plan.regions) {
    if (ids.has(r.id)) problems.push(`부위 id ${r.id}가 중복돼요`); ids.add(r.id);
    for (const i of r.shapeRefs) {
      if (!form?.shape[i]) problems.push(`${r.name}: shapeRefs ${i}번 도형이 완성품 형태에 없어요`);
      else if (used.has(i)) warnings.push(`${i}번 도형(${form.shape[i].name})이 ${used.get(i)}와 ${r.name} 두 부위에 들어 있어요`);
      else used.set(i, r.name);
    }
    if (r.method !== "none" && !r.material.name.trim()) warnings.push(`${r.name}: 재료를 정하세요`);
    const t = r.material.thicknessMm;
    if (r.method === "print_fdm" || r.method === "print_resin") {
      if (t == null || t < 1.2) warnings.push(`${r.name}: 프린트 벽 두께는 1.2mm 이상이어야 해요 (material.thicknessMm)`);
      if (r.toleranceMm == null) warnings.push(`${r.name}: 끼워 맞춤 공차(toleranceMm, FDM 보통 0.2~0.3mm)를 넣으세요`);
      if (!r.process.some((p) => /방향|orientation|서포트|support/i.test(p))) warnings.push(`${r.name}: 출력 방향과 서포트 여부를 process에 적어 주세요`);
    }
    if (r.method === "pp_sheet" && (t == null || t < 0.3 || t > 1.5)) warnings.push(`${r.name}: PP 시트 두께는 0.3~1.5mm 사이로 정하세요 (보통 0.5·0.75·1.0). 더 두꺼운 판을 자르고 열로 굽혀 만들 거면 method를 plastic_form으로 바꿔 주세요.`);
    // 말랑한 3D 프린트: 딱딱한 프린트의 벽 두께 하한(1.2mm)을 그대로 지킨다. 끼움 공차는 요구하지 않는다(말랑해서 끼움으로 고정하지 않는다)
    if (r.method === "print_flex") {
      if (t == null || t < 1.2) warnings.push(`${r.name}: 말랑한 프린트도 벽 두께는 1.2mm 이상이어야 해요 (material.thicknessMm). 더 얇고 부드러운 것이 필요하면 원단(fabric_sew)이나 말랑한 주형(soft_cast)을 골라 주세요.`);
      if (!/\d{2}\s*A|shore|쇼어|경도/i.test(r.material.name)) warnings.push(`${r.name}: 말랑한 정도(경도, 예: TPU 95A·85A)가 재료 이름에 없어요. 숫자가 작을수록 부드럽고 뽑기 어려워요. 아직 모르면 '확인 필요'로 두세요.`);
      warnings.push(`${r.name}: 말랑한 필라멘트(TPU)는 프린터에 따라 뽑지 못하기도 해요. 쓰려는 프린터·메이커스페이스·대행에서 TPU 출력이 되는지 먼저 물어보세요.`);
      warnings.push(`${r.name}: 얼마나 휘는지는 벽 두께와 속 채움에 따라 달라요. 작은 시험 조각을 먼저 뽑아 손으로 눌러 보고 두께를 정하세요.`);
      if (!r.process.some((p) => /방향|orientation|서포트|support/i.test(p))) warnings.push(`${r.name}: 출력 방향과 서포트 여부를 process에 적어 주세요`);
    }
    if (r.method === "soft_cast") {
      if (t == null) warnings.push(`${r.name}: 말랑한 주형은 벽 두께(material.thicknessMm)를 정해야 틀을 만들 수 있어요`);
      if (r.process.length < 3) warnings.push(`${r.name}: 말랑한 주형은 틀 만들기 → 섞어 붓기 → 굳히고 빼기 순서를 process에 3단계 이상 적어 주세요`);
      warnings.push(`${r.name}: 말랑한 재료는 딱딱한 틀(음각)에 부어서 만들어요. 작업대에서 두 쪽 틀과 밑판 STL을 받을 수 있어요. 달그락이 실제로 뽑아 부어 본 틀은 아니니, 작은 시험 조각으로 먼저 확인하세요. 같이 나오는 다른 STL은 완성 모양(원형)이에요.`);
      warnings.push(`${r.name}: 얇은 벽은 찢어지기 쉬워요. 작은 시험 조각을 먼저 부어 보고 두께를 정하세요.`);
    }
    if (r.method === "plastic_form") {
      if (t == null || t <= 1.5 || t > 6) warnings.push(`${r.name}: 두꺼운 플라스틱 판은 1.5mm 초과 6mm 이하로 정하세요 (material.thicknessMm). 1.5mm 이하면 칼금으로 접는 pp_sheet가 맞아요.`);
      if (!r.process.some((p) => /열|데우|굽|heat|bend/i.test(p))) warnings.push(`${r.name}: 어디를 어떻게 데워 굽히는지(열풍기, 굽히는 자리, 대고 굽힐 틀)를 process에 적어 주세요`);
      warnings.push(`${r.name}: 두꺼운 판은 칼금으로 접히지 않아요. 톱·칼로 자르고 열풍기로 데워 굽혀요. 장갑을 끼고 환기하고, 데운 판은 식을 때까지 맨손으로 잡지 않아요.`);
      if (/pp|폴리프로필렌/i.test(r.material.name) && r.join.some((j) => j.method === "glue" || j.method === "tape")) warnings.push(`${r.name}: PP는 접착제·테이프가 잘 붙지 않는 재료예요. 붙는지 자투리로 먼저 해 보고, 안 되면 나사·끈·벨크로·꿰매기로 고정하세요.`);
      warnings.push(`${r.name}: 금형에 녹여 찍는 PP(사출 성형)는 개인이 만들기 어려워요. 그 방식을 원하면 대행 견적이 필요해요.`);
    }
    if (SOFT_METHODS.has(r.method) && r.join.some((j) => j.method === "screw" || j.method === "heat_insert" || j.method === "snap")) warnings.push(`${r.name}: 말랑하거나 휘는 부위는 나사·열 인서트·끼움 걸쇠가 잘 버티지 못해요. 꿰매기·벨크로·딱딱한 속틀에 고정하는 방법을 함께 보세요.`);
    if (r.method === "soft_cast" && plan.environment.skinContact) warnings.push(`${r.name}: 피부에 닿아요. 제조사가 피부 접촉용이라고 밝힌 재료인지 안전 자료로 확인하세요. 달그락은 그 재료가 피부에 안전한지 판단하지 못해요.`);
    if ((r.method === "print_fdm" || r.method === "print_resin" || r.method === "print_flex") && r.shapeRefs.some((i) => form?.shape[i] && (form.shape[i].primitive === "sphere" || form.shape[i].primitive === "cone"))) warnings.push(`${r.name}: 공·원뿔 모양은 속이 빈 두 쪽 껍데기 STL로 따로 내요(작업대). 가르는 면은 부위의 split으로 바꿀 수 있어요. 한 덩어리 STL은 겉모양 참고용이에요. 두 쪽이 실제로 잘 맞는지는 뽑아 봐야 알아요.`);
    if ((r.method === "laser_cut" || r.method === "foam_board") && t == null) warnings.push(`${r.name}: 판재 두께를 정하세요`);
    if (r.method === "resin_cast" && r.process.length < 3) warnings.push(`${r.name}: 레진 주형은 원형 → 몰드 → 주입·경화 순서를 process에 3단계 이상 적어 주세요`);
    // 기성품: 구매 링크가 있거나, 사용자가 매장에서 잰 기록(record_ready_made)이 있어야 한다. 어느 물건인지 모르는 채로 저장하지 않는다
    if (r.method === "off_the_shelf" && !r.outputs.some((o) => o.kind === "buy_link" && o.url) && !(project.housingChoice?.candidates ?? []).some((c) => c.measuredInnerMm && c.basis === "measured")) warnings.push(`${r.name}: 기성 케이스는 구매 링크(outputs buy_link url)나 사용자가 잰 기성품 기록(record_ready_made)이 필요해요`);
    if (r.method === "pp_sheet" && !r.join.some((j) => j.method === "tape" || j.method === "glue" || j.method === "slot")) warnings.push(`${r.name}: PP 시트는 양면테이프·접착·끼움 중 무엇으로 붙일지 join에 적어 주세요`);
    if ((r.method === "print_resin" || r.method === "resin_cast") && plan.environment.skinContact) warnings.push(`${r.name}: 피부에 닿는 레진은 완전 경화(후경화)와 코팅이 필요해요. 덜 굳은 레진은 피부 자극을 일으킬 수 있어요.`);
    for (const j of r.join) if (!plan.regions.some((x) => x.id === j.to) && j.to !== "internal" && j.to !== "base") warnings.push(`${r.name}: 결합 대상 ${j.to}가 부위 id에 없어요`);
  }
  if (form) for (const [i, s] of form.shape.entries()) if (!used.has(i)) warnings.push(`${i}번 도형(${s.name})이 어느 부위에도 없어요`);
  // 몸의 느낌(형태 질문에서 받은 값)과 고른 방식이 어긋나면 알린다
  warnings.push(...feelMismatch(form?.bodyFeel, plan.regions.map((r) => r.method)));
  if (form?.partsOnly) warnings.push("완성품 형태가 아직 임시(부품만)예요. 외형을 넣어 set_product_form으로 형태를 확정해야 제작 파일과 목업 승인이 열려요.");
  const shape = form ? bodyShape({ ...project, housing: plan as HousingPlan }) : null;
  // 내부 부품이 들어가는 부위 안에 공차까지 포함해 들어가는지
  for (const part of form?.internals ?? []) {
    const [px, py, pz] = part.position, [sx, sy, sz] = part.size;
    const holder = plan.regions.find((r) => { const b = regionBox(r, form); return b && px >= b.min[0] && px <= b.max[0] && py >= b.min[1] && py <= b.max[1] && pz + sz / 2 >= b.min[2] && pz + sz / 2 <= b.max[2]; });
    // 조립하는 몸체는 설계 검사(checkers/body)가 서보의 축과 창까지 헤아려 따로 본다
    if (!holder || shape?.regions.has(holder.id)) continue;
    const b = regionBox(holder, form)!, wall = holder.material.thicknessMm ?? 0, tol = holder.toleranceMm ?? 0;
    const fits = px - sx / 2 >= b.min[0] + wall + tol && px + sx / 2 <= b.max[0] - wall - tol && py - sy / 2 >= b.min[1] + wall + tol && py + sy / 2 <= b.max[1] - wall - tol && pz >= b.min[2] + wall && pz + sz <= b.max[2] - (holder.method === "none" ? 0 : wall);
    if (!fits) warnings.push(`${part.ref}(${part.label})가 ${holder.name} 안에 벽 ${wall}mm·공차 ${tol}mm를 빼면 들어가지 않을 수 있어요`);
  }
  const hasBattery = holdsBattery(project);
  // 전지를 꺼낼 길이 없는 것은 가장 먼저 보인다. 저장은 막지 않고, 안전 확인 목록에도 사람이 눌러야 하는 항목으로 들어간다(lib/safety.ts)
  if (batteryClosed({ ...project, housing: plan as HousingPlan })) warnings.unshift(BATTERY_CLOSED);
  warnings.push(...uncheckedWays(plan.regions), ...regionMeshNotes(project, plan.regions));
  if (plan.environment.water !== "none" && !plan.regions.some((r) => r.join.some((j) => SEAL.test(j.detail)))) warnings.push(`물(${plan.environment.water})에 닿아요. 결합부에 오링·실리콘·가스켓 같은 실링이 없어요.`);
  if (plan.environment.skinContact && plan.environment.water === "none") warnings.push("피부에 닿는 물건은 땀이 닿아요. 땀이 안으로 스며들 틈(충전 구멍·이음매)을 어떻게 막을지 정하고, environment.water를 splash로 바꿔 주세요.");
  if (plan.environment.skinContact && hasBattery) warnings.push("전지가 몸에 닿는 면 바로 뒤에 오지 않게 하고, 전지와 피부 사이에 한 겹(보드·판·천)을 두세요. 뜨거워지면 바로 벗을 수 있어야 해요.");
  if (plan.environment.childUse) warnings.push("아이가 써요: 지름 31.7mm보다 작은 부품은 삼킬 수 있어요. 배터리 덮개는 나사로 잠가 주세요.");
  if (plan.environment.heatSources.length) warnings.push(`열이 나는 곳(${plan.environment.heatSources.join(", ")}) 근처에 통풍 구멍을 두고 PLA 대신 PETG 이상을 고려하세요.`);
  return { problems, warnings };
}

/** 서버가 다시 계산하는 값: 가능 여부, 산출물 상태, 합계, 위험 */
export function finalizeHousing(plan: Omit<HousingPlan, "totals" | "updatedAt" | "risks"> & { risks?: string[] }, project: LocalProject, warnings: string[]): HousingPlan {
  const profile = project.workflow?.profile;
  const regions = plan.regions.map((r) => {
    return { ...r, outputs: regionOutputs(r, { ...project, housing: plan as HousingPlan }), feasible: feasibility(r.method, profile) };
  });
  const costs = regions.map((r) => r.costKRW), times = regions.map((r) => r.timeHours);
  const sum = (xs: Array<number | null>) => xs.reduce<number>((a, x) => a + (x ?? 0), 0);
  return {
    ...plan, regions,
    totals: { costKRW: costs.some((c) => c != null) ? sum(costs) : null, timeHours: times.some((t) => t != null) ? sum(times) : null, partial: costs.some((c) => c == null) || times.some((t) => t == null) },
    risks: [...new Set([...(plan.risks ?? []), ...warnings])],
    updatedAt: new Date().toISOString()
  };
}

/**
 * 부위의 outputs를 서버가 다시 짠다: 사람이 준 것(구매 링크 등) + 서버가 만드는 파일 + 아직 못 만드는 파일 + 올린 파일.
 * 올린 파일이 연결된 부위는 달그락이 만든 STL을 내놓지 않는다(올린 파일이 그 부위의 제작 파일이다).
 */
export function regionOutputs(r: HousingRegion, project: Pick<LocalProject, "id" | "uploads"> & Partial<Pick<LocalProject, "productForm" | "housing" | "workflow" | "bodyDesign">>): HousingRegion["outputs"] {
  const body = project.housing && project.productForm ? bodyFiles(project as LocalProject, r.id) : null, mesh = regionMesh(r, project.productForm), generated = body || mesh ? [] : generatedKinds(r.method);
  const piece = ownPiece(project, r);
  if (madeByShape(project, r)) return (project.bodyDesign?.pieces ?? []).filter((p) => (piece ? p.id === piece.id || p.regionId === r.id : !p.regionId || p.regionId === r.id)).map((p) => ({ kind: "stl" as const, status: "ready" as const, note: `작업대에서 내려받기 · ${p.name}` }));
  const linked = uploadOutputsFor(r.id, project.uploads, project.id, r.method);
  const form = project.productForm;
  const made: HousingRegion["outputs"] = generated.filter((kind) => !(kind === "stl" && linked.length)).map((kind) => {
    // 값이 모자라 만들지 못하는 파일은 '준비됨'이 아니라, 무엇을 정해야 하는지를 적어 둔다
    if (form && (kind === "dxf_unfold" || kind === "pdf_unfold")) { const net = unfoldNet(r, form); if (net.ask) return { kind, status: "todo" as const, note: net.ask }; }
    if (form && kind === "svg_cut" && r.shapeRefs.some((i) => form.shape[i] && freeShape(form.shape[i]))) return { kind, status: "todo" as const, note: "돌려 놓은 모양이라 판을 저절로 나누지 못했어요" };
    if (form && kind === "mold_stl") {
      const plan = solidFiles(r, form, printToleranceOf(project));
      if (plan.blocked) return { kind, status: "todo" as const, note: plan.blocked };
      if (plan.questions.length) return { kind, status: "ready" as const, note: `작업대에서 내려받기 · 틀 왼쪽·오른쪽·밑판 · 정할 것 ${plan.questions.length}가지가 남아 있어요: ${plan.questions.join(" ")}` };
    }
    return { kind, status: "ready" as const, note: outputNote(r.method, kind) };
  });
  if (mesh && !linked.length) made.push({ kind: "stl", status: "todo", note: `${mesh.from === "piece" ? "만든 조각" : "올린 파일"} '${mesh.id}'을 찾지 못해서 이 부위의 파일이 없어요` });
  // 공·원뿔이 있거나 가르는 면(split)을 정한 프린트 부위: 속 빈 두 쪽 껍데기
  if (body && !linked.length) made.push({ kind: "shell_stl", status: "ready", note: `작업대에서 내려받기 · ${body.length > 1 ? `${body.length}조각 (${body.map((f) => f.label).join(", ")})` : "나사 구멍까지 낸 통"}` });
  else if (form && isPrint(r.method) && !linked.length && !mesh) {
    const shell = shellSpec(r, form, printToleranceOf(project));
    if (shell.applies) made.push({ kind: "shell_stl", status: "ready", note: `작업대에서 내려받기 · 속 빈 두 쪽 껍데기 (${shell.reason})${shell.questions.length ? ` · ${shell.questions.join(" ")}` : ""}` });
  }
  const own = new Set<string>([...generatedKinds(r.method), "shell_stl", ...honestTodo(r.method).map((h) => h.kind)]);
  return [
    ...r.outputs.filter((o) => o.kind !== "upload" && !own.has(o.kind)),
    ...made,
    ...honestTodo(r.method),
    ...linked
  ];
}

/** 방식마다 서버가 만드는 파일 종류. 속 빈 두 쪽 껍데기(shell_stl)는 도형에 따라 달라 regionOutputs가 따로 붙인다 */
export function generatedKinds(method: FabMethod): HousingRegion["outputs"][number]["kind"][] {
  if (method === "print_fdm" || method === "print_resin" || method === "print_flex") return ["stl"];
  if (method === "pp_sheet" || method === "plastic_form") return ["dxf_unfold", "pdf_unfold"];
  if (method === "laser_cut" || method === "foam_board") return ["svg_cut"];
  if (method === "resin_cast" || method === "soft_cast") return ["stl", "mold_plan", "mold_stl"];
  return [];
}

/** 서버가 만든 파일에 붙는 한 줄. 말랑한 부위의 파일은 '그대로 맞는 파일'인 척하지 않는다 */
function outputNote(method: FabMethod, kind: HousingRegion["outputs"][number]["kind"]): string {
  if (method === "print_flex" && kind === "stl") return "작업대에서 내려받기 · 모양 참고용이에요. 딱딱한 상자 기준으로 만든 파일이라, 말랑한 TPU로 뽑으면 얼마나 휘는지는 시험 출력으로 확인해야 해요 (확인 필요)";
  if (method === "soft_cast" && kind === "stl") return "작업대에서 내려받기 · 완성 모양(원형)이에요. 말랑한 재료를 부을 틀은 따로 있는 틀 STL이에요";
  if (kind === "mold_plan") return "작업대에서 내려받기 · 틀 만들기와 붓는 순서, 어림 양 (완성품 도형 기준)";
  if (kind === "mold_stl") return "작업대에서 내려받기 · 틀 왼쪽·오른쪽·밑판 STL (붓는 구멍, 공기 구멍, 맞춤 핀 포함). 실제로 뽑아 부어 본 틀이 아니에요";
  if (kind === "dxf_unfold") return method === "plastic_form" ? "작업대에서 내려받기 · 1:1 전개도 SVG. 회색 띠는 접는 홈을 낼 자리예요 (두꺼운 판)" : "작업대에서 내려받기 · 1:1 전개도 SVG. 파란 점선은 칼등으로 금을 긋고 접어요 (얇은 시트)";
  if (kind === "pdf_unfold") return "작업대에서 내려받기 · 1:1 전개도 PDF (A4 여러 장으로 나눠 인쇄, 배율 100%). SVG와 같은 그림, 같은 한글 안내가 나와요";
  return "작업대에서 내려받기 (완성품 도형 기준)";
}

/** 서버가 만들지 못하는 파일. 없다고 숨기지 않고 '아직 못 만들어요'로 목록에 남긴다 */
function honestTodo(method: FabMethod): HousingRegion["outputs"] {
  if (method === "fabric_sew") return [{ kind: "pattern_pdf", status: "todo", note: "옷본(패턴)은 달그락이 아직 만들지 못해요. 줄자로 둘레를 재서 종이 본을 먼저 만들어 대 보세요" }];
  return [];
}

// ───────────── STL ─────────────

type V = [number, number, number];
type Tri = [V, V, V];
function quad(a: V, b: V, c: V, d: V): Tri[] { return [[a, b, c], [a, c, d]]; }
/** 축 정렬 상자 (바깥을 향하는 면) */
function boxTris(x0: number, y0: number, z0: number, x1: number, y1: number, z1: number): Tri[] {
  const p = (x: number, y: number, z: number): V => [x, y, z];
  return [
    ...quad(p(x0, y0, z0), p(x0, y1, z0), p(x1, y1, z0), p(x1, y0, z0)), // 아래
    ...quad(p(x0, y0, z1), p(x1, y0, z1), p(x1, y1, z1), p(x0, y1, z1)), // 위
    ...quad(p(x0, y0, z0), p(x1, y0, z0), p(x1, y0, z1), p(x0, y0, z1)), // 앞(-y)
    ...quad(p(x0, y1, z0), p(x0, y1, z1), p(x1, y1, z1), p(x1, y1, z0)), // 뒤(+y)
    ...quad(p(x0, y0, z0), p(x0, y0, z1), p(x0, y1, z1), p(x0, y1, z0)), // 왼(-x)
    ...quad(p(x1, y0, z0), p(x1, y1, z0), p(x1, y1, z1), p(x1, y0, z1))  // 오(+x)
  ];
}
/** 원기둥·고리(속이 빈 원통). rIn=0이면 꽉 찬 원기둥 */
function ringTris(cx: number, cy: number, z0: number, z1: number, rOut: number, rIn: number, rTop = rOut, seg = 48): Tri[] {
  const out: Tri[] = [];
  for (let i = 0; i < seg; i++) {
    const a0 = (i / seg) * Math.PI * 2, a1 = ((i + 1) / seg) * Math.PI * 2;
    const P = (r: number, a: number, z: number): V => [cx + Math.cos(a) * r, cy + Math.sin(a) * r, z];
    out.push(...quad(P(rOut, a0, z0), P(rOut, a1, z0), P(rTop, a1, z1), P(rTop, a0, z1)));
    if (rIn > 0) {
      out.push(...quad(P(rIn, a1, z0), P(rIn, a0, z0), P(rIn, a0, z1), P(rIn, a1, z1)));
      out.push(...quad(P(rIn, a0, z0), P(rIn, a1, z0), P(rOut, a1, z0), P(rOut, a0, z0)).map((t) => [t[0], t[2], t[1]] as Tri));
      out.push(...quad(P(rIn, a0, z1), P(rTop, a0, z1), P(rTop, a1, z1), P(rIn, a1, z1)).map((t) => [t[0], t[2], t[1]] as Tri));
    } else {
      out.push([[cx, cy, z0], P(rOut, a1, z0), P(rOut, a0, z0)]);
      if (rTop > 0) out.push([[cx, cy, z1], P(rTop, a0, z1), P(rTop, a1, z1)]);
    }
  }
  return out;
}
function sphereTris(cx: number, cy: number, cz: number, rx: number, ry: number, rz: number, seg = 32, rings = 16): Tri[] {
  const out: Tri[] = [];
  const P = (i: number, j: number): V => { const th = (j / rings) * Math.PI, ph = (i / seg) * Math.PI * 2; return [cx + rx * Math.sin(th) * Math.cos(ph), cy + ry * Math.sin(th) * Math.sin(ph), cz + rz * Math.cos(th)]; };
  for (let j = 0; j < rings; j++) for (let i = 0; i < seg; i++) out.push(...quad(P(i, j), P(i, j + 1), P(i + 1, j + 1), P(i + 1, j)).map((t) => [t[0], t[2], t[1]] as Tri));
  return out;
}

/**
 * 부위 STL. 상자·원기둥은 위가 열린 껍데기(바닥 + 벽, 두께 = material.thicknessMm),
 * 공·원뿔은 꽉 찬 외형. 붙은 면이 겹치는 곳은 슬라이서의 '메시 수리'가 합친다.
 */
export function regionStl(region: HousingRegion, form: ProductForm): string {
  const t = Math.max(1.2, region.material.thicknessMm ?? 2);
  const tris: Tri[] = [];
  for (const i of region.shapeRefs) {
    const s = form.shape[i]; if (!s) continue;
    const [sx, sy, sz] = s.size, [px, py, pz] = s.position, from = tris.length;
    if (s.primitive === "box") {
      const x0 = px - sx / 2, x1 = px + sx / 2, y0 = py - sy / 2, y1 = py + sy / 2, z0 = pz, z1 = pz + sz;
      if (sx <= 2 * t + 1 || sy <= 2 * t + 1 || sz <= t + 1) tris.push(...boxTris(x0, y0, z0, x1, y1, z1));
      else {
        tris.push(...boxTris(x0, y0, z0, x1, y1, z0 + t));
        tris.push(...boxTris(x0, y0, z0 + t, x1, y0 + t, z1), ...boxTris(x0, y1 - t, z0 + t, x1, y1, z1));
        tris.push(...boxTris(x0, y0 + t, z0 + t, x0 + t, y1 - t, z1), ...boxTris(x1 - t, y0 + t, z0 + t, x1, y1 - t, z1));
      }
    } else if (s.primitive === "cylinder") {
      const r = Math.min(sx, sy) / 2;
      if (r <= t + 1 || sz <= t + 1) tris.push(...ringTris(px, py, pz, pz + sz, r, 0));
      else { tris.push(...ringTris(px, py, pz, pz + t, r, 0)); tris.push(...ringTris(px, py, pz + t, pz + sz, r, r - t)); }
    } else if (s.primitive === "cone") {
      tris.push(...ringTris(px, py, pz, pz + sz, Math.min(sx, sy) / 2, 0, 0.0001));
    } else {
      tris.push(...sphereTris(px, py, pz + sz / 2, sx / 2, sy / 2, sz / 2));
    }
    if (turned(s.rotation)) for (let k = from; k < tris.length; k++) tris[k] = tris[k].map((v) => turnPoint(v, s.rotation!, [px, py, pz + sz / 2])) as Tri;
  }
  // 도형의 좌표는 앞이 +y라 그대로 내보내면 화면과 거울상이다. y를 뒤집고 면의 차례도 바꿔 겉이 밖을 보게 한다
  const out = tris.map((t) => [t[0], t[2], t[1]].map(([x, y, z]) => [x, -y, z]) as Tri);
  const n = (a: V, b: V, c: V) => { const u = [b[0] - a[0], b[1] - a[1], b[2] - a[2]], v = [c[0] - a[0], c[1] - a[1], c[2] - a[2]]; const x = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]]; const l = Math.hypot(x[0], x[1], x[2]) || 1; return x.map((k) => (k / l).toFixed(5)).join(" "); };
  const f = (v: V) => v.map((k) => k.toFixed(3)).join(" ");
  const name = `dalgeurak_${region.id}`;
  return `solid ${name}\n${out.map(([a, b, c]) => `facet normal ${n(a, b, c)}\n outer loop\n  vertex ${f(a)}\n  vertex ${f(b)}\n  vertex ${f(c)}\n endloop\nendfacet`).join("\n")}\nendsolid ${name}\n`;
}

// ───────────── PP 전개도 · 레이저 판 ─────────────

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]!));
type Hole = { face: "front" | "back" | "left" | "right" | "top" | "bottom"; u: number; v: number; w: number; h: number; name: string };

/** 부위 상자에 닿는 겉 기능(버튼·포트 등)의 구멍: 면을 밖에서 마주 볼 때 왼쪽 아래에서 잰 좌표 mm */
function regionHoles(region: HousingRegion, form: ProductForm): { box: Box3; holes: Hole[] } | null {
  const box = regionBox(region, form); if (!box) return null;
  const [x0, y0, z0] = box.min, [x1, y1] = box.max;
  const holes: Hole[] = [], front = frontOf(form);
  for (const f of form.features) {
    const [fx, fy, fz] = f.position, [a, b] = f.size;
    const inside = fx >= x0 - 6 && fx <= x1 + 6 && fy >= y0 - 6 && fy <= y1 + 6 && fz >= z0 - 6 && fz <= box.max[2] + 6;
    if (!inside) continue;
    const [u, v] = outsideUV({ min: [x0, y0, z0], max: box.max }, front, f.facing, [fx, fy, fz]);
    holes.push({ face: f.facing, u, v, w: a, h: b, name: f.name });
  }
  return { box, holes };
}

/** PP 전개도 (1:1 mm) SVG. 그리는 일은 lib/housing-unfold.ts가 한다. 만들 수 없으면(정할 값이 빠졌으면) null */
export function ppUnfoldSvg(region: HousingRegion, form: ProductForm): string | null {
  const r = unfoldNet(region, form);
  return r.net ? netSvg(r.net) : null;
}

/** 레이저·폼보드: 상자 6면을 따로 자르는 판 (1:1 mm). 맞대기 결합 기준, 커프 보정 없음 */
export function laserPanelsSvg(region: HousingRegion, form: ProductForm): string | null {
  if (region.shapeRefs.some((i) => form.shape[i] && freeShape(form.shape[i]))) return null;
  const r = regionHoles(region, form); if (!r) return null;
  const t = region.material.thicknessMm ?? 3;
  const W = r.box.max[0] - r.box.min[0], D = r.box.max[1] - r.box.min[1], H = r.box.max[2] - r.box.min[2], G = 6, M = 10;
  // 바닥·뚜껑은 전체, 앞·뒤는 폭 전체 × (높이 - 2t), 왼·오는 (깊이 - 2t) × (높이 - 2t)
  const list: Array<{ face: Hole["face"]; w: number; h: number; label: string }> = [
    { face: "bottom", w: W, h: D, label: "바닥" }, { face: "top", w: W, h: D, label: "뚜껑" },
    { face: "front", w: W, h: H - 2 * t, label: "앞" }, { face: "back", w: W, h: H - 2 * t, label: "뒤" },
    { face: "left", w: D - 2 * t, h: H - 2 * t, label: "왼" }, { face: "right", w: D - 2 * t, h: H - 2 * t, label: "오" }
  ];
  let x = M, y = M, rowH = 0; const maxW = Math.max(300, W * 2 + G * 3);
  const shapes: string[] = [];
  for (const p of list) {
    if (x + p.w > maxW) { x = M; y += rowH + G; rowH = 0; }
    shapes.push(`<rect x="${x}" y="${y}" width="${p.w.toFixed(2)}" height="${p.h.toFixed(2)}" fill="none" stroke="#f00" stroke-width=".1"/><text x="${x + 2}" y="${y + 5}" font-size="4" fill="#00f">${p.label}</text>`);
    for (const h of r.holes.filter((hh) => hh.face === p.face)) {
      const cx = x + Math.min(p.w, Math.max(0, h.face === "left" || h.face === "right" ? h.u - t : h.u)), cy = y + p.h - Math.min(p.h, Math.max(0, h.face === "top" || h.face === "bottom" ? h.v : h.v - t));
      shapes.push(`<rect x="${(cx - h.w / 2).toFixed(2)}" y="${(cy - h.h / 2).toFixed(2)}" width="${h.w}" height="${h.h}" fill="none" stroke="#f00" stroke-width=".1"/>`);
    }
    x += p.w + G; rowH = Math.max(rowH, p.h);
  }
  const totalH = y + rowH + M + 14;
  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${maxW + M}mm" height="${totalH}mm" viewBox="0 0 ${maxW + M} ${totalH}">
<title>${esc(region.name)} 판 재단 (1:1)</title>
${shapes.join("\n")}
<text x="${M}" y="${totalH - 6}" font-size="4">${esc(region.name)} · ${esc(region.material.name)} ${t}mm · 빨간 선 = 자르기(0.1mm 선) · 맞대기 결합 기준이며 커프(보통 0.1~0.2mm) 보정은 하지 않았어요</text>
</svg>
`;
}

/** 틀 파일 설명(주형 계획 글에 들어간다): 무엇이 나오고, 어떤 값으로 만들었고, 무엇을 사람이 정해야 하는지 */
function moldFilesMd(region: HousingRegion, form: ProductForm, tol: number | null): string {
  const spec = moldSpec(region, form, tol);
  if (spec.blocked) return `## 틀 파일\n\n아직 만들지 않았어요. ${spec.blocked}\n`;
  const hasCore = spec.cores.some((c) => c.kind !== "none");
  return `## 틀 파일 (작업대에서 받는 STL 세 개)

- 틀 왼쪽, 틀 오른쪽: 가운데에서 갈라지는 두 쪽이에요. 딱딱한 재료(PLA·PETG)로 뽑아요.
- 틀 밑판${hasCore ? "과 속심: 안 부품이 들어갈 자리를 비워 두는 덩어리가 밑판에 붙어 있어요." : ": 틀의 열린 쪽을 막는 판이에요."}
- 부을 때는 밑판을 바닥에 놓고 두 쪽을 세워 맞춘 뒤, 위에 난 붓는 구멍으로 부어요. 부품은 뒤집힌 채(바닥이 위) 만들어져요.

| 값 | 얼마 | 어디서 온 값 |
|---|---|---|
| 틀 벽 여유 | ${spec.marginMm} mm | ${region.mold?.marginMm != null ? "부위에 정한 값(mold.marginMm)" : "달그락 기본 값"} |
| 부품 벽 두께 | ${spec.wallMm ?? "정하지 않음"}${spec.wallMm != null ? " mm" : ""} | 부위의 material.thicknessMm |
| 빼기 기울기 | ${region.mold?.draftDeg != null ? `${spec.draftDeg}도` : "정하지 않음 (0도로 만듦)"} | ${region.mold?.draftDeg != null ? "부위에 정한 값(mold.draftDeg)" : "달그락에 정해 둔 값이 없어요. 사람이 정해요"} |
| 붓는 구멍 | 지름 ${spec.pourMm} mm | 틀 벽 여유에서 2mm를 뺀 값 |
| 공기 구멍 | 지름 ${spec.ventMm} mm | 프린트 검사 규칙의 구멍 지름 하한 |
| 맞춤 핀 | ${spec.pinClearanceMm != null ? `지름 ${spec.pinMm} mm, 여유 ${spec.pinClearanceMm} mm` : "넣지 않음"} | 핀 지름은 프린트 검사 규칙, 여유는 끼움 공차 |

${spec.questions.length ? `### 사람이 정해야 하는 것\n${spec.questions.map((q) => `- ${q}`).join("\n")}\n\n` : ""}${spec.notes.length ? `### 알아 둘 것\n${spec.notes.map((q) => `- ${q}`).join("\n")}\n\n` : ""}달그락이 이 틀을 실제로 뽑아 부어 본 것은 아니에요. 작은 시험 조각으로 먼저 확인해 주세요.
`;
}

/** 레진 주형 계획: 원형·몰드 상자·실리콘·레진 양. 벽 두께가 있고 속을 비울 수 있는 도형은 속 빈 모양으로 센다 */
export function moldPlanMd(region: HousingRegion, form: ProductForm, printToleranceMm: number | null = null): string | null {
  if (region.method === "soft_cast") return softMoldPlanMd(region, form, printToleranceMm);
  const box = regionBox(region, form); if (!box) return null;
  const W = box.max[0] - box.min[0], D = box.max[1] - box.min[1], H = box.max[2] - box.min[2], m = 10;
  const solidMl = region.shapeRefs.reduce((a, i) => a + (form.shape[i] ? shapeVolumeMm3(form.shape[i]) : 0), 0) / 1000;
  const cast = castVolumeMm3(region, form, moldSpec(region, form, printToleranceMm));
  const moldMl = ((W + 2 * m) * (D + 2 * m) * (H + m) / 1000);
  const silicone = Math.ceil((moldMl - solidMl) * CAST_SPARE);
  const resin = Math.ceil((cast.mm3 / 1000) * CAST_SPARE);
  return `# ${region.name} · 레진 주형 계획

완성품 도형 기준 계산이에요. ${cast.hollow ? "벽 두께만큼만 차는 속 빈 모양으로 셌어요." : "속이 꽉 찬 모양으로 셌어요. 속을 비우면 레진 양은 더 적어요."}

| 항목 | 값 |
|---|---|
| 원형(마스터) 크기 | ${W.toFixed(1)} × ${D.toFixed(1)} × ${H.toFixed(1)} mm |
| 몰드 상자 안쪽 | ${(W + 2 * m).toFixed(1)} × ${(D + 2 * m).toFixed(1)} × ${(H + m).toFixed(1)} mm (사방 ${m}mm 여유) |
| 실리콘 (약) | ${silicone} ml |
| 레진 (약, ${cast.hollow ? "속 빈 모양" : "꽉 찬 모양"}) | ${resin} ml |
${cast.hollow ? `| 레진 (꽉 채울 때의 최대) | ${Math.ceil(solidMl * CAST_SPARE)} ml |\n` : ""}
길이 두 가지예요. 원형으로 실리콘 몰드를 뜨는 길(아래 순서)과, 달그락이 만든 딱딱한 틀에 바로 붓는 길(아래 '틀 파일')이에요.
딱딱한 틀에 딱딱한 레진을 부으면 빼기가 어려워요. 이형제를 꼭 바르고, 빼기 기울기를 정해 주세요.

## 순서 (실리콘 몰드를 뜨는 길)
1. 원형 만들기: 같이 받은 STL을 3D 프린트하거나 점토로 빚어요. 표면을 사포(400→800방)로 다듬어요. 원형 표면이 그대로 찍혀요.
2. 몰드 상자: 폼보드·레고로 위 크기의 상자를 만들고 원형을 바닥에 글루건으로 고정해요.
3. 실리콘: A·B를 무게 비율대로 섞고, 기포가 덜 생기게 한쪽 구석에서 가늘게 부어요. 경화 시간은 제품 설명을 따라요.
4. 탈형: 실리콘을 꺼내 원형을 빼요.
5. 레진: A·B를 정확히 계량해 천천히 섞고, 기포는 이쑤시개·토치(멀리서 짧게)로 빼요. 붓고 경화 시간까지 건드리지 않아요.
6. 마감: 꺼낸 뒤 버를 칼·사포로 다듬어요.

${moldFilesMd(region, form, printToleranceMm)}
## 안전
- 장갑·환기는 꼭. 덜 굳은 레진이 피부에 닿으면 비누로 바로 씻어요.
- 피부에 닿는 물건이면 완전 경화(제품 설명의 시간 이상) 뒤에 써요.

${region.process.length ? `## 대장 메모\n${region.process.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n` : ""}`;
}

/** 말랑한 주형 계획: 딱딱한 틀에 실리콘·우레탄 고무를 부어 말랑한 부품을 만든다. 양은 속 빈 모양 기준의 어림이다 */
function softMoldPlanMd(region: HousingRegion, form: ProductForm, printToleranceMm: number | null): string | null {
  const box = regionBox(region, form); if (!box) return null;
  const W = box.max[0] - box.min[0], D = box.max[1] - box.min[1], H = box.max[2] - box.min[2];
  const solidMl = region.shapeRefs.reduce((a, i) => a + (form.shape[i] ? shapeVolumeMm3(form.shape[i]) : 0), 0) / 1000;
  const cast = castVolumeMm3(region, form, moldSpec(region, form, printToleranceMm));
  return `# ${region.name} · 말랑한 주형 계획

완성품 도형 기준의 어림이에요. 달그락이 실물로 확인한 방법이 아니에요.

| 항목 | 값 |
|---|---|
| 완성 모양(원형) 크기 | ${W.toFixed(1)} × ${D.toFixed(1)} × ${H.toFixed(1)} mm |
| 벽 두께 | ${region.material.thicknessMm ?? "확인 필요"} mm |
| 재료 | ${region.material.name || "확인 필요"} |
| 말랑한 재료 양 (${cast.hollow ? "속 빈 모양" : "꽉 찬 모양"}, 여유 10% 포함) | 약 ${Math.ceil((cast.mm3 / 1000) * CAST_SPARE)} ml |
${cast.hollow ? `| 꽉 채울 때의 최대 | 약 ${Math.ceil(solidMl * CAST_SPARE)} ml |\n` : ""}
정확한 양은 작업대의 하우징 화면에서 틀을 만들 때 다시 재서 보여 줘요.

${moldFilesMd(region, form, printToleranceMm)}
## 순서
1. 틀 뽑기: 틀 왼쪽·오른쪽·밑판을 딱딱한 재료로 뽑아요. 안쪽 면의 층 자국이 그대로 찍히니 사포로 다듬어요.
2. 틀 안쪽과 속심에 이형제를 발라요(재료 설명서에 맞는 것).
3. 밑판 위에 두 쪽을 세워 맞추고 고무줄이나 집게로 잡아요. 틈으로 새지 않게 해요.
4. 재료의 A·B를 설명서의 비율대로 계량해 천천히 섞어요.
5. 붓는 구멍으로 가늘게 부어요. 작은 공기 구멍으로 재료가 올라오면 다 찬 거예요. 기포가 올라오게 틀을 톡톡 쳐요.
6. 설명서의 굳는 시간까지 건드리지 않아요.
7. 두 쪽을 벌려 꺼내고, 속심에서 벗겨 내요. 붓는 구멍과 공기 구멍에 남은 기둥, 넘친 얇은 막을 가위로 다듬어요.

## 안전
- 장갑·환기는 꼭 해요. 굳기 전의 재료가 피부에 닿으면 바로 씻어요.
- 피부에 닿는 물건이면, 제조사가 피부 접촉용이라고 밝힌 재료인지 안전 자료로 확인해요. 달그락은 재료가 피부에 안전한지 판단하지 못해요.
- 다 굳은 뒤에(설명서의 시간 이상) 써요.

${region.process.length ? `## 대장 메모\n${region.process.map((p, i) => `${i + 1}. ${p}`).join("\n")}\n` : ""}`;
}

export type HousingFile = { id: string; filename: string; mimeType: string; content: string; regionId: string; kind: HousingRegion["outputs"][number]["kind"]; label?: string; /** 내려받을 때 서버가 도형을 깎아 만드는 파일(틀·껍데기 STL). content에는 바뀜을 알아보는 원본만 든다 */ generate?: { kind: "housing-solid"; regionId: string; piece: SolidFile["piece"] } | { kind: "unfold"; regionId: string; format: "svg" | "pdf" } };

/** 작업대에서 내려받을 하우징 파일들 */
export function housingFiles(project: LocalProject): HousingFile[] {
  const plan = project.housing, form = project.productForm;
  if (!plan || !form) return [];
  const stem = project.name.replace(/[\\/:*?"<>|]/g, "").slice(0, 40) || "dalgeurak";
  const tol = printToleranceOf(project);
  const out: HousingFile[] = [];
  for (const r of plan.regions) {
    if (madeByShape(project, r)) continue; // 직접 만든 조각이 대신한다(lib/body/plan.ts)
    if (regionMesh(r, form)) continue; // 올린 파일이 이 부위의 제작 파일이다. 상자로 셈한 파일을 함께 두면 잘못 뽑는다
    const kinds = generatedKinds(r.method);
    const linked = hasLinkedUpload(r.id, project.uploads);
    // 조립하는 몸체는 두 쪽·나사 구멍까지 낸 조각을 준다. 구멍이 없는 한 덩어리 STL과 함께 두면 잘못 뽑는다
    const body = linked ? null : bodyFiles(project, r.id);
    if (body) { const plan = bodyShape(project)!.regions.get(r.id)!, source = JSON.stringify({ ...plan, joins: [...plan.joins], ears: [...plan.ears], horns: [...plan.horns], shapes: r.shapeRefs.map((i) => form.shape[i]), features: form.features }); for (const f of body) out.push({ id: `housing:${r.id}:${f.piece}`, filename: `${stem}-${r.name}${body.length > 1 ? `-${f.suffix}` : ""}.stl`, mimeType: "model/stl", content: source, regionId: r.id, kind: "shell_stl", label: f.label, generate: { kind: "housing-solid", regionId: r.id, piece: f.piece } }); continue; }
    if (kinds.includes("stl") && !linked) out.push({ id: `housing:${r.id}:stl`, filename: `${stem}-${r.name}.stl`, mimeType: "model/stl", content: regionStl(r, form), regionId: r.id, kind: "stl" });
    if (kinds.includes("dxf_unfold")) {
      // 전개도: 내려받을 때 서버가 글꼴을 넣어 만든다(lib/housing-unfold-pdf.ts). 여기 content는 화면에서 보는 SVG(글꼴을 넣지 않은 것)와 PDF의 바뀜을 알아보는 원본이다
      const net = unfoldNet(r, form).net;
      if (net) {
        const what = r.method === "plastic_form" ? "PP판전개도" : "PP전개도";
        out.push({ id: `housing:${r.id}:unfold`, filename: `${stem}-${r.name}-${what}.svg`, mimeType: "image/svg+xml", content: netSvg(net), regionId: r.id, kind: "dxf_unfold", generate: { kind: "unfold", regionId: r.id, format: "svg" } });
        out.push({ id: `housing:${r.id}:unfold-pdf`, filename: `${stem}-${r.name}-${what}.pdf`, mimeType: "application/pdf", content: JSON.stringify({ unfoldPdf: net }), regionId: r.id, kind: "pdf_unfold", label: `A4 ${pdfPages(net)}장`, generate: { kind: "unfold", regionId: r.id, format: "pdf" } });
      }
    }
    if (kinds.includes("svg_cut")) { const svg = laserPanelsSvg(r, form); if (svg) out.push({ id: `housing:${r.id}:cut`, filename: `${stem}-${r.name}-재단.svg`, mimeType: "image/svg+xml", content: svg, regionId: r.id, kind: "svg_cut" }); }
    if (kinds.includes("mold_plan")) { const md = moldPlanMd(r, form, tol); if (md) out.push({ id: `housing:${r.id}:mold`, filename: `${stem}-${r.name}-주형계획.md`, mimeType: "text/markdown; charset=utf-8", content: md, regionId: r.id, kind: "mold_plan" }); }
    // 틀(주형)과 속 빈 두 쪽 껍데기(프린트): 서버가 내려받을 때 깎아 만든다
    if (isCast(r.method) || (isPrint(r.method) && !linked)) {
      const source = JSON.stringify({ region: { method: r.method, shapeRefs: r.shapeRefs, material: r.material, toleranceMm: r.toleranceMm, mold: r.mold, split: r.split }, shapes: r.shapeRefs.map((i) => form.shape[i]), features: form.features, internals: form.internals, tol });
      for (const f of solidFiles(r, form, tol).files) out.push({ id: `housing:${r.id}:${f.piece}`, filename: `${stem}-${r.name}-${f.suffix}.stl`, mimeType: "model/stl", content: source, regionId: r.id, kind: f.piece.startsWith("mold") ? "mold_stl" : "shell_stl", label: f.label, generate: { kind: "housing-solid", regionId: r.id, piece: f.piece } });
    }
  }
  return out;
}

export function housingMarkdown(project: LocalProject): string {
  const h = project.housing!;
  const env = h.environment;
  return `# ${project.name} · 하우징 제작 계획

${h.summary}

- 사용 환경: ${{ indoor: "실내", outdoor: "실외", both: "실내·실외" }[env.indoorOutdoor]} · 물: ${{ none: "없음", splash: "튀김", rain: "비", submerge: "잠김" }[env.water]}${env.skinContact ? " · 피부 접촉" : ""}${env.childUse ? " · 아이 사용" : ""}
- 합계: ${h.totals.costKRW == null ? "비용 확인 필요" : `${h.totals.costKRW.toLocaleString("ko-KR")}원`} · ${housingTimeText(project)}${h.totals.partial ? " (일부 미정)" : ""}
- 조립 순서: ${h.assemblyOrder.join(" → ")}

${h.regions.map((r) => `## ${fabIcon(r.method)} ${r.name} — ${fabLabel(r.method)}

${r.role}. ${r.why}

- 재료: ${r.material.name}${r.material.thicknessMm != null ? ` ${r.material.thicknessMm}mm` : ""}${r.material.finish ? ` · 마감 ${r.material.finish}` : ""}
- 결합: ${r.join.map((j) => `${j.to}와 ${joinLabel(j.method)} (${j.detail})`).join(" / ") || "없음"}
- 공차: ${r.toleranceMm ?? "확인 필요"}mm${r.access ? `\n- 여는 곳: ${purposeLabel(r.access.purpose)} — ${r.access.how}` : ""}
- 직접 할 수 있나: ${{ yes: "예", needs_service: "대행·메이커스페이스 필요", no: "어려움", unknown: "확인 필요" }[r.feasible]}
- 비용·시간: ${r.costKRW == null ? "확인 필요" : `${r.costKRW.toLocaleString("ko-KR")}원`} · ${regionTimeText(project, r) ?? "?시간"}

${r.process.map((p, i) => `${i + 1}. ${p}`).join("\n")}
`).join("\n")}
${h.risks.length ? `## 확인할 위험\n${h.risks.map((x) => `- ${x}`).join("\n")}\n` : ""}`;
}
