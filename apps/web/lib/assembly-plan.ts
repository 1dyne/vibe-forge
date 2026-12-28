import { cutWork } from "./housing-fit";
import { knownJoin } from "./housing-words";
import { findCard } from "./parts/catalog";
import { resolvePin } from "./parts/rules";
import type { AssemblyGuide, BuildBlueprint, HousingPlan, JoinMethod, LocalProject } from "./project-types";
import { unitOrderProblems } from "./units";

// 조립을 글이 아니라 구조로 받는다.
//
// 지금까지 조립 단계는 "action" 문장 하나였고, 서버는 전선이 회로에 있는 연결인지만 봤다.
// 그래서 고정 방법("끼움"이라고 썼는데 실제는 양면테이프), 순서(닫은 뒤에 납땜), 도구(준비물에 없는
// 드라이버)가 틀려도 사람이 실물로 해 보기 전까지 아무도 몰랐다.
//
// 단계마다 동작(actions)을 따로 받는다: 무엇을(target), 어디에(onto), 어떤 방법으로(method),
// 어떤 도구와 소모품으로. 그리고 먼저 끝나 있어야 하는 단계(requires). 서버는 이것을 하우징 계획과
// 사람의 준비물에 대조한다. 문장(action, easy)은 그대로 사람에게 보여 주되, 판단은 구조로 한다.
//
// 검사는 저장을 막지 않는다. 가이드는 그대로 저장하고, 찾은 것(findings)을 AI와 사람 모두에게 보여 준다.
// 동작의 종류·방법은 정해 둔 것 밖의 말도 받는다. 모르는 말에는 그 말에 딸린 검사만 하지 않는다.
// actions는 선택이다(예전 가이드가 깨지지 않게). 없으면 검사를 건너뛰고 그렇다고 알린다.
// 이 파일은 계산만 한다(Node 모듈 없음).

export type AssemblyActionKind =
  | "dry_fit"   // 붙이거나 조이기 전에 자리에 대 보기
  | "cut"       // 가공: 기성품·판에 구멍 뚫기, 자르기 (부품을 넣기 전에)
  | "place"     // 놓기·꽂기 (되돌릴 수 있음)
  | "join"      // 고정하기: 나사, 테이프, 접착, 끼움…
  | "wire"      // 선 잇기 (점퍼선, 커넥터)
  | "solder"    // 납땜
  | "close"     // 덮기·닫기 (이 뒤에는 안쪽에 손이 닿지 않는다)
  | "flash"     // 펌웨어 올리기
  | "measure"   // 재기·확인하기
  | (string & {}); // 그 밖의 동작 (구부리기, 감기, 바르기 …)

export type AssemblyMethod = JoinMethod | "header" | "breadboard" | "connector" | "solder" | "rest" | (string & {});
export type AssemblyAction = {
  kind: AssemblyActionKind;
  /** 다루는 것: 조립 가이드의 부품 ref 또는 하우징 부위 id */
  target: string;
  /** 어디에: 부품 ref, 하우징 부위 id, 또는 "base" */
  onto?: string;
  method?: AssemblyMethod;
  /** 이 동작에 쓰는 도구 (예: 십자드라이버, 인두) */
  tools: string[];
  /** 이 동작에 쓰는 소모품 (예: M3×8 나사 2개, 양면테이프) */
  consumables: string[];
};

export type PlanSeverity = "info" | "warning" | "blocked";
export type PlanFinding = { ruleId: string; severity: PlanSeverity; step: number | null; affected: string[]; message: string; evidence: string };
export type PlanCheck = { findings: PlanFinding[]; skipped: string[]; materials: { tools: string[]; consumables: string[] } };

/** 한 번 하면 되돌리기 어려운 고정 방법. 먼저 대 보는 동작이 있어야 한다 */
const IRREVERSIBLE: ReadonlySet<string> = new Set(["tape", "glue", "heat_insert", "solder"]);
const METHOD_LABEL: Record<string, string> = { screw: "나사", heat_insert: "열 인서트", snap: "똑딱 끼움", magnet: "자석", tape: "양면테이프", glue: "접착제", slot: "끼움(슬롯)", sew: "바느질", velcro: "벨크로", header: "헤더에 꽂기", breadboard: "브레드보드에 꽂기", connector: "커넥터", solder: "납땜", rest: "올려놓기" };
const label = (m: string | undefined) => (m ? METHOD_LABEL[m] ?? m : "방법 없음");

/** 도구 이름을 느슨하게 맞춘다 ("십자 드라이버" = "십자드라이버", "인두 (온도 조절형)" ⊇ "인두") */
// 체크리스트의 도구 선택지는 묶음 이름이다("납땜 도구"). 인두·실납은 그 묶음에 든 것으로 본다
const norm = (s: string) => { const n = s.replace(/\s+/g, "").replace(/\(.*?\)/g, "").toLowerCase(); return /인두|실납|납땜|solder/.test(n) ? "납땜도구" : n; };
const hasTool = (owned: string[], tool: string) => { const t = norm(tool); return owned.some((o) => { const n = norm(o); return n === t || n.includes(t) || t.includes(n); }); };

type Step = { title: string; prepared?: boolean; place?: string[]; wires?: Array<{ from: string; to: string }>; unit?: string; actions?: AssemblyAction[]; requires?: number[]; action?: string; check?: string; easy?: string[]; cards?: Array<{ symptom: string; check: string; expected: string; ifNot: string }>; ops?: Array<{ op: string; how?: string; joints?: string[]; refs?: string[]; targets?: string[] }> };

/** 문장이 중간에 끊긴 글: 조사나 쉼표로 끝난다("…바닥에", "…선을,"). 사람은 그 뒤에 무엇을 하라는지 알 수 없다 */
export function cutOff(text: string | undefined): boolean {
  const t = (text ?? "").replace(/\*\*/g, "").replace(/[\s"'”’)\]]+$/g, "");
  if (t.length < 6) return false;
  // 한 글자 조사(이·가·는·의·과…)는 낱말의 끝 글자와 구별할 수 없어 보지 않는다("높이", "주의", "결과")
  return /[,·:(\-–—]$/.test(t) || /[가-힣]{2,}(에|에서|을|를|으로|에게)$|\s(및|그리고)$/.test(t);
}
const SOLDER_WORDS = /납땜|걸친 납|냉납|땜납|실납|인두|납이 /;

type GuideLike = { parts: Array<{ ref: string; catalogId?: string; pins?: Array<{ name: string }> }>; steps: Step[] };

/** 가이드의 부품·핀·전선을 회로와 맞춰 본다. 회로에 없는 선은 잘못 이으면 합선이 될 수 있어 "꼭 볼 것"으로 알린다 */
export function wiringFindings(guide: GuideLike, blueprint: BuildBlueprint | null | undefined): PlanFinding[] {
  const out: PlanFinding[] = [];
  const add = (ruleId: string, severity: PlanSeverity, step: number, affected: string[], message: string, evidence: string) => out.push({ ruleId, severity, step, affected, message, evidence });
  const nets = blueprint?.nets ?? [], components = blueprint?.components ?? [];
  const hasPart = (ref: string) => guide.parts.some((p) => p.ref === ref);
  const hasPin = (end: string) => {
    const [ref, ...rest] = end.split("."), pin = rest.join("."), p = guide.parts.find((x) => x.ref === ref);
    if (!p) return false;
    const card = findCard(p.catalogId ?? components.find((c) => c.ref === ref)?.catalogId);
    return card?.pins.length ? !!resolvePin(card, pin) : !!p.pins?.some((x) => x.name === pin);
  };
  guide.steps.forEach((step, i) => {
    const n = i + 1, seen = new Set<string>();
    const part = (ref: string) => { if (!hasPart(ref) && !seen.has(ref)) { seen.add(ref); add("unknown-part", "warning", n, [ref], `${n}단계의 ${ref}가 가이드의 부품 목록에 없어서 그림에는 나오지 않아요.`, `parts에 ${ref} 없음`); } };
    const pin = (end: string) => { const ref = end.split(".")[0]; if (!hasPart(ref)) part(ref); else if (!hasPin(end) && !seen.has(end)) { seen.add(end); add("unknown-pin", "warning", n, [end], `${n}단계의 핀 ${end}이 부품 정보에 없어요. 핀 이름이 맞는지 기판의 글자와 견줘 보세요.`, `부품 카드나 parts.pins에 ${end} 없음`); } };
    for (const ref of step.place ?? []) part(ref);
    for (const w of step.wires ?? []) {
      pin(w.from); pin(w.to);
      if (nets.length && !nets.some((net) => net.members.includes(w.from) && net.members.includes(w.to))) add("wire-not-in-circuit", "blocked", n, [w.from, w.to], `${n}단계의 선 ${w.from} → ${w.to}는 회로에 없는 연결이에요. 회로가 맞는지 확인하기 전에는 잇지 마세요.`, "두 핀이 함께 든 회로 연결 없음");
    }
    for (const op of step.ops ?? []) {
      if (op.op === "solder") for (const j of op.joints ?? []) { pin(j); if (nets.length && !nets.some((net) => net.members.includes(j))) add("solder-not-in-circuit", "warning", n, [j], `${n}단계에서 납땜하는 ${j}는 회로의 어느 연결에도 없는 핀이에요.`, `회로 연결에 ${j} 없음`); }
      if (op.op === "trim") for (const ref of op.refs ?? []) part(ref);
      if (op.op === "check") {
        for (const t of op.targets ?? []) if (t.includes(".")) pin(t); else part(t);
        if (op.how === "continuity" && (op.targets ?? []).length !== 2) add("continuity-two-pins", "warning", n, op.targets ?? [], `${n}단계의 이어짐 확인은 잴 핀이 두 곳이어야 해요.`, `targets ${(op.targets ?? []).length}개`);
      }
    }
  });
  return out;
}

export function checkAssemblyPlan(guide: GuideLike, context: { /** 회로. 있으면 부품·핀·전선을 회로와 맞춰 본다 */ blueprint?: BuildBlueprint | null; housing?: HousingPlan | null; tools?: string[] | null; toolsConfirmed?: boolean; /** 납땜 없이 꽂아서 만드는 설계 (연결 방법이 납땜이 아니고 납땜 부품이 없다) */ solderless?: boolean; /** 뚫어야 할 구멍 수 (housing-fit.ts의 requiredOpenings). 기성품 부위가 있으면 가공 단계가 있는지 본다 */ cutHoles?: number }): PlanCheck {
  const findings: PlanFinding[] = [];
  const skipped: string[] = [];
  const steps = guide.steps;
  const add = (ruleId: string, severity: PlanSeverity, step: number | null, affected: string[], message: string, evidence: string) => findings.push({ ruleId, severity, step, affected, message, evidence });
  const tools = new Set<string>(), consumables = new Set<string>();

  // 먼저 끝나야 하는 단계: 자기보다 앞 단계만 가리킬 수 있다
  steps.forEach((step, i) => {
    for (const r of step.requires ?? []) {
      if (!Number.isInteger(r) || r < 1 || r > steps.length) add("requires-missing", "blocked", i + 1, [], `${i + 1}단계가 먼저 끝나야 한다고 적은 ${r}단계가 없어요.`, `requires: ${r}, 단계 수 ${steps.length}`);
      else if (r >= i + 1) add("requires-order", "blocked", i + 1, [], `${i + 1}단계가 ${r}단계를 먼저 끝내야 한다고 적혀 있는데, ${r}단계는 그보다 뒤(또는 자기 자신)예요. 단계 순서를 바꾸거나 requires를 고쳐 주세요.`, `requires: ${r}`);
    }
  });

  if (context.blueprint !== undefined) {
    findings.push(...wiringFindings(guide, context.blueprint));
    // 장치가 여럿이면: 장치마다 혼자 확인하는 단계 → 서로 잇는 단계 (lib/units.ts)
    for (const message of unitOrderProblems(context.blueprint, steps.map((s) => ({ unit: s.unit, title: s.title })), "단계")) add("unit-order", "blocked", null, [], message, "장치마다 혼자 확인 → 서로 잇기");
  }

  // 글 검사: 중간에 끊긴 문장, 설계의 조립 방법과 맞지 않는 말(납땜이 없는 설계에 '걸친 납')
  const anySolder = steps.some((s) => (s.actions ?? []).some((a) => a.kind === "solder") || (s.ops ?? []).some((o) => o.op === "solder"));
  steps.forEach((step, i) => {
    const texts: Array<[string, string | undefined]> = [["하는 일", step.action], ["확인", step.check], ...(step.easy ?? []).map((e, k): [string, string] => [`쉬운 설명 ${k + 1}`, e]), ...(step.cards ?? []).flatMap((c, k): Array<[string, string]> => [[`문제 카드 ${k + 1} 확인`, c.check], [`문제 카드 ${k + 1} 대처`, c.ifNot]])];
    for (const [where, text] of texts) {
      if (cutOff(text)) add("text-cut-off", "warning", i + 1, [], `${i + 1}단계의 ${where} 글이 중간에 끊겼어요("…${(text ?? "").trim().slice(-14)}"). 문장을 끝까지 써 주세요.`, (text ?? "").slice(-40));
      if (context.solderless && !anySolder && text && SOLDER_WORDS.test(text)) add("method-mismatch", "warning", i + 1, [], `${i + 1}단계의 ${where} 글에 납땜 이야기가 있는데, 이 설계는 납땜 없이 꽂아서 만들어요. 꽂는 방식에 맞는 확인(끝까지 들어갔는지, 방향이 맞는지)으로 바꿔 주세요.`, text.slice(0, 60));
    }
  });

  if (!steps.some((s) => s.actions?.length)) {
    skipped.push("이 가이드에는 구조화된 동작(actions)이 없어서 고정 방법·순서·도구 검사를 하지 못했어요. 단계마다 actions를 넣으면 서버가 하우징 계획과 준비물에 대조해요.");
    return { findings, skipped, materials: { tools: [], consumables: [] } };
  }

  const partRefs = new Set(guide.parts.map((p) => p.ref));
  const regions = context.housing?.regions ?? [];
  const regionIds = new Set(regions.map((r) => r.id));
  const known = (id: string) => partRefs.has(id) || regionIds.has(id) || id === "base" || id === "internal";

  const placedAt = new Map<string, number>();   // 무엇이 몇 단계에서 자리에 놓였는지
  const dryFitAt = new Map<string, number>();
  const filledAt = new Map<string, { step: number; part: string }>(); // 어느 하우징 부위에 부품이 몇 단계에서 들어갔는지
  const cutTargets = new Set<string>();
  let closedAt: { step: number; target: string } | null = null;
  const done = new Set<string>();               // 가이드에서 실제로 한 고정: "a|b|method"
  const pair = (a: string, b: string) => [a, b].sort().join("|");

  steps.forEach((step, i) => {
    const n = i + 1;
    if (!step.actions?.length) { add("step-no-actions", "warning", n, [], `${n}단계 "${step.title}"에는 구조화된 동작이 없어요. 다른 단계에는 있어서, 이 단계만 서버가 확인하지 못해요.`, "actions 없음"); return; }
    for (const a of step.actions) {
      a.tools.forEach((t) => tools.add(t.trim()));
      a.consumables.forEach((c) => consumables.add(c.trim()));
      if (!known(a.target)) { add("unknown-target", "warning", n, [a.target], `${n}단계의 동작이 가리키는 "${a.target}"이(가) 조립 가이드의 부품에도, 하우징 부위에도 없어요.`, `target: ${a.target}`); continue; }
      if (a.onto && !known(a.onto)) { add("unknown-target", "warning", n, [a.onto], `${n}단계에서 "${a.target}"을(를) 놓는 자리 "${a.onto}"이(가) 조립 가이드의 부품에도, 하우징 부위에도 없어요.`, `onto: ${a.onto}`); continue; }

      // 닫은 뒤에는 안쪽 일을 할 수 없다
      if (closedAt && (a.kind === "solder" || a.kind === "wire" || a.kind === "place") && partRefs.has(a.target))
        add("work-after-close", "blocked", n, [a.target, closedAt.target], `${closedAt.step}단계에서 "${closedAt.target}"을(를) 덮었는데, ${n}단계에서 안쪽 부품 "${a.target}"에 ${a.kind === "solder" ? "납땜" : a.kind === "wire" ? "선 연결" : "부품 놓기"}을 해요. 덮기 전에 끝내도록 순서를 바꿔 주세요.`, `close ${closedAt.step}단계 < ${a.kind} ${n}단계`);

      // 놓일 자리가 먼저 있어야 한다
      if ((a.kind === "place" || a.kind === "join") && a.onto && a.onto !== "base" && a.onto !== "internal" && !placedAt.has(a.onto) && !regionIds.has(a.onto))
        add("onto-not-ready", "blocked", n, [a.target, a.onto], `${n}단계에서 "${a.target}"을(를) "${a.onto}" 위에 놓는데, "${a.onto}"이(가) 아직 자리에 없어요. "${a.onto}"을(를) 놓는 단계가 먼저 와야 해요.`, `${a.onto}: 앞 단계에 place 없음`);

      // 납땜·선 연결은 그 부품이 자리에 있을 때
      if ((a.kind === "solder" || a.kind === "wire") && partRefs.has(a.target) && !placedAt.has(a.target) && !step.prepared)
        add("work-before-place", "warning", n, [a.target], `${n}단계에서 "${a.target}"에 ${a.kind === "solder" ? "납땜" : "선 연결"}을 하는데, 그 부품을 놓는 동작이 앞에 없어요. 미리 해 둔 단계라면 prepared로 표시해 주세요.`, `${a.target}: 앞 단계에 place 없음`);

      // 되돌리기 어려운 고정은 먼저 대 보기
      if (a.kind === "join" && a.method && IRREVERSIBLE.has(a.method) && a.method !== "solder" && !dryFitAt.has(a.target))
        add("no-dry-fit", "warning", n, [a.target], `${n}단계에서 "${a.target}"을(를) ${label(a.method)}(으)로 고정하는데, 그 전에 자리에 대 보는 동작(dry_fit)이 없어요. ${label(a.method)}은(는) 한 번 붙이면 옮기기 어려워요. 붙이기 전에 대 보는 동작을 넣어 주세요.`, `join ${a.method}, dry_fit 없음`);

      if (a.kind === "join" && !a.method) add("join-no-method", "warning", n, [a.target], `${n}단계에서 "${a.target}"을(를) 고정한다고만 적혀 있고 방법이 없어요. 나사·양면테이프·끼움 가운데 무엇인지 method에 적어 주세요.`, "method 없음");
      if (a.kind === "join" && a.method === "screw" && !a.consumables.some((c) => /M\d|나사|screw/i.test(c))) add("screw-unspecified", "warning", n, [a.target], `${n}단계의 나사 고정에 어떤 나사인지(굵기와 길이, 예: M3×8)가 없어요. 사람이 나사를 고를 수 없어요.`, `consumables: ${a.consumables.join(", ") || "없음"}`);
      if (a.kind === "join" && (a.method === "tape" || a.method === "glue") && !a.consumables.length) add("consumable-missing", "warning", n, [a.target], `${n}단계에서 ${label(a.method)}을(를) 쓰는데 소모품 목록에 없어요. 무엇을 준비해야 하는지 consumables에 적어 주세요.`, "consumables 없음");
      if (a.kind === "solder" && !a.tools.some((t) => /인두|iron/i.test(t))) add("tool-missing-in-action", "warning", n, [a.target], `${n}단계에 납땜이 있는데 도구에 인두가 없어요.`, `tools: ${a.tools.join(", ") || "없음"}`);
      if (a.kind === "join" && a.method === "screw" && !a.tools.some((t) => /드라이버|driver|렌치|wrench/i.test(t))) add("tool-missing-in-action", "warning", n, [a.target], `${n}단계에 나사 고정이 있는데 도구에 드라이버가 없어요.`, `tools: ${a.tools.join(", ") || "없음"}`);

      // 하우징 계획과 같은 방법인가
      if (a.kind === "join" && a.method && a.onto) {
        const planned = regions.flatMap((r) => r.join.map((j) => ({ a: r.id, b: j.to, method: j.method as string }))).filter((j) => pair(j.a, j.b) === pair(a.target, a.onto!) || (j.b === "internal" && (j.a === a.target || j.a === a.onto)));
        const exact = planned.filter((j) => pair(j.a, j.b) === pair(a.target, a.onto!));
        if (exact.length && !exact.some((j) => j.method === a.method))
          // 단계나 하우징의 방법이 달그락이 모르는 것(경첩 등)이면 맞는지 견줄 수 없다: 막지 않고 알린다
          add("join-differs-from-housing", METHOD_LABEL[a.method] && exact.every((j) => knownJoin(j.method)) ? "blocked" : "warning", n, [a.target, a.onto], `${n}단계에서는 "${a.target}"을(를) "${a.onto}"에 ${label(a.method)}(으)로 고정한다고 하는데, 하우징 계획에는 ${exact.map((j) => label(j.method)).join(" 또는 ")}(으)로 적혀 있어요. 둘 중 실제로 할 방법 하나로 맞춰 주세요(하우징을 고치려면 set_housing_plan).`, `단계: ${a.method} / 하우징: ${exact.map((j) => j.method).join(", ")}`);
        done.add(`${pair(a.target, a.onto)}|${a.method}`);
        for (const j of planned) if (j.method === a.method) done.add(`${pair(j.a, j.b)}|${j.method}`);
      }

      // 가공(구멍 뚫기·자르기): 부품을 넣기 전에, 도구를 적어서
      if (a.kind === "cut") {
        cutTargets.add(a.target);
        const filled = filledAt.get(a.target);
        if (filled) add("cut-after-place", "blocked", n, [a.target, filled.part], `${filled.step}단계에서 "${filled.part}"을(를) "${a.target}"에 넣었는데, ${n}단계에서 "${a.target}"에 구멍을 뚫거나 잘라요. 부스러기와 날이 부품에 닿아요. 가공을 부품을 넣기 전으로 옮겨 주세요.`, `${a.target}: ${filled.step}단계에 부품이 들어감`);
        if (!a.tools.length) add("tool-missing-in-action", "warning", n, [a.target], `${n}단계의 가공(구멍 뚫기·자르기)에 도구가 없어요. 칼·송곳·드릴 가운데 무엇을 쓰는지 tools에 적어 주세요.`, "tools 없음");
      }
      if ((a.kind === "place" || a.kind === "join") && a.onto && regionIds.has(a.onto) && partRefs.has(a.target) && !filledAt.has(a.onto)) filledAt.set(a.onto, { step: n, part: a.target });
      if (a.kind === "dry_fit") dryFitAt.set(a.target, n);
      if (a.kind === "place" || a.kind === "join") placedAt.set(a.target, n);
      if (a.kind === "close") { closedAt = { step: n, target: a.target }; placedAt.set(a.target, n); }
    }
  });

  // 하우징 계획에 있는 고정이 가이드에서 빠졌는가
  for (const r of regions) for (const j of r.join) {
    if (j.to === "internal") continue;
    // 하우징 계획의 조립 순서에 든 부위는 하우징 쪽 순서(부위마다의 쉬운 순서)에서 고정한다
    if (context.housing?.assemblyOrder?.includes(r.id)) continue;
    if (!done.has(`${pair(r.id, j.to)}|${j.method}`) && ![...done].some((d) => d.startsWith(`${pair(r.id, j.to)}|`)))
      add("housing-join-not-in-steps", "warning", null, [r.id, j.to], `하우징 계획에는 "${r.name}"을(를) "${j.to}"에 ${label(j.method)}(으)로 고정한다고 돼 있는데, 조립 단계 어디에도 그 동작이 없어요.`, `${r.id} → ${j.to}: ${j.method}`);
  }

  // 기성품 부위에 뚫을 구멍이 있는데 가공 단계가 없는가
  if (context.cutHoles) for (const r of regions) if (r.method === "off_the_shelf" && !cutTargets.has(r.id))
    add("ready-made-cut-not-in-steps", "warning", null, [r.id], `"${r.name}"은(는) 기성품이고 뚫어야 할 구멍이 ${context.cutHoles}개 있는데, 조립 단계에 구멍을 뚫는 동작이 없어요. 부품을 넣기 전에 구멍을 뚫는 단계를 넣고 도구(칼·송곳·드릴)를 적어 주세요.`, `${r.id}: off_the_shelf, 구멍 ${context.cutHoles}개`);

  // 사람이 가진 도구에 없는 도구
  if (context.toolsConfirmed && context.tools) {
    const missing = [...tools].filter((t) => t && !hasTool(context.tools!, t));
    if (missing.length) add("tool-not-owned", "warning", null, missing, `조립에 쓰는 도구 가운데 사람이 가지고 있다고 답하지 않은 것이 있어요: ${missing.join(", ")}. 사야 하는지, 메이커스페이스에서 빌릴 수 있는지, 다른 방법으로 바꿀지 사람과 정해 주세요.`, `가진 도구: ${context.tools.join(", ") || "없음"}`);
  } else skipped.push("사람이 가진 도구를 아직 확인하지 않아서, 필요한 도구가 준비돼 있는지는 대조하지 못했어요.");

  return { findings, skipped, materials: { tools: [...tools].filter(Boolean).sort(), consumables: [...consumables].filter(Boolean).sort() } };
}

/** 바닥(base)을 적지 않은 가이드: 부품이 모두 들어가는 "책상 위"로 채운다. 기판 없이 케이블이나 나사로만 만드는 것도 있다 */
export function withBase<T extends Omit<AssemblyGuide, "base" | "updatedAt" | "steps">>(guide: T & { base?: AssemblyGuide["base"] }): T & { base: AssemblyGuide["base"] } {
  const right = Math.max(40, ...guide.parts.map((p) => p.x + p.width)), bottom = Math.max(40, ...guide.parts.map((p) => p.y + p.height));
  return { ...guide, base: guide.base ?? { name: "책상 위", kind: "desk", width: Math.ceil(right + 10), height: Math.ceil(bottom + 10) } };
}

/** 프로젝트의 지금 가이드를 검사한다 */
export function planCheckOf(project: LocalProject): PlanCheck | null {
  if (!project.assembly) return null;
  const profile = project.workflow?.profile;
  const cutHoles = cutWork(project).holes.length;
  const joinBy = project.buildPlan?.connection.method;
  const solderless = !!joinBy && !["solder", "perfboard", "pcb"].includes(joinBy) && !(project.build?.blueprint.components ?? []).some((c) => c.connection === "solder");
  return checkAssemblyPlan(project.assembly, { blueprint: project.build?.blueprint ?? null, solderless, housing: project.housing ?? null, tools: profile?.tools ?? null, toolsConfirmed: !!profile?.toolsConfirmed, cutHoles });
}
