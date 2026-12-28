import { boardOf, type Board, type CardPrompt, type WorkCard } from "./board";
import { addKnown, knownOf } from "./known";
import { findCard } from "./parts/catalog";
import { builtInParts } from "./parts-reconcile";
import type { CircuitComponent, LocalProject } from "./project-types";
import { isComplete } from "./release";
import { batteryFacts } from "./safety";
import { unitsOf } from "./units";
import { withHardwareLead, workflowFor } from "./workflow";

// 전지를 쓰는 물건은 어떻게 끌지를 사람이 정한다.
//
// 전지를 보드에 바로 이으면 끌 방법이 없다: 전지가 이어져 있는 동안 계속 켜져 있다. 실제로 전원 스위치 이야기가 한 번도 나오지 않은 채
// 납땜까지 간 프로젝트가 있었다. 지침에 "물어보라"고 적는 것만으로는 빠뜨리므로 서버가 회로를 보고 판단한다:
//   전지가 있고 + 전지에서 보드로 가는 + 선에 스위치가 없고 + 사람이 정한 기록이 없으면 → 사람이 고를 카드 한 장.
// 카드는 한 번만 열리고, 답은 정한 것(known)에 남아 다시 묻지 않는다. 이미 조립하고 있는 프로젝트에도 열린다(같은 장치를 되풀이해 만들기 전에).

export const POWER_CARD = "power-switch";
export const POWER_TOPIC = "전원 스위치";
export type PowerChoice = "switch" | "connector" | "sleep";
/** 사람이 다르게 정했으면(대화로 정한 것) other */
export type PowerDecision = { choice: PowerChoice | "other"; text: string };

const SWITCH = /(슬라이드|토글|로커|전원|래칭|잠금|딥)\s*스위치|(slide|toggle|rocker|power|latching)[\s_-]*switch|\bSP[SD]T\b|\bSS-?12|\bKCD1/i;
const MOMENTARY = /택트|tact|리미트|limit|리드\s*스위치|reed|마이크로\s*스위치/i;
const NOT_CELL = /충전|charger|tp4056|mcp73831|승압|강압|boost|buck|레귤레이터|regulator|연료계|fuel\s*gauge|max17/i;
/** 제 스위치나 단추로 켜고 끄는 전원: 보조 배터리, 라즈베리 파이용 전지 보드 */
const POWER_BANK = /보조\s*배터리|power\s*bank|pisugar/i;
const ENABLE = /^(EN|ENABLE|SHDN|CE|KEY)$/i;
const nameOf = (c: CircuitComponent) => `${c.catalogId ?? ""} ${c.type} ${c.valueOrModel}`;

export const isPowerSwitch = (c: CircuitComponent): boolean => !MOMENTARY.test(c.valueOrModel) && SWITCH.test(`${c.catalogId ?? ""} ${c.valueOrModel}`);
const isBoard = (c: CircuitComponent) => findCard(c.catalogId)?.type === "board" || /^(board|controller|computer|sbc|mcu)$/i.test(c.type);
/** 전지 갈래에 물려 있기만 한 부품(시계 모듈 등)은 전지가 아니다 */
const isCell = (c: CircuitComponent) => /^(power|battery|cell)$/i.test(findCard(c.catalogId)?.type ?? c.type) || /전지|배터리|batter|li-?po|18650|21700/i.test(c.valueOrModel);
const passes = (c: CircuitComponent) => (findCard(c.catalogId)?.type ?? c.type).toLowerCase() === "power" || NOT_CELL.test(nameOf(c)) || /퓨즈|fuse|다이오드|diode|커넥터|connector|\bJST\b|단자대|terminal/i.test(nameOf(c));

export type BatteryLine = {
  /** 전지 부품. 회로에 전지가 아직 없고 전원 계산에만 있으면 null */
  cell: string | null;
  /** 이 전지에서 보드로 가는 + 선을 끊는 스위치 */
  switchRef: string | null;
  /** 켜지는 보드 */
  board: string | null;
  /** 전지와 스위치 사이에 충전 모듈이 있다: 꺼 두어도 충전된다 */
  chargesWhenOff: boolean;
  unitId: string | null;
};

/** 전지마다 보드로 가는 길에 스위치가 있는지 본다. 보드 안에 든 전지, 보조 배터리, 보드를 켜지 않는 전지(시계 전지)는 뺀다 */
export function batteryLines(project: LocalProject): BatteryLine[] {
  const facts = batteryFacts(project);
  if (!facts.present) return [];
  const blueprint = project.build?.blueprint, comps = blueprint?.components ?? [], nets = blueprint?.nets ?? [];
  const byRef = new Map(comps.map((c) => [c.ref, c])), builtIn = builtInParts(project), units = unitsOf(blueprint);
  const cells = comps.filter((c) => facts.refs.includes(c.ref) && !isBoard(c) && isCell(c) && !NOT_CELL.test(nameOf(c)) && !POWER_BANK.test(nameOf(c)));
  const anySwitch = comps.find(isPowerSwitch)?.ref ?? null;
  if (!cells.length) {
    const source = project.power?.source, text = `${source?.part ?? ""} ${comps.map((c) => c.valueOrModel).join(" ")}`;
    if (source?.kind !== "battery" || /내장|built[- ]?in/i.test(text) || POWER_BANK.test(text)) return [];
    return [{ cell: null, switchRef: anySwitch, board: comps.find(isBoard)?.ref ?? null, chargesWhenOff: false, unitId: null }];
  }
  const out: BatteryLine[] = [];
  for (const cell of cells) {
    if (builtIn.has(cell.ref)) continue;
    const seen = new Set<string>([cell.ref]), queue = [cell.ref];
    let board: string | null = null, stop: string | null = /스위치|switch/i.test(cell.valueOrModel) ? cell.ref : null, charger = false, switchAfterCharger = false, wired = false;
    while (queue.length) {
      const at = queue.shift()!;
      for (const net of nets.filter((n) => n.kind !== "ground" && n.members.some((m) => m.split(".")[0] === at))) for (const member of net.members) {
        const ref = member.split(".")[0], c = byRef.get(ref);
        if (seen.has(ref) || !c) continue;
        seen.add(ref); wired = true;
        // 끊는 스위치: 여기서 멈춘다. 켜기 핀(EN)에 물린 스위치도 그 모듈을 끄므로 스위치로 친다
        if (isPowerSwitch(c)) { stop ??= ref; switchAfterCharger ||= charger; continue; }
        const byEnable = nets.find((n) => n.members.some((m) => { const [r, ...pin] = m.split("."); return r === ref && ENABLE.test(pin.join(".")); }) && n.members.some((m) => { const s = byRef.get(m.split(".")[0]); return !!s && isPowerSwitch(s); }));
        if (byEnable) { stop ??= byEnable.members.map((m) => m.split(".")[0]).find((r) => isPowerSwitch(byRef.get(r)!)) ?? null; switchAfterCharger ||= charger; continue; }
        if (isBoard(c)) { board = ref; continue; }
        if (passes(c)) { charger ||= /충전|charger|tp4056|mcp73831/i.test(nameOf(c)); queue.push(ref); }
      }
    }
    // 아무 데도 닿지 않는데 선은 있다: 시계 모듈의 전지처럼 보드를 켜지 않는 전지다
    if (!board && !stop && wired) continue;
    // 보드에 바로 닿았으면 스위치가 있어도 돌아가는 길이 남아 있다
    const switchRef = board && stop && stop !== cell.ref ? null : stop ?? (wired ? null : anySwitch);
    out.push({ cell: cell.ref, switchRef, board: board ?? comps.find(isBoard)?.ref ?? null, chargesWhenOff: switchAfterCharger, unitId: units.find((u) => u.refs.includes(cell.ref) || (board && u.boardRef === board))?.id ?? null });
  }
  return out;
}

/** 사람이 전원 끄는 법을 정한 기록. 카드의 답이 먼저고, 대화에서 정해 적어 둔 것도 본다 */
export function powerDecision(project: LocalProject): PowerDecision | null {
  const answer = project.board?.cards.find((c) => c.id === POWER_CARD)?.answer;
  if (answer?.choice) return { choice: answer.choice as PowerChoice, text: LABEL[answer.choice as PowerChoice] ?? answer.choice };
  const said = [...knownOf(project)].reverse().find((e) => e.kind !== "assume" && /전원\s*스위치|스위치/.test(e.topic) && !/택트|리미트|버튼/.test(e.topic));
  if (!said) return null;
  const t = said.text;
  return { choice: /잠자|슬립|sleep/i.test(t) ? "sleep" : /커넥터|뽑|빼서|빼기/.test(t) ? "connector" : /없이|안\s?달|달지\s?않|필요\s?없|넣지\s?않/.test(t) ? "other" : /달|넣|스위치/.test(t) ? "switch" : "other", text: t };
}

const LABEL: Record<PowerChoice, string> = { switch: "스위치 달기", connector: "커넥터로 빼기", sleep: "스위치 없이 자동 잠자기" };

export type PowerState =
  | { state: "none" }                       // 전지가 없거나 끌 일이 없다
  | { state: "switched"; lines: BatteryLine[] }
  | { state: "ask"; lines: BatteryLine[] }  // 사람이 정해야 한다
  | { state: "decided"; decision: PowerDecision; lines: BatteryLine[] };
export function powerState(project: LocalProject): PowerState {
  const lines = batteryLines(project);
  if (!lines.length) return { state: "none" };
  if (lines.every((l) => l.switchRef)) return { state: "switched", lines };
  const decision = powerDecision(project);
  return decision ? { state: "decided", decision, lines } : { state: "ask", lines };
}
export const powerUndecided = (project: LocalProject): boolean => !isComplete(project) && powerState(project).state === "ask";

/** 같은 장치를 여러 대 만들 때: 전지가 든 장치와 그 대수 */
const repeats = (project: LocalProject, lines: BatteryLine[]) => unitsOf(project.build?.blueprint).filter((u) => u.count > 1 && lines.some((l) => l.unitId === u.id));

function powerPrompt(project: LocalProject, lines: BatteryLine[]): { ask: string; prompt: CardPrompt } {
  const many = repeats(project, lines), building = workflowFor(project).phase === "workshop";
  return {
    ask: `스위치가 없으면 전지를 이어 둔 동안 계속 켜져 있어요. 어떻게 끌지 골라 주세요.${many.length ? ` ${many.map((u) => `${u.name} ${u.count}대`).join(", ")}에 똑같이 해요.` : ""}`,
    prompt: { kind: "proposal", options: [
      { id: "switch", label: LABEL.switch, effect: `안 쓸 때 꺼 둬요. 스위치와 선, 케이스 구멍이 하나씩 늘어요.${building ? " 이미 이은 것은 전지의 빨간 선만 고쳐요." : ""}` },
      { id: "connector", label: LABEL.connector, effect: "부품이 거의 늘지 않아요. 쓸 때마다 케이스를 열거나 구멍으로 전지 커넥터를 꽂고 빼요." },
      { id: "sleep", label: LABEL.sleep, effect: "부품이 늘지 않아요. 꺼지지는 않아서 전지를 이어 두면 조금씩 닳아요." }
    ], recommend: { id: "switch", why: "안 쓰는 동안 전지가 닳지 않고, 문제가 생기면 바로 끌 수 있어요." } }
  };
}

/**
 * 저장할 때마다 부른다. 정해야 하는데 카드가 없으면 한 장 열고, 회로에 스위치가 들어와 물을 까닭이 없어졌으면 닫는다.
 * 사람이 답했으면 정한 것(known)에도 남긴다: 카드가 지워지거나 회로를 다시 내도 다시 묻지 않는다. 바꾼 것이 있으면 true.
 */
export function ensurePowerCard(p: LocalProject, now = new Date().toISOString()): boolean {
  const card = p.board?.cards.find((c) => c.id === POWER_CARD);
  if (card?.answer?.choice) {
    const text = LABEL[card.answer.choice as PowerChoice] ?? card.answer.choice;
    if (knownOf(p).some((e) => e.topic === POWER_TOPIC && e.text === text)) return false;
    p.known = addKnown(knownOf(p), { kind: "decided", topic: POWER_TOPIC, text, via: "card" }, `power-${Date.parse(now)}`, now);
    return true;
  }
  if (!p.build && !p.power && !card) return false;
  const seen = powerState(p);
  if (card) {
    if (card.turn !== "person" || seen.state === "ask") return false;
    p.board = replace(p.board!, { ...card, turn: "done", updatedAt: now, history: [...card.history, { at: now, by: "hw" as const, turn: "done" as const, note: seen.state === "none" ? "전지를 쓰지 않게 됐어요" : "전원 끄는 법이 정해졌어요" }].slice(-30) }, now);
    return true;
  }
  if (seen.state !== "ask" || isComplete(p)) return false;
  const team = withHardwareLead(workflowFor(p).activeAgents), { ask, prompt } = powerPrompt(p, seen.lines), board = boardOf(p);
  const made: WorkCard = { id: POWER_CARD, title: "전원 끄는 법", detail: "전지를 쓰는 동안 어떻게 켜고 끌지 정하고 설계에 넣는다", owner: team.includes("hw") ? "hw" : "chief", turn: "person", ask, prompt, dependsOn: [], order: -1, createdAt: now, updatedAt: now, history: [{ at: now, by: "hw", turn: "person", note: ask.slice(0, 300) }] };
  p.board = { ...board, cards: [...board.cards, made], updatedAt: now };
  return true;
}
const replace = (board: Board, card: WorkCard, now: string): Board => ({ ...board, cards: board.cards.map((c) => (c.id === card.id ? card : c)), updatedAt: now });

/** 이 전지가 한꺼번에 내야 하는 가장 큰 전류(mA). 모르면 null */
const peakMa = (project: LocalProject): number | null => project.power?.result?.peakCurrentMa || null;
/** 스위치의 정격과 이 장치가 가장 많이 쓸 때의 전류 한 줄 */
export function switchRating(project: LocalProject, ref: string | null): { line: string; over: boolean } {
  const comp = project.build?.blueprint.components.find((c) => c.ref === ref), limit = comp ? findCard(comp.catalogId)?.maxCurrentMa ?? null : 500, peak = peakMa(project);
  const amp = (ma: number) => (ma >= 1000 ? `${Math.round(ma / 100) / 10}A` : `${Math.round(ma)}mA`);
  const over = limit != null && peak != null && peak > limit;
  return { over, line: `${limit == null ? "스위치 정격은 판매 페이지에서 확인해요" : `스위치 정격 ${amp(limit)}`}${peak != null ? ` · 가장 많이 쓸 때 ${amp(peak)}` : ""}${over ? ", 더 큰 전류를 견디는 스위치로 바꿔요" : ""}` };
}

/** 고른 길에 맞게 설계에서 아직 바뀌지 않은 것. 담당 달그락에게 그대로 넘기고, get_project에도 보인다 */
export function powerTodo(project: LocalProject): string[] {
  const now = powerState(project);
  if (now.state !== "decided" && now.state !== "switched") return [];
  const opening = (re: RegExp, refs: string[] = []) => (project.productForm?.features ?? []).some((f) => re.test(f.name) || (!!f.linkedRef && refs.includes(f.linkedRef))) || (project.housing?.regions ?? []).some((r) => re.test(JSON.stringify(r)));
  const housed = !!project.productForm && !project.productForm.partsOnly;
  if (now.state === "decided" && now.decision.choice === "connector") return [
    "전지와 보드 사이를 꽂고 빼는 커넥터(JST처럼 거꾸로 안 꽂히는 것)로 잇고 부품 목록에 넣는다",
    ...(housed && !opening(/전지|배터리|커넥터/) ? ["하우징에 전지 커넥터로 손이 닿는 뚜껑이나 구멍을 낸다"] : []),
    "조립 순서: 커넥터를 뺄 때는 선이 아니라 커넥터를 잡는다고 적는다"
  ];
  if (now.state === "decided" && now.decision.choice === "sleep") return [
    "펌웨어: 쓰지 않으면 저절로 깊은 잠(deep sleep)에 들고, 무엇으로 깨우는지 정해 넣는다",
    "전원 계산: 잠든 동안의 전류로 며칠 가는지 set_power_budget에 넣고 사용자에게 알린다"
  ];
  if (now.state === "decided" && now.decision.choice !== "switch") return [];
  const bare = now.lines.filter((l) => !l.switchRef), used = now.lines.find((l) => l.switchRef);
  const charger = (project.build?.blueprint.components ?? []).some((c) => /충전 ?모듈|charger|tp4056/i.test(nameOf(c)));
  return [
    ...(bare.length ? [
      `부품과 회로: 전지마다 슬라이드 스위치를 하나 넣고, 전지에서 보드로 가는 +선 가운데에 둔다(${charger ? "충전 모듈의 OUT+와 보드 사이. 그러면 꺼 둔 채로도 충전된다" : "전지 +와 보드의 전지 + 자리 사이"}). −선은 그대로 잇는다. 장치 묶음(units.refs)에도 넣는다`,
      "조립 순서: 전지를 빼 둔 채로 하고, 전지의 두 선을 한꺼번에 자르지 않는다. +선 한 가닥만 잘라 바로 감싼다고 적는다"
    ] : []),
    ...(switchRating(project, used?.switchRef ?? null).over ? [switchRating(project, used?.switchRef ?? null).line] : []),
    ...(housed && !opening(/스위치|switch/i, now.lines.flatMap((l) => l.switchRef ?? [])) ? ["하우징에 스위치 손잡이가 나오는 구멍을 내고(features의 linkedRef로 스위치와 잇기) 안쪽에 고정할 자리를 둔다"] : [])
  ];
}

/** 전원 카드를 담당에게 넘길 때 붙이는 말 */
export function powerOrder(project: LocalProject): string {
  const todo = powerTodo(project), many = repeats(project, batteryLines(project));
  if (!todo.length) return "";
  return `\n설계에서 아직 바뀌지 않은 것:\n${todo.map((t) => `- ${t}`).join("\n")}${workflowFor(project).phase === "workshop" ? "\n이미 만들고 있는 설계예요. 바꿀 것을 propose_design_change 하나로 묶어 내고, 이미 납땜한 장치에서 다시 할 일을 가장 적게 잡으세요." : ""}${many.length ? `\n${many.map((u) => `${u.name} ${u.count}대`).join(", ")} 모두에 똑같이 넣으세요.` : ""}`;
}
/** get_project에 싣는 줄인 모양. 전지가 없으면 싣지 않는다 */
export function powerBrief(project: LocalProject) {
  const now = powerState(project);
  if (now.state === "none") return null;
  return { state: now.state, ...(now.state === "decided" ? { choice: now.decision.text } : {}), cells: now.lines.map((l) => ({ cell: l.cell, switch: l.switchRef })), todo: powerTodo(project), ...(now.state === "ask" ? { note: "사람이 「전원 끄는 법」 카드에서 고를 차례예요. 정하기 전에는 회로를 확정하지 말고, 대화에서 따로 다시 묻지 마세요. 사람이 말로 정하면 record_known(decided, 주제 '전원 스위치')으로 적으세요." } : {}) };
}

/** 다음 할 일에 붙이는 한 줄: 사람이 정할 차례인지, 정한 것을 설계에 아직 넣지 않았는지 */
export function powerNext(project: LocalProject): string {
  if (isComplete(project)) return "";
  const now = powerState(project);
  if (now.state === "ask") return "전지를 어떻게 끌지 사람이 고를 「전원 끄는 법」 카드를 열어 두었어요(스위치 · 커넥터 · 자동 잠자기). 답에 '화면에서 골라 주세요'라고 한 줄만 알려 주세요.";
  const todo = now.state === "decided" && now.decision.choice === "switch" ? powerTodo(project) : [];
  return todo.length ? `사람이 전원 스위치를 달기로 했어요. 아직 설계에 없어요: ${todo.join(" / ")}` : "";
}
/** 만들기 가이드의 지문에 넣는 값. 전지가 없으면 자리가 없다(다른 프로젝트의 가이드는 다시 만들지 않는다) */
export function powerBasis(project: LocalProject): unknown {
  const now = powerState(project);
  return now.state === "none" ? undefined : [now.state, now.state === "decided" ? now.decision.choice : null, project.power?.result?.peakCurrentMa ?? null];
}
