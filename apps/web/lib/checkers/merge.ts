import type { DesignFinding, Severity } from "./types";

// 같은 자리(같은 끼움·같은 부위)에 대한 문제를 검사기를 가로질러 한 묶음으로 모으고,
// 고치는 방법을 하나의 순서 있는 목록으로 합친다.
//
// 왜: 받침대 슬롯 하나에 대해 프린트 검사는 "테이프·접착·나사로 고정하세요", 공차 검사는 "테이프 대신
// 자리를 잡아 주는 턱을 출력하세요"라고 해서, 사람에게는 서로 다른 말로 들린다.
// 순서: ① 자리를 잡아 주는 턱·홈(가장 확실) ② 틈을 바꾸기 ③ 앞의 것이 어려우면 테이프·접착·나사(붙이기 전에 대 보기)
// ④ 그 밖의 말. 같은 뜻은 한 번만.

/** 자리 키: 결과가 가리키는 첫 대상(끼움·스택 id). "ped-in-body.height" 같은 하위 이름은 뗀다 */
export const spotOf = (f: DesignFinding) => (f.affected[0] ?? "").split(".")[0]!;

export type Spot = {
  key: string;
  /** 사람에게 보일 자리 이름 (문구의 "이름:" 머리, 없으면 키) */
  title: string;
  severity: Severity;
  assumption: boolean;
  findings: DesignFinding[];
  /** 사람에게 보일 문제 문장들 (자리 이름 머리를 뗀 것, 같은 문장은 한 번) */
  problems: string[];
  /** 합친 고치는 방법, 순서대로 */
  steps: string[];
};

const ORDER: Record<Severity, number> = { blocked: 0, warning: 1, info: 2 };

const stripHead = (text: string, title: string) => text.startsWith(`${title}:`) ? text.slice(title.length + 1).trim() : text;
const headOf = (text: string) => { const m = text.match(/^([^:「」]{2,40}):\s/); return m ? m[1]! : null; };

/** 고치는 방법 여러 개 → 순서 있는 한 목록 */
export function mergeSteps(fixes: string[]): string[] {
  const all = fixes.join(" ");
  const steps: string[] = [];
  const locate = /턱|홈|걸림턱|자리를 잡/.test(all);
  const fasten = /테이프|접착|나사/.test(all);
  if (locate) steps.push("자리를 잡아 주는 턱이나 홈을 출력해 넣어요. 손으로 맞추지 않아도 늘 같은 자리에 들어가요.");
  const widen = [...all.matchAll(/틈을 ([\d.]+)mm(?:쯤)? (?:넓히|더 주)/g)].map((m) => Number(m[1])).filter((x) => Number.isFinite(x));
  if (widen.length) steps.push(`${locate ? "턱을 넣기 어렵다면 " : ""}틈을 ${Math.max(...widen).toFixed(2).replace(/0$/, "")}mm 넓혀요. 그러면 거의 모두 맞아요.`);
  else if (/틈을 주|틈을 [^.]*더/.test(all)) steps.push(`${locate ? "턱을 넣기 어렵다면 " : ""}틈을 조금 줘요.`);
  if (/모따기/.test(all)) steps.push("입구를 비스듬히 깎아(모따기) 잘 들어가게 해요.");
  if (/시험 조각/.test(all)) steps.push("본 출력 전에 작은 시험 조각을 뽑아 맞춰 봐요.");
  if (fasten) steps.push(`${steps.length ? "앞의 방법이 어렵다면 " : ""}양면테이프·접착제·나사로 고정해요. 붙이기 전에 자리를 먼저 대 봐요.`);
  // 위 셋에 들어가지 않은 문장은 그대로 (같은 문장은 한 번)
  const covered = /턱|홈|걸림턱|자리를 잡|틈을|테이프|접착|나사|붙이기 전에|자리를 먼저|모따기|시험 조각/;
  for (const fix of fixes) for (const sentence of fix.split(/(?<=[.요])\s+/)) {
    const t = sentence.trim();
    if (t && !covered.test(t) && !steps.includes(t)) steps.push(t);
  }
  return steps;
}

/**
 * 검사기가 둘 이상, 또는 문제가 둘 이상 같은 자리를 가리키면 한 묶음으로 만든다.
 * 참고(info) 결과는 묶음에 들어가도 개수를 늘리지 않고, 고치는 방법만 보탠다(예: 공차의 suggested-fix).
 */
export function mergeSpots(findings: DesignFinding[]): { spots: Spot[]; rest: DesignFinding[] } {
  const by = new Map<string, DesignFinding[]>();
  for (const f of findings) { const k = spotOf(f); if (k) by.set(k, [...(by.get(k) ?? []), f]); }
  const spots: Spot[] = [];
  const used = new Set<DesignFinding>();
  for (const [key, list] of by) {
    const serious = list.filter((f) => f.severity !== "info");
    const checkers = new Set(serious.map((f) => f.checker));
    if (serious.length < 2 && checkers.size < 2) continue;
    if (!serious.length) continue;
    const title = serious.map((f) => headOf(f.text ?? f.message)).find(Boolean) ?? key;
    const problems: string[] = [];
    for (const f of serious) { const p = stripHead(f.text ?? f.message, title); if (!problems.includes(p)) problems.push(p); }
    const steps = mergeSteps(list.map((f) => f.fixText ?? f.fix ?? "").filter(Boolean));
    const severity = serious.map((f) => f.severity).sort((a, b) => ORDER[a] - ORDER[b])[0]!;
    spots.push({ key, title, severity, assumption: serious.some((f) => f.assumption), findings: list, problems, steps });
    for (const f of list) used.add(f);
  }
  spots.sort((a, b) => ORDER[a.severity] - ORDER[b.severity]);
  return { spots, rest: findings.filter((f) => !used.has(f)) };
}
