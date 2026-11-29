import type { Anchor, BenchKit, BenchOp, BenchStep } from "./types";
import { HOLD_FEED, holdResult, holdTrack, simulate, verdict, type JointState } from "./solder-model";

// '직접 하기'에서 손으로 하는 순서 (뒤집기 → 양손 준비 → 꾹 눌러 납땜 …).
// 3D 엔진과 화면이 같이 쓰고, 테스트할 수 있게 DOM·three 없이 둔다.

export type HoldGrade = "good" | "starved" | "cold" | "burnt" | "lifted";

// 꾹 누르기 판정은 열 모델(solder-model.ts)이 한다: 누른 동안 인두를 대고, 0.6초 뒤부터 실납이 들어간다.
// 일찍 떼면 패드가 녹는점에 못 미쳐 냉납·납 부족, 너무 오래 대면 플럭스가 타서 과열, 더 오래면 패드 들뜸.

/** 누른 시간 → 판정 */
export function gradeHold(ms: number): HoldGrade {
  if (!Number.isFinite(ms) || ms <= 0) return "starved";
  const v = verdict(holdResult(ms));
  return v === "good" || v === "cold" || v === "burnt" || v === "lifted" ? v : "starved";
}

/** 판정이 바뀌는 때(ms)를 모델에서 미리 찾아 둔다 (화면의 고리·글이 같은 숫자를 쓴다) */
function firstMs(ok: (g: HoldGrade) => boolean, from = 0): number { for (let ms = from; ms <= 15000; ms += 50) if (ok(gradeHold(ms))) return ms; return 15000; }
const GOOD = firstMs((g) => g === "good");
const BURN = firstMs((g) => g === "burnt" || g === "lifted", GOOD);
export const HOLD_MS = {
  /** 실납이 들어오기 시작하는 때 (그 전에는 데우기만) */
  heat: HOLD_FEED.start * 1000,
  /** 처음으로 좋은 원뿔이 되는 때 */
  good: GOOD,
  /** 이제 떼라고 알려 주는 때 (과열 1초 전) */
  warn: Math.max(GOOD + 500, BURN - 1000),
  /** 이보다 오래 대면 과열 (플럭스가 탐) */
  burn: BURN
} as const;

/** 누른 시간 → 원뿔이 찬 정도 (0~1), 모델의 젖은 납 양에서 */
export function holdFill(ms: number): number {
  const u = simulate(holdTrack(ms), ms / 1000);
  // 다 넣은 실납(0.9초 × 3mm/초 = 2.7mm) 가운데 처음 조금은 데워지기 전에 공으로 얹혀서 2.5mm면 다 찬 것으로 본다
  return Math.min(1, u.wet / 2.5);
}
/** 누르는 동안 보일 접합부 상태 (온도·모양) */
export function holdLive(ms: number): JointState { return simulate(holdTrack(ms), ms / 1000); }

export const GRADE_TEXT: Record<HoldGrade, string> = {
  good: "반짝이는 원뿔이에요!",
  starved: "납이 조금 모자라요(납 부족). 같은 자리를 2초쯤 다시 꾹 눌러요",
  cold: "냉납이에요. 패드가 덜 데워져 납이 안 젖었어요. 다시 2초쯤 꾹 눌러 데우면 고쳐져요",
  burnt: "너무 오래 데워 플럭스가 탔어요(과열). 식힌 뒤 다시 2초만 눌러요",
  lifted: "너무 오래 데워 패드가 들떴어요. 실물에서는 10초 넘게 대지 않아요"
};

export type ToolId = "iron" | "solder" | "cutter" | "stripper" | "meter";
export const TOOL_NAME: Record<ToolId, string> = { iron: "인두", solder: "실납", cutter: "니퍼", stripper: "와이어 스트리퍼", meter: "멀티미터" };

/** 이 단계에서 손에 드는 연장 */
export function stepTools(step: BenchStep): ToolId[] {
  const out = new Set<ToolId>();
  for (const o of step.ops) {
    if (o.op === "solder" || o.op === "bridge") { out.add("iron"); out.add("solder"); }
    if (o.op === "prep_wire") { out.add("stripper"); if (o.tin) { out.add("iron"); out.add("solder"); } }
    if (o.op === "trim") out.add("cutter");
    if (o.op === "check" && (o.how === "continuity" || o.how === "voltage")) out.add("meter");
  }
  return [...out];
}

export type HandsStage =
  /** 부품 다리를 직각으로 구부린다 (트레이의 부품을 누르거나 버튼) */
  | { kind: "bend"; ref: string }
  /** 빛나는 곳을 눌러 ops[from, to)를 한다 */
  | { kind: "tap"; from: number; to: number }
  /** 보드를 구리 면이 위로 오게 뒤집는다 */
  | { kind: "flip" }
  /** 왼손 실납, 오른손 인두 */
  | { kind: "hands" }
  /** 자리마다 꾹 눌러 납땜한다. keys = 납땜 자리 (이웃 잇기는 "A|B") */
  | { kind: "hold"; op: number; keys: string[] };

export const holdKeys = (o: BenchOp): string[] => (o.op === "solder" ? o.joints : o.op === "bridge" ? o.pairs.map(([a, b]) => `${a}|${b}`) : []);

/** 아래(구리) 면에서 하는 일이 있는가: 만능기판이면 뒤집어서 한다 */
export function stepNeedsFlip(step: BenchStep, canFlip: boolean): boolean {
  if (!canFlip) return false;
  return step.view === "bottom" || step.ops.some((o) => (o.op === "solder" && o.side === "bottom") || o.op === "bridge");
}

/** 뒤집을 수 있는 키트: 만능기판이 있고, 기판 밖으로 뻗는 점퍼선이 없다 */
export function kitCanFlip(kit: BenchKit): boolean {
  return kit.parts.some((p) => p.kind === "perfboard") && !kit.steps.some((s) => s.ops.some((o) => o.op === "jumper"));
}

/** 다리를 구부려 꽂는 부품 (저항처럼 몸통이 눕는 부품) */
export function bendableRefs(kit: BenchKit): Set<string> {
  return new Set(kit.parts.filter((p) => p.kind === "resistor").map((p) => p.ref));
}

const FLIP_OPS = new Set<BenchOp["op"]>(["solder", "bridge", "trim", "check"]);

/**
 * 한 단계를 손으로 하는 순서로 나눈다.
 * flipped / hands = 지금 이미 뒤집혀 있는지, 이미 양손에 들고 있는지 (그러면 그 순서는 건너뛴다).
 */
export function handsStages(step: BenchStep, o: { canFlip: boolean; flipped: boolean; hands: boolean; bendable: Set<string> }): HandsStage[] {
  const out: HandsStage[] = [];
  const needFlip = stepNeedsFlip(step, o.canFlip);
  let flipped = o.flipped, hands = o.hands, tapFrom = -1;
  const flush = (i: number) => { if (tapFrom >= 0 && i > tapFrom) out.push({ kind: "tap", from: tapFrom, to: i }); tapFrom = -1; };
  const flipNow = (i: number) => { if (needFlip && !flipped) { flush(i); out.push({ kind: "flip" }); flipped = true; } };
  step.ops.forEach((op, i) => {
    if (op.op === "solder" || op.op === "bridge") {
      flush(i);
      if ((op.op === "bridge" || op.side === "bottom")) flipNow(i);
      if (!hands) { out.push({ kind: "hands" }); hands = true; }
      out.push({ kind: "hold", op: i, keys: holdKeys(op) });
      return;
    }
    if (op.op === "insert" && o.bendable.has(op.ref)) { flush(i); out.push({ kind: "bend", ref: op.ref }); }
    if (FLIP_OPS.has(op.op)) flipNow(i);
    if (tapFrom < 0) tapFrom = i;
  });
  flush(step.ops.length);
  if (needFlip && !flipped) out.unshift({ kind: "flip" });
  return out;
}

export function stageText(s: HandsStage, done = 0): string {
  switch (s.kind) {
    case "bend": return "다리를 ㄱ자로 꺾어요 (트레이의 부품을 눌러도 돼요)";
    case "flip": return "구리 면이 위로 오게 보드를 뒤집어요";
    case "hands": return "왼손엔 실납, 오른손엔 인두를 들어요";
    case "hold": return `빛나는 자리를 2초쯤 꾹 눌러요 (${done}/${s.keys.length})`;
    case "tap": return "빛나는 곳을 눌러요 (안 보이면 💡 힌트)";
  }
}
