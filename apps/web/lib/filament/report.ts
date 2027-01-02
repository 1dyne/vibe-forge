import type { LocalProject } from "../project-types";
import { PRINT_MODEL, durationText, gramsText, type PrintFact, type Range } from "../shape/print-estimate";
import type { Vec3 } from "../shape/record";
import { josa } from "../josa";
import { plannedPrintHours } from "../print-time";
import { arrangePlates, bedOf, type PlatePlan } from "./plate";
import { bambuPreset, bambuPrinter, type BambuPreset } from "./bambu";
import { filamentTitle, filamentsOf, hasPrinted, materialFacts, NEUTRAL, NO_FILAMENT, pieceFilament, projectOwned, seeThrough, shownColor, type FoundFilament } from "./filament";

// 색(필라멘트)마다의 출력 정보: 시간·무게·판, 어울리지 않는 배정, 예약 시간에 들어가는지. 계산만 한다(화면과 서버가 같이 읽는다).

type P = Pick<LocalProject, "productForm" | "filaments" | "workflow" | "bodyDesign" | "housing" | "buildPlan">;
const r1 = (n: number) => Math.round(n * 10) / 10;

/** 정한 필라멘트로 무게와 시간을 다시 낸다. 정하지 않은 조각은 그대로(PLA) */
export function withFilament<F extends PrintFact>(project: P, fact: F, /** 시간이 하우징 계획에 적힌 값이다 */ planned = false): F {
  const f = pieceFilament(project, fact.id, fact.name), known = f ? materialFacts(f.material) : null, M = PRINT_MODEL, out: F = { ...fact };
  if (known && known.density !== M.densityGcm3) {
    const mid = ((fact.grams.mid - M.primeG) * known.density) / M.densityGcm3 + M.primeG;
    out.grams = { mid: r1(mid), low: r1(mid * (1 - M.gramsError)), high: r1(mid * (1 + M.gramsError)) };
  }
  if (planned) return out;
  const [std, quick] = known?.slow ?? [1, 1], mul = (r: Range, k: number): Range => ({ low: Math.round(r.low * k), mid: Math.round(r.mid * k), high: Math.round(r.high * k) });
  if (std !== 1) { out.minutes = mul(out.minutes, std); out.fastMinutes = Math.round(out.fastMinutes * quick); }
  if (filamentsOf(project).fast) out.minutes = { mid: out.fastMinutes, low: Math.round(out.fastMinutes * M.timeLow), high: Math.round(out.fastMinutes * M.timeHigh) };
  return out;
}

export type ColorPiece = { id: string; name: string; count: number; sizeMm: Vec3; grams: Range; minutes: Range; /** 받을 제작 파일이 있다(없으면 치수에서 어림한 조각) */ file: boolean };
export type SlotFit = "in" | "tight" | "over";
export type ColorGroup = {
  /** 필라멘트 id, 정하지 않은 조각은 none */ key: string; filament: FoundFilament | null; title: string; hex: string; clear: boolean;
  pieces: ColorPiece[]; pieceCount: number; grams: Range; minutes: Range;
  /** 남은 양과 견준 것 */ left: "ok" | "tight" | "short" | null;
  /** 예약 시간과 견준 것. 예약 시간을 적지 않았으면 null */ slot: SlotFit | null;
  plan: PlatePlan;
  /** 뱀부 스튜디오에서 바로 열리는 프로젝트로 줄 때의 프리셋. 뱀부 프린터가 아니거나 재질을 모르면 null */ bambu: BambuPreset | null;
};
/** 예약 한 번에 뽑을 것 */
export type Visit = { minutes: number; items: Array<{ key: string; title: string; hex: string; names: string[] }>; /** 이 조각 하나가 예약 시간보다 길다 */ tooLong?: boolean };
export type FilamentFinding = { code: "opaque-light" | "stiff-flex" | "rigid-soft" | "grams" | "to-buy" | "gone" | "diameter"; piece?: string; text: string; fix: string };
export type FilamentReport = {
  groups: ColorGroup[]; pieceCount: number; /** 색을 바꾸는 횟수 */ swaps: number; grams: Range; minutes: Range;
  fast: boolean; /** 시간이 하우징 계획에 적힌 값이다 */ planned: boolean; bed: { size: Vec3; own: boolean }; slotMinutes: number | null; visits: Visit[]; findings: FilamentFinding[];
  /** PLA 값으로 낸 재질 */ guessed: string[];
};

const sum = (list: ColorPiece[], pick: (p: ColorPiece) => Range): Range => { const add = (k: keyof Range) => r1(list.reduce((n, p) => n + pick(p)[k] * p.count, 0)); return { low: add("low"), mid: add("mid"), high: add("high") }; };
const fitOf = (m: Range, slot: number): SlotFit => (m.high <= slot ? "in" : m.low > slot ? "over" : "tight");

// 조각의 이름·재료·메모에서 읽는 쓰임. 재료 칸은 자유로운 글이라 대장이 "반투명"처럼 적어 둘 수 있다
const plain = (t: string) => t.replace(/불투명|빛[이을]?\s*(?:안|못|덜|새|막|가리)\S*|차광\S*/g, "");
const wantsLight = (name: string, more: string) => /투명|확산|불꽃|전등갓|렌즈|도광|디퓨저|빛|창(?!고|살|틀)|flame|diffus|window|lens/i.test(plain(name)) || /투명|확산|빛이|빛을|clear|transluc|diffus/i.test(plain(more));
const pale = (hex: string) => [1, 3, 5].every((i) => parseInt(hex.slice(i, i + 2), 16) > 215);
const wantsSoft = (name: string, more: string) => /말랑|고무|스트랩|손목띠|손목 띠|실리콘|strap/i.test(`${name} ${more}`);
const wantsBend = (name: string, more: string) => /스프링|탄성|걸쇠|클립|스냅|누름쇠|휘는|휘어|snap|clip|spring/i.test(`${name} ${more}`);

function pieceWords(project: P, id: string): { more: string; soft: boolean } {
  const body = /^body:(.+)$/.exec(id), own = body ? project.bodyDesign?.pieces.find((p) => p.id === body[1]) : undefined;
  // 스위치를 누르는 날처럼 휘어야 하는 조각은 설계에 적혀 있다
  if (own) return { more: `${own.material ?? ""} ${own.print.note ?? ""}${project.bodyDesign!.parts.some((p) => p.pressed?.by === own.id) ? " 누름쇠" : ""}`, soft: false };
  const region = project.housing?.regions.find((r) => id === `housing:${r.id}` || id.startsWith(`housing:${r.id}:`));
  return region ? { more: `${region.role ?? ""} ${region.material?.name ?? ""} ${region.material?.finish ?? ""} ${region.join?.some((j) => j.method === "snap") ? "걸쇠" : ""}`, soft: region.method === "print_flex" } : { more: "", soft: false };
}

function findingsOf(project: P, groups: ColorGroup[]): FilamentFinding[] {
  const out: FilamentFinding[] = [];
  for (const g of groups) {
    const f = g.filament;
    for (const p of g.pieces) {
      const { more, soft } = pieceWords(project, p.id), m = f ? materialFacts(f.material) : null;
      if (!f) continue;
      if (wantsLight(p.name, more) && !seeThrough(f) && !(pale(g.hex) && /흰|하얀|white/i.test(more))) out.push({ code: "opaque-light", piece: p.name, text: `${p.name}: 빛이 지나야 하는데 ${josa(g.title, "은는")} ${pale(g.hex) ? "빛이 덜 비쳐요" : "빛을 막아요"}.`, fix: "반투명 필라멘트로 바꾸거나 벽을 얇게 해요." });
      if ((soft || wantsSoft(p.name, more)) && m && !m.flex) out.push({ code: "rigid-soft", piece: p.name, text: `${p.name}: 말랑해야 하는데 ${josa(m.name, "은는")} 딱딱해요.`, fix: "TPU 같은 말랑한 필라멘트로 바꿔요." });
      else if (wantsBend(p.name, more) && m?.brittle) out.push({ code: "stiff-flex", piece: p.name, text: `${p.name}: 휘는 곳이 있는데 ${josa(m.name, "은는")} 자꾸 휘면 부러지기 쉬워요.`, fix: "PETG로 바꾸거나, 먼저 하나만 뽑아 여러 번 휘어 봐요." });
    }
    if (f && g.left && g.left !== "ok") out.push({ code: "grams", text: `${g.title}: 약 ${gramsText(g.grams.mid)} 드는데 ${gramsText(f.gramsLeft!)} 남았어요. ${g.left === "short" ? "모자라요." : "모자랄 수 있어요."}`, fix: "새 필라멘트를 준비하거나 몇 조각을 다른 색으로 바꿔요." });
    if (f && !f.owned) out.push({ code: "to-buy", text: `${g.title}: 가진 것에 없어요.`, fix: "사거나, 가진 필라멘트로 바꿔요." });
    if (f?.diameterMm && Math.abs(f.diameterMm - 1.75) > 0.2) out.push({ code: "diameter", text: `${g.title}: 굵기가 ${f.diameterMm}mm예요.`, fix: "쓸 프린터가 이 굵기를 받는지 확인해요. 요즘 프린터는 거의 1.75mm예요." });
  }
  const now = filamentsOf(project), ids = new Set([...projectOwned(project), ...(now.toBuy ?? [])].map((f) => f.id));
  if (Object.values(now.use).some((u) => u.filamentId !== NO_FILAMENT && !ids.has(u.filamentId))) out.push({ code: "gone", text: "지운 필라멘트를 쓰던 조각이 있어요.", fix: "그 조각의 필라멘트를 다시 골라요." });
  return out;
}

/** 예약 시간에 맞춰 나눈다. 되도록 색이 바뀌는 데서 끊고, 한 색이 예약보다 길면 그 색의 조각을 나눈다. 넉넉하게 긴 쪽 시간으로 센다 */
function splitVisits(groups: ColorGroup[], slot: number): Visit[] {
  const visits: Visit[] = [], room = (need: number) => visits.find((v) => !v.tooLong && v.minutes + need <= slot);
  const put = (v: Visit, g: ColorGroup, names: string[], minutes: number) => { v.minutes += minutes; const old = v.items.find((i) => i.key === g.key); if (old) old.names.push(...names); else v.items.push({ key: g.key, title: g.title, hex: g.hex, names: [...names] }); };
  const fresh = () => { const v: Visit = { minutes: 0, items: [] }; visits.push(v); return v; };
  for (const g of [...groups].sort((a, b) => b.minutes.high - a.minutes.high)) {
    const each = g.pieces.flatMap((p) => Array.from({ length: p.count }, (_, i) => ({ name: p.count > 1 ? `${p.name} ${i + 1}` : p.name, minutes: p.minutes.high }))).sort((a, b) => b.minutes - a.minutes);
    if (g.minutes.high <= slot) { put(room(g.minutes.high) ?? fresh(), g, each.map((e) => e.name), g.minutes.high); continue; }
    for (const e of each) { if (e.minutes > slot) { const v = fresh(); v.tooLong = true; put(v, g, [e.name], e.minutes); } else put(room(e.minutes) ?? fresh(), g, [e.name], e.minutes); }
  }
  return visits;
}

export function filamentReport(project: P, facts: PrintFact[], ownBed: Vec3 | null): FilamentReport {
  const now = filamentsOf(project), printer = bambuPrinter(project), own = printer?.model.bed ?? null, bed = bedOf(now.printer ? own ?? ownBed : ownBed ?? own), slot = now.slotMinutes ?? null, by = new Map<string, { filament: FoundFilament | null; pieces: ColorPiece[] }>();
  for (const f of facts) {
    const filament = pieceFilament(project, f.id, f.name), key = filament?.id ?? "none", g = by.get(key) ?? { filament, pieces: [] };
    g.pieces.push({ id: f.id, name: f.name, count: f.count, sizeMm: f.sizeMm, grams: f.grams, minutes: f.minutes, file: f.source === "mesh" }); by.set(key, g);
  }
  const groups = [...by.entries()].map(([key, { filament, pieces }]): ColorGroup => {
    const grams = sum(pieces, (p) => p.grams), minutes = sum(pieces, (p) => p.minutes), has = filament?.owned ? filament.gramsLeft : null;
    return { key, filament, title: filament ? filamentTitle(filament) : "색 미정", ...(filament ? { hex: shownColor(filament).hex, clear: seeThrough(filament) } : { hex: NEUTRAL, clear: false }), pieces, pieceCount: pieces.reduce((n, p) => n + p.count, 0), grams, minutes, left: has == null ? null : grams.mid > has ? "short" : grams.high > has ? "tight" : "ok", slot: slot ? fitOf(minutes, slot) : null, plan: arrangePlates(pieces.filter((p) => p.file), bed.size), bambu: bambuPreset(printer, filament) };
  }).sort((a, b) => Number(a.key === "none") - Number(b.key === "none"));
  const all = groups.flatMap((g) => g.pieces);
  return {
    groups, pieceCount: all.reduce((n, p) => n + p.count, 0), swaps: Math.max(0, groups.length - 1), grams: sum(all, (p) => p.grams), minutes: sum(all, (p) => p.minutes), fast: !!now.fast, planned: !project.bodyDesign && plannedPrintHours(project.housing, project.productForm) != null, bed, slotMinutes: slot,
    visits: slot && groups.length ? splitVisits(groups, slot) : [], findings: findingsOf(project, groups), guessed: [...new Set(groups.flatMap((g) => (g.filament && !materialFacts(g.filament.material) ? [g.filament.material || g.title] : [])))]
  };
}

const span = (a: string, b: string) => (a === b ? a : `${a}~${b}`);
export const timeSpan = (m: Range) => span(durationText(m.low), durationText(m.high));
export const gramSpan = (g: Range) => span(gramsText(g.low), gramsText(g.high));
export const SLOT_WORD: Record<SlotFit, string> = { in: "예약 안", tight: "빠듯", over: "예약 넘음" };
/** 견적의 바탕 한 줄 */
export const basisLine = (r: Pick<FilamentReport, "fast" | "planned" | "bed" | "guessed">): string => `${r.planned ? "시간은 하우징 계획의 값" : `${r.fast ? "빠른" : "보통"} 프린터`} · ${r.bed.own ? "내 프린터 판" : "흔한 판"} ${r.bed.size.slice(0, 2).join("×")}mm · 층 ${PRINT_MODEL.layerMm}mm · 속 ${PRINT_MODEL.infill * 100}%${r.guessed.length ? ` · ${josa(r.guessed.join(", "), "은는")} PLA 값으로 계산` : ""}`;

/** 대장이 읽는 색별 출력 정보 */
export function reportText(project: P, r: FilamentReport): string {
  if (!r.groups.length) return "";
  const line = (g: ColorGroup) => `- ${g.title}${g.filament && !g.filament.owned ? "(사야 함)" : ""} · ${g.pieceCount}조각 · ${timeSpan(g.minutes)} · ${gramSpan(g.grams)}${g.slot ? ` · ${SLOT_WORD[g.slot]}` : ""} · 판 ${g.plan.plates.length}장${g.plan.left.length ? `(판에 못 올림: ${g.plan.left.map((p) => p.name).join(", ")})` : ""}: ${g.pieces.map((p) => `${p.name}${p.count > 1 ? ` ×${p.count}` : ""} ${timeSpan(p.minutes)}`).join(", ")}`;
  const visits = r.slotMinutes ? `\n예약 ${durationText(r.slotMinutes)}씩이면 ${r.visits.length}번(긴 쪽 시간으로 셈, 준비 시간 빼고): ${r.visits.map((v, i) => `${i + 1}) ${v.items.map((x) => `${x.title} ${x.names.join("·")}`).join(" + ")} 최대 ${durationText(v.minutes)}${v.tooLong ? " → 예약보다 길어요. 조각을 나누거나 더 길게 예약해요" : ""}`).join(" / ")}` : "";
  return `색별 출력 (어림 · ${basisLine(r)}):\n${r.groups.map(line).join("\n")}\n색 교체 ${r.swaps}번 · 전체 ${timeSpan(r.minutes)} · ${gramSpan(r.grams)} (교체·준비 시간은 빼고, 한 대로 차례로 뽑을 때)${visits}${r.findings.length ? `\n필라멘트에서 볼 것:\n${r.findings.map((f) => `- ${f.text} ${f.fix}`).join("\n")}` : ""}${hasPrinted(project) && !filamentsOf(project).asked ? "\n가진 필라멘트를 아직 확인하지 않았어요." : ""}`;
}
