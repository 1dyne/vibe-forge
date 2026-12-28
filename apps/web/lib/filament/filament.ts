import type { HousingRegion, LocalProject, MakerProfile } from "../project-types";
import { bambuHead, bambuName, splitBambu } from "./bambu";

// 가진 필라멘트와, 조각마다 쓸 필라멘트. 화면도 읽으므로 node 모듈을 쓰지 않는다.
//   가진 것(ownedFilaments)은 사람에게 붙어 모든 프로젝트가 함께 쓴다.
//   무엇을 어느 조각에 쓸지, 이 프로젝트에서 확인했는지, 예약 시간은 프로젝트(project.filaments)에 남는다.
// 재질·색은 목록에서 고르게 하지 않는다: 적은 그대로 저장하고, 아는 재질이면 무게와 어울림을 더 본다.

export type Filament = {
  id: string; /** PLA, PETG, TPU 95A처럼 적은 그대로 */ material: string; colorName: string;
  /** 사람이나 대장이 준 색. 없으면 색 이름에서 어림한다 */ hex?: string | null;
  /** 굵기. 모르면 null */ diameterMm?: number | null;
  /** 남은 양. 모르면 null */ gramsLeft?: number | null;
  translucent?: boolean; brand?: string; note?: string;
  /** 사람이나 대장이 고른 뱀부 스튜디오의 이름(Bambu PLA Matte). 없으면 브랜드와 재질에서 읽는다(lib/filament/bambu) */ bambu?: string;
};
export type FilamentUse = { /** 가진 것이나 살 것의 id */ filamentId: string; by: "agent" | "person"; at: string };
export type ProjectFilaments = {
  /** known = 가진 필라멘트를 사람이 확인했다, unknown = 사람이 모른다고 했다(가운뎃빛으로 둔다) */
  asked?: { state: "known" | "unknown"; at: string } | null;
  /** 조각(출력 정보의 id, 또는 부위·몸체 앞부분) → 쓸 필라멘트 */ use: Record<string, FilamentUse>;
  /** 이 프로젝트에 쓰기로 했지만 가지고 있지 않은 것. 가진 것과 섞지 않는다 */ toBuy?: Filament[];
  /** 한 번 예약하는 시간(분). 비워 두어도 된다 */ slotMinutes?: number | null;
  /** 빠른 프린터로 시간을 볼지 */ fast?: boolean;
  /** 뽑을 프린터를 적은 그대로: "Bambu Lab X2D 0.4" */ printer?: string;
};
type P = Partial<Pick<LocalProject, "filaments" | "workflow" | "bodyDesign" | "housing" | "buildPlan">>;

export const FILAMENTS_MAX = 80;
/** 부위 전체의 색에서 이 조각만 뺐다 */
export const NO_FILAMENT = "none";
/** 색을 모르거나 정하지 않은 조각을 그리는 빛깔 */
export const NEUTRAL = "#b9bfbc";

// ── 재질 ─────────────────────────────────────────────────────────────────────
export type MaterialFacts = { name: string; /** g/cm³ (제조사 자료에 흔히 적힌 값) */ density: number; flex?: boolean; brittle?: boolean; /** 보통·빠른 프린터에서 PLA보다 걸리는 배수(가정) */ slow?: [number, number] };
const MATERIALS: Array<[RegExp, MaterialFacts]> = [
  [/TPU|TPE|말랑|FLEX/, { name: "TPU", density: 1.21, flex: true, slow: [1.5, 2.5] }],
  [/PETG|PET\b|PCTG/, { name: "PETG", density: 1.27 }],
  [/PLA|피엘에이/, { name: "PLA", density: 1.24, brittle: true }],
  [/ASA/, { name: "ASA", density: 1.07 }],
  [/ABS/, { name: "ABS", density: 1.04 }],
  [/나일론|NYLON|\bPA(\d|-|\b)/, { name: "나일론", density: 1.12 }],
  [/폴리카보|\bPC\b/, { name: "PC", density: 1.2 }],
  [/\bPP\b/, { name: "PP", density: 0.9 }],
  [/HIPS/, { name: "HIPS", density: 1.04, brittle: true }]
];
/** 아는 재질이면 그 값. 모르면 null(무게와 시간은 PLA 값으로 낸다) */
export const materialFacts = (material: string): MaterialFacts | null => MATERIALS.find(([re]) => re.test(material.toUpperCase()))?.[1] ?? null;

// ── 색 ───────────────────────────────────────────────────────────────────────
const COLORS: Array<[RegExp, string]> = [
  [/하늘|sky/, "#8ec9ea"], [/민트|mint/, "#9dd2c8"], [/연두|lime/, "#a8cf5a"], [/남색|네이비|navy/, "#27355f"], [/분홍|핑크|pink/, "#f0a3bd"], [/주황|오렌지|orange/, "#ee8434"],
  [/베이지|크림|아이보리|살구|beige|cream|ivory/, "#eee1c6"], [/갈색|브라운|나무|brown|wood/, "#8a5f3f"], [/보라|퍼플|purple|violet/, "#7d5ba6"], [/금색|골드|gold/, "#c9a24a"], [/은색|실버|silver/, "#b6bbc0"],
  [/진회|다크\s*그레이|dark\s*gr[ea]y/, "#55595c"], [/회색|그레이|gr[ea]y/, "#8d9396"], [/흰|하양|하얀|백색|화이트|white|natural|내추럴/, "#f3f3ee"], [/검정|검은|까만|흑색|블랙|black/, "#26282a"],
  [/빨강|빨간|레드|red/, "#cf3a32"], [/노랑|노란|옐로|yellow/, "#f2c832"], [/초록|녹색|그린|green/, "#3f9a5b"], [/파랑|파란|블루|blue/, "#2f6fc0"], [/투명|clear|transparent/, "#e6eef0"]
];
/** 한 가지 색이 아닌 이름. 색을 지어내지 않고 화면 색을 골라 달라고 한다 */
const MIXED = /마블|대리석|marble|무지개|rainbow|멀티|multi|갤럭시|galaxy/;
const HEX = /^#[0-9a-f]{6}$/i;
export const cleanHex = (v: string | null | undefined): string | null => { const t = (v ?? "").trim(), x = /^[0-9a-f]{6}$/i.test(t) ? `#${t}` : /^#[0-9a-f]{3}$/i.test(t) ? `#${[...t.slice(1)].map((c) => c + c).join("")}` : t; return HEX.test(x) ? x.toLowerCase() : null; };
/** 화면에 그릴 색. 받은 색이 없으면 색 이름에서 어림하고, 그것도 안 되면 가운뎃빛 */
export function shownColor(f: Pick<Filament, "hex" | "colorName">): { hex: string; sure: boolean; known: boolean } {
  const own = cleanHex(f.hex); if (own) return { hex: own, sure: true, known: true };
  const name = f.colorName.toLowerCase(), hit = MIXED.test(name) ? undefined : COLORS.find(([re]) => re.test(name))?.[1];
  return { hex: hit ?? NEUTRAL, sure: false, known: !!hit };
}
/** 3D에서 조각의 면과 모서리 색. 어두운 필라멘트는 면을 조금 밝히고 모서리를 밝고 진하게 그려 구멍과 턱이 보이게 한다 */
export function pieceTone(hex: string): { fill: string; line: string; lineOpacity: number } {
  const rgb = [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)), light = (0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]) / 255;
  if (!(light < 0.3)) return { fill: hex, line: "#24443d", lineOpacity: 0.35 };
  const up = 0.2 * (1 - light / 0.3); return { fill: `#${rgb.map((v) => Math.round(v + (255 - v) * up).toString(16).padStart(2, "0")).join("")}`, line: "#dfe9e6", lineOpacity: 0.85 };
}
/** "흰색 PLA" */
export const filamentTitle = (f: Pick<Filament, "material" | "colorName">): string => [f.colorName, f.material].map((x) => x.trim()).filter(Boolean).join(" ") || "이름 없음";
const clearWord = (t: string) => /투명|반투명|clear|translucent|transparent/i.test(t.replace(/불투명/g, ""));
export const seeThrough = (f: Pick<Filament, "translucent" | "colorName" | "material">): boolean => f.translucent ?? clearWord(`${f.colorName} ${f.material}`);
/** 읽어 줄 때의 한 줄: 흰색 PLA (1.75mm · 320g 남음) */
export function filamentLine(f: Filament): string {
  const more = [f.brand, seeThrough(f) ? "반투명" : "", f.diameterMm ? `${f.diameterMm}mm` : "", f.gramsLeft != null ? `${f.gramsLeft}g 남음` : "", f.note].filter(Boolean);
  return `${filamentTitle(f)}${more.length ? ` (${more.join(" · ")})` : ""}`;
}

// ── 찾기 ─────────────────────────────────────────────────────────────────────
export const ownedFilaments = (profile: Pick<MakerProfile, "ownedFilaments"> | null | undefined): Filament[] => profile?.ownedFilaments ?? [];
export const projectOwned = (project: P): Filament[] => ownedFilaments(project.workflow?.profile);
export const filamentsOf = (project: P): ProjectFilaments => project.filaments ?? { use: {} };
export type FoundFilament = Filament & { owned: boolean };
export const allFilaments = (project: P): FoundFilament[] => [...projectOwned(project).map((f) => ({ ...f, owned: true })), ...(filamentsOf(project).toBuy ?? []).filter((f) => !projectOwned(project).some((o) => o.id === f.id)).map((f) => ({ ...f, owned: false }))];

/** 조각의 이름표에서 배정을 찾는 차례: 그 조각 → 그 조각이 든 부위·몸체 → 이름 */
function keysOf(id: string, name?: string): string[] {
  const cut = id.lastIndexOf(":"), head = cut > 0 ? id.slice(0, cut) : "";
  return [id, ...(head && head !== "body" && head !== "housing" ? [head] : []), ...(name ? [name] : [])];
}
const PRINT = /^print_/, LID = /뚜껑|덮개|커버|lid|cover/i;
/** 설계에서 어림한 껍데기 조각(body1:shell)이 하우징 계획의 어느 부위인가. 이름이 같은 부위, 뚜껑은 뚜껑 부위, 하나뿐이면 그것 */
export function regionKey(project: P, id: string, name = ""): string | null {
  const kind = /^(?!body:|housing:).+:(shell|lid|upload)$/.exec(id)?.[1], list = kind ? (project.housing?.regions ?? []).filter((r) => PRINT.test(r.method)) : [];
  const lids = list.filter((r) => LID.test(`${r.id} ${r.name}`)), rest = list.filter((r) => !lids.includes(r));
  const r = (kind === "lid" ? lids[0] : undefined) ?? list.find((x) => name === x.name || name.startsWith(`${x.name} `)) ?? (list.length === 1 ? list[0] : rest.length === 1 ? rest[0] : undefined);
  return r ? `housing:${r.id}` : null;
}
/** 이 조각에 쓸 필라멘트. 정하지 않았거나 지운 필라멘트면 null */
export function pieceFilament(project: P, id: string, name?: string): FoundFilament | null {
  const use = filamentsOf(project).use, plan = regionKey(project, id, name), key = [...keysOf(id, name), ...(plan ? [plan] : [])].find((k) => use[k]); if (!key) return null;
  return allFilaments(project).find((f) => f.id === use[key].filamentId) ?? null;
}
/** 3D 보기에서 칠할 색. 필라멘트를 묻지도 정하지도 않은 프로젝트면 null(예전 색 그대로) */
export function pieceLook(project: P, id: string, name?: string): { hex: string; clear: boolean; neutral: boolean } | null {
  const f = pieceFilament(project, id, name);
  if (f) return { hex: shownColor(f).hex, clear: seeThrough(f), neutral: false };
  const now = filamentsOf(project);
  return now.asked?.state === "unknown" || Object.keys(now.use).length ? { hex: NEUTRAL, clear: false, neutral: true } : null;
}

/** 설계 3D(껍데기)의 몸체마다 칠할 색. 몸통과 뚜껑의 필라멘트가 다르면 따로 */
export type BodyLook = { hex: string; clear: boolean; lid?: { hex: string; clear: boolean } };
export function bodyLooks(project: P, bodies: Array<{ id: string }>, facts: Array<{ id: string; bodyId: string; name: string }>): Record<string, BodyLook> | undefined {
  const out: Record<string, BodyLook> = {};
  for (const b of bodies) {
    const mine = facts.filter((f) => f.bodyId === b.id && !f.id.startsWith("body:")), lid = mine.find((f) => /:lid$/.test(f.id)), shell = mine.find((f) => f !== lid);
    const at = shell && pieceLook(project, shell.id, shell.name), top = lid && pieceLook(project, lid.id, lid.name);
    if (at || top) out[b.id] = { hex: at?.hex ?? NEUTRAL, clear: !!at?.clear, ...(top ? { lid: { hex: top.hex, clear: top.clear } } : {}) };
  }
  return Object.keys(out).length ? out : undefined;
}
const tinted = new WeakMap<object, { key: string; form: unknown }>();
/** 완성품 그림의 도형을 그 부위의 필라멘트 색으로. 정하지 않은 부위는 그대로 둔다 */
export function tintForm<F extends { shape?: Array<{ color?: string }> }>(project: P, form: F): F {
  const color = new Map<number, string>();
  for (const r of project.housing?.regions ?? []) { const f = pieceFilament(project, `housing:${r.id}`, r.name); if (f) for (const i of r.shapeRefs) color.set(i, shownColor(f).hex); }
  if (!color.size || !form.shape) return form;
  // 색이 그대로면 같은 것을 돌려준다(화면이 3D를 다시 짓지 않게)
  const key = JSON.stringify([...color]), old = tinted.get(form); if (old?.key === key) return old.form as F;
  const made = { ...form, shape: form.shape.map((s, i) => (color.has(i) ? { ...s, color: color.get(i) } : s)) }; tinted.set(form, { key, form: made }); return made;
}

const flat = (t: string) => t.toLowerCase().replace(/[^0-9a-z가-힣]/g, "");
/** 대장이 적은 말("흰색 PLA", id)로 필라멘트를 찾는다. 같은 것이 여럿이면 가장 많이 남은 것 */
export function findFilament(list: FoundFilament[], text: string): { found: FoundFilament | null; many: number } {
  const byId = list.find((f) => f.id === text.trim()); if (byId) return { found: byId, many: 1 };
  const want = flat(text), names = (f: Filament) => [`${f.colorName}${f.material}`, `${f.material}${f.colorName}`, `${f.brand ?? ""}${f.colorName}${f.material}`, `${f.brand ?? ""}${f.material}${f.colorName}`, ...[bambuName(f)].flatMap((b) => (b ? [`${b}${f.colorName}`, `${f.colorName}${b}`] : []))].map(flat);
  const hits = want ? list.filter((f) => names(f).includes(want)) : [], best = [...hits].sort((a, b) => Number(b.owned) - Number(a.owned) || (b.gramsLeft ?? -1) - (a.gramsLeft ?? -1))[0];
  return { found: best ?? null, many: hits.length };
}
/** 목록에 없는 말을 필라멘트로 읽는다: "빨간 PETG" → 색 빨간, 재질 PETG */
export function readFilament(text: string): Pick<Filament, "material" | "colorName"> {
  const t = text.trim(), hit = /(?:[A-Za-z]+[- ]?)?(?:PLA|PETG|PCTG|TPU|TPE|ABS|ASA|HIPS|PC|PA\d*|PP|나일론)(?:[+\-][A-Za-z0-9]*)?(?:\s*\d{2}[AD])?/i.exec(t);
  if (!hit) return { material: "", colorName: t.slice(0, 40) };
  return { material: hit[0].trim().slice(0, 40), colorName: `${t.slice(0, hit.index)} ${t.slice(hit.index + hit[0].length)}`.replace(/\s+/g, " ").trim().slice(0, 40) };
}

const LINE = /^(\+|basic|matte|silk|pro|plus|max|tough|lite|rapid|hf|cf|gf|베이직|매트|실크)$/i, KIND_PREFIX = /^(silk|matte|high|speed|carbon|wood|glow|실크|매트|우드|카본|탄소|야광)$/i;
const colorish = (w: string) => MIXED.test(w.toLowerCase()) || COLORS.some(([re]) => re.test(w.toLowerCase()));
/**
 * 봉투에 적힌 글을 통째로 적은 것을 나눈다: "Generic PLA black" → 제조사 Generic, 재질 PLA, 색 black.
 * 아는 재질이 들어 있고 다른 말이 함께 있을 때만 나눈다. 무엇인지 모르는 말은 재질에 그대로 둔다(지우거나 지어내지 않는다).
 */
export function readLabel(text: string): { material: string; colorName: string; brand: string; diameterMm: number | null } {
  const dia = /(\d(?:[.,]\d+)?)\s*mm\b/i.exec(text), t = (dia ? text.replace(dia[0], " ") : text).replace(/\s+/g, " ").trim(), diameterMm = dia ? Number(dia[1].replace(",", ".")) : null;
  // 뱀부 스튜디오의 이름으로 시작하면 그 이름까지가 브랜드와 재질이고 나머지가 색이다
  const known = bambuHead(t); if (known) return { ...splitBambu(known.name), colorName: known.rest.slice(0, 40), diameterMm };
  const hit = /(?<![A-Za-z])(?:PLA|PETG|PCTG|TPU|TPE|ABS|ASA|HIPS|PC|PA\d*|PP|나일론)(?:[+\-][A-Za-z0-9]*)?(?:\s*\d{2}[AD]\b)?(?![A-Za-z])/i.exec(t);
  if (!hit) return { material: t, colorName: "", brand: "", diameterMm };
  const before = t.slice(0, hit.index).split(" ").filter(Boolean), after = t.slice(hit.index + hit[0].length).split(" ").filter(Boolean);
  const kind: string[] = [], tail: string[] = [], color: string[] = [], brand: string[] = [];
  for (const w of before) (KIND_PREFIX.test(w) ? kind : colorish(w) ? color : /^[A-Za-z]/.test(w) ? brand : kind).push(w);
  while (after.length && LINE.test(after[0])) tail.push(after.shift()!);
  color.push(...after);
  return { material: [...kind, hit[0].trim(), ...tail].join(" ").slice(0, 40), colorName: color.join(" ").slice(0, 40), brand: brand.join(" ").slice(0, 40), diameterMm };
}

// ── 물어볼 차례인가 ──────────────────────────────────────────────────────────
/** 3D 프린터로 뽑는 조각이 있는 설계인가 */
export const hasPrinted = (project: P): boolean => !!project.bodyDesign?.pieces.length || ((project.housing?.regions ?? []) as HousingRegion[]).some((r) => PRINT.test(r.method)) || (!project.housing?.regions?.length && !!project.buildPlan?.fabrication?.needs3DPrint);
/** 다음 할 일에 붙이는 말: 색을 고르기 전에 가진 필라멘트를 묻고, 있으면 읽어 확인한다 */
export function filamentNudge(project: P): string {
  if (!hasPrinted(project) || filamentsOf(project).asked) return "";
  const have = projectOwned(project);
  return have.length
    ? `뽑을 조각의 색을 정하기 전에, 기록된 필라멘트를 읽어 주고 이 프로젝트에 쓸지 물어요: ${have.slice(0, 8).map(filamentLine).join(", ")}. 맞다고 하면 set_filaments(asked: known)로 적어요.`
    : "뽑을 조각의 색을 정하기 전에, 가진 필라멘트(재질·색·굵기·남은 양·반투명인지)를 한 번 물어요. 답을 읽어 확인받고 set_filaments로 적어요. 모른다고 하면 asked: unknown으로 적고 회색으로 둔다고 말해요. 짐작해서 가진 것으로 적지 않아요. 이 질문 때문에 나머지 설계를 멈추지 않아요.";
}
/** 대장이 읽는 요약(get_project의 filaments) */
export function filamentBrief(project: P) {
  const now = filamentsOf(project), owned = projectOwned(project);
  if (!owned.length && !project.filaments && !hasPrinted(project)) return null;
  const names = new Map(allFilaments(project).map((f) => [f.id, filamentTitle(f)]));
  return {
    asked: now.asked?.state ?? "not_yet", owned: owned.map((f) => ({ id: f.id, text: filamentLine(f), hex: shownColor(f).hex, bambu: bambuName(f) })), toBuy: (now.toBuy ?? []).map((f) => ({ id: f.id, text: filamentLine(f) })),
    use: Object.fromEntries(Object.entries(now.use).map(([k, u]) => [k, u.filamentId === NO_FILAMENT ? "미정" : names.get(u.filamentId) ?? "지운 필라멘트"])),
    slotMinutes: now.slotMinutes ?? null, fastPrinter: !!now.fast, printer: now.printer ?? null, note: "색별 시간·무게·예약 나누기는 get_print_facts"
  };
}
