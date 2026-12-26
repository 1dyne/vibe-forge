import type { Anchor, BenchKit, BenchOp, BenchStep } from "./types";

// 단계마다 카메라를 맞출 대상: 이 단계가 손대는 부품·핀·전선 (SimuLab 기준: 물체가 장면의 60~70%).
// three 없이 이름만 고른다. 장면(bench-scene.ts)이 이름을 상자로 바꿔 카메라를 맞춘다.

export type StepFocus = {
  /** 놓인 자리(최종 위치)의 상자를 쓸 부품 */
  parts: string[];
  /** 지금 있는 자리(트레이 포함)의 상자를 쓸 부품: 부품 확인처럼 트레이를 보는 단계 */
  here: string[];
  /** 점으로 쓸 핀·구멍 (면: 위/아래) */
  anchors: Array<{ anchor: Anchor; side: "top" | "bottom" }>;
  /** 다리를 자르는 부품 (다리 끝을 점으로) */
  tails: string[];
  /** 전선 끝 (전지 홀더 선, 낱개 전선) */
  wireEnds: string[];
};

/** 장면이 다 맞춘 화면에서 다루는 물체가 차지할 몫 (보이는 띠의 긴 쪽 기준) */
export const FILL = 0.66;
/** 너무 가까이 가지 않게: 다루는 곳의 최소 크기(mm). 핀 하나만 있어도 이웃이 보이게 */
export const MIN_SPAN_MM = 16;

const refOf = (a: Anchor) => a.split(".")[0];

export function opFocus(op: BenchOp, step: BenchStep, add: StepFocus): void {
  const side = step.view === "bottom" ? "bottom" : "top";
  switch (op.op) {
    case "place": case "seat": case "insert": case "mount_on": add.parts.push(op.ref); break;
    case "batteries": add.parts.push(op.ref); break;
    case "enclose": add.parts.push(...op.refs); break;
    case "prep_wire": add.wireEnds.push(...op.wires); break;
    case "insert_wire": add.wireEnds.push(op.wire); add.anchors.push({ anchor: op.hole, side: "top" }); break;
    case "solder": for (const j of op.joints) add.anchors.push({ anchor: j, side: op.side }); break;
    case "bridge": for (const [a, b] of op.pairs) add.anchors.push({ anchor: a, side: "bottom" }, { anchor: b, side: "bottom" }); break;
    case "trim": add.tails.push(...op.refs); break;
    case "jumper": add.anchors.push({ anchor: op.from, side: "top" }, { anchor: op.to, side: "top" }); break;
    case "check":
      for (const t of op.targets) {
        if (t.includes(".")) add.anchors.push({ anchor: t, side });
        else if (op.how === "look") add.here.push(t);
        else add.parts.push(t);
      }
      break;
  }
}

/** 단계(또는 그 안의 ops[from, to))가 손대는 것 */
export function stepFocus(kit: BenchKit, si: number, from = 0, to = Infinity): StepFocus {
  const out: StepFocus = { parts: [], here: [], anchors: [], tails: [], wireEnds: [] };
  const s = kit.steps[si]; if (!s) return out;
  s.ops.forEach((op, i) => { if (i >= from && i < to) opFocus(op, s, out); });
  if (s.focus?.length) out.parts.push(...s.focus.filter((ref) => kit.parts.some((p) => p.ref === ref)));
  // 납땜·점검처럼 핀만 있는 단계는 그 핀의 부품도 조금 보이게: 핀이 한 부품에만 있으면 그 부품을 더한다
  const owners = [...new Set(out.anchors.map((a) => refOf(a.anchor)))];
  const isBoard = (ref: string) => kit.parts.find((p) => p.ref === ref)?.kind;
  if (!out.parts.length && owners.length === 1) {
    const k = isBoard(owners[0]);
    // 큰 기판(만능기판·브레드보드·받침)은 더하지 않는다: 핀 몇 개 때문에 기판 전체로 물러나지 않게
    if (k && k !== "perfboard" && k !== "breadboard" && k !== "plate") out.parts.push(owners[0]);
  }
  for (const key of ["parts", "here", "tails", "wireEnds"] as const) out[key] = [...new Set(out[key])];
  return out;
}
