import { repeatText } from "./repeat";
import { labelSafety } from "./safety-test";
import { tieLines } from "./solder-plan";
import { cutText } from "./wire-cut";
import type { BuildGuide, FixStep, GuideState, GuideStep, StepKind, StepOverride, StuckReport, StuckSymptom } from "./types";

// "막혔어요": 단계에서 바로 고르는 증상.
//
// 사람이 다시 설명하지 않게, 증상은 그 단계의 종류에서 미리 고른 선택지로 받고(사진·글은 덤),
// 서버가 아는 것은 바로 돌려준다(firstAid). 가이드는 그 자리에서 바뀐다: 고치기 단계를 앞에 끼우거나,
// 그 단계를 다시 하기로 표시하거나, 위험하면 멈춘다. 대장에게는 단계의 맥락을 붙인 글이 간다.

const fix = (title: string, action: string, doneLook: string, tools: string[] = [], minutes = 4, mistake = "서두르지 않아요.") => ({ type: "insert_fix" as const, fix: { title, action, doneLook, mistake, tools, minutes } });
const OTHER: StuckSymptom = { id: "other", label: "다른 문제", icon: "other", firstAid: "대장이 바로 봐요.", adapt: { type: "ask" } };
const HOT: StuckSymptom = { id: "hot", label: "뜨겁거나 냄새", icon: "heat", urgent: true, firstAid: "전원을 바로 뽑아요.", adapt: { type: "stop", line: "전원을 뽑은 채로 둬요." } };

const SOLDER: StuckSymptom[] = [
  { id: "cold", label: "납이 안 붙음", icon: "loose", firstAid: "인두를 핀과 선에 3초 먼저 대고, 그다음 납을 대요.", adapt: { type: "redo" } },
  { id: "bridge", label: "옆 핀과 붙음", icon: "bridge", firstAid: "인두 끝을 닦고, 붙은 납을 다시 녹여 끌어내요.", adapt: fix("납 떼기", "깨끗한 인두 끝으로 붙은 납을 녹여 끌어내요.", "두 핀 사이가 벌어져 보여요.", ["인두"]) },
  { id: "find", label: "자리를 모름", icon: "find", firstAid: "그림의 글자를 보드에서 찾아 손가락으로 짚어요.", adapt: { type: "ask" } },
  { id: "pad", label: "동판이 떨어짐", icon: "dead", firstAid: "더 대지 말고 그대로 둬요.", adapt: { type: "ask" } },
  HOT, OTHER
];
const WIRE: StuckSymptom[] = [
  { id: "find", label: "자리를 모름", icon: "find", firstAid: "그림의 글자를 보드에서 찾아 손가락으로 짚어요.", adapt: { type: "ask" } },
  { id: "loose", label: "헐거움", icon: "loose", firstAid: "끝까지 밀어 넣고, 다른 선으로 바꿔 봐요.", adapt: { type: "redo" } },
  { id: "nofit", label: "안 들어감", icon: "fit", firstAid: "힘주지 말고 방향을 뒤집어 봐요.", adapt: { type: "redo" } },
  OTHER
];
const CHECK: StuckSymptom[] = [
  { id: "unexpected", label: "결과가 다름", icon: "meter", firstAid: "전원을 뺀 채로 둬요. 앞 단계를 다시 볼게요.", adapt: { type: "redo" } },
  { id: "meter", label: "멀티미터를 모름", icon: "meter", firstAid: "다이얼을 소리 그림에 놓고, 리드 두 개를 맞대 삐 소리를 들어요.", adapt: fix("멀티미터 켜기", "다이얼을 소리 그림에 놓고, 리드 두 개를 맞대요.", "삐 소리가 나요.", ["멀티미터"], 2) },
  { id: "dead", label: "안 켜짐", icon: "dead", firstAid: "케이블을 바꿔 꽂아 봐요.", adapt: fix("케이블 바꾸기", "다른 USB 데이터 케이블로 다시 꽂아요.", "보드 불이 켜져요.", ["USB 데이터 케이블"], 2) },
  HOT, OTHER
];
const PRINT: StuckSymptom[] = [
  { id: "nostick", label: "첫 층 들뜸", icon: "print", firstAid: "멈추고, 판을 닦은 뒤 다시 걸어요.", adapt: fix("판 닦기", "출력을 멈추고, 판을 닦은 뒤 다시 시작해요.", "첫 층이 납작하게 붙어요.", [], 8) },
  { id: "stopped", label: "중간에 멈춤", icon: "print", firstAid: "프린터 화면의 글을 사진으로 찍어 보내요.", adapt: { type: "ask" } },
  { id: "toobig", label: "판보다 큼", icon: "fit", firstAid: "시작하지 마요. 나눠 뽑는 파일을 드릴게요.", adapt: { type: "ask" } },
  { id: "nofile", label: "파일이 없음", icon: "find", firstAid: "대장이 파일을 다시 드려요.", adapt: { type: "ask" } },
  OTHER
];
const FLASH: StuckSymptom[] = [
  { id: "noport", label: "보드가 안 잡힘", icon: "code", firstAid: "다른 USB 데이터 케이블로 바꿔 꽂아요.", adapt: fix("케이블 바꾸기", "다른 USB 데이터 케이블로 바꿔 꽂아요.", "화면에 보드 이름이 떠요.", ["USB 데이터 케이블"], 3) },
  { id: "error", label: "오류가 뜸", icon: "code", firstAid: "오류 글을 그대로 보내요.", adapt: { type: "ask" } },
  { id: "nothing", label: "아무 일도 없음", icon: "dead", firstAid: "보드의 리셋 단추를 한 번 눌러요.", adapt: fix("다시 켜기", "보드의 리셋 단추를 한 번 눌러요.", "보드가 다시 켜져요.", [], 1) },
  OTHER
];
const HOUSING: StuckSymptom[] = [
  { id: "nofit", label: "안 들어감", icon: "fit", firstAid: "힘주지 마요. 걸리는 곳을 사진으로 보내요.", adapt: { type: "ask" } },
  { id: "hole", label: "구멍이 안 맞음", icon: "fit", firstAid: "붙이지 말고 그대로 둬요.", adapt: { type: "ask" } },
  { id: "loose", label: "헐거움", icon: "loose", firstAid: "양면테이프 한 겹을 덧대 봐요.", adapt: fix("덧대기", "헐거운 면에 양면테이프 한 겹을 붙여요.", "흔들어도 안 움직여요.", ["양면테이프"], 3) },
  { id: "broke", label: "부러짐", icon: "dead", firstAid: "조각을 버리지 마요. 다시 뽑을지 정할게요.", adapt: { type: "ask" } },
  OTHER
];
const PLAIN: StuckSymptom[] = [
  { id: "missing", label: "부품이 없음", icon: "find", firstAid: "없는 부품 이름을 적어 주세요.", adapt: { type: "ask" } },
  { id: "unsure", label: "뭘 할지 모름", icon: "find", firstAid: "대장이 더 잘게 나눠 드려요.", adapt: { type: "ask" } },
  OTHER
];

const BY_KIND: Record<StepKind, StuckSymptom[]> = {
  prepare: PLAIN, print_start: PRINT, print_watch: PRINT, print_collect: PRINT, place: WIRE, wire: WIRE, solder: SOLDER, check: CHECK,
  wait: PLAIN, flash: FLASH, housing: HOUSING, close: HOUSING, tryout: PLAIN, fix: PLAIN
};

/** 브레드보드에 꽂는 단계의 '자리를 모름': 그림에 있는 줄 번호로 세어 찾는다. 부품의 핀은 글자로 찾는다 */
const FIND_ROW = "브레드보드 위쪽 끝이 1번 줄이에요. 아래로 세어 그림에 적힌 번호의 줄을 찾아요. 같은 쪽 다섯 구멍은 아무 데나 꽂아도 돼요.";
const FIND_PIN = " 부품 쪽 끝은 그림에 적힌 글자를 부품에서 찾아 꽂아요.";
/** 이 단계에서 고를 수 있는 증상 */
export const symptomsFor = (step: Pick<GuideStep, "kind"> & Partial<Pick<GuideStep, "bread">>): StuckSymptom[] => {
  const list = BY_KIND[step.kind] ?? PLAIN, wires = step.bread?.wires ?? [], rows = [...wires.flatMap((w) => [w.from.hole, w.to.hole]), ...(step.bread?.seats ?? []).flatMap((s) => s.legs.map((l) => l.hole))].some((h) => h?.row);
  return rows ? list.map((x) => (x.id === "find" ? { ...x, firstAid: FIND_ROW + (wires.some((w) => w.from.pin || w.to.pin) ? FIND_PIN : "") } : x)) : list;
};

export class StuckError extends Error {}

/** 다듬은 글을 얹는다. 할 일을 새로 썼으면 코드를 미뤘을 때·몸체를 닫은 뒤의 글(later·closed)도 옛말이라 뺀다 */
export function withOverride(s: GuideStep, o: StepOverride): GuideStep {
  if (!o.lines) return { ...s, ...o };
  const { later: _l, closed: _c, lines: _n, ...rest } = s, { lines, ...text } = o;
  return { ...rest, ...text, ...(lines.length ? { lines } : {}) };
}
/** 고치기 단계를 끼운 뒤의 실제 순서 */
export function effectiveSteps(guide: BuildGuide, state: GuideState): GuideStep[] {
  const out: GuideStep[] = [];
  for (const s of guide.steps) {
    for (const f of state.fixes) if (f.beforeId === s.id) out.push(f);
    const o = state.overrides?.[s.id];
    out.push(o ? labelSafety(withOverride(s, o)) : s);
  }
  return out;
}

export type StuckInput = { stepId: string; symptomId: string; text?: string; hasPhoto?: boolean };

/** 막힘을 적고 가이드를 바로 고친다. 돌려주는 chief는 대장에게 보낼 글(단계 맥락 포함) */
export function reportStuck(guide: BuildGuide, state: GuideState, input: StuckInput, id: string, now = new Date().toISOString()): { state: GuideState; report: StuckReport; chief: string } {
  const steps = effectiveSteps(guide, state);
  const target = steps.find((s) => s.id === input.stepId);
  if (!target) throw new StuckError("그 단계를 찾지 못했어요.");
  const symptom = symptomsFor(target).find((s) => s.id === input.symptomId);
  if (!symptom) throw new StuckError("그 증상은 이 단계에서 고를 수 없어요.");
  const next: GuideState = structuredClone(state);
  const report: StuckReport = { id, stepId: target.id, symptomId: symptom.id, symptomLabel: symptom.label, text: (input.text ?? "").trim().slice(0, 600), hasPhoto: !!input.hasPhoto, at: now, status: "open", firstAid: symptom.firstAid, adapted: "asked" };
  const prev = next.results[target.id];
  const mark = (status: "stuck" | "redo") => { next.results[target.id] = { status, at: now, by: "person", attempts: (prev?.attempts ?? 0) + (status === "redo" ? 1 : 0), note: symptom.label }; };
  if (symptom.adapt.type === "insert_fix") {
    const f = symptom.adapt.fix;
    const fixStep: FixStep = { id: `fix:${id}`, kind: "fix", track: "hands", origin: "fix", stuckId: id, beforeId: target.id, parts: target.parts, connections: target.connections, safety: target.kind === "solder" ? target.safety : [], where: target.where, joints: 0, ...f };
    next.fixes.push(fixStep);
    report.adapted = "fix_inserted"; report.fixStepId = fixStep.id;
    mark("redo");
  } else if (symptom.adapt.type === "redo") {
    // 확인이 틀렸으면 그 확인이 지키는 단계들도 다시 한다
    report.adapted = "redo_marked";
    mark("redo");
    for (const guarded of target.check?.guards ?? []) if (next.results[guarded]?.status === "done" && guide.steps.find((s) => s.id === guarded)?.kind === "solder") next.results[guarded] = { ...next.results[guarded], status: "redo", at: now, note: `${target.title}: ${symptom.label}` };
  } else if (symptom.adapt.type === "stop") {
    report.adapted = "stopped";
    mark("stuck");
  } else mark("stuck");
  next.stuck.push(report);
  next.updatedAt = now;
  return { state: next, report, chief: chiefText(guide, next, target, report) };
}

export const CONTEXT_MARK = "— 달그락이 붙인 맥락 —";
/** 단계의 맥락: 몇 번째 단계인지, 할 일, 핀, 선 길이, 기대한 결과, 앞 단계 */
function stepContext(guide: BuildGuide, state: GuideState, target: GuideStep): string[] {
  const steps = effectiveSteps(guide, state).filter((s) => s.kind !== "fix");
  const index = steps.findIndex((s) => s.id === target.id);
  const session = guide.sessions.find((s) => s.stepIds.includes(target.id));
  const pins = target.connections.map((c) => `${c.to.ref}.${c.to.pin}(${c.to.label}) ↔ ${c.from.ref}.${c.from.pin}(${c.from.label}), ${c.color} 선, ${c.net}`);
  const before = steps.slice(Math.max(0, index - 3), index).map((s) => `${s.title}(${state.results[s.id]?.status ?? "todo"})`);
  return [
    `단계 ${index + 1}/${steps.length}${session ? ` · ${session.title}` : ""}${target.unit ? ` · ${target.unit.label.replace(/ · 모두.*$/, "")}` : ""} · ${target.title} [${target.id}]`,
    `할 일: ${target.action}`,
    pins.length ? `핀: ${pins.join(" / ")}` : "",
    target.cuts?.length ? `선 길이: ${target.cuts.map((c) => `${c.from}–${c.to} ${cutText(c)}`).join(" / ")}` : "",
    target.join ? `${target.join.stage === "prep" ? "준비할 선" : "구멍 차례"}: ${target.join.holes.map((h) => (target.join!.stage === "prep" ? h.hole : `${h.hole} ← ${h.wires.map((w) => `${w.to}${w.c != null && target.connections[w.c]?.cutLength ? ` ${target.connections[w.c].cutLength}` : ""}`).join(" + ")}`)).join(" / ")}` : "",
    ...(target.join ? tieLines(target.join.ties ?? target.join.holes.filter((h) => h.tie)) : []),
    ...(target.repeat ? repeatText(target, state) : []),
    target.check ? `확인: ${target.check.meter ?? "눈"} · 기대 ${target.check.expect}` : "",
    before.length ? `앞 단계: ${before.join(" → ")}` : ""
  ];
}

/** 대장에게 가는 글. 사람이 다시 설명하지 않아도 되게 단계의 맥락을 붙인다 */
export function chiefText(guide: BuildGuide, state: GuideState, target: GuideStep, report: StuckReport): string {
  return [
    `막혔어요: ${report.symptomLabel}`,
    report.text ? `내 말: ${report.text}` : "",
    report.hasPhoto ? "(사진을 함께 보냈어요)" : "",
    "",
    CONTEXT_MARK,
    ...stepContext(guide, state, target),
    `바로 안내한 것: ${report.firstAid}`,
    `가이드: ${{ fix_inserted: "고치기 단계를 앞에 끼웠어요", redo_marked: "다시 하기로 표시했어요", stopped: "멈췄어요", asked: "대장의 답을 기다려요" }[report.adapted]}`,
    `막힘 id: ${report.id}`
  ].filter((line, i, all) => line !== "" || (i > 0 && all[i - 1] !== "")).join("\n");
}

/**
 * 그냥 물어보기: 막힌 것이 아니다. 기록도 단계의 상태도 바꾸지 않고, 물은 말에 단계의 맥락만 붙인다.
 * 물음 id는 화면이 그 단계에서 답을 찾는 표식이다(step-talk.ts).
 */
export function askText(guide: BuildGuide, state: GuideState, input: { stepId: string; text?: string; hasPhoto?: boolean }, id: string): string {
  const target = effectiveSteps(guide, state).find((s) => s.id === input.stepId);
  if (!target) throw new StuckError("그 단계를 찾지 못했어요.");
  const text = (input.text ?? "").trim().slice(0, 600);
  if (!text && !input.hasPhoto) throw new StuckError("물어볼 말을 적어 주세요.");
  return [
    text || "이 사진을 봐 주세요.", "", CONTEXT_MARK,
    "만들던 단계에서 물었어요. 막힌 것이 아니니 순서는 그대로 두고, 이 물음에 먼저 짧게 답해 주세요. 답은 그 단계 안에 보여요.",
    ...stepContext(guide, state, target), `물음 id: ${id}`
  ].filter((line, i, all) => line !== "" || (i > 0 && all[i - 1] !== "")).join("\n");
}

export type ResolveInput = { stuckId: string; resolution: string; /** 다시 할 단계들 */ redo?: string[]; /** 앞에 끼울 고치기 단계 */ fix?: { title: string; action: string; lines?: string[]; doneLook: string; mistake?: string; tools?: string[]; minutes?: number } };

/** 대장(또는 사람)이 막힘을 푼다: 답을 적고, 필요하면 고치기 단계를 끼우거나 다시 할 단계를 표시한다 */
export function resolveStuck(guide: BuildGuide, state: GuideState, input: ResolveInput, by: "person" | "agent", now = new Date().toISOString()): GuideState {
  const next: GuideState = structuredClone(state);
  const report = next.stuck.find((s) => s.id === input.stuckId);
  if (!report) throw new StuckError("그 막힘 기록을 찾지 못했어요.");
  const all = effectiveSteps(guide, next);
  const target = all.find((s) => s.id === report.stepId);
  for (const id of input.redo ?? []) {
    if (!all.some((s) => s.id === id)) throw new StuckError(`다시 할 단계 ${id}가 가이드에 없어요.`);
    next.results[id] = { status: "redo", at: now, by, attempts: (next.results[id]?.attempts ?? 0) + 1, note: input.resolution.slice(0, 120) };
  }
  if (input.fix && target) {
    const n = next.fixes.filter((f) => f.stuckId === report.id).length + 1;
    next.fixes.push({ id: `fix:${report.id}:${n}`, kind: "fix", track: "hands", origin: "fix", stuckId: report.id, beforeId: target.kind === "fix" ? (target as FixStep).beforeId : target.id, parts: target.parts, connections: target.connections, safety: [], where: target.where, joints: 0, title: input.fix.title, action: input.fix.action, ...(input.fix.lines?.length ? { lines: input.fix.lines } : {}), doneLook: input.fix.doneLook, mistake: input.fix.mistake ?? "서두르지 않아요.", tools: input.fix.tools ?? [], minutes: input.fix.minutes ?? 5 });
  }
  report.status = "resolved"; report.resolvedAt = now; report.resolution = input.resolution.trim().slice(0, 600); report.resolvedBy = by;
  // 멈춰 둔 단계는 다시 할 수 있게 푼다
  if (target && next.results[target.id]?.status === "stuck") next.results[target.id] = { ...next.results[target.id], status: "redo", at: now };
  next.updatedAt = now;
  return next;
}
