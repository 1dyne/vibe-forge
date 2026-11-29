import { TOOL_NAME, type ToolId } from "./hands";
import type { Anchor, BenchKit, BenchOp, BenchPart } from "./types";

// 작업대 라벨: 핀 이름(LC1.GRN, H.A+)이 아니라 사람 말로 ("로드셀 초록 선 → HX711의 A+").
// 한 단계에 지금 필요한 라벨만 만든다. 화면 배치는 label-layout.ts가 한다.

export type LabelAt = { anchor: Anchor; side: "top" | "bottom" } | { part: string } | { tool: ToolId };
export type LabelTone = "do" | "part" | "tool" | "warn";
export type BenchLabel = {
  id: string;
  at: LabelAt;
  /** 한 줄 또는 두 줄 (→ 앞뒤로 나눈다) */
  lines: string[];
  tone: LabelTone;
  /** 자리가 모자라면 낮은 것부터 뺀다 (클수록 중요) */
  priority: number;
};

const COLOR_WORD: Record<string, string> = {
  RED: "빨간 선", BLK: "검은 선", BLACK: "검은 선", WHT: "흰 선", WHITE: "흰 선", GRN: "초록 선", GREEN: "초록 선",
  YEL: "노란 선", YELLOW: "노란 선", BLU: "파란 선", BLUE: "파란 선", END: "전선 끝"
};

/** 핀 이름을 화면에 쓰는 모양으로: 끝의 -는 −로 */
export const pinText = (pin: string) => pin.replace(/-$/, "−").replace(/^-$/, "−");

/** 부품 이름을 짧게: 앞의 용량(5kg, 220Ω 등)과 끝의 '앰프·모듈'을 뗀다 */
export function shortName(p: BenchPart | undefined, ref: string): string {
  if (!p) return ref;
  let s = p.label.replace(/\s*\(.*?\)\s*/g, " ").trim();
  if (p.kind === "wire") return s.replace(/\s*전선.*$/, " 선").trim();
  s = s.replace(/\s*\d+개용$/, "").replace(/^\d[\w.]*\s+(?=\S)/, "").replace(/\s+(앰프|모듈|보드)$/, "");
  return s.trim() || ref;
}

/** 앵커 하나를 사람 말로: 만능기판 구멍은 'C5', 모듈 핀은 'HX711의 A+', 선 끝은 '로드셀 초록 선' */
export function anchorText(kit: BenchKit, a: Anchor, o: { owner?: boolean } = {}): string {
  const [ref, ...rest] = a.split("."), pin = rest.join(".");
  const p = kit.parts.find((x) => x.ref === ref);
  if (!pin) return shortName(p, ref);
  if (p && (p.kind === "perfboard" || p.kind === "breadboard")) return pin;
  const color = COLOR_WORD[pin.toUpperCase()];
  if (color && (p?.kind === "battery_holder_2aa" || p?.kind === "wire" || p?.kind === "module")) return p?.kind === "wire" ? shortName(p, ref) : `${shortName(p, ref)} ${color}`;
  return o.owner === false ? pinText(pin) : `${shortName(p, ref)}의 ${pinText(pin)}`;
}

const joinPins = (xs: string[]) => (xs.length <= 3 ? xs.join("·") : `${xs[0]}·${xs[1]} … ${xs[xs.length - 1]}`);

/** 이 단계(또는 ops[from, to))에 지금 필요한 라벨 */
export function stepLabels(kit: BenchKit, si: number, o: { from?: number; to?: number; tools?: ToolId[] } = {}): BenchLabel[] {
  const s = kit.steps[si]; if (!s) return [];
  const from = o.from ?? 0, to = o.to ?? Infinity;
  const out: BenchLabel[] = [];
  const used = new Set<string>();
  const add = (l: BenchLabel) => { const key = "anchor" in l.at ? l.at.anchor : "part" in l.at ? `p:${l.at.part}` : `t:${l.at.tool}`; if (used.has(key)) return; used.add(key); out.push(l); };
  const part = (ref: string) => kit.parts.find((p) => p.ref === ref);
  const side = s.view === "bottom" ? "bottom" : "top";
  s.ops.forEach((op: BenchOp, i) => {
    if (i < from || i >= to) return;
    const id = (k: string) => `${si}:${i}:${k}`;
    switch (op.op) {
      case "jumper": {
        // 같은 부품끼리 잇는 선이면 받는 쪽 핀에만 단다: "로드셀 초록 선 → HX711의 A+"
        add({ id: id(op.to), at: { anchor: op.to, side: "top" }, lines: [anchorText(kit, op.from), `→ ${anchorText(kit, op.to)}`], tone: "do", priority: 9 });
        break;
      }
      case "insert": {
        const p = part(op.ref);
        if (p?.kind === "led" && op.holes.length === 2) {
          add({ id: id("a"), at: { anchor: op.holes[0], side: "top" }, lines: ["긴 다리(+)", `→ ${anchorText(kit, op.holes[0])}`], tone: "do", priority: 9 });
          add({ id: id("k"), at: { anchor: op.holes[1], side: "top" }, lines: ["짧은 다리(−)", `→ ${anchorText(kit, op.holes[1])}`], tone: "do", priority: 9 });
        } else {
          const pins = op.holes.map((h) => anchorText(kit, h, { owner: false }));
          add({ id: id("h"), at: { anchor: op.holes[0], side: "top" }, lines: [shortName(p, op.ref), `→ ${joinPins(pins)} 구멍`], tone: "do", priority: 9 });
        }
        break;
      }
      case "mount_on": add({ id: id("m"), at: { anchor: op.holes[0], side: "top" }, lines: [shortName(part(op.ref), op.ref), "글자 면이 위로"], tone: "do", priority: 8 }); break;
      case "place": case "seat": add({ id: id("p"), at: { part: op.ref }, lines: [shortName(part(op.ref), op.ref)], tone: "part", priority: 6 }); break;
      case "batteries": add({ id: id("b"), at: { part: op.ref }, lines: ["전지 2개", "+ − 표시에 맞춰"], tone: "do", priority: 8 }); break;
      case "prep_wire": op.wires.forEach((w, j) => add({ id: id(`w${j}`), at: { anchor: w, side: "top" }, lines: [anchorText(kit, w), `끝 ${op.stripMm}mm 벗기기${op.tin ? "·예비납" : ""}`], tone: "do", priority: 8 })); break;
      case "insert_wire": add({ id: id("iw"), at: { anchor: op.hole, side }, lines: [anchorText(kit, op.wire), `→ ${anchorText(kit, op.hole)}`], tone: "do", priority: 9 }); break;
      case "solder": {
        // 핀이 많으면 처음·끝만 이름을 달고 가운데는 한 라벨로 묶는다
        const js = op.joints;
        const named = js.length <= 4 ? js : [js[0], js[js.length - 1]];
        for (const j of named) add({ id: id(j), at: { anchor: j, side: op.side }, lines: [`${anchorText(kit, j)} 납땜`], tone: "do", priority: 7 });
        if (js.length > 4) add({ id: id("mid"), at: { anchor: js[Math.floor(js.length / 2)], side: op.side }, lines: [`가운데 ${js.length - 2}곳도 납땜`], tone: "do", priority: 6 });
        break;
      }
      case "bridge": op.pairs.forEach(([a, b], j) => add({ id: id(`br${j}`), at: { anchor: a, side: "bottom" }, lines: [`${anchorText(kit, a, { owner: false })}–${anchorText(kit, b, { owner: false })} 잇기`], tone: "do", priority: 7 })); break;
      case "trim": op.refs.forEach((r, j) => add({ id: id(`t${j}`), at: { part: r }, lines: [`${shortName(part(r), r)} 다리`, "1mm 남기고 자르기"], tone: "do", priority: 7 })); break;
      case "check": {
        if ((op.how === "continuity" || op.how === "voltage") && op.targets.length >= 2) {
          add({ id: id("c"), at: { anchor: op.targets[0], side }, lines: [`바늘: ${anchorText(kit, op.targets[0], { owner: false })} · ${anchorText(kit, op.targets[1], { owner: false })}`, `기대: ${op.expected}`], tone: "do", priority: 9 });
        } else if (op.targets.every((t) => !t.includes("."))) {
          if (op.how === "power_on") for (const t of op.targets) add({ id: id(t), at: { part: t }, lines: [shortName(part(t), t), `기대: ${op.expected}`], tone: "do", priority: 8 });
          else for (const t of op.targets) add({ id: id(t), at: { part: t }, lines: [shortName(part(t), t)], tone: "part", priority: 5 });
        } else {
          // 핀 짝 (VCC → 3V3처럼 두 개씩): 앞 핀 → 뒤 핀
          // 두 부품의 핀 짝(VCC → 3V3 소켓)일 때만 →로 잇는다. 같은 부품 핀끼리는 '이어라'로 읽히면 안 된다 (B+ → B−는 합선)
          const pins = op.targets.filter((t) => t.includes("."));
          const ref = (t: string) => t.split(".")[0];
          const paired = pins.length % 2 === 0 && pins.every((t, k) => k % 2 === 1 || ref(t) !== ref(pins[k + 1]));
          if (paired) for (let k = 0; k + 1 < pins.length; k += 2) add({ id: id(`pp${k}`), at: { anchor: pins[k], side }, lines: [anchorText(kit, pins[k]), `→ ${anchorText(kit, pins[k + 1])}`], tone: "do", priority: 8 });
          else pins.forEach((t, k) => add({ id: id(`pl${k}`), at: { anchor: t, side }, lines: [anchorText(kit, t), `확인: ${op.expected}`].slice(0, k === 0 ? 2 : 1), tone: "do", priority: 7 }));
        }
        break;
      }
      case "enclose": op.refs.slice(0, 1).forEach((r) => add({ id: id("e"), at: { part: r }, lines: [part(r)?.label ?? r], tone: "part", priority: 6 })); break;
    }
  });
  // 한 단계 한 생각: 할 일 라벨이 셋 이상이면 부품 이름·연장 이름은 빼고 할 일만 남긴다
  const doing = out.filter((l) => l.tone === "do").length;
  if (doing >= 3) return out.filter((l) => l.tone === "do");
  for (const t of o.tools ?? []) add({ id: `${si}:tool:${t}`, at: { tool: t }, lines: [TOOL_NAME[t]], tone: "tool", priority: 2 });
  return out;
}
