import type { LocalProject } from "./project-types";
import { findCard } from "./parts/catalog";
import { resolvePin } from "./parts/rules";
import { parseOhms } from "./parts/trouble-cards";

// Shared by the server tools and the dashboard (no Node imports).

// Basis of one assembly step: if the step or the circuit changes, its finer
// steps are shown as stale.
export function stepBasis(project: LocalProject, index: number): string {
  const step = project.assembly?.steps[index];
  const text = JSON.stringify({ step, parts: project.assembly?.parts, components: project.build?.blueprint.components, nets: project.build?.blueprint.nets });
  let hash = 0;
  for (let i = 0; i < text.length; i++) hash = (hash * 31 + text.charCodeAt(i)) | 0;
  return `${index}:${(hash >>> 0).toString(16)}`;
}

type SubstepLike = { action: string; caution: string; doneWhen: string; checkMethod: string; materials: string[]; targetRefs: string[]; targetPins: string[] };

/**
 * 세부 단계의 글에서 회로·배치와 다른 값을 찾는다. 저장을 막지 않고 알려 주기만 한다.
 * 숫자는 "선을 60mm로 잘라요"처럼 선 길이라고 말하거나 "4.7kΩ 저항"처럼 저항 부품이라고 말할 때만 본다.
 * 피복을 벗기는 길이, 나사 치수, 측정 범위 같은 보통 숫자는 건드리지 않는다.
 */
export function substepNotes(project: LocalProject, index: number, substeps: SubstepLike[]): string[] {
  const step = project.assembly?.steps[index];
  if (!step) return [];
  const refs = new Set([...step.place, ...step.wires.flatMap((w) => [w.from.split(".")[0], w.to.split(".")[0]])]);
  const pins = new Set(step.wires.flatMap((w) => [w.from, w.to]));
  const lengths = wireLengths(project, index);
  const ohms = (project.build?.blueprint.components ?? []).map((c) => parseOhms(c.valueOrModel)).filter((v): v is number => v != null);
  const notes: string[] = [];
  substeps.forEach((sub, i) => {
    const at = `세부 ${i + 1}`;
    for (const ref of sub.targetRefs) if (!refs.has(ref)) notes.push(`${at}: ${ref}는 이 단계의 부품이 아니에요.`);
    for (const pin of sub.targetPins) if (!pins.has(pin) && !step.place.some((ref) => pin.startsWith(`${ref}.`))) notes.push(`${at}: ${pin}은 이 단계의 연결에 없는 핀이에요.`);
    for (const text of [sub.action, sub.caution, sub.doneWhen, sub.checkMethod, ...sub.materials]) {
      for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(k|K|M)?\s*(Ω|옴|ohm)/gi)) {
        const before = text.slice(0, m.index), after = text.slice(m.index + m[0].length);
        const claimed = /^\s*(짜리|급)?\s*(탄소\s*피막\s*)?저항(?!\s*(범위|모드|측정|값?이\s*(나오|나와|재)))/.test(after) || (/(저항(을|를|은|는|값은|값이)?|\bR\d+\S{0,2})\s*\(?$/.test(before) && !/^\s*(범위|모드|이하|이상|미만|정도|사이|쯤|~|–|-)/.test(after));
        if (claimed && !ohms.includes(Number(m[1]) * (m[2] === "M" ? 1e6 : m[2] ? 1000 : 1))) notes.push(`${at}: ${m[0]} 저항은 회로에 없는 값이에요. 회로의 값과 견줘 보세요.`);
      }
      for (const m of text.matchAll(/(\d+(?:\.\d+)?)\s*(mm|cm)(?![a-z])/gi)) {
        const before = text.slice(Math.max(0, m.index - 24), m.index).split(/[.!?,·\n]/).pop() ?? "", after = text.slice(m.index + m[0].length).split(/[.!?,·\n\d]/)[0];
        const last = before.trim().split(/\s+/).pop() ?? "";
        const other = /[×xX*]$/.test(before.trim()) || /^\s*[×xX*]/.test(after) || /피복|굵기|지름|두께|간격|구멍|나사|볼트|높이|끝/.test(last) || /^\S{0,2}\s*(정도|쯤|만큼|만)?\s*(벗|드러|노출|남기|띄|떨어)/.test(after);
        const cutting = /(전선|점퍼선?|케이블|(^|\s)\S{0,4}선)(을|를|은|는|의)?(\s*길이(는|를|가|은)?)?\s*(약\s*)?$/.test(before) && (/길이/.test(before) || /^\s*(로|길이|짜리|만큼)?\s*(자르|잘라|자른|잘랐|준비|길이)/.test(after));
        const noun = /^\s*(짜리|길이의?)?\s*(\S{0,4}\s)?(전선|점퍼선|케이블|선)(을|를|이|가|은|는|$|\s)/.test(after);
        const mm = Number(m[1]) * (m[2].toLowerCase() === "cm" ? 10 : 1);
        if (!other && (cutting || noun) && !lengths.some((l) => Math.abs(l.suggestedMm - mm) <= Math.max(5, l.suggestedMm * 0.15))) notes.push(`${at}: 선 길이 ${m[0]}은 배치에서 계산한 길이${lengths.length ? `(${[...new Set(lengths.map((l) => `${l.suggestedMm}mm`))].join(", ")})` : ""}와 달라요. 자르기 전에 자리에 대고 재 보세요.`);
      }
    }
  });
  return [...new Set(notes)];
}

// Straight-line pin distance on the real layout plus slack, rounded up to 5 mm.
export function wireLengths(project: LocalProject, index: number): Array<{ from: string; to: string; directMm: number; suggestedMm: number }> {
  const guide = project.assembly;
  if (!guide?.steps[index]) return [];
  const point = (end: string): [number, number] | null => {
    const [ref, ...rest] = end.split(".");
    const pin = rest.join(".");
    const part = guide.parts.find((p) => p.ref === ref);
    if (!part) return null;
    const card = findCard(part.catalogId ?? project.build?.blueprint.components.find((c) => c.ref === ref)?.catalogId);
    const cp = card ? resolvePin(card, pin) : null;
    const local = cp && cp.xMm != null && cp.yMm != null ? [cp.xMm, cp.yMm] : part.pins?.find((p) => p.name === pin) ? [part.pins.find((p) => p.name === pin)!.x, part.pins.find((p) => p.name === pin)!.y] : null;
    return local ? [part.x + local[0], part.y + local[1]] : null;
  };
  return guide.steps[index].wires.flatMap((wire) => {
    const a = point(wire.from), b = point(wire.to);
    if (!a || !b) return [];
    const direct = Math.hypot(a[0] - b[0], a[1] - b[1]);
    return [{ from: wire.from, to: wire.to, directMm: Number(direct.toFixed(1)), suggestedMm: Math.ceil((direct + 20) / 5) * 5 }];
  });
}
