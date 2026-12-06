import type { LocalProject, PowerBudget, PowerLoad } from "./project-types";
import { findCard } from "./parts/catalog";

// 전원·배터리 수명 (명세서 2차 v0.1 §7). Claude가 보낸 result는 쓰지 않고 서버가 다시 계산한다.
export type PowerInput = Omit<PowerBudget, "result" | "updatedAt">;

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
  return problems;
}

/** 부하 하나가 전원(전지) 쪽에서 끌어가는 전류. 갈래가 없으면 예전처럼 전체에 효율만 나눈다. 갈래가 있으면 그 갈래 전압으로 환산한다(5V 1A는 7.4V 전지에서 약 0.68A ÷ 효율) */
function sourceSideMa(load: PowerLoad, input: PowerInput, eff: number): number {
  const rail = (input.rails ?? []).find((r) => r.refs.includes(load.ref));
  if (!rail || !(input.source.voltage > 0)) return load.currentMa / eff;
  const direct = Math.abs(rail.voltage - input.source.voltage) < 0.05;
  return direct ? load.currentMa : (load.currentMa * rail.voltage) / input.source.voltage / eff;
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
  const board = comps.map((c) => findCard(c.catalogId)).find((c) => c?.type === "board");
  if (board?.board?.rail5vMaxMa && peak > board.board.rail5vMaxMa) warnings.push(`가장 많이 쓸 때 ${peak}mA로 ${board.model} 5V 핀 한계(${board.board.rail5vMaxMa}mA)를 넘어요. 별도 전원을 쓰세요.`);
  if (board?.board?.rail3v3MaxMa && peak > board.board.rail3v3MaxMa) warnings.push(`가장 많이 쓸 때 ${peak}mA로 ${board.model} 3.3V 레일(${board.board.rail3v3MaxMa}mA)보다 커요. 3.3V에 물린 부품 전류를 확인하세요.`);
  if (input.rails?.length) {
    const railed = new Set(input.rails.flatMap((r) => r.refs));
    const loose = [...new Set(input.modes.flatMap((m) => m.loads.map((l) => l.ref)).filter((ref) => !railed.has(ref)))];
    if (loose.length) warnings.push(`${loose.join(", ")}이(가) 어느 전원 갈래에도 없어요. 전원 전압(${input.source.voltage}V)에서 쓰는 것으로 계산했어요. 갈래를 적어 주세요.`);
    warnings.push(`전원이 ${input.rails.length}갈래예요(${input.rails.map((r) => `${r.name} ${r.voltage}V`).join(", ")}). 평균 전류는 전지 쪽으로 환산한 값이고, 갈래마다 그 전압을 만드는 모듈이 낼 수 있는 전류는 따로 확인해야 해요.`);
  }
  if (input.source.kind === "battery" && (input.source.cells ?? 1) >= 2) warnings.push(`${input.source.cells}셀 전지 팩이에요. 보호회로가 든 팩을 쓰고, 그 팩에 맞는 전용 충전기로만 충전해요. 셀 하나용 충전 모듈로는 충전하지 않아요.`);
  if (input.source.kind === "battery" && input.source.capacityMah == null) warnings.push("전지 용량을 몰라 몇 시간 가는지 계산하지 못했어요. 전지에 적힌 mAh를 알려 주시면 계산해요.");
  for (const c of comps) { const card = findCard(c.catalogId); if (card?.isMotor) warnings.push(`${c.ref}(${card.model})는 모터라 순간 전류가 커요. 보드 핀 대신 별도 전원을 권해요.`); }
  return { ...input, regulatorEfficiency: eff, derating: derate, result: { avgCurrentMa: avg, peakCurrentMa: peak, hours, estimated, railWarnings: [...new Set(warnings)] }, updatedAt: new Date().toISOString() };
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
