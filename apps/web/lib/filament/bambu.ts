import type { LocalProject } from "../project-types";
import type { Filament } from "./filament";
import { BAMBU_FILAMENTS, BAMBU_MODELS, type BambuModel } from "./bambu-table";

// 적은 필라멘트와 프린터를 뱀부 스튜디오의 이름으로 읽는다. 화면도 읽으므로 node 모듈을 쓰지 않는다.
//   이름은 목록에 없는 것도 적은 그대로 두고, 무엇인지 모르면 비워 둔다(지어내지 않는다).

const flat = (t: string) => t.toLowerCase().replace(/\s+/g, " ").trim();
const wordsOf = (t: string) => flat(t).split(" ").sort().join(" ");
const BY_NAME = new Map(BAMBU_FILAMENTS.map((n) => [flat(n), n])), BY_WORDS = new Map(BAMBU_FILAMENTS.map((n) => [wordsOf(n), n]));
const LONGEST = [...BAMBU_FILAMENTS].sort((a, b) => b.length - a.length);
/** 한글로 적은 말과 회사 이름을 뱀부가 쓰는 말로 */
const spell = (t: string) => t.replace(/bambu\s*lab|뱀부\s*랩|밤부\s*랩|뱀부|밤부/gi, "Bambu").replace(/제네릭/g, "Generic").replace(/피엘에이/g, "PLA").replace(/실크/g, "Silk").replace(/매트/g, "Matte").replace(/베이직/g, "Basic").replace(/나일론|nylon/gi, "PA").replace(/\s+/g, " ").trim();

/** 글의 앞부분이 뱀부 이름이면 가장 긴 것과 나머지: "Bambu PLA Matte 검정" → Bambu PLA Matte + 검정 */
export function bambuHead(text: string): { name: string; rest: string } | null {
  const t = spell(text), low = t.toLowerCase(), name = LONGEST.find((n) => low === n.toLowerCase() || low.startsWith(`${n.toLowerCase()} `));
  return name ? { name, rest: t.slice(name.length).trim() } : null;
}
const TYPE = /(?<![A-Z])(PLA|PETG|PCTG|TPU|ABS|ASA|HIPS|PC|PA|PP|PVA|BVOH|EVA|PHA|PE|PPS|PPA)(?![A-Z])/g;
/** 재질 말에서 Generic 이름을 고른다. 섞인 재질·발포·서포트처럼 설정이 다른 것은 비운다 */
function generic(material: string): string | null {
  const t = spell(material).toUpperCase(), types = [...new Set([...t.matchAll(TYPE)].map((m) => m[1]))];
  if (types.length !== 1 || /AERO|FOAM|발포|(?<![A-Z])LW(?![A-Z])|SUPPORT|서포트|ESD|2\.85/.test(t)) return null;
  const fiber = /(?<![A-Z])CF(?![A-Z])|CARBON|카본|탄소/.test(t) ? "-CF" : /(?<![A-Z])GF(?![A-Z])|GLASS|유리\s*섬유/.test(t) ? "-GF" : "", base = `Generic ${types[0]}${fiber}`;
  const quick = /HIGH\s*(SPEED|FLOW)|고속|RAPID|(?<![A-Z])(HS|HF)(?![A-Z])/.test(t), kind = fiber ? "" : /SILK/.test(t) ? " Silk" : quick ? (types[0] === "PETG" ? " HF" : " High Speed") : /FOR AMS|AMS\s*용/.test(t) ? " for AMS" : "";
  return BY_NAME.get(flat(base + kind)) ?? BY_NAME.get(flat(base)) ?? null;
}
type Named = Pick<Filament, "material"> & Partial<Pick<Filament, "colorName" | "brand" | "bambu">>;
/** 이 필라멘트의 뱀부 이름. 고른 것이 있으면 그것, 없으면 브랜드와 재질에서 읽는다. 모르면 null */
export function bambuName(f: Named): string | null {
  const own = f.bambu?.trim(); if (own) return BY_NAME.get(flat(spell(own))) ?? own;
  const brand = f.brand?.trim() ?? "", full = `${brand} ${f.material}`, exact = (t: string) => BY_WORDS.get(wordsOf(spell(t)));
  // Bambu PLA Marble처럼 색 말이 이름의 일부인 것도 있다
  return exact(full) ?? exact(f.material) ?? exact(`${full} ${f.colorName ?? ""}`) ?? bambuHead(full)?.name ?? bambuHead(f.material)?.name ?? generic(f.material);
}
/** 찾는 말이 모두 든 이름 */
export function searchBambu(text: string): string[] {
  const words = flat(spell(text)).split(" ").filter(Boolean);
  return BAMBU_FILAMENTS.filter((n) => words.every((w) => n.toLowerCase().includes(w)));
}
/** 뱀부 이름을 브랜드와 재질로: Generic PLA Silk → Generic + PLA Silk */
export const splitBambu = (name: string): { brand: string; material: string } => { const [brand, ...rest] = name.split(" "); return rest.length ? { brand, material: rest.join(" ") } : { brand: "", material: name }; };

// ── 프린터 ───────────────────────────────────────────────────────────────────
type P = Partial<Pick<LocalProject, "filaments" | "housing" | "workflow">>;
// 긴 이름부터 찾아 지운다. loose는 다른 회사에도 있을 법한 이름이라 '뱀부'라고 적었을 때만 읽는다
const SPELL: Array<{ name: string; re: string; loose?: boolean }> = [
  { name: "H2D Pro", re: "H2D[ -]*(?:PRO|프로)" }, { name: "X1 Carbon", re: "X1[ -]*C(?:ARBON)?|X1[ -]*카본" }, { name: "A1 mini", re: "A1[ -]*(?:MINI|미니)|A1M" },
  ...["H2D", "H2S", "H2C", "H3C", "P3C", "P2S", "P1S", "P1P", "X2D", "X1E", "A2L"].map((name) => ({ name, re: name })), { name: "X1", re: "X1", loose: true }, { name: "A1", re: "A1", loose: true }
];
/** 글에서 뱀부 기종을 읽는다. 두 기종이 적혀 있으면 어느 것으로 뽑을지 모르므로 null */
export function bambuModel(text: string): BambuModel | null {
  let t = text.toUpperCase(); const sure = /BAMBU|뱀부|밤부/.test(t), hit: string[] = [];
  for (const { name, re, loose } of SPELL) { const at = new RegExp(`(?<![A-Z0-9])(?:${re})(?![A-Z0-9])`, "g"); if (at.test(t)) { if (!loose || sure) hit.push(name); t = t.replace(at, " "); } }
  return hit.length === 1 ? BAMBU_MODELS.find((m) => m.name === `Bambu Lab ${hit[0]}`) ?? null : null;
}
/** 이 프로젝트를 뽑을 프린터의 이름과 노즐: 필라멘트 카드에 적은 것 → 하우징 계획 → 메이커스페이스(출력 크기가 가장 작은 곳) */
export function printerText(project: P): { text: string; nozzleMm: number | null } {
  const spaces = project.workflow?.profile?.makerspaces ?? [], sized = spaces.filter((m) => m.maxPrintMm), size = (m: (typeof spaces)[number]) => m.maxPrintMm!.reduce((a, b) => a * b, 1);
  const space = sized.length ? [...sized].sort((a, b) => size(a) - size(b))[0] : spaces[0], plan = project.housing?.printer, own = project.filaments?.printer?.trim(), mm = own ? /(?<![\d.])0[.,]\d+/.exec(own)?.[0] : undefined;
  return { text: own || plan?.name?.trim() || space?.printers || "", nozzleMm: mm ? Number(mm.replace(",", ".")) : plan?.nozzleMm ?? space?.nozzleMm ?? null };
}
export type BambuPrinter = { model: BambuModel; /** "0.4" */ nozzle: string };
export function bambuPrinter(project: P): BambuPrinter | null {
  const { text, nozzleMm } = printerText(project), model = bambuModel(text), nozzle = String(nozzleMm ?? 0.4);
  return model?.nozzles[nozzle] ? { model, nozzle } : null;
}

// ── 프리셋 ───────────────────────────────────────────────────────────────────
export type BambuPreset = { /** Bambu Lab X2D */ model: string; nozzle: string; heads: string[]; bed: [number, number, number]; /** 화면에 보이는 필라멘트 이름. 이 기종에 없는 필라멘트면 같은 재질의 Generic */ filament: string;
  printerId: string; processId: string; /** Generic PLA @BBL X2D 0.4 nozzle */ filamentId: string };
/** 이 기종과 노즐에서 뱀부 스튜디오가 쓰는 프리셋 이름. 맞는 것이 없으면 null */
export function bambuPreset(printer: BambuPrinter | null, f: Named | null): BambuPreset | null {
  const name = f && bambuName(f); if (!printer || !name) return null;
  const { model, nozzle } = printer, at = model.nozzles[nozzle], tail = (n: string | null) => { const c = n ? at.fits[BAMBU_FILAMENTS.indexOf(n)] : undefined; return c && c !== "." ? at.tails[c.charCodeAt(0) - 97] : undefined; };
  const filament = [name, generic(name)].find((n) => tail(n) !== undefined); if (!filament) return null;
  return { model: model.name, nozzle, heads: model.heads, bed: model.bed, filament, printerId: `${model.name} ${nozzle} nozzle`, processId: at.process, filamentId: filament + tail(filament) };
}
