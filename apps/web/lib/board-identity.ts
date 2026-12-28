import { unitsOf } from "./units";
import type { LocalProject } from "./project-types";

// 꽂힌 보드가 지금 무엇인지. 같은 칩의 보드는 칩으로 가릴 수 없다: 포드 1번에 올린 뒤 그대로 꽂아 둔 채
// 정강이 포드의 '올리기'를 눌러, 정강이 코드가 포드 보드에 들어간 일이 있었다.
// 보드가 켜지며 찍는 줄(unit=·node=·장치 이름)을 읽어, 쓰기 전에 "지금 이 보드: 포드 1번"이라고 보인다.

export type BoardWho = { /** 알아낸 장치들. 줄만으로 하나로 가려지지 않을 수 있다 */ found: Array<{ unitId: string; instance?: string; label: string }>; line: string };
const plain = (name: string) => name.replace(/\s*\([^)]*\)/g, "").trim() || name;

/** 켜질 때의 줄로 이 설계의 어느 장치인지 찾는다. 알 수 없으면 null (모르는 것을 안다고 하지 않는다) */
export function boardWho(project: Pick<LocalProject, "build">, lines: string[]): BoardWho | null {
  const units = unitsOf(project.build?.blueprint);
  for (const line of lines) {
    const number = /\b(?:unit|node|unit_id|node_id|device)\s*[=:]\s*([\w-]+)/i.exec(line)?.[1] ?? null;
    const words = new Set(line.toLowerCase().split(/[^a-z0-9_]+/)), named = units.filter((u) => words.has(u.id.toLowerCase()) || number?.toLowerCase() === u.id.toLowerCase());
    if (!named.length && !number) continue;
    // 보드가 다른 장치에서 받은 값도 찍는다. 켜질 때의 줄(버전)이거나 unit=이 있는 줄만 본다
    if (!number && !/\b(?:fw|firmware|version|ver)\b\s*[=:]?\s*v?\d|\bv\d+\.\d/i.test(line)) continue;
    const found = (named.length ? named : units).flatMap((u): BoardWho["found"] => {
      if (u.count <= 1 || !u.instances.length) return named.includes(u) ? [{ unitId: u.id, label: plain(u.name) }] : [];
      const mine = number === null ? [] : u.instances.filter((i) => i.id === number || Object.entries(i.settings ?? {}).some(([k, v]) => /^(unit|node|device)?_?(id|index|no|num|number)?$/i.test(k) && v === number));
      const label = (l: string) => l.includes(plain(u.name)) ? l : `${plain(u.name)} ${l}`;
      return mine.length ? mine.map((i) => ({ unitId: u.id, instance: i.id, label: label(i.label) })) : named.includes(u) ? [{ unitId: u.id, label: plain(u.name) }] : [];
    });
    if (found.length) return { found, line };
  }
  return null;
}
/** 올리려는 한 대와 다른 보드인가. 다르면 화면에 보일 이름 */
export function otherBoard(who: BoardWho | null, want: { unitId?: string; instance?: string }): string | null {
  if (!who || !want.unitId || who.found.some((f) => f.unitId === want.unitId && (!f.instance || !want.instance || f.instance === want.instance))) return null;
  return who.found.slice(0, 2).map((f) => f.label).join(" 또는 ");
}
