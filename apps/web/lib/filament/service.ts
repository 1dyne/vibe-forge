import { randomUUID } from "node:crypto";
import { getMakerProfile, saveMakerProfile } from "../local-project-store";
import type { LocalProject } from "../project-types";
import { emptyProfile, workflowFor } from "../workflow";
import { allFilaments, cleanHex, FILAMENTS_MAX, filamentTitle, filamentsOf, findFilament, NO_FILAMENT, ownedFilaments, pieceFilament, readFilament, readLabel, regionKey, type Filament, type ProjectFilaments } from "./filament";

// 가진 필라멘트와 조각마다의 배정을 저장하는 곳(서버 전용). 대장의 도구와 화면이 같은 함수를 쓴다.

export type FilamentInput = Partial<Omit<Filament, "id">> & { id?: string };
const clip = (t: string | undefined, max: number) => (t ?? "").trim().slice(0, max);
const flat = (t: string) => t.toLowerCase().replace(/\s+/g, "");
const same = (a: Pick<Filament, "material" | "colorName" | "brand">, b: Pick<Filament, "material" | "colorName" | "brand">) => flat(a.material) === flat(b.material) && flat(a.colorName) === flat(b.colorName) && flat(a.brand ?? "") === flat(b.brand ?? "");

/** 재질 칸에 봉투 글을 통째로 적었으면 나눈다: Generic PLA marble → Generic · PLA · marble. 이미 나눠 적은 칸은 건드리지 않는다 */
function splitLabel(f: FilamentInput): FilamentInput {
  const text = f.material?.trim() ?? "", r = readLabel(text);
  if (!text || r.material === text || (r.colorName && f.colorName?.trim()) || (r.brand && f.brand?.trim())) return f;
  return { ...f, material: r.material, ...(r.colorName ? { colorName: r.colorName } : {}), ...(r.brand ? { brand: r.brand } : {}), ...(r.diameterMm && r.diameterMm >= 0.5 && r.diameterMm <= 10 && f.diameterMm == null ? { diameterMm: r.diameterMm } : {}) };
}

/** 보낸 칸만 바꾼다. id가 없으면 재질·색·브랜드가 같은 줄을 고치고, 그것도 없으면 새 줄 */
export function mergeFilaments(old: Filament[], input: FilamentInput[], remove: string[] = []): Filament[] {
  const out = old.filter((f) => !remove.includes(f.id));
  for (const sent of input) {
    const given = sent.id ? sent : splitLabel(sent);
    const at = given.id ? out.findIndex((f) => f.id === given.id) : out.findIndex((f) => same(f, { material: given.material ?? "", colorName: given.colorName ?? "", brand: given.brand ?? f.brand }));
    const was = at >= 0 ? out[at] : null, pick = <K extends keyof Filament>(k: K) => (given[k as keyof FilamentInput] === undefined ? was?.[k] : given[k as keyof FilamentInput]) as Filament[K];
    const brand = clip(pick("brand"), 40), note = clip(pick("note"), 120), bambu = clip(given.bambu ?? (was && flat(was.material) === flat(pick("material") ?? "") ? was.bambu : ""), 60), clear = pick("translucent");
    const next: Filament = { id: was?.id ?? randomUUID().slice(0, 8), material: clip(pick("material"), 40), colorName: clip(pick("colorName"), 40), hex: cleanHex(pick("hex")), diameterMm: pick("diameterMm") ?? null, gramsLeft: pick("gramsLeft") ?? null, ...(clear === undefined ? {} : { translucent: clear }), ...(brand ? { brand } : {}), ...(note ? { note } : {}), ...(bambu ? { bambu } : {}) };
    if (!next.material && !next.colorName) continue;
    if (at >= 0) out[at] = next; else out.push(next);
  }
  return out.slice(0, FILAMENTS_MAX);
}

/** 계정의 가진 필라멘트를 고친다. 그 사람의 다른 프로젝트에도 같이 간다 */
export async function saveOwned(ownerId: string | null, input: FilamentInput[], remove: string[] = []): Promise<Filament[]> {
  const profile = { ...emptyProfile(), ...((await getMakerProfile(ownerId)) ?? {}) }, next = mergeFilaments(ownedFilaments(profile), input, remove);
  await saveMakerProfile({ ...profile, ownedFilaments: next }, ownerId);
  return next;
}
/** 저장한 목록을 이 프로젝트에도 넣는다(작업 흐름이 아직 없는 프로젝트는 계정 저장이 닿지 않는다) */
export function putOwned(p: LocalProject, list: Filament[]): void { const w = workflowFor(p); w.profile = { ...w.profile, ownedFilaments: list }; p.workflow = w; }

const edit = (p: LocalProject, change: (now: ProjectFilaments) => ProjectFilaments) => { const now = filamentsOf(p); p.filaments = change({ ...now, use: { ...now.use } }); };
export const setAsked = (p: LocalProject, state: "known" | "unknown" | null) => edit(p, (now) => ({ ...now, asked: state ? { state, at: new Date().toISOString() } : null }));
export const setSlot = (p: LocalProject, minutes: number | null) => edit(p, (now) => ({ ...now, slotMinutes: minutes }));
export const setFast = (p: LocalProject, fast: boolean) => edit(p, (now) => ({ ...now, fast }));

export const setPrinter = (p: LocalProject, printer: string | null) => edit(p, ({ printer: _old, ...now }) => (printer?.trim() ? { ...now, printer: clip(printer, 80) } : now));

/** 대장이 부르는 조각의 이름(id·부위·이름)을 출력 정보의 이름표로 */
export function pieceKey(p: Pick<LocalProject, "bodyDesign" | "housing" | "shapeRecord" | "uploads">, text: string): { key: string; known: boolean } {
  const t = text.trim(), body = p.bodyDesign?.pieces.find((x) => x.id === t || x.name === t || `body:${x.id}` === t); if (body) return { key: `body:${body.id}`, known: true };
  const region = p.housing?.regions.find((r) => r.id === t || r.name === t || `housing:${r.id}` === t || t.startsWith(`housing:${r.id}:`)); if (region) return { key: t.startsWith("housing:") ? t : `housing:${region.id}`, known: true };
  // 하우징 부위에 이은 파일은 파일 이름으로도 부른다
  const file = p.uploads?.find((u) => u.regionId && (u.id === t || u.name === t)); if (file) return { key: `housing:${file.regionId}:file-${file.id}`, known: true };
  const shape = p.shapeRecord?.bodies.find((b) => b.id === t || b.name === t || t.startsWith(`${b.id}:`)); if (shape) return { key: t.includes(":") ? t : shape.id, known: true };
  return { key: t, known: /:/.test(t) };
}

export type UseInput = { piece: string; filament: string | null };
/** 조각에 쓸 필라멘트를 정한다. 가진 목록에 없는 것은 거절하지 않고 '살 것'으로 적는다(가진 것처럼 적지 않는다) */
export function applyUse(p: LocalProject, uses: UseInput[], by: "agent" | "person"): string[] {
  const said: string[] = [];
  edit(p, (now) => {
    const next = { ...now, toBuy: [...(now.toBuy ?? [])] };
    for (const u of uses) {
      const { key, known } = pieceKey(p, u.piece); if (!key) continue;
      // 부위 전체를 정하면 그 부위의 조각마다 따로 정했던 것은 지운다. 이름으로 적어 둔 것도 겹치지 않게 지운다
      for (const k of Object.keys(next.use)) if (k === key || (key.split(":").length === (key.startsWith("housing:") ? 2 : 1) && k.startsWith(`${key}:`)) || regionKey(p, k) === key) delete next.use[k];
      // 부위 전체의 색이 따로 있는데 이 조각만 비우면, 비웠다고 적어 둔다
      if (!u.filament?.trim()) { if (pieceFilament({ ...p, filaments: next }, key)) next.use[key] = { filamentId: NO_FILAMENT, by, at: new Date().toISOString() }; continue; }
      const list = allFilaments({ filaments: next, workflow: p.workflow });
      let { found, many } = findFilament(list, u.filament); // eslint-disable-line prefer-const
      if (!found) { const read = readFilament(u.filament), made: Filament = { id: `buy-${randomUUID().slice(0, 8)}`, material: read.material, colorName: read.colorName, hex: null }; next.toBuy.push(made); found = { ...made, owned: false }; }
      if (!found.owned) said.push(`${filamentTitle(found)}은(는) 가진 것에 없어서 '살 것'으로 적었어요.`);
      if (many > 1) said.push(`${filamentTitle(found)}이(가) ${many}개 있어 가장 많이 남은 것으로 했어요.`);
      if (!known) said.push(`'${key}' 조각은 아직 없어요. 같은 이름의 조각이 생기면 이 색이 들어가요.`);
      next.use[key] = { filamentId: found.id, by, at: new Date().toISOString() };
    }
    // 이제 쓰지 않는 '살 것'은 남기지 않는다
    const used = new Set(Object.values(next.use).map((u) => u.filamentId)); next.toBuy = next.toBuy.filter((f) => used.has(f.id)); if (!next.toBuy.length) delete (next as ProjectFilaments).toBuy;
    return next;
  });
  return [...new Set(said)];
}
/** 몸체·하우징 도구의 조각에 적힌 filament를 떼어 배정으로 옮긴다(적는 자리는 하나다) */
export function takeUses(items: unknown, prefix: "body" | "housing"): UseInput[] {
  const out: UseInput[] = [];
  for (const it of (Array.isArray(items) ? items : []) as Array<{ id: string; filament?: string | null }>) { if (it.filament !== undefined) out.push({ piece: `${prefix}:${it.id}`, filament: it.filament }); delete it.filament; }
  return out;
}
