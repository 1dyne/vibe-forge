import type { LocalProject, RuleCheck } from "../project-types";
import { findCard } from "../parts/catalog";
import { uploadFit } from "../uploads/fit";
import { LICENSE_SCOPES, PART_ROLES, USES, type DecisionChoice, type ImportedNet, type LicenseEntry, type LicenseScope, type ReferenceBuild } from "./types";

// '그대로 만들기'에서 서버가 계산하는 것: 확인하지 못한 것, 라이선스 표, 출처 표시 글,
// 검사가 원작과 다르게 말하는 곳(사람이 고를 것), 원작과 달라진 곳.
// 화면도 읽으므로 node 모듈을 쓰지 않는다. 저장된 값을 바꾸지 않고 읽기만 한다.

export const NOT_READ = "원작에서 확인하지 못함";
export const ORIGIN_MARK = "원작 그대로";

/** 같은 글에는 같은 id가 나오는 짧은 지문 (브라우저에서도 같아야 해서 직접 계산한다) */
export function shortId(text: string): string {
  let h = 5381;
  for (let i = 0; i < text.length; i++) h = ((h << 5) + h + text.charCodeAt(i)) >>> 0;
  return h.toString(36);
}

const where = (source: string | null) => source ? `출처: ${source}` : `출처는 ${NOT_READ}`;

// ── 확인하지 못한 것 ──────────────────────────────────────────────────
/** 원작에서 읽지 못해 비어 있는 것. 비어 있는 것은 통과가 아니다 */
export function unverifiedOf(ref: ReferenceBuild): string[] {
  const out: string[] = [];
  if (!ref.commit) out.push("원작의 어느 버전(커밋·태그·날짜)을 읽었는지 몰라요. 원작이 바뀌면 같은 것을 다시 찾기 어려워요.");
  if (!ref.board.model) out.push("보드가 무엇인지 원작에서 확인하지 못했어요.");
  if (ref.board.supplyVoltage == null) out.push("공급 전압을 원작에서 확인하지 못했어요. 전압을 모르면 회로 자리에 넣지 못해요.");
  if (!ref.parts.length) out.push("부품 목록을 원작에서 확인하지 못했어요.");
  const noQty = ref.parts.filter((p) => p.qty == null).map((p) => p.name);
  if (noQty.length) out.push(`수량을 확인하지 못한 부품: ${noQty.join(", ")}`);
  const noCard = ref.parts.filter((p) => p.role !== "mechanical" && !findCard(p.catalogId)).map((p) => p.name);
  if (noCard.length) out.push(`부품 카드가 없어 값을 검증하지 못한 부품(값 미검증): ${noCard.join(", ")}. 전압·핀·치수를 서버가 대조하지 못했어요.`);
  const noSource = ref.parts.filter((p) => !p.source).map((p) => p.name);
  if (noSource.length) out.push(`원작 어디에서 읽었는지 적히지 않은 부품: ${noSource.join(", ")}`);
  if (!ref.wiring.length) out.push("배선을 원작에서 확인하지 못했어요. 배선이 없으면 배선 검사를 할 수 없어요.");
  if (!ref.firmware) out.push("펌웨어가 저장소 어디에 있는지 원작에서 확인하지 못했어요.");
  else {
    if (!ref.firmware.repoPath) out.push("펌웨어의 저장소 경로를 확인하지 못했어요.");
    if (!ref.firmware.buildMethod) out.push("펌웨어 빌드 방법을 확인하지 못했어요.");
  }
  if (!ref.shapeFiles.length) out.push("외형 파일 목록을 원작에서 확인하지 못했어요.");
  const noPrint = ref.shapeFiles.filter((f) => !f.printNotes).map((f) => f.name);
  if (noPrint.length) out.push(`권장 출력 조건을 확인하지 못한 외형 파일: ${noPrint.join(", ")}`);
  if (!ref.assembly.length) out.push("원작의 조립 순서를 확인하지 못했어요.");
  if (!ref.cautions.length) out.push("원작이 밝힌 주의점을 확인하지 못했어요. 없다는 뜻이 아니에요.");
  for (const l of ref.licenses) if (l.status === "unread") out.push(`${LICENSE_SCOPES[l.scope]}의 라이선스를 읽지 못했어요.`);
  return out;
}

// ── 라이선스 ──────────────────────────────────────────────────────────
/** 늘 보여 주는 자리. 모델 가중치·데이터셋은 원작에 있을 때만 */
const BASE_SCOPES: LicenseScope[] = ["hardware", "code", "shapes"];

/** 자리마다 한 줄. 들여오지 않은 자리는 '읽지 못함'으로 채워 보여 준다(없는 것처럼 숨기지 않는다) */
export function licenseSlots(ref: ReferenceBuild): LicenseEntry[] {
  const scopes = [...new Set<LicenseScope>([...BASE_SCOPES, ...ref.licenses.map((l) => l.scope)])];
  return scopes.map((scope) => ref.licenses.find((l) => l.scope === scope) ?? { scope, name: null, status: "unread" as const, conditions: [], holder: null, source: null });
}

export const licenseName = (l: LicenseEntry) => l.status === "read" ? (l.name ?? "이름을 확인하지 못함") : l.status === "none" ? "라이선스 없음 (원작에 적혀 있지 않아요)" : "읽지 못함";

/**
 * 쓰임(혼자 만들어 쓰기·고쳐서 공유·판매)별로 나란히 보여 줄 것. 달그락은 되는지 안 되는지 판단하지 않는다.
 * 자리마다 원문 조건을 그대로 놓고, 없거나 읽지 못했으면 그렇다고 말한다.
 */
export function licenseTable(ref: ReferenceBuild) {
  const slots = licenseSlots(ref);
  const rows = slots.map((l) => ({
    scope: l.scope, label: LICENSE_SCOPES[l.scope], name: licenseName(l), status: l.status, holder: l.holder, source: l.source,
    conditions: l.status === "read" ? l.conditions : [],
    note: l.status === "none" ? "라이선스가 적혀 있지 않아요. 적혀 있지 않으면 보통 저작권이 원작자에게 그대로 있어요. 공유하거나 팔기 전에 원작자에게 확인해 주세요."
      : l.status === "unread" ? "읽지 못했어요. 공유하거나 팔기 전에 원문에서 조건을 확인하고, 없으면 원작자에게 확인해 주세요."
      : l.conditions.length ? "" : "라이선스 이름은 읽었지만 조건 글은 옮기지 못했어요. 원문에서 조건을 확인해 주세요."
  }));
  // 세 쓰임에 똑같은 원문 조건을 나란히 놓는다. 어느 조건이 어느 쓰임에 걸리는지는 달그락이 가르지 않는다.
  const side = rows.map((r) => ({ scope: r.label, name: r.name, conditions: r.conditions, note: r.note }));
  const uses = (Object.keys(USES) as Array<keyof typeof USES>).map((use) => ({
    use, label: USES[use], conditions: side,
    // 판단하지 않는다: 어느 쓰임이든 같은 원문 조건을 놓고, 사람이 읽고 정한다
    say: use === "personal" ? "혼자 만들어 쓸 때도 아래 조건이 걸릴 수 있어요. 원문 조건을 읽어 주세요."
      : use === "share" ? "고쳐서 공유할 때는 출처 표시, 같은 조건으로 공유 같은 조건이 걸릴 수 있어요. 아래 원문 조건을 자리마다 확인해 주세요."
      : "팔 때는 비상업 조건, 상표, 사용 조건 동의 같은 것이 걸릴 수 있어요. 아래 원문 조건을 자리마다 확인하고, 분명하지 않으면 원작자에게 확인해 주세요."
  }));
  const missing = rows.filter((r) => r.status !== "read").map((r) => r.label);
  return { rows, uses, missing, advice: missing.length ? `${missing.join(", ")}의 라이선스가 없거나 읽지 못했어요. 혼자 만들어 보는 것과 별개로, 공유하거나 팔기 전에는 원작자에게 확인해 주세요.` : "" };
}

/** 프로젝트 문서에 자동으로 들어가는 출처 표시 글 */
export function attributionText(ref: ReferenceBuild): string {
  const slots = licenseSlots(ref);
  const holders = [...new Set(slots.map((l) => l.holder).filter(Boolean))] as string[];
  return [
    `이 프로젝트는 공개된 원작을 그대로 따라 만들었어요.`,
    `- 원작: ${ref.title}`,
    `- 주소: ${ref.url}`,
    `- 읽은 버전: ${ref.commit ?? NOT_READ}`,
    `- 원작자: ${holders.length ? holders.join(" / ") : NOT_READ}`,
    ...slots.map((l) => `- ${LICENSE_SCOPES[l.scope]} 라이선스: ${licenseName(l)}${l.source ? ` (${l.source})` : ""}`),
    `원작의 글과 사진은 이 문서에 옮기지 않았어요. 자세한 내용은 위 주소에서 봐 주세요.`
  ].join("\n");
}

// ── 검사가 원작과 다르게 말하는 곳 ────────────────────────────────────
export type DecisionItem = {
  id: string; topic: "wiring" | "power" | "fit";
  /** 원작은 이렇게 했어요 */ original: string;
  /** 검사는 이렇게 말해요 */ check: string;
  fix?: string; refs: string[]; severity: "blocked" | "warning";
  status: "open" | DecisionChoice; note: string; decidedAt: string | null;
  /** 원작대로 두기로 해도 남는 것 (검사는 꺼지지 않는다) */ stays: string;
};

const netsTouching = (wiring: ImportedNet[], refs: string[]) => wiring.filter((n) => n.pins.some((pin) => refs.includes(pin.split(".")[0])));

function originalSays(ref: ReferenceBuild, refs: string[]): string {
  const nets = netsTouching(ref.wiring, refs).slice(0, 4);
  const parts = ref.parts.filter((p) => refs.includes(p.ref));
  const partLine = parts.length ? `원작의 부품: ${parts.map((p) => `${p.ref} ${p.name}`).join(", ")}. ` : "";
  if (!nets.length) return `${partLine}원작의 배선을 그대로 넣었어요. 이 부분에 대한 원작의 설명은 확인하지 못했어요.`;
  return `${partLine}원작은 이렇게 이었어요: ${nets.map((n) => `${n.name} (${n.pins.join(" - ")}, ${where(n.source)})`).join(" / ")}`;
}

const decided = (ref: ReferenceBuild, id: string) => ref.decisions.find((d) => d.id === id);

/**
 * 들여온 설계에 같은 검사를 돌린 결과 가운데 원작과 다르게 말하는 곳. 조용히 고치지 않고 사람에게 묻는다.
 * 사람이 '원작대로'를 골라도 검사는 그대로 남는다(회로 승인의 '꼭 고칠 것'은 풀리지 않는다).
 */
export function decisionItems(project: Pick<LocalProject, "referenceBuild" | "build" | "power" | "uploads" | "productForm" | "housing">): DecisionItem[] {
  const ref = project.referenceBuild;
  if (!ref?.applied) return [];
  const items: DecisionItem[] = [];
  const push = (base: Omit<DecisionItem, "status" | "note" | "decidedAt">) => {
    const d = decided(ref, base.id);
    items.push({ ...base, status: d?.choice ?? "open", note: d?.note ?? "", decidedAt: d?.decidedAt ?? null });
  };
  if (ref.applied.circuit) for (const c of (project.build?.checks ?? []) as RuleCheck[]) {
    if (c.verdict !== "fail" || (c.severity !== "blocked" && c.severity !== "warning")) continue;
    const refs = c.affectedRefs ?? [];
    push({ id: `w-${shortId(`${c.id}|${refs.join(",")}|${c.message}`)}`, topic: "wiring", original: originalSays(ref, refs), check: `${c.message}${c.evidence ? ` (${c.evidence})` : ""}`, ...(c.fix ? { fix: c.fix } : {}), refs, severity: c.severity,
      stays: c.severity === "blocked" ? "원작대로 두기로 해도 이 검사는 '꼭 고칠 것'으로 남아요. 빌드 시작은 이 검사가 풀려야 할 수 있어요." : "원작대로 두기로 해도 이 주의는 화면에 그대로 남아요." });
  }
  for (const w of project.power?.result.railWarnings ?? []) push({ id: `p-${shortId(w)}`, topic: "power", original: `원작의 전원 구성: ${ref.parts.filter((p) => p.role === "power" || p.role === "board").map((p) => p.name).join(", ") || NOT_READ}`, check: w, refs: [], severity: "warning", stays: "원작대로 두기로 해도 전원 계산의 주의는 그대로 남아요." });
  for (const u of project.uploads ?? []) {
    const fit = uploadFit(project, u);
    if (fit.verdict === "short") push({ id: `f-${shortId(`${u.sha256}|${fit.message}`)}`, topic: "fit", original: `원작의 외형 파일로 올린 ${u.name}이에요.`, check: fit.message, refs: [], severity: "warning", stays: "원작대로 두기로 해도 '안 들어가요' 표시는 그대로 남아요. 뽑기 전에 부품 치수를 다시 확인해 주세요." });
  }
  return items;
}

/** 사람이 고르고 난 뒤 검사에서 사라진 것도 기록으로는 남긴다 */
export function pastDecisions(ref: ReferenceBuild, live: DecisionItem[]) {
  const ids = new Set(live.map((i) => i.id));
  return ref.decisions.filter((d) => !ids.has(d.id));
}

// ── 원작과 달라진 곳 ──────────────────────────────────────────────────
export type Deviation = { what: string; original: string; now: string; why: string };

const same = (a: string[], b: string[]) => a.length === b.length && [...a].sort().join("|") === [...b].sort().join("|");

/** 설계도에 옮긴 원작 부품. 예전에는 16개까지만 옮겼다: 그때 넣은 설계도를 달라졌다고 말하지 않는다 */
const planParts = (ref: ReferenceBuild, plan: LocalProject["buildPlan"]) => ref.parts.slice(0, ref.parts.length > 16 && plan?.modules.length === 16 ? 16 : ref.parts.length);

/** 지금 설계가 들여온 원작과 어디가 다른지. 넣은 적이 없으면 빈 목록 */
export function deviationsOf(project: Pick<LocalProject, "referenceBuild" | "build" | "buildPlan" | "uploads" | "firmware">): Deviation[] {
  const ref = project.referenceBuild;
  if (!ref?.applied) return [];
  const out: Deviation[] = [];
  const bp = project.build?.blueprint;
  if (ref.applied.circuit && bp) {
    const fixes = ref.decisions.filter((d) => d.choice === "fix");
    const why = fixes.length ? "사람이 검사 결과를 보고 고치기로 한 곳이 있어요." : "누가 왜 바꿨는지는 기록(설계 변경·대화)에서 확인해 주세요.";
    if (ref.board.supplyVoltage != null && bp.supplyVoltage !== ref.board.supplyVoltage) out.push({ what: "공급 전압", original: `${ref.board.supplyVoltage}V`, now: `${bp.supplyVoltage}V`, why });
    const electrical = ref.parts.filter((p) => p.role !== "mechanical");
    for (const p of electrical) {
      const c = bp.components.find((x) => x.ref === p.ref);
      if (!c) out.push({ what: `부품 ${p.ref}`, original: p.name, now: "회로에 없어요", why });
      else if (c.valueOrModel !== p.name) out.push({ what: `부품 ${p.ref}`, original: p.name, now: c.valueOrModel, why });
    }
    for (const c of bp.components) if (!electrical.some((p) => p.ref === c.ref)) out.push({ what: `부품 ${c.ref}`, original: "원작에 없어요", now: c.valueOrModel, why });
    for (const n of ref.wiring) {
      const live = bp.nets.find((x) => x.name === n.name);
      if (!live) out.push({ what: `배선 ${n.name}`, original: n.pins.join(" - "), now: "회로에 없어요", why });
      else if (!same(live.members, n.pins)) out.push({ what: `배선 ${n.name}`, original: n.pins.join(" - "), now: live.members.join(" - "), why });
    }
    for (const n of bp.nets) if (!ref.wiring.some((x) => x.name === n.name)) out.push({ what: `배선 ${n.name}`, original: "원작에 없어요", now: n.members.join(" - "), why });
  }
  if (ref.applied.buildPlan && project.buildPlan) {
    const names = planParts(ref, project.buildPlan).map((p) => p.name);
    const now = project.buildPlan.modules.map((m) => m.part);
    for (const n of names) if (!now.includes(n)) out.push({ what: `설계도 부품 ${n}`, original: n, now: "설계도에 없어요", why: "설계도를 다시 저장하면서 빠졌어요." });
    for (const n of now) if (!names.includes(n)) out.push({ what: `설계도 부품 ${n}`, original: "원작에 없어요", now: n, why: "설계도를 다시 저장하면서 더해졌어요." });
  }
  if (ref.shapeFiles.length) for (const u of project.uploads ?? []) {
    if (u.regionId && !u.originFileId) out.push({ what: `외형 파일 ${u.name}`, original: `원작의 외형 파일: ${ref.shapeFiles.map((f) => f.name).join(", ")}`, now: "원작 목록에 없는 파일을 올려 써요", why: "올릴 때 원작의 어느 파일인지 고르지 않았어요. 원작 파일이 맞으면 '외형 파일'에서 골라 주세요." });
  }
  if (ref.firmware?.useOriginal) {
    const last = [...(project.firmware?.flashes ?? [])].reverse().find((f) => f.ok);
    if (last && last.source !== "original") out.push({ what: "펌웨어", original: "원작 펌웨어를 빌드해 올리기로 했어요", now: "마지막으로 올린 기록이 원작 펌웨어가 아니에요", why: "달그락이 만든 펌웨어나 다른 것을 올린 기록이에요." });
  }
  return out;
}

/**
 * 어느 설계 자리가 지금도 '원작 그대로'인지. 넣은 뒤에 바뀐 자리는 표시가 사라지고, 달라진 곳 목록에 나온다.
 * 표시는 저장하지 않고 지금의 설계와 들여온 원작을 견줘 그때그때 계산한다(표시만 남고 내용이 달라지는 일이 없게).
 */
export function originMarks(project: Pick<LocalProject, "referenceBuild" | "build" | "buildPlan" | "productForm" | "firmware" | "uploads">) {
  const ref = project.referenceBuild;
  const a = ref?.applied;
  if (!ref || !a) return { buildPlan: false, circuit: false, productForm: false, firmware: false };
  const devs = deviationsOf(project);
  const plan = project.buildPlan;
  const names = new Set(planParts(ref, plan).map((p) => p.name));
  return {
    buildPlan: a.buildPlan && !!plan && plan.modules.length === names.size && plan.modules.every((m) => names.has(m.part)),
    circuit: a.circuit && !!project.build && !devs.some((d) => /^(부품|배선|공급 전압)/.test(d.what)),
    productForm: a.productForm && !!a.formAt && project.productForm?.updatedAt === a.formAt,
    firmware: a.firmware && !!project.firmware?.original && !devs.some((d) => d.what === "펌웨어")
  };
}

// ── 한눈에 ────────────────────────────────────────────────────────────
/** get_project와 화면이 읽는 요약 */
export function referenceBrief(project: LocalProject) {
  const ref = project.referenceBuild;
  if (!ref) return null;
  const decisions = decisionItems(project);
  return {
    referenceId: ref.referenceId, url: ref.url, title: ref.title, commit: ref.commit, readFrom: ref.readFrom, summary: ref.summary,
    board: ref.board,
    parts: ref.parts.map((p) => ({ ...p, card: findCard(p.catalogId) ? "대조함" : p.role === "mechanical" ? "해당 없음" : "값 미검증" })),
    wiring: ref.wiring, firmware: ref.firmware,
    shapeFiles: ref.shapeFiles.map((f) => ({ ...f, uploaded: (project.uploads ?? []).filter((u) => u.originFileId === f.id).map((u) => u.id), ask: (project.uploads ?? []).some((u) => u.originFileId === f.id) ? null : f.url ? `이 주소에서 받아 작업대의 '외형 파일'에 올려 주세요: ${f.url}` : "받을 주소를 원작에서 확인하지 못했어요. 원작 저장소에서 파일을 찾아 올려 주세요." })),
    assembly: ref.assembly, cautions: ref.cautions,
    licenses: licenseTable(ref), attribution: attributionText(ref),
    unverified: unverifiedOf(ref),
    // 가린 글의 원문은 여기에 싣지 않는다(이 요약은 AI에게 간다). 몇 곳인지만 알린다
    heldOrders: ref.held?.length ?? 0,
    applied: ref.applied ?? null,
    decisions, openDecisions: decisions.filter((d) => d.status === "open").length,
    pastDecisions: pastDecisions(ref, decisions),
    deviations: deviationsOf(project), marks: originMarks(project),
    importedAt: ref.importedAt, updatedAt: ref.updatedAt
  };
}

const src = (s: string | null) => s ?? NOT_READ;

/** 내려받는 문서: 원작과 출처 */
export function referenceMarkdown(project: LocalProject): string {
  const ref = project.referenceBuild;
  if (!ref) return "";
  const t = licenseTable(ref);
  const decisions = decisionItems(project);
  const devs = deviationsOf(project);
  const un = unverifiedOf(ref);
  return [
    `# ${project.name} · 원작과 출처`, "",
    "## 출처 표시", "", attributionText(ref), "",
    "## 라이선스", "", "달그락은 써도 되는지 판단하지 않아요. 원문의 조건을 자리마다 그대로 옮겼어요.", "",
    ...t.rows.flatMap((r) => [`### ${r.label}`, "", `- 라이선스: ${r.name}`, `- 원작자 표시: ${r.holder ?? NOT_READ}`, `- 읽은 곳: ${src(r.source)}`, ...(r.conditions.length ? ["- 원문 조건:", ...r.conditions.map((c) => `  - ${c}`)] : []), ...(r.note ? [`- ${r.note}`] : []), ""]),
    "### 쓰임별로 볼 것", "", ...t.uses.flatMap((u) => [`- **${u.label}**: ${u.say}`, ...u.conditions.flatMap((c) => c.conditions.length ? c.conditions.map((x) => `  - ${c.scope} (${c.name}): ${x}`) : [`  - ${c.scope}: ${c.note || c.name}`])]), ...(t.advice ? ["", `> ${t.advice}`] : []), "",
    "## 원작에서 들여온 것", "",
    `- 보드: ${ref.board.model ?? NOT_READ} · 공급 전압 ${ref.board.supplyVoltage != null ? `${ref.board.supplyVoltage}V` : NOT_READ} (${where(ref.board.source)})`, "",
    "### 부품", "", "| 이름 | 수량 | 구실 | 구매 링크 | 부품 카드 | 읽은 곳 |", "|---|---|---|---|---|---|",
    ...ref.parts.map((p) => `| ${p.ref} ${p.name} | ${p.qty ?? NOT_READ} | ${PART_ROLES[p.role]} | ${p.buyUrl ?? NOT_READ} | ${findCard(p.catalogId) ? "대조함" : p.role === "mechanical" ? "해당 없음" : "값 미검증"} | ${src(p.source)} |`), "",
    "### 배선", "", ...(ref.wiring.length ? ref.wiring.map((n) => `- ${n.name}: ${n.pins.join(" - ")} (${where(n.source)})`) : [`- ${NOT_READ}`]), "",
    "### 펌웨어", "", ...(ref.firmware ? [`- ${ref.firmware.useOriginal ? "원작 펌웨어를 빌드해 올려요. 달그락 서버는 원작 코드를 가져오거나 보관하지 않아요." : "원작 펌웨어의 자리만 적어 뒀어요."}`, `- 저장소 경로: ${src(ref.firmware.repoPath)}`, `- 빌드 방법: ${src(ref.firmware.buildMethod)}`, `- 버전: ${src(ref.firmware.version)}`, ...ref.firmware.settings.map((s) => `- 넣을 값 ${s.name}: ${s.value ?? "직접 정해요"}${s.note ? ` (${s.note})` : ""}`), `- ${where(ref.firmware.source)}`] : [`- ${NOT_READ}`]), "",
    "### 외형 파일", "", ...(ref.shapeFiles.length ? ref.shapeFiles.map((f) => `- ${f.name} (${f.format.toUpperCase()}) · ${f.what} · 받을 주소: ${src(f.url)} · 권장 출력 조건: ${src(f.printNotes)}`) : [`- ${NOT_READ}`]), "",
    "달그락 서버는 원작의 파일을 내려받지 않아요. 위 주소에서 직접 받아 작업대의 '외형 파일'에 올려 주세요.", "",
    "### 원작의 조립 순서 (요약)", "", ...(ref.assembly.length ? ref.assembly.map((a, i) => `${i + 1}. ${a.text} (${where(a.source)})`) : [`- ${NOT_READ}`]), "",
    "### 원작이 밝힌 주의점", "", ...(ref.cautions.length ? ref.cautions.map((a) => `- ${a.text} (${where(a.source)})`) : [`- ${NOT_READ}. 없다는 뜻이 아니에요.`]), "",
    "## 원작에서 확인하지 못한 것", "", ...(un.length ? un.map((u) => `- ${u}`) : ["- 없어요."]), "",
    "## 검사가 원작과 다르게 말한 곳", "", ...(decisions.length ? decisions.flatMap((d) => [`- **${d.status === "open" ? "아직 고르지 않음" : d.status === "keep_original" ? "원작대로 두기로 함" : "고치기로 함"}**${d.decidedAt ? ` (${d.decidedAt.slice(0, 10)})` : ""}`, `  - 원작: ${d.original}`, `  - 검사: ${d.check}`, ...(d.note ? [`  - 적은 말: ${d.note}`] : [])]) : pastDecisions(ref, decisions).length ? [] : ["- 없어요."]),
    ...pastDecisions(ref, decisions).flatMap((d) => [`- **${d.choice === "keep_original" ? "원작대로 두기로 함" : "고치기로 함"}** (${d.decidedAt.slice(0, 10)}, 지금은 검사에 나오지 않아요)`, `  - 원작: ${d.original}`, `  - 검사: ${d.check}`, ...(d.note ? [`  - 적은 말: ${d.note}`] : [])]), "",
    "## 원작과 달라진 곳", "", ...(devs.length ? devs.map((d) => `- ${d.what}: 원작 ${d.original} → 지금 ${d.now}. ${d.why}`) : [ref.applied ? "- 없어요. 들여온 그대로예요." : "- 아직 설계 자리에 넣지 않았어요."]), ""
  ].join("\n");
}
