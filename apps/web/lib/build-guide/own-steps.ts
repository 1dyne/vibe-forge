import { printPieces } from "../housing-body";
import type { LocalProject } from "../project-types";
import { plainUnit } from "../unit-places";
import { isWearable } from "../scope";
import { bodyOrderProblems, POWER_OFF, poweredWork, touches } from "./body-order";
import { baseId } from "./devices";
import { ORDER_NOTE, ownParts, ownSafety, ownStep, ownWires, supplyProblems, usbProblems, useOrderProblems } from "./steps";
import { withOverride } from "./stuck";
import type { GuideFinding, GuideState, GuideStep, OwnStep, StepAnchor, StepEdit } from "./types";
import { partKind } from "./wiring-words";

// 달그락이 만들기 가이드를 고친 것: 더하기 · 옮기기 · 빼기 · 그대로 두기.
//
// 고친 것은 단계가 아니라 '한 일'로 적어 둔다(GuideState.edits). 설계가 바뀌어 서버가 가이드를 새로 만들면 그 위에 차례대로 다시 얹는다.
// 거절하지 않는다. 얹은 결과를 순서·안전 검사에 돌리고, 걸리는 것은 사람 화면에 보인다(findings).
// 전원 넣기 전 확인처럼 안전에 닿는 단계를 빼면 뺀 대로 두되, 뺐다고 꼭 알린다. 고친 것이 없는 가이드에는 아무 일도 하지 않는다.
// 계산만 한다(Node 모듈 없음).

type P = LocalProject;
const textOf = (s: Pick<GuideStep, "action" | "lines">) => (s.lines?.length ? s.lines : [s.action]).join(" ");

/** 지금 목록의 이 자리를 앞뒤 단계의 id로 적는다 */
export function anchorAt(steps: GuideStep[], index: number, first: StepAnchor["first"], self?: string): StepAnchor {
  const near = (list: GuideStep[], n: number) => list.map((s) => s.id).filter((id) => id !== self).slice(0, n);
  return { first, after: near(steps.slice(0, index).reverse(), 12), before: near(steps.slice(index), 4) };
}
/** 적어 둔 자리가 지금 목록에서 몇 번째인가. 가까운 단계부터 찾고, 다 사라졌으면 써 보기 앞에 둔다 */
function placeOf(steps: GuideStep[], a: StepAnchor): number {
  const at = (id: string | undefined) => (id == null ? -1 : steps.findIndex((s) => s.id === id));
  for (let i = 0; i < Math.max(a.after.length, a.before.length); i++) for (const side of a.first === "after" ? (["after", "before"] as const) : (["before", "after"] as const)) {
    const hit = at(a[side][i]); if (hit >= 0) return side === "after" ? hit + 1 : hit;
  }
  const end = steps.findIndex((s) => s.kind === "tryout");
  return end < 0 ? steps.length : end;
}

/** 부품이나 선을 바꾼 단계: 옛 부품과 자리로 만든 그림(빵판 구멍·꽂는 자리·몸체 줄)은 맞지 않으므로 뺀다 */
function changed(project: P, s: GuideStep, change: Pick<OwnStep, "parts" | "wires">): GuideStep {
  const { bread: _b, plug: _p, views: _v, ...rest } = s;
  const connections = change.wires ? ownWires(project, change.wires) : s.connections, refs = change.parts ?? [...new Set([...s.parts.map((p) => p.ref), ...connections.flatMap((c) => [c.from.ref, c.to.ref])])];
  const more = ownSafety(project, refs, s.kind, `${s.title} ${textOf(s)}`).filter((x) => !s.safety.some((y) => y.domain === x.domain));
  return { ...rest, parts: ownParts(project, refs), connections, joints: s.kind === "solder" ? connections.length : s.joints, safety: [...s.safety, ...more] };
}

/** 고친 일 하나를 얹는다. 가리키는 단계가 없으면 그대로다 */
export function applyEdit(project: P, steps: GuideStep[], e: StepEdit): GuideStep[] {
  const at = steps.findIndex((s) => s.id === e.id), rest = at < 0 ? steps : [...steps.slice(0, at), ...steps.slice(at + 1)];
  const put = (s: GuideStep, a: StepAnchor) => { const i = placeOf(rest, a); return [...rest.slice(0, i), s, ...rest.slice(i)]; };
  if (e.op === "remove") return rest;
  if (e.op === "add") {
    // 걸음(책상·몸체·써 보기)과 장치는 바로 옆 단계의 것을 따른다: 목록의 묶음이 끊기지 않는다
    const s = ownStep(project, e.id, e.step), i = placeOf(rest, e.anchor), near = (e.anchor.first === "after" ? rest[i - 1] ?? rest[i] : rest[i] ?? rest[i - 1]);
    return [...rest.slice(0, i), { ...(!e.step.phase && BODY_KIND.has(s.kind) ? { phase: "body" as const } : near?.phase ? { phase: near.phase } : {}), ...(near?.unit ? { unit: near.unit } : {}), ...s }, ...rest.slice(i)];
  }
  if (e.op === "move") return at < 0 ? steps : put(steps[at], e.anchor);
  const kept: GuideStep = { ...(e.change ? changed(project, e.step, e.change) : e.step), keep: true };
  return at < 0 ? put(kept, e.anchor) : steps.map((s, i) => (i === at ? kept : s));
}

const isShort = (s: GuideStep) => /^(real:)?check:(short|polarity)/.test(s.id);
/** 안전에 닿는 확인: 합선·극성·납땜 자리·어댑터 전압처럼 재거나 짚어 보는 것, 전원을 처음 넣어 보는 것 */
const isGuard = (s: GuideStep) => /^(real:)?check:(short|polarity|joint|adapter|power-on)/.test(s.id) || (s.kind === "check" && (s.check?.how === "continuity" || s.check?.how === "voltage" || s.check?.how === "power_on"));
const CHECKING = /합선|삐|멀티미터|전압|극|닿|붙어|가까이|냄새|뜨거/;
const powers = (s: GuideStep) => s.check?.how === "power_on" || baseId(s.id).replace(/^real:/, "").startsWith("check:power-on") || (s.plug?.kind === "dc" && !s.plug.measure);

/** 단계 목록에서 바로 읽을 수 있는 문제. 서버가 만든 가이드에도 있던 것은 새로 생긴 것이 아니라 findingsOf가 뺀다 */
function problems(project: P, steps: GuideStep[]): GuideFinding[] {
  const out: GuideFinding[] = [], add = (code: string, level: GuideFinding["level"], stepId: string, say: (title: string) => string) => { if (!out.some((x) => x.code === code && x.stepId === stepId)) out.push({ code, level, stepId, message: say(steps.find((s) => s.id === stepId)?.title ?? "이 단계") }); };
  const hot = (id: string) => add("work_while_powered", "must", id, (t) => `'${t}'에서 전원이 들어온 채로 손을 대요. 먼저 전원을 빼요.`);
  for (const x of poweredWork(steps)) hot(x.stepId);
  // 전원을 넣는 첫 단계보다 뒤로 간 합선 확인
  const on = steps.findIndex(powers);
  if (on >= 0) steps.forEach((s, i) => { if (i > on && isShort(s) && !s.unit && s.check?.guards.every((g) => steps.findIndex((x) => x.id === g) < on)) add("check_after_power", "must", s.id, (t) => `'${t}'이 전원 넣기보다 뒤에 있어요. 먼저 확인하고 전원을 넣어요.`); });
  // 달그락이 쓴 단계가 전원을 넣은 뒤에 선을 잇는데 빼라는 말이 없다
  if (on >= 0) { let off = false; steps.forEach((s, i) => { if (i <= on) return; if (POWER_OFF.test(textOf(s))) off = true; else if (powers(s) || s.kind === "flash") off = false; if (s.keep && !off && touches(s) && s.kind !== "check") hot(s.id); }); }
  for (const s of steps) if (s.check?.guards.some((g) => steps.findIndex((x) => x.id === g) > steps.indexOf(s))) add("check_before_work", isGuard(s) ? "must" : "look", s.id, (t) => `'${t}' 확인이 그 일보다 먼저 나와요. 그 일을 한 뒤에 확인해요.`);
  for (const x of bodyOrderProblems(project, steps)) if (x.code !== "work_while_powered") add(x.code, "look", x.stepId, (t) => `'${t}': ${ORDER_NOTE[x.code]} 순서를 한 번 봐요.`);
  for (const x of usbProblems(project, steps)) add(x.problem, x.problem === "usb_backfeed" ? "must" : "look", x.id, (t) => (x.problem === "usb_backfeed" ? `'${t}'에서 컴퓨터 USB가 모터까지 움직이게 돼요. 모터 쪽 전원 선을 빼고 올려요.` : "코드를 올리려고 빼 둔 빨간 선을 다시 꽂는 말이 없어요."));
  for (const x of supplyProblems(project, steps)) add(x.problem, "must", x.id, (t) => `'${t}'에서 서로 다른 전원(${x.nets.join("·")})이 이어져요. 이대로 이으면 부품이 상해요.`);
  const say: Record<string, (t: string) => string> = { use_before_power: (t) => `'${t}'이 전원을 넣어 보기 전에 나와요.`, wear_before_body: (t) => `'${t}'이 몸체를 만들기 전에 나와요.`, duplicate_flash: () => "코드 올리는 단계가 두 번 나와요." };
  for (const x of useOrderProblems(steps, isWearable(project))) add(x.code, "look", x.stepId, say[x.code]);
  return out;
}

/** 회로에 없는 선. 서버가 만든 단계에는 없고, 달그락이 쓴 선에만 있을 수 있다 */
function strangeWires(project: P, steps: GuideStep[]): GuideFinding[] {
  const b = project.build?.blueprint; if (!b?.nets.length) return [];
  const known = new Set(b.components.map((c) => c.ref)), joined = (x: string, y: string) => b.nets.some((n) => n.members.includes(x) && n.members.includes(y));
  return steps.flatMap((s) => {
    if (s.origin !== "assembly" && !s.keep) return [];
    const bad = s.connections.filter((c) => c.from.ref !== c.to.ref && ![c.from.ref, c.to.ref].some((r) => known.has(r) && partKind(project, r) === "breadboard") && !joined(`${c.from.ref}.${c.from.pin}`, `${c.to.ref}.${c.to.pin}`));
    return bad.length ? [{ code: "wire_not_in_circuit", level: "must" as const, stepId: s.id, message: `'${s.title}'의 선(${bad.slice(0, 3).map((c) => `${c.from.partName} ${c.from.label} ↔ ${c.to.partName} ${c.to.label}`).join(", ")})은 회로에 없어요. 잘못 이으면 부품이 상할 수 있어요.` }] : [];
  });
}

/** 고친 가이드에서 사람이 알아야 할 것. base는 서버가 만든 그대로, steps는 고친 결과(다듬은 글은 아직 얹지 않은 것) */
export function findingsOf(project: P, base: GuideStep[], steps: GuideStep[], state: Pick<GuideState, "edits" | "overrides"> | undefined): GuideFinding[] {
  const edits = state?.edits ?? [], over = state?.overrides ?? {}, wires = strangeWires(project, steps);
  if (!edits.length && !Object.keys(over).length && !steps.some((s) => s.keep)) return wires;
  const shown = steps.map((s) => (over[s.id] ? withOverride(s, over[s.id]) : s)), out: GuideFinding[] = [];
  // 뺀 단계: 안전에 닿는 것은 꼭 알린다
  for (const e of edits) {
    const was = e.op === "remove" ? base.find((s) => s.id === e.id) : undefined; if (!was || shown.some((s) => s.id === was.id)) continue;
    const push = (code: string, level: GuideFinding["level"], message: string, line?: string) => out.push({ code, level, message, restore: was.id, title: was.title, ...(line ? { line } : {}) });
    if (isShort(was)) push("safety_step_removed", "must", `전원을 넣기 전에 하는 '${was.title}' 단계가 빠졌어요. 전원을 꽂기 전에 꼭 확인해요.`);
    else if (isGuard(was)) push("safety_step_removed", "must", `'${was.title}' 확인 단계가 빠졌어요.`);
    else if (POWER_OFF.test(textOf(was)) && (touches(was) || steps.some(touches))) push("unplug_removed", "must", `전원을 빼라는 말이 있던 '${was.title}' 단계가 빠졌어요. 손대기 전에 전원부터 빼요.`);
    else if (was.safety.length) push("safety_step_removed", "look", `안전 안내가 있던 '${was.title}' 단계가 빠졌어요. ${was.safety[0].line}`, was.safety[0].line);
  }
  // 글을 새로 쓰면서 사라진 '전원을 빼요'
  for (const s of shown) { const was = base.find((x) => x.id === s.id); if (was && POWER_OFF.test(textOf(was)) && !POWER_OFF.test(textOf(s))) out.push({ code: "unplug_dropped", level: "must", stepId: s.id, message: `'${s.title}'에서 전원을 빼라는 말이 빠졌어요. 손대기 전에 전원부터 빼요.` }); }
  // 안전 확인의 글을 새로 쓰면서 무엇을 확인하는지가 사라졌다
  for (const s of shown) { const was = base.find((x) => x.id === s.id); if (was && isGuard(was) && textOf(was) !== textOf(s) && CHECKING.test(textOf(was)) && !CHECKING.test(textOf(s))) out.push({ code: "safety_step_rewritten", level: "must", stepId: s.id, message: `'${was.title}'에서 무엇을 확인하는지가 빠졌어요. 대장에게 물어보고 해요.` }); }
  const known = new Set(problems(project, base).filter((f) => !base.find((s) => s.id === f.stepId)?.keep).map((f) => `${f.code}|${f.stepId}`));
  out.push(...wires, ...problems(project, shown).filter((f) => !known.has(`${f.code}|${f.stepId}`)));
  // 단계를 빼거나 바꿔서 아무도 잇지 않게 된 선
  if (edits.length) {
    const pins = new Set(shown.flatMap((s) => s.connections.flatMap((c) => [`${c.from.ref}.${c.from.pin}`, `${c.to.ref}.${c.to.pin}`]))), key = (p: { ref: string; pin: string }) => `${p.ref}.${p.pin}`;
    const lost = [...new Map(base.flatMap((s) => (s.kind === "check" ? [] : s.connections)).filter((c) => !pins.has(key(c.from)) || !pins.has(key(c.to))).map((c) => [`${key(c.from)}|${key(c.to)}`, c])).values()];
    if (lost.length) out.push({ code: "wire_missing", level: "look", for: "agent", message: `회로의 선 ${lost.length}개를 잇는 단계가 없어요: ${lost.slice(0, 3).map((c) => `${c.from.partName} ${c.from.label} ↔ ${c.to.partName} ${c.to.label}`).join(", ")}${lost.length > 3 ? " …" : ""}` });
  }
  return out.sort((a, b) => Number(b.level === "must") - Number(a.level === "must"));
}

/** 사람 화면의 알림. must는 그대로 모두 보이고, 나머지는 같은 말을 한 번만 한다 */
export type FoundView = { must: GuideFinding[]; /** 알아 둘 것 한 줄씩 */ look: string[]; /** 달그락이 뺀 단계: 되돌릴 수 있다 */ removed: Array<{ id: string; title: string }> };
/** left는 아직 안 한 단계. 그 가운데 같은 안전 안내가 있으면 여기서는 다시 말하지 않는다 */
export function personFindings(findings: GuideFinding[], left: Array<Pick<GuideStep, "safety">>): FoundView | null {
  const mine = findings.filter((f) => f.for !== "agent"), must = mine.filter((f) => f.level === "must"), rest = mine.filter((f) => f.level !== "must"), told = new Set(left.flatMap((s) => s.safety.map((x) => x.line)));
  const look = [...new Set(rest.flatMap((f) => (f.restore ? (f.line && !told.has(f.line) ? [f.line] : []) : [f.message])))], removed = rest.filter((f) => f.restore).map((f) => ({ id: f.restore!, title: f.title ?? /'([^']+)'/.exec(f.message)?.[1] ?? "뺀 단계" }));
  return must.length || look.length || removed.length ? { must, look, removed } : null;
}

const BODY_KIND = new Set(["housing", "close"]), inBody = (s: GuideStep) => BODY_KIND.has(s.kind) || s.phase === "body", TRY_ID = /^(check:(together|wireless|camera)|test:)/;
/**
 * 동작 확인은 몸체를 닫기 전에 한다. 달그락이 코드 올리기 뒤에 몸체 단계를 끼우면 서버의 확인 단계가 케이스를 닫은 뒤로 밀렸다.
 * 서버가 만든 확인만 앞으로 옮긴다. 달그락이 쓰거나 못 박은 단계(keep)는 적은 자리에 그대로 둔다.
 */
function testBeforeBody(steps: GuideStep[]): GuideStep[] {
  const out = [...steps];
  for (const s of steps) {
    if (s.keep || s.kind !== "check" || !s.needsCode || s.phase !== "bench" || !TRY_ID.test(baseId(s.id)) || s.unit?.id === "link") continue;
    const at = out.indexOf(s), same = (x: GuideStep) => x.unit?.id === s.unit?.id && x.unit?.instance === s.unit?.instance, flash = out.findIndex((x) => x.kind === "flash" && same(x));
    const to = out.findIndex((x, i) => i > flash && i < at && same(x) && inBody(x)); if (flash < 0 || to < 0) continue;
    out.splice(at, 1); out.splice(to, 0, s);
  }
  return out;
}
/** 뽑는 조각인데 그것을 쓰는 단계가 없다: 달그락만 본다 */
export function unusedPieces(project: P, steps: GuideStep[]): GuideFinding[] {
  const made = printPieces(project), names = made.length ? made.map((p) => ({ name: p.name, region: p.regionId })) : project.buildPlan?.fabrication?.needs3DPrint ? (project.productForm?.shape ?? []).filter((s) => s.name && !/유리|기성|투명/.test(s.name)).map((s) => ({ name: s.name!, region: "" })) : [];
  const body = steps.filter((s) => inBody(s) || s.shape), units = [...new Map(steps.filter((s) => s.unit && s.unit.id !== "link").map((s) => [s.unit!.id, s.unit!])).values()], flat = (t: string) => t.replace(/\s*\([^)]*\)/g, "").trim();
  const used = (n: { name: string; region: string }) => {
    if (body.some((s) => (n.region && s.regionId === n.region) || s.shape?.pieces.includes(n.name) || `${s.title} ${textOf(s)}`.includes(flat(n.name)))) return true;
    const owner = units.find((u) => n.name.includes(plainUnit(u.name)));
    return owner ? body.some((s) => s.unit?.id === owner.id) : body.length > 0;
  };
  const lost = [...new Set(names.filter((n) => !used(n)).map((n) => flat(n.name)))];
  return lost.length ? [{ code: "piece_unused", level: "look", for: "agent", message: `뽑는 조각인데 끼우는 단계가 없어요: ${lost.slice(0, 5).join(", ")}. edit_build_steps로 끼우는 단계를 더해요.` }] : [];
}

/** 서버가 만든 단계에 고친 것을 얹는다. 고친 것이 없으면 받은 목록 그대로 돌려준다 */
export function applyEdits(project: P, base: GuideStep[], state: Pick<GuideState, "edits" | "overrides"> | undefined): { steps: GuideStep[]; findings: GuideFinding[] } {
  let steps = base;
  // 선 하나 한 단계이던 때에 고친 것: 그 단계는 묶음 안에 들어갔다. 다시 얹으면 같은 선을 두 번 납땜하게 된다
  const absorbed = new Set(base.flatMap((s) => s.was ?? []).filter((id) => !base.some((s) => s.id === id)));
  for (const e of state?.edits ?? []) if (e.op === "add" || !absorbed.has(e.id)) steps = applyEdit(project, steps, e);
  // 더한 단계의 도구도 꺼내 놓을 것에 있다
  if (steps !== base) { steps = testBeforeBody(steps); const tools = steps.filter((s) => s.keep).flatMap((s) => s.tools); steps = steps.map((s) => (s.id === "prepare" && tools.some((t) => !s.tools.includes(t)) ? { ...s, tools: [...new Set([...s.tools, ...tools])] } : s)); }
  return { steps, findings: findingsOf(project, base, steps, state) };
}

// ── 고치기 ──────────────────────────────────────────────────────────────────

export type EditInput =
  | { op: "add"; key?: string; after?: string; before?: string; step: OwnStep }
  | { op: "move"; id: string; after?: string; before?: string }
  | { op: "remove"; id: string; why?: string }
  | { op: "rewrite"; id: string; step: Partial<OwnStep> }
  | { op: "keep"; id: string }
  | { op: "restore"; id: string };
export type EditReport = { state: GuideState; /** 한 일 한 줄씩 */ done: string[]; /** 하지 못한 것과 까닭 */ missed: string[]; added: Array<{ id: string; title: string }> };

/** 고친 일을 기록에 더한다. base는 서버가 만든 그대로의 단계. 한 가지가 안 되어도 나머지는 한다 */
export function editSteps(project: P, base: GuideStep[], state: GuideState, inputs: EditInput[], newId: () => string, now = new Date().toISOString()): EditReport {
  const next: GuideState = structuredClone(state), done: string[] = [], missed: string[] = [], added: EditReport["added"] = [];
  let edits = next.edits ?? [], steps = applyEdits(project, base, next).steps;
  const chain = new Map<string, string>(); let lastAdded: string | null = null;
  const find = (id: string) => steps.findIndex((s) => s.id === id), record = (e: StepEdit) => { edits.push(e); steps = applyEdit(project, steps, e); };
  /** 놓을 자리. 같은 '뒤에'로 이어서 더하면 앞서 더한 것 뒤에 선다 */
  const spot = (x: { after?: string; before?: string }, self: string): StepAnchor | string => {
    const list = steps.filter((s) => s.id !== self), idx = (id: string) => list.findIndex((s) => s.id === id);
    if (x.before) { const i = idx(x.before); return i < 0 ? `단계 ${x.before}가 없어요.` : anchorAt(list, i, "before", self); }
    if (x.after) { const i = idx(x.after); return i < 0 ? `단계 ${x.after}가 없어요.` : anchorAt(list, i + 1, "after", self); }
    const i = lastAdded ? idx(lastAdded) + 1 : (() => { const t = list.findIndex((s) => s.kind === "tryout"); return t < 0 ? list.length : t; })();
    return anchorAt(list, i, "after", self);
  };
  for (const x of inputs) {
    if (x.op === "add") {
      const id = `own:${x.key ?? newId()}`;
      if (find(id) >= 0 || edits.some((e) => e.id === id)) { missed.push(`${id}는 이미 있어요. 고치려면 rewrite를 써요.`); continue; }
      const anchor = spot(x.after && !x.before ? { after: chain.get(x.after) ?? x.after } : x, id);
      if (typeof anchor === "string") { missed.push(`'${x.step.title}' 더하기: ${anchor}`); continue; }
      record({ op: "add", id, at: now, anchor, step: x.step }); if (x.after) chain.set(x.after, id); lastAdded = id;
      added.push({ id, title: x.step.title }); done.push(`더함 [${id}] ${x.step.title}`);
      continue;
    }
    if (x.op === "restore") {
      const all = x.id === "all", had = edits.length + Object.keys(next.overrides ?? {}).length;
      edits = all ? [] : edits.filter((e) => e.id !== x.id || e.op === "add");
      if (next.overrides) { if (all) next.overrides = {}; else delete next.overrides[x.id]; }
      if (had === edits.length + Object.keys(next.overrides ?? {}).length) { missed.push(`${x.id}에는 되돌릴 것이 없어요.`); continue; }
      done.push(all ? "모두 서버가 만든 대로 되돌림" : `되돌림 [${x.id}]`);
      steps = applyEdits(project, base, { edits }).steps;
      continue;
    }
    const at = find(x.id);
    if (at < 0) { missed.push(`단계 ${x.id}가 가이드에 없어요. get_build_guide로 id를 확인해 주세요.`); continue; }
    const now1 = steps[at], own = edits.find((e): e is Extract<StepEdit, { op: "add" }> => e.op === "add" && e.id === x.id);
    if (x.op === "move") {
      const anchor = spot(x, x.id); if (typeof anchor === "string") { missed.push(`'${now1.title}' 옮기기: ${anchor}`); continue; }
      edits = edits.filter((e) => !(e.op === "move" && e.id === x.id));
      record({ op: "move", id: x.id, at: now, anchor }); done.push(`옮김 [${x.id}] ${now1.title}`);
    } else if (x.op === "remove") {
      if (steps.length <= 1) { missed.push("마지막 남은 단계는 뺄 수 없어요. 다른 단계를 먼저 더해 주세요."); continue; }
      edits = edits.filter((e) => e.id !== x.id); if (next.overrides) delete next.overrides[x.id];
      if (own) steps = steps.filter((s) => s.id !== x.id); else record({ op: "remove", id: x.id, at: now, title: now1.title, ...(x.why ? { why: x.why } : {}) });
      done.push(`뺌 [${x.id}] ${now1.title}`);
    } else if (x.op === "keep") {
      if (own) { missed.push(`${x.id}는 네가 쓴 단계라 이미 그대로 남아요.`); continue; }
      const o = next.overrides?.[x.id], snap = o ? withOverride(now1, o) : now1;
      const old = edits.find((e): e is Extract<StepEdit, { op: "keep" }> => e.op === "keep" && e.id === x.id);
      edits = edits.filter((e) => e !== old); if (next.overrides) delete next.overrides[x.id];
      record({ op: "keep", id: x.id, at: now, anchor: anchorAt(steps, at, "after", x.id), step: snap }); done.push(`그대로 두기 [${x.id}] ${snap.title}`);
    } else {
      const { parts, wires, ...text } = x.step;
      if (own) { own.step = { ...own.step, ...x.step, ...(x.step.action && !x.step.lines ? { lines: undefined } : {}) }; own.at = now; steps = steps.map((s) => (s.id === x.id ? { ...(s.phase ? { phase: s.phase } : {}), ...(s.unit ? { unit: s.unit } : {}), ...ownStep(project, x.id, own.step) } : s)); }
      else {
        // 부품이나 선을 바꾸면 이 단계는 달그락의 것이 된다
        if (parts || wires) {
          const old = edits.find((e): e is Extract<StepEdit, { op: "keep" }> => e.op === "keep" && e.id === x.id);
          edits = edits.filter((e) => e !== old);
          record({ op: "keep", id: x.id, at: now, anchor: anchorAt(steps, at, "after", x.id), step: old?.step ?? now1, change: { ...old?.change, ...(parts ? { parts } : {}), ...(wires ? { wires } : {}) } });
        }
        if (Object.keys(text).length) next.overrides = { ...next.overrides, [x.id]: { ...next.overrides?.[x.id], ...text, ...(text.action && !text.lines ? { lines: [] } : {}) } };
      }
      done.push(`고쳐 씀 [${x.id}] ${x.step.title ?? now1.title}`);
    }
  }
  if (edits.length) next.edits = edits; else delete next.edits;
  if (next.overrides && !Object.keys(next.overrides).length) delete next.overrides;
  next.updatedAt = now;
  return { state: next, done, missed, added };
}
