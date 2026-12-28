import type { LocalProject, PowerBudget, PowerLoad, PowerRailCheck } from "./project-types";
import { findCard } from "./parts/catalog";
import { resolvePin } from "./parts/rules";

// 전원·배터리 수명 (명세서 2차 v0.1 §7). Claude가 보낸 result는 쓰지 않고 서버가 다시 계산한다.
export type PowerInput = Omit<PowerBudget, "result" | "updatedAt">;

const POWER_SOURCES: Record<string, string> = { usb: "USB", battery: "전지", adapter: "어댑터" };
/** 전원의 종류. 아는 이름이면 그 이름으로 맞추고, 모르는 것(태양광 판, 슈퍼캡)은 적힌 그대로 둔다 */
export const powerKind = (raw: string): string => { const k = raw.trim(), id = k.toLowerCase(); return POWER_SOURCES[id] ? id : /^(전지|배터리|건전지|리튬\s*(전지|배터리)|li-?(po|ion))$/i.test(k) ? "battery" : /^(어댑터|dc\s*어댑터)$/i.test(k) ? "adapter" : k; };
export const powerKindLabel = (kind: string): string => POWER_SOURCES[kind] ?? kind;
export const knownPowerKind = (kind: string): boolean => !!POWER_SOURCES[kind];

export function checkPower(input: PowerInput, project: LocalProject): string[] {
  const problems: string[] = [];
  const total = input.modes.reduce((a, m) => a + m.dutyPct, 0);
  if (Math.abs(total - 100) > 1) problems.push(`모드 비율(dutyPct) 합이 ${total}%예요. 100%가 되게 나눠 주세요.`);
  if (input.source.kind === "battery" && input.source.capacityMah === undefined) problems.push("배터리 전원이면 capacityMah를 넣으세요(모르면 null).");
  const refs = new Set((project.build?.blueprint.components ?? []).map((c) => c.ref));
  if (refs.size) for (const m of input.modes) for (const l of m.loads) if (!refs.has(l.ref)) problems.push(`${m.name}의 부하 ${l.ref}가 회로 부품에 없어요`);
  const seen = new Map<string, string>();
  for (const rail of input.rails ?? []) for (const ref of rail.refs) {
    if (refs.size && !refs.has(ref)) problems.push(`전원 갈래 '${rail.name}'의 ${ref}가 회로 부품에 없어요`);
    if (seen.has(ref)) problems.push(`${ref}가 전원 갈래 '${seen.get(ref)}'와 '${rail.name}' 두 곳에 들어 있어요. 한 갈래에만 넣어 주세요.`);
    seen.set(ref, rail.name);
  }
  for (const rail of input.rails ?? []) if (rail.fromRef && refs.size && !refs.has(rail.fromRef)) problems.push(`전원 갈래 '${rail.name}'를 만드는 부품(fromRef) ${rail.fromRef}가 회로 부품에 없어요`);
  return problems;
}

/** 부하 하나가 전원(전지) 쪽에서 끌어가는 전류. 갈래가 없으면 예전처럼 전체에 효율만 나눈다. 갈래가 있으면 그 갈래 전압으로 환산한다(5V 1A는 7.4V 전지에서 약 0.68A ÷ 효율) */
function sourceSideMa(load: PowerLoad, input: PowerInput, eff: number): number {
  const rail = (input.rails ?? []).find((r) => r.refs.includes(load.ref));
  if (!rail || !(input.source.voltage > 0)) return load.currentMa / eff;
  const direct = Math.abs(rail.voltage - input.source.voltage) < 0.05;
  return direct ? load.currentMa : (load.currentMa * rail.voltage) / input.source.voltage / eff;
}

/**
 * 갈래마다 전류 한도: 그 갈래의 전압을 만드는 부품(레귤레이터·강압 모듈·보드)의 카드에 적힌 최대 전류와,
 * 그 갈래에 물린 부품 전류 합(가장 많이 쓰는 모드)을 견준다. 카드에 값이 없으면 통과가 아니라 '확인하지 못함'이다.
 */
export function railChecks(input: PowerInput, project: LocalProject): PowerRailCheck[] {
  const comps = project.build?.blueprint.components ?? [];
  return (input.rails ?? []).map((rail): PowerRailCheck => {
    const peakMa = Math.round(Math.max(0, ...input.modes.map((m) => m.loads.filter((l) => rail.refs.includes(l.ref)).reduce((a, l) => a + l.currentMa, 0))) * 100) / 100;
    const base = { name: rail.name, voltage: rail.voltage, peakMa };
    const direct = Math.abs(rail.voltage - input.source.voltage) < 0.05;
    // 갈래를 만드는 부품: fromRef가 먼저, 없으면 from 글에 적힌 부품 ref
    const maker = comps.find((c) => c.ref === rail.fromRef) ?? (rail.fromRef ? undefined : comps.find((c) => new RegExp(`(^|[^A-Za-z0-9])${c.ref.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}([^A-Za-z0-9]|$)`).test(rail.from)));
    const card = maker ? findCard(maker.catalogId) : undefined;
    let limitMa: number | null = null, limitFrom: string | null = null;
    if (maker && card?.type === "power" && card.maxCurrentMa != null) { limitMa = card.maxCurrentMa; limitFrom = `${maker.ref} ${card.model} 카드의 최대 전류`; }
    else if (maker && card?.type === "board") {
      const v = Math.abs(rail.voltage - 3.3) < 0.2 ? card.board?.rail3v3MaxMa : Math.abs(rail.voltage - 5) < 0.3 ? card.board?.rail5vMaxMa : null;
      if (v != null) { limitMa = v; limitFrom = `${maker.ref} ${card.model} 카드의 ${rail.voltage}V 핀 한도`; }
    } else if (!maker && direct && input.source.maxCurrentMa != null) { limitMa = input.source.maxCurrentMa; limitFrom = "전원이 줄 수 있는 최대 전류(source.maxCurrentMa)"; }
    if (limitMa == null) {
      const why = maker ? (card ? `${maker.ref}(${card.model}) 카드에 최대 전류 값이 없어요. 그 모듈의 판매 페이지나 데이터시트에서 '최대 출력 전류'를 확인해 주세요.` : `${maker.ref}는 부품 카드가 없어서 최대 전류를 몰라요. 그 모듈의 판매 페이지나 데이터시트에서 '최대 출력 전류'를 확인해 주세요.`)
        : direct ? "전원에서 바로 쓰는 갈래인데 전원이 줄 수 있는 최대 전류(source.maxCurrentMa)를 몰라요. 전지·어댑터에 적힌 값을 알려 주세요." : "이 갈래의 전압을 만드는 부품이 회로의 어느 부품인지(rails의 fromRef) 적혀 있지 않아요.";
      return { ...base, limitMa: null, limitFrom: null, verdict: "unchecked", text: `'${rail.name}' ${rail.voltage}V 갈래: 가장 많이 쓸 때 ${peakMa}mA. 전류 한도는 확인하지 못했어요(통과가 아니에요). ${why}` };
    }
    const over = peakMa > limitMa;
    return { ...base, limitMa, limitFrom, verdict: over ? "over" : "ok", text: over
      ? `'${rail.name}' ${rail.voltage}V 갈래: 가장 많이 쓸 때 ${peakMa}mA로 한도 ${limitMa}mA(${limitFrom})를 넘어요. 더 큰 전류를 내는 모듈로 바꾸거나 부품을 다른 갈래로 옮겨 주세요.`
      : `'${rail.name}' ${rail.voltage}V 갈래: 가장 많이 쓸 때 ${peakMa}mA, 한도 ${limitMa}mA(${limitFrom}) 안이에요.` };
  });
}

/**
 * 보드의 3.3V·5V 핀마다, 회로에서 그 핀에 이어진 부품이 가장 많이 쓸 때의 전류와 카드의 핀 한도.
 * 전원 갈래(rails)에 든 부품은 그 갈래의 한도와 견주므로(railChecks) 여기서는 세지 않는다. 한도 값이 카드에 없는 핀은 빠진다.
 */
export function boardPinLoads(input: PowerInput, project: LocalProject): Array<{ boardRef: string; model: string; label: "3.3V" | "5V"; refs: string[]; peakMa: number; limitMa: number }> {
  const comps = project.build?.blueprint.components ?? [];
  const nets = project.build?.blueprint.nets ?? [];
  const railed = new Set((input.rails ?? []).flatMap((r) => r.refs));
  const out: ReturnType<typeof boardPinLoads> = [];
  for (const board of comps) {
    const card = findCard(board.catalogId);
    if (card?.type !== "board" || !card.board) continue;
    for (const [role, label, limit] of [["power_3v3", "3.3V", card.board.rail3v3MaxMa], ["power_5v", "5V", card.board.rail5vMaxMa]] as const) {
      if (limit == null) continue;
      const refs = new Set<string>();
      for (const net of nets) {
        if (net.kind !== "power") continue;
        const onPin = net.members.some((m) => { const [ref, ...rest] = m.split("."); return ref === board.ref && !!resolvePin(card, rest.join("."))?.roles.includes(role); });
        if (onPin) for (const m of net.members) { const ref = m.split(".")[0]; if (ref !== board.ref && !railed.has(ref)) refs.add(ref); }
      }
      if (!refs.size) continue;
      const peakMa = Math.round(Math.max(0, ...input.modes.map((m) => m.loads.filter((l) => refs.has(l.ref)).reduce((a, l) => a + l.currentMa, 0))) * 100) / 100;
      out.push({ boardRef: board.ref, model: card.model, label, refs: [...refs], peakMa, limitMa: limit });
    }
  }
  return out;
}

export function computePower(input: PowerInput, project: LocalProject): PowerBudget {
  const eff = Math.min(1, Math.max(0.3, input.regulatorEfficiency || 0.85));
  const derate = Math.min(1, Math.max(0.3, input.derating || 0.8));
  const sums = input.modes.map((m) => m.loads.reduce((a, l) => a + l.currentMa, 0));
  const avg = Math.round(input.modes.reduce((a, m) => a + (m.dutyPct / 100) * m.loads.reduce((b, l) => b + sourceSideMa(l, input, eff), 0), 0) * 100) / 100;
  const peak = Math.round(Math.max(0, ...sums) * 100) / 100;
  const cap = input.source.kind === "battery" ? input.source.capacityMah ?? null : null;
  const hours = cap && avg > 0 ? Math.round(((cap * derate) / avg) * 10) / 10 : null;
  const estimated = input.modes.some((m) => m.loads.some((l) => l.basis === "assumed"));
  const warnings: string[] = [];
  const comps = project.build?.blueprint.components ?? [];
  // 보드 전원 핀의 한도는 그 핀에 실제로 물린 부품의 전류와만 견준다. 전체 최대 전류를 첫 보드의 핀 한도와 견주면,
  // 따로 둔 5V 어댑터에 물린 LED 스트립 때문에 "보드 3.3V 한도를 넘어요"라는 틀린 경고가 나온다.
  for (const pin of boardPinLoads(input, project)) {
    if (pin.peakMa > pin.limitMa) warnings.push(`${pin.boardRef}(${pin.model})의 ${pin.label} 핀에 물린 부품(${pin.refs.join(", ")})이 가장 많이 쓸 때 ${pin.peakMa}mA로 그 핀 한도 ${pin.limitMa}mA를 넘어요. 이 부품들은 별도 전원으로 옮겨 주세요.`);
  }
  if (input.rails?.length) {
    const railed = new Set(input.rails.flatMap((r) => r.refs));
    const loose = [...new Set(input.modes.flatMap((m) => m.loads.map((l) => l.ref)).filter((ref) => !railed.has(ref)))];
    if (loose.length) warnings.push(`${loose.join(", ")}이(가) 어느 전원 갈래에도 없어요. 전원 전압(${input.source.voltage}V)에서 쓰는 것으로 계산했어요. 갈래를 적어 주세요.`);
    warnings.push(`전원이 ${input.rails.length}갈래예요(${input.rails.map((r) => `${r.name} ${r.voltage}V`).join(", ")}). 평균 전류는 전지 쪽으로 환산한 값이에요. 갈래마다 전류 한도는 아래에 따로 적었어요.`);
  }
  const rails = railChecks(input, project);
  for (const r of rails) if (r.verdict !== "ok") warnings.push(r.text);
  if (input.source.kind === "battery" && (input.source.cells ?? 1) >= 2) warnings.push(`${input.source.cells}셀 전지 팩이에요. 보호회로가 든 팩을 쓰고, 그 팩에 맞는 전용 충전기로만 충전해요. 셀 하나용 충전 모듈로는 충전하지 않아요.`);
  if (!knownPowerKind(input.source.kind)) warnings.push(`전원 '${input.source.kind}'은(는) 달그락이 모르는 종류라 얼마나 오래 쓰는지와 안전은 검사하지 않았어요. 전류만 더했어요.`);
  if (input.source.kind === "battery" && input.source.capacityMah == null) warnings.push("전지 용량을 몰라 몇 시간 가는지 계산하지 못했어요. 전지에 적힌 mAh를 알려 주시면 계산해요.");
  for (const c of comps) { const card = findCard(c.catalogId); if (card?.isMotor) warnings.push(`${c.ref}(${card.model})는 모터라 순간 전류가 커요. 보드 핀 대신 별도 전원을 권해요.`); }
  return { ...input, regulatorEfficiency: eff, derating: derate, result: { avgCurrentMa: avg, peakCurrentMa: peak, hours, estimated, railWarnings: [...new Set(warnings)], ...(rails.length ? { rails } : {}) }, updatedAt: new Date().toISOString() };
}

/** 부품 카드에 있는 전류로 부하 후보를 만든다 (Claude가 참고) */
export function suggestedLoads(project: LocalProject): PowerLoad[] {
  return (project.build?.blueprint.components ?? []).flatMap((c): PowerLoad[] => {
    const card = findCard(c.catalogId);
    if (card?.typicalCurrentMa != null) return [{ ref: c.ref, currentMa: card.typicalCurrentMa, basis: "card_typical" as const }];
    if (card?.maxCurrentMa != null && card.type !== "power") return [{ ref: c.ref, currentMa: card.maxCurrentMa, basis: "card_max" as const }];
    return [];
  });
}
