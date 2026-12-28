import { ANCHORS } from "./concept";
import type { LocalProject } from "./project-types";
import { instanceConfig, unitsOf, type DesignUnit, type UnitInstance } from "./units";

// 같은 장치 여러 대의 '어디에 쓰는 것인가': 1번이 아니라 '위 흉추 포드', '왼쪽 앞다리 센서', '창가 화분'.
//
// 이름은 확실한 것만 쓴다. ① 한 대의 이름표(label)에 사람이나 달그락이 적은 이름 ② 설정에 적힌 자리(BODY_PART=upper_back).
// 목업이나 하우징의 부품 이름과 대수가 맞으면 짝을 지어 볼 수는 있지만, 어느 번호가 어디인지는 서버가 모른다.
// 그래서 그것은 이름으로 쓰지 않고 사람에게 한 번 확인받는 목록(placeForms)으로만 낸다.
// 번호는 보드에 적고 코드에 들어가는 것이라 이름이 있어도 늘 함께 남긴다. 계산만 한다(Node 모듈 없음).

type P = Pick<LocalProject, "build"> & Partial<Pick<LocalProject, "concepts" | "housing" | "dataContract" | "firmware" | "buildGuide">>;
export type Place = {
  /** 장치와 그 한 대: "pod#2". 한 대뿐이면 "pod" */ key: string; unitId: string; instance?: string;
  /** 사람이 읽는 이름. 이름이 없으면 "포드 2번" */ name: string;
  /** 보드에 적는 번호. 이름 속에 이미 있거나 한 대뿐이면 없다 */ no?: string;
  /** 번호가 아니라 자리 이름이 있다 */ named: boolean;
};

/** 장치 이름에서 괄호 안의 별명을 뗀다 */
export const plainUnit = (name: string) => name.replace(/\s*\([^)]*\)/g, "").trim() || name;
const flat = (t: string) => t.toLowerCase().replace(/[\s·_-]+/g, "");
const headOf = (name: string) => plainUnit(name).split(/\s+/).pop()!;
/** 이름표가 번호뿐인가: "2번", "#2", "포드 2번", "2호기" */
const onlyNumber = (label: string, unit: string) => /^(no|번호|unit|node)?[.#:]?\d+(번|호|호기|번째|대|번기)?$/.test(flat(label).replace(flat(plainUnit(unit)), "").replace(flat(headOf(unit)), ""));
const SIDE = /^(왼쪽|오른쪽|왼|오른|위|아래|앞|뒤|가운데|안쪽|바깥쪽|위쪽|아래쪽|앞쪽|뒤쪽|좌|우|상|하|\s)+$/;
const instancesOf = (u: DesignUnit): UnitInstance[] => (u.count > 1 ? Array.from({ length: u.count }, (_, i) => u.instances[i] ?? { id: String(i + 1), label: `${i + 1}번`, settings: {} }) : []);
/** 보드에 적는 번호: 코드에 들어가는 번호가 있으면 그것 */
export function numberOf(unit: DesignUnit, i: number): string {
  const one = instancesOf(unit)[i], set = Object.entries(one?.settings ?? {}).find(([k, v]) => /(^|_)(ID|NO|NUM|NUMBER|INDEX)$/.test(k) && /^\d+$/.test(v))?.[1];
  return set ?? /^\D*(\d+)\D*$/.exec(one && onlyNumber(one.label, unit.name) ? one.label : "")?.[1] ?? (/^\d+$/.test(one?.id ?? "") ? one!.id : String(i + 1));
}

type Named = { name: string; anchor?: string };
/** 목업·하우징에 적힌 물건 이름들. 새것부터 */
function namedThings(project: P): Named[][] {
  const clean = (n: string) => n.replace(/\s*@\w+/g, "").replace(/\s*\([^)]*\)/g, "").trim();
  const from = (project.concepts ?? []).filter((c) => c.kind === "3d" && c.parts?.length).reverse().map((c) => c.parts!.map((x): Named => ({ name: clean(x.name), anchor: x.anchor ?? /@(\w+)/.exec(x.name)?.[1] })));
  return [...from, (project.housing?.regions ?? []).map((r) => ({ name: clean(r.name) }))].filter((l) => l.length);
}
/** 이 장치의 것으로 보이는 이름들: 장치 이름의 끝말(포드·센서)을 함께 쓰고, 다른 장치의 이름은 아니다 */
function candidates(list: Named[], unit: DesignUnit, others: DesignUnit[]): Named[] {
  const head = headOf(unit.name), own = plainUnit(unit.name).split(/\s+/).slice(0, -1), theirs = others.flatMap((o) => (headOf(o.name) === head ? plainUnit(o.name).split(/\s+/).slice(0, -1) : [plainUnit(o.name)])).filter((w) => !own.includes(w));
  const cut = list.flatMap((x): Named[] => { const at = x.name.indexOf(head); if (at <= 0) return []; const name = x.name.slice(0, at + head.length).trim(); return name.split(/\s+/).length > 1 || name.length > head.length + 1 ? [{ ...x, name }] : []; }).filter((x) => !theirs.some((w) => x.name.includes(w)));
  const mine = [...new Map(cut.filter((x) => flat(x.name) !== flat(plainUnit(unit.name))).map((x) => [flat(x.name), x])).values()];
  // 장치 이름에만 있는 말(정강이 포드의 '정강이')이 든 이름이 대수만큼 있으면 그것만
  const special = own.filter((w) => others.some((o) => headOf(o.name) === head)), closer = special.length ? mine.filter((x) => special.some((w) => x.name.includes(w))) : [];
  return closer.length === unit.count ? closer : mine;
}
const anchorName = (key: string): string | null => { const v = (ANCHORS as Record<string, string>)[key]; return v ? /\(([^)]+)\)/.exec(v)?.[1] ?? v : null; };
/** 설정에 적힌 자리. 모든 대에 있고 서로 다를 때만 쓴다 */
function stated(unit: DesignUnit, things: Named[]): string[] | null {
  const names = instancesOf(unit).map((i) => {
    for (const [k, v] of Object.entries(i.settings ?? {})) {
      const key = v.trim().toLowerCase().replace(/[\s-]+/g, "_"), part = things.find((t) => t.anchor === key), anchor = anchorName(key);
      if (part) return part.name; if (anchor) return anchor.endsWith(headOf(unit.name)) ? anchor : `${anchor} ${headOf(unit.name)}`;
      if (/(PART|PLACE|POS|POSITION|LOC|LOCATION|SIDE|SPOT|BODY|SITE|NAME)$/.test(k) && /[가-힣]/.test(v)) return v.trim();
    }
    return null;
  });
  return names.length && names.every(Boolean) && new Set(names).size === names.length ? (names as string[]) : null;
}

/** 모든 장치의 모든 한 대에 이름을 붙인다. 차례는 설계의 차례 */
export function placesOf(project: P): Place[] {
  const units = unitsOf(project.build?.blueprint), things = namedThings(project).flat(), out: Place[] = [];
  for (const u of units) {
    const name = plainUnit(u.name), list = instancesOf(u);
    if (!list.length) { out.push({ key: u.id, unitId: u.id, name, named: true }); continue; }
    const told = list.every((i) => onlyNumber(i.label, u.name)) ? stated(u, things) : null;
    list.forEach((one, i) => {
      const no = `${numberOf(u, i)}번`, base = { key: `${u.id}#${one.id}`, unitId: u.id, instance: one.id };
      if (told) out.push({ ...base, name: told[i], no, named: true });
      else if (onlyNumber(one.label, u.name)) out.push({ ...base, name: `${name} ${one.label.replace(new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*`), "")}`, named: false });
      else out.push({ ...base, name: SIDE.test(one.label) ? `${one.label.trim()} ${name}` : one.label.trim(), no, named: true });
    });
  }
  // 다른 장치와 이름이 같으면 장치 이름을 붙여 가른다
  for (const p of out) if (p.named && out.some((x) => x !== p && x.name === p.name && x.unitId !== p.unitId)) p.name = `${p.name} ${plainUnit(units.find((u) => u.id === p.unitId)!.name)}`;
  return out;
}
export const placeOf = (project: P, unitId?: string | null, instance?: string | null): Place | undefined => (unitId ? placesOf(project).find((p) => p.unitId === unitId && (p.instance ?? null) === (instance ?? null)) : undefined);
/** 글 속에 쓰는 이름: "위 흉추 포드(1번)". 이름이 없으면 "포드 1번" */
export const placeText = (p: Pick<Place, "name" | "no">) => (p.no ? `${p.name}(${p.no})` : p.name);

/** 한 줄로 보이는 이름: "위 흉추 포드 · 1번" */
export const placeLabel = (p: Pick<Place, "name" | "no">) => (p.no ? `${p.name} · ${p.no}` : p.name);
/** 올리기 카드가 받는 한 대에 자리 이름을 단다. 모르는 한 대면 그대로다 */
export function withPlace<D extends { unitId?: string; instance?: string; label?: string }>(project: P, device: D): D {
  const p = device.unitId ? placeOf(project, device.unitId, device.instance) : undefined;
  return p ? { ...device, label: placeLabel(p) } : device;
}

/** 이름 여럿을 짧게: "앞다리 2 · 뒷다리 2 · 조종기" */
export function shortPlaces(places: Array<Pick<Place, "name" | "named">>): string {
  const seen = new Map<string, number>(), only = new Map<string, string>(), bare = (n: string) => n.replace(/^((왼쪽|오른쪽|왼|오른|위쪽|아래쪽|위|아래|가운데|안쪽|바깥쪽)\s+)+(?=\S)/, "");
  for (const p of places) { const k = p.named ? bare(p.name) : p.name.replace(/\s*#?\d+(번|호기?|번째)?$/, ""); seen.set(k, (seen.get(k) ?? 0) + 1); only.set(k, p.name); }
  // 하나뿐이면 왼쪽·위까지 다 적는다
  const groups = [...seen].map(([k, n]): [string, number] => [n > 1 ? k : only.get(k)!, n]);
  // 여럿이 함께 쓰는 끝말(포드·센서)은 뺀다
  const tail = new Map<string, number>(); for (const [k] of groups) { const w = k.split(/\s+/); if (w.length > 1) tail.set(w.at(-1)!, (tail.get(w.at(-1)!) ?? 0) + 1); }
  return groups.map(([k, n]) => { const w = k.split(/\s+/), t = w.length > 1 && (tail.get(w.at(-1)!) ?? 0) > 1 ? w.slice(0, -1).join(" ") : k; return n > 1 ? `${t} ${n}` : t; }).join(" · ");
}

/** 되풀이 카드가 만드는 것들의 이름: "앞다리 2 · 꼬리 센서 2". 번호뿐이면 장치 이름과 수로 말한다 */
export const batchWho = (unitName: string, units: Array<{ label: string; no?: string }>): string => (units.every((u) => /^\d+번$/.test(u.label)) ? `${unitName} ${units.length}` : shortPlaces(units.map((u) => ({ name: u.label, named: !!u.no }))));

export type PlaceForm = { unitId: string; unitName: string; /** 한 번 확인받을 짝이 있다 */ ask: boolean; /** 짝이 적혀 있던 곳: 글에서 읽었나, 차례로 맞춰 봤나 */ from: "notes" | "order" | "named" | "none"; rows: Array<{ id: string; no: string; name: string }>; options: string[] };
/** 이름을 붙일 수 있는 장치마다의 목록. ask면 사람이 아직 확인하지 않은 짝이다: 사실처럼 쓰지 않는다 */
export function placeForms(project: P): PlaceForm[] {
  const units = unitsOf(project.build?.blueprint).filter((u) => u.platform !== "linux"), places = placesOf(project), kept = project.buildGuide?.state.placesKept ?? {};
  return units.filter((u) => u.count > 1).map((u) => {
    const mine = places.filter((p) => p.unitId === u.id), named = mine.some((p) => p.named), lists = namedThings(project).map((l) => candidates(l, u, units.filter((x) => x !== u)).map((x) => x.name));
    const match = lists.find((l) => l.length === u.count), told = match ? fromNotes(project, u, match) : null, guess = told ?? match;
    const rows = mine.map((p, i) => ({ id: p.instance!, no: p.no ?? `${numberOf(u, i)}번`, name: named ? (p.named ? p.name : "") : guess?.[i] ?? "" }));
    return { unitId: u.id, unitName: plainUnit(u.name), ask: !named && !!guess && !kept[u.id], from: named ? "named" as const : told ? "notes" as const : match ? "order" as const : "none" as const, rows, options: [...new Set([...rows.map((r) => r.name).filter(Boolean), ...(match ?? lists.flat())])] };
  });
}
/** 데이터 약속·코드 메모·장치 설명에 "1번은 위 흉추"처럼 적힌 짝. 모든 번호가 서로 다른 이름과 맞을 때만 */
function fromNotes(project: P, unit: DesignUnit, names: string[]): string[] | null {
  const text = [unit.role, unit.firmware?.behavior, ...(unit.firmware?.loopSteps ?? []), project.firmware?.units?.[unit.id]?.notes, project.firmware?.notes, project.dataContract].filter(Boolean).map((x) => (typeof x === "string" ? x : JSON.stringify(x))).join("\n"), head = headOf(unit.name);
  const found = instancesOf(unit).map((_, i) => {
    const hits = names.filter((n) => { const word = n.replace(new RegExp(`\\s*${head}$`), "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&"); return new RegExp(`(^|[^\\d.])${numberOf(unit, i)}\\s*(번|호)?\\s*(은|는|이|가|=|:|→|->|-)?\\s*${word}`, "m").test(text); });
    return hits.length === 1 ? hits[0] : null;
  });
  return found.every(Boolean) && new Set(found).size === found.length ? (found as string[]) : null;
}

export class PlaceError extends Error {}
/** 한 대마다의 값을 회로와 설정, 번호 파일에 함께 적는다. 달그락의 도구(set_unit_setup)와 사람의 화면이 같은 길을 쓴다 */
export function writeInstances(p: Pick<LocalProject, "build" | "unitSetup">, unit: DesignUnit, instances: UnitInstance[], now: string): void {
  if (!p.build?.blueprint.units) return;
  const fresh = { ...unit, instances }, config = instanceConfig(fresh);
  p.unitSetup = { ...p.unitSetup, [unit.id]: { ...p.unitSetup?.[unit.id], unitId: unit.id, instances, updatedAt: now } };
  p.build.blueprint.units = p.build.blueprint.units.map((u) => (u.id === unit.id ? fresh : u));
  if (config) p.build.artifacts = p.build.artifacts.map((a) => (a.unitId === unit.id && a.filename.endsWith(config.name) ? { ...a, content: config.content, createdAt: now } : a));
}
/** 사람이 확인한 이름을 이름표에 적는다. 번호와 설정값은 그대로다. 빈 이름은 번호로 둔다 */
export function namePlaces(p: Pick<LocalProject, "build" | "unitSetup"> & P, unitId: string, names: Record<string, string>, now: string): void {
  const unit = p.build?.blueprint.units?.find((u) => u.id === unitId); if (!unit || unit.count < 2) throw new PlaceError("그 장치를 찾지 못했어요.");
  const list = instancesOf(unit), clean = (v: string) => v.replace(/[\r\n"\\]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 40);
  if (Object.keys(names).some((id) => !list.some((i) => i.id === id))) throw new PlaceError("그 번호를 찾지 못했어요.");
  const next = list.map((one, i) => { const name = one.id in names ? clean(names[one.id]) : onlyNumber(one.label, unit.name) ? "" : one.label; return { ...one, settings: { ...one.settings }, label: name || `${numberOf(unit, i)}번` }; });
  const seen = next.map((i) => flat(i.label)), twice = next.find((i, n) => seen.indexOf(flat(i.label)) !== n);
  if (twice) throw new PlaceError(`'${twice.label}'이 두 번 있어요. 한 곳에 하나만 골라요.`);
  writeInstances(p, unit, next, now);
}
