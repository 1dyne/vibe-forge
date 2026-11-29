import type { Anchor, BenchJoin, BenchKit, BenchOp } from "./types";

// 단면 확대창: 접합부를 잘라 옆에서 본 2D 그림 (SimuLab 납땜 랩의 단면 확대창을 본뜸).
// 종류는 지금의 op(solder·insert·mount_on·seat·enclose)와 하우징 결합 방식(tape·screw·snap·slot)에서 고른다.
// 조립 단계가 구조 데이터(결합 방식·도구)로 바뀌면 그 값을 그대로 여기에 넘기면 된다.

export type SectionKind =
  | "tht_solder"   // 구멍에 다리·핀·선을 넣고 납땜 (패드·다리·납·젖음)
  | "tht_insert"   // 구멍에 꽂기만 (몸통이 기판에 닿는지)
  | "pad_solder"   // 평평한 패드 위에 납 (예비납, 선을 눕혀 붙이기)
  | "pad_bridge"   // 이웃 패드를 납으로 잇기
  | "header_mount" // 헤더 짧은 쪽에 모듈 끼우기
  | "socket"       // 수 핀을 암 소켓에 끝까지 꽂기 (끼움 깊이)
  | "breadboard"   // 브레드보드 스프링 클립
  | "tape"         // 양면테이프 층
  | "screw"        // 나사 고정
  | "snap";        // 핀·홈 끼움 (공차)

export type SectionLead = "round" | "square" | "wire";

export type SectionSpec = {
  kind: SectionKind;
  /** 확대창 위 이름 */
  title: string;
  /** 지시선이 가리킬 자리 */
  at: { anchor: Anchor; side: "top" | "bottom" } | { part: string };
  lead?: SectionLead;
  /** 아래(구리) 면에서 하는가: 그림의 위아래를 정한다 */
  side?: "top" | "bottom";
  /** 하우징 공차(mm). 있으면 그림에 그 숫자를 쓴다 (출처: 하우징 계획) */
  toleranceMm?: number;
};

const owner = (kit: BenchKit, a: Anchor) => kit.parts.find((p) => p.ref === a.split(".")[0]);
const allOps = (kit: BenchKit) => kit.steps.flatMap((s) => s.ops);

/** 이 납땜 자리에 무엇이 들어가 있나 */
function leadAt(kit: BenchKit, si: number, a: Anchor): { lead: SectionLead; surface: boolean } {
  const p = owner(kit, a);
  const ops = allOps(kit);
  const upto = kit.steps.slice(0, si + 1).flatMap((s) => s.ops);
  if (upto.some((o) => o.op === "insert_wire" && o.hole === a)) return { lead: "wire", surface: !!p && p.kind !== "perfboard" && p.kind !== "breadboard" };
  if (p?.kind === "perfboard" || p?.kind === "breadboard") {
    const ins = upto.find((o) => o.op === "insert" && o.holes.includes(a)) as Extract<BenchOp, { op: "insert" }> | undefined;
    const k = ins ? kit.parts.find((x) => x.ref === ins.ref)?.kind : undefined;
    return { lead: k === "header_male" ? "square" : "round", surface: false };
  }
  if (kit.steps[si]?.ops.some((o) => o.op === "jumper" && (o.to === a || o.from === a))) return { lead: "wire", surface: false };
  if (ops.some((o) => o.op === "mount_on" && o.ref === p?.ref)) return { lead: "square", surface: false };
  // 나중에 선을 눕혀 붙일 패드(예비납)
  if (ops.some((o) => o.op === "insert_wire" && o.hole === a)) return { lead: "wire", surface: true };
  return { lead: "square", surface: false };
}

const JOIN_KIND: Partial<Record<BenchJoin, SectionKind>> = { tape: "tape", glue: "tape", screw: "screw", heat_insert: "screw", snap: "snap", slot: "snap" };

export function sectionFor(kit: BenchKit, si: number): SectionSpec | null {
  const s = kit.steps[si]; if (!s) return null;
  for (const op of s.ops) {
    if (op.op === "solder" && op.joints.length) {
      const a = op.joints[0], { lead, surface } = leadAt(kit, si, a);
      const wireLater = !kit.steps[si].ops.some((o) => o.op === "insert_wire" && o.hole === a) && surface;
      if (surface) return { kind: "pad_solder", title: wireLater ? "단면 · 패드 예비납" : "단면 · 패드에 선 붙이기", at: { anchor: a, side: op.side }, lead: wireLater ? undefined : "wire", side: op.side };
      return { kind: "tht_solder", title: "단면 · 납땜 자리", at: { anchor: a, side: op.side }, lead, side: op.side };
    }
    if (op.op === "bridge" && op.pairs.length) return { kind: "pad_bridge", title: "단면 · 이웃 패드 잇기", at: { anchor: op.pairs[0][0], side: "bottom" }, side: "bottom" };
  }
  for (const op of s.ops) {
    if (op.op === "insert") {
      const base = kit.parts.find((p) => p.ref === op.into)?.kind;
      const lead = kit.parts.find((p) => p.ref === op.ref)?.kind === "header_male" ? "square" : "round";
      return { kind: base === "breadboard" ? "breadboard" : "tht_insert", title: base === "breadboard" ? "단면 · 브레드보드에 꽂기" : "단면 · 구멍에 꽂기", at: { anchor: op.holes[0], side: "top" }, lead };
    }
    if (op.op === "mount_on") return { kind: "header_mount", title: "단면 · 헤더에 모듈 끼우기", at: { anchor: op.holes[0], side: "top" }, lead: "square" };
    if (op.op === "enclose" && s.join?.length) {
      const k = s.join.map((j) => JOIN_KIND[j]).find(Boolean);
      if (k) return { kind: k, title: k === "tape" ? "단면 · 양면테이프로 붙이기" : k === "screw" ? "단면 · 나사로 고정" : "단면 · 핀을 구멍에 끼우기", at: { part: op.refs[0] }, toleranceMm: s.toleranceMm };
    }
  }
  // 보드를 헤더에 꽂는 단계: 두 부품의 핀을 짝지어 확인한다 (VCC → 3V3 소켓)
  const seat = s.ops.find((o) => o.op === "seat") as Extract<BenchOp, { op: "seat" }> | undefined;
  const pins = s.ops.flatMap((o) => (o.op === "check" ? o.targets.filter((t) => t.includes(".")) : []));
  const owners = new Set(pins.map((t) => t.split(".")[0]));
  if (seat && owners.size >= 2 && owners.has(seat.ref)) {
    const other = pins.find((t) => !t.startsWith(`${seat.ref}.`))!;
    return { kind: "socket", title: "단면 · 핀을 소켓에 꽂기", at: { anchor: other, side: "top" }, lead: "square" };
  }
  return null;
}
