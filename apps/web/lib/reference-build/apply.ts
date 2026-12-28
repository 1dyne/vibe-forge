import { MAX_NOTES } from "../limits";
import { randomUUID } from "node:crypto";
import { MAX_COMPONENTS, MAX_NETS } from "../limits";
import { buildFromSubmission } from "../build-pipeline";
import { findCard } from "../parts/catalog";
import { flagAfterCircuitChange } from "../housing-fit";
import { snapshot } from "../history";
import { checkProductForm } from "../form-check";
import { splitPlanCost } from "../plan-cost";
import { transition, workflowFor } from "../workflow";
import type { BuildPlan, BuildResult, CircuitComponent, FirmwarePlatform, LocalProject, MakerProfile, ProductForm, ProductInternal } from "../project-types";
import { NOT_READ, ORIGIN_MARK } from "./core";
import type { ImportedPart, PartRole, ReferenceBuild } from "./types";

// 들여온 원작을 기존 설계 자리(설계도·회로·완성품 형태·펌웨어)에 '원작 그대로'로 넣는다(서버 전용).
// 자리마다 달그락의 평소 검사를 그대로 탄다: 회로는 buildFromSubmission(규칙 검사 + 배선 검사기),
// 형태는 checkProductForm, 구매 안내·안전 필수 항목·QA는 넣은 설계를 평소처럼 읽는다.
// 원작에 없는 값(가격, 치수, 배치)은 지어내지 않는다. 넣지 못한 자리는 이유와 함께 skipped에 남긴다.

const clip = (text: string, max: number) => (text.length > max ? `${text.slice(0, max - 1)}…` : text);
const COMPONENT_TYPE: Record<PartRole, string> = { board: "board", sensor: "sensor", power: "power", actuator: "actuator", display: "display", connector: "connector", passive: "passive", mechanical: "mechanical", other: "module" };
const REF = /^[A-Za-z][A-Za-z0-9_]{0,15}$/;
const PIN = /^[A-Za-z][A-Za-z0-9_]{0,15}\.[A-Za-z0-9_+\-/.()]{1,20}$/;

export const electricalParts = (ref: ReferenceBuild) => ref.parts.filter((p) => p.role !== "mechanical");

function boardChoice(model: string | null, catalogId: string | null): BuildPlan["board"]["choice"] {
  const text = `${model ?? ""} ${catalogId ?? ""}`.toLowerCase();
  if (/esp32|esp8266|xiao.*esp/.test(text)) return "esp32";
  if (/pico|rp2040/.test(text)) return "pico";
  if (/raspberry|라즈베리/.test(text)) return "raspberry_pi";
  if (/nu40/.test(text)) return "nu40";
  if (/nu87/.test(text)) return "nu87";
  if (/arduino|아두이노|uno|nano/.test(text)) return "arduino";
  return "other";
}

/** 원작의 연결 방식. 부품마다 적힌 방식이 한 가지면 그것, 섞였으면 혼합, 하나도 없으면 혼합(확인 필요) */
function connectionMethod(parts: ImportedPart[]): BuildPlan["connection"]["method"] {
  const kinds = new Set(parts.map((p) => p.connection).filter((c): c is NonNullable<ImportedPart["connection"]> => !!c && c !== "builtin"));
  if (kinds.size !== 1) return "mixed";
  const only = [...kinds][0];
  return only as BuildPlan["connection"]["method"];
}

/** 설계도 자리에 넣을 모양. 가격은 원작에 없으므로 null(가격 미정)이다 */
export function planFromReference(ref: ReferenceBuild, profile: MakerProfile, now: string): BuildPlan {
  const parts = ref.parts.slice(0, MAX_COMPONENTS);
  const boardPart = ref.parts.find((p) => p.role === "board");
  const model = ref.board.model ?? boardPart?.name ?? NOT_READ;
  const method = connectionMethod(electricalParts(ref));
  const modules: BuildPlan["modules"] = parts.map((p) => ({
    function: clip(`${p.ref} ${p.role === "board" ? "보드" : p.role === "mechanical" ? "기구" : "부품"}`, 60), part: clip(p.name, 120),
    why: clip(`${ORIGIN_MARK}. ${p.source ? `원작의 ${p.source}에 적혀 있어요.` : `원작 어디에 적혀 있는지는 ${NOT_READ}.`}`, 400),
    connection: clip(p.connection ?? `연결 방식은 ${NOT_READ}`, 200),
    whereToBuy: clip(p.buyUrl ?? `원작에 구매 링크가 없어요`, 200), searchKeyword: clip(p.name, 120),
    estPriceKRW: null, difficulty: "보통" as const, ...(p.qty && p.qty > 1 ? { qty: Math.min(99, p.qty) } : {})
  }));
  const stages: BuildPlan["stages"] = (ref.assembly.length ? ref.assembly : [{ text: `원작의 조립 순서는 ${NOT_READ}`, source: null }]).slice(0, MAX_NOTES).map((a, i) => ({
    title: clip(`${i + 1}단계`, 80), goal: clip(a.text, 400), learn: "원작의 순서를 따라 하며 익혀요.", practice: "해당 없음", doneWhen: "원작이 말한 상태가 되면 끝이에요.", parts: []
  }));
  const plan: BuildPlan = {
    track: ref.firmware ? "both" : "hardware",
    summary: clip(`${ORIGIN_MARK}: ${ref.title}. ${ref.summary}`, 1200),
    board: { choice: boardChoice(model, boardPart?.catalogId ?? null), model: clip(model, 100), why: `원작이 고른 보드예요 (${ref.board.source ?? NOT_READ}).`, alternatives: "원작 그대로 만들기라 다른 후보는 견주지 않았어요.", ...(boardPart?.catalogId && findCard(boardPart.catalogId) ? { catalogId: boardPart.catalogId } : {}) },
    connection: { method, why: method === "mixed" ? "원작의 연결 방식이 한 가지가 아니거나 확인하지 못했어요. 부품마다 확인해 주세요." : "원작의 연결 방식이에요." },
    modules,
    structure: [{ name: clip(ref.title, 60), role: clip(ref.summary || "원작의 설명을 봐 주세요.", 300), connectsTo: clip(ref.wiring.length ? `배선 ${ref.wiring.length}묶음 (원작 그대로)` : `배선은 ${NOT_READ}`, 200) }],
    stages, prerequisites: [],
    cost: { totalKRW: 0, partsKRW: 0, setupKRW: 0, budgetKRW: profile.budgetKRW ?? null, verdict: "unknown", options: [], marginNote: "원작에는 가격이 없어요. 부품마다 가격을 확인하면(record_part_source) 합계를 낼 수 있어요." },
    fabrication: { needs3DPrint: ref.shapeFiles.length > 0, plan: clip(ref.shapeFiles.length ? `원작의 외형 파일 ${ref.shapeFiles.length}개를 받아 작업대의 '외형 파일'에 올려 써요: ${ref.shapeFiles.map((f) => f.name).join(", ")}` : `원작의 외형 파일은 ${NOT_READ}`, 600) },
    risks: ref.cautions.slice(0, MAX_NOTES).map((c) => clip(c.text, 300)),
    updatedAt: now
  };
  const split = splitPlanCost(plan, profile);
  plan.cost = { ...plan.cost, ownedKRW: split.ownedKRW, toBuyKRW: split.toBuyKRW, owned: split.owned };
  return plan;
}

/** 부품의 치수: 부품 카드(높이까지 있을 때) → 원작이 밝힌 치수. 둘 다 없으면 null (지어내지 않는다) */
function sizeOf(p: ImportedPart): { size: [number, number, number]; basis: ProductInternal["sizeBasis"] } | null {
  const d = findCard(p.catalogId)?.dimensionsMm;
  if (d && d[2] != null) return { size: [d[0], d[1], d[2]], basis: "card" };
  // 원작이 적은 치수는 서버가 확인한 값이 아니라 '확인 필요'로 둔다(재 달라는 할 일이 생긴다)
  if (p.sizeMm) return { size: p.sizeMm, basis: "assumed" };
  return null;
}

/**
 * 완성품 형태 자리: 원작이 겉모양을 이미 정했으므로 형태 질문을 하지 않고, 치수를 아는 부품만 나란히 놓은 임시(부품만) 형태를 만든다.
 * 이 배치는 원작의 배치가 아니다. 그래서 "안에 들어가는지"는 부품 하나하나와 부피로만 본다(lib/uploads/service.ts).
 */
export function formFromReference(ref: ReferenceBuild, now: string): { form: ProductForm | null; why: string } {
  const sized = ref.parts.filter((p) => p.role !== "mechanical" && p.role !== "connector" && p.role !== "passive").map((p) => ({ p, s: sizeOf(p) })).filter((x): x is { p: ImportedPart; s: NonNullable<ReturnType<typeof sizeOf>> } => !!x.s).slice(0, 16);
  if (!sized.length) return { form: null, why: "치수를 아는 부품이 없어 부품 배치를 만들지 못했어요. 부품 카드가 있는 부품을 찾거나(find_part_cards), 원작의 외형 파일을 올리면 형태가 생겨요." };
  let x = 0;
  const internals: ProductInternal[] = sized.map(({ p, s }) => {
    const item: ProductInternal = { ref: p.ref, label: clip(p.name, 80), size: s.size, position: [Math.round((x + s.size[0] / 2) * 10) / 10, 0, 0], sizeBasis: s.basis, ...(findCard(p.catalogId) ? { catalogId: p.catalogId! } : {}) };
    x += s.size[0] + 3;
    return item;
  });
  const shift = x / 2;
  for (const i of internals) i.position = [Math.round((i.position[0] - shift) * 10) / 10, 0, 0];
  const form: ProductForm = {
    bodyFeel: "undecided", partsOnly: true,
    summary: clip(`${ORIGIN_MARK}: 겉모양은 원작(${ref.title})이 정한 외형 파일을 써요. 지금은 치수를 아는 부품만 나란히 늘어놓았어요. 원작의 실제 배치가 아니에요.`, 800),
    answers: [{ question: "겉모양은 어떻게 정했나요?", answer: "공개된 원작을 그대로 따라 만들어요. 형태 질문은 건너뛰었어요." }],
    shape: [], features: [], internals,
    material: clip(ref.shapeFiles.map((f) => f.printNotes).filter(Boolean)[0] ?? `원작의 권장 재료는 ${NOT_READ}`, 200),
    updatedAt: now
  };
  return { form, why: "" };
}

/** 회로 자리에 넣을 제출 모양. 넣을 수 없으면 이유를 돌려준다 */
export function circuitSeedFromReference(ref: ReferenceBuild, platform?: FirmwarePlatform): { seed: Record<string, unknown>; review: Record<string, unknown> } | { why: string } {
  const parts = electricalParts(ref);
  if (ref.board.supplyVoltage == null) return { why: `공급 전압을 ${NOT_READ}이라 회로 자리에 넣지 못했어요. 원작에서 전압을 확인해 다시 들여와 주세요.` };
  if (!parts.length || !ref.wiring.length) return { why: `부품이나 배선을 ${NOT_READ}이라 회로 자리에 넣지 못했어요. 배선이 없으면 배선 검사를 할 수 없어요.` };
  if (parts.length > MAX_COMPONENTS) return { why: `회로 자리에는 부품을 ${MAX_COMPONENTS}개까지 넣을 수 있어요(원작은 ${parts.length}개). 같은 것이 여러 개면 한 개만 들여오고 수량(qty)으로 적어 주세요.` };
  if (ref.wiring.length > MAX_NETS) return { why: `회로 자리에는 배선을 ${MAX_NETS}묶음까지 넣을 수 있어요(원작은 ${ref.wiring.length}묶음). 같은 노드가 되풀이되면 한 노드만 들여와 주세요.` };
  const badRef = parts.find((p) => !REF.test(p.ref));
  if (badRef) return { why: `부품 이름표(ref) '${badRef.ref}'를 회로에서 쓸 수 없어요. 영문자로 시작하는 16자 이내의 영문·숫자로 다시 들여와 주세요.` };
  const refs = new Set(parts.map((p) => p.ref));
  for (const n of ref.wiring) {
    if (n.pins.length < 2) return { why: `배선 ${n.name}에 핀이 하나뿐이에요. 어디와 이어지는지 원작에서 확인해 주세요.` };
    const bad = n.pins.find((pin) => !PIN.test(pin) || !refs.has(pin.split(".")[0]));
    if (bad) return { why: `배선 ${n.name}의 핀 '${bad}'가 들여온 부품에 없어요. '부품.핀' 꼴로, 부품 목록에 있는 이름표를 써 주세요.` };
  }
  const components: CircuitComponent[] = parts.map((p) => ({
    ref: p.ref, type: COMPONENT_TYPE[p.role], valueOrModel: clip(p.name, 120),
    reason: clip(`${ORIGIN_MARK} (${p.source ?? NOT_READ})`, 200), connection: p.connection ?? "solder",
    ...(findCard(p.catalogId) ? { catalogId: p.catalogId! } : {})
  }));
  const noCard = parts.filter((p) => !findCard(p.catalogId)).map((p) => p.ref);
  const fw = ref.firmware;
  const seed = {
    title: clip(`${ref.title} (${ORIGIN_MARK})`, 80), board: clip(ref.board.model ?? parts.find((p) => p.role === "board")?.name ?? "보드 미정", 80),
    supplyVoltage: ref.board.supplyVoltage, sensor: "원작 그대로", actuator: "원작 그대로", camera: "none",
    enclosure: { widthMm: 60, depthMm: 40, heightMm: 30, wallMm: 2 },
    behavior: clip(fw?.useOriginal ? "원작 펌웨어를 원작의 방법으로 빌드해 올려요. 달그락이 펌웨어를 새로 만들지 않아요." : ref.summary || "원작의 동작을 따라요.", 300),
    pinAssignments: [], loopSteps: ["원작 펌웨어의 동작을 따라요"],
    assumptions: [clip(`원작(${ref.url})에서 읽어 들여온 회로예요. 달그락이 새로 설계하지 않았어요.`, 160), ...(noCard.length ? [clip(`부품 카드가 없어 값을 검증하지 못한 부품: ${noCard.join(", ")}`, 160)] : [])],
    humanChecks: [clip("원작의 배선 그림과 이 회로의 연결이 같은지 눈으로 한 번 견줘 주세요.", 200)],
    components, nets: ref.wiring.map((n) => ({ name: clip(n.name, 40), kind: n.kind, members: n.pins })),
    ...(platform ? { platform } : {})
  };
  const review = {
    summary: clip("원작의 회로를 그대로 들여와 달그락의 검사를 돌렸어요.", 160), hwVerdict: "unknown",
    hwFinding: clip(noCard.length ? `부품 카드가 없는 부품(${noCard.join(", ")})은 값을 검증하지 못했어요.` : "부품 카드와 대조했어요. 실물로 확인한 것은 아니에요.", 160),
    measurement: clip("전원을 넣기 전에 전원과 GND 사이가 붙어 있지 않은지 멀티미터로 확인해 주세요.", 200),
    swVerdict: "unknown", swFinding: clip(fw?.useOriginal ? "원작 펌웨어는 달그락이 실행해 보지 않았어요." : "펌웨어는 아직 확인하지 않았어요.", 160),
    firmwareRun: clip(fw?.useOriginal ? "원작 펌웨어를 원작의 방법으로 빌드해 올리고, 켰을 때 원작이 말한 대로 움직이는지 알려 주세요." : "", 200)
  };
  return { seed, review };
}

export type ApplyResult = { applied: NonNullable<ReferenceBuild["applied"]>; build: BuildResult | null };

/**
 * mutateProject 안에서 부른다. 들여온 원작을 설계 자리에 넣고 무엇을 넣었는지 돌려준다.
 * 회로는 아직 승인 전(첫 대화·회로 단계)일 때만 넣는다. 승인된 회로는 수정안(propose_design_change)으로만 바뀐다.
 */
export function applyReference(p: LocalProject, opts: { platform?: FirmwarePlatform } = {}): ApplyResult {
  const ref = p.referenceBuild;
  if (!ref) throw new Error("먼저 import_reference_build로 원작을 들여와 주세요.");
  const now = new Date().toISOString();
  const w = workflowFor(p);
  const skipped: string[] = [];
  const done = { buildPlan: false, circuit: false, productForm: false, firmware: false };
  let formAt: string | undefined;

  // 설계도
  if (ref.parts.length) {
    if (p.buildPlan) snapshot(p, "buildPlan", "apply_reference_build", "원작을 넣기 전 설계도");
    p.buildPlan = planFromReference(ref, w.profile, now);
    if (ref.parts.length > 16) skipped.push(`설계도에는 부품을 16개까지 보여 줘요. 나머지 ${ref.parts.length - 16}개는 '원작과 출처'에서 볼 수 있어요.`);
    done.buildPlan = true;
  } else skipped.push(`부품 목록을 ${NOT_READ}이라 설계도 자리에 넣지 못했어요.`);

  // 완성품 형태: 사람이 이미 확정한 형태(외형이 있는 것)는 덮지 않는다
  const formIsReal = p.productForm && !p.productForm.partsOnly && p.productForm.shape.length > 0;
  if (formIsReal) skipped.push("이미 확정한 완성품 형태가 있어서 그대로 뒀어요.");
  else {
    const { form, why } = formFromReference(ref, now);
    if (form) {
      if (p.productForm) snapshot(p, "productForm", "apply_reference_build", "원작을 넣기 전 형태");
      p.productForm = form; formAt = now; done.productForm = true;
      for (const f of checkProductForm(form).filter((x) => x.code === "unmeasured")) {
        const part = form.internals.find((i) => i.ref === f.refs[0]);
        if (!part) continue;
        const title = `${part.ref} 크기 확인`;
        if (!p.tasks.some((t) => t.title === title)) p.tasks.push({ id: randomUUID(), kind: "measure", title, plain: `${part.label}의 가로·세로·높이를 자나 버니어 캘리퍼스로 재서 mm로 알려 주세요. 지금은 원작이 적은 ${part.size.join("×")}mm로 들어가 있고, 달그락이 확인한 값이 아니에요.`, status: "ready" });
      }
    } else skipped.push(why);
  }

  // 회로: 같은 검사를 돈다(규칙 검사 + 배선 검사기). 결과가 원작과 다르면 사람에게 묻는 항목이 된다(core.ts decisionItems)
  let build: BuildResult | null = null;
  const made = circuitSeedFromReference(ref, opts.platform);
  if ("why" in made) skipped.push(made.why);
  else if (w.phase !== "brainstorm" && w.phase !== "circuit") skipped.push("이미 승인된 회로가 있어서 회로 자리는 그대로 뒀어요. 바꾸려면 수정안(propose_design_change)을 내 주세요.");
  else {
    let next = w;
    let ready = true;
    if (w.phase === "brainstorm") {
      try { next = transition(w, "plan", false); }
      catch (error) { ready = false; skipped.push(`회로 자리에 넣으려면 체크리스트가 필요해요. ${error instanceof Error ? error.message : ""} 체크리스트를 받은 뒤 apply_reference_build를 다시 불러 주세요.`); }
    }
    if (ready) {
      build = buildFromSubmission(made.seed, made.review, w.profile);
      // 원작 펌웨어를 쓰기로 했으면 달그락이 만든 시작 코드는 내놓지 않는다(헷갈리지 않게)
      if (ref.firmware?.useOriginal) build = { ...build, artifacts: build.artifacts.filter((a) => a.kind !== "firmware") };
      if (w.phase === "brainstorm") {
        Object.assign(w, next);
        p.messages.push({ id: randomUUID(), role: "user", channel: "main", text: "원작을 그대로 들여와 회로 확인을 시작할게요.", createdAt: now, shared: true });
        p.tasks = p.tasks.map((task) => (task.kind === "confirm_spec" ? { ...task, status: "completed" as const } : task));
      }
      w.circuitApprovedAt = null; w.mockupApprovedAt = null;
      if (p.build) snapshot(p, "build", "apply_reference_build", "원작을 넣기 전 회로");
      const before = p.build?.blueprint;
      p.build = build;
      flagAfterCircuitChange(p, before, "apply_reference_build");
      p.stage = "spec"; p.lastAgentMode = "live";
      p.tasks = p.tasks.filter((task) => task.status !== "ready" || !["measure", "run_firmware"].includes(task.kind) || /크기 확인$/.test(task.title));
      for (const plain of build.evaluator.hw.requiredMeasurements) p.tasks.push({ id: randomUUID(), kind: "measure", title: "멀티미터로 재기", plain, status: "ready" });
      for (const plain of build.evaluator.sw.requiredRuns) p.tasks.push({ id: randomUUID(), kind: "run_firmware", title: "원작 펌웨어 확인", plain, status: "ready" });
      w.sharedUpdates.push({ id: randomUUID(), agent: "hw", text: `원작 회로를 그대로 들여왔어요: ${build.blueprint.board}, ${build.blueprint.supplyVoltage}V, 부품 ${build.blueprint.components.map((c) => c.ref).join("·")}. 규칙 검사 fail ${build.checks.filter((c) => c.verdict === "fail").length}건, unknown ${build.checks.filter((c) => c.verdict === "unknown").length}건.`, createdAt: now });
      done.circuit = true;
    }
  }

  // 펌웨어: 원작 펌웨어를 쓰기로 했으면 주소·경로·빌드 방법·커밋만 적는다. 코드는 가져오지 않는다
  if (ref.firmware?.useOriginal) {
    p.firmware = { ...(p.firmware ?? { flashes: [] }), original: { repoUrl: ref.url, repoPath: ref.firmware.repoPath, buildMethod: ref.firmware.buildMethod, settings: ref.firmware.settings, version: ref.firmware.version, commit: ref.commit, source: ref.firmware.source, setAt: now } };
    done.firmware = true;
  } else if (ref.firmware) skipped.push("원작 펌웨어의 자리만 적어 뒀어요. 원작 펌웨어를 그대로 쓰려면 firmware.useOriginal을 true로 다시 들여와 주세요.");
  else skipped.push(`펌웨어의 위치를 ${NOT_READ}이라 펌웨어 자리는 비워 뒀어요.`);

  p.workflow = w;
  const applied = { at: now, ...done, ...(formAt ? { formAt } : ref.applied?.formAt && p.productForm?.updatedAt === ref.applied.formAt ? { formAt: ref.applied.formAt } : {}), skipped };
  p.referenceBuild = { ...ref, applied, updatedAt: now };
  return { applied, build };
}
